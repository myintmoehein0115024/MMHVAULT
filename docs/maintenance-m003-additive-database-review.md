# M003 additive database review candidate — DO NOT EXECUTE IN PRODUCTION

Base review: 2865f939cfc4711042352e9cee2789dd92fee620. Production DDL is not authorized or executed. This Markdown is deliberately outside migration/deployment paths.

## Proposed DDL (review only)
Preconditions: separately approved production metadata review confirms owner postgres and trusted cascade executor, authenticated owner-bound RLS and existing write grants, validated FK to auth.users ON DELETE CASCADE, exact 53 currency constraint, compatible existing triggers, no existing candidate columns/function/constraint name collisions, and safe size/lock budget. Verify any existing private schema and choose a new dedicated non-exposed schema without granting access. Any mismatch blocks release. The draft below assumes a new schema; do not apply blindly.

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
-- Review mode: never commit this draft.
ROLLBACK;
```

The volatile UUID default can rewrite the table and acquire an exclusive lock. This adds metadata to existing rows, not a change to their financial amounts. Actual table size and operational lock window not yet verified. No existing policy, grant, FK or currency constraint is replaced. No public RPC or elevated trigger. Strict JSONPath plus explicit per-value type validation rejects arrays, objects, null, strings, booleans and negatives, even if lax JSONPath unwrapping might otherwise accept an array. Account lifecycle exception still requires validated actual auth deletion design; no real account deletion attempted. No release until separately authorized.

## Rollback protocol
Before commit, abort the transaction on any mismatch or error. After commit, do NOT drop the new columns or disable the protective trigger if Personal data may exist. A previous cached app can edit Expense-only rows but cannot overwrite/delete protected Personal rows; rolling back the UI alone is not a seamless restoration. Keep schema and guard; prepare compatible corrective app release preserving Personal data. Revalidate actual deployed schema cache and guard availability before enabling new edits. No destructive downgrade.

## Exact isolated regression
Only Auth-Staging structure copied; synthetic owners and budgets; transaction rolls back every object. Initial draft with lax JSONPath failed on array-valued JSON; revised constraint and explicit validation below address it. Independent metadata cleanup verification is required. This is SQL-equivalent, not actual HTTPS, overlapping concurrency, production or actual Auth account removal.

```sql
DO $qa$
DECLARE a uuid:='00000000-0000-4000-8000-0000000000a1'; b uuid:='00000000-0000-4000-8000-0000000000b1'; m date:='2026-12-01'; oldt uuid; newt uuid; checks text[]:='{}'; r record; n int; failure text; v jsonb;
BEGIN
 BEGIN
 CREATE SCHEMA m003_release_review_qa;
 REVOKE ALL ON SCHEMA m003_release_review_qa FROM PUBLIC;
 CREATE TABLE m003_release_review_qa.accounts(id uuid PRIMARY KEY);
 CREATE TABLE m003_release_review_qa.budgets(LIKE public.budgets INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES);
 ALTER TABLE m003_release_review_qa.budgets ADD FOREIGN KEY(user_id) REFERENCES m003_release_review_qa.accounts(id) ON DELETE CASCADE;
 ALTER TABLE m003_release_review_qa.budgets ENABLE ROW LEVEL SECURITY;
 CREATE POLICY owner_only ON m003_release_review_qa.budgets FOR ALL TO authenticated USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);
 GRANT USAGE ON SCHEMA m003_release_review_qa TO authenticated;
 GRANT SELECT,INSERT,UPDATE,DELETE ON m003_release_review_qa.budgets TO authenticated;
 INSERT INTO m003_release_review_qa.accounts VALUES(a),(b);
 INSERT INTO m003_release_review_qa.budgets(user_id,budget_month,currency,monthly_amount,category_budgets) VALUES(a,m,'THB',15000,'{"Shared":3500}'),(b,m,'MMK',123.45,'{"Other":12.5}');
 ALTER TABLE m003_release_review_qa.budgets
 ADD COLUMN personal_category_budgets jsonb NOT NULL DEFAULT '{}'::jsonb,
 ADD COLUMN budget_write_token uuid NOT NULL DEFAULT gen_random_uuid(),
 ADD COLUMN budget_expected_token uuid,
 ADD CONSTRAINT m003_personal_valid CHECK (jsonb_typeof(personal_category_budgets)='object' AND NOT jsonb_path_exists(personal_category_budgets,'strict $.* ? (@.type() != "number" || @ < 0)', '{}'::jsonb,true)),
 ADD CONSTRAINT m003_expected_consumed CHECK (budget_expected_token IS NULL);
CREATE FUNCTION m003_release_review_qa.guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog SET row_security=off AS $guard$
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.personal_category_budgets <> '{}'::jsonb THEN
   IF current_user='postgres' AND pg_trigger_depth()>1 THEN
    IF NOT EXISTS(SELECT 1 FROM m003_release_review_qa.accounts WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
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
REVOKE ALL ON FUNCTION m003_release_review_qa.guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER m003_budget_guard BEFORE INSERT OR UPDATE OR DELETE ON m003_release_review_qa.budgets FOR EACH ROW EXECUTE FUNCTION m003_release_review_qa.guard();
 IF (SELECT count(DISTINCT budget_write_token) FROM m003_release_review_qa.budgets)<>2 OR EXISTS(SELECT 1 FROM m003_release_review_qa.budgets WHERE budget_expected_token IS NOT NULL OR personal_category_budgets<>'{}') THEN RAISE EXCEPTION 'initialization'; END IF;
 IF NOT EXISTS(SELECT 1 FROM m003_release_review_qa.budgets WHERE user_id=a AND currency='THB' AND monthly_amount=15000 AND category_budgets='{"Shared":3500}') OR NOT EXISTS(SELECT 1 FROM m003_release_review_qa.budgets WHERE user_id=b AND currency='MMK' AND monthly_amount=123.45 AND category_budgets='{"Other":12.5}') THEN RAISE EXCEPTION 'old financial values changed'; END IF;
 checks:=array_append(checks,'existing_rows_preserved_and_tokens_initialized');
 SELECT budget_write_token INTO oldt FROM m003_release_review_qa.budgets WHERE user_id=a;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 UPDATE m003_release_review_qa.budgets SET monthly_amount=16000 WHERE user_id=a RETURNING * INTO r;
 IF NOT FOUND OR r.budget_write_token=oldt THEN RAISE EXCEPTION 'legacy token'; END IF;
 oldt:=r.budget_write_token; checks:=array_append(checks,'old_client_expense_update');
 newt:=gen_random_uuid();
 UPDATE m003_release_review_qa.budgets SET personal_category_budgets='{"Shared":7000}',budget_write_token=newt,budget_expected_token=oldt WHERE user_id=a AND budget_month=m AND budget_write_token=oldt RETURNING * INTO r;
 IF NOT FOUND OR r.budget_write_token<>newt OR r.budget_expected_token IS NOT NULL OR r.personal_category_budgets<>'{"Shared":7000}' OR r.category_budgets<>'{"Shared":3500}' THEN RAISE EXCEPTION 'new write'; END IF;
 checks:=array_append(checks,'new_client_guarded_update');
 FOREACH v IN ARRAY ARRAY['[]'::jsonb,'{"x":-1}'::jsonb,'{"x":"1"}'::jsonb,'{"x":null}'::jsonb,'{"x":[1]}'::jsonb,'{"x":{"y":1}}'::jsonb,'{"x":true}'::jsonb] LOOP
  BEGIN UPDATE m003_release_review_qa.budgets SET personal_category_budgets=v,budget_write_token=gen_random_uuid(),budget_expected_token=newt WHERE user_id=a; RAISE EXCEPTION 'invalid map accepted %',v; EXCEPTION WHEN check_violation THEN NULL; END;
 END LOOP;
 checks:=array_append(checks,'seven_invalid_json_shapes_rejected');
 BEGIN INSERT INTO m003_release_review_qa.budgets(user_id,budget_month,currency,monthly_amount,category_budgets) VALUES(a,m,'USD',1,'{}') ON CONFLICT(user_id,budget_month) DO UPDATE SET currency=excluded.currency,monthly_amount=excluded.monthly_amount,category_budgets=excluded.category_budgets,personal_category_budgets=excluded.personal_category_budgets,budget_write_token=excluded.budget_write_token,budget_expected_token=excluded.budget_expected_token; RAISE EXCEPTION 'legacy overwrite'; EXCEPTION WHEN check_violation THEN NULL; END;
 checks:=array_append(checks,'legacy_upsert_blocked');
 UPDATE m003_release_review_qa.budgets SET budget_write_token=gen_random_uuid(),budget_expected_token=oldt WHERE user_id=a AND budget_write_token=oldt;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'stale write'; END IF;
 checks:=array_append(checks,'stale_token_no_match');
 BEGIN DELETE FROM m003_release_review_qa.budgets WHERE user_id=a; RAISE EXCEPTION 'protected delete'; EXCEPTION WHEN check_violation THEN NULL; END;
 checks:=array_append(checks,'direct_delete_blocked');
 IF EXISTS(SELECT 1 FROM m003_release_review_qa.budgets WHERE user_id=b) THEN RAISE EXCEPTION 'foreign read'; END IF;
 UPDATE m003_release_review_qa.budgets SET monthly_amount=0 WHERE user_id=b; GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'foreign write'; END IF;
 checks:=array_append(checks,'owner_rls');
 RESET ROLE;
 BEGIN DELETE FROM m003_release_review_qa.accounts WHERE id=a;
 IF EXISTS(SELECT 1 FROM m003_release_review_qa.budgets WHERE user_id=a) OR NOT EXISTS(SELECT 1 FROM m003_release_review_qa.budgets WHERE user_id=b) THEN RAISE EXCEPTION 'cascade isolation'; END IF;
 RAISE EXCEPTION USING ERRCODE='ZX002',MESSAGE='rollback simulated account removal';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM m003_release_review_qa.budgets WHERE user_id=a AND budget_write_token=newt AND personal_category_budgets='{"Shared":7000}') THEN RAISE EXCEPTION 'cascade rollback'; END IF;
 checks:=array_append(checks,'mock_cascade_and_atomic_rollback');
 RAISE EXCEPTION USING ERRCODE='ZX001',MESSAGE='rollback complete fixture';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; WHEN OTHERS THEN failure:=SQLSTATE||': '||SQLERRM; END;
 PERFORM set_config('m003qa.release_review',jsonb_build_object('count',cardinality(checks),'checks',checks,'failure',failure,'schema_removed',to_regnamespace('m003_release_review_qa') is null)::text,false);
END $qa$;
SELECT current_setting('m003qa.release_review',true)::jsonb AS result;
```
