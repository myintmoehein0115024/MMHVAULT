# V0.13 replay runtime authority — review candidate, not installed
Baseline: approved closed install 3b1f509; Auth-Staging structural readback confirmed two FORCE RLS tables, one invoker function and no replay worker. Main observed bce5a34558fcd487bb15031e2042b0dc1634ef87. No database writes in this review.

## Required separation
The existing consume(text,bigint) is SECURITY INVOKER. Granting a runtime login its underlying DELETE and UPDATE privileges would allow direct modification outside the serializing function. Do not activate that design. Retain the existing function and tables. A new private, narrowly scoped wrapper may run as a dedicated non-login, non-owner-of-tables executor with only the privileges needed for this routine. The separate future runtime login must have no table, column or internal consume privileges. Neither role may be superuser, bypass RLS, create roles/databases, replicate, or inherit other roles. No public RPC and no service_role credentials. The proposed wrapper must check exact session_user (direct PostgreSQL identity, not a browser JWT or caller-supplied identity) and exact executor current_user, enforce the closed activation gate, use a fixed pg_catalog search_path with pg_temp last, use fully qualified static SQL and verify TLS at the connection layer. Do not use an existing privileged owner for the wrapper.

## Installation constraints
New roles remain NOLOGIN, no password, no real connections. Existing gate remains empty. Keep all existing objects, grants, roles, auth and production unchanged. No temporary membership or schema CREATE grant to an existing role without a separately reviewed authorization. PostgreSQL 17 function ownership transfer requires an authorized installer with SET ROLE ability and schema CREATE for the destination owner; do not assume the managed postgres role is a superuser. Check install/ownership feasibility first. Any SQL proposal must include atomic revocation of temporary privileges, verification of exact role membership edges and external schema/column/function access, and a RESTRICT-only rollback. No install until explicit approval.

## Actual metadata observations
Non-system PUBLIC grants: seven relation ACL entries across cron and extensions; both namespaces lack PUBLIC USAGE. One non-system schema has PUBLIC USAGE, zero callable non-system functions via PUBLIC USAGE + EXECUTE in the aggregate check. These counts do not establish complete effective role permissions; include column ACL, role inheritance, database/schema CREATE and new-object default ACL checks before activation. No row-level member information read.

## Integrated acceptance gates
1. Owner/executor has no BYPASSRLS and does not own either table; wrapper owner and search_path exact.
2. Runtime cannot read, insert, delete or update either table or execute internal consume, including column grants.
3. No application role can reach wrapper, internal function or tables; no other service has membership in executor or runtime.
4. Gate empty => no authorization; non-login roles remain closed.
5. Separately approved synthetic activation: valid TLS certificate, exact direct identity, atomic nonce claim, concurrent replay, uncertain commit and bounded retention.
6. After activation expires: revoke login/connection permissions, close existing connections, confirm zero access and preserve unexpired replay protection. No real credentials in GitHub or chat.
7. Only then integrate actual staff login, IP rules and conversations; no release before approval.

References: https://www.postgresql.org/docs/17/sql-createfunction.html and https://www.postgresql.org/docs/17/sql-alterfunction.html .
This is a review record and implementation constraint, not an executed migration, not proof of live connectivity, and not permission to activate.