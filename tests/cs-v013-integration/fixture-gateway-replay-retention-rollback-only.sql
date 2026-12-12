-- Review-only isolated Auth-Staging fixture. Separate explicit approval required.
-- No permanent installation, role creation, grants, scheduled tasks or production changes.
-- TEST ONLY: capacity=4, cleanup batch=2, retention grace=60 seconds.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
DO $guard$ BEGIN
 IF to_regnamespace('cs_v013_replay_retention_fixture') IS NOT NULL THEN
  RAISE EXCEPTION 'fixture already exists';
 END IF;
END $guard$;
CREATE SCHEMA cs_v013_replay_retention_fixture;
REVOKE ALL ON SCHEMA cs_v013_replay_retention_fixture FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE cs_v013_replay_retention_fixture.gateway_nonce (
 nonce text CONSTRAINT gateway_nonce_pkey PRIMARY KEY CHECK (nonce ~ '^[0-9a-f]{32}$'),
 expires_at bigint NOT NULL CHECK (expires_at >= 0)
);
CREATE INDEX gateway_nonce_expiry_idx ON cs_v013_replay_retention_fixture.gateway_nonce(expires_at,nonce);
CREATE TABLE cs_v013_replay_retention_fixture.gate (
 singleton boolean PRIMARY KEY CHECK (singleton),
 high_water bigint NOT NULL CHECK (high_water >= 0)
);
REVOKE ALL ON TABLE cs_v013_replay_retention_fixture.gateway_nonce,cs_v013_replay_retention_fixture.gate FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE cs_v013_replay_retention_fixture.gateway_nonce ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_replay_retention_fixture.gate ENABLE ROW LEVEL SECURITY;
INSERT INTO cs_v013_replay_retention_fixture.gate VALUES(true,0);
CREATE FUNCTION cs_v013_replay_retention_fixture.consume(p_nonce text,p_expires_at bigint)
RETURNS TABLE(consumed boolean,nonce text,expires_at bigint)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog
AS $body$
DECLARE
 v_now bigint;
 v_after bigint;
 v_high bigint;
 v_inserted integer;
BEGIN
 IF p_nonce IS NULL OR p_nonce !~ '^[0-9a-f]{32}$' OR p_expires_at IS NULL THEN
  RETURN QUERY SELECT false,p_nonce,p_expires_at; RETURN;
 END IF;
 -- Serialize the capacity decision, cleanup and insertion until COMMIT.
 SELECT g.high_water INTO v_high FROM cs_v013_replay_retention_fixture.gate g WHERE g.singleton FOR UPDATE;
 IF NOT FOUND THEN
  RETURN QUERY SELECT false,p_nonce,p_expires_at; RETURN;
 END IF;
 v_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF v_now<v_high OR p_expires_at NOT BETWEEN v_now+2 AND v_now+19 THEN
  RETURN QUERY SELECT false,p_nonce,p_expires_at; RETURN;
 END IF;
 UPDATE cs_v013_replay_retention_fixture.gate SET high_water=v_now WHERE singleton;
 -- Retain expired records beyond the signed proof acceptance window.
 -- Never accept a rolled-back server clock after committed cleanup.
 DELETE FROM cs_v013_replay_retention_fixture.gateway_nonce n
 WHERE n.nonce IN (
  SELECT e.nonce FROM cs_v013_replay_retention_fixture.gateway_nonce e
  WHERE e.expires_at < v_now-60 ORDER BY e.expires_at,e.nonce LIMIT 2
 );
 IF (SELECT count(*) FROM cs_v013_replay_retention_fixture.gateway_nonce)>=4 THEN
  RETURN QUERY SELECT false,p_nonce,p_expires_at; RETURN;
 END IF;
 INSERT INTO cs_v013_replay_retention_fixture.gateway_nonce(nonce,expires_at) VALUES(p_nonce,p_expires_at)
 ON CONFLICT ON CONSTRAINT gateway_nonce_pkey DO NOTHING;
 GET DIAGNOSTICS v_inserted=ROW_COUNT;
 v_after:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF v_after<v_now THEN RAISE EXCEPTION 'clock regressed inside transaction'; END IF;
 UPDATE cs_v013_replay_retention_fixture.gate SET high_water=v_after WHERE singleton;
 RETURN QUERY SELECT (v_inserted=1 AND v_after<=p_expires_at-2),p_nonce,p_expires_at;
END $body$;
REVOKE ALL ON FUNCTION cs_v013_replay_retention_fixture.consume(text,bigint) FROM PUBLIC,anon,authenticated,service_role;
-- Only synthetic values and owner-level semantics. No real worker role tested.
DO $checks$
DECLARE
 v_now bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 v_role text;
 v_ok boolean;
 v_high bigint;
BEGIN
 SELECT c.consumed INTO STRICT v_ok FROM cs_v013_replay_retention_fixture.consume(repeat('a',32),v_now+17) c;
 IF v_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'B01 initial'; END IF;
 SELECT c.consumed INTO STRICT v_ok FROM cs_v013_replay_retention_fixture.consume(repeat('a',32),v_now+18) c;
 IF v_ok IS DISTINCT FROM false THEN RAISE EXCEPTION 'B02 replay'; END IF;
 IF (SELECT count(*) FROM cs_v013_replay_retention_fixture.gateway_nonce)<>1 THEN RAISE EXCEPTION 'B03 no duplicate growth'; END IF;
 INSERT INTO cs_v013_replay_retention_fixture.gateway_nonce VALUES(repeat('b',32),v_now+17),(repeat('c',32),v_now+17),(repeat('d',32),v_now+17);
 SELECT c.consumed INTO STRICT v_ok FROM cs_v013_replay_retention_fixture.consume(repeat('e',32),v_now+17) c;
 IF v_ok IS DISTINCT FROM false THEN RAISE EXCEPTION 'B04 capacity closed'; END IF;
 IF (SELECT count(*) FROM cs_v013_replay_retention_fixture.gateway_nonce)<>4 THEN RAISE EXCEPTION 'B05 no growth'; END IF;
 -- Seed synthetic aged records, including a recently expired record within grace.
 UPDATE cs_v013_replay_retention_fixture.gateway_nonce SET expires_at=v_now-120 WHERE nonce IN(repeat('a',32),repeat('b',32),repeat('c',32));
 UPDATE cs_v013_replay_retention_fixture.gateway_nonce SET expires_at=v_now-10 WHERE nonce=repeat('d',32);
 SELECT c.consumed INTO STRICT v_ok FROM cs_v013_replay_retention_fixture.consume(repeat('e',32),v_now+17) c;
 IF v_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'B06 capacity recovery'; END IF;
 IF (SELECT count(*) FROM cs_v013_replay_retention_fixture.gateway_nonce WHERE expires_at=v_now-120)<>1 THEN RAISE EXCEPTION 'B07 bounded cleanup'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_replay_retention_fixture.gateway_nonce WHERE nonce=repeat('d',32) AND expires_at=v_now-10) THEN RAISE EXCEPTION 'B08 grace retained'; END IF;
 SELECT c.consumed INTO STRICT v_ok FROM cs_v013_replay_retention_fixture.consume(repeat('f',32),v_now+17) c;
 IF v_ok IS DISTINCT FROM true OR EXISTS(SELECT 1 FROM cs_v013_replay_retention_fixture.gateway_nonce WHERE expires_at=v_now-120) THEN RAISE EXCEPTION 'B09 next batch'; END IF;
 -- Simulate a previously committed later clock, without changing any server setting.
 UPDATE cs_v013_replay_retention_fixture.gate SET high_water=v_now+120 WHERE singleton;
 SELECT c.consumed INTO STRICT v_ok FROM cs_v013_replay_retention_fixture.consume(repeat('0',32),v_now+17) c;
 SELECT high_water INTO STRICT v_high FROM cs_v013_replay_retention_fixture.gate WHERE singleton;
 IF v_ok IS DISTINCT FROM false OR v_high<>v_now+120 THEN RAISE EXCEPTION 'B10 clock rollback denied'; END IF;
 IF (SELECT count(*) FROM cs_v013_replay_retention_fixture.gateway_nonce)<>3 THEN RAISE EXCEPTION 'B11 rejected request leaves rows intact'; END IF;
 FOREACH v_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_schema_privilege(v_role,'cs_v013_replay_retention_fixture','USAGE')
   OR has_function_privilege(v_role,'cs_v013_replay_retention_fixture.consume(text,bigint)','EXECUTE')
   OR has_table_privilege(v_role,'cs_v013_replay_retention_fixture.gateway_nonce','DELETE')
   OR has_table_privilege(v_role,'cs_v013_replay_retention_fixture.gate','UPDATE') THEN RAISE EXCEPTION 'B12 unexpected privileges'; END IF;
 END LOOP;
END $checks$;
ALTER TABLE cs_v013_replay_retention_fixture.gateway_nonce FORCE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_replay_retention_fixture.gate FORCE ROW LEVEL SECURITY;
SELECT '12 owner-level assertions complete' AS result;
ROLLBACK;
SELECT to_regnamespace('cs_v013_replay_retention_fixture') IS NULL AS fixture_schema_removed;
