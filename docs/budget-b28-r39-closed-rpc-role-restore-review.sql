-- R39 corrects R38 temporary role membership restoration, not an activation.
-- R38 source blob 7a744fa1c4ca6485dc11c5aef91a71bc2674debd. PostgreSQL 17 membership semantics still require actual staging verification.
-- B28 R39 closed API boundary candidate. Review only; no execution without approval.
-- R37 installed the private permission delta, with all seven gates closed.
-- Three public RPC names are reserved, not executable by browser roles yet.
-- The eventual write boundary is SECURITY DEFINER owned by the non-login,
-- non-bypass-RLS writer (NOT postgres); its functions call existing invoker
-- cores. No dynamic SQL, no arbitrary role, owner or configuration parameters.
BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='2s';
DO $pre$
BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper)
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)<>1
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 OR NOT has_schema_privilege('mmh_budget_b27_writer','public','USAGE')
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR mmh_budget_b27_private.session_owner() IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt'))
 THEN RAISE EXCEPTION 'R38 baseline mismatch'; END IF;
END $pre$;
-- Only inside this transaction: admin may create objects as the restricted owner.
-- The original bootstrap ADMIN-only membership must survive unchanged.
GRANT mmh_budget_b27_writer TO postgres WITH ADMIN TRUE, INHERIT FALSE, SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA public TO mmh_budget_b27_writer;
SET LOCAL ROLE mmh_budget_b27_writer;
CREATE FUNCTION public.b28_prepare_review(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_prepare_review(p_request);
END $rpc$;
CREATE FUNCTION public.b28_commit_once(p_request jsonb,p_review uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_commit_once(p_request,p_review);
END $rpc$;
CREATE FUNCTION public.b28_read_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_read_receipt(p_operation);
END $rpc$;
REVOKE ALL ON FUNCTION public.b28_prepare_review(jsonb),public.b28_commit_once(jsonb,uuid),public.b28_read_receipt(uuid) FROM PUBLIC,anon,authenticated,service_role,authenticator,postgres;
DO $closed$
BEGIN
 IF public.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR public.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR public.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 THEN RAISE EXCEPTION 'R38 closed boundary failure'; END IF;
END $closed$;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM mmh_budget_b27_writer RESTRICT;
-- Restore the existing ADMIN-only grant in place; do not revoke membership.
GRANT mmh_budget_b27_writer TO postgres WITH ADMIN TRUE, INHERIT FALSE, SET FALSE GRANTED BY postgres;
DO $verify$
DECLARE r text;
BEGIN
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'])<>3
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)<>1
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND a.grantee<>p.proowner)
 THEN RAISE EXCEPTION 'R38 owner or ACL boundary mismatch'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','postgres'] LOOP
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND has_function_privilege(r,p.oid,'EXECUTE'))
 OR (r<>'postgres' AND pg_has_role(r,'mmh_budget_b27_writer','MEMBER'))
 THEN RAISE EXCEPTION 'R38 unexpected caller privilege'; END IF;
 END LOOP;
 IF mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 THEN RAISE EXCEPTION 'R38 existing gate changed'; END IF;
END $verify$;
-- Activation is NOT included. Requires separate authorization, session/MFA,
-- protected legacy constraint transition, API grants, real REST verification,
-- and independent rollback review. Review cap and restore remain unresolved.
ROLLBACK;
