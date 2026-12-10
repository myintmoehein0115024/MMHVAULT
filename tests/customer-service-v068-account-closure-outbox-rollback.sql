-- V0.6.8 isolated rollback-only account closure and deletion outbox fixture.
-- NOT a migration, storage worker, or live authentication interface.
-- Execute only after specific approval, solely in Auth-Staging.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v068_fixture;
REVOKE ALL ON SCHEMA cs_v068_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v068_fixture.member(id text PRIMARY KEY,epoch integer NOT NULL CHECK(epoch>0),state text NOT NULL CHECK(state IN ('active','closing','closed')),operation text);
CREATE TABLE cs_v068_fixture.thread(id text PRIMARY KEY,member_id text NOT NULL REFERENCES cs_v068_fixture.member,state text NOT NULL CHECK(state IN ('active','pending','deleted')),held boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v068_fixture.content(thread_id text NOT NULL REFERENCES cs_v068_fixture.thread,body text NOT NULL);
-- present is a synthetic observation, not a cloud object-store response.
CREATE TABLE cs_v068_fixture.attachment(id text PRIMARY KEY,thread_id text NOT NULL REFERENCES cs_v068_fixture.thread,present boolean NOT NULL,UNIQUE(id,thread_id));
CREATE TABLE cs_v068_fixture.job(thread_id text PRIMARY KEY REFERENCES cs_v068_fixture.thread,state text NOT NULL CHECK(state IN ('pending','done')));
CREATE TABLE cs_v068_fixture.work(id text PRIMARY KEY,thread_id text NOT NULL REFERENCES cs_v068_fixture.job,fence integer NOT NULL DEFAULT 0,lease_until integer NOT NULL DEFAULT 0,done boolean NOT NULL DEFAULT false,FOREIGN KEY(id,thread_id) REFERENCES cs_v068_fixture.attachment(id,thread_id));
ALTER TABLE cs_v068_fixture.member ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v068_fixture.thread ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v068_fixture.content ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v068_fixture.attachment ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v068_fixture.job ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v068_fixture.work ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v068_fixture FROM PUBLIC,anon,authenticated,service_role;
-- All entry points are private invoker functions, synthetic inputs only.
-- Lock order: member first, thread second, then work; fixed fixture clock, not production time.
CREATE FUNCTION cs_v068_fixture.close_member(p_member text,p_epoch integer,p_op text,p_confirm boolean)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v068_fixture.member%ROWTYPE; t cs_v068_fixture.thread%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v068_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 IF p_confirm IS DISTINCT FROM true OR p_op IS NULL OR p_op !~ '^[A-Za-z0-9_-]{1,64}$' THEN RETURN 'invalid'; END IF;
 IF a.state<>'active' THEN RETURN CASE WHEN a.operation=p_op THEN 'duplicate' ELSE 'conflict' END; END IF;
 UPDATE cs_v068_fixture.member SET state='closing',epoch=epoch+1,operation=p_op WHERE id=a.id;
 FOR t IN SELECT * FROM cs_v068_fixture.thread WHERE member_id=a.id ORDER BY id FOR UPDATE LOOP
  IF t.state='deleted' THEN CONTINUE; END IF;
  UPDATE cs_v068_fixture.thread SET state='pending' WHERE id=t.id;
  INSERT INTO cs_v068_fixture.job VALUES(t.id,'pending') ON CONFLICT(thread_id) DO NOTHING;
  INSERT INTO cs_v068_fixture.work(id,thread_id) SELECT id,thread_id FROM cs_v068_fixture.attachment WHERE thread_id=t.id ON CONFLICT(id) DO NOTHING;
 END LOOP;
 RETURN 'accepted';
END $$;
CREATE FUNCTION cs_v068_fixture.new_thread(p_member text,p_epoch integer,p_thread text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v068_fixture.member%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v068_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR a.epoch IS DISTINCT FROM p_epoch OR a.state<>'active' THEN RETURN 'denied'; END IF;
 IF p_thread IS NULL OR p_thread !~ '^[A-Za-z0-9_-]{1,64}$' THEN RETURN 'invalid'; END IF;
 INSERT INTO cs_v068_fixture.thread VALUES(p_thread,a.id,'active',false) ON CONFLICT(id) DO NOTHING;
 IF NOT FOUND THEN RETURN 'conflict'; END IF;
 RETURN 'created';
END $$;
CREATE FUNCTION cs_v068_fixture.access_thread(p_member text,p_epoch integer,p_thread text,p_body text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v068_fixture.member%ROWTYPE; t cs_v068_fixture.thread%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v068_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR a.epoch IS DISTINCT FROM p_epoch OR a.state<>'active' THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v068_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR t.member_id<>a.id OR t.state<>'active' THEN RETURN 'denied'; END IF;
 IF p_body IS NULL THEN RETURN 'readable'; END IF;
 IF length(btrim(p_body))<1 OR length(p_body)>500 THEN RETURN 'invalid'; END IF;
 INSERT INTO cs_v068_fixture.content VALUES(t.id,p_body);
 RETURN 'sent';
END $$;
CREATE FUNCTION cs_v068_fixture.claim(p_member text,p_thread text,p_now integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v068_fixture.member%ROWTYPE; t cs_v068_fixture.thread%ROWTYPE; w cs_v068_fixture.work%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v068_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR a.state<>'closing' OR p_now IS NULL OR p_now NOT BETWEEN 1 AND 1000000 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT * INTO t FROM cs_v068_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR t.member_id<>a.id OR t.state<>'pending' OR t.held THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT * INTO w FROM cs_v068_fixture.work WHERE thread_id=t.id AND NOT done AND lease_until<=p_now ORDER BY id LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','empty'); END IF;
 UPDATE cs_v068_fixture.work SET fence=fence+1,lease_until=p_now+10 WHERE id=w.id;
 RETURN jsonb_build_object('status','claimed','id',w.id,'fence',w.fence+1);
END $$;
CREATE FUNCTION cs_v068_fixture.ack(p_member text,p_thread text,p_id text,p_fence integer,p_now integer)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v068_fixture.member%ROWTYPE; t cs_v068_fixture.thread%ROWTYPE; w cs_v068_fixture.work%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v068_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR a.state<>'closing' OR p_now IS NULL OR p_now NOT BETWEEN 1 AND 1000000 THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v068_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR t.member_id<>a.id OR t.state<>'pending' OR t.held THEN RETURN 'denied'; END IF;
 SELECT * INTO w FROM cs_v068_fixture.work WHERE id=p_id AND thread_id=t.id FOR UPDATE;
 IF NOT FOUND OR w.done OR w.fence IS DISTINCT FROM p_fence OR w.fence<1 OR w.lease_until<=p_now OR p_now<w.lease_until-10 THEN RETURN 'denied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v068_fixture.attachment WHERE id=w.id AND thread_id=t.id AND NOT present) THEN RETURN 'unverified'; END IF;
 UPDATE cs_v068_fixture.work SET done=true WHERE id=w.id;
 RETURN 'acked';
END $$;
CREATE FUNCTION cs_v068_fixture.finish_thread(p_member text,p_thread text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v068_fixture.member%ROWTYPE; t cs_v068_fixture.thread%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v068_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR a.state NOT IN ('closing','closed') THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v068_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR t.member_id<>a.id THEN RETURN 'denied'; END IF;
 IF t.state='deleted' THEN RETURN 'duplicate'; END IF;
 IF a.state<>'closing' OR t.state<>'pending' OR t.held OR NOT EXISTS(SELECT 1 FROM cs_v068_fixture.job WHERE thread_id=t.id AND state='pending') THEN RETURN 'denied'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v068_fixture.attachment x WHERE x.thread_id=t.id AND (x.present OR NOT EXISTS(SELECT 1 FROM cs_v068_fixture.work w WHERE w.id=x.id AND w.thread_id=t.id AND w.done))) OR EXISTS(SELECT 1 FROM cs_v068_fixture.work WHERE thread_id=t.id AND NOT done) THEN RETURN 'pending'; END IF;
 DELETE FROM cs_v068_fixture.work WHERE thread_id=t.id;
 DELETE FROM cs_v068_fixture.attachment WHERE thread_id=t.id;
 DELETE FROM cs_v068_fixture.content WHERE thread_id=t.id;
 UPDATE cs_v068_fixture.job SET state='done' WHERE thread_id=t.id;
 UPDATE cs_v068_fixture.thread SET state='deleted' WHERE id=t.id;
 RETURN 'finished';
END $$;
CREATE FUNCTION cs_v068_fixture.finish_member(p_member text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v068_fixture.member%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v068_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR a.state='active' THEN RETURN 'denied'; END IF;
 IF a.state='closed' THEN RETURN 'duplicate'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v068_fixture.thread WHERE member_id=a.id AND state<>'deleted') OR EXISTS(SELECT 1 FROM cs_v068_fixture.job j JOIN cs_v068_fixture.thread t ON t.id=j.thread_id WHERE t.member_id=a.id AND j.state<>'done') THEN RETURN 'pending'; END IF;
 UPDATE cs_v068_fixture.member SET state='closed' WHERE id=a.id;
 RETURN 'finished';
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v068_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v068_fixture.member VALUES ('m1',1,'active',NULL),('m2',1,'active',NULL),('empty',1,'active',NULL);
INSERT INTO cs_v068_fixture.thread VALUES ('t1','m1','active',false),('t2','m1','pending',false),('t3','m2','active',false),('t4','m1','active',false);
INSERT INTO cs_v068_fixture.content VALUES ('t1','fixture one'),('t2','fixture two'),('t3','fixture other'),('t4','fixture without attachment');
INSERT INTO cs_v068_fixture.attachment VALUES ('a1','t1',true),('a2','t1',true),('b1','t2',false),('c1','t3',true);
INSERT INTO cs_v068_fixture.job VALUES ('t2','pending');
INSERT INTO cs_v068_fixture.work(id,thread_id,fence,lease_until,done) VALUES ('b1','t2',1,10,true);
DO $test$
DECLARE r jsonb;
BEGIN
 IF (cs_v068_fixture.access_thread('m2',1,'t1')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T01'; END IF;
 IF (cs_v068_fixture.access_thread('m1',1,'t1')='readable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T02'; END IF;
 IF (cs_v068_fixture.close_member('m1',1,'op',false)='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T03'; END IF;
 IF (cs_v068_fixture.close_member('m1',2,'op',true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T04'; END IF;
 BEGIN
 IF cs_v068_fixture.close_member('m1',1,'op',true) IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'setup'; END IF;
 RAISE EXCEPTION USING ERRCODE='P0680',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'P0680' THEN NULL;
 END;
 IF ((SELECT state='active' AND epoch=1 FROM cs_v068_fixture.member WHERE id='m1') AND (SELECT count(*) FROM cs_v068_fixture.job)=1) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T05'; END IF;
 IF (cs_v068_fixture.close_member('m1',1,'op',true)='accepted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T06'; END IF;
 IF ((SELECT state='closing' AND epoch=2 FROM cs_v068_fixture.member WHERE id='m1')) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T07'; END IF;
 IF ((SELECT count(*) FROM cs_v068_fixture.thread WHERE member_id='m1' AND state='pending')=3) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T08'; END IF;
 IF ((SELECT count(*) FROM cs_v068_fixture.job)=3 AND (SELECT count(*) FROM cs_v068_fixture.work)=3) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T09'; END IF;
 IF ((SELECT done AND fence=1 FROM cs_v068_fixture.work WHERE id='b1')) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T10'; END IF;
 IF (cs_v068_fixture.close_member('m1',1,'op',true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T11'; END IF;
 IF (cs_v068_fixture.close_member('m1',2,'op',true)='duplicate') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T12'; END IF;
 IF (cs_v068_fixture.close_member('m1',2,'other',true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T13'; END IF;
 IF (cs_v068_fixture.access_thread('m1',1,'t1')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T14'; END IF;
 IF (cs_v068_fixture.access_thread('m1',2,'t1','late')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T15'; END IF;
 IF (cs_v068_fixture.new_thread('m1',2,'new')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T16'; END IF;
 IF (cs_v068_fixture.finish_member('m1')='pending') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T17'; END IF;
 IF (cs_v068_fixture.finish_thread('m1','t1')='pending') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T18'; END IF;
 IF (cs_v068_fixture.claim('m1','t3',100)->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T19'; END IF;
 UPDATE cs_v068_fixture.thread SET held=true WHERE id='t1';
 IF (cs_v068_fixture.claim('m1','t1',100)->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T20'; END IF;
 UPDATE cs_v068_fixture.thread SET held=false WHERE id='t1';
 r:=cs_v068_fixture.claim('m1','t1',100);
 IF (r='{"status":"claimed","id":"a1","fence":1}'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T21'; END IF;
 IF (cs_v068_fixture.ack('m1','t1','a1',1,101)='unverified') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T22'; END IF;
 UPDATE cs_v068_fixture.attachment SET present=false WHERE id='a1';
 UPDATE cs_v068_fixture.thread SET held=true WHERE id='t1';
 IF (cs_v068_fixture.ack('m1','t1','a1',1,101)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T23'; END IF;
 UPDATE cs_v068_fixture.thread SET held=false WHERE id='t1';
 r:=cs_v068_fixture.claim('m1','t1',101);
 IF (r='{"status":"claimed","id":"a2","fence":1}'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T24'; END IF;
 IF (cs_v068_fixture.claim('m1','t1',102)->>'status'='empty') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T25'; END IF;
 r:=cs_v068_fixture.claim('m1','t1',110);
 IF (r='{"status":"claimed","id":"a1","fence":2}'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T26'; END IF;
 IF (cs_v068_fixture.ack('m1','t1','a1',1,111)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T27'; END IF;
 IF (cs_v068_fixture.ack('m1','t1','a1',2,109)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T28'; END IF;
 IF (cs_v068_fixture.ack('m1','t1','a1',2,111)='acked') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T29'; END IF;
 IF (cs_v068_fixture.finish_thread('m1','t1')='pending') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T30'; END IF;
 UPDATE cs_v068_fixture.attachment SET present=false WHERE id='a2';
 IF (cs_v068_fixture.ack('m1','t1','a2',1,111)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T31'; END IF;
 r:=cs_v068_fixture.claim('m1','t1',111);
 IF (r='{"status":"claimed","id":"a2","fence":2}'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T32'; END IF;
 IF (cs_v068_fixture.ack('m1','t1','a2',2,112)='acked') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T33'; END IF;
 UPDATE cs_v068_fixture.attachment SET present=true WHERE id='a2';
 IF (cs_v068_fixture.finish_thread('m1','t1')='pending') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T34'; END IF;
 UPDATE cs_v068_fixture.attachment SET present=false WHERE id='a2';
 BEGIN
 IF cs_v068_fixture.finish_thread('m1','t1') IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'finish setup'; END IF;
 RAISE EXCEPTION USING ERRCODE='P0681',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'P0681' THEN NULL;
 END;
 IF ((SELECT state='pending' FROM cs_v068_fixture.thread WHERE id='t1') AND (SELECT count(*) FROM cs_v068_fixture.content WHERE thread_id='t1')=1 AND (SELECT count(*) FROM cs_v068_fixture.work WHERE thread_id='t1')=2) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T35'; END IF;
 IF (cs_v068_fixture.finish_thread('m1','t1')='finished') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T36'; END IF;
 IF (cs_v068_fixture.finish_thread('m1','t1')='duplicate') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T37'; END IF;
 IF (cs_v068_fixture.finish_member('m1')='pending') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T38'; END IF;
 IF (cs_v068_fixture.finish_thread('m1','t2')='finished') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T39'; END IF;
 IF (cs_v068_fixture.finish_thread('m1','t4')='finished') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T40'; END IF;
 IF (cs_v068_fixture.finish_member('m1')='finished') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T41'; END IF;
 IF (cs_v068_fixture.finish_member('m1')='duplicate') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T42'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM cs_v068_fixture.content c JOIN cs_v068_fixture.thread t ON t.id=c.thread_id WHERE t.member_id='m1') AND (SELECT count(*) FROM cs_v068_fixture.attachment)=1 AND (SELECT count(*) FROM cs_v068_fixture.work)=0) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T43'; END IF;
 IF (cs_v068_fixture.access_thread('m2',1,'t3')='readable' AND (SELECT present FROM cs_v068_fixture.attachment WHERE id='c1')) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T44'; END IF;
 IF (cs_v068_fixture.new_thread('m2',1,'other-new')='created') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T45'; END IF;
 IF (cs_v068_fixture.close_member('empty',1,'empty-op',true)='accepted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T46'; END IF;
 IF (cs_v068_fixture.finish_member('empty')='finished') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T47'; END IF;
 IF ((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v068_fixture' AND c.relkind='r' AND c.relrowsecurity)=6) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T48'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v068_fixture' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T49'; END IF;
END $test$;
ROLLBACK;
SELECT to_regnamespace('cs_v068_fixture') IS NULL AS fixture_schema_removed;
