//! OAuth2 authentication, bounded retry, and response caching for Google Health API calls.
//!
//! This module is the security- and correctness-critical plumbing shared by every tool.
//! The important invariants are: refresh tokens are never logged, access-token refresh is
//! single-flight, a 401 causes at most one forced refresh/retry, and non-idempotent record
//! creation is not replayed after an uncertain network or 5xx outcome.

use reqwest::{Client, Method};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{Mutex, RwLock};

/// Backoff delays for 429 / 5xx / network errors (mirrors astrojs gh-client.ts).
const RETRY_DELAYS_MS: [u64; 3] = [500, 1500, 4000];
/// Refresh token this long before actual expiry.
const EXPIRY_MARGIN: Duration = Duration::from_secs(60);

/// Mutable access-token snapshot protected by an async read/write lock.
struct TokenState {
    access_token: String,
    expires_at: Option<Instant>,
}

/// Small in-memory response cache used mainly by expensive daily summaries.
///
/// Entries are process-local and expire by TTL rather than being synchronized with
/// upstream Google Health state; write tools therefore clear the cache after mutation.
pub struct ResponseCache {
    entries: RwLock<std::collections::HashMap<String, (Instant, Value)>>,
    default_ttl: Duration,
}

impl ResponseCache {
    /// Create an empty cache with the supplied TTL in seconds.
    pub fn new(default_ttl_secs: u64) -> Self {
        Self {
            entries: RwLock::new(std::collections::HashMap::new()),
            default_ttl: Duration::from_secs(default_ttl_secs),
        }
    }

    /// Return a cloned cached value only when it is still inside the TTL window.
    pub async fn get(&self, key: &str) -> Option<Value> {
        let map = self.entries.read().await;
        if let Some((inserted_at, value)) = map.get(key) {
            if inserted_at.elapsed() < self.default_ttl {
                return Some(value.clone());
            }
        }
        None
    }

    /// Insert or replace a cached response and restart its TTL clock.
    pub async fn set(&self, key: String, value: Value) {
        let mut map = self.entries.write().await;
        map.insert(key, (Instant::now(), value));
    }

    /// Drop every cached response, forcing subsequent reads to hit the live API.
    pub async fn clear(&self) {
        let mut map = self.entries.write().await;
        map.clear();
    }
}

/// Add bounded random jitter to exponential backoff and honor an upstream
/// Retry-After hint when it is larger. Precision is not security-sensitive;
/// jitter only prevents synchronized retry storms.
fn jittered_delay_ms(base_ms: u64, retry_after_ms: Option<u64>) -> u64 {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos() as u64)
        .unwrap_or(0);
    let jittered = base_ms.saturating_add(nanos % base_ms.max(1));
    jittered.max(retry_after_ms.unwrap_or(0))
}

/// Shared OAuth and HTTP state used by all MCP tool handlers.
///
/// `AuthState` is immutable configuration plus a small amount of synchronized runtime
/// state. It is wrapped in `Arc` by the server and is safe to share across concurrent
/// tool invocations.
pub struct AuthState {
    client_id: String,
    client_secret: String,
    refresh_token: String,
    /// Fast-path read of the current token.
    token: RwLock<TokenState>,
    /// Single-flight gate: only the holder refreshes; others wait
    /// and reuse the fresh token (like refreshPromise in gh-client.ts).
    refresh_gate: Mutex<()>,
    http: Client,
    pub cache: ResponseCache,
}

/// OAuth token endpoint. `GOOGLE_OAUTH_TOKEN_URL` is intended only for an
/// isolated local mock gateway; production uses the official Google endpoint.
fn oauth_token_url() -> String {
    std::env::var("GOOGLE_OAUTH_TOKEN_URL")
        .unwrap_or_else(|_| "https://oauth2.googleapis.com/token".to_string())
}

impl AuthState {
    /// Build shared auth state and the underlying HTTP client.
    ///
    /// The constructor fails fast only for invalid client configuration (for example an
    /// impossible TLS/transport setup). Runtime OAuth and Google API failures are returned
    /// as `Err` values so the MCP server stays alive and can report actionable errors.
    pub fn new(client_id: String, client_secret: String, refresh_token: String) -> Arc<Self> {
        Arc::new(Self {
            client_id,
            client_secret,
            refresh_token,
            token: RwLock::new(TokenState {
                access_token: String::new(),
                expires_at: None,
            }),
            refresh_gate: Mutex::new(()),
            // Configuration error — fail fast; network errors below
            // are handled via Result and won't crash the server.
            http: Client::builder()
                .timeout(Duration::from_secs(30))
                .connect_timeout(Duration::from_secs(10))
                .build()
                .expect("failed to build reqwest client"),
            cache: ResponseCache::new(120),
        })
    }

    /// Check whether a token can be used without brushing against its exact expiry.
    fn is_valid(t: &TokenState) -> bool {
        !t.access_token.is_empty()
            && t.expires_at
                .is_some_and(|e| Instant::now() + EXPIRY_MARGIN < e)
    }

    /// Cached token if valid; otherwise refresh under single-flight gate.
    pub async fn get_token(&self) -> Result<String, String> {
        {
            let t = self.token.read().await;
            if Self::is_valid(&t) {
                return Ok(t.access_token.clone());
            }
        }
        let _gate = self.refresh_gate.lock().await;
        {
            // double-check: another task may have refreshed while we waited for the gate
            let t = self.token.read().await;
            if Self::is_valid(&t) {
                return Ok(t.access_token.clone());
            }
        }
        self.refresh_inner().await
    }

    /// Force refresh for the 401 path. Goes through the same gate: if the token
    /// already differs from `stale`, someone refreshed it — reuse instead.
    async fn refresh_if_stale(&self, stale: &str) -> Result<String, String> {
        let _gate = self.refresh_gate.lock().await;
        {
            let t = self.token.read().await;
            if !t.access_token.is_empty() && t.access_token != stale {
                return Ok(t.access_token.clone());
            }
        }
        self.refresh_inner().await
    }

    /// The actual OAuth refresh. Never panics; caller holds the gate.
    async fn refresh_inner(&self) -> Result<String, String> {
        let resp = self
            .http
            .post(oauth_token_url())
            .form(&[
                ("client_id", self.client_id.as_str()),
                ("client_secret", self.client_secret.as_str()),
                ("refresh_token", self.refresh_token.as_str()),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .await
            .map_err(|e| format!("OAuth token refresh request failed: {e}"))?;
        let status = resp.status();
        let body: Value = resp
            .json()
            .await
            .map_err(|e| format!("OAuth token response parse failed: {e}"))?;
        if !status.is_success() {
            let desc = body["error_description"]
                .as_str()
                .or_else(|| body["error"].as_str())
                .unwrap_or("unknown error");
            return Err(format!(
                "OAuth refresh failed (HTTP {}): {desc}",
                status.as_u16()
            ));
        }
        let access_token = body["access_token"]
            .as_str()
            .ok_or_else(|| "OAuth response missing access_token".to_string())?
            .to_string();
        let expires_in = body["expires_in"].as_u64().unwrap_or(3600);
        let mut t = self.token.write().await;
        t.access_token = access_token.clone();
        t.expires_at = Some(Instant::now() + Duration::from_secs(expires_in));
        Ok(access_token)
    }

    // ── HTTP plumbing ────────────────────────────────────────────────────────

    /// Execute one HTTP request without retry logic and normalize the response body.
    ///
    /// Error pages are preserved as `rawBody` when they are not JSON; this keeps upstream
    /// diagnostics available without assuming Google always returns a machine-readable error.
    async fn do_request(
        &self,
        method: Method,
        url: &str,
        token: &str,
        payload: Option<&Value>,
    ) -> Result<(u16, Value, Option<u64>), String> {
        let mut req = self
            .http
            .request(method, url)
            .header("Authorization", format!("Bearer {token}"));
        if let Some(p) = payload {
            req = req.json(p);
        }
        let resp = req.send().await.map_err(|e| e.to_string())?;
        let status = resp.status().as_u16();
        // Retry-After is normally seconds; HTTP-date form is left to the bounded backoff.
        let retry_after_ms = resp
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.trim().parse::<u64>().ok())
            .map(|seconds| seconds.saturating_mul(1000).min(30_000));
        // Read text first: Google sometimes returns non-JSON error pages.
        let text = resp.text().await.map_err(|e| e.to_string())?;
        let body = serde_json::from_str(&text).unwrap_or_else(|_| json!({ "rawBody": text }));
        Ok((status, body, retry_after_ms))
    }

    /// 401 → refresh once → retry. 429/5xx/network retries are limited to
    /// idempotent requests: re-sending a create after a lost response can
    /// duplicate health records.
    async fn request(
        &self,
        method: Method,
        url: &str,
        payload: Option<&Value>,
        idempotent: bool,
    ) -> Result<Value, String> {
        let mut last_err = String::new();
        for attempt in 0..=RETRY_DELAYS_MS.len() {
            let token = match self.get_token().await {
                Ok(t) => t,
                Err(e) => {
                    last_err = e;
                    if let Some(&ms) = RETRY_DELAYS_MS.get(attempt) {
                        tokio::time::sleep(Duration::from_millis(jittered_delay_ms(ms, None)))
                            .await;
                        continue;
                    }
                    return Err(last_err);
                }
            };
            match self.do_request(method.clone(), url, &token, payload).await {
                Ok((status, body, retry_after_ms)) => {
                    let (status, body, retry_after_ms) = if status == 401 {
                        let fresh = self.refresh_if_stale(&token).await?;
                        self.do_request(method.clone(), url, &fresh, payload)
                            .await?
                    } else {
                        (status, body, retry_after_ms)
                    };
                    if (200..300).contains(&status) {
                        return Ok(body);
                    }
                    last_err = api_error_message(&body, status);
                    if idempotent && (status == 429 || status >= 500) {
                        if let Some(&ms) = RETRY_DELAYS_MS.get(attempt) {
                            tokio::time::sleep(Duration::from_millis(jittered_delay_ms(
                                ms,
                                retry_after_ms,
                            )))
                            .await;
                            continue;
                        }
                    }
                    return Err(last_err); // other 4xx are not retried
                }
                Err(e) => {
                    last_err = format!("Google Health API: {e}");
                    if idempotent {
                        if let Some(&ms) = RETRY_DELAYS_MS.get(attempt) {
                            tokio::time::sleep(Duration::from_millis(jittered_delay_ms(ms, None)))
                                .await;
                            continue;
                        }
                    }
                    return Err(last_err);
                }
            }
        }
        Err(last_err)
    }

    // ── Public API ─────────────────────────────────────────────────────────

    /// Perform an idempotent GET with token refresh and bounded retry.
    pub async fn api_get(&self, url: &str) -> Result<Value, String> {
        self.request(Method::GET, url, None, true).await
    }

    /// POST without idempotency retries. Use for record creation.
    pub async fn api_post(&self, url: &str, payload: &Value) -> Result<Value, String> {
        self.request(Method::POST, url, Some(payload), false).await
    }

    /// POST whose repeated execution does not create additional state
    /// (rollups, batch deletion of fixed resource names).
    pub async fn api_post_idempotent(&self, url: &str, payload: &Value) -> Result<Value, String> {
        self.request(Method::POST, url, Some(payload), true).await
    }

    /// Perform an idempotent PATCH with token refresh and bounded retry.
    pub async fn api_patch(&self, url: &str, payload: &Value) -> Result<Value, String> {
        self.request(Method::PATCH, url, Some(payload), true).await
    }
}

/// Convert an upstream error body into a concise, log/tool-safe error string.
fn api_error_message(body: &Value, status: u16) -> String {
    if let Some(msg) = body.pointer("/error/message").and_then(|m| m.as_str()) {
        return format!("Google Health API error (HTTP {status}): {msg}");
    }
    // Truncate to 500 chars to avoid dumping full HTML error pages.
    let body_str = serde_json::to_string_pretty(body).unwrap_or_default();
    let body_str = body_str.chars().take(500).collect::<String>();
    format!("Google Health API: HTTP {status}: {body_str}")
}
