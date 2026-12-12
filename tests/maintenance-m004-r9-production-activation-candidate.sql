-- PRODUCTION CANDIDATE: separate explicit approval required.
-- No data DML, no test identities, no auth-function edits or existing RLS changes.
-- Actual positive member REST and Budget write concurrency remain unverified.
-- APP stays closed until independent catalog readback.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $prod_policies$
BEGIN
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND policyname<>'m004_r9_reference_reader')<>15
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND policyname<>'m004_r9_reference_reader' AND
  (roles<>ARRAY['authenticated']::name[] OR NOT(
    (policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND cmd='ALL' AND md5(qual)='0e3490fe70d65a5f0f029613dd554992' AND md5(with_check)='0e3490fe70d65a5f0f029613dd554992')
    OR (permissive='PERMISSIVE' AND ((cmd='SELECT' AND policyname=tablename||'_select_own' AND md5(qual)='ff452c766f1dd1d84c376129b36406c1' AND with_check IS NULL)
    OR (cmd='INSERT' AND policyname=tablename||'_insert_own' AND qual IS NULL AND md5(with_check)='ff452c766f1dd1d84c376129b36406c1')
    OR (cmd='UPDATE' AND policyname=tablename||'_update_own' AND md5(qual)='ff452c766f1dd1d84c376129b36406c1' AND md5(with_check)='ff452c766f1dd1d84c376129b36406c1')
    OR (cmd='DELETE' AND policyname=tablename||'_delete_own' AND md5(qual)='ff452c766f1dd1d84c376129b36406c1' AND with_check IS NULL))) IS TRUE)))
 THEN RAISE EXCEPTION 'R9 production RLS baseline mismatch'; END IF;
END $prod_policies$;
DO $unchanged$
BEGIN
 IF current_user<>'postgres'
 OR md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r3_security.session_access_ok()'))) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR pg_get_functiondef(to_regprocedure('mmh_n10_security.mfa_access_ok()')) IS DISTINCT FROM $mfa$CREATE OR REPLACE FUNCTION mmh_n10_security.mfa_access_ok()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT COALESCE(
    (auth.uid() IS NOT NULL)
    AND (
      (auth.jwt() ->> 'aal') = 'aal2'
      OR NOT EXISTS (
        SELECT 1 FROM auth.mfa_factors AS factor
        WHERE factor.user_id = auth.uid()
          AND factor.status::text = 'verified'
      )
    ), false
  );
$function$
$mfa$
 OR (SELECT count(*) FROM pg_class WHERE oid IN ('public.personal_configuration'::regclass,'public.transactions'::regclass,'public.budgets'::regclass) AND relrowsecurity)<>3
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND policyname='m004_r9_reference_reader' AND roles=ARRAY['mmh_m004_r9_reference_reader']::name[] AND cmd='SELECT' AND permissive='PERMISSIVE' AND regexp_replace(qual,'[[:space:]]','','g')='(user_id=(SELECTmmh_m004_r9_private.request_owner()ASrequest_owner))')<>3
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_m004_r9_reference_reader' AND NOT(rolcanlogin OR rolinherit OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.personal_configuration'::regclass AND tgname='m004_r9_current_reference' AND tgenabled='O' AND tgfoid=to_regprocedure('mmh_m004_r9_private.current_reference_guard()'))
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r9_private.current_reference_guard()'))) IS DISTINCT FROM '99ae1fc03a9a8d4bca46f60cb4434b4a'
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r9_private.delete_eligible(bigint,jsonb)'))) IS DISTINCT FROM '725fd0cc934a6833ce830d55290731a2'
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_r9_delete_eligible(bigint,jsonb)'))) IS DISTINCT FROM '886501b2bb5bab39e88a029b468414c5'
 THEN RAISE EXCEPTION 'R9 immutable production baseline mismatch'; END IF;
END $unchanged$;
DO $closed_baseline$ BEGIN
 IF md5(pg_get_functiondef(to_regprocedure('public.m004_config_guard()'))) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_native_entry_guard()'))) IS DISTINCT FROM '5e93c2b16a57edb74d06c52e030a51e5'
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r9_private.request_owner()'))) IS DISTINCT FROM 'd07bc15dd2a4b98028748c42d3d78244'
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) a(r) WHERE has_schema_privilege(a.r,'mmh_m004_r9_private','USAGE') OR has_function_privilege(a.r,'public.m004_r9_delete_eligible(bigint,jsonb)','EXECUTE') OR has_function_privilege(a.r,'mmh_m004_r9_private.delete_eligible(bigint,jsonb)','EXECUTE') OR has_function_privilege(a.r,'mmh_m004_r9_private.current_reference_guard()','EXECUTE') OR has_function_privilege(a.r,'mmh_m004_r9_private.request_owner()','EXECUTE') OR pg_has_role(a.r,'mmh_m004_r9_reference_reader','MEMBER'))
 THEN RAISE EXCEPTION 'R9 closed production baseline mismatch'; END IF;
END $closed_baseline$;
CREATE OR REPLACE FUNCTION mmh_m004_r9_private.request_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $owner$
 SELECT CASE WHEN mmh_m004_r3_security.session_access_ok() IS TRUE AND mmh_n10_security.mfa_access_ok() IS TRUE THEN auth.uid() ELSE NULL::uuid END
$owner$;

DO $patch_config$
DECLARE def text; old_clause text; new_clause text;
BEGIN
 def:=pg_get_functiondef(to_regprocedure('public.m004_config_guard()'));
 old_clause:=$old$IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(root#>'{tree,nodes}') j(x)
     WHERE x->'id'=oldnode->'id' AND x->'parent'=oldnode->'parent')
    THEN RAISE EXCEPTION 'M004 historical node removed or moved' USING ERRCODE='23514'; END IF;$old$;
 new_clause:=$new$IF EXISTS(SELECT 1 FROM jsonb_array_elements(root#>'{tree,nodes}') j(x)
     WHERE x->'id'=oldnode->'id' AND x->'parent' IS DISTINCT FROM oldnode->'parent')
    THEN RAISE EXCEPTION 'M004 historical node moved' USING ERRCODE='23514'; END IF;$new$;
 IF (length(def)-length(replace(def,old_clause,'')))<>length(old_clause) THEN RAISE EXCEPTION 'M004 R9 config patch mismatch'; END IF;
 EXECUTE replace(def,old_clause,new_clause);
END $patch_config$;

-- Explicit path edit for an existing M004 transaction. Preserve operation ID,
-- owner, row ID and canonical root; reuse the entire existing active path and
-- revision validator below the UPDATE block. Old unchanged historical paths
-- remain valid for note/amount edits even if archived. Root-only conversion
-- and changing canonical root are separate follow-up scopes.
DO $patch_entry$
DECLARE def text; old_clause text; new_clause text;
BEGIN
 def:=pg_get_functiondef(to_regprocedure('public.m004_native_entry_guard()'));
 old_clause:=$old$IF TG_OP='UPDATE' THEN
  IF NEW.m004_entry IS DISTINCT FROM OLD.m004_entry OR
    (OLD.m004_entry IS NOT NULL AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id))
  THEN RAISE EXCEPTION 'M004 historical entry immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;$old$;
 new_clause:=$new$IF TG_OP='UPDATE' THEN
  IF OLD.m004_entry IS NULL THEN
   IF NEW.m004_entry IS NOT NULL THEN RAISE EXCEPTION 'M004 legacy association requires separate review' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id
   OR NEW.type IS DISTINCT FROM OLD.type OR NEW.category IS DISTINCT FROM OLD.category
   OR NEW.m004_entry IS NULL OR NEW.m004_entry->'operationId' IS DISTINCT FROM OLD.m004_entry->'operationId'
   OR NEW.m004_entry->'ids' IS DISTINCT FROM OLD.m004_entry->'ids'
   OR NEW.m004_entry->'canonical' IS DISTINCT FROM OLD.m004_entry->'canonical'
   OR NEW.m004_entry->'owner' IS DISTINCT FROM OLD.m004_entry->'owner'
  THEN RAISE EXCEPTION 'M004 R9 historical identity immutable' USING ERRCODE='23514'; END IF;
  IF NEW.m004_entry IS NOT DISTINCT FROM OLD.m004_entry THEN RETURN NEW; END IF;
  IF (NEW.m004_entry-'revision'-'path') IS DISTINCT FROM (OLD.m004_entry-'revision'-'path')
   OR NEW.m004_entry->'path' IS NOT DISTINCT FROM OLD.m004_entry->'path'
  THEN RAISE EXCEPTION 'M004 R9 explicit path edit required' USING ERRCODE='23514'; END IF;
  -- Fall through to existing validated path, owner, conditional MFA and FOR SHARE checks.
 END IF;$new$;
 IF (length(def)-length(replace(def,old_clause,'')))<>length(old_clause) THEN RAISE EXCEPTION 'M004 R9 entry patch mismatch'; END IF;
 EXECUTE replace(def,old_clause,new_clause);
END $patch_entry$;
DO $reverse_hash$ DECLARE def text; BEGIN
 def:=pg_get_functiondef(to_regprocedure('public.m004_config_guard()'));
 IF md5(replace(def,$new$IF EXISTS(SELECT 1 FROM jsonb_array_elements(root#>'{tree,nodes}') j(x)
     WHERE x->'id'=oldnode->'id' AND x->'parent' IS DISTINCT FROM oldnode->'parent')
    THEN RAISE EXCEPTION 'M004 historical node moved' USING ERRCODE='23514'; END IF;$new$,$old$IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(root#>'{tree,nodes}') j(x)
     WHERE x->'id'=oldnode->'id' AND x->'parent'=oldnode->'parent')
    THEN RAISE EXCEPTION 'M004 historical node removed or moved' USING ERRCODE='23514'; END IF;$old$)) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587' THEN RAISE EXCEPTION 'R9 config reverse hash mismatch'; END IF;
 def:=pg_get_functiondef(to_regprocedure('public.m004_native_entry_guard()'));
 IF md5(replace(def,$new$IF TG_OP='UPDATE' THEN
  IF OLD.m004_entry IS NULL THEN
   IF NEW.m004_entry IS NOT NULL THEN RAISE EXCEPTION 'M004 legacy association requires separate review' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id
   OR NEW.type IS DISTINCT FROM OLD.type OR NEW.category IS DISTINCT FROM OLD.category
   OR NEW.m004_entry IS NULL OR NEW.m004_entry->'operationId' IS DISTINCT FROM OLD.m004_entry->'operationId'
   OR NEW.m004_entry->'ids' IS DISTINCT FROM OLD.m004_entry->'ids'
   OR NEW.m004_entry->'canonical' IS DISTINCT FROM OLD.m004_entry->'canonical'
   OR NEW.m004_entry->'owner' IS DISTINCT FROM OLD.m004_entry->'owner'
  THEN RAISE EXCEPTION 'M004 R9 historical identity immutable' USING ERRCODE='23514'; END IF;
  IF NEW.m004_entry IS NOT DISTINCT FROM OLD.m004_entry THEN RETURN NEW; END IF;
  IF (NEW.m004_entry-'revision'-'path') IS DISTINCT FROM (OLD.m004_entry-'revision'-'path')
   OR NEW.m004_entry->'path' IS NOT DISTINCT FROM OLD.m004_entry->'path'
  THEN RAISE EXCEPTION 'M004 R9 explicit path edit required' USING ERRCODE='23514'; END IF;
  -- Fall through to existing validated path, owner, conditional MFA and FOR SHARE checks.
 END IF;$new$,$old$IF TG_OP='UPDATE' THEN
  IF NEW.m004_entry IS DISTINCT FROM OLD.m004_entry OR
    (OLD.m004_entry IS NOT NULL AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id))
  THEN RAISE EXCEPTION 'M004 historical entry immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;$old$)) IS DISTINCT FROM '5e93c2b16a57edb74d06c52e030a51e5' THEN RAISE EXCEPTION 'R9 entry reverse hash mismatch'; END IF;
END $reverse_hash$;
GRANT USAGE ON SCHEMA mmh_m004_r9_private TO authenticated;
SET LOCAL ROLE mmh_m004_r9_reference_reader;
GRANT EXECUTE ON FUNCTION mmh_m004_r9_private.delete_eligible(bigint,jsonb) TO authenticated;
RESET ROLE;
GRANT EXECUTE ON FUNCTION public.m004_r9_delete_eligible(bigint,jsonb) TO authenticated;

DO $invocation_acl$
BEGIN
 IF NOT has_schema_privilege('authenticated','mmh_m004_r9_private','USAGE')
 OR has_schema_privilege('authenticated','mmh_m004_r9_private','CREATE')
 OR NOT has_function_privilege('authenticated','public.m004_r9_delete_eligible(bigint,jsonb)','EXECUTE')
 OR NOT has_function_privilege('authenticated','mmh_m004_r9_private.delete_eligible(bigint,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','mmh_m004_r9_private.request_owner()','EXECUTE')
 OR has_function_privilege('authenticated','mmh_m004_r9_private.current_reference_guard()','EXECUTE')
 OR pg_has_role('authenticated','mmh_m004_r9_reference_reader','MEMBER')
 THEN RAISE EXCEPTION 'R9 authenticated invocation ACL mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','service_role']) a(r)
 WHERE has_schema_privilege(a.r,'mmh_m004_r9_private','USAGE')
 OR has_function_privilege(a.r,'public.m004_r9_delete_eligible(bigint,jsonb)','EXECUTE')
 OR has_function_privilege(a.r,'mmh_m004_r9_private.delete_eligible(bigint,jsonb)','EXECUTE')
 OR has_function_privilege(a.r,'mmh_m004_r9_private.current_reference_guard()','EXECUTE')
 OR has_function_privilege(a.r,'mmh_m004_r9_private.request_owner()','EXECUTE'))
 THEN RAISE EXCEPTION 'R9 nonmember invocation exposed'; END IF;
END $invocation_acl$;

-- No claims or real member sessions are created. Verify no-session denial.
SET LOCAL ROLE authenticated;
DO $no_session$ BEGIN
 BEGIN
  PERFORM public.m004_r9_delete_eligible(1,'{"type":"test","transaction":"test","category":"test"}'::jsonb);
  RAISE EXCEPTION 'R9 missing session accepted by wrapper';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM IS DISTINCT FROM 'M004 R9 owner/session required' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM mmh_m004_r9_private.delete_eligible(1,'{"type":"test","transaction":"test","category":"test"}'::jsonb);
  RAISE EXCEPTION 'R9 missing session accepted by helper';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM IS DISTINCT FROM 'M004 R9 owner/session required' THEN RAISE; END IF;
 END;
END $no_session$;
RESET ROLE;
DO $prod_policies$
BEGIN
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND policyname<>'m004_r9_reference_reader')<>15
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND policyname<>'m004_r9_reference_reader' AND
  (roles<>ARRAY['authenticated']::name[] OR NOT(
    (policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND cmd='ALL' AND md5(qual)='0e3490fe70d65a5f0f029613dd554992' AND md5(with_check)='0e3490fe70d65a5f0f029613dd554992')
    OR (permissive='PERMISSIVE' AND ((cmd='SELECT' AND policyname=tablename||'_select_own' AND md5(qual)='ff452c766f1dd1d84c376129b36406c1' AND with_check IS NULL)
    OR (cmd='INSERT' AND policyname=tablename||'_insert_own' AND qual IS NULL AND md5(with_check)='ff452c766f1dd1d84c376129b36406c1')
    OR (cmd='UPDATE' AND policyname=tablename||'_update_own' AND md5(qual)='ff452c766f1dd1d84c376129b36406c1' AND md5(with_check)='ff452c766f1dd1d84c376129b36406c1')
    OR (cmd='DELETE' AND policyname=tablename||'_delete_own' AND md5(qual)='ff452c766f1dd1d84c376129b36406c1' AND with_check IS NULL))) IS TRUE)))
 THEN RAISE EXCEPTION 'R9 production RLS baseline mismatch'; END IF;
END $prod_policies$;
DO $unchanged$
BEGIN
 IF current_user<>'postgres'
 OR md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r3_security.session_access_ok()'))) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR pg_get_functiondef(to_regprocedure('mmh_n10_security.mfa_access_ok()')) IS DISTINCT FROM $mfa$CREATE OR REPLACE FUNCTION mmh_n10_security.mfa_access_ok()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT COALESCE(
    (auth.uid() IS NOT NULL)
    AND (
      (auth.jwt() ->> 'aal') = 'aal2'
      OR NOT EXISTS (
        SELECT 1 FROM auth.mfa_factors AS factor
        WHERE factor.user_id = auth.uid()
          AND factor.status::text = 'verified'
      )
    ), false
  );
$function$
$mfa$
 OR (SELECT count(*) FROM pg_class WHERE oid IN ('public.personal_configuration'::regclass,'public.transactions'::regclass,'public.budgets'::regclass) AND relrowsecurity)<>3
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND policyname='m004_r9_reference_reader' AND roles=ARRAY['mmh_m004_r9_reference_reader']::name[] AND cmd='SELECT' AND permissive='PERMISSIVE' AND regexp_replace(qual,'[[:space:]]','','g')='(user_id=(SELECTmmh_m004_r9_private.request_owner()ASrequest_owner))')<>3
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_m004_r9_reference_reader' AND NOT(rolcanlogin OR rolinherit OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.personal_configuration'::regclass AND tgname='m004_r9_current_reference' AND tgenabled='O' AND tgfoid=to_regprocedure('mmh_m004_r9_private.current_reference_guard()'))
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r9_private.current_reference_guard()'))) IS DISTINCT FROM '99ae1fc03a9a8d4bca46f60cb4434b4a'
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r9_private.delete_eligible(bigint,jsonb)'))) IS DISTINCT FROM '725fd0cc934a6833ce830d55290731a2'
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_r9_delete_eligible(bigint,jsonb)'))) IS DISTINCT FROM '886501b2bb5bab39e88a029b468414c5'
 THEN RAISE EXCEPTION 'R9 immutable production baseline mismatch'; END IF;
END $unchanged$;
COMMIT;
