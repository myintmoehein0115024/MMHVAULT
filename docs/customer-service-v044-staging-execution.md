# V0.4.4 — Auth-Staging execution record
Date: 2026-12-10.
Approved commit 515c104c10cb08dcdbd6e3ef5c74b449527705b7; SQL blob 993d54e7fd75a7bbf0db7a50c424f0e3b8f8580f.
Target MMHVAULT-Auth-Staging, PostgreSQL 17.11.
Preflight: [{"server_version":"17.11","fixture_absent":true,"prior_fixture_absent":true,"security_fixture_absent":true,"message_fixture_absent":true,"prior_diag_absent":true,"prior_rpc_absent":true}].
Exact approved SQL executed once: five isolated fixture tables, four SECURITY INVOKER functions, 28 numbered assertions, explicit ROLLBACK. Returned [{"fixture_schema_removed":true}] without error. Batch completion evidence, not individual test logs.
Independent postflight: [{"schema_removed":true,"remaining_relations":0,"remaining_functions":0,"prior_fixture_absent":true,"security_fixture_absent":true,"message_fixture_absent":true,"prior_diag_absent":true,"prior_rpc_absent":true}].
Pre/post Edge Function inventories: 31 entries, names/IDs/versions/updated_at fields match; diagnostic probe absent. No function deployment, update or invocation. This does not prove source byte equality.
Coverage: synthetic admin AAL and enabled status, create pending disabled staff, operation idempotency/conflict, reset state and epoch, enable/disable, challenge invalidation, session revocation, sequential three-session cap, expired capacity release, isolation and subtransaction rollback, RLS flags and function ACLs.
Limitations: sequential tests only, not actual concurrent transactions; no real credentials, real MFA, trusted ingress, actual authenticated admin, provider mutation, live endpoint, persistent accounts or message delivery. Credential provider proof binding and actual reset reconciliation remain required. No actual staff accounts created, no real member records read, no existing auth/config/business-table modification, no production access, paid resources or release. Main observed 50febe9d891888988039a30d3260ee438db84b0f; no main writes.
Next: consolidate verified fixture results into implementation acceptance gate and assess actual isolated runtime/credential/MFA adapter readiness. Do not deploy synthetic authorization.
