# M003 integrated budget acceptance gate (not deployed)
Base f7bf1d256c430a665255cabb17c8f3f53108d832. The existing writer module was inspected at that SHA. Its INSERT payload includes owner, month, currency, amount, both category maps and a fresh token; UPDATE omits owner/month from body, filters owner/month/prior token, includes the fresh and expected token, and verifies returned fields. No automatic retry.

## Actual rollback-only Auth-Staging results
Used LIKE public.budgets INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES (structure only, no business row copies), mock account FK ON DELETE CASCADE, two UUID columns and independent Personal map, SECURITY INVOKER guarded trigger with lifecycle exception from the preceding review, and synthetic owner-only RLS. All 12 checks completed without error:
- All 53 existing currency codes inserted; unsupported currency rejected; negative total rejected.
- Exact new-writer INSERT and CAS UPDATE SQL-equivalent payload readback, including decimal amounts, same name in both maps, custom Personal key, currency change, and consumed expected token.
- Legacy default-filled upsert rejected without altering protected row; duplicate insert rejected; stale CAS returned zero rows.
- Exact clear payload returned zero and empty maps; legacy upsert after clear rotated token.
- Synthetic cross-owner RLS and integrated cascade isolation.
Independent metadata query verified schema/tables/functions absent. No existing business tables or real auth rows modified. No production SQL, deployment, paid resource, or manual CI run.

## Remaining gates and bounded test design
Existing Auth-Staging public.budgets has restrictive QA isolation and only a limited read policy, so do not change its policies or grant writes to it. Use a dedicated isolated fixture; never use real budgets. No dblink in staging, and single-call rollback fixtures cannot be shared by independent sessions. Actual HTTPS and concurrency require temporarily committed isolated objects, a real staging authentication context, and a separately approved setup/cleanup plan. Do not represent simulated JWT claims or SQL-equivalent requests as real HTTP.

Proposed limited validation:
1. Confirm free capacity, identify two existing authorized staging QA identities (no credential retrieval/exposure); require existing MFA. If unavailable, stop and obtain approval for dedicated identities.
2. Create an isolated test table with the exact copied constraints, independent synthetic parent rows, UUID guard and owner-only RLS; deny anonymous and all other identities. Restrict privileges and validity window at database level, no existing-table changes or general auth grants. If using a test schema via PostgREST would require broad API configuration changes, stop and use a separately reviewed narrow test endpoint instead. No service-role key in browser.
3. Run exact writer INSERT, SELECT, CAS UPDATE and clear requests against the isolated table; old default-filled upsert; two independent requests against the same old token (exactly one winner), duplicate insert race, cross-owner read/write/delete denial, invalid values, and readback. Use two separately authenticated sessions where needed. Limit rows, calls, and lifetime; no automatic retries. Test Auth deletion only with separately approved disposable identities, never delete existing QA or live users.
4. Revoke access, remove all fixture objects and synthetic rows, verify absence. If setup or cleanup fails, report and stop; no release. Real browser acceptance follows.
This is an acceptance proposal/evidence record, not a migration, live endpoint or grant change. No actual HTTPS, simultaneous sessions, real Auth account deletion or currency conversion arithmetic was executed in this round. Production release requires separate approval.
