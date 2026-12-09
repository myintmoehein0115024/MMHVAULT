# Customer Service V0.2.2 — Auth-Staging execution record
Date: 2026-12-10
Approved SQL commit: 6e04d0c42689e009bf967b2906607c49cd7e2b8c
SQL blob: 02294c41d1062b6143d9c9f009f6de97f8e82c83
Target: MMHVAULT-Auth-Staging only, PostgreSQL 17.11.

Preflight: [{"server_version":"17.11","fixture_absent":true}]
Exact approved SQL executed once, with six fixture tables, eight SECURITY INVOKER functions, 50 numbered assertions and BEGIN/ROLLBACK. No SQL error returned; final result [{"fixture_schema_removed":true}]. Connector does not expose individual assertion/NOTICE output; batch success is evidence for the assertion block, not independently logged cases.
Independent postflight: [{"schema_removed":true,"remaining_relations":0,"remaining_functions":0,"remaining_sequences":0}].

Scope: synthetic IPv4/IPv6 and CIDR policy, mapped IPv4 normalization, deny precedence, trusted-ingress signal, staff isolation, admin-only operations, session epoch and admission checks, reset operation ID and pending lock, synthetic provider confirmation, old session re-admission rejection, login history access and read-triggered pruning (7 days/200 records), RLS flags, invoker functions and rollback.
Limits: no actual network ingress IP measurement, actual MFA/RLS identity enforcement, real password change, provider session revocation, concurrent execution, live endpoints, or browser/PWA acceptance. Read-triggered cleanup is not scheduled cleanup or a strict insert cap; retention values provisional. Actual provider self-service credential changes must be blocked by server architecture, not merely absent UI. No real accounts, passwords, IP blocks, member data, emails, production DB/auth changes or deployment. No extra paid resource used.
Main observed 9a98465e75c8d0f1d40b31b1ecc3a35c1eac9259; admin blob de0760b5d08aa364692034de51de45538375b074. No main writes.
Next: candidate server-only credential/session boundary, trusted ingress and provider policy review; separately approve any real test identities or deployments.
