# M004 — M019 native integration and release prerequisites

Base e81ac1c6123038bf375e87dbae276627a9cb14a3 (detached integration candidate). Read exact app.html blob edd24f2a4cf402a8b7a72a026372d8193bb478f7 at lines 15475–15522, 23808–23822, 23998–24030. No source/runtime changes.

## Verified native blockers
- addTransaction calls getUser, inserts transactions and obtains id, then calls onLedgerInserted separately. It has no durable operation receipt tied atomically to the insert. Do not introduce a second insert on retry, coerce unsafe numeric IDs, or advertise confirmed subcategory save after the ledger alone confirms.
- safeConfig reconstructs known fields; existing cloud sync updates config using owner and updated_at CAS. Do not hide nested state in unknown JSON fields or replace current config writer. Keep existing separate-column candidate closed until legacy write preservation and server mutation/receipt authority are verified.
- Existing Manage renderer, transaction selector and port are unmounted; source-level separation is not APP integration or real persistence.

## Provider evidence and narrow next decision
Supabase KB updated 2026-11-04 (https://supabase.com/kb/troubleshooting/permission-errors-when-granting-custom-roles-access-to-the-auth-schema-9e32e7) was retrieved with substantive text: hosted postgres cannot delegate Auth schema usage; narrowly scoped definer functions in controlled schemas are documented alternatives, and app-owned coordination is preferred over managed Auth row locks. This is general guidance, not approval of a concrete M004 function. Sessions/signout documentation https://supabase.com/docs/guides/auth/sessions and https://supabase.com/docs/guides/auth/signout describes remaining JWT validity; session existence checks alone cannot establish revocation/commit order. No new discussion #54979 reply verified. Existing guard body remains unverified; no attempt to retrieve withheld content or elevate privileges.

Exact question for provider clarification (draft only, not sent): On hosted Free, can an existing authenticated AAL2 request be authorized for one application-owned atomic mutation and operation receipt such that revocation committed first prevents a later mutation commit, without direct custom-role Auth schema grants, runtime postgres/service-role credentials, or changes to managed Auth? What supported mechanism covers session deletion, factor removal and account revocation, and what ownership/ACL/transaction guarantees are documented? If unsupported, please distinguish the standard request-time authorization guarantee from transaction-serialized revocation.

## Release order (no new permissions authorized)
1. Establish supported session and storage boundary under current guarantees, or hold. Confirm actual test identity and free quota. Do not execute SQL or create endpoints under this review.
2. One separately approved integrated staging acceptance: actual verified two-owner AAL2 requests, current session/revocation ordering, direct DML denial, immutable command/receipt, response loss and same-owner read-only recovery, exact ID and legacy preservation; independently read back and clean up. No extra financial insert.
3. After step 2, wire Manage view and Transaction selector to verified owner/session/config snapshots and native form lifecycle; wire confirmed paths only to reporting/Budget/Future. Verify root/session transitions, no duplicate submit, cache version and M019 export compatibility in full app. No activation before prerequisites; keep offline fixture frozen.
4. Production compatibility review and separate explicit release authorization. Preserve production data, auth, finance model and M018/M019. No paid resources.

Disposition: no additional synthetic test count or claim of cloud implementation; no branch update, production SQL, Auth call, privilege change, deployment or paid resource. M020 and unrelated maintenance remain paused.