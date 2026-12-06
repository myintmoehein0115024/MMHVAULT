# M004 durable storage isolation regression

Approved base c6e9c48db07d76417d84549f24a9e5c6adeb3bf4. Existing Auth-Staging PostgreSQL 17.11 only. Executed a single rollback-protected synthetic fixture, saved as tests/maintenance-m004-durable-storage-qa.sql at e5a56f7895ffa686ff92dd5d8cf3ccb85c82313c. Six private fixture tables, four functions, two immutability triggers, identity sequence, two synthetic UUID owners (no auth.users rows). Added composite exact operation/record FK, non-null-safe exact receipt ID constraint, one unresolved operation per owner, guarded pending-to-committed transition and historical path update rejection. Simplified graph and node IDs are fixture representations only, not actual V11 data. Explicit 22 passing assertion groups returned, schema_removed true.

## Returned checks
1. Default closed schema, RLS and all eight table privileges.
2. Simulated MFA denial.
3. Owner isolation and direct write denial.
4. Three-level independent tree save and readback.
5. Stale device revision rejected.
6. Duplicate sibling and orphan denied.
7. Exact microsecond legacy version conflict.
8. Persist pending intent before ledger insert.
9. One unresolved operation, replay and payload conflict.
10. Pending blocks Manage mutation.
11. Failed commit leaves durable pending, no ledger/path/revision change.
12. Atomic commit exact bigint, amount, path and receipt.
13. Receipt-only readback and idempotent commit replay.
14. Rename/archive retains historical snapshot and blocks archived path.
15. Legacy link overwrite detected; independent history retained.
16. Legacy canonical root rename detected.
17. Restored compatible graph, separate same-category transaction.
18. Committed receipt and history updates rejected.
19. Exact operation-to-record foreign key blocks same-owner substitution.
20. Fixture linked ledger deletion fails closed.
21. Other owner cannot see history; same operation ID independent.
22. Ledger, path and journal consistency.

Pre/post independent catalog query: six named QA/candidate schemas absent, fingerprint d207f6e609c767d2355657d5a8f5017d unchanged for original transactions, personal_configuration, investments and custom_investments columns, constraints, policies, grants/RLS and triggers. No real financial or member rows accessed, no production connection, no auth changes, deployment, additional resources or paid CI. Cumulative historical 371 JS assertions and 74 explicit SQL checks (23+7+22+22), not rerun full suites. Earlier 24 assertion groups remain separate evidence.

## Limits and next gate
Persistence was observed inside one temporary transaction; no real cross-session durability, browser reload or concurrent device requests tested. Exact timestamp CAS and legacy overwrite tests use a simplified JSON fixture; cannot claim real V11 integration. JSON containment protects selected fields in fixture, including archived flag, but is not complete root/tree validation; root archival currently fails closed in this SQL candidate, unlike historical-compatible archived root detection in JS. Need full stable V11 validation, bound depth/count, Manage operation receipts, restore/reorder, full financial contract and actual balance lock; this test-only SECURITY DEFINER endpoint must not be deployed. Simulated claims are not real MFA. No cancellation/expiry of pending intents tested. Ledger deletion is intentionally blocked by fixture FKs, NOT an approved production change; owner deletion cascade and tombstones need a compatible lifecycle contract (real transaction id is sole unique key, no owner/id composite key). Existing user must retain edit/delete/account deletion abilities. Test-only privileged deletion can remove paths, so immutability claims limited to update guards and authenticated no-write grants. No actual save exposed. Next prioritize exact-ID native transaction lifecycle and actual V11 root/config CAS, prepare a scoped staging authenticated integration candidate with clear cleanup and test identity, then request separate approval for persistent staging objects. No production DDL or real activation.
