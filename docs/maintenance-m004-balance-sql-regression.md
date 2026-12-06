# M004 isolated balance and shared-lock compatibility regression

Approved base 841c3b4b751ff591b3d7c2759ba20b52be8b31bc. Auth-Staging PostgreSQL 17.11 only, healthy existing project. Executed synthetic fixture in a private schema m004_balance_qa inside a subtransaction with forced rollback. Five tables, four functions and three guard triggers plus identity sequences, two synthetic UUID owners (no auth.users rows). No actual business rows or production connection. Fixture SQL recorded in tests/maintenance-m004-balance-compatibility-qa.sql at bd38ffe82ef6d9436661a720072ed64976f211b8. Connector explicitly returned 22 passed checks and schema_removed true.

## Returned checks
1. Private schema, RLS, all eight table privileges.
2. Simulated MFA read and save rejection.
3. Owner read, foreign balance and insert isolation.
4. No direct path or receipt mutation.
5. Ordinary ledger and both investment cost deductions.
6. Signed legacy sale less fees and costs.
7. Linked investment APP/DB discrepancy reproduced.
8. Missing legacy source account discrepancy reproduced.
9. Canceling differences still block nested save.
10. Both discrepancy types block new save.
11. Legacy tolerance preserved, new candidate strict.
12. Legacy transaction holds normalized owner/account advisory lock.
13. Legacy investment uses same account key and correct deduction.
14. Custom investment integrates with shared balance.
15. All three synthetic guards reject insufficient funds.
16. Legacy edit exclusions and custom same-account credit.
17. Atomic rollback restores ledger, path, receipt and balance.
18. New atomic save shares balance guard and preserves exact ID.
19. Idempotent replay and payload collision rejection.
20. Owner-scoped receipt readback.
21. Independent owner operation and account lock key.
22. Final atomic association cardinality.

Independent pre/post catalog reads confirmed all five named M004 QA/candidate schemas absent and identical fingerprint d207f6e609c767d2355657d5a8f5017d for existing transactions, personal_configuration, investments and custom_investments columns, constraints, policies, ACL/RLS and triggers. No actual member/financial rows read or changed. No auth changes, real bucket operations, persistent test objects, new resources, deployment or paid CI. 339 historical JS assertions unchanged, 52 explicit passing SQL groups across prior atomic 23, numeric 7 and current balance 22; older 24 assertion groups separately reported without intermediate count.

## Limits and next gate
The fixture replicates the reviewed balance structures and guard patterns, not live production function execution. Test-only definer function is explicitly owner/MFA scoped; it must not be copied as a production API. Simplified paths are fixture labels, not validated stable V11 IDs; fixture direct writer grants and composite FK are not proposed production permission/schema changes. Shared account lock compatibility observed in one backend using pg_locks and sequential old/new writers; real lock waiting, deadlock order, stable snapshot visibility and simultaneous device operations were not tested. Synthetic JWT claims are not actual authentication. Exact decimal projection is not actual JS floating arithmetic. Conservative discrepancy/tolerance block applies only to candidate; existing APP balance, guard tolerance and other writer behavior unchanged. Real affected accounts unknown. No actual financial or security policy change. Next prioritize durable owner-scoped storage and root-config CAS compatibility design, exact-ID edit/delete lifecycle, actual authenticated staging endpoint and UI wiring; explicit approval for persistent staging objects, real HTTPS/concurrency or production changes. No real activation until compatibility and existing financial safety gates satisfied.
