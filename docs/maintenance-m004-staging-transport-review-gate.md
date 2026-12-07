# M004 staging-only authenticated transport review gate

Baseline 04ca582b4d139ad443f521d0d531a88ce568c0da; lifecycle evidence efffd55. Review proposal only: no deployment, database connection, migration, live account, production configuration or enabled native bridge. Existing synthetic host expressly rejects real sessions; do not relax that guard or reuse fixture definer functions. Separate staging-only transport and host lifecycle must be implemented and tested before authorization to deploy. Actual V11 staging configuration and available quota still need verification without reading credentials or member rows.

## Proposed interface (not yet implemented)
Use a dedicated staging-only, explicitly opted-in synthetic workspace, with real staging authentication solely to prove owner isolation. Map each approved test identity to one server-generated synthetic workspace; reject all others. Never accept user-supplied owner, project URL, environment or authorization level. No reads/writes to existing financial, auth or configuration tables. No production fallback. Native ledger submit remains blocked throughout the independent preview, including failures, remounts and logout. Existing real APP remains unchanged.

Operations: GET snapshot (revision as exact string, nested category IDs, display paths); GET bounded pending receipts (owner scoped, paginated); POST save category configuration (operationId, expectedRevision, strictly validated tree); GET operation receipt by exact UUID. All responses no-store. No financial commands, Delete All, real attachment access or account deletion endpoint. Synthetic history is read-only. Stable IDs are strings end-to-end; tree rejects cycles, orphans, duplicate IDs, invalid roots and excess depth/size. Exact V11 category mapping and legacy compatibility must be validated before coding; do not overwrite legacy configuration.

## Authorization and transaction contract
Verify staging origin and fixed project identity server-side, verify user JWT and active session, require verified aal2 and explicit expiring allowlist for two existing staging test identities. Reject anonymous, wrong-project, expired, revoked and non-allowlisted sessions before data access. Never rely on browser flags or editable user metadata. Keep platform JWT verification enabled where applicable and independently verify actual user authentication; use caller-scoped access, not service role in the browser. Private dedicated objects and minimum grants with owner-bound RLS or equivalently reviewed private entrypoint; deny direct unapproved writes. If the installed environment cannot meet these gates, stop. No real user data in logs or URLs. Do not add dependencies or change existing auth settings without review.

Server-side single transaction: serialize per workspace, check operation identity + canonical payload, check exact revision, validate and persist synthetic tree, increment revision once, store receipt. Same operation and same canonical payload returns recorded result without another write; different payload rejects. Stale revision returns conflict without mutation. Transport timeout is unknown, not failure: discover receipt before retry; if not found retry same operation only while scope remains active. Rejected or expired scope cannot replay; browser must invalidate pending callbacks on owner/session change. No retry loop or localStorage containing tokens or financial data. Define retention and redaction before real integration.

## Proposed bounded staging session
Separate approval required after implementation review. Proposed maximum 30 minutes; two designated existing MFA identities; at most 40 application requests accepted by the server and 8 synthetic configuration mutations total (including retries in request count); no automatic retries, no cron, no new paid resources. Atomic request counter with expiry gate; rejection never permits a mutation. Confirm remaining free quota beforehand; gateway and Auth traffic not covered by application counter. Do not claim total network requests are capped by that counter. Default closed; fail closed on missing limit or verification. Pre/post catalog compare, record only counts and pass/fail, close access first, remove dedicated endpoint and synthetic objects, verify cleanup and no existing-table changes. No actual identity creation or credential reset included.

## Acceptance gates (planned, not executed)
1. Default closed and wrong project rejected.
2. Anonymous, aal1, invalid or expired JWT rejected.
3. Revoked session and non-allowlisted identity rejected.
4. Two authenticated test identities cannot read or mutate each other's workspace.
5. Direct object access and owner spoofing rejected.
6. Save and reload nested synthetic configuration across two sessions.
7. Concurrent expected-revision conflict: one winner.
8. Exact replay and conflicting payload replay.
9. Lost response, receipt discovery and safe recovery.
10. Invalid tree and size limits; no partial writes.
11. Injected transactional failure preserves previous state and receipt invariants.
12. Logout, owner switch, host replacement and stale callbacks.
13. Native financial submit stays blocked; real APP unaffected.
14. Request cap, mutation cap, expiry and simultaneous limit race.
15. Cleanup, no remaining test grants or objects, unchanged baseline metadata.
16. Real browser desktop and iPhone/PWA responsive layout, with synthetic data only.

References reviewed: https://supabase.com/docs/guides/functions/auth ; https://supabase.com/docs/reference/javascript/auth-mfa-getauthenticatorassurancelevel ; https://supabase.com/docs/guides/database/postgres/row-level-security . Changelog markdown could not be retrieved; must recheck version-specific behavior before implementation. API transport choice and retention remain review decisions; no endpoint contract is activated. Historical counts unchanged: 426 distinct JS assertions and 93 SQL groups per milestone. No tests run by this documentation commit.
