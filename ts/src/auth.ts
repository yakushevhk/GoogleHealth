/** OAuth, retry, and cache plumbing shared by every TypeScript tool handler.
 *
 * The implementation intentionally mirrors the Rust reference: single-flight token refresh,
 * one forced retry after 401, bounded backoff for idempotent operations, and no blind replay
 * of record-creating POSTs after uncertain network/5xx outcomes.
 */

const RETRY_DELAYS = [500, 1500, 4000];
const EXPIRY_MARGIN_MS = 60_000;
const API_ROOT = (process.env.GOOGLE_HEALTH_API_BASE || "https://health.googleapis.com").replace(/\/+$/, "");
const BASE = `${API_ROOT}/v4/users/me`;
const TOKEN_URL = process.env.GOOGLE_OAUTH_TOKEN_URL || "https://oauth2.googleapis.com/token";

// ─── Response Cache ──────────────────────────────────────────────────────────

/** Process-local TTL cache used primarily for expensive daily summaries. */
export class ResponseCache {
  private entries = new Map<string, { at: number; value: any }>();
  constructor(private ttlMs: number) {}

  /** Return a cached value only while it is inside the TTL window. */
  get(key: string): any | undefined {
    const e = this.entries.get(key);
    if (!e || Date.now() - e.at >= this.ttlMs) return undefined;
    return e.value;
  }
  /** Store a response clone boundary and restart its TTL clock. */
  set(key: string, value: any) {
    this.entries.set(key, { at: Date.now(), value });
  }
  /** Drop all entries after writes or when the caller explicitly requests fresh data. */
  clear() {
    this.entries.clear();
  }
}

// ─── Auth State ──────────────────────────────────────────────────────────────

/** Shared OAuth credential state plus the small runtime token/cache state. */
export class AuthState {
  private accessToken = "";
  private expiresAt = 0;
  private refreshPromise: Promise<string> | null = null;
  readonly cache = new ResponseCache(120_000);

  constructor(
    private clientId: string,
    private clientSecret: string,
    private refreshToken: string,
  ) {}

  /** Check the cached access token with a safety margin instead of exact expiry. */
  private isValid(): boolean {
    return this.accessToken !== "" && Date.now() + EXPIRY_MARGIN_MS < this.expiresAt;
  }

  /** Return a valid access token, refreshing through the single-flight path when needed. */
  async getToken(): Promise<string> {
    if (this.isValid()) return this.accessToken;
    return this.forceRefresh();
  }

  /** Force a refresh while sharing one in-flight OAuth request across concurrent callers. */
  private forceRefresh(): Promise<string> {
    // Single-flight: reuse in-progress refresh. Unlike getToken(), this path
    // never returns the currently cached token — a 401 means that token may be
    // revoked even when its local expiry time still looks valid.
    if (!this.refreshPromise) {
      this.refreshPromise = this.refreshInner().finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }

  /** Reuse a newer token if another request already recovered from the same 401. */
  private async refreshIfStale(stale: string): Promise<string> {
    if (this.accessToken && this.accessToken !== stale) return this.accessToken;
    return this.forceRefresh();
  }

  /** Perform the actual OAuth refresh-token form POST and update local expiry state. */
  private async refreshInner(): Promise<string> {
    const resp = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: this.refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const body = await resp.json() as any;
    if (!resp.ok) {
      const desc = body.error_description || body.error || "unknown error";
      throw new Error(`OAuth refresh failed (HTTP ${resp.status}): ${desc}`);
    }
    this.accessToken = body.access_token;
    this.expiresAt = Date.now() + (body.expires_in ?? 3600) * 1000;
    return this.accessToken;
  }

  // ─── HTTP ──────────────────────────────────────────────────────────────────

  /** Execute exactly one HTTP attempt; retry policy is deliberately kept outside this method. */
  private async doRequest(method: string, url: string, token: string, payload?: any): Promise<{ status: number; body: any; retryAfterMs?: number }> {
    const opts: RequestInit = {
      method,
      headers: { Authorization: `Bearer ${token}` },
    };
    if (payload !== undefined) {
      opts.headers = { ...opts.headers as any, "Content-Type": "application/json" };
      opts.body = JSON.stringify(payload);
    }
    const resp = await fetch(url, opts);
    const text = await resp.text();
    let body: any;
    try { body = JSON.parse(text); } catch { body = { rawBody: text }; }
    const retryAfterSeconds = Number(resp.headers.get("retry-after") || "");
    const retryAfterMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? Math.min(retryAfterSeconds * 1000, 30_000) : undefined;
    return { status: resp.status, body, retryAfterMs };
  }

  /** Execute an API call with bounded backoff, one 401 recovery retry, and idempotency-aware replay. */
  private async request(method: string, url: string, payload: any = undefined, idempotent = true): Promise<any> {
    let lastErr = "";
    for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
      let token: string;
      try {
        token = await this.getToken();
      } catch (e: any) {
        lastErr = e.message;
        if (attempt < RETRY_DELAYS.length) { await sleep(jitteredDelay(RETRY_DELAYS[attempt])); continue; }
        throw new Error(lastErr);
      }

      try {
        let { status, body, retryAfterMs } = await this.doRequest(method, url, token, payload);

        if (status === 401) {
          const fresh = await this.refreshIfStale(token);
          ({ status, body, retryAfterMs } = await this.doRequest(method, url, fresh, payload));
        }

        if (status >= 200 && status < 300) return body;

        lastErr = apiErrorMessage(body, status);
        if (idempotent && (status === 429 || status >= 500)) {
          if (attempt < RETRY_DELAYS.length) { await sleep(jitteredDelay(RETRY_DELAYS[attempt], retryAfterMs)); continue; }
        }
        throw new Error(lastErr);
      } catch (e: any) {
        if (e.message === lastErr) throw e;
        lastErr = `Google Health API: ${e.message}`;
        if (idempotent && attempt < RETRY_DELAYS.length) { await sleep(jitteredDelay(RETRY_DELAYS[attempt])); continue; }
        throw new Error(lastErr);
      }
    }
    throw new Error(lastErr);
  }

  /** Perform an idempotent authenticated GET. */
  apiGet(url: string) { return this.request("GET", url); }
  // Record creation must not be retried after 429/5xx/network failures: the
  // first request may already have succeeded before its response was lost.
  apiPost(url: string, payload: any) { return this.request("POST", url, payload, false); }
  // Rollups and fixed-name batch deletion do not create additional state when repeated.
  apiPostIdempotent(url: string, payload: any) { return this.request("POST", url, payload, true); }
  /** Perform an idempotent authenticated PATCH for a fixed resource. */
  apiPatch(url: string, payload: any) { return this.request("PATCH", url, payload, true); }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Promise-based delay used by bounded exponential backoff. */
function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

/** Add bounded random jitter and honor a larger upstream Retry-After hint. */
function jitteredDelay(baseMs: number, retryAfterMs?: number): number {
  return Math.max(baseMs + Math.floor(Math.random() * baseMs), retryAfterMs ?? 0);
}

/** Convert Google error payloads to concise tool-safe text without dumping large HTML pages. */
function apiErrorMessage(body: any, status: number): string {
  const msg = body?.error?.message;
  if (msg) return `Google Health API error (HTTP ${status}): ${msg}`;
  const s = JSON.stringify(body, null, 2).slice(0, 500);
  return `Google Health API: HTTP ${status}: ${s}`;
}

export { API_ROOT, BASE, RETRY_DELAYS };
