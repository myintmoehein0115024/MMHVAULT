# R73 — staging connection and independent cleanup implementation review (closed)

Scope: planning only; no database writes, login role creation, credential configuration, deployment or new paid resources. Preserve R68–R71 and existing staging workloads. Production remains out of scope.

## Verified preconditions
- Existing Netlify Free guest site is ready, but a ready deploy is not proof of functional guest support.
- Auth-Staging PostgreSQL database postgres: pg_cron 1.6.4; metadata reader/database owner postgres can call cron.schedule(text,text,text) and cron.unschedule(bigint).
- One existing active Cron job; zero guest-named jobs. Do not modify existing job.
- Database ACL: PUBLIC CONNECT and TEMP; 9 LOGIN and 41 NOLOGIN roles have effective TEMP. Zero mmh_guest_* login roles and active guest sessions at review time.
- Shared Supavisor session mode on 5432 is a documented IPv4 alternative. Actual custom-role authentication, TLS endpoint and pooler eviction remain unverified. No paid IPv4 add-on.

## Decision gate: PUBLIC TEMP
PUBLIC privileges are additive. An individual REVOKE cannot deny a grant inherited from PUBLIC. NOINHERIT does not remove PUBLIC rights. R71 strict no-TEMP gate remains closed.
Option A: genuinely isolated test database/environment with independently approved cost and permission feasibility; verify all required guest/admin objects and network support there before proceeding. Not provisioned.
Option B: only after separate approval, assess a staging-wide TEMP ACL change. Record exact original ACL including grantors and grant options, all effective privileges and role memberships, and all existing consumers. Determine whether named grants can preserve every existing consumer while excluding the proposed role (including transitive membership); document future-role behavior and platform-managed role limitations. If exact preservation or rollback cannot be demonstrated, reject this option. No change to production, no blanket revoke of other privileges. A rollback-only catalog experiment (separately authorized) cannot prove runtime behavior across real connections; separately test staging workloads before any committed change.
Option C: explicitly review and approve a different threat model retaining TEMP; only after checking fixed search paths, qualified references, all definer dependencies, temporary-schema shadowing and resource abuse. This is not strict no-TEMP isolation; no waiver or relaxation is approved in R73.
Prefer A if it is feasible at zero added cost; otherwise stop for a specific decision rather than silently choosing B or C.

## Staged implementation gates (future approval required)
1. Snapshot staging ACLs, roles, candidate absence, existing Cron jobs and dependencies; use synthetic run identity, one fixed <=1-hour absolute deadline and fixture identifiers. Verify current free quotas and independent recovery operator; abort on unknown cost or role collision.
2. Resolve TEMP gate first. Design a separate NOLOGIN candidate and exact nine guest function privileges, no staff/cleanup membership or permanent object ownership, fixed trusted search path, no grant options or unrelated schema/data access. Check every effective permission including cross-database CONNECT. Preserve seven existing roles as NOLOGIN. No generic SQL or service-role credential in guest runtime.
3. Before candidate login can be enabled, design and separately authorize a durable lease ledger and narrowly scoped cleanup mechanism. Cron scheduler must be independent of Netlify process and test session. Scheduling ability of postgres does not demonstrate least-privilege execution or cleanup authority. Verify actual job execution identity, private schema access, candidate-only role management and termination rights, fixed run identity and scope, bounded execution and atomic fencing. Do not grant unrestricted role administration or signalling to the guest. If a suitable restricted operator cannot be established, keep closed.
4. Only after separate approval and successful cleanup preflight, supply a short-lived staging-only secret through provider secret storage, never through repository or chat. Verify endpoint/project binding, CA and hostname TLS checks, exact session/current role, absolute deadline and expected rights on each checkout. Fail closed on any mismatch. No deployment from this review.
5. Actual joint acceptance: legitimate staging admin with MFA; guest starts session, sends fixture text, admin sees fixture email and replies, guest receives reply; second guest isolation; non-admin and stale-session denial; duplicate request and expiration tests. Email remains unverified unless actual email verification is demonstrated. Confirm closed routes outside authorized test.
6. Cleanup: fence access, disable candidate login, revoke exact privileges and invalidate secret, terminate only identified candidate sessions, verify backend and pooler client session absence separately; delete exact fixture records, remove candidate after checking dependencies, verify original ACL and roles and original Cron job. Retain independent cleanup capability until readback proves success, then unschedule only the new job and remove its owned test artifacts. Never use global pooler disconnect or broad purge. If provider cannot demonstrate candidate-specific pooler eviction, stop and reconcile manually; database session count alone is insufficient.
7. Rollback any separately authorized TEMP change using the captured grantor/grant-option baseline, removing only test-added grants and restoring original PUBLIC TEMP grant; independently compare effective privileges and run regression checks for existing workloads. Do not remove pre-existing jobs, roles, records, or permissions. A failed cleanup or ACL mismatch blocks release.

## Unresolved
No actual role, credential, isolated database, durable ledger or Cron job was created. No provider-level pooler termination or actual communication was exercised. No proof that a separate database is supported by this free managed setup. R73 is an implementation review, not an executable migration or authorization for changes.

References:
- https://www.postgresql.org/docs/17/ddl-priv.html
- https://www.postgresql.org/docs/17/sql-revoke.html
- https://www.postgresql.org/docs/17/sql-createrole.html
- https://supabase.com/docs/guides/database/connecting-to-postgres
- https://supabase.com/docs/guides/database/connection-management
- https://supabase.com/docs/guides/cron
