-- Candidate cleanup; run only after matching exact approved provisioning.
-- Execute sections as a single batch. No CASCADE, no existing-role change.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF NOT pg_has_role(current_user,'pg_signal_backend','USAGE') OR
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
SELECT count(*) AS terminated FROM pg_stat_activity
WHERE usename IN ('mmh_board_v2112_read_login_qa','mmh_board_v2112_refresh_login_qa') AND pid<>pg_backend_pid() AND pg_terminate_backend(pid,5000);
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
