-- B28 R30: inverse of R30 closed permission preparation only. NOT a migration.
-- Source 124627750184b65c609f4f1c1725059bf684d42f. Retain R26 installed objects. No execution without approval.
-- R29 verified N10 metadata. R30 pins that fingerprint and policy boundary.
BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='2s';
LOCK TABLE public.budgets,public.personal_configuration IN ACCESS EXCLUSIVE MODE;
LOCK TABLE mmh_budget_b27_private.review_receipts,mmh_budget_b27_private.recovery_snapshots,mmh_budget_b27_private.operation_receipts IN ACCESS EXCLUSIVE MODE;
DO $pre$
DECLARE s oid:=to_regnamespace('mmh_budget_b27_private'); writer oid:='mmh_budget_b27_writer'::regrole;
BEGIN
 IF current_user<>'postgres' OR s IS NULL
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=s)<>14
 OR (SELECT count(*) FROM pg_class WHERE relnamespace=s AND relkind='r' AND relrowsecurity)<>3
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>17
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR (SELECT count(*) FROM pg_policy WHERE polroles=ARRAY[writer] AND polname IN ('b27_writer_budget_read','b27_writer_budget_insert','b27_writer_budget_update','b27_writer_config_read','b27_writer_config_lock','b27_writer_review_read','b27_writer_review_insert','b27_writer_review_consume','b27_writer_snapshot_read','b27_writer_snapshot_insert','b27_writer_receipt_read','b27_writer_receipt_insert'))<>12
 OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE (m.roleid=writer OR m.member=writer) AND NOT(m.roleid=writer AND m.member='postgres'::regrole AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
 THEN RAISE EXCEPTION 'R28 unexpected R27 baseline'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts)
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','b28_prune_unused_reviews'))
 THEN RAISE EXCEPTION 'R28 refuses rollback after activation or evidence'; END IF;
 IF md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'fb74bd8a5a0cc491dcc7b7ee05e0790c'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.commit_candidate(NULL,NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.prepare_review_candidate(NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.read_candidate_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prune_unused_reviews(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 THEN RAISE EXCEPTION 'R28 closed guard drift'; END IF;
END $pre$;
DO $n10_pre$
BEGIN
 IF md5(pg_get_functiondef('mmh_n10_security.mfa_access_ok()'::regprocedure)) IS DISTINCT FROM '28c9cb5db4aa8b7e605e322cacb34695'
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='mmh_n10_security.mfa_access_ok()'::regprocedure AND proowner='postgres'::regrole AND prosecdef AND provolatile='s' AND proconfig @> ARRAY['search_path=""'])
 OR NOT has_function_privilege('postgres','mmh_n10_security.mfa_access_ok()','EXECUTE')
 OR NOT has_schema_privilege('postgres','mmh_n10_security','USAGE')
 OR has_function_privilege('mmh_budget_b27_writer','mmh_n10_security.mfa_access_ok()','EXECUTE')
 OR has_schema_privilege('mmh_budget_b27_writer','mmh_n10_security','USAGE')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration')
  AND policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND roles=ARRAY['authenticated'::name] AND cmd='ALL'
  AND qual='( SELECT mmh_n10_security.mfa_access_ok() AS mfa_access_ok)' AND with_check=qual)<>2
 THEN RAISE EXCEPTION 'R30 N10 production boundary changed'; END IF;
END $n10_pre$;
DO $restore$
DECLARE patched text:=pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure);
 original text; marker text:=E'\nBEGIN\n IF TG_OP=''DELETE'' THEN';
 addition text:=$addition$
 -- B27 dispatch: never trust a client-supplied mode as authorization.
 -- The original legacy body below remains byte-for-byte intact.
 IF TG_OP='INSERT' THEN
  IF ( (NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 unauthorized budget mode' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(NULL,to_jsonb(NEW),'create') IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup insert invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='UPDATE' THEN
  IF ( (OLD.budget_rollup_mode='legacy' AND NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (OLD.budget_rollup_mode IN ('legacy','leaf-rollup-v1') AND NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 protected mode transition' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(to_jsonb(OLD),to_jsonb(NEW),CASE OLD.budget_rollup_mode WHEN 'legacy' THEN 'convert' ELSE 'edit' END) IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup update invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='DELETE' AND OLD.budget_rollup_mode='leaf-rollup-v1' THEN
  -- Keep the existing trusted account deletion condition; ordinary delete is forbidden.
  IF current_user='postgres' AND pg_trigger_depth()>1 THEN
   IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'B27 protected budget delete' USING ERRCODE='23514';
 END IF;
$addition$;
 needle text;
BEGIN
 needle:=E'\nBEGIN\n'||addition||E'\n IF TG_OP=''DELETE'' THEN';
 IF (length(patched)-length(replace(patched,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'R28 exact dispatch prefix missing'; END IF;
 original:=replace(patched,needle,marker);
 IF md5(original) IS DISTINCT FROM 'e94abde6a4cdb7f3555c2cdc7556c5c2' THEN RAISE EXCEPTION 'R28 original trigger fingerprint mismatch'; END IF;
 EXECUTE original;
 IF md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM 'e94abde6a4cdb7f3555c2cdc7556c5c2' THEN RAISE EXCEPTION 'R28 restore verification'; END IF;
END $restore$;
DROP POLICY b27_writer_budget_read ON public.budgets;
DROP POLICY b27_writer_budget_insert ON public.budgets;
DROP POLICY b27_writer_budget_update ON public.budgets;
DROP POLICY b27_writer_config_read ON public.personal_configuration;
DROP POLICY b27_writer_config_lock ON public.personal_configuration;
DROP POLICY b27_writer_review_read ON mmh_budget_b27_private.review_receipts;
DROP POLICY b27_writer_review_insert ON mmh_budget_b27_private.review_receipts;
DROP POLICY b27_writer_review_consume ON mmh_budget_b27_private.review_receipts;
DROP POLICY b27_writer_snapshot_read ON mmh_budget_b27_private.recovery_snapshots;
DROP POLICY b27_writer_snapshot_insert ON mmh_budget_b27_private.recovery_snapshots;
DROP POLICY b27_writer_receipt_read ON mmh_budget_b27_private.operation_receipts;
DROP POLICY b27_writer_receipt_insert ON mmh_budget_b27_private.operation_receipts;
REVOKE EXECUTE ON FUNCTION mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb),
 mmh_budget_b27_private.b28_prepare_review(jsonb),
 mmh_budget_b27_private.b28_commit_once(jsonb,uuid),
 mmh_budget_b27_private.b28_read_receipt(uuid) FROM mmh_budget_b27_writer RESTRICT;
REVOKE UPDATE(consumed_at) ON mmh_budget_b27_private.review_receipts FROM mmh_budget_b27_writer RESTRICT;
REVOKE SELECT,INSERT ON mmh_budget_b27_private.review_receipts,mmh_budget_b27_private.recovery_snapshots,mmh_budget_b27_private.operation_receipts FROM mmh_budget_b27_writer RESTRICT;
REVOKE UPDATE(updated_at) ON public.personal_configuration FROM mmh_budget_b27_writer RESTRICT;
REVOKE SELECT(user_id,config,subcategories_m004) ON public.personal_configuration FROM mmh_budget_b27_writer RESTRICT;
REVOKE UPDATE(monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode) ON public.budgets FROM mmh_budget_b27_writer RESTRICT;
REVOKE INSERT(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode) ON public.budgets FROM mmh_budget_b27_writer RESTRICT;
REVOKE SELECT ON public.budgets FROM mmh_budget_b27_writer RESTRICT;
REVOKE EXECUTE ON FUNCTION mmh_budget_b27_private.catalog(uuid,jsonb,jsonb),mmh_budget_b27_private.locked_catalog(uuid,jsonb,jsonb),mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric),mmh_budget_b27_private.check_transition(jsonb,jsonb,jsonb,uuid,bigint,text,jsonb,jsonb),mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid),mmh_budget_b27_private.read_candidate_receipt(uuid),mmh_budget_b27_private.validate_write(jsonb,jsonb,text) FROM mmh_budget_b27_writer RESTRICT;
REVOKE EXECUTE ON FUNCTION mmh_budget_b27_private.session_owner() FROM mmh_budget_b27_writer RESTRICT;
REVOKE EXECUTE ON FUNCTION mmh_m004_r3_security.session_access_ok() FROM mmh_budget_b27_writer RESTRICT;
REVOKE USAGE ON SCHEMA mmh_m004_r3_security FROM mmh_budget_b27_writer RESTRICT;
REVOKE USAGE ON SCHEMA mmh_budget_b27_private FROM mmh_budget_b27_writer RESTRICT;
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.session_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $owner$
 SELECT NULL::uuid
$owner$;
REVOKE ALL ON FUNCTION mmh_budget_b27_private.session_owner() FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
DO $verify$
DECLARE s oid:=to_regnamespace('mmh_budget_b27_private'); r text;
BEGIN
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=s AND NOT prosecdef)<>14
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>12
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>0
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal)<>5
 OR mmh_budget_b27_private.session_owner() IS NOT NULL
 OR has_schema_privilege('mmh_budget_b27_writer','mmh_m004_r3_security','USAGE')
 OR has_function_privilege('mmh_budget_b27_writer','mmh_m004_r3_security.session_access_ok()','EXECUTE')
 OR EXISTS(SELECT 1 FROM pg_class c WHERE c.oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass)
 AND (has_table_privilege('mmh_budget_b27_writer',c.oid,'SELECT,INSERT,UPDATE,DELETE')
 OR has_any_column_privilege('mmh_budget_b27_writer',c.oid,'SELECT,INSERT,UPDATE')))
 THEN RAISE EXCEPTION 'R28 incomplete R26 restoration'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','mmh_budget_b27_writer'] LOOP
 IF has_schema_privilege(r,s,'USAGE') OR has_schema_privilege(r,s,'CREATE')
 OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=s AND has_function_privilege(r,oid,'EXECUTE'))
 OR EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=s AND relkind='r' AND (has_table_privilege(r,oid,'SELECT,INSERT,UPDATE,DELETE') OR has_any_column_privilege(r,oid,'SELECT,INSERT,UPDATE')))
 THEN RAISE EXCEPTION 'R28 unexpected residual permission'; END IF;
 END LOOP;
END $verify$;
DO $n10_post$
BEGIN
 IF md5(pg_get_functiondef('mmh_n10_security.mfa_access_ok()'::regprocedure)) IS DISTINCT FROM '28c9cb5db4aa8b7e605e322cacb34695'
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='mmh_n10_security.mfa_access_ok()'::regprocedure AND proowner='postgres'::regrole AND prosecdef AND provolatile='s' AND proconfig @> ARRAY['search_path=""'])
 OR NOT has_function_privilege('postgres','mmh_n10_security.mfa_access_ok()','EXECUTE')
 OR NOT has_schema_privilege('postgres','mmh_n10_security','USAGE')
 OR has_function_privilege('mmh_budget_b27_writer','mmh_n10_security.mfa_access_ok()','EXECUTE')
 OR has_schema_privilege('mmh_budget_b27_writer','mmh_n10_security','USAGE')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration')
  AND policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND roles=ARRAY['authenticated'::name] AND cmd='ALL'
  AND qual='( SELECT mmh_n10_security.mfa_access_ok() AS mfa_access_ok)' AND with_check=qual)<>2
 THEN RAISE EXCEPTION 'R30 N10 production boundary changed'; END IF;
END $n10_post$;
-- Separate approval required for persistence. Default rollback-only.
ROLLBACK;
