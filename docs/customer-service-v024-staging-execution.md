# Customer Service V0.2.4 — Auth-Staging execution record
Date: 2026-12-10
Approved SQL commit: 7a8c7ef2d43dc35857d8870978bd8db3138333de
SQL blob: 223d51d3955801ac94b59918664939b853e13c26
Target: MMHVAULT-Auth-Staging only, PostgreSQL 17.11.

Preflight: [{"server_version":"17.11","fixture_absent":true}]
Exact approved SQL executed once, six fixture tables, five SECURITY INVOKER functions, 40 numbered assertions, BEGIN/ROLLBACK. No SQL error returned; final result [{"fixture_schema_removed":true}]. The connector does not expose individual assertion logs; batch completion is the evidence, not independently logged cases.
Independent postflight: [{"schema_removed":true,"remaining_relations":0,"remaining_functions":0,"remaining_sequences":0}].

Scope: private synthetic credential references, account/IP/global reservation limits and bounded counters, clock rollback protection, session digest identity binding, credential revision and authorization epoch checks, three-session cap, expiration, logout, administrator-only reset/disable/enable, stale proof and old-session rejection, RLS flags and transaction rollback.
Limits: no real credentials or password hashes stored in this SQL, actual authentication/MFA/RLS identity enforcement, actual IP provenance, simultaneous sessions/concurrency, live server, browser, or provider bypass acceptance. SQL reservation clock is synthetic; production must derive server time and trusted IP, apply privacy-aware keyed identifiers and durable cleanup. Prior local Argon2id experiment remains separate from this database execution. No real account creation, authentication changes, actual password or member data access, production DB changes, paid resources or formal release.
Main observed 9a98465e75c8d0f1d40b31b1ecc3a35c1eac9259; admin blob de0760b5d08aa364692034de51de45538375b074. No main writes.
Next: combine existing verified fixture contracts into disabled server candidate and evaluate runtime/dependency compatibility and free quotas before any live integration. Explicit approval required for actual deployment or test identities.
