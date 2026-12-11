-- Auth-Staging only. Separate approval required. Closed installation, no API execution grant.
-- Private self-bound SECURITY DEFINER is deliberately narrow but still owned by postgres.
-- Existing recovery helper ACL and definition MUST remain unchanged.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $preflight$ BEGIN
 IF current_user<>'postgres' OR to_regnamespace('cs_v013_authority_private') IS NOT NULL OR to_regprocedure('public.mmh_cs_v013_self_authority()') IS NOT NULL OR to_regnamespace('cs_v013_chat_integration') IS NULL THEN RAISE EXCEPTION 'fixture absent or authority collision'; END IF;
 IF md5(pg_get_functiondef(to_regprocedure('public.mmh_is_admin()'))) IS DISTINCT FROM 'fb121af12df251069e7d1d43a66f776a' OR md5(pg_get_functiondef(to_regprocedure('public.mmh_n10_recovery_session_active(uuid,uuid,text)'))) IS DISTINCT FROM 'dcea7947bdd72710e17df4a072f96d8f' THEN RAISE EXCEPTION 'existing authority definition drift'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.staff) THEN RAISE EXCEPTION 'fixture not closed and empty'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker','cs_v013_admin_worker']) AND NOT rolcanlogin AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))<>5 THEN RAISE EXCEPTION 'worker state'; END IF;
END $preflight$;
CREATE SCHEMA cs_v013_authority_private;
REVOKE ALL ON SCHEMA cs_v013_authority_private FROM PUBLIC,anon,authenticated,service_role,cs_v013_credential_worker,cs_v013_session_worker,cs_v013_chat_worker,cs_v013_rate_worker,cs_v013_admin_worker;
CREATE FUNCTION cs_v013_authority_private.self_authority() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE j jsonb; u uuid; sid uuid; now_s bigint; denied constant jsonb:='{"verified":false}'::jsonb;
BEGIN
 -- Closed fixture is denied before inspecting any identity or session.
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled) THEN RETURN denied; END IF;
 j:=auth.jwt();u:=auth.uid();
 IF u IS NULL OR j IS NULL OR j->>'sub' IS DISTINCT FROM u::text OR j->>'iss' IS DISTINCT FROM 'https://ldivswlhtgmznzwhzsoi.supabase.co/auth/v1' OR j->>'role' IS DISTINCT FROM 'authenticated' OR j->>'aal' IS DISTINCT FROM 'aal2' OR j->'is_anonymous' IS DISTINCT FROM 'false'::jsonb OR COALESCE(j->'aud' IN ('"authenticated"'::jsonb,'["authenticated"]'::jsonb),false) IS DISTINCT FROM true THEN RETURN denied; END IF;
 IF j->>'session_id' IS NULL OR j->>'session_id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN denied; END IF;
 sid:=(j->>'session_id')::uuid;
 IF jsonb_typeof(j->'exp') IS DISTINCT FROM 'number' OR jsonb_typeof(j->'iat') IS DISTINCT FROM 'number' OR COALESCE(j->>'exp','') !~ '^[0-9]{1,12}$' OR COALESCE(j->>'iat','') !~ '^[0-9]{1,12}$' OR jsonb_typeof(j->'amr') IS DISTINCT FROM 'array' THEN RETURN denied; END IF;
 now_s:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF (j->>'exp')::bigint<=now_s OR (j->>'iat')::bigint>now_s+5 OR (j->>'iat')::bigint>=(j->>'exp')::bigint THEN RETURN denied; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'amr') a(v) WHERE v->>'method'='totp' AND CASE WHEN jsonb_typeof(v->'timestamp')='number' AND v->>'timestamp' ~ '^[0-9]{1,12}$' THEN (v->>'timestamp')::bigint BETWEEN now_s-300 AND now_s+5 ELSE false END) THEN RETURN denied; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=u AND active AND aal=2) THEN RETURN denied; END IF;
 IF public.mmh_is_admin() IS DISTINCT FROM true THEN RETURN denied; END IF;
 IF public.mmh_n10_recovery_session_active(u,sid,'aal2') IS DISTINCT FROM true THEN RETURN denied; END IF;
 RETURN jsonb_build_object('verified',true,'active',true,'aal',2,'subject',u,'sessionId',sid);
END $$;
REVOKE ALL ON FUNCTION cs_v013_authority_private.self_authority() FROM PUBLIC,anon,authenticated,service_role,cs_v013_credential_worker,cs_v013_session_worker,cs_v013_chat_worker,cs_v013_rate_worker,cs_v013_admin_worker;
CREATE FUNCTION public.mmh_cs_v013_self_authority() RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT cs_v013_authority_private.self_authority() $$;
REVOKE ALL ON FUNCTION public.mmh_cs_v013_self_authority() FROM PUBLIC,anon,authenticated,service_role,cs_v013_credential_worker,cs_v013_session_worker,cs_v013_chat_worker,cs_v013_rate_worker,cs_v013_admin_worker;
DO $check$ DECLARE who text; BEGIN
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=to_regnamespace('cs_v013_authority_private'))<>1 OR NOT (SELECT prosecdef FROM pg_proc WHERE oid=to_regprocedure('cs_v013_authority_private.self_authority()')) THEN RAISE EXCEPTION 'V01 private helper'; END IF;
 IF (SELECT prosecdef FROM pg_proc WHERE oid=to_regprocedure('public.mmh_cs_v013_self_authority()')) IS DISTINCT FROM false THEN RAISE EXCEPTION 'V02 invoker wrapper'; END IF;
 FOREACH who IN ARRAY ARRAY['anon','authenticated','service_role','cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker','cs_v013_admin_worker'] LOOP
 IF has_schema_privilege(who,'cs_v013_authority_private','USAGE') OR has_schema_privilege(who,'cs_v013_authority_private','CREATE') OR has_function_privilege(who,'cs_v013_authority_private.self_authority()','EXECUTE') OR has_function_privilege(who,'public.mmh_cs_v013_self_authority()','EXECUTE') THEN RAISE EXCEPTION 'V03 no access'; END IF;
 END LOOP;
 IF md5(pg_get_functiondef(to_regprocedure('public.mmh_is_admin()'))) IS DISTINCT FROM 'fb121af12df251069e7d1d43a66f776a' OR md5(pg_get_functiondef(to_regprocedure('public.mmh_n10_recovery_session_active(uuid,uuid,text)'))) IS DISTINCT FROM 'dcea7947bdd72710e17df4a072f96d8f' THEN RAISE EXCEPTION 'existing authority definition drift'; END IF;
 IF public.mmh_cs_v013_self_authority() IS DISTINCT FROM '{"verified":false}'::jsonb THEN RAISE EXCEPTION 'V04 closed denial'; END IF;
END $check$;
COMMIT;
SELECT to_regprocedure('public.mmh_cs_v013_self_authority()') IS NOT NULL AS installed,public.mmh_cs_v013_self_authority()='{"verified":false}'::jsonb AS closed;
