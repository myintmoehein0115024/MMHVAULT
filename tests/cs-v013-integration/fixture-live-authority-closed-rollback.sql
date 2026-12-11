-- Closed extension only; separate approval; no CASCADE or existing auth changes.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF to_regnamespace('cs_v013_authority_private') IS NULL OR to_regprocedure('cs_v013_authority_private.self_authority()') IS NULL OR to_regprocedure('public.mmh_cs_v013_self_authority()') IS NULL OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin) THEN RAISE EXCEPTION 'unexpected state'; END IF;
 IF md5(pg_get_functiondef(to_regprocedure('public.mmh_is_admin()'))) IS DISTINCT FROM 'fb121af12df251069e7d1d43a66f776a' OR md5(pg_get_functiondef(to_regprocedure('public.mmh_n10_recovery_session_active(uuid,uuid,text)'))) IS DISTINCT FROM 'dcea7947bdd72710e17df4a072f96d8f' THEN RAISE EXCEPTION 'existing authority definition drift'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role','cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker','cs_v013_admin_worker']) x(who) WHERE has_schema_privilege(who,'cs_v013_authority_private','USAGE') OR has_function_privilege(who,'cs_v013_authority_private.self_authority()','EXECUTE') OR has_function_privilege(who,'public.mmh_cs_v013_self_authority()','EXECUTE')) THEN RAISE EXCEPTION 'authority activated'; END IF;
END $guard$;
DROP FUNCTION public.mmh_cs_v013_self_authority() RESTRICT;
DROP FUNCTION cs_v013_authority_private.self_authority() RESTRICT;
DROP SCHEMA cs_v013_authority_private RESTRICT;
COMMIT;
SELECT to_regnamespace('cs_v013_authority_private') IS NULL AND to_regprocedure('public.mmh_cs_v013_self_authority()') IS NULL AS removed;
