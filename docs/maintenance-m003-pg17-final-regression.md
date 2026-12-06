# M003 PostgreSQL 17 final staging regression and production review candidate

Approved base 7a5007578fc90a9682c86fdf26906e4cd2fc2c40. No production connection or database write was performed in this round.

## Staging evidence
23/23 assertion groups passed on existing PostgreSQL 17 Auth-Staging using a rollback-only subtransaction and synthetic rows. Eight effective table privileges were individually checked for anonymous, authenticated and privileged roles; column ACL, initial values and timestamps, simulated background reader and restricted invocation, simulated AAL1/AAL2 and owner RLS, legacy timestamp/token rotation, guarded write, same/stale token rejection, old update/delete protection, ordinary-role TRUNCATE denial and synthetic parent cascade/rollback passed. Independent catalog read confirmed schema, both tables and functions absent and original staging Budget ACL, RLS and seven columns unchanged. No real background function, Auth deletion or MFA implementation invoked. No actual simultaneous transactions, HTTPS or browser test.

## Final release plan
1. Separately authorize exact production scope and acceptance of remaining test limitations, including actual Auth account deletion not tested. No account deletion as part of rollout. Existing cascade guard fails closed if its assumptions differ.
2. Before executing, capture a current catalog fingerprint of Budget columns/defaults, constraints, indexes, RLS and policies, existing triggers and their function configuration, owner, ACL and column grants, role inheritance, relevant dependency and privileged reader metadata, and collision/lock checks. Compare to the previous authorized production review; keep the detailed live snapshot out of the public repository. Verify existing grants are sufficient; never add grants to ordinary roles.
3. In a separately approved single transaction, apply local lock timeout 2s and statement timeout 15s; acquire the Budget table lock, recheck the captured fingerprint under lock and abort on mismatch. Use the additive candidate below with RESTRICT revocations and all eight privilege checks. Include in-transaction checks that original columns/defaults, constraints, policies, indexes, timestamp trigger, FK and existing privileged reader access are unchanged, and that new objects and token defaults are present and correct. No direct update to legacy financial fields. UUID volatile default may rewrite table storage. No lock retry without new review.
4. The review fragment below intentionally rolls back, and does not itself implement the live fingerprint capture/recheck; do not execute as a migration or merely replace ROLLBACK with COMMIT. Final execution script must integrate those pre/postconditions before any approved production DDL. Fail closed on any error. Verify production schema/API metadata after approved DDL and before App activation, without reading real financial or account rows.
5. Preserve the current main branch including unrelated Admin/Email release. Separate App release approval. Do not drop new columns or guard after Personal values exist; roll forward with compatible UI if necessary. Real-device acceptance follows release. Existing background reminders retain existing calculation scope, not new Personal amounts.

## Reviewed additive DDL fragment (documentation only)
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
REVOKE ALL ON public.budgets FROM PUBLIC,anon RESTRICT;
REVOKE TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON public.budgets FROM authenticated RESTRICT;
DO $verify$
BEGIN
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) x(p) WHERE has_table_privilege('anon','public.budgets',x.p)) THEN RAISE EXCEPTION 'unexpected anonymous effective privilege'; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) x(p) WHERE NOT has_table_privilege('authenticated','public.budgets',x.p)) OR EXISTS (SELECT 1 FROM unnest(ARRAY['TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) x(p) WHERE has_table_privilege('authenticated','public.budgets',x.p)) THEN RAISE EXCEPTION 'unexpected authenticated effective privilege'; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) x(p) WHERE has_any_column_privilege('anon','public.budgets',x.p)) OR has_any_column_privilege('authenticated','public.budgets','REFERENCES') THEN RAISE EXCEPTION 'unexpected effective column privilege'; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) x(p) WHERE NOT has_table_privilege('service_role','public.budgets',x.p)) THEN RAISE EXCEPTION 'privileged access changed'; END IF;
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.budgets'::regclass) THEN RAISE EXCEPTION 'RLS not enabled'; END IF;
END $verify$;
-- REVIEW ONLY: always rollback. Do not replace with COMMIT without separately
-- approved, preflight-verified release plan and safeguards.
ROLLBACK;

```
