/**
 * Browser CSRF defense for the unauthenticated mutation API.
 *
 * The dashboard intentionally has no login (it is meant to be network-restricted),
 * so cookies are not the concern — a malicious page using `fetch(..., mode:
 * "no-cors")` is. JSON parsing alone is not sufficient because Request.json()
 * ignores Content-Type. Browsers attach Fetch Metadata/Origin headers that
 * server-side clients normally omit, so reject only clear cross-origin browser
 * requests while keeping curl/MCP-style API use working.
 */
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isBrowserCrossSiteMutation(request: Request): boolean {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) return false;

  const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return true;

  const origin = request.headers.get('origin');
  if (!origin) return false;
  if (origin === 'null') return true;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = (request.headers.get('host') ?? '').toLowerCase();
    return !requestHost || originHost !== requestHost;
  } catch {
    return true;
  }
}
