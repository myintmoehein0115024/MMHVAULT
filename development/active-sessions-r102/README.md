# R102 — Storage and Realtime revocation boundary

R101's 41 real HTTPS checks remain valid for Auth and the Data API. R102 **does not release remote termination**. Main remains `4dfba3099d9c80a0ed4886652c5ed5b03bc3fae7`. No production database edits, real member records, existing audit logs, or paid resources were used.

## New real HTTPS evidence
- Production read-only catalog: 3 private buckets (receipts, mmh-feedback, mmh-business-assets), 12 Storage policies, 3 published public tables (transactions, investments, exchange_rates). Main application uses signed receipt and support URLs; admin feedback uses 600 seconds; legacy Business uses single/batch signing with 604800 seconds (7 days). These are observed code TTLs, not proof of maximum already-issued client-generated TTL.
- Existing Auth-Staging: 17 HTTPS checks, 16 passed. Active upload, upsert, authenticated download, owner/foreign/anonymous separation, active single/batch signing and signed upload denial, listing, revoked upload/upsert/delete and retained caller access verified. **Revoked download on previously requested URL returned HTTP 200: failed security assertion.**
- Focused cache probe: same previously-requested URL remained HTTP 200 with HIT; distinct cache key rejected (HTTP 400, DYNAMIC); active caller still receives bytes. The linked Supabase KB documents CDN caching until access-token expiry. A request Cache-Control header did not unblock this case. This is not a release-ready guarantee.
- Exact fixture objects deleted through the Storage API; all nine cleanup counts zero. No provider audit records deleted.
- Metadata/source scan covered the 9 active production Edge functions. Lexical indicators are not a full authorization audit. No function was deployed or invoked in production.

## Candidate proposal (not wired, not deployed)
`candidate-storage-policy.sql` intentionally ends with rollback. It adds a restrictive operation guard to preserve the existing MFA/owner constraints while blocking authenticated direct reads and new signatures; preserves list/upload/update/remove. It depends on R100's reviewed session-existence helper and the already-present MFA/session/admin helpers. Do not run in production. Add no service-role credentials to client files.
`proxy/index.ts` and `proxy/proxy-core.mjs` propose a same-project Edge download endpoint: accept user JWT, make an authenticated RPC authorization decision, use server-only credentials to obtain the exact approved object, recheck authorization before returning bytes, size limit and extension/path validation, no redirect/signed URL/no-store. Authorization must match the existing owner prefix and feedback admin privilege. Six offline code contract checks passed, not a real deployed proxy. No runtime source file changed.
Before cutover: independently verify the proxy using genuine staging accounts including MFA, wrong owner, feedback admin, stale JWT, caching, fresh/same URLs; check client lifecycle and revoke blob URLs on close, owner change and logout. Existing cache entries and old bearer links require separate remediation. In particular **never rotate global keys, purge prod CDN, move files, or alter publications without approval**. Do not assume 7 days is the maximum historical TTL. A downloaded copy cannot be recalled.

## Realtime
Existing app callbacks ignore payloads and request a refresh. Replace direct Postgres Changes subscriptions with coalesced, single-flight, visible/online-only polling (proposed 60 seconds plus focus/online refresh, no polling while hidden or bulk mutation). Every refresh uses R101 session gate and retains owner/epoch checks. Verify notification/data consistency, request volume/free limits, account switch, offline/resume and old client behavior before narrowly removing only the 3 app tables from the publication. Do not treat client unsubscribe or event-type filtering as server protection; DELETE events differ from normal RLS and private-channel permission cache can outlive revocation. Keep all current runtime behavior until verified.
  
## Reproduction (only if separately needed in existing Auth-Staging)
01 setup + 02 revoke creates exclusive synthetic users and fixture-only Storage RLS, never production. Verify there is no prior fixture object/UUID/schema/HTTP extension first. Run 03 and 04 with a staging publishable key substituted in memory; 04 deletes the exact fixture files via Storage API at the end. If any error, clean exact objects through Storage API as active fixture owner before removing auth users (never delete storage metadata directly). Run 05 cleanup and 06 verify; expected every count zero. No secret/JWT recorded.
  
Docs: https://supabase.com/kb/troubleshooting/storage-private-bucket-files-still-accessible-after-remove-access-or-logout
https://supabase.com/docs/guides/storage/security/permissions
https://supabase.com/docs/guides/storage/serving/downloads
https://supabase.com/docs/guides/realtime/postgres-changes
https://supabase.com/docs/guides/realtime/authorization

Release gate remains **false**. Next: real proxy endpoint + frontend compatibility and targeted realtime migration, not re-running earlier simulation or 41 HTTPS checks.
