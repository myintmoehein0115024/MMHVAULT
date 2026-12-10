-- V0.8.9 isolated rollback-only request admission fixture.
-- Approved execution only in Auth-Staging. No live identity or billing integration.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v089_fixture;
REVOKE ALL ON SCHEMA cs_v089_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v089_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN ('member','staff','admin')),epoch integer NOT NULL CHECK(epoch>0),active boolean NOT NULL);
CREATE TABLE cs_v089_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v089_fixture.actor(id),epoch integer NOT NULL,expires timestamptz NOT NULL,revoked boolean NOT NULL DEFAULT false,aal integer NOT NULL CHECK(aal IN (1,2)));
CREATE TABLE cs_v089_fixture.thread(id text PRIMARY KEY,member_id text NOT NULL REFERENCES cs_v089_fixture.actor(id),staff_id text REFERENCES cs_v089_fixture.actor(id),active boolean NOT NULL);
CREATE TABLE cs_v089_fixture.quota(period date NOT NULL,kind text NOT NULL CHECK(kind IN ('day','month')),subject text NOT NULL,used integer NOT NULL CHECK(used>=0),PRIMARY KEY(period,kind,subject));
CREATE TABLE cs_v089_fixture.clock(id integer PRIMARY KEY CHECK(id=1),stamp timestamptz NOT NULL);
ALTER TABLE cs_v089_fixture.actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v089_fixture.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v089_fixture.thread ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v089_fixture.quota ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v089_fixture.clock ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v089_fixture FROM PUBLIC,anon,authenticated,service_role;
-- All callers are trusted fixture code; supplied session IDs and times are synthetic.
-- Admission lock order: actor, session, optional thread, singleton clock, quota rows.
CREATE FUNCTION cs_v089_fixture.admit(p_session text,p_route text,p_thread text,p_now timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v089_fixture.actor%ROWTYPE; s cs_v089_fixture.session%ROWTYPE; t cs_v089_fixture.thread%ROWTYPE;
 actor_key text; d date; m date; old_stamp timestamptz; k record;
BEGIN
 IF p_session IS NULL OR p_session !~ '^[A-Za-z0-9_-]{1,64}$' THEN RETURN 'denied'; END IF;
 IF p_route IS NULL OR p_route NOT IN ('list','history','read','receipt','attachment') OR
 (p_route='list' AND p_thread IS NOT NULL) OR
 (p_route<>'list' AND (p_thread IS NULL OR p_thread !~ '^[A-Za-z0-9_-]{1,64}$')) THEN RETURN 'invalid'; END IF;
 IF p_now IS NULL OR NOT isfinite(p_now) OR p_now<'2026-12-01T00:00:00Z'::timestamptz OR p_now>='2027-02-01T00:00:00Z'::timestamptz THEN RETURN 'clock_error'; END IF;
 SELECT * INTO a FROM cs_v089_fixture.actor WHERE id=(SELECT actor_id FROM cs_v089_fixture.session WHERE id=p_session) FOR UPDATE;
 IF NOT FOUND OR NOT a.active OR a.role NOT IN ('member','staff') THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v089_fixture.session WHERE id=p_session AND actor_id=a.id FOR UPDATE;
 IF NOT FOUND OR s.revoked OR s.epoch<>a.epoch OR s.expires<=p_now THEN RETURN 'denied'; END IF;
 IF p_route<>'list' THEN
  SELECT * INTO t FROM cs_v089_fixture.thread WHERE id=p_thread FOR UPDATE;
  IF NOT FOUND OR NOT t.active OR (a.role='member' AND t.member_id IS DISTINCT FROM a.id) OR (a.role='staff' AND t.staff_id IS DISTINCT FROM a.id) THEN RETURN 'denied'; END IF;
 END IF;
 SELECT stamp INTO old_stamp FROM cs_v089_fixture.clock WHERE id=1 FOR UPDATE;
 IF NOT FOUND OR p_now<old_stamp THEN RETURN 'clock_error'; END IF;
 UPDATE cs_v089_fixture.clock SET stamp=p_now WHERE id=1;
 d:=(p_now AT TIME ZONE 'UTC')::date;
 m:=date_trunc('month',d::timestamp)::date;
 actor_key:='actor:'||a.id;
 -- Singleton lock prevents first-row creation races as well as concurrent increments.
 FOR k IN SELECT * FROM (VALUES(d,'day',actor_key,3),(m,'month',actor_key,5),(d,'day','global',6),(m,'month','global',9)) AS v(period,kind,subject,cap) LOOP
  IF coalesce((SELECT q.used FROM cs_v089_fixture.quota q WHERE q.period=k.period AND q.kind=k.kind AND q.subject=k.subject),0)>=k.cap THEN RETURN 'quota'; END IF;
 END LOOP;
 INSERT INTO cs_v089_fixture.quota AS q(period,kind,subject,used) VALUES(d,'day',actor_key,1),(m,'month',actor_key,1),(d,'day','global',1),(m,'month','global',1)
 ON CONFLICT(period,kind,subject) DO UPDATE SET used=q.used+1;
 RETURN 'admitted';
END;
$$;
-- Read-only synthetic AAL2 admin aggregate, not a real admin authorization adapter.
CREATE FUNCTION cs_v089_fixture.usage_summary(p_session text,p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v089_fixture.actor%ROWTYPE; s cs_v089_fixture.session%ROWTYPE; d date; m date; old_stamp timestamptz;
BEGIN
 IF p_now IS NULL OR NOT isfinite(p_now) OR p_now<'2026-12-01T00:00:00Z'::timestamptz OR p_now>='2027-02-01T00:00:00Z'::timestamptz THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT * INTO a FROM cs_v089_fixture.actor WHERE id=(SELECT actor_id FROM cs_v089_fixture.session WHERE id=p_session) FOR UPDATE;
 IF NOT FOUND OR NOT a.active OR a.role<>'admin' THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT * INTO s FROM cs_v089_fixture.session WHERE id=p_session AND actor_id=a.id FOR UPDATE;
 IF NOT FOUND OR s.revoked OR s.epoch<>a.epoch OR s.expires<=p_now OR s.aal<>2 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT stamp INTO old_stamp FROM cs_v089_fixture.clock WHERE id=1 FOR SHARE;
 IF NOT FOUND OR p_now<old_stamp THEN RETURN jsonb_build_object('status','denied'); END IF;
 d:=(p_now AT TIME ZONE 'UTC')::date; m:=date_trunc('month',d::timestamp)::date;
 RETURN jsonb_build_object('status','ok','dailyUsed',coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period=d AND kind='day' AND subject='global'),0),'dailyCap',6,'monthlyUsed',coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period=m AND kind='month' AND subject='global'),0),'monthlyCap',9);
END;
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v089_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v089_fixture.actor VALUES ('m1','member',1,true),('m2','member',1,true),('s1','staff',1,true),('s2','staff',1,true),('a1','admin',1,true);
INSERT INTO cs_v089_fixture.session VALUES ('m1a','m1',1,'2027-01-31T00:00:00Z',false,1),('m1b','m1',1,'2027-01-31T00:00:00Z',false,1),('m2a','m2',1,'2027-01-31T00:00:00Z',false,1),('s1a','s1',1,'2027-01-31T00:00:00Z',false,2),('s2a','s2',1,'2027-01-31T00:00:00Z',false,2),('expired','m1',1,'2026-12-10T00:00:00Z',false,1),('revoked','m1',1,'2027-01-31T00:00:00Z',true,1),('admin1','a1',1,'2027-01-31T00:00:00Z',false,1),('admin2','a1',1,'2027-01-31T00:00:00Z',false,2);
INSERT INTO cs_v089_fixture.thread VALUES ('t1','m1','s1',true),('t2','m2','s2',true),('closed','m1','s1',false);
INSERT INTO cs_v089_fixture.clock VALUES (1,'2026-12-01T00:00:00Z');
DO $test$
BEGIN
 IF (cs_v089_fixture.admit('missing','list',NULL,'2026-12-10T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 1: missing identity'; END IF;
 IF (cs_v089_fixture.admit(NULL,'list',NULL,'2026-12-10T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 2: null identity'; END IF;
 IF (cs_v089_fixture.admit('expired','list',NULL,'2026-12-10T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 3: expired identity'; END IF;
 IF (cs_v089_fixture.admit('revoked','list',NULL,'2026-12-10T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 4: revoked identity'; END IF;
 IF (cs_v089_fixture.admit('admin2','list',NULL,'2026-12-10T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 5: admin is not chat identity'; END IF;
 IF (cs_v089_fixture.admit('m1a','send','t1','2026-12-10T00:00:00Z')='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 6: unsupported route'; END IF;
 IF (cs_v089_fixture.admit('m1a','list','t1','2026-12-10T00:00:00Z')='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 7: list rejects thread'; END IF;
 IF (cs_v089_fixture.admit('m1a','history',NULL,'2026-12-10T00:00:00Z')='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 8: history requires thread'; END IF;
 IF (cs_v089_fixture.admit('m1a','history','t2','2026-12-10T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 9: cross owner denied'; END IF;
 IF (cs_v089_fixture.admit('m1a','history','closed','2026-12-10T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 10: closed thread denied'; END IF;
 IF (cs_v089_fixture.admit('s2a','history','t1','2026-12-10T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 11: unassigned staff denied'; END IF;
 IF (cs_v089_fixture.admit('m1a','list',NULL,NULL)='clock_error') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 12: null clock'; END IF;
 IF ((SELECT count(*) FROM cs_v089_fixture.quota)=0) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 13: no quota from denied ingress'; END IF;
 IF (cs_v089_fixture.admit('m1a','list',NULL,'2026-12-10T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 14: first admission'; END IF;
 IF (cs_v089_fixture.admit('m1b','history','t1','2026-12-10T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 15: second device same budget'; END IF;
 IF (cs_v089_fixture.admit('m1a','read','t1','2026-12-10T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 16: read shares quota'; END IF;
 IF (coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2026-12-10' AND kind='day' AND subject='actor:m1'),0)=3 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2026-12-01' AND kind='month' AND subject='actor:m1'),0)=3 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2026-12-10' AND kind='day' AND subject='global'),0)=3 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2026-12-01' AND kind='month' AND subject='global'),0)=3) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 17: all four counters three'; END IF;
 IF (cs_v089_fixture.admit('m1b','list',NULL,'2026-12-10T00:00:00Z')='quota') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 18: actor day cap'; END IF;
 UPDATE cs_v089_fixture.actor SET epoch=2 WHERE id='m1';
 INSERT INTO cs_v089_fixture.session VALUES ('m1new','m1',2,'2027-01-31T00:00:00Z',false,1);
 IF (cs_v089_fixture.admit('m1a','list',NULL,'2026-12-10T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 19: old epoch denied'; END IF;
 IF (cs_v089_fixture.admit('m1new','list',NULL,'2026-12-10T00:00:00Z')='quota') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 20: new epoch shares cap'; END IF;
 IF (cs_v089_fixture.admit('m2a','list',NULL,'2026-12-10T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 21: other member allowed'; END IF;
 IF (cs_v089_fixture.admit('s1a','attachment','t1','2026-12-10T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 22: assigned staff allowed'; END IF;
 IF (cs_v089_fixture.admit('s2a','receipt','t2','2026-12-10T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 23: sixth global request'; END IF;
 IF (cs_v089_fixture.admit('s2a','list',NULL,'2026-12-10T00:00:00Z')='quota') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 24: global day cap'; END IF;
 IF (coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2026-12-10' AND kind='day' AND subject='global'),0)=6 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2026-12-01' AND kind='month' AND subject='global'),0)=6) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 25: global caps unchanged on refusal'; END IF;
 IF (cs_v089_fixture.usage_summary('m1new','2026-12-10T00:00:00Z')=jsonb_build_object('status','denied')) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 26: member cannot read admin summary'; END IF;
 IF (cs_v089_fixture.usage_summary('admin1','2026-12-10T00:00:00Z')=jsonb_build_object('status','denied')) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 27: aal1 admin denied'; END IF;
 IF (cs_v089_fixture.usage_summary('admin2','2026-12-10T00:00:00Z')=jsonb_build_object('status','ok','dailyUsed',6,'dailyCap',6,'monthlyUsed',6,'monthlyCap',9)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 28: aal2 aggregate only'; END IF;
 IF (cs_v089_fixture.admit('m1new','list',NULL,'2026-12-11T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 29: next day allowed'; END IF;
 IF (coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2026-12-11' AND kind='day' AND subject='actor:m1'),0)=1 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2026-12-01' AND kind='month' AND subject='actor:m1'),0)=4) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 30: daily rollover retains month'; END IF;
 IF (cs_v089_fixture.admit('m1new','history','t1','2026-12-11T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 31: fifth actor monthly request'; END IF;
 IF (cs_v089_fixture.admit('m1new','list',NULL,'2026-12-11T00:00:00Z')='quota') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 32: actor month cap'; END IF;
 IF (cs_v089_fixture.admit('m2a','list',NULL,'2026-12-11T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 33: ninth monthly global request'; END IF;
 IF (cs_v089_fixture.admit('s1a','list',NULL,'2026-12-11T00:00:00Z')='quota') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 34: global month cap'; END IF;
 IF (cs_v089_fixture.admit('s2a','list',NULL,'2026-12-10T00:00:00Z')='clock_error') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 35: backward clock denied'; END IF;
 IF (cs_v089_fixture.admit('m1new','list',NULL,'2027-01-01T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 36: new month allowed'; END IF;
 IF (coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2026-12-01' AND kind='month' AND subject='global'),0)=9 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2027-01-01' AND kind='month' AND subject='global'),0)=1) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 37: prior period unchanged'; END IF;
 BEGIN
 IF cs_v089_fixture.admit('m2a','list',NULL,'2027-01-01T00:00:00Z') IS DISTINCT FROM 'admitted' THEN RAISE EXCEPTION 'fixture reserve failed'; END IF;
 RAISE SQLSTATE 'P0890' USING MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'P0890' THEN NULL; END;
 IF (coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2027-01-01' AND kind='day' AND subject='actor:m2'),0)=0 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2027-01-01' AND kind='month' AND subject='actor:m2'),0)=0 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2027-01-01' AND kind='day' AND subject='global'),0)=1 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2027-01-01' AND kind='month' AND subject='global'),0)=1) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 38: reservation subtransaction rolled back'; END IF;
 UPDATE cs_v089_fixture.thread SET staff_id='s2' WHERE id='t1';
 IF (cs_v089_fixture.admit('s1a','history','t1','2027-01-01T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 39: former staff denied'; END IF;
 IF (cs_v089_fixture.admit('s2a','history','t1','2027-01-01T00:00:00Z')='admitted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 40: new staff admitted'; END IF;
 IF (coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2027-01-01' AND kind='month' AND subject='actor:s1'),0)=0 AND coalesce((SELECT used FROM cs_v089_fixture.quota WHERE period='2027-01-01' AND kind='month' AND subject='actor:s2'),0)=1) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 41: denied staff did not charge'; END IF;
 UPDATE cs_v089_fixture.actor SET active=false WHERE id='m2';
 IF (cs_v089_fixture.admit('m2a','list',NULL,'2027-01-01T00:00:00Z')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 42: disabled actor denied'; END IF;
 IF ((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v089_fixture' AND c.relkind='r' AND c.relrowsecurity)=5) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 43: five RLS tables'; END IF;
 IF ((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v089_fixture' AND NOT p.prosecdef)=2) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 44: two invoker functions'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE has_schema_privilege(r.role_name,'cs_v089_fixture','USAGE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 45: client schema access denied'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v089_fixture' AND has_function_privilege(r.role_name,p.oid,'EXECUTE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 46: client function execute denied'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v089_fixture' AND c.relkind='r' AND (has_table_privilege(r.role_name,c.oid,'SELECT') OR has_table_privilege(r.role_name,c.oid,'INSERT') OR has_table_privilege(r.role_name,c.oid,'UPDATE') OR has_table_privilege(r.role_name,c.oid,'DELETE')))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V089 assertion 47: client table privileges denied'; END IF;
END;
$test$;
ROLLBACK;
SELECT to_regnamespace('cs_v089_fixture') IS NULL AS fixture_schema_removed;
