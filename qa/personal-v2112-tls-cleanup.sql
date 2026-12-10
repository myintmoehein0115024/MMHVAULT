-- Candidate cleanup; run only after matching exact approved provisioning.
-- Execute sections as a single batch. No CASCADE, no existing-role change.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF NOT pg_has_role(current_user,'pg_signal_backend','USAGE') OR NOT pg_has_role(current_user,'pg_read_all_stats','USAGE') OR
 to_regnamespace('mmh_board_v2112_qa') IS NULL OR
 (SELECT count(*) FROM pg_roles WHERE rolname IN ('mmh_board_v2112_owner','mmh_board_v2112_read','mmh_board_v2112_refresh','mmh_board_v2112_outsider','mmh_board_v2112_read_login_qa','mmh_board_v2112_refresh_login_qa') AND NOT(rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls))<>6 OR
 (SELECT count(*) FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_board_v2112_qa'))<>9 OR
 (SELECT count(*) FROM pg_class WHERE relnamespace=to_regnamespace('mmh_board_v2112_qa') AND relkind IN ('r','p','v','m','f','S'))<>1
 THEN RAISE EXCEPTION 'cleanup identity preflight failed'; END IF;
END $$;
ALTER ROLE mmh_board_v2112_read_login_qa NOLOGIN PASSWORD NULL;
ALTER ROLE mmh_board_v2112_refresh_login_qa NOLOGIN PASSWORD NULL;
SET LOCAL ROLE mmh_board_v2112_owner;
UPDATE mmh_board_v2112_qa.slot SET enabled=false,cap=0,qa_from=0,qa_until=0,quote=NULL,pending=false;
RESET ROLE;
COMMIT;
-- Disablement committed before signaling exact temporary role sessions.
DO $$
DECLARE s record; stopped integer:=0;
BEGIN
 PERFORM pg_stat_clear_snapshot();
 FOR s IN SELECT pid,usesysid,backend_start FROM pg_stat_activity
  WHERE usename IN ('mmh_board_v2112_read_login_qa','mmh_board_v2112_refresh_login_qa')
  AND backend_type='client backend' AND pid<>pg_backend_pid()
 LOOP
  -- Keep signaling out of WHERE clauses: SQL predicate order is not guaranteed.
  PERFORM pg_stat_clear_snapshot();
  IF EXISTS(SELECT FROM pg_stat_activity a JOIN pg_roles r ON r.oid=a.usesysid
   WHERE a.pid=s.pid AND a.usesysid=s.usesysid AND a.backend_start=s.backend_start
   AND a.backend_type='client backend' AND a.pid<>pg_backend_pid()
   AND r.rolname IN ('mmh_board_v2112_read_login_qa','mmh_board_v2112_refresh_login_qa')
   AND NOT (r.rolsuper OR r.rolcanlogin)) THEN
   IF NOT pg_terminate_backend(s.pid,5000) THEN
    RAISE EXCEPTION 'QA session termination not confirmed; roles remain disabled';
   END IF;
   stopped:=stopped+1;
  END IF;
 END LOOP;
 RAISE NOTICE 'Exact QA sessions terminated: %',stopped;
END $$;
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 PERFORM pg_stat_clear_snapshot();
 IF EXISTS(SELECT FROM pg_stat_activity WHERE usename IN ('mmh_board_v2112_read_login_qa','mmh_board_v2112_refresh_login_qa'))
 THEN RAISE EXCEPTION 'QA sessions remain; roles disabled, stop before DROP'; END IF;
END $$;
SET LOCAL ROLE mmh_board_v2112_owner;
DROP FUNCTION mmh_board_v2112_qa.claim_source(text) RESTRICT;
DROP FUNCTION mmh_board_v2112_qa.complete_source(text,bigint,jsonb) RESTRICT;
DROP FUNCTION mmh_board_v2112_qa.read_board() RESTRICT;
DROP FUNCTION mmh_board_v2112_qa.board(bigint) RESTRICT;
DROP FUNCTION mmh_board_v2112_qa.reserve(text,bigint) RESTRICT;
DROP FUNCTION mmh_board_v2112_qa.finish(text,bigint,bigint,jsonb) RESTRICT;
DROP FUNCTION mmh_board_v2112_qa.set_policy(text,boolean,integer) RESTRICT;
DROP FUNCTION mmh_board_v2112_qa.valid_quote(text,jsonb,bigint) RESTRICT;
DROP FUNCTION mmh_board_v2112_qa.valid_clock(bigint) RESTRICT;
DROP TABLE mmh_board_v2112_qa.slot RESTRICT;
RESET ROLE;
DROP SCHEMA mmh_board_v2112_qa RESTRICT;
DROP ROLE mmh_board_v2112_read_login_qa,mmh_board_v2112_refresh_login_qa,mmh_board_v2112_owner,mmh_board_v2112_read,mmh_board_v2112_refresh,mmh_board_v2112_outsider;
COMMIT;
SELECT to_regnamespace('mmh_board_v2112_qa') IS NULL AS schema_absent,(SELECT count(*) FROM pg_roles WHERE rolname IN ('mmh_board_v2112_owner','mmh_board_v2112_read','mmh_board_v2112_refresh','mmh_board_v2112_outsider','mmh_board_v2112_read_login_qa','mmh_board_v2112_refresh_login_qa')) AS roles_remaining;
