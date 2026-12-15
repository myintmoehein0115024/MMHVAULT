# R59 — Session region and historical device details (design gate)

Status: isolated development only. R58 is the baseline. This document does not authorize deployment, database writes, or disabling any authentication control.

## Region lookup
- Use an offline DB-IP Lite country dataset only after confirming distribution terms, attribution, and existing free storage/compute headroom. Official source: https://db-ip.com/db/lite.php.
- Resolve only the session's server-recorded IP after the existing verified-account authorization. No user-supplied arbitrary lookup endpoint; no third-party IP lookup, browser location permission, or client IP upload.
- Country-level result is approximate; VPN/proxy results may differ. Do not invent city or region. Unknown/missing/stale datasets and private/reserved addresses must show unavailable. Define and test a reserved-address policy before integration.
- The isolated synthetic test in tests/active-sessions-r59-offline-geo.mjs proves parsing and range matching, not live data accuracy, resource capacity, or production readiness. Do not include its fixtures in application results.
- Validate the complete dataset and measure its size, parse/index memory, and update cost before choosing deployment storage. Preserve the previous valid dataset if an update is invalid. Do not add a paid service or enable a scheduled importer without approval.

## Historical device details
- Auth audit events are not a reliable substitute for historical session records: most login/sign-out events omit IP, and the audit table has no dedicated session_id column. Reference: https://supabase.com/docs/guides/auth/audit-logs.
- Never infer sign-out from a missing active row, or join events by IP, time proximity, browser name, or guessed identifiers.
- Before any implementation that persists data, verify with synthetic accounts whether an authoritative event can be correlated to its exact session. If not, leave historical devices unavailable rather than constructing inaccurate rows.
- Proposed future record: opaque server-owned identity, owner, verified event type, server event timestamp, and only necessary device details from that same session; country/IP optional. Do not retain tokens, raw audit payloads or recovery credentials. A retention and deletion policy requires separate approval.
- Future read path must derive ownership server-side, preserve existing MFA and account isolation, reject anonymous and cross-account access, and never expose raw auth tables. Test with two isolated synthetic users; do not read member rows.
- A sign-out history view is informational. It must not add or enable remote single-session revocation. No retroactive backfill without an authoritative source.

## Release gates
1. Offline dataset/license and free resource capacity verified.
2. Exact session correlation proven with synthetic events; privacy/retention scope approved if persistence is necessary.
3. Read-only permission and account-isolation tests; REST compatibility; responsive, three-language and PWA checks.
4. Explicit release approval. No production or staging schema changes in R59.
