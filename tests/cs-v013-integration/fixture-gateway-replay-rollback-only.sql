-- REVIEW ONLY until separately approved for Auth-Staging.
-- Rollback-only fixture; never a production migration or an activation script.
-- No role creation, no role grants, no existing table or authentication changes.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
DO $guard$
BEGIN
 IF to_regnamespace('cs_v013_replay_private') IS NOT NULL THEN
  RAISE EXCEPTION 'fixture schema already exists; stop without modifying it';
 END IF;
END $guard$;
CREATE SCHEMA cs_v013_replay_private;
REVOKE ALL ON SCHEMA cs_v013_replay_private FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE cs_v013_replay_private.gateway_nonce (
 nonce text CONSTRAINT gateway_nonce_pkey PRIMARY KEY CHECK (nonce ~ '^[0-9a-f]{32}$'),
 expires_at bigint NOT NULL CHECK (expires_at >= 0)
);
REVOKE ALL ON TABLE cs_v013_replay_private.gateway_nonce FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE cs_v013_replay_private.gateway_nonce ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION cs_v013_replay_private.consume(p_nonce text, p_expires_at bigint)
RETURNS TABLE(consumed boolean, nonce text, expires_at bigint)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $body$
DECLARE
 v_now bigint;
 v_after bigint;
 v_inserted integer;
BEGIN
 v_now := floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF p_nonce IS NULL OR p_nonce !~ '^[0-9a-f]{32}$' OR p_expires_at IS NULL
    OR p_expires_at NOT BETWEEN v_now + 2 AND v_now + 19 THEN
  RETURN QUERY SELECT false, p_nonce, p_expires_at;
  RETURN;
 END IF;
 INSERT INTO cs_v013_replay_private.gateway_nonce(nonce, expires_at)
 VALUES(p_nonce, p_expires_at)
 ON CONFLICT ON CONSTRAINT gateway_nonce_pkey DO NOTHING;
 GET DIAGNOSTICS v_inserted = ROW_COUNT;
 v_after := floor(extract(epoch FROM clock_timestamp()))::bigint;
 RETURN QUERY SELECT (v_inserted = 1 AND v_after >= v_now AND v_after <= p_expires_at - 2), p_nonce, p_expires_at;
END $body$;
REVOKE ALL ON FUNCTION cs_v013_replay_private.consume(text,bigint) FROM PUBLIC, anon, authenticated, service_role;
-- Owner-only semantics checks; no SET ROLE, no public grants, no actual member data.
-- These checks do not establish runtime worker authorization or real concurrent transactions.
DO $checks$
DECLARE
 v_now bigint := floor(extract(epoch FROM clock_timestamp()))::bigint;
 v_result record;
 v_role text;
BEGIN
 SELECT * INTO STRICT v_result FROM cs_v013_replay_private.consume(repeat('a',32),v_now+17);
 IF v_result.consumed IS DISTINCT FROM true OR v_result.nonce IS DISTINCT FROM repeat('a',32)
    OR v_result.expires_at IS DISTINCT FROM v_now+17 THEN RAISE EXCEPTION 'A01 first claim'; END IF;
 SELECT * INTO STRICT v_result FROM cs_v013_replay_private.consume(repeat('a',32),v_now+17);
 IF v_result.consumed IS DISTINCT FROM false THEN RAISE EXCEPTION 'A02 duplicate'; END IF;
 SELECT * INTO STRICT v_result FROM cs_v013_replay_private.consume(repeat('a',32),v_now+18);
 IF v_result.consumed IS DISTINCT FROM false THEN RAISE EXCEPTION 'A03 changed expiry replay'; END IF;
 SELECT * INTO STRICT v_result FROM cs_v013_replay_private.consume(repeat('b',32),v_now+17);
 IF v_result.consumed IS DISTINCT FROM true THEN RAISE EXCEPTION 'A04 independent nonce'; END IF;
 SELECT * INTO STRICT v_result FROM cs_v013_replay_private.consume('bad',v_now+17);
 IF v_result.consumed IS DISTINCT FROM false THEN RAISE EXCEPTION 'A05 malformed nonce'; END IF;
 SELECT * INTO STRICT v_result FROM cs_v013_replay_private.consume(repeat('c',32),v_now-30);
 IF v_result.consumed IS DISTINCT FROM false THEN RAISE EXCEPTION 'A06 expired'; END IF;
 SELECT * INTO STRICT v_result FROM cs_v013_replay_private.consume(repeat('d',32),v_now+60);
 IF v_result.consumed IS DISTINCT FROM false THEN RAISE EXCEPTION 'A07 future expiry'; END IF;
 SELECT * INTO STRICT v_result FROM cs_v013_replay_private.consume(NULL,NULL);
 IF v_result.consumed IS DISTINCT FROM false THEN RAISE EXCEPTION 'A08 null inputs'; END IF;
 IF (SELECT count(*) FROM cs_v013_replay_private.gateway_nonce) <> 2 THEN RAISE EXCEPTION 'A09 row count'; END IF;
 FOREACH v_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_schema_privilege(v_role,'cs_v013_replay_private','USAGE')
     OR has_table_privilege(v_role,'cs_v013_replay_private.gateway_nonce','SELECT')
     OR has_table_privilege(v_role,'cs_v013_replay_private.gateway_nonce','INSERT')
     OR has_function_privilege(v_role,'cs_v013_replay_private.consume(text,bigint)','EXECUTE') THEN
   RAISE EXCEPTION 'A10 unexpected privilege: %',v_role;
  END IF;
 END LOOP;
END $checks$;
ALTER TABLE cs_v013_replay_private.gateway_nonce FORCE ROW LEVEL SECURITY;
-- No activation: bounded retention, approved cleanup and dedicated TLS/role checks remain mandatory.
SELECT '10 fixture assertions completed; awaiting rollback' AS result;
ROLLBACK;
SELECT to_regnamespace('cs_v013_replay_private') IS NULL AS fixture_schema_removed;
