# Customer Service V0.1.3 — Auth-Staging execution record

Date: 2026-12-10
Approved SQL commit: b5fa89d11733c2b4e1ce660be11caf4bd52a9249
SQL blob: 1f6c5e488df223f9abc1f3ff89272f56f48200cf
Target: MMHVAULT-Auth-Staging only, PostgreSQL 17.11.

## Observed evidence
Preflight: [{"server_version":"17.11","fixture_absent":true}]
Exact approved SQL executed in one call, containing four synthetic tables, four SECURITY INVOKER functions, T01–T45 assertions and BEGIN/ROLLBACK. No SQL error returned. Final result: [{"fixture_schema_removed":true}].
The connector did not surface individual assertion logs or NOTICE; successful batch completion is the evidence for the assertion block, not independent per-case output.
Separate postflight metadata query: [{"schema_removed":true,"remaining_relations":0,"remaining_functions":0}].

## Scope and limitations
The fixture exercised default-off settings, hard paid_allowed=false constraint, owner and thread checks, synthetic eligibility flags, UTC day/month and member quotas, serialized reservation and settlement, duplicate request IDs, concurrency admission limits, takeover and settings epoch invalidation, unknown outcome locking, no refund/retry, RLS flags, and rollback. No actual AI provider, notification, message delivery or real concurrent sessions used. Production authorization, verified provider eligibility/billing, trusted server clock, unresolved request reconciliation, retention, real authenticated RLS and simultaneous multi-session tests remain open.
No existing business/auth table changes, production database calls, real member access, paid resources or release. No permanent fixture objects or migration entry. Preserve existing UI and authorization release gates.
