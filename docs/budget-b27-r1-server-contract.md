# B27 R1 review contract — not a migration

Baseline observed in Auth-Staging: child guard hash b86383d425575c3df878229e392b822f, session helper hash 9432b9395413d091c6d6a2e0a21fe759; old staging guard requires AAL2 and staging policies differ from production. B22 production guard was previously read back as e94abde6a4cdb7f3555c2cdc7556c5c2. No production query or write in this step.

The SQL kernel is a temporary, SECURITY INVOKER arithmetic verifier with synthetic assertions and rollback. It is NOT connected to budgets. No execution has occurred. The future server must derive every root and node from the locked owner configuration (including roots without subcategories), never trust the client catalog. Keep stable ID mapping, exact canonical labels, duplicate rejection, archive and historical reference protection, and ownership checks. The kernel does not prove any of those contextual checks on its own.

Required next steps before enabling:
- Separate approval for isolated Auth-Staging execution; verify two simulated members and free plan. Reconcile staging conditional MFA within transaction; do not weaken production B22.
- Design default legacy mode column and explicit one-way activation rules. Reject old writers for converted rows, including insert, update, delete and stale client attempts. Do not accept a mode change alone as consent.
- Explicit conversion review bound to owner, month, currency, category revision and expected UUID. Preserve recoverable server-side snapshot with access controls before any conversion; design rollback and prevent stale restores. Do not expose client-controlled snapshots as authoritative.
- Recompute rollups from locked category graph, verify full root maps and exact sum at every branch; enforce archived values review and non-destructive handling of category edits and deletions. Keep existing CAS, RLS, condition MFA, active session, no automatic retry, and readback.
- monthly_amount remains Expense only; display combined amount as Expense + Personal exactly once.
- New-month initialization is not yet supported. Must separately validate zero-row creation and first-save races.
- Staging tests: enrolled AAL1 deny/AAL2 allow; unenrolled valid AAL1 allow; revoked session, other owner, anonymous, old client, stale UUID, stale category revision, parent-only manipulation, archive, duplicate, unknown node, precision, concurrent writes, first-month create, readback, rollback. 
- Do not change production until separate approval after actual tests pass.
