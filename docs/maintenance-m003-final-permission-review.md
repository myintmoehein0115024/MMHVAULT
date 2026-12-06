# M003 final compatibility and least-privilege review (not a migration)

Base: 66ac1bb2c5c68d54dc4a2b7f2b22c7fe3496a479. User approved temporary isolated staging regression and candidate preparation only. No production DDL, actual authentication deletion, deployment, or production data access this turn.

## Review-only candidate
Previous additive DDL is preserved; proposed ACL delta removes anonymous table privileges and authenticated non-CRUD table privileges, without granting anything or touching service_role, existing RLS, FK or timestamp trigger. Effective privileges must be rechecked because inherited grants may remain. No changes to unrelated tables or other schemas. This is intentionally stored as Markdown outside migrations and rolls back unconditionally.

```sql
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE SCHEMA m003_budget_guard_private;
REVOKE ALL ON SCHEMA m003_budget_guard_private FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.budgets
 ADD COLUMN personal_category_budgets jsonb NOT NULL DEFAULT '{}'::jsonb,
 ADD COLUMN budget_write_token uuid NOT NULL DEFAULT gen_random_uuid(),
 ADD COLUMN budget_expected_token uuid,
 ADD CONSTRAINT m003_personal_valid CHECK (jsonb_typeof(personal_category_budgets)='object' AND NOT jsonb_path_exists(personal_category_budgets,'strict $.* ? (@.type() != "number" || @ < 0)', '{}'::jsonb,true)),
 ADD CONSTRAINT m003_expected_consumed CHECK (budget_expected_token IS NULL);
CREATE FUNCTION m003_budget_guard_private.guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog SET row_security=off AS $guard$
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.personal_category_budgets <> '{}'::jsonb THEN
   IF current_user='postgres' AND pg_trigger_depth()>1 THEN
    IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
   END IF;
   RAISE EXCEPTION 'protected budget delete' USING ERRCODE='23514';
  END IF;
  RETURN OLD;
 END IF;
 IF jsonb_typeof(NEW.personal_category_budgets) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid Personal map' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(NEW.personal_category_budgets) x WHERE CASE WHEN jsonb_typeof(x.value)='number' THEN (x.value::text)::numeric<0 ELSE true END) THEN RAISE EXCEPTION 'invalid Personal amount' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.budget_expected_token IS NOT NULL THEN RAISE EXCEPTION 'unexpected insert token' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.budget_expected_token IS NOT NULL THEN
  IF NEW.budget_expected_token IS DISTINCT FROM OLD.budget_write_token OR NEW.budget_write_token IS NOT DISTINCT FROM OLD.budget_write_token OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.budget_month IS DISTINCT FROM OLD.budget_month THEN RAISE EXCEPTION 'budget write conflict' USING ERRCODE='23514'; END IF;
  NEW.budget_expected_token:=NULL;
 ELSE
  IF OLD.personal_category_budgets <> '{}'::jsonb OR NEW.personal_category_budgets <> '{}'::jsonb THEN RAISE EXCEPTION 'protected legacy update' USING ERRCODE='23514'; END IF;
  NEW.budget_write_token:=gen_random_uuid();
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION m003_budget_guard_private.guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER m003_budget_guard BEFORE INSERT OR UPDATE OR DELETE ON public.budgets FOR EACH ROW EXECUTE FUNCTION m003_budget_guard_private.guard();
-- Least-privilege delta; do not broaden any grants or change existing policies.
REVOKE ALL ON public.budgets FROM PUBLIC,anon;
REVOKE TRUNCATE,REFERENCES,TRIGGER ON public.budgets FROM authenticated;
DO $verify$
BEGIN
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) x(p) WHERE has_table_privilege('anon','public.budgets',x.p)) THEN RAISE EXCEPTION 'unexpected anonymous effective privilege'; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) x(p) WHERE NOT has_table_privilege('authenticated','public.budgets',x.p)) OR EXISTS (SELECT 1 FROM unnest(ARRAY['TRUNCATE','REFERENCES','TRIGGER']) x(p) WHERE has_table_privilege('authenticated','public.budgets',x.p)) THEN RAISE EXCEPTION 'unexpected authenticated effective privilege'; END IF;
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.budgets'::regclass) THEN RAISE EXCEPTION 'RLS not enabled'; END IF;
END $verify$;
-- REVIEW ONLY: always rollback. Do not replace with COMMIT without separately
-- approved, preflight-verified release plan and safeguards.
ROLLBACK;

```

## 13 isolated checks passed
- Anonymous seven table privileges removed; authenticated CRUD retained and non-CRUD removed; service_role privileges retained.
- Initial timestamps and financial values preserved; mock AAL1 denied.
- Legacy timestamp and token rotation; guarded update with timestamp and separate maps.
- Authenticated TRUNCATE denied; protected legacy update/delete blocked; stale token rejected and winning value retained.
- Cross-owner RLS; anonymous SELECT and TRUNCATE denied; synthetic parent cascade and rollback.
The exact M003 guard body from the approved commit was executed against a copied staging table with synthetic owners. Timestamp trigger was a simulated now() function with the same BEFORE UPDATE timing and trigger name, because the actual production timestamp function is not present in staging; the restrictive MFA policy used a synthetic AAL claim, not production MFA function execution. All assertions succeeded (13 groups), the enclosing subtransaction rolled back, and a separate catalog query verified all named temporary objects absent. Original staging budgets columns, RLS, grants and policies unchanged. No real user data, account changes or production write.

## Remaining gates
- Actual production timestamp trigger body and any dependencies on existing Budget ACLs not inspected under this approval. Confirm before executing any production change; reject unexpected definitions, inherited privileges or dependencies. Do not claim exact production trigger or real Auth deletion compatibility from this simulation.
- Confirm existing schema, trigger names, FK executor assumptions, policy/grant snapshot and lock window at separately authorized release preflight. Keep existing timestamp trigger and restrictive MFA policy intact; fail closed on any mismatch. Prior production metadata indicated small table footprint; that does not guarantee safe lock timing.
- Actual HTTPS, simultaneous concurrency and real account deletion not verified; earlier browser skip acceptance applies to HTTPS/concurrency only. No real account deletion test without separate authorization.
- If production deployment is separately approved, prepare an atomic transaction with lock/statement limits, preflight assertions, ACL and schema postconditions, preservation of existing policies/trigger/FK and no changes to financial values; rollback on any failure. Verify schema cache before APP release. Preserve Personal data and guard after commit; no destructive downgrade. This review document must not be executed as a production migration.
