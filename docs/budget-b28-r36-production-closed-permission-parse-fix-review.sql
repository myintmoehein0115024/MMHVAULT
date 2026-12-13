-- R36: repair the single extra quote after the regclass cast in R34 baseline.
-- R35 SQLSTATE 42601; R26 state independently reverified 14/14. No logic changes.
-- R34 blob a6981dd4305beb3e316328c6dc99972254ce8013; inverse 27f79f296486b6a4e3ee0bc4179a50c211ae2796.
-- R34 release review: R33 staging roundtrip passed; independent readback 14/14.
-- Production-only N10 and original trigger definition not exercised in R33.
-- R30 forward blob 124627750184b65c609f4f1c1725059bf684d42f; independent inverse blob 27f79f296486b6a4e3ee0bc4179a50c211ae2796.
-- R33 tested source 972b74221e2333170daa049e7199770017d9c718. Existing R30 inverse remains compatible;
-- only metadata assertions are added. No new persistent object in R34.
-- B28 R34 production-compatible CLOSED permission/trigger preparation.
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
-- R34 verifies the installed R26 baseline before adding permissions.
DO $r34_closed_baseline$
DECLARE s oid:=to_regnamespace('mmh_budget_b27_private');
BEGIN
 IF s IS NULL
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=s AND NOT prosecdef)<>14
 OR (SELECT count(*) FROM pg_class WHERE relnamespace=s AND relkind='r' AND relrowsecurity)<>3
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='mmh_budget_b27_private')
 OR has_schema_privilege('mmh_budget_b27_writer',s,'USAGE')
 OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=s AND has_function_privilege('mmh_budget_b27_writer',oid,'EXECUTE'))
 OR EXISTS(SELECT 1 FROM pg_class WHERE oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND (has_table_privilege('mmh_budget_b27_writer',oid,'SELECT,INSERT,UPDATE,DELETE') OR has_any_column_privilege('mmh_budget_b27_writer',oid,'SELECT,INSERT,UPDATE')))
 OR has_schema_privilege('mmh_budget_b27_writer','mmh_m004_r3_security','USAGE')
 OR has_function_privilege('mmh_budget_b27_writer','mmh_m004_r3_security.session_access_ok()','EXECUTE')
 OR mmh_budget_b27_private.session_owner() IS NOT NULL
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts)
 THEN RAISE EXCEPTION 'R34 R26 baseline mismatch'; END IF;
END $r34_closed_baseline$;
-- Compare metadata only. No reads or writes of member budget/config rows.
CREATE TEMP TABLE r34_original_security ON COMMIT DROP AS SELECT jsonb_build_object(
 'original_policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname),'[]'::jsonb) FROM pg_policies p WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration') AND policyname NOT LIKE 'b27_writer_%'),
 'original_triggers',(SELECT coalesce(jsonb_agg(jsonb_build_array(tgname,pg_get_triggerdef(oid),tgenabled) ORDER BY tgrelid,tgname),'[]'::jsonb) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal),
 'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_array(conname,pg_get_constraintdef(oid),convalidated) ORDER BY conrelid,conname),'[]'::jsonb) FROM pg_constraint WHERE conrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass)),
 'table_acl_excluding_writer',(SELECT coalesce(jsonb_agg(jsonb_build_array(c.relname,x.grantor,x.grantee,x.privilege_type,x.is_grantable) ORDER BY c.relname,x.grantor,x.grantee,x.privilege_type,x.is_grantable),'[]'::jsonb) FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) x WHERE c.oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND x.grantee<>'mmh_budget_b27_writer'::regrole),
 'column_acl_excluding_writer',(SELECT coalesce(jsonb_agg(jsonb_build_array(a.attrelid,a.attname,x.grantor,x.grantee,x.privilege_type,x.is_grantable) ORDER BY a.attrelid,a.attnum,x.grantor,x.grantee,x.privilege_type,x.is_grantable),'[]'::jsonb) FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) x WHERE a.attrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND a.attnum>0 AND NOT a.attisdropped AND x.grantee<>'mmh_budget_b27_writer'::regrole),
 'rls_flags',(SELECT jsonb_agg(jsonb_build_array(relname,relrowsecurity,relforcerowsecurity) ORDER BY relname) FROM pg_class WHERE oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass)),
 'guard_acls',(SELECT jsonb_agg(jsonb_build_array(p.oid,p.proacl,p.proowner,p.prosecdef,p.proconfig) ORDER BY p.oid) FROM pg_proc p WHERE p.oid IN ('m003_budget_guard_private.guard()'::regprocedure,'m003_budget_guard_private.m004_child_guard()'::regprocedure,'public.m004_config_guard()'::regprocedure,'mmh_n10_security.mfa_access_ok()'::regprocedure)),
 'writer_membership',(SELECT coalesce(jsonb_agg(jsonb_build_array(m.roleid,m.member,m.grantor,m.admin_option,m.inherit_option,m.set_option) ORDER BY m.roleid,m.member,m.grantor),'[]'::jsonb) FROM pg_auth_members m WHERE m.roleid='mmh_budget_b27_writer'::regrole OR m.member='mmh_budget_b27_writer'::regrole)
) AS state;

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
DO $r34_exact_security$
DECLARE before_state jsonb; after_state jsonb;
BEGIN
 SELECT state INTO STRICT before_state FROM pg_temp.r34_original_security;
 SELECT jsonb_build_object(
 'original_policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname),'[]'::jsonb) FROM pg_policies p WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration') AND policyname NOT LIKE 'b27_writer_%'),
 'original_triggers',(SELECT coalesce(jsonb_agg(jsonb_build_array(tgname,pg_get_triggerdef(oid),tgenabled) ORDER BY tgrelid,tgname),'[]'::jsonb) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal),
 'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_array(conname,pg_get_constraintdef(oid),convalidated) ORDER BY conrelid,conname),'[]'::jsonb) FROM pg_constraint WHERE conrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass)),
 'table_acl_excluding_writer',(SELECT coalesce(jsonb_agg(jsonb_build_array(c.relname,x.grantor,x.grantee,x.privilege_type,x.is_grantable) ORDER BY c.relname,x.grantor,x.grantee,x.privilege_type,x.is_grantable),'[]'::jsonb) FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) x WHERE c.oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND x.grantee<>'mmh_budget_b27_writer'::regrole),
 'column_acl_excluding_writer',(SELECT coalesce(jsonb_agg(jsonb_build_array(a.attrelid,a.attname,x.grantor,x.grantee,x.privilege_type,x.is_grantable) ORDER BY a.attrelid,a.attnum,x.grantor,x.grantee,x.privilege_type,x.is_grantable),'[]'::jsonb) FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) x WHERE a.attrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND a.attnum>0 AND NOT a.attisdropped AND x.grantee<>'mmh_budget_b27_writer'::regrole),
 'rls_flags',(SELECT jsonb_agg(jsonb_build_array(relname,relrowsecurity,relforcerowsecurity) ORDER BY relname) FROM pg_class WHERE oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass)),
 'guard_acls',(SELECT jsonb_agg(jsonb_build_array(p.oid,p.proacl,p.proowner,p.prosecdef,p.proconfig) ORDER BY p.oid) FROM pg_proc p WHERE p.oid IN ('m003_budget_guard_private.guard()'::regprocedure,'m003_budget_guard_private.m004_child_guard()'::regprocedure,'public.m004_config_guard()'::regprocedure,'mmh_n10_security.mfa_access_ok()'::regprocedure)),
 'writer_membership',(SELECT coalesce(jsonb_agg(jsonb_build_array(m.roleid,m.member,m.grantor,m.admin_option,m.inherit_option,m.set_option) ORDER BY m.roleid,m.member,m.grantor),'[]'::jsonb) FROM pg_auth_members m WHERE m.roleid='mmh_budget_b27_writer'::regrole OR m.member='mmh_budget_b27_writer'::regrole)
) INTO after_state;
 IF before_state IS DISTINCT FROM after_state THEN RAISE EXCEPTION 'R34 original security metadata changed'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','b28_prune_unused_reviews'))
 OR has_function_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.b28_prune_unused_reviews(integer)','EXECUTE')
 THEN RAISE EXCEPTION 'R34 unexpected public API or prune grant'; END IF;
END $r34_exact_security$;
SELECT 'R34 closed production permission delta verified' AS result;
-- R24 unused-install rollback no longer applies after this delta is installed.
-- Prepare exact inverse permission/trigger delta before approving persistence.
-- Separate activation plan: verified non-bypass writer-owned callable boundary,
-- explicit API exposure and real REST tests; do not grant writer membership to
-- authenticated/anon or use a postgres-owned write RPC.
ROLLBACK;
