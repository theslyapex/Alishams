# Alishams Gateway

Cloudflare Worker source for `https://gateway.alishams.ir`.

## Purpose

Relays browser requests from the Alishams account site to the existing Supabase project, so browsers do not need to connect directly to the Supabase hostname.

## Current scope

- Supabase Auth REST API: `/auth/v1/*`
- PostgREST: `/rest/v1/*`
- Supabase Edge Functions: `/functions/v1/*`
- Supabase Storage: `/storage/v1/*`
- Realtime HTTP/WebSocket handshake path: `/realtime/v1/*`
- GraphQL: `/graphql/v1/*`

## Security

- Never add a Supabase `service_role` key to this Worker or the browser.
- The Worker forwards the browser's public Supabase API key and the signed-in user's JWT.
- Row Level Security and Edge Function authorization must remain enabled and correctly configured.
- Browser CORS origins are limited to `https://alishams.ir` and `https://www.alishams.ir`.
- Requests are not cached.
- This is a transport relay, not a way to bypass Supabase authentication or database permissions.

## Cloudflare configuration

Worker name: `alishams-gateway`

Required Worker variable:

- `SUPABASE_URL`: `https://srfldjfrzmtnlabusssq.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY`: the same public publishable key used by the Alishams browser client (not a service-role key)

Custom domain:

- `gateway.alishams.ir`

Do not change or reuse `api.alishams.ir`; it remains dedicated to the existing Zibal/payment integration.

## Account site migration

After the Worker and custom domain are deployed and smoke-tested, change the Supabase client base URL in `account.html` from the direct Supabase project URL to `https://gateway.alishams.ir`. The Edge Function URL should then resolve through the same base URL. Keep the existing publishable key and all current Auth/session behavior unchanged.

Do not remove the direct connection until the gateway has passed login, refresh, account data, Edge Function, Storage, and sign-out tests over an Iranian mobile network.

## Smoke tests

- `GET https://gateway.alishams.ir/auth/v1/health` with the public `apikey` header should reach Supabase.
- Requests to paths outside the allowlist should return 404.
- Requests without an `apikey` should return 401.
- Browser preflight from `https://alishams.ir` should return 204 and the matching CORS headers.
- Browser preflight from an unrelated origin should be rejected.

## Deployment note

Deploy this Worker with the Cloudflare Workers API or the Cloudflare CLI. Keep this source in GitHub and deploy from the reviewed branch before merging to `main`.
