# R68 archive planned-budget cleanup — server review only

Base: c7696d7 (Future R2 over B28 R66). Candidate only; do not publish or execute against production.

Source reviewed: docs/budget-b27-r16-closed-writer-review.sql at 59eea75, check_transition; docs/budget-b28-r49-production-active-rpc-inherited-acl-review.sql at f5bfd70, prepare/commit receipt binding. Actual installed definition must be compared before any SQL change.

Business rule: archived planned allocations are removable on explicit confirmed conversion; actual ledger rows, historical category paths and spending rollups must never be modified. Unknown or ambiguous categories remain blocked.

## Minimal server candidate
In check_transition, retain the full owner, currency, token, revision, metadata, proposed totals, trusted catalog and exact reviewed snapshot checks. Modify only the old allocation and old category map checks for operation='convert'. For each old allocation key, require exactly one matching catalog child ID. For each positive old category-map entry require exactly one matching catalog root by group and name (including archived roots). A match may be archived only for a confirmed convert; edit still requires active. The existing new-row check_totals must continue rejecting every nonzero archived allocation. All active leaf amounts must remain unchanged during conversion.

Reference replacement predicates (review only, not runnable SQL):
```sql
-- old allocation membership check
(SELECT count(*) FROM jsonb_array_elements(tree) j(x)
 WHERE x->>'id'=k AND x->>'parent' IS NOT NULL
 AND (x->'archived'='false'::jsonb
      OR (operation='convert' AND x->'archived'='true'::jsonb))) <> 1

-- positive old root map membership check
(SELECT count(*) FROM jsonb_array_elements(tree) j(x)
 WHERE x->>'name'=label AND x->>'group'=grp AND x->>'parent' IS NULL
 AND (x->'archived'='false'::jsonb
      OR (operation='convert' AND x->'archived'='true'::jsonb))) <> 1
```

Also require unique matches irrespective of archive flag, to prevent active/archive same-name ambiguity. Keep all value validation and exact old/new receipt binding. Do not grant new roles, bypass RLS, change MFA/session validation, or write to transaction tables. Keep the old budget snapshot according to existing receipt/recovery contract; it is not counted as a live budget.

## Staging acceptance (not executed)
- Archive root with positive old planned budget; confirmed conversion removes it, active planned amounts unchanged.
- Archived nested child, inherited archive, parent totals reconciled without double count.
- Reject missing, ambiguous or wrong-owner mapping, stale token/revision, missing/expired/replayed confirmation, active amount change, nonzero new archive amount.
- Compare ledger row IDs/amounts and historical spending aggregates before/after; identical. Compare monthly active planned total and remaining (active planned minus all actual spending).
- Verify existing authenticated owner/session/MFA/RLS/role restrictions and receipt recovery; rollback every fixture.
- Verify already-converted leaf-rollup budgets separately: existing edit guard checks old totals; a dedicated confirmed cleanup path is still required.
- Actual currency changes are still rejected by the existing RPC's same-currency checks. Do not relabel read-only currency preview as a persisted change.

No production SQL, data write, deployment or new paid resource authorized by this document.
