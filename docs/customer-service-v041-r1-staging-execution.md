# V0.4.1 R1 — Auth-Staging execution record
Date: 2026-12-10.
Approved commit d64f3c7be1425691a6b9da53e012776d29178e42; SQL blob c151a6b0124f155fffcddbb249940511de548271. Verified exact single CASE-parenthesis correction against original b79b2c6f2f7c533f51d4596458f90735f1532829 (original execution returned 42601; independent cleanup confirmed).
Target MMHVAULT-Auth-Staging, PostgreSQL 17.11.
Preflight: [{"server_version":"17.11","fixture_absent":true,"prior_fixture_absent":true,"prior_diag_absent":true,"prior_rpc_absent":true}].
Exact approved R1 SQL executed once: six isolated fixture tables, two SECURITY INVOKER functions, 26 numbered assertions, explicit ROLLBACK. Returned [{"fixture_schema_removed":true}] without error. Batch success is evidence for assertions, not separate per-assertion logs.
Independent postflight: [{"schema_removed":true,"remaining_relations":0,"remaining_functions":0,"prior_fixture_absent":true,"prior_diag_absent":true,"prior_rpc_absent":true}].
Pre/post Edge Function count 31; diagnostic probe absent. Count only; no full identity/version comparison.
Scope: synthetic session digest, MFA flag, credential epoch/revision, expiry, revocation, reset and disabled status, IPv4/IPv6 fixture rule evaluation, assignment, duplicate write and audit persistence, RLS flags and no application-role grants. No verified ingress IP, real password or MFA challenge, actual user authentication, concurrent independent transactions, durable production storage, browser or live message delivery. Future trusted server must derive session and IP; never accept client claims as trusted.
No real staff created, production access, live endpoint deployment, existing auth configuration changes, paid resources or release. Main observed 50febe9d891888988039a30d3260ee438db84b0f; no main writes.
Next: reviewed server-only authentication adapter and credential/MFA/ingress boundary with explicit authorization before staging activation. No repeated SQL required for this completed scope.
