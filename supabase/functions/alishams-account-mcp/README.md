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

1. Enable Supabase Auth OAuth 2.1 in Authentication > OAuth Server.
2. Configure the OAuth consent/authorization UI and require explicit user approval.
3. Decide whether dynamic client registration is enabled. If enabled, require approval and monitor client registrations.
4. Deploy this function with `verify_jwt = false`; the function's OAuth middleware validates the user access token.
5. Test with two separate customer accounts and confirm that neither can see the other's data.

Endpoint after deployment:

`https://srfldjfrzmtnlabusssq.supabase.co/functions/v1/alishams-account-mcp`

OAuth discovery must be tested before connecting ChatGPT.
