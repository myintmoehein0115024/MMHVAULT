# R60 — Capacity and native logout evidence review

Baseline: R59 e4ab32e. Isolated development only.

## Capacity
- Auth-Staging read-only pg_database_size returned 25,679,539 bytes (24 MiB rounded).
- Supabase public Free pricing lists 500 MB database, 1 GB object storage, 5 GB egress; Edge Function memory limit 256 MB. These are advertised limits, not measured remaining project quotas.
- DB-IP's official download page snapshot lists August 2026: 706,484 records, CSV 29.6 MB, MMDB 7.9 MB. This is a reference measurement from the publisher, not a local benchmark or a verified December release.
- Prefer evaluating MMDB with a pinned, audited reader in existing server resources. No dependency installed, no data imported, no new service. Do not download the dataset per request.
- CC BY 4.0 attribution and a link to DB-IP must appear wherever results are used/displayed. Preserve release and checksum metadata, and reject corrupt or stale data.
- Confirm actual artifact checksum and compressed/uncompressed size, memory, cold start, quota and deployment compatibility before rollout. No current country data is enabled.

## Logout evidence
- Upstream Supabase auth/internal/api/logout.go constructs a logout audit event with no explicit session ID in its traits argument, then chooses local/others/global revocation. This is upstream source review, not proof of the hosted staging runtime's exact payload.
- Do not correlate audit records by account alone, timestamp, browser or IP. Do not label disappeared sessions as explicitly signed out.
- Next staging test requires two explicitly designated synthetic accounts, two separate sessions for one account, native local logout and a metadata-only check of whether an authoritative session ID exists in the event. Do not access real member audit rows or retain JWTs. No synthetic accounts were created in R60.
- If exact correlation fails, leave history disabled pending a separately reviewed authoritative event design. No revocation logic, RLS, MFA, or production data changes.

Sources:
- https://db-ip.com/db/download/ip-to-country-lite
- https://supabase.com/pricing
- https://supabase.com/docs/guides/functions/limits
- https://github.com/supabase/auth/blob/master/internal/api/logout.go
- https://supabase.com/docs/guides/auth/audit-logs
