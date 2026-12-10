-- V0.6.5: isolated rollback-only PostgreSQL history, receipts and read position fixture. NOT a migration or live endpoint.
-- Execute only after specific approval, exclusively in Auth-Staging.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v065_fixture;
REVOKE ALL ON SCHEMA cs_v065_fixture FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE cs_v065_fixture.actor(id text PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('member','staff','admin')), enabled boolean NOT NULL, epoch integer NOT NULL CHECK(epoch>0));
CREATE TABLE cs_v065_fixture.thread(id text PRIMARY KEY, member_id text NOT NULL REFERENCES cs_v065_fixture.actor, staff_id text REFERENCES cs_v065_fixture.actor, mode text NOT NULL CHECK(mode IN ('ai','waiting','human','closed')), rev integer NOT NULL CHECK(rev>0));
CREATE TABLE cs_v065_fixture.message(thread_id text NOT NULL REFERENCES cs_v065_fixture.thread, seq integer NOT NULL CHECK(seq>0), actor_id text NOT NULL REFERENCES cs_v065_fixture.actor, actor_epoch integer NOT NULL, operation text NOT NULL CHECK(operation ~ '^[a-zA-Z0-9_-]{1,64}$'), body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 500), PRIMARY KEY(thread_id,seq), UNIQUE(thread_id,actor_id,operation));
CREATE TABLE cs_v065_fixture.audit(thread_id text NOT NULL, seq integer NOT NULL, action text NOT NULL CHECK(action='message'), PRIMARY KEY(thread_id,seq), FOREIGN KEY(thread_id,seq) REFERENCES cs_v065_fixture.message(thread_id,seq));
ALTER TABLE cs_v065_fixture.actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v065_fixture.thread ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v065_fixture.message ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v065_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v065_fixture FROM PUBLIC, anon, authenticated, service_role;
-- The actor and epoch parameters are synthetic fixture inputs, NOT an authentication interface.
-- Actor row before thread row is the provisional lock order for future implementations.
CREATE FUNCTION cs_v065_fixture.send(p_actor text,p_epoch integer,p_thread text,p_rev integer,p_op text,p_body text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v065_fixture.actor%ROWTYPE; t cs_v065_fixture.thread%ROWTYPE; old cs_v065_fixture.message%ROWTYPE; n integer;
BEGIN
 SELECT * INTO a FROM cs_v065_fixture.actor WHERE id=p_actor FOR UPDATE;
 IF NOT FOUND OR a.enabled IS DISTINCT FROM true OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v065_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR NOT ((a.kind='member' AND t.member_id=a.id) OR (a.kind='staff' AND t.staff_id IS NOT DISTINCT FROM a.id AND t.mode='human')) THEN RETURN 'denied'; END IF;
 IF t.mode='closed' THEN RETURN 'closed'; END IF;
 IF p_op IS NULL OR p_op !~ '^[a-zA-Z0-9_-]{1,64}$' OR p_body IS NULL OR length(btrim(p_body))<1 OR length(p_body)>500 THEN RETURN 'invalid'; END IF;
 SELECT * INTO old FROM cs_v065_fixture.message WHERE thread_id=p_thread AND actor_id=p_actor AND operation=p_op;
 IF FOUND THEN
   IF old.body=p_body AND old.actor_epoch=p_epoch THEN RETURN 'duplicate'; ELSE RETURN 'operation_conflict'; END IF;
 END IF;
 IF t.rev IS DISTINCT FROM p_rev THEN RETURN 'conflict'; END IF;
 IF (SELECT count(*) FROM cs_v065_fixture.message WHERE thread_id=p_thread)>=30 THEN RETURN 'fixture_limit'; END IF;
 n=t.rev+1;
 INSERT INTO cs_v065_fixture.message VALUES(p_thread,n,p_actor,p_epoch,p_op,p_body);
 INSERT INTO cs_v065_fixture.audit VALUES(p_thread,n,'message');
 UPDATE cs_v065_fixture.thread SET rev=n WHERE id=p_thread;
 RETURN 'sent';
END $$;
REVOKE ALL ON FUNCTION cs_v065_fixture.send(text,integer,text,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- Receipt is derived from the uniquely keyed message row, never from a second mutable copy.
-- Read positions belong to an actor, thread and authentication epoch, not a device.
CREATE TABLE cs_v065_fixture.read_position(
 thread_id text NOT NULL REFERENCES cs_v065_fixture.thread,
 actor_id text NOT NULL REFERENCES cs_v065_fixture.actor,
 actor_epoch integer NOT NULL CHECK(actor_epoch>0),
 last_seq integer NOT NULL CHECK(last_seq>0),
 PRIMARY KEY(thread_id,actor_id,actor_epoch),
 FOREIGN KEY(thread_id,last_seq) REFERENCES cs_v065_fixture.message(thread_id,seq)
);
ALTER TABLE cs_v065_fixture.read_position ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v065_fixture FROM PUBLIC,anon,authenticated,service_role;
-- Synthetic identities only. Actor-first locking is shared by send and all readers.
CREATE FUNCTION cs_v065_fixture.read_thread(p_actor text,p_epoch integer,p_thread text)
RETURNS cs_v065_fixture.thread LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v065_fixture.actor%ROWTYPE; t cs_v065_fixture.thread%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v065_fixture.actor WHERE id=p_actor FOR UPDATE;
 IF NOT FOUND OR a.enabled IS DISTINCT FROM true OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN NULL; END IF;
 SELECT * INTO t FROM cs_v065_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR NOT ((a.kind='member' AND t.member_id=a.id) OR (a.kind='staff' AND t.staff_id IS NOT DISTINCT FROM a.id AND t.mode IN ('human','closed'))) THEN RETURN NULL; END IF;
 RETURN t;
END $$;
CREATE FUNCTION cs_v065_fixture.page(p_actor text,p_epoch integer,p_thread text,p_revision integer,p_before integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE t cs_v065_fixture.thread%ROWTYPE; rows_json jsonb; n integer; first_seq integer;
BEGIN
 t:=cs_v065_fixture.read_thread(p_actor,p_epoch,p_thread);
 IF t.id IS NULL THEN RETURN jsonb_build_object('status','denied'); END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR (p_before IS NOT NULL AND (p_before<=0 OR p_revision IS NULL)) OR (p_revision IS NOT NULL AND p_revision<=0) THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF p_revision IS NOT NULL AND p_revision<>t.rev THEN RETURN jsonb_build_object('status','conflict'); END IF;
 -- Only an existing boundary on this thread is accepted. Numeric cursor is not an opaque signed token.
 IF p_before IS NOT NULL AND NOT EXISTS(SELECT 1 FROM cs_v065_fixture.message WHERE thread_id=t.id AND seq=p_before) THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT count(*),min(q.seq),coalesce(jsonb_agg(jsonb_build_object('seq',q.seq,'from',q.kind,'text',q.body) ORDER BY q.seq),'[]'::jsonb)
 INTO n,first_seq,rows_json FROM (
 SELECT m.seq,a.kind,m.body FROM cs_v065_fixture.message m JOIN cs_v065_fixture.actor a ON a.id=m.actor_id
 WHERE m.thread_id=t.id AND (p_before IS NULL OR m.seq<p_before) ORDER BY m.seq DESC LIMIT p_limit
 ) q;
 RETURN jsonb_build_object('status','ok','thread',t.id,'revision',t.rev,'items',rows_json,'before',CASE WHEN n=p_limit AND EXISTS(SELECT 1 FROM cs_v065_fixture.message WHERE thread_id=t.id AND seq<first_seq) THEN first_seq ELSE NULL END);
END $$;
CREATE FUNCTION cs_v065_fixture.receipt(p_actor text,p_epoch integer,p_thread text,p_operation text,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE t cs_v065_fixture.thread%ROWTYPE; m cs_v065_fixture.message%ROWTYPE;
BEGIN
 t:=cs_v065_fixture.read_thread(p_actor,p_epoch,p_thread);
 IF t.id IS NULL THEN RETURN jsonb_build_object('status','denied'); END IF;
 IF p_operation IS NULL OR p_operation !~ '^[a-zA-Z0-9_-]{1,64}$' OR p_body IS NULL OR length(btrim(p_body))<1 OR length(p_body)>500 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT * INTO m FROM cs_v065_fixture.message WHERE thread_id=t.id AND actor_id=p_actor AND operation=p_operation;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unknown'); END IF;
 IF m.actor_epoch<>p_epoch OR m.body<>p_body THEN RETURN jsonb_build_object('status','operation_conflict'); END IF;
 RETURN jsonb_build_object('status','committed','seq',m.seq);
END $$;
CREATE FUNCTION cs_v065_fixture.read_state(p_actor text,p_epoch integer,p_thread text,p_revision integer,p_seen integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE t cs_v065_fixture.thread%ROWTYPE; pos integer; unread integer; viewer_kind text;
BEGIN
 t:=cs_v065_fixture.read_thread(p_actor,p_epoch,p_thread);
 IF t.id IS NULL THEN RETURN jsonb_build_object('status','denied'); END IF;
 IF p_seen IS NOT NULL THEN
  IF p_revision IS NULL OR p_revision<=0 OR p_seen<=0 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF p_revision<>t.rev THEN RETURN jsonb_build_object('status','conflict'); END IF;
  IF NOT EXISTS(SELECT 1 FROM cs_v065_fixture.message WHERE thread_id=t.id AND seq=p_seen) THEN RETURN jsonb_build_object('status','invalid'); END IF;
  INSERT INTO cs_v065_fixture.read_position AS rp(thread_id,actor_id,actor_epoch,last_seq) VALUES(t.id,p_actor,p_epoch,p_seen)
  ON CONFLICT(thread_id,actor_id,actor_epoch) DO UPDATE SET last_seq=greatest(rp.last_seq,excluded.last_seq);
 END IF;
 SELECT coalesce(max(last_seq),0) INTO pos FROM cs_v065_fixture.read_position WHERE thread_id=t.id AND actor_id=p_actor AND actor_epoch=p_epoch;
 SELECT a.kind INTO viewer_kind FROM cs_v065_fixture.actor a WHERE a.id=p_actor;
 SELECT count(*) INTO unread FROM cs_v065_fixture.message m JOIN cs_v065_fixture.actor a ON a.id=m.actor_id
 WHERE m.thread_id=t.id AND m.seq>pos AND ((viewer_kind='member' AND a.kind='staff') OR (viewer_kind='staff' AND a.kind='member'));
 RETURN jsonb_build_object('status','ok','last_seq',pos,'unread',unread,'revision',t.rev);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v065_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v065_fixture.actor VALUES ('m1','member',true,1),('m2','member',true,1),('s1','staff',true,1),('s2','staff',true,1),('a1','admin',true,1);
INSERT INTO cs_v065_fixture.thread VALUES ('t1','m1','s1','human',1),('t2','m2','s2','human',1);
DO $test$
DECLARE r jsonb; k integer;
BEGIN
 IF (cs_v065_fixture.page('m1',1,'t1',NULL,NULL,20)->'items'='[]'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T01'; END IF;
 IF (cs_v065_fixture.page('m2',1,'t1',NULL,NULL,20)->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T02'; END IF;
 IF (cs_v065_fixture.page('a1',1,'t1',NULL,NULL,20)->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T03'; END IF;
 IF (cs_v065_fixture.page('s2',1,'t1',NULL,NULL,20)->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T04'; END IF;
 FOR k IN 1..7 LOOP
 IF cs_v065_fixture.send(CASE WHEN k%2=1 THEN 'm1' ELSE 's1' END,1,'t1',k,'op-'||k,'fixture-'||k) IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'seed failed'; END IF;
 END LOOP;
 IF ((SELECT count(*) FROM cs_v065_fixture.message WHERE thread_id='t1')=7 AND (SELECT count(*) FROM cs_v065_fixture.audit WHERE thread_id='t1')=7) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T05'; END IF;
 r:=cs_v065_fixture.page('m1',1,'t1',NULL,NULL,3);
 IF (r->>'status'='ok' AND r->>'revision'='8' AND r->>'before'='6' AND jsonb_array_length(r->'items')=3 AND r#>>'{items,0,seq}'='6' AND r#>>'{items,2,seq}'='8') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T06'; END IF;
 r:=cs_v065_fixture.page('m1',1,'t1',8,6,3);
 IF (r->>'before'='3' AND r#>>'{items,0,seq}'='3' AND r#>>'{items,2,seq}'='5') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T07'; END IF;
 r:=cs_v065_fixture.page('m1',1,'t1',8,3,3);
 IF (r->'before'='null'::jsonb AND jsonb_array_length(r->'items')=1 AND r#>>'{items,0,seq}'='2') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T08'; END IF;
 IF (cs_v065_fixture.page('m1',1,'t1',NULL,NULL,51)->>'status'='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T09'; END IF;
 IF (cs_v065_fixture.page('m1',1,'t1',NULL,6,3)->>'status'='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T10'; END IF;
 IF (cs_v065_fixture.page('m1',1,'t1',8,999,3)->>'status'='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T11'; END IF;
 IF (cs_v065_fixture.page('m1',1,'t1',7,6,3)->>'status'='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T12'; END IF;
 IF (cs_v065_fixture.receipt('m1',1,'t1','op-1','fixture-1')='{"status":"committed","seq":2}'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T13'; END IF;
 IF (cs_v065_fixture.receipt('m1',1,'t1','op-1','changed')->>'status'='operation_conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T14'; END IF;
 IF (cs_v065_fixture.receipt('s1',1,'t1','op-1','fixture-1')->>'status'='unknown') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T15'; END IF;
 IF (cs_v065_fixture.receipt('m2',1,'t1','op-1','fixture-1')->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T16'; END IF;
 IF (cs_v065_fixture.send('m1',1,'t1',1,'op-1','fixture-1')='duplicate') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T17'; END IF;
 IF (cs_v065_fixture.read_state('m1',1,'t1',NULL,NULL)='{"status":"ok","last_seq":0,"unread":3,"revision":8}'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T18'; END IF;
 IF (cs_v065_fixture.read_state('s1',1,'t1',NULL,NULL)->>'unread'='4') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T19'; END IF;
 IF (cs_v065_fixture.read_state('m1',1,'t1',8,5)->>'unread'='1') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T20'; END IF;
 IF (cs_v065_fixture.read_state('m1',1,'t1',NULL,NULL)->>'last_seq'='5') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T21'; END IF;
 IF (cs_v065_fixture.read_state('m1',1,'t1',8,3)->>'last_seq'='5') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T22'; END IF;
 IF (cs_v065_fixture.read_state('m1',1,'t1',7,8)->>'status'='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T23'; END IF;
 IF (cs_v065_fixture.read_state('m1',1,'t1',8,999)->>'status'='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T24'; END IF;
 IF (cs_v065_fixture.read_state('m2',1,'t1',8,8)->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T25'; END IF;
 IF (cs_v065_fixture.read_state('s1',1,'t1',NULL,NULL)->>'last_seq'='0') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T26'; END IF;
 BEGIN
 IF cs_v065_fixture.read_state('m1',1,'t1',8,8)->>'last_seq' IS DISTINCT FROM '8' THEN RAISE EXCEPTION 'rollback setup'; END IF;
 RAISE EXCEPTION USING ERRCODE='P0650',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'P0650' THEN NULL;
 END;
 IF (cs_v065_fixture.read_state('m1',1,'t1',NULL,NULL)->>'last_seq'='5') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T27'; END IF;
 IF (cs_v065_fixture.send('s1',1,'t1',8,'late','fixture-late')='sent') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T28'; END IF;
 IF (cs_v065_fixture.read_state('m1',1,'t1',NULL,NULL)->>'unread'='2') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T29'; END IF;
 IF (cs_v065_fixture.page('m1',1,'t1',8,6,3)->>'status'='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T30'; END IF;
 UPDATE cs_v065_fixture.thread SET staff_id='s2',rev=10 WHERE id='t1';
 IF (cs_v065_fixture.page('s1',1,'t1',NULL,NULL,20)->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T31'; END IF;
 IF (cs_v065_fixture.receipt('s1',1,'t1','op-2','fixture-2')->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T32'; END IF;
 IF (cs_v065_fixture.read_state('s1',1,'t1',10,8)->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T33'; END IF;
 IF (cs_v065_fixture.read_state('s2',1,'t1',NULL,NULL)->>'unread'='4') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T34'; END IF;
 UPDATE cs_v065_fixture.actor SET epoch=2 WHERE id='m1';
 IF (cs_v065_fixture.receipt('m1',1,'t1','op-1','fixture-1')->>'status'='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T35'; END IF;
 IF (cs_v065_fixture.receipt('m1',2,'t1','op-1','fixture-1')->>'status'='operation_conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T36'; END IF;
 IF (cs_v065_fixture.read_state('m1',2,'t1',NULL,NULL)->>'last_seq'='0') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T37'; END IF;
 UPDATE cs_v065_fixture.thread SET mode='closed',rev=11 WHERE id='t1';
 IF (cs_v065_fixture.page('m1',2,'t1',NULL,NULL,20)->>'status'='ok') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T38'; END IF;
 IF (cs_v065_fixture.send('m1',2,'t1',11,'closed','fixture')='closed') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T39'; END IF;
 IF (cs_v065_fixture.receipt('s2',1,'t1','op-2','fixture-2')->>'status'='unknown') IS DISTINCT FROM true THEN RAISE EXCEPTION 'T40'; END IF;
 IF (cs_v065_fixture.page('m2',1,'t2',NULL,NULL,20)->'items'='[]'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T41'; END IF;
 IF ((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v065_fixture' AND c.relkind='r' AND c.relrowsecurity)=5) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T42'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v065_fixture' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T43'; END IF;
END $test$;
ROLLBACK;
SELECT to_regnamespace('cs_v065_fixture') IS NULL AS fixture_schema_removed;
