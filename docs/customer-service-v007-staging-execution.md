# Customer Service V0.0.7 — Auth-Staging execution record

Date: 2026-12-10
Approved SQL commit: ec0fc3ff0a7de4bba40fc3ace12bd3a7e3ee0e11
SQL blob: f4b791ccacbe3277f43886a9154abb31a86627be
Target: MMHVAULT-Auth-Staging only, PostgreSQL 17.11.

## Observed execution evidence
Preflight: [{"server_version":"17.11","fixture_absent":true}]
The exact approved candidate was executed in one SQL call, containing seven synthetic tables, four invoker functions, T01–T42 assertions, and BEGIN/ROLLBACK.
Connector returned no SQL error and final result [{"fixture_schema_removed":true}].
The connector did not surface individual assertions or RAISE NOTICE; successful batch completion is the evidence for the assertion block, not independently returned per-case logs.
Separate postflight metadata query: [{"schema_removed":true,"remaining_relations":0,"remaining_functions":0}].

## Scope
Composite owner/message identity, distinct read receipts, simulated staff grant expiry/revocation, simulated assignment revocation, cross-owner isolation and deletion isolation checked with synthetic fixtures.
No production database calls, real member data access, live endpoints, changes to existing business tables/authentication or additional paid resources. No permanent test objects or migration history entry. No release.
Real authenticated RLS/MFA, concurrent multi-session requests, real cross-device and browser/PWA acceptance remain unverified. Preserve prior interface and UI-only release gate.
