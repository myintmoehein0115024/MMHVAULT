-- B28 R30 production-compatible CLOSED permission/trigger preparation.
-- Review candidate, not a migration. Do NOT execute without separate approval.
-- R26 installed 14 functions, 3 tables, 1 restricted role, legacy-only constraint.
-- Source B27 R18 blob cc190f93845d37852ddc42ee8f12bbae8d86aba5; R26 install commit ead88517b93829691acdd23ac9e780ee0c1f6d52.
-- R23 found the production child/config guard differs from staging. Preserve the
-- actual production trigger body; prepend only the previously tested dispatch.
-- No app RPC, no role SET/INHERIT grants, no removal of literal closed gates,
-- no change to legacy-only CHECK or existing auth/RLS policies.
-- R29 verified N10 function fingerprint, ownership, ACL and existing policies.
-- R30 adds exact N10 boundary guards before and after the existing delta.
BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='2s';
DO $pre$
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('mmh_budget_b27_private') IS NULL
 OR to_regprocedure('mmh_n10_security.mfa_access_ok()') IS NULL
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper)
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles wr ON wr.oid IN (m.roleid,m.member)
 WHERE wr.rolname='mmh_budget_b27_writer' AND NOT(m.roleid=wr.oid AND m.member='postgres'::regrole AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 THEN RAISE EXCEPTION 'R27 closed baseline required'; END IF;
 IF md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM 'e94abde6a4cdb7f3555c2cdc7556c5c2'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'fb74bd8a5a0cc491dcc7b7ee05e0790c'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'R27 production guards changed'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>12
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal)<>5
 THEN RAISE EXCEPTION 'R27 original security metadata changed'; END IF;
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

-- Intentional additional hard gate: do not return any owner in this phase.
-- Later activation requires independent approval and actual session/MFA tests.
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.session_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $owner$
 SELECT CASE WHEN false
 AND mmh_m004_r3_security.session_access_ok() IS TRUE
 AND mmh_n10_security.mfa_access_ok() IS TRUE
 THEN auth.uid() ELSE NULL::uuid END
$owner$;
REVOKE ALL ON FUNCTION mmh_budget_b27_private.session_owner() FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT USAGE ON SCHEMA mmh_budget_b27_private TO mmh_budget_b27_writer;
GRANT USAGE ON SCHEMA mmh_m004_r3_security TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_m004_r3_security.session_access_ok() TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.session_owner() TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.catalog(uuid,jsonb,jsonb),mmh_budget_b27_private.locked_catalog(uuid,jsonb,jsonb),mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric),mmh_budget_b27_private.check_transition(jsonb,jsonb,jsonb,uuid,bigint,text,jsonb,jsonb),mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid),mmh_budget_b27_private.read_candidate_receipt(uuid),mmh_budget_b27_private.validate_write(jsonb,jsonb,text) TO mmh_budget_b27_writer;
GRANT SELECT ON public.budgets TO mmh_budget_b27_writer;
GRANT INSERT(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode) ON public.budgets TO mmh_budget_b27_writer;
GRANT UPDATE(monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode) ON public.budgets TO mmh_budget_b27_writer;
GRANT SELECT(user_id,config,subcategories_m004) ON public.personal_configuration TO mmh_budget_b27_writer;
-- Row locking needs an UPDATE privilege; a false WITH CHECK forbids any actual
-- config modification. Validate this separately under simulated identities.
GRANT UPDATE(updated_at) ON public.personal_configuration TO mmh_budget_b27_writer;
GRANT SELECT,INSERT ON mmh_budget_b27_private.review_receipts,mmh_budget_b27_private.recovery_snapshots,mmh_budget_b27_private.operation_receipts TO mmh_budget_b27_writer;
GRANT UPDATE(consumed_at) ON mmh_budget_b27_private.review_receipts TO mmh_budget_b27_writer;
-- Explicit per-role policies. No authenticated/anon policy changed.
CREATE POLICY b27_writer_budget_read ON public.budgets FOR SELECT TO mmh_budget_b27_writer USING(user_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_budget_insert ON public.budgets FOR INSERT TO mmh_budget_b27_writer WITH CHECK(user_id=(SELECT mmh_budget_b27_private.session_owner()) AND budget_rollup_mode='leaf-rollup-v1');
CREATE POLICY b27_writer_budget_update ON public.budgets FOR UPDATE TO mmh_budget_b27_writer USING(user_id=(SELECT mmh_budget_b27_private.session_owner())) WITH CHECK(user_id=(SELECT mmh_budget_b27_private.session_owner()) AND budget_rollup_mode='leaf-rollup-v1');
CREATE POLICY b27_writer_config_read ON public.personal_configuration FOR SELECT TO mmh_budget_b27_writer USING(user_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_config_lock ON public.personal_configuration FOR UPDATE TO mmh_budget_b27_writer USING(user_id=(SELECT mmh_budget_b27_private.session_owner())) WITH CHECK(false);
CREATE POLICY b27_writer_review_read ON mmh_budget_b27_private.review_receipts FOR SELECT TO mmh_budget_b27_writer USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_review_insert ON mmh_budget_b27_private.review_receipts FOR INSERT TO mmh_budget_b27_writer WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND consumed_at IS NULL);
CREATE POLICY b27_writer_review_consume ON mmh_budget_b27_private.review_receipts FOR UPDATE TO mmh_budget_b27_writer USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND consumed_at IS NULL) WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND consumed_at IS NOT NULL);
CREATE POLICY b27_writer_snapshot_read ON mmh_budget_b27_private.recovery_snapshots FOR SELECT TO mmh_budget_b27_writer USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_snapshot_insert ON mmh_budget_b27_private.recovery_snapshots FOR INSERT TO mmh_budget_b27_writer WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_receipt_read ON mmh_budget_b27_private.operation_receipts FOR SELECT TO mmh_budget_b27_writer USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_receipt_insert ON mmh_budget_b27_private.operation_receipts FOR INSERT TO mmh_budget_b27_writer WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb),
 mmh_budget_b27_private.b28_prepare_review(jsonb),
 mmh_budget_b27_private.b28_commit_once(jsonb,uuid),
 mmh_budget_b27_private.b28_read_receipt(uuid) TO mmh_budget_b27_writer;
-- Pruning remains closed and ungranted. No DELETE grant added.
-- The existing two production restrictive MFA policies are untouched.

DO $dispatch$
DECLARE
 original text:=pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure);
 patched text;
 marker text:=E'\nBEGIN\n IF TG_OP=''DELETE'' THEN';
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
BEGIN
 IF (length(original)-length(replace(original,marker,'')))/length(marker)<>1
 THEN RAISE EXCEPTION 'R27 exact production insertion point missing'; END IF;
 patched:=replace(original,marker,E'\nBEGIN\n'||addition||E'\n IF TG_OP=''DELETE'' THEN');
 -- Exact reversibility of the prefix. No legacy-body substitution.
 IF replace(patched,E'\nBEGIN\n'||addition||E'\n IF TG_OP=''DELETE'' THEN',marker) IS DISTINCT FROM original
 THEN RAISE EXCEPTION 'R27 legacy body mismatch'; END IF;
 EXECUTE patched;
 IF pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure) IS DISTINCT FROM patched
 THEN RAISE EXCEPTION 'R27 installed trigger definition mismatch'; END IF;
END $dispatch$;

DO $verify$
DECLARE r text;
BEGIN
 IF mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.commit_candidate(NULL,NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.prepare_review_candidate(NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.read_candidate_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prune_unused_reviews(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 THEN RAISE EXCEPTION 'R27 gate opened unexpectedly'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>17
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR has_table_privilege('mmh_budget_b27_writer','public.budgets','DELETE')
 OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.review_receipts','DELETE')
 OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.operation_receipts','DELETE')
 OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.recovery_snapshots','DELETE')
 OR has_column_privilege('mmh_budget_b27_writer','public.personal_configuration','config','UPDATE')
 OR has_column_privilege('mmh_budget_b27_writer','public.personal_configuration','subcategories_m004','UPDATE')
 THEN RAISE EXCEPTION 'R27 scoped role permissions'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
  IF has_schema_privilege(r,'mmh_budget_b27_private','USAGE')
  OR pg_has_role(r,'mmh_budget_b27_writer','MEMBER')
  OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mmh_budget_b27_private' AND has_function_privilege(r,p.oid,'EXECUTE'))
  THEN RAISE EXCEPTION 'R27 unexpected app access'; END IF;
 END LOOP;
 IF md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'fb74bd8a5a0cc491dcc7b7ee05e0790c'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'R27 unrelated guards changed'; END IF;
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
-- R24 unused-install rollback no longer applies after this delta is installed.
-- Prepare exact inverse permission/trigger delta before approving persistence.
-- Separate activation plan: verified non-bypass writer-owned callable boundary,
-- explicit API exposure and real REST tests; do not grant writer membership to
-- authenticated/anon or use a postgres-owned write RPC.
ROLLBACK;
