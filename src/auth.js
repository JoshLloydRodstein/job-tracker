/**
 * Minimal shared-secret auth. This app only ever had one real trust boundary
 * before now: "you're on localhost." Once it's reachable over any network --
 * even just inside a k8s cluster -- that assumption stops being true, so every
 * non-health route needs to check a token.
 *
 * Set API_TOKEN via a k8s Secret (or a local .env) to enable it. If it's
 * unset, auth is skipped entirely -- fine for a quick local `docker compose
 * up`, but the server logs a loud warning so it's never silently insecure
 * without you knowing.
 */
export function createAuthMiddleware(env = process.env) {
  const token = env.API_TOKEN;

  if (!token) {
    console.warn(
      '[auth] WARNING: API_TOKEN is not set. All REST and MCP endpoints are unauthenticated. ' +
      'This is fine for local-only use, but set API_TOKEN before exposing this beyond localhost.'
    );
    return (_req, _res, next) => next();
  }

  return (req, res, next) => {
    const header = req.get('authorization') || '';
    const provided = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (provided !== token) {
      return res.status(401).json({ error: 'Missing or invalid bearer token.' });
    }
    next();
  };
}
