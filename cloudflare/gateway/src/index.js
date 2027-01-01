/**
 * Alishams Gateway
 * A same-origin-style HTTPS relay for the public Supabase API.
 *
 * Security model:
 * - This Worker does NOT contain a service_role key.
 * - It forwards the caller's public apikey and user Authorization JWT unchanged.
 * - Supabase RLS and Edge Function authorization remain authoritative.
 * - Browser origins are restricted to the Alishams site.
 */
const ALLOWED_ORIGINS = new Set([
  "https://alishams.ir",
  "https://www.alishams.ir",
]);

const ALLOWED_PREFIXES = [
  "/auth/v1/",
  "/rest/v1/",
  "/functions/v1/",
  "/storage/v1/",
  "/realtime/v1/",
  "/graphql/v1/",
];

const ALLOWED_METHODS = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS";
const ALLOWED_HEADERS = [
  "apikey",
  "authorization",
  "content-type",
  "x-client-info",
  "x-supabase-api-version",
  "accept",
  "accept-profile",
  "content-profile",
  "prefer",
  "range",
  "x-upsert",
  "cache-control",
  "pragma",
  "x-requested-with",
].join(", ");

function corsHeaders(origin) {
  const headers = new Headers({
    "Access-Control-Allow-Methods": ALLOWED_METHODS,
    "Access-Control-Allow-Headers": ALLOWED_HEADERS,
    "Access-Control-Max-Age": "86400",
    "Access-Control-Expose-Headers": "Content-Range, Range-Unit, X-Total-Count, Link, Location",
    "Vary": "Origin",
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function jsonError(status, message, origin) {
  const headers = corsHeaders(origin);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify({ error: message }), { status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return jsonError(403, "Origin not allowed", origin);
    }

    if (url.pathname === "/health" && request.method === "GET") {
      try {
        const healthHeaders = new Headers();
        if (env.SUPABASE_PUBLISHABLE_KEY) healthHeaders.set("apikey", env.SUPABASE_PUBLISHABLE_KEY);
        const upstreamHealth = await fetch(new URL("/auth/v1/health", env.SUPABASE_URL), { headers: healthHeaders });
        const healthy = upstreamHealth.ok;
        const headers = corsHeaders(origin);
        headers.set("Content-Type", "application/json; charset=utf-8");
        headers.set("Cache-Control", "no-store");
        return new Response(JSON.stringify({ service: "alishams-gateway", status: healthy ? "ok" : "degraded", upstream_status: upstreamHealth.status }), { status: healthy ? 200 : 502, headers });
      } catch {
        return jsonError(502, "Supabase upstream health check failed", origin);
      }
    }

    if (request.method === "OPTIONS") {
      if (!origin) return jsonError(400, "Origin header required", origin);
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      return jsonError(405, "Method not allowed", origin);
    }

    if (!ALLOWED_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
      return jsonError(404, "Gateway route not found", origin);
    }

    const upstreamBase = env.SUPABASE_URL;
    if (!upstreamBase) return jsonError(500, "Gateway is not configured", origin);

    // Supabase's publishable/anon key is public by design. Requiring it prevents
    // this hostname from becoming a generic unauthenticated URL relay.
    if (!request.headers.get("apikey")) {
      return jsonError(401, "Supabase apikey header required", origin);
    }

    const upstreamUrl = new URL(url.pathname + url.search, upstreamBase);
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("origin");
    headers.delete("referer");

    let upstream;
    try {
      upstream = await fetch(new Request(upstreamUrl.toString(), {
        method: request.method,
        headers,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
        redirect: "manual",
      }));
    } catch {
      return jsonError(502, "Supabase upstream request failed", origin);
    }

    const responseHeaders = new Headers(upstream.headers);
    for (const [key, value] of corsHeaders(origin)) responseHeaders.set(key, value);
    responseHeaders.set("Cache-Control", "no-store");
    const redirectLocation = responseHeaders.get("Location");
    if (redirectLocation) {
      try {
        const redirectUrl = new URL(redirectLocation);
        if (redirectUrl.origin === new URL(upstreamBase).origin) {
          responseHeaders.set("Location", url.origin + redirectUrl.pathname + redirectUrl.search + redirectUrl.hash);
        }
      } catch {
        // Preserve non-URL Location values unchanged.
      }
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  },
};
