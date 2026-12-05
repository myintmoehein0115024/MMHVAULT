# Maintenance M003 — Budget release gate

Candidate reviewed: 4fdf663b333671dc55a5eda9214482b91f69902e.
Status: NOT approved for production. This document is non-executable; do not run migrations automatically.

## Evidence

Auth-Staging temporary-table trials completed on 2026-12-06: 9 schema/save/legacy assertions and 10 simulated RLS/validation assertions passed. Six subsequent metadata checks returned true (temporary objects not visible, original column absent, original write grants unchanged). No business rows were read or changed. SQL-level trials do not prove PostgREST behavior, deployed app behavior, or production policy correctness. The temporary clone did not copy the actual foreign key or policies; mock owner policies were used. Existing staging authenticated role has SELECT only on public.budgets; do not broaden it.

## Proposed additive schema, for separate review only

Add a non-null JSONB personal_category_budgets field with default empty object. A named CHECK must require an object with exclusively nonnegative JSON numeric values, matching the tested expression:
```sql
CHECK (
  jsonb_typeof(personal_category_budgets) = 'object'
  AND NOT jsonb_path_exists(personal_category_budgets,
    '$.* ? (@.type() != "number" || @ < 0)')
)
```
Keep all existing columns, currency checks, PK, FK, RLS, grants, triggers and existing values. No DROP, no rewrite of existing business values, no new API credentials, no paid resources. Do not execute on production without separately approved exact DDL, reviewed metadata, free capacity and release gate completion. Never remove the new column as a routine rollback after real values exist.

## Blocking compatibility risks

- The SQL legacy update test explicitly omitted Personal from UPDATE SET. It does not establish PostgREST upsert behavior when a property is absent. Test actual API semantics with an isolated fixture.
- Old app currency edits can reinterpret retained Personal amounts in the new currency without converting them. Old cached versions can also clear an entire monthly budget. Determine safe stale-client handling (e.g. guard/versioned save path) before enabling Personal writes; no silent reset or partial conversion.
- Read fallback in app.html and forecast currently recognizes 42703 only. Check missing-column/schema-cache behavior on the actual test API; fail closed for unrelated errors.
- Verify save read-back of the exact submitted amounts and both maps, not just shape and currency. Test same-account concurrent updates, month change and sign-out in flight.
- Staging's existing RLS/read-only test identities cannot establish real write authorization. Use a separate isolated fixture, never grant existing public.budgets write access or change real identity policies for testing.
- Existing app validation permits some numeric strings while proposed database validation accepts numbers only. New writes must serialize numeric values, and legacy Expense map behavior must remain unchanged.

## Required next checks

1. Prepare isolated API fixture with synthetic owners, same composite key/default/checks and explicit owner-only RLS. Use existing free staging only, no production data, no persistent shared/public exposure. Separate approval before deployment; remove fixture after test.
2. Validate insert, partial upsert, legacy update, currency change, old clear, invalid JSON, two owner isolation, anonymous denial, exact returned amounts, 53 allowed currencies and invalid-code rejection.
3. Validate mobile/desktop V2 selector, dynamically configured Expense and Personal groups, equal names in different groups, archived/renamed items, zero income, missing rates, reload, save errors, and Future Assets read-only comparison with scenario spending. Verify notifications remain unchanged unless explicitly approved.
4. Only after these gates: prepare exact additive production DDL and coordinated rollout/rollback. Confirm production schema/policies by separately approved metadata-only check. No change to Market, Landing, Transactions, Admin, Business or existing exchange settings. Do not merge main or initiate paid workflows during review.

## Rollback

Before activation: revert UI candidate or leave disabled. After activation: retain stored Personal values and disable editing until a compatible client is available; never drop the populated column. Verify all temporary fixtures removed and unchanged existing grants/constraints.
