-- V0.3.0 rollback-only role fixture. No real auth.sessions reads or persistent interface.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA mmh_cs_v030_fixture;
REVOKE ALL ON SCHEMA mmh_cs_v030_fixture FROM PUBLIC, anon, authenticated;
CREATE TABLE mmh_cs_v030_fixture.ticket(
 singleton boolean PRIMARY KEY CHECK(singleton),
 actor uuid NOT NULL, session_id uuid NOT NULL,
 expires_at timestamptz NOT NULL, consumed_at timestamptz
);
CREATE TABLE mmh_cs_v030_fixture.session_fixture(
 id uuid PRIMARY KEY, actor uuid NOT NULL, aal text NOT NULL, active boolean NOT NULL, expires_at timestamptz NOT NULL
);
ALTER TABLE mmh_cs_v030_fixture.ticket ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v030_fixture.session_fixture ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_cs_v030_fixture FROM PUBLIC, anon, authenticated;
-- SECURITY DEFINER in an unexposed fixture schema, fixed search_path, no dynamic SQL.
-- Actual deployment requires a narrowly privileged owner and a separate real-session review.
CREATE FUNCTION mmh_cs_v030_fixture.consume()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE claims jsonb:=auth.jwt(); actor_id uuid; sid uuid; stamp timestamptz:=clock_timestamp();
BEGIN
 IF claims IS NULL OR claims->>'role' IS DISTINCT FROM 'authenticated' OR claims->>'aal' IS DISTINCT FROM 'aal2' THEN RETURN false; END IF;
 BEGIN
  actor_id:=auth.uid(); sid:=(claims->>'session_id')::uuid;
  IF actor_id IS NULL OR sid IS NULL OR (claims->>'exp') IS NULL OR (claims->>'exp')::bigint<=extract(epoch FROM stamp) THEN RETURN false; END IF;
 EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
 END;
 PERFORM 1 FROM mmh_cs_v030_fixture.session_fixture s WHERE s.id=sid AND s.actor=actor_id AND s.aal='aal2' AND s.active AND s.expires_at>stamp FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 -- Global, atomic, no refund and no per-process state. Recheck time after acquiring row lock.
 UPDATE mmh_cs_v030_fixture.ticket t SET consumed_at=clock_timestamp()
 WHERE t.singleton AND t.actor=actor_id AND t.session_id=sid AND t.consumed_at IS NULL
 AND t.expires_at>clock_timestamp() AND (claims->>'exp')::bigint>extract(epoch FROM clock_timestamp())
 AND EXISTS(SELECT 1 FROM mmh_cs_v030_fixture.session_fixture s WHERE s.id=sid AND s.actor=actor_id AND s.active AND s.aal='aal2' AND s.expires_at>clock_timestamp());
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION mmh_cs_v030_fixture.consume() FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA mmh_cs_v030_fixture TO authenticated;
GRANT EXECUTE ON FUNCTION mmh_cs_v030_fixture.consume() TO authenticated;
INSERT INTO mmh_cs_v030_fixture.ticket VALUES(true,'10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',clock_timestamp()+interval '5 minutes',NULL);
INSERT INTO mmh_cs_v030_fixture.session_fixture VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','aal2',true,clock_timestamp()+interval '5 minutes'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','aal2',true,clock_timestamp()+interval '5 minutes'),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','aal2',true,clock_timestamp()+interval '5 minutes');
DO $$
BEGIN
 IF has_function_privilege('anon','mmh_cs_v030_fixture.consume()','EXECUTE') THEN RAISE EXCEPTION 'T01'; END IF;
 IF has_schema_privilege('anon','mmh_cs_v030_fixture','USAGE') THEN RAISE EXCEPTION 'T02'; END IF;
 IF has_table_privilege('authenticated','mmh_cs_v030_fixture.ticket','SELECT') OR has_table_privilege('authenticated','mmh_cs_v030_fixture.ticket','UPDATE') THEN RAISE EXCEPTION 'T03'; END IF;
 IF has_table_privilege('authenticated','mmh_cs_v030_fixture.session_fixture','SELECT') THEN RAISE EXCEPTION 'T04'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE base jsonb:=jsonb_build_object('role','authenticated','aal','aal2','sub','10000000-0000-4000-8000-000000000001','session_id','20000000-0000-4000-8000-000000000001','exp',floor(extract(epoch FROM clock_timestamp()+interval '5 minutes'))::bigint);
BEGIN
 PERFORM set_config('request.jwt.claim','',true);
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{}',true);
 IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T05'; END IF;
 PERFORM set_config('request.jwt.claims',(base||'{"aal":"aal1"}'::jsonb)::text,true);
 IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T06'; END IF;
 PERFORM set_config('request.jwt.claims',(base||'{"sub":"10000000-0000-4000-8000-000000000002","session_id":"20000000-0000-4000-8000-000000000003"}'::jsonb)::text,true);
 IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T07'; END IF;
 PERFORM set_config('request.jwt.claims',(base||'{"session_id":"20000000-0000-4000-8000-000000000002"}'::jsonb)::text,true);
 IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T08'; END IF;
 PERFORM set_config('request.jwt.claims',(base||'{"session_id":"bad"}'::jsonb)::text,true);
 IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T09'; END IF;
 PERFORM set_config('request.jwt.claims',(base||'{"exp":1}'::jsonb)::text,true);
 IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T10'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v030_fixture.ticket; RAISE EXCEPTION 'T11'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE mmh_cs_v030_fixture.ticket SET consumed_at=NULL; RAISE EXCEPTION 'T12'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claims',base::text,true);
 IF NOT mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T13'; END IF;
 IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T14'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM mmh_cs_v030_fixture.ticket WHERE consumed_at IS NOT NULL)<>1 THEN RAISE EXCEPTION 'T15'; END IF;
END $$;
-- Owner-only fixture resets to exercise expired/revoked cases; never exposed through function.
UPDATE mmh_cs_v030_fixture.ticket SET consumed_at=NULL,expires_at=clock_timestamp()-interval '1 second';
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T16'; END IF; END $$;
RESET ROLE;
UPDATE mmh_cs_v030_fixture.ticket SET expires_at=clock_timestamp()+interval '5 minutes';
UPDATE mmh_cs_v030_fixture.session_fixture SET active=false;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T17'; END IF; END $$;
RESET ROLE;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM mmh_cs_v030_fixture.ticket WHERE consumed_at IS NOT NULL) THEN RAISE EXCEPTION 'T18'; END IF; END $$;
UPDATE mmh_cs_v030_fixture.session_fixture SET active=true,expires_at=clock_timestamp()-interval '1 second';
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF mmh_cs_v030_fixture.consume() THEN RAISE EXCEPTION 'T19'; END IF; END $$;
RESET ROLE;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM mmh_cs_v030_fixture.ticket WHERE consumed_at IS NOT NULL) THEN RAISE EXCEPTION 'T20'; END IF; END $$;
ROLLBACK;
SELECT to_regnamespace('mmh_cs_v030_fixture') IS NULL AS fixture_schema_removed;
