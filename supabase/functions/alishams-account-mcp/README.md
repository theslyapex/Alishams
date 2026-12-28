# Alishams Account MCP

Customer-facing MCP server for Alishams Digital Studio.

## Current scope

Read-only customer tools:
- Profile
- Account overview
- Orders and public order events
- Projects, progress history, project messages and revision requests
- Project payment records
- Support conversations
- Customer notifications
- Project file metadata

## Security model

- Supabase Auth OAuth 2.1 authenticates each customer.
- Every request is checked for a valid, email-confirmed Supabase user.
- The service-role database client is used only inside this Edge Function because existing customer tables have mixed RLS coverage.
- Every customer-facing query is scoped by the authenticated user's exact account email or user ID, and dependent records are fetched only through IDs from those owned records.
- Private tracking keys, hashes, internal notes, file paths, file contents and admin notifications are not exposed.
- No write tools are included in this first implementation.

## Deployment prerequisites

1. Publish `oauth-consent.html` and `oauth-access.html` from this branch to `https://alishams.ir`.
2. In Supabase Dashboard > Authentication > OAuth Server, enable OAuth 2.1 and set Authorization Path to `/oauth-consent.html`.
3. Keep dynamic client registration disabled until the intended ChatGPT client-registration path is confirmed. If it is enabled later, require explicit user consent and monitor registrations.
4. The MCP Edge Function is already deployed with `verify_jwt = false`; its OAuth middleware validates each user's access token before any tool runs.
5. Test with two separate customer accounts and confirm that neither can see the other's data. Test access revocation through `oauth-access.html`.

Endpoint after deployment:

`https://srfldjfrzmtnlabusssq.supabase.co/functions/v1/alishams-account-mcp`

OAuth discovery must be tested before connecting ChatGPT.
