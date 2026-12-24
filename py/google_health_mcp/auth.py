"""OAuth2 token management, bounded retry, and response caching.

This module is the correctness-critical network plumbing shared by all Python tool
handlers. Its invariants mirror the Rust reference: refresh tokens are never logged,
access-token refresh is single-flight, a 401 gets at most one forced recovery retry,
and non-idempotent record creation is not replayed after uncertain network or 5xx
outcomes.
"""

import asyncio
import os
import random
import time

import httpx

RETRY_DELAYS = [0.5, 1.5, 4.0]  # seconds
EXPIRY_MARGIN = 60  # seconds
API_ROOT = os.environ.get("GOOGLE_HEALTH_API_BASE", "https://health.googleapis.com").rstrip("/")
BASE = f"{API_ROOT}/v4/users/me"
TOKEN_URL = os.environ.get("GOOGLE_OAUTH_TOKEN_URL", "https://oauth2.googleapis.com/token")


class ResponseCache:
    """TTL-based in-memory cache (120s default)."""

    def __init__(self, ttl: float = 120.0):
        """Initialize immutable OAuth configuration, shared async HTTP client, and runtime token/cache state."""
        self._entries: dict[str, tuple[float, object]] = {}
        self._ttl = ttl

    def get(self, key: str):
        """Return a cached response only while it is inside the configured TTL window."""
        e = self._entries.get(key)
        if e and time.time() - e[0] < self._ttl:
            return e[1]
        return None

    def set(self, key: str, value):
        """Store a response and restart its TTL clock."""
        self._entries[key] = (time.time(), value)

    def clear(self):
        """Drop every cached response after writes or explicit cache-reset requests."""
        self._entries.clear()


class AuthState:
    """Manages OAuth tokens with single-flight refresh and retry logic."""

    def __init__(self, client_id: str, client_secret: str, refresh_token: str):
        """Initialize immutable OAuth configuration, shared async HTTP client, and runtime token/cache state."""
        self.client_id = client_id
        self.client_secret = client_secret
        self.refresh_token = refresh_token
        self._access_token = ""
        self._expires_at = 0.0
        self._refresh_lock = asyncio.Lock()
        self._http = httpx.AsyncClient(timeout=30.0)
        self.cache = ResponseCache(120.0)

    def _is_valid(self) -> bool:
        """Check the cached access token with a safety margin rather than exact expiry."""
        return bool(self._access_token) and time.time() + EXPIRY_MARGIN < self._expires_at

    async def get_token(self) -> str:
        """Return a valid access token, using a single-flight lock for refresh."""
        if self._is_valid():
            return self._access_token
        async with self._refresh_lock:
            if self._is_valid():  # double-check
                return self._access_token
            return await self._refresh_inner()

    async def _refresh_if_stale(self, stale: str) -> str:
        """Reuse a newer token when another concurrent request already recovered from the same 401."""
        async with self._refresh_lock:
            if self._access_token and self._access_token != stale:
                return self._access_token
            return await self._refresh_inner()

    async def _refresh_inner(self) -> str:
        """Perform the OAuth refresh-token form POST and update access-token expiry state."""
        resp = await self._http.post(
            TOKEN_URL,
            data={
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "refresh_token": self.refresh_token,
                "grant_type": "refresh_token",
            },
        )
        body = resp.json()
        if resp.status_code >= 300:
            desc = body.get("error_description") or body.get("error", "unknown error")
            raise RuntimeError(f"OAuth refresh failed (HTTP {resp.status_code}): {desc}")
        self._access_token = body["access_token"]
        self._expires_at = time.time() + body.get("expires_in", 3600)
        return self._access_token

    # ─── HTTP plumbing ────────────────────────────────────────────────────────

    async def _do_request(self, method: str, url: str, token: str, payload=None):
        """Execute exactly one authenticated HTTP attempt and normalize JSON/non-JSON response bodies."""
        headers = {"Authorization": f"Bearer {token}"}
        resp = await self._http.request(method, url, headers=headers, json=payload)
        text = resp.text
        try:
            import json
            body = json.loads(text)
        except Exception:
            body = {"rawBody": text}
        retry_after_ms = None
        try:
            retry_after_ms = min(float(resp.headers.get("retry-after", "0")) * 1000, 30000)
        except (TypeError, ValueError):
            pass
        return resp.status_code, body, retry_after_ms or None

    async def _request(self, method: str, url: str, payload=None, idempotent: bool = True):
        """Execute an API call with one 401 recovery retry and bounded backoff only for idempotent replay."""
        last_err = ""
        for attempt in range(len(RETRY_DELAYS) + 1):
            try:
                token = await self.get_token()
            except Exception as e:
                last_err = str(e)
                if attempt < len(RETRY_DELAYS):
                    await asyncio.sleep(_jittered_delay(RETRY_DELAYS[attempt]))
                    continue
                raise RuntimeError(last_err)

            try:
                status, body, retry_after_ms = await self._do_request(method, url, token, payload)
                if status == 401:
                    fresh = await self._refresh_if_stale(token)
                    status, body, retry_after_ms = await self._do_request(method, url, fresh, payload)
                if 200 <= status < 300:
                    return body
                last_err = _api_error_message(body, status)
                if idempotent and (status == 429 or status >= 500):
                    if attempt < len(RETRY_DELAYS):
                        await asyncio.sleep(_jittered_delay(RETRY_DELAYS[attempt], retry_after_ms))
                        continue
                raise RuntimeError(last_err)
            except RuntimeError:
                raise
            except Exception as e:
                last_err = f"Google Health API: {e}"
                if idempotent and attempt < len(RETRY_DELAYS):
                    await asyncio.sleep(_jittered_delay(RETRY_DELAYS[attempt]))
                    continue
                raise RuntimeError(last_err)
        raise RuntimeError(last_err)

    async def api_get(self, url: str):
        """Perform an idempotent authenticated GET."""
        return await self._request("GET", url, idempotent=True)

    async def api_post(self, url: str, payload):
        """Perform a non-idempotent create POST without blind network/5xx replay."""
        # Record creation is not retried after 429/5xx/network failures: the
        # first request may already have succeeded before its response was lost.
        return await self._request("POST", url, payload, idempotent=False)

    async def api_post_idempotent(self, url: str, payload):
        """Perform a fixed-body POST that is safe to replay, such as rollup or batch delete."""
        # Rollups and fixed-name batch deletion do not create additional state when repeated.
        return await self._request("POST", url, payload, idempotent=True)

    async def api_patch(self, url: str, payload):
        """Perform an idempotent authenticated PATCH for a fixed resource."""
        return await self._request("PATCH", url, payload, idempotent=True)


def _jittered_delay(base_seconds: float, retry_after_ms: float | None = None) -> float:
    """Add bounded random jitter and honor a larger upstream Retry-After hint."""
    jittered = base_seconds + random.random() * base_seconds
    return max(jittered, (retry_after_ms or 0) / 1000)


def _api_error_message(body: dict, status: int) -> str:
    """Convert upstream error bodies into concise tool-safe error strings."""
    msg = (body.get("error") or {}).get("message")
    if msg:
        return f"Google Health API error (HTTP {status}): {msg}"
    import json
    s = json.dumps(body, indent=2)[:500]
    return f"Google Health API: HTTP {status}: {s}"
