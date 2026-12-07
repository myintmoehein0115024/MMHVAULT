# M004 transaction lifecycle isolated SQL regression

Approved candidate 3494e3b2399c28e67b1a85c6e9f4402d9bf27c2c. Executed exact approved fixture tests/maintenance-m004-lifecycle-qa.sql, blob e410e3a3435a5331f6d533c014481e9a40220d2e, once on existing healthy Auth-Staging PostgreSQL 17.11. No production connection. Eight temporary fixture tables, five functions, three triggers and identity sequence in private m004_lifecycle_qa, two synthetic UUID owners, no auth.users rows. All 19 explicit groups passed and schema_removed true returned.

## Returned checks
1. Private schema and least privilege.
2. ID-only foreign key plus owner and canonical binding.
3. Simulated MFA denial.
4. Owner isolation and no direct sidecar write.
5. Exact microsecond record and configuration CAS.
6. Explicit valid selection required.
7. Ordinary edit retains path with monotonic version.
8. Idempotent edit replay and payload conflict.
9. Edit rollback preserves row, path and revision.
10. Atomic explicit recategorization.
11. Delete rollback restores ledger, path, receipt and foreign refs.
12. Delete removes path and redacts prior financial receipts.
13. Legacy SET NULL and CASCADE preserved.
14. Delete replay does not recreate a transaction.
15. Old client direct delete cleans sidecars.
16. Bulk confirmation and rollback.
17. Delete All owner-only and idempotent.
18. Deleted exact ID cannot be reinserted.
19. Account deletion removes markers and all fixture sidecars.

Independent pre/post catalog checks: all seven named M004 QA/candidate schemas absent; matching fingerprint d207f6e609c767d2355657d5a8f5017d for existing transactions, personal_configuration, investments and custom_investments columns, constraints, RLS policies, grants and triggers. No live member/financial rows accessed, no real auth or storage changes, no persistent resources, no paid CI or release. Historical 404 JS assertions and 93 explicit SQL groups (23+7+22+22+19); previous suites not rerun; earlier 24 assertion groups separate.

## Release limits
Only synthetic tables, simplified path catalog and single session. Legacy direct delete, wallet SET NULL, Life Fund CASCADE and owner purge are fixture analogues, not actual production actions. Lifecycle fixture has no actual balance guard, real V11 config update or true MFA/HTTPS; legacy direct edits, pending journal cancellation, real attachment cleanup, mixed-writer lock order and simultaneous requests remain open. Minimal tombstone/receipt redaction and bulk revision strategy remain candidate decisions; retention policy and actual account deletion compatibility need explicit review. No actual APP activation.

Next prioritize actual native Manage/Add/History UI wiring in independent branch with a default-closed, explicit synthetic staging adapter; integrate read-only reporting and exact string ID paths rather than another standalone prototype. Actual authenticated persistent staging endpoint requires separately scoped approval and real security tests. Main remains M003. No database work beyond approved fixture and metadata checks.
