-- REVIEW ONLY. One rollback-only Auth-Staging ownership feasibility fixture.
-- No LOGIN, password, real account, permanent permission change or production operation.
-- Existing cs_v013_replay_private objects are not touched.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR session_user<>current_user
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolcreaterole AND NOT rolsuper)
 OR to_regnamespace('cs_v013_replay_owner_qa') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('cs_v013_replay_exec_qa','cs_v013_replay_call_qa'))
 THEN RAISE EXCEPTION 'preflight mismatch'; END IF;
END $guard$;
CREATE ROLE cs_v013_replay_exec_qa NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE cs_v013_replay_call_qa NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE SCHEMA cs_v013_replay_owner_qa;
REVOKE ALL ON SCHEMA cs_v013_replay_owner_qa FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v013_replay_owner_qa.gate(singleton boolean PRIMARY KEY CHECK(singleton));
ALTER TABLE cs_v013_replay_owner_qa.gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_replay_owner_qa.gate FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE cs_v013_replay_owner_qa.gate FROM PUBLIC,anon,authenticated,service_role;
CREATE POLICY qa_executor_read ON cs_v013_replay_owner_qa.gate FOR SELECT TO cs_v013_replay_exec_qa USING (true);
GRANT SELECT ON cs_v013_replay_owner_qa.gate TO cs_v013_replay_exec_qa;
GRANT USAGE ON SCHEMA cs_v013_replay_owner_qa TO cs_v013_replay_exec_qa,cs_v013_replay_call_qa;
CREATE FUNCTION cs_v013_replay_owner_qa.internal_probe() RETURNS boolean
 LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp
 AS 'SELECT EXISTS(SELECT 1 FROM cs_v013_replay_owner_qa.gate WHERE singleton)';
REVOKE ALL ON FUNCTION cs_v013_replay_owner_qa.internal_probe() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION cs_v013_replay_owner_qa.internal_probe() TO cs_v013_replay_exec_qa;
CREATE FUNCTION cs_v013_replay_owner_qa.call_probe() RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
BEGIN
 IF session_user<>'cs_v013_replay_call_qa' OR current_user<>'cs_v013_replay_exec_qa' THEN RETURN false; END IF;
 RETURN cs_v013_replay_owner_qa.internal_probe();
END $body$;
REVOKE ALL ON FUNCTION cs_v013_replay_owner_qa.call_probe() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION cs_v013_replay_owner_qa.call_probe() TO cs_v013_replay_call_qa;
-- Only temporary rights on this new role and schema, all in this rollback-only transaction.
GRANT cs_v013_replay_exec_qa TO postgres WITH INHERIT FALSE GRANTED BY postgres;
GRANT cs_v013_replay_exec_qa TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA cs_v013_replay_owner_qa TO cs_v013_replay_exec_qa;
DO $transfer$ BEGIN
 IF NOT pg_has_role('postgres','cs_v013_replay_exec_qa','SET') OR NOT has_schema_privilege('cs_v013_replay_exec_qa','cs_v013_replay_owner_qa','CREATE') THEN RAISE EXCEPTION 'Q01 transfer prerequisites'; END IF;
END $transfer$;
ALTER FUNCTION cs_v013_replay_owner_qa.call_probe() OWNER TO cs_v013_replay_exec_qa;
REVOKE CREATE ON SCHEMA cs_v013_replay_owner_qa FROM cs_v013_replay_exec_qa;
REVOKE cs_v013_replay_exec_qa FROM postgres GRANTED BY postgres RESTRICT;
DO $checks$
DECLARE e oid:='cs_v013_replay_exec_qa'::regrole; w oid:='cs_v013_replay_call_qa'::regrole; r text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='cs_v013_replay_owner_qa.call_probe()'::regprocedure AND proowner=e AND prosecdef AND proconfig=ARRAY['search_path=pg_catalog, pg_temp']) THEN RAISE EXCEPTION 'Q02 wrapper owner/path'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE oid IN (e,w) AND NOT (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))<>2 THEN RAISE EXCEPTION 'Q03 role flags'; END IF;
 IF EXISTS(SELECT 1 FROM pg_auth_members WHERE member IN (e,w)) OR EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid IN (e,w) AND NOT (member='postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)) OR (SELECT count(*) FROM pg_auth_members WHERE roleid IN (e,w))<>2 THEN RAISE EXCEPTION 'Q04 role edges'; END IF;
 IF pg_has_role('postgres',e,'SET') OR pg_has_role('postgres',e,'USAGE') OR has_schema_privilege(e,'cs_v013_replay_owner_qa','CREATE') THEN RAISE EXCEPTION 'Q05 temporary rights remain'; END IF;
 IF NOT has_schema_privilege(w,'cs_v013_replay_owner_qa','USAGE') OR NOT has_function_privilege(w,'cs_v013_replay_owner_qa.call_probe()','EXECUTE') OR has_function_privilege(w,'cs_v013_replay_owner_qa.internal_probe()','EXECUTE') THEN RAISE EXCEPTION 'Q06 wrapper-only'; END IF;
 IF has_table_privilege(w,'cs_v013_replay_owner_qa.gate','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(w,'cs_v013_replay_owner_qa.gate','SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Q07 caller table ACL'; END IF;
 IF NOT has_table_privilege(e,'cs_v013_replay_owner_qa.gate','SELECT') OR has_table_privilege(e,'cs_v013_replay_owner_qa.gate','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR (SELECT relowner FROM pg_class WHERE oid='cs_v013_replay_owner_qa.gate'::regclass)=e OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='cs_v013_replay_owner_qa.gate'::regclass AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'Q08 executor scope'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','cs_v013_session_worker','cs_v013_credential_worker','cs_v013_chat_worker','cs_v013_rate_worker','cs_v013_admin_worker'] LOOP
  IF has_schema_privilege(r,'cs_v013_replay_owner_qa','USAGE,CREATE') OR has_function_privilege(r,'cs_v013_replay_owner_qa.call_probe()','EXECUTE') OR has_function_privilege(r,'cs_v013_replay_owner_qa.internal_probe()','EXECUTE') OR has_table_privilege(r,'cs_v013_replay_owner_qa.gate','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN RAISE EXCEPTION 'Q09 existing role access'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM cs_v013_replay_owner_qa.gate) THEN RAISE EXCEPTION 'Q10 empty gate'; END IF;
END $checks$;
SELECT '10 ownership and metadata assertions completed' AS result;
ROLLBACK;
SELECT to_regnamespace('cs_v013_replay_owner_qa') IS NULL AS schema_removed,
 NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('cs_v013_replay_exec_qa','cs_v013_replay_call_qa')) AS roles_removed;
