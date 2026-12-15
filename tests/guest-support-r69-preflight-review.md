# R69 — Auth-Staging connection preflight (closed; review only)

## Baseline
R68 e6b9cb9f3bc876b06b8fab123cd6a09fd44ae1b2 remains fixture-only. No deployment, new login role, credential, DDL, member data access, paid resource, or production connection is authorized. The R69 review queried only staging catalog metadata.

## Observed catalog results
- Current database postgres: PUBLIC has CONNECT and TEMPORARY.
- Among non-system schemas in the inspected scope, PUBLIC has USAGE on public only; no PUBLIC-executable functions (invoker or definer) or publicly granted relations/columns/sequences were found there.
- The inspected explicit default ACL entries in auth, cron, extensions, graphql, graphql_public, public, realtime, storage have no PUBLIC grantee. This is not a guarantee for every future object/owner: absent global default function ACLs fall back to PostgreSQL built-in defaults.
- Three existing R14 connect roles: NOLOGIN, NOINHERIT, zero memberships, zero executable functions outside guest schema within the non-system schema check, public schema USAGE but no CREATE; all inherit TEMP through PUBLIC.
- Candidate mmh_guest_fixture_r68 absent. No mmh_guest_* login role or database sessions observed.
- Prior R67 review: guest/staff/cleanup roles have 9/5/1 guest functions respectively; admin R49 wrappers separately enforce verified nonanonymous AAL2/admin/current session. Do not reuse staff or cleanup credentials.

## Blockers and review decisions
PUBLIC permissions are additive; revoking an individual role's grant does not negate PUBLIC. Do not globally revoke shared permissions or change shared default ACLs as part of this task. TEMP is an actual residual permission, not direct access to permanent member tables. Treat strict no-TEMP isolation as unfulfilled; if required, use a separately approved isolated environment where it can be enforced, or explicitly review the residual risk before any activation. No waiver is granted here.
R68's exact function allowlist is necessary but not sufficient: its outside-function scan excludes system schemas, and it does not test schema/database CREATE, TEMP, sequences, ownership or grant options. Any future preflight must check effective grants, ownership/dependencies, role memberships in both directions, fixed search paths, server connection identity, endpoint binding, TLS certificate validation, and cross-database CONNECT exposure. Recheck immediately before activation; stop on unexpected privileges. A login-role probe cannot run while the candidate is absent.

PostgreSQL VALID UNTIL is a password expiry, not a session cutoff. A one-hour bound must be an absolute deadline fixed before the test, not extended by reconnecting. Close each checkout; cap operation time by remaining deadline, reject before every operation, and disable all entry points before teardown. A client-side timer or checkout probe alone cannot guarantee server session revocation. Require an independently supervised cleanup path with ability to disable the candidate, revoke its exact grants, terminate only its sessions, remove only its fixture records using reviewed identifiers and remove the candidate after dependency checks. Pooler-side client/backend sessions must also be checked; a successful local close is insufficient. No blanket purge, DROP OWNED CASCADE, global grant changes, or cleanup of any other role. If cleanup authority or pooler verification is unavailable, do not enable the role.

## Future acceptance gates (not executed)
1. Confirm approved free staging project, exact endpoint and TLS hostname/CA, no production configuration, isolated fixtures and an absolute deadline.
2. Read-only privilege inventory and confirm no candidate role collision; obtain explicit approval for any subsequent temporary DDL/credential setup. Confirm a viable independent cleanup operator before opening a connection.
3. Verify effective privilege boundaries, exact nine allowed function signatures, no ownership or grant option and no unreviewed database/schema/object rights. Keep all existing roles NOLOGIN. Reject unexpected PUBLIC/default grants and document any separately approved residual privilege.
4. Test valid fixture guest message, admin R49 list/history/reply via legitimate staging AAL2 session, guest reply visibility, second guest isolation, denied non-admin/stale sessions, idempotency and session revoke; use simulated data only. Verify TLS and actual transport separately from mock results.
5. Test deadline and in-flight cancellation; teardown on success, failure or interruption. Disable candidate login/access, terminate candidate sessions including pooler connections, delete exact fixture identifiers, remove candidate and secrets, then independently re-read role/session counts and original ACLs. Failure to confirm cleanup blocks further deployment.
6. Record evidence without credentials or private content. Keep public website and all routes closed.

References: https://www.postgresql.org/docs/17/sql-createrole.html ; https://www.postgresql.org/docs/17/ddl-priv.html ; https://www.postgresql.org/docs/17/sql-revoke.html .
R69 is a review artifact, not an executable migration, real connection test or authorization to proceed.
