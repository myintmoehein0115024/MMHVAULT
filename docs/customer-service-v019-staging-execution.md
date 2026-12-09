# Customer Service V0.1.9 — Auth-Staging execution record

Date: 2026-12-10
Approved SQL commit: 5fc16884382c9cf51924b821e01a6d7f2bd522dd
SQL blob: 13a24df602f826219d7971aaa08292f0a787661f
Target: MMHVAULT-Auth-Staging only, PostgreSQL 17.11.

## Observed evidence
Preflight: [{"server_version":"17.11","fixture_absent":true}]
Exact approved SQL executed in one call with five synthetic tables, six SECURITY INVOKER functions, T01–T44 assertion checks and BEGIN/ROLLBACK. No SQL error returned. Final result: [{"fixture_schema_removed":true}].
The connector did not expose individual assertion or NOTICE logs. Batch completion is evidence for the assertion block, not independent per-case output.
Separate postflight catalog query: [{"schema_removed":true,"remaining_relations":0,"remaining_functions":0,"remaining_sequences":0}].

## Scope and limits
Staff grant creation, duplicate and invalid identity rejection, active/expiry checks, grant renewal, disable/enable, epoch-based revocation of old simulated sessions, reassignment, scoped thread listing, reply receipt and revision checks, digest length, audit count, RLS flags and rollback exercised. Reply fixture records a digest and revision only; no actual message persisted or sent. Synthetic tokens are not real authentication. Real account provisioning, password setup/reset, actual MFA/RLS, simultaneous sessions and concurrency, secure server-side session binding, atomic production message persistence and browser/PWA acceptance remain unverified.
No real accounts, existing business/auth table changes, production DB calls, member data, emails, live APIs, paid resources or formal release. No permanent test objects or migration entry.
Published main before evidence commit: 242b8787dfc4068d357907259cc4785c6704495f.
