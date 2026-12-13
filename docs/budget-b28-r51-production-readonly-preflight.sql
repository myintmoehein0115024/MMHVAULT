-- R51 production activation read-only preflight; no member records or auth credentials.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
DO $r51_guard$
DECLARE
 d text:=pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure);
 marker text:=E'\nBEGIN\n IF TG_OP=''DELETE'' THEN';
 inserted text:=E'\nBEGIN\n'||$r51addition$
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
$r51addition$||E'\n IF TG_OP=''DELETE'' THEN';
BEGIN
 IF current_user<>'postgres' OR (length(d)-length(replace(d,inserted,'')))/length(inserted)<>1
 OR md5(replace(d,inserted,marker)) IS DISTINCT FROM 'e94abde6a4cdb7f3555c2cdc7556c5c2'
 OR md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'fb74bd8a5a0cc491dcc7b7ee05e0790c'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR md5(pg_get_functiondef('mmh_n10_security.mfa_access_ok()'::regprocedure)) IS DISTINCT FROM '28c9cb5db4aa8b7e605e322cacb34695'
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>17
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal AND tgenabled='O')<>5
 OR (SELECT count(*) FROM pg_constraint WHERE conrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND conname NOT IN ('b27_rollup_closed','b28_rollup_modes'))<>9
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor<>'postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb)
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE') OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 OR pg_has_role('anon','authenticated','USAGE') OR pg_has_role('service_role','authenticated','USAGE') OR pg_has_role('authenticator','authenticated','USAGE')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration') AND policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND roles=ARRAY['authenticated'::name] AND cmd='ALL' AND qual='( SELECT mmh_n10_security.mfa_access_ok() AS mfa_access_ok)' AND with_check=qual)<>2
 THEN RAISE EXCEPTION 'R51 production security baseline mismatch'; END IF;
END $r51_guard$;
SELECT jsonb_build_object(
 'closed_rpc_count',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.prosrc LIKE '%IF true THEN RETURN jsonb_build_object(''status'',''closed''); END IF;%'),
 'closed_mode',EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed'),
 'identity_closed',mmh_budget_b27_private.session_owner() IS NULL,
 'private_evidence_empty',NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts) AND NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots) AND NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts),
 'platform_roles',(SELECT jsonb_agg(jsonb_build_array(rolname,pg_has_role(oid,'authenticated','USAGE'),pg_has_role(oid,'authenticated','SET')) ORDER BY rolname) FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','postgres','service_role')),
 'rpc_direct_owner_only',NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND a.grantee<>p.proowner)
) AS state;
ROLLBACK;
