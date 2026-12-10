# V0.4.0 — Auth-Staging execution record
Date: 2026-12-10.
Approved commit 71c3c4a45b3f447ca54fe6f3294f68a0057663c6; SQL blob 4814e006827c11ea1678a9815cd859910f693e44.
Target MMHVAULT-Auth-Staging, PostgreSQL 17.11.
Preflight: [{"server_version":"17.11","fixture_absent":true,"prior_schema_removed":true,"prior_rpc_removed":true}].
Exact approved SQL executed once: four private fixture tables, one SECURITY INVOKER function, 24 numbered assertions and explicit ROLLBACK. Returned [{"fixture_schema_removed":true}] without error. Batch completion is evidence for assertions, not separately reported per-test logs.
Independent postflight: [{"schema_removed":true,"remaining_relations":0,"remaining_functions":0,"prior_schema_removed":true,"prior_rpc_removed":true}].
Independent Edge Function list count 31, mmh-cs-v032-kdf-probe absent. Count only, not full version/identity comparison.
Scope: simulated actor/epoch validation, ownership, staff assignment, revocation, disabled staff, closed thread, revision conflict, duplicate receipt, message/audit atomicity, rollback and no grants for anon/authenticated/service_role. RLS enabled on four fixture tables; no real role-switch or actual MFA/identity acceptance. No independent concurrent transactions, durable production persistence, real message delivery, browser or actual staff account. No real accounts, production access, live endpoints, new paid resources or release.
Main observed 51c24789027f9ec3a9fffd60204e63915465143a. No main writes.
Next: server-side verified identity boundary, actual permission enforcement design and separate approval for staging activation. Do not use caller-supplied actor or epoch as trusted authentication.
