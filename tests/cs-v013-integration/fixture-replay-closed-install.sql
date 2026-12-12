-- Auth-Staging ONLY. Separate installation approval required.
-- Derived from successful rollback fixture 16563fd. No role, grant, seed or activation.
-- Provisional capacity 4096, batch 128, grace 60s: not approved for live activation.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
DO $guard$ BEGIN
 IF to_regnamespace('cs_v013_replay_private') IS NOT NULL THEN
  RAISE EXCEPTION 'fixture already exists';
 END IF;
END $guard$;
CREATE SCHEMA cs_v013_replay_private;
REVOKE ALL ON SCHEMA cs_v013_replay_private FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE cs_v013_replay_private.gateway_nonce (
 nonce text CONSTRAINT gateway_nonce_pkey PRIMARY KEY CHECK (nonce ~ '^[0-9a-f]{32}$'),
 expires_at bigint NOT NULL CHECK (expires_at >= 0)
);
CREATE INDEX gateway_nonce_expiry_idx ON cs_v013_replay_private.gateway_nonce(expires_at,nonce);
CREATE TABLE cs_v013_replay_private.gate (
 singleton boolean PRIMARY KEY CHECK (singleton),
 high_water bigint NOT NULL CHECK (high_water >= 0)
);
REVOKE ALL ON TABLE cs_v013_replay_private.gateway_nonce,cs_v013_replay_private.gate FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE cs_v013_replay_private.gateway_nonce ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_replay_private.gate ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION cs_v013_replay_private.consume(p_nonce text,p_expires_at bigint)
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
 SELECT g.high_water INTO v_high FROM cs_v013_replay_private.gate g WHERE g.singleton FOR UPDATE;
 IF NOT FOUND THEN
  RETURN QUERY SELECT false,p_nonce,p_expires_at; RETURN;
 END IF;
 v_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF v_now<v_high OR p_expires_at NOT BETWEEN v_now+2 AND v_now+19 THEN
  RETURN QUERY SELECT false,p_nonce,p_expires_at; RETURN;
 END IF;
 UPDATE cs_v013_replay_private.gate SET high_water=v_now WHERE singleton;
 -- Retain expired records beyond the signed proof acceptance window.
 -- Never accept a rolled-back server clock after committed cleanup.
 DELETE FROM cs_v013_replay_private.gateway_nonce n
 WHERE n.nonce IN (
  SELECT e.nonce FROM cs_v013_replay_private.gateway_nonce e
  WHERE e.expires_at < v_now-60 ORDER BY e.expires_at,e.nonce LIMIT 128
 );
 IF (SELECT count(*) FROM cs_v013_replay_private.gateway_nonce)>=4096 THEN
  RETURN QUERY SELECT false,p_nonce,p_expires_at; RETURN;
 END IF;
 INSERT INTO cs_v013_replay_private.gateway_nonce(nonce,expires_at) VALUES(p_nonce,p_expires_at)
 ON CONFLICT ON CONSTRAINT gateway_nonce_pkey DO NOTHING;
 GET DIAGNOSTICS v_inserted=ROW_COUNT;
 v_after:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF v_after<v_now THEN RAISE EXCEPTION 'clock regressed inside transaction'; END IF;
 UPDATE cs_v013_replay_private.gate SET high_water=v_after WHERE singleton;
 RETURN QUERY SELECT (v_inserted=1 AND v_after<=p_expires_at-2),p_nonce,p_expires_at;
END $body$;
REVOKE ALL ON FUNCTION cs_v013_replay_private.consume(text,bigint) FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE cs_v013_replay_private.gateway_nonce FORCE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_replay_private.gate FORCE ROW LEVEL SECURITY;
DO $verify$
DECLARE v_role text;
BEGIN
 IF (SELECT count(*) FROM pg_class WHERE relnamespace=to_regnamespace('cs_v013_replay_private') AND relkind='r')<>2 THEN RAISE EXCEPTION 'I01 table count'; END IF;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=to_regnamespace('cs_v013_replay_private') AND NOT prosecdef)<>1 THEN RAISE EXCEPTION 'I02 function count or security'; END IF;
 IF (SELECT count(*) FROM pg_class WHERE relnamespace=to_regnamespace('cs_v013_replay_private') AND relkind='r' AND relrowsecurity AND relforcerowsecurity)<>2 THEN RAISE EXCEPTION 'I03 forced RLS'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_replay_private.gate) OR EXISTS(SELECT 1 FROM cs_v013_replay_private.gateway_nonce) THEN RAISE EXCEPTION 'I04 not empty'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='cs_v013_replay_worker') THEN RAISE EXCEPTION 'I05 unexpected worker'; END IF;
 IF (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=to_regnamespace('cs_v013_replay_private'))<>0 THEN RAISE EXCEPTION 'I06 unexpected policy'; END IF;
 FOREACH v_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_schema_privilege(v_role,'cs_v013_replay_private','USAGE') OR has_function_privilege(v_role,'cs_v013_replay_private.consume(text,bigint)','EXECUTE')
   OR EXISTS(SELECT 1 FROM unnest(ARRAY['gateway_nonce','gate']) t WHERE has_table_privilege(v_role,'cs_v013_replay_private.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) THEN RAISE EXCEPTION 'I07 unexpected access'; END IF;
 END LOOP;
 IF to_regclass('cs_v013_replay_private.gateway_nonce_expiry_idx') IS NULL THEN RAISE EXCEPTION 'I08 index missing'; END IF;
END $verify$;
COMMIT;
