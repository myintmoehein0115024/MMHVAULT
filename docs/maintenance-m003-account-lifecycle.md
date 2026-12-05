# M003 account lifecycle guard — isolated QA, not a migration

Base: 0c6baf835e7f5d511285ed9f878208c245ad1f18. This supplements the guarded write contract; no production application or schema change. Do not deploy this fragment independently.

## Candidate DELETE branch
Keep the original INSERT/UPDATE token and map validation, RLS, currency constraints and FK. In the existing SECURITY INVOKER trigger, with fixed search_path=pg_catalog and row_security=off, replace only the DELETE branch with the following (production mapping is a proposal, not executed):

```sql
IF TG_OP = 'DELETE' THEN
  IF OLD.personal_category_budgets <> '{}'::jsonb THEN
    IF current_user = 'postgres' AND pg_trigger_depth() > 1 THEN
      IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = OLD.user_id) THEN
        RETURN OLD;
      END IF;
    END IF;
    RAISE EXCEPTION 'protected delete' USING ERRCODE='23514';
  END IF;
  RETURN OLD;
END IF;
```

Preconditions: budget table owner / FK cascade executor is postgres; trusted executor can see parent rows without RLS filtering; validated FK references auth.users(id) ON DELETE CASCADE. Verified these metadata preconditions in staging, not production. Parent absence is the key authorization condition in addition to trusted executor and nested trigger context; depth alone is insufficient. Ordinary roles never query the parent. No new grants on auth.users, no security-definer function, no custom session bypass flag. If any precondition differs, fail closed and review. Actual auth API deletion, session lifecycle and real schema integration still require acceptance.

## Evidence: isolated Auth-Staging regression
2026-12-06 local date. Synthetic account and budget tables in a rollback-only schema; equivalent FK, owner policy and token guard. 13 assertions completed without exception, including:
- owner direct protected delete blocked; no new parent delete privilege; cross-owner delete blocked;
- legacy overwrite blocked; authenticated CAS clear; stale CAS rejected; cleared row delete allowed;
- trusted postgres direct protected delete blocked; nested unrelated trigger blocked; service_role direct protected delete blocked;
- service_role synthetic parent deletion cascades to protected budget and preserves other owner;
- account delete atomic rollback; empty budget cascade.
An independent metadata query confirmed schema, both tables and test functions absent after rollback. No auth.users rows read or written, no production SQL, no CI manually triggered, no new resources. Auth administrator role simulation was skipped because SET ROLE was not available; the actual Auth API was not invoked.

Previous 0c6baf8 regression completed 20 observations: 19 satisfactory, 1 lifecycle incompatibility (protected budget blocked FK cascade); rollback cleanup confirmed. This new isolated test addresses that specific finding only. True two-connection concurrency, full exact API payloads, currency constraints on the target schema, real authentication lifecycle, and browser acceptance remain gates. This file is a review proposal/evidence summary, not a migration or full executable test suite. Do not publish until the remaining gates and explicit approval.
