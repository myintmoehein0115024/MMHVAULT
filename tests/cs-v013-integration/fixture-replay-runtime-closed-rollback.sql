-- REVIEW ONLY: separately approve rollback of the still-closed role installation.
-- Never removes the two existing tables, internal consume routine or replay records.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
LOCK TABLE cs_v013_replay_private.gate,cs_v013_replay_private.gateway_nonce IN ACCESS EXCLUSIVE MODE;
DO $guard$ DECLARE e oid:='cs_v013_replay_executor'::regrole; w oid:='cs_v013_replay_worker'::regrole; BEGIN
 IF current_user<>'postgres' OR session_user<>current_user OR (SELECT count(*) FROM pg_roles WHERE oid IN(e,w) AND NOT rolcanlogin)<>2 OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE usesysid IN(e,w)) OR EXISTS(SELECT 1 FROM cs_v013_replay_private.gate) OR EXISTS(SELECT 1 FROM cs_v013_replay_private.gateway_nonce) THEN RAISE EXCEPTION 'not closed and empty'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('cs_v013_replay_private.claim(text,bigint)') AND proowner=e AND prosecdef) OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member IN(e,w)) OR EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid IN(e,w) AND NOT (member='postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)) THEN RAISE EXCEPTION 'ownership or membership changed'; END IF;
END $guard$;
GRANT cs_v013_replay_executor TO postgres WITH INHERIT FALSE GRANTED BY postgres;
GRANT cs_v013_replay_executor TO postgres WITH SET TRUE GRANTED BY postgres;
SET LOCAL ROLE cs_v013_replay_executor;
DROP FUNCTION cs_v013_replay_private.claim(text,bigint) RESTRICT;
RESET ROLE;
REVOKE cs_v013_replay_executor FROM postgres GRANTED BY postgres RESTRICT;
DROP POLICY replay_executor_nonce_read ON cs_v013_replay_private.gateway_nonce;
DROP POLICY replay_executor_nonce_insert ON cs_v013_replay_private.gateway_nonce;
DROP POLICY replay_executor_nonce_delete ON cs_v013_replay_private.gateway_nonce;
DROP POLICY replay_executor_gate_read ON cs_v013_replay_private.gate;
DROP POLICY replay_executor_gate_update ON cs_v013_replay_private.gate;
REVOKE EXECUTE ON FUNCTION cs_v013_replay_private.consume(text,bigint) FROM cs_v013_replay_executor;
REVOKE SELECT,INSERT,DELETE ON cs_v013_replay_private.gateway_nonce FROM cs_v013_replay_executor;
REVOKE SELECT,UPDATE(high_water) ON cs_v013_replay_private.gate FROM cs_v013_replay_executor;
REVOKE USAGE ON SCHEMA cs_v013_replay_private FROM cs_v013_replay_executor,cs_v013_replay_worker;
DROP ROLE cs_v013_replay_worker,cs_v013_replay_executor;
DO $verify$ BEGIN
 IF to_regprocedure('cs_v013_replay_private.claim(text,bigint)') IS NOT NULL OR to_regprocedure('cs_v013_replay_private.consume(text,bigint)') IS NULL OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('cs_v013_replay_worker','cs_v013_replay_executor')) OR EXISTS(SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=to_regnamespace('cs_v013_replay_private')) THEN RAISE EXCEPTION 'rollback verification'; END IF;
END $verify$;
COMMIT;
