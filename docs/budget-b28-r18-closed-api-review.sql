-- B28 R18: private API boundary candidate. Review only, NOT a migration.
-- Depends on a separately authorized B27 R18 staging fixture in the SAME transaction.
-- Do not execute independently, on production, or after the fixture's ROLLBACK.
-- All routes are deliberately closed. No app-role grants, exposed schema change,
-- role membership change, SECURITY DEFINER, table writes, or new storage.
-- Reuse B27's owner/session check, lock order, arithmetic, and receipt implementation.

DO $pre$
BEGIN
 IF to_regnamespace('mmh_budget_b27_private') IS NULL
 OR to_regprocedure('mmh_budget_b27_private.session_owner()') IS NULL
 OR to_regprocedure('mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb)') IS NULL
 OR to_regprocedure('mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid)') IS NULL
 OR to_regprocedure('mmh_budget_b27_private.read_candidate_receipt(uuid)') IS NULL
 THEN RAISE EXCEPTION 'R18 requires separately authorized B27 fixture'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer'
 AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
 AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit)
 THEN RAISE EXCEPTION 'R18 writer role incompatible'; END IF;
 IF pg_has_role('authenticated','mmh_budget_b27_writer','MEMBER')
 OR pg_has_role('anon','mmh_budget_b27_writer','MEMBER')
 OR pg_has_role('service_role','mmh_budget_b27_writer','MEMBER')
 THEN RAISE EXCEPTION 'R18 writer membership unexpected'; END IF;
END $pre$;

CREATE FUNCTION mmh_budget_b27_private.b28_prepare_review(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; g jsonb; n jsonb;
BEGIN
 -- Deliberate literal gate. Enabling requires a separate reviewed change.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'kind' IS DISTINCT FROM 'convert'
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 -- No lock here: the existing core takes the budget row lock first and
 -- then locks/checks the configuration. A changed graph fails closed.
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.prepare_review_candidate(p_request,g,n);
END $fn$;

CREATE FUNCTION mmh_budget_b27_private.b28_commit_once(p_request jsonb,p_review uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; g jsonb; n jsonb; k text;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 k:=p_request->>'kind';
 IF k IS NULL OR k NOT IN ('create','edit','convert')
 OR (k='convert') IS DISTINCT FROM (p_review IS NOT NULL)
 OR (k<>'convert' AND p_request ? 'reviewConfirmation')
 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.commit_candidate(p_request,g,n,p_review);
END $fn$;

CREATE FUNCTION mmh_budget_b27_private.b28_read_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000'::uuid
 THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.read_candidate_receipt(p_operation);
END $fn$;

REVOKE ALL ON FUNCTION mmh_budget_b27_private.b28_prepare_review(jsonb),
 mmh_budget_b27_private.b28_commit_once(jsonb,uuid),
 mmh_budget_b27_private.b28_read_receipt(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.b28_prepare_review(jsonb),
 mmh_budget_b27_private.b28_commit_once(jsonb,uuid),
 mmh_budget_b27_private.b28_read_receipt(uuid) TO mmh_budget_b27_writer;

-- Metadata and closed-route assertions for the future authorized fixture.
DO $verify$
DECLARE f regprocedure; r text;
BEGIN
 FOREACH f IN ARRAY ARRAY[
 'mmh_budget_b27_private.b28_prepare_review(jsonb)'::regprocedure,
 'mmh_budget_b27_private.b28_commit_once(jsonb,uuid)'::regprocedure,
 'mmh_budget_b27_private.b28_read_receipt(uuid)'::regprocedure]
 LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=f AND NOT prosecdef
    AND proconfig @> ARRAY['search_path=""'])
  THEN RAISE EXCEPTION 'R18 unexpected function security %',f; END IF;
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(r,f,'EXECUTE') THEN
    RAISE EXCEPTION 'R18 forbidden execute % %',r,f;
   END IF;
  END LOOP;
  IF NOT has_function_privilege('mmh_budget_b27_writer',f,'EXECUTE')
  THEN RAISE EXCEPTION 'R18 missing private caller permission %',f; END IF;
 END LOOP;
 IF mmh_budget_b27_private.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 THEN RAISE EXCEPTION 'R18 closed route failure'; END IF;
END $verify$;
-- Caller must finish with the original B27 fixture ROLLBACK.
-- No production-compatible identity bridge, public RPC, cleanup, or restore
-- is installed or authorized by this candidate.
