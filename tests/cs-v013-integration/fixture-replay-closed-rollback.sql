-- Separate approval required. Remove only untouched closed replay installation.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
LOCK TABLE cs_v013_replay_private.gate,cs_v013_replay_private.gateway_nonce IN ACCESS EXCLUSIVE MODE;
DO $guard$ DECLARE n oid:=to_regnamespace('cs_v013_replay_private'); BEGIN
 IF n IS NULL OR (SELECT count(*) FROM pg_class WHERE relnamespace=n AND relkind='r')<>2 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=n)<>1 THEN RAISE EXCEPTION 'unexpected structure'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_replay_private.gate) OR EXISTS(SELECT 1 FROM cs_v013_replay_private.gateway_nonce) OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='cs_v013_replay_worker') THEN RAISE EXCEPTION 'fixture no longer closed'; END IF;
 IF EXISTS(SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=n) THEN RAISE EXCEPTION 'unexpected policies'; END IF;
END $guard$;
DROP FUNCTION cs_v013_replay_private.consume(text,bigint) RESTRICT;
DROP TABLE cs_v013_replay_private.gateway_nonce,cs_v013_replay_private.gate RESTRICT;
DROP SCHEMA cs_v013_replay_private RESTRICT;
COMMIT;
