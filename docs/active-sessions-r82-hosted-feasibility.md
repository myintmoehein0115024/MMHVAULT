# R82 — Hosted Auth event feasibility and release decision

Baseline: R81 edf2a19. Review only; no migration, runtime integration, new service, or release.

## Actual Auth-Staging inspection (2026-12-16)
Read-only catalog/capacity query; no auth row payloads or member records read:
- PostgreSQL 17.11; database size 25,843,379 bytes.
- Existing session_access_ok() and R55 device/IP RPC present; R79 history RPC absent.
- auth.audit_log_entries exposes instance_id, id, payload, created_at and ip_address; no dedicated session_id column.
- No non-internal triggers on auth.sessions or auth.audit_log_entries.
- These observations do not establish the audit payload's live contents, the audit storage configuration, the hosted Auth build, or production parity.

## Provider evidence
- Supabase documents session_id in access JWTs, linked to auth.sessions. It also documents multiple ways a session can terminate. https://supabase.com/docs/guides/auth/sessions
- Official hooks list has no documented logout-completion hook. https://supabase.com/docs/guides/auth/auth-hooks
- Audit logs include logout events; a log is not documented as an exact-session receipt and database audit storage is optional. https://supabase.com/docs/guides/auth/audit-logs
- Upstream logout handler records a logout event without additional session/scope metadata and returns HTTP 204 after its transaction. https://github.com/supabase/auth/blob/master/internal/api/logout.go
- Upstream models delete session rows for local, global, others and other termination paths. Even a single deleted row could have resulted from global logout or another cause. https://github.com/supabase/auth/blob/master/internal/models/sessions.go
- Upstream source is not a verified deployment version; do not treat source inspection as a hosted integration test.

## Decision
No verified hosted provider currently meets R80's strict exact-session committed evidence contract. Stop creating mock collectors or simulated receipts. Keep R78 history source and region feature gates unchanged, R79–R81 review-only, and all existing security/revocation protections.

A distinct, narrower feature is potentially feasible: **account security activity** sourced from server-generated audit entries, if existing database audit storage and payload semantics can be verified. This is not signed-out device history. Never claim an exact session, device, IP, geography, successful login, or completed logout beyond what the source actually proves. Do not join by proximity, IP, browser or user agent. Keep unknown/unavailable distinct from empty. No retroactive reconstructed session records.

If separately approved, conduct one targeted real Auth-Staging acceptance with dedicated test accounts: confirm audit-storage availability without enabling it, inspect only isolated test events and exact payload keys for account ownership and logout semantics, and establish whether a precise receipt is actually available. No real member data, no direct auth table mutations or triggers, no changed logout scope, no added privilege, no automated retries. If exact evidence remains absent, stop the exact-device-history track. Any narrower account activity interface is a separate scope requiring owner-only access, existing MFA/session checks, bounded output, minimal data, privacy/retention approval and release approval.

## Cost
Published Free quotas: 500 MB database per project and 500,000 Edge Function invocations monthly; platform API/database log retention listed as one day, not a guarantee of audit table retention. https://supabase.com/pricing and https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations
No resource provisioned, no billing change, and no claim that organization-wide remaining invocation/storage budget was verified. Existing free capacity cannot create missing evidence. Reject self-hosting/migration, paid log drain, and auth-table trigger deployment for this scope.

No production access, database modification, schema installation, new simulation or formal deployment in R82. Preserve R44–R81 unchanged.
