#ifndef AUTH_H
#define AUTH_H

#include <stddef.h>

const char *google_health_api_root(void);
const char *google_health_users_me_base(void);
const char *google_health_oauth_token_url(void);
#define BASE_URL (google_health_users_me_base())
#define RETRY_COUNT 3
#define CACHE_TTL_SEC 120

typedef struct {
    char *client_id;
    char *client_secret;
    char *refresh_token;
    char *access_token;
    long expires_at;  /* unix timestamp */
} AuthState;

/* Initialize auth state from env vars. Exits on failure. */
AuthState *auth_init(void);
void auth_free(AuthState *auth);

/* Get a valid access token (refreshes if needed). Returns malloc'd string. */
char *auth_get_token(AuthState *auth);

/* HTTP GET. Returns malloc'd response body (JSON string). NULL on error. */
char *auth_api_get(AuthState *auth, const char *url);

/* HTTP POST with JSON body for record creation. Unlike idempotent operations,
 * uncertain network/429/5xx outcomes are not replayed because replay can duplicate
 * a health record. Returns malloc'd response body. NULL on error. */
char *auth_api_post(AuthState *auth, const char *url, const char *json_body);

/* POST an idempotent rollup/query operation; uncertain failures may be retried. */
char *auth_api_post_idempotent(AuthState *auth, const char *url, const char *json_body);

/* HTTP PATCH with JSON body. Returns malloc'd response body. NULL on error. */
char *auth_api_patch(AuthState *auth, const char *url, const char *json_body);

#endif /* AUTH_H */
