# M004 atomic save PostgreSQL isolation regression

Approved candidate 189a9edf914ba843e1f9fea1357012656025c73a. Auth-Staging PostgreSQL 17.11 only. Preflight verified expected executor, no test schema collisions and matching prior catalog fingerprint. One DO block created a private, transaction-local-in-effect fixture schema m004_atomic_qa inside a subtransaction: eight fixture tables (accounts, state, roots, nodes, ledger, root_links, paths, receipts), one identity sequence, three fixture functions, two synthetic owner UUIDs. All tables RLS enabled; authenticated SELECT only on five readback tables, no direct mutations; anon and service_role denied fixture access. Test-only definer function uses fixed search_path and owner from auth.uid() plus synthetic AAL2, not an actual production endpoint. Final intentional exception rolled back the entire fixture subtransaction. Connector returned 23 passed checks and schema_removed true.

## Returned checks
1. RLS and all eight table ACLs / column ACLs.
2. Private schema / function / sequence access.
3. Simulated AAL1 read/save/recovery denied.
4. AAL2 owner-only read.
5. Direct insert/update/truncate rejected.
6. Caller-supplied exact or numeric ID rejected.
7. Foreign root, invalid ancestry and stale revision denied.
8–11. Atomic rollback after ledger, root, path and receipt write respectively.
12. Exact bigint text and four sequence gaps after rollback.
13. Idempotent save replay.
14. Operation payload collision denied.
15. Same-category distinct transactions and paths.
16. Receipt-only recovery, unknown operation and no second insert.
17. Same-category receipt ID substitution rejected.
18. Rename/archive original receipt snapshot and active path guard.
19. Root-only legacy-style save and receipt.
20. Second owner cannot read first; same op ID independent.
21. Maximum signed bigint exact save and readback.
22. Sequence exhaustion leaves no partial write.
23. Final ledger/root/path/receipt consistency.

Independent catalog read after rollback confirmed all three candidate/QA schema names absent and identical baseline hash for existing transactions and personal_configuration columns, constraints, policies, ACL/RLS and triggers. No actual member/financial rows read, no existing business table/auth changes, no production connection, no new paid resources or deployment. Prior 150 historical JS assertions and 24 earlier SQL assertion groups are separate evidence, not fresh runs.

## Remaining gates / design decisions
The atomic SQL fixture proves PostgreSQL transaction behavior for a synthetic payload and simplified roots; it is not the actual ledger save implementation. It deliberately uses an isolated owner revision row and root-link table, increments revision even on a root-only save, and allows test-only fault injection. Real V11 graph and legacy config use different storage, so no production API or function should be copied directly from this test. The test verifies single-session sequential CAS and duplicate replay, not two simultaneous sessions or real HTTPS. Simulated JWT AAL is not actual MFA/session lifecycle. The failed insert consumes sequence IDs in PostgreSQL; gaps are expected. Exact decimal text returned from server must be preserved across actual History/edit/delete and receipt handling. Unknown operation is not proof of no write; do not automatically repeat a ledger insertion. Durable owner-specific operation discovery and old-client config overwrites remain unresolved. Actual financial validation/account balances, attachment handling, existing ledger triggers, investment link compatibility, edit/delete and backup/restore need review. No live UI or API wiring.

Next: build a guarded client integration candidate in the independent branch, adapting stable V11 roots and real Manage/Add Transaction lifecycle to the reviewed atomic endpoint contract using mock transport only. Keep live saves disabled for new nested paths until the real financial and storage contract is verified; no silent fallback. Prepare History display with immutable path snapshots and legacy fallback. No production database or main changes without new explicit approval.
