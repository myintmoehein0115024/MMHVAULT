-- PRODUCTION CANDIDATE: rollback of CLOSED installation ONLY.
-- No business DML. Must be separately approved. Refuse if activation has occurred.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $rollback_baseline$ BEGIN
 IF current_user<>'postgres'
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_config_guard()'))) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_native_entry_guard()'))) IS DISTINCT FROM '5e93c2b16a57edb74d06c52e030a51e5'
 OR md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r3_security.session_access_ok()'))) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('mmh_m004_r9_private.request_owner()') AND prosrc LIKE '%SELECT NULL::uuid -- closed installation%')
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) a(r) WHERE has_schema_privilege(a.r,'mmh_m004_r9_private','USAGE') OR has_function_privilege(a.r,'public.m004_r9_delete_eligible(bigint,jsonb)','EXECUTE'))
 THEN RAISE EXCEPTION 'R9 rollback requires unchanged closed installation'; END IF;
END $rollback_baseline$;
DROP TRIGGER m004_r9_current_reference ON public.personal_configuration;
DROP FUNCTION public.m004_r9_delete_eligible(bigint,jsonb) RESTRICT;
DROP POLICY m004_r9_reference_reader ON public.personal_configuration;
DROP POLICY m004_r9_reference_reader ON public.transactions;
DROP POLICY m004_r9_reference_reader ON public.budgets;
SET LOCAL ROLE mmh_m004_r9_reference_reader;
DROP FUNCTION mmh_m004_r9_private.current_reference_guard() RESTRICT;
DROP FUNCTION mmh_m004_r9_private.delete_eligible(bigint,jsonb) RESTRICT;
RESET ROLE;
DROP FUNCTION mmh_m004_r9_private.request_owner() RESTRICT;
REVOKE SELECT(user_id,subcategories_m004) ON public.personal_configuration FROM mmh_m004_r9_reference_reader;
REVOKE SELECT(user_id,m004_entry) ON public.transactions FROM mmh_m004_r9_reference_reader;
REVOKE SELECT(user_id,m004_child_budget) ON public.budgets FROM mmh_m004_r9_reference_reader;
REVOKE USAGE ON SCHEMA public FROM mmh_m004_r9_reference_reader;
DROP SCHEMA mmh_m004_r9_private RESTRICT;
REVOKE mmh_m004_r9_reference_reader FROM postgres;
DROP ROLE mmh_m004_r9_reference_reader;
-- Exact production catalog snapshot from f434b50: retain all 15 policies.
DO $prod_policies$
BEGIN
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets'))<>15
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND
  (roles<>ARRAY['authenticated']::name[] OR NOT(
    (policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND cmd='ALL' AND md5(qual)='0e3490fe70d65a5f0f029613dd554992' AND md5(with_check)='0e3490fe70d65a5f0f029613dd554992')
    OR (permissive='PERMISSIVE' AND ((cmd='SELECT' AND policyname=tablename||'_select_own' AND md5(qual)='ff452c766f1dd1d84c376129b36406c1' AND with_check IS NULL)
    OR (cmd='INSERT' AND policyname=tablename||'_insert_own' AND qual IS NULL AND md5(with_check)='ff452c766f1dd1d84c376129b36406c1')
    OR (cmd='UPDATE' AND policyname=tablename||'_update_own' AND md5(qual)='ff452c766f1dd1d84c376129b36406c1' AND md5(with_check)='ff452c766f1dd1d84c376129b36406c1')
    OR (cmd='DELETE' AND policyname=tablename||'_delete_own' AND md5(qual)='ff452c766f1dd1d84c376129b36406c1' AND with_check IS NULL))) IS TRUE)))
 THEN RAISE EXCEPTION 'R9 production RLS baseline mismatch'; END IF;
END $prod_policies$;
DO $clean$ BEGIN
 IF to_regnamespace('mmh_m004_r9_private') IS NOT NULL OR to_regprocedure('public.m004_r9_delete_eligible(bigint,jsonb)') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_m004_r9_reference_reader') OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='m004_r9_current_reference')
 THEN RAISE EXCEPTION 'R9 rollback incomplete'; END IF;
END $clean$;
COMMIT;
