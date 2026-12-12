-- REVIEW ONLY: closed Auth-Staging installation; requires separate approval.
-- Prior ownership feasibility: 961e119, 10 assertions passed, rolled back.
-- No password, LOGIN, gate seed, public API, or production changes.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR session_user<>current_user
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolcreaterole AND NOT rolsuper)
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('cs_v013_replay_worker','cs_v013_replay_executor'))
 OR to_regprocedure('cs_v013_replay_private.consume(text,bigint)') IS NULL
 OR to_regprocedure('cs_v013_replay_private.claim(text,bigint)') IS NOT NULL
 OR (SELECT count(*) FROM pg_class WHERE relnamespace=to_regnamespace('cs_v013_replay_private') AND relkind='r' AND relrowsecurity AND relforcerowsecurity)<>2
 OR EXISTS(SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=to_regnamespace('cs_v013_replay_private'))
 THEN RAISE EXCEPTION 'preflight mismatch'; END IF;
END $guard$;
LOCK TABLE cs_v013_replay_private.gate,cs_v013_replay_private.gateway_nonce IN ACCESS EXCLUSIVE MODE;
DO $empty$ BEGIN
 IF EXISTS(SELECT 1 FROM cs_v013_replay_private.gate) OR EXISTS(SELECT 1 FROM cs_v013_replay_private.gateway_nonce) THEN RAISE EXCEPTION 'module must be empty and closed'; END IF;
END $empty$;
CREATE ROLE cs_v013_replay_executor NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE cs_v013_replay_worker NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT USAGE ON SCHEMA cs_v013_replay_private TO cs_v013_replay_executor,cs_v013_replay_worker;
GRANT SELECT,INSERT,DELETE ON cs_v013_replay_private.gateway_nonce TO cs_v013_replay_executor;
GRANT SELECT,UPDATE(high_water) ON cs_v013_replay_private.gate TO cs_v013_replay_executor;
GRANT EXECUTE ON FUNCTION cs_v013_replay_private.consume(text,bigint) TO cs_v013_replay_executor;
CREATE POLICY replay_executor_nonce_read ON cs_v013_replay_private.gateway_nonce FOR SELECT TO cs_v013_replay_executor USING (true);
CREATE POLICY replay_executor_nonce_insert ON cs_v013_replay_private.gateway_nonce FOR INSERT TO cs_v013_replay_executor WITH CHECK (true);
CREATE POLICY replay_executor_nonce_delete ON cs_v013_replay_private.gateway_nonce FOR DELETE TO cs_v013_replay_executor USING (true);
CREATE POLICY replay_executor_gate_read ON cs_v013_replay_private.gate FOR SELECT TO cs_v013_replay_executor USING (singleton);
CREATE POLICY replay_executor_gate_update ON cs_v013_replay_private.gate FOR UPDATE TO cs_v013_replay_executor USING (singleton) WITH CHECK (singleton);
CREATE FUNCTION cs_v013_replay_private.claim(p_nonce text,p_expires_at bigint)
RETURNS TABLE(consumed boolean,nonce text,expires_at bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $body$
BEGIN
 -- Direct PostgreSQL identity only. No JWT, client-supplied identity or SET ROLE.
 IF session_user<>'cs_v013_replay_worker' OR current_user<>'cs_v013_replay_executor' THEN
  RETURN QUERY SELECT false,p_nonce,p_expires_at; RETURN;
 END IF;
 -- The existing serialized invoker routine rejects an empty gate.
 RETURN QUERY SELECT c.consumed,c.nonce,c.expires_at FROM cs_v013_replay_private.consume(p_nonce,p_expires_at) c;
END $body$;
REVOKE ALL ON FUNCTION cs_v013_replay_private.claim(text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION cs_v013_replay_private.claim(text,bigint) TO cs_v013_replay_worker;
-- Temporary, transaction-local ownership prerequisites, proven in the QA fixture.
GRANT cs_v013_replay_executor TO postgres WITH INHERIT FALSE GRANTED BY postgres;
GRANT cs_v013_replay_executor TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA cs_v013_replay_private TO cs_v013_replay_executor;
ALTER FUNCTION cs_v013_replay_private.claim(text,bigint) OWNER TO cs_v013_replay_executor;
REVOKE CREATE ON SCHEMA cs_v013_replay_private FROM cs_v013_replay_executor;
REVOKE cs_v013_replay_executor FROM postgres GRANTED BY postgres RESTRICT;
DO $checks$
DECLARE e oid:='cs_v013_replay_executor'::regrole; w oid:='cs_v013_replay_worker'::regrole; n oid:=to_regnamespace('cs_v013_replay_private'); r oid;
BEGIN
 IF (SELECT count(*) FROM pg_roles WHERE oid IN(e,w) AND NOT (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))<>2 THEN RAISE EXCEPTION 'R01 role flags'; END IF;
 IF EXISTS(SELECT 1 FROM pg_auth_members WHERE member IN(e,w)) OR EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid IN(e,w) AND NOT (member='postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)) OR (SELECT count(*) FROM pg_auth_members WHERE roleid IN(e,w))<>2 THEN RAISE EXCEPTION 'R02 unexpected role edges'; END IF;
 IF pg_has_role('postgres',e,'SET') OR pg_has_role('postgres',e,'USAGE') OR has_schema_privilege(e,n,'CREATE') OR has_schema_privilege(w,n,'CREATE') THEN RAISE EXCEPTION 'R03 temporary rights'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='cs_v013_replay_private.claim(text,bigint)'::regprocedure AND proowner=e AND prosecdef AND proconfig @> ARRAY['search_path=pg_catalog, pg_temp','row_security=on']) OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='cs_v013_replay_private.consume(text,bigint)'::regprocedure AND NOT prosecdef) THEN RAISE EXCEPTION 'R04 function ownership'; END IF;
 IF NOT has_schema_privilege(w,n,'USAGE') OR NOT has_function_privilege(w,'cs_v013_replay_private.claim(text,bigint)','EXECUTE') OR has_function_privilege(w,'cs_v013_replay_private.consume(text,bigint)','EXECUTE') THEN RAISE EXCEPTION 'R05 caller boundary'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace=n AND c.relkind='r' AND (has_table_privilege(w,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(w,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'R06 caller table access'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace=n AND c.relkind='r' AND (c.relowner=e OR NOT c.relrowsecurity OR NOT c.relforcerowsecurity)) OR (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=n AND p.polroles=ARRAY[e])<>5 OR (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=n)<>5 THEN RAISE EXCEPTION 'R07 executor RLS'; END IF;
 IF NOT (has_table_privilege(e,'cs_v013_replay_private.gateway_nonce','SELECT') AND has_table_privilege(e,'cs_v013_replay_private.gateway_nonce','INSERT') AND has_table_privilege(e,'cs_v013_replay_private.gateway_nonce','DELETE') AND has_table_privilege(e,'cs_v013_replay_private.gate','SELECT') AND has_column_privilege(e,'cs_v013_replay_private.gate','high_water','UPDATE') AND has_function_privilege(e,'cs_v013_replay_private.consume(text,bigint)','EXECUTE')) OR has_table_privilege(e,'cs_v013_replay_private.gateway_nonce','UPDATE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_table_privilege(e,'cs_v013_replay_private.gate','INSERT,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_column_privilege(e,'cs_v013_replay_private.gate','singleton','UPDATE') THEN RAISE EXCEPTION 'R08 executor privileges'; END IF;
 FOREACH r IN ARRAY ARRAY['anon'::regrole::oid,'authenticated'::regrole::oid,'service_role'::regrole::oid,'cs_v013_session_worker'::regrole::oid,'cs_v013_credential_worker'::regrole::oid,'cs_v013_chat_worker'::regrole::oid,'cs_v013_rate_worker'::regrole::oid,'cs_v013_admin_worker'::regrole::oid] LOOP
  IF has_schema_privilege(r,n,'USAGE,CREATE') OR has_function_privilege(r,'cs_v013_replay_private.claim(text,bigint)','EXECUTE') OR has_function_privilege(r,'cs_v013_replay_private.consume(text,bigint)','EXECUTE') OR EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace=n AND c.relkind='r' AND (has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'R09 existing roles'; END IF;
 END LOOP;
 FOREACH r IN ARRAY ARRAY[e,w] LOOP
  IF EXISTS(SELECT 1 FROM pg_namespace ns WHERE ns.oid<>n AND ns.nspname NOT LIKE 'pg_%' AND ns.nspname NOT IN('pg_catalog','information_schema') AND has_schema_privilege(r,ns.oid,'CREATE'))
  OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.oid<>n AND ns.nspname NOT LIKE 'pg_%' AND ns.nspname NOT IN('pg_catalog','information_schema') AND has_schema_privilege(r,ns.oid,'USAGE') AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(r,c.oid,'USAGE,SELECT,UPDATE') WHEN c.relkind IN('r','p','v','m','f') THEN has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') ELSE false END)
  OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.oid<>n AND ns.nspname NOT LIKE 'pg_%' AND ns.nspname NOT IN('pg_catalog','information_schema') AND has_schema_privilege(r,ns.oid,'USAGE') AND has_function_privilege(r,p.oid,'EXECUTE'))
  OR has_database_privilege(r,current_database(),'CREATE') THEN RAISE EXCEPTION 'R10 external object access'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM cs_v013_replay_private.gate) OR EXISTS(SELECT 1 FROM cs_v013_replay_private.gateway_nonce) THEN RAISE EXCEPTION 'R11 gate must remain empty'; END IF;
END $checks$;
COMMIT;
