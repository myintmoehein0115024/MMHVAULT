-- V0.4.0: isolated rollback-only PostgreSQL fixture. NOT a migration or live endpoint.
-- Execute only after specific approval, exclusively in Auth-Staging.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v040_fixture;
REVOKE ALL ON SCHEMA cs_v040_fixture FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE cs_v040_fixture.actor(id text PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('member','staff','admin')), enabled boolean NOT NULL, epoch integer NOT NULL CHECK(epoch>0));
CREATE TABLE cs_v040_fixture.thread(id text PRIMARY KEY, member_id text NOT NULL REFERENCES cs_v040_fixture.actor, staff_id text REFERENCES cs_v040_fixture.actor, mode text NOT NULL CHECK(mode IN ('ai','waiting','human','closed')), rev integer NOT NULL CHECK(rev>0));
CREATE TABLE cs_v040_fixture.message(thread_id text NOT NULL REFERENCES cs_v040_fixture.thread, seq integer NOT NULL CHECK(seq>0), actor_id text NOT NULL REFERENCES cs_v040_fixture.actor, actor_epoch integer NOT NULL, operation text NOT NULL CHECK(operation ~ '^[a-zA-Z0-9_-]{1,64}$'), body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 500), PRIMARY KEY(thread_id,seq), UNIQUE(thread_id,actor_id,operation));
CREATE TABLE cs_v040_fixture.audit(thread_id text NOT NULL, seq integer NOT NULL, action text NOT NULL CHECK(action='message'), PRIMARY KEY(thread_id,seq), FOREIGN KEY(thread_id,seq) REFERENCES cs_v040_fixture.message(thread_id,seq));
ALTER TABLE cs_v040_fixture.actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v040_fixture.thread ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v040_fixture.message ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v040_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v040_fixture FROM PUBLIC, anon, authenticated, service_role;
-- The actor and epoch parameters are synthetic fixture inputs, NOT an authentication interface.
-- Actor row before thread row is the provisional lock order for future implementations.
CREATE FUNCTION cs_v040_fixture.send(p_actor text,p_epoch integer,p_thread text,p_rev integer,p_op text,p_body text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v040_fixture.actor%ROWTYPE; t cs_v040_fixture.thread%ROWTYPE; old cs_v040_fixture.message%ROWTYPE; n integer;
BEGIN
 SELECT * INTO a FROM cs_v040_fixture.actor WHERE id=p_actor FOR UPDATE;
 IF NOT FOUND OR a.enabled IS DISTINCT FROM true OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v040_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR NOT ((a.kind='member' AND t.member_id=a.id) OR (a.kind='staff' AND t.staff_id IS NOT DISTINCT FROM a.id AND t.mode='human')) THEN RETURN 'denied'; END IF;
 IF t.mode='closed' THEN RETURN 'closed'; END IF;
 IF p_op IS NULL OR p_op !~ '^[a-zA-Z0-9_-]{1,64}$' OR p_body IS NULL OR length(btrim(p_body))<1 OR length(p_body)>500 THEN RETURN 'invalid'; END IF;
 SELECT * INTO old FROM cs_v040_fixture.message WHERE thread_id=p_thread AND actor_id=p_actor AND operation=p_op;
 IF FOUND THEN
   IF old.body=p_body AND old.actor_epoch=p_epoch THEN RETURN 'duplicate'; ELSE RETURN 'operation_conflict'; END IF;
 END IF;
 IF t.rev IS DISTINCT FROM p_rev THEN RETURN 'conflict'; END IF;
 IF (SELECT count(*) FROM cs_v040_fixture.message WHERE thread_id=p_thread)>=30 THEN RETURN 'fixture_limit'; END IF;
 n=t.rev+1;
 INSERT INTO cs_v040_fixture.message VALUES(p_thread,n,p_actor,p_epoch,p_op,p_body);
 INSERT INTO cs_v040_fixture.audit VALUES(p_thread,n,'message');
 UPDATE cs_v040_fixture.thread SET rev=n WHERE id=p_thread;
 RETURN 'sent';
END $$;
REVOKE ALL ON FUNCTION cs_v040_fixture.send(text,integer,text,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v040_fixture.actor VALUES ('m1','member',true,1),('m2','member',true,1),('s1','staff',true,1),('s2','staff',true,1),('a1','admin',true,1);
INSERT INTO cs_v040_fixture.thread VALUES ('t1','m1',NULL,'ai',1),('t2','m2','s2','human',1);
DO $$
BEGIN
 IF cs_v040_fixture.send('m2',1,'t1',1,'x','demo') <> 'denied' THEN RAISE EXCEPTION 'T01'; END IF;
 IF cs_v040_fixture.send('s1',1,'t1',1,'x','demo') <> 'denied' THEN RAISE EXCEPTION 'T02'; END IF;
 IF cs_v040_fixture.send('a1',1,'t1',1,'x','demo') <> 'denied' THEN RAISE EXCEPTION 'T03'; END IF;
 IF cs_v040_fixture.send('m1',NULL,'t1',1,'x','demo') <> 'denied' THEN RAISE EXCEPTION 'T04'; END IF;
 IF cs_v040_fixture.send('m1',1,'t1',1,'x',' ') <> 'invalid' THEN RAISE EXCEPTION 'T05'; END IF;
 IF cs_v040_fixture.send('m1',1,'t1',1,'x',repeat('a',501)) <> 'invalid' THEN RAISE EXCEPTION 'T06'; END IF;
 IF cs_v040_fixture.send('m1',1,'t1',1,'x','demo member message') <> 'sent' THEN RAISE EXCEPTION 'T07'; END IF;
 IF cs_v040_fixture.send('m1',1,'t1',1,'x','demo member message') <> 'duplicate' THEN RAISE EXCEPTION 'T08'; END IF;
 IF cs_v040_fixture.send('m1',1,'t1',2,'x','changed') <> 'operation_conflict' THEN RAISE EXCEPTION 'T09'; END IF;
 IF cs_v040_fixture.send('m1',1,'t1',1,'y','demo') <> 'conflict' THEN RAISE EXCEPTION 'T10'; END IF;
 IF (SELECT count(*) FROM cs_v040_fixture.message)<>1 OR (SELECT count(*) FROM cs_v040_fixture.audit)<>1 THEN RAISE EXCEPTION 'T11'; END IF;
 UPDATE cs_v040_fixture.thread SET staff_id='s1',mode='human',rev=3 WHERE id='t1';
 IF cs_v040_fixture.send('s1',1,'t1',3,'s','demo reply') <> 'sent' THEN RAISE EXCEPTION 'T12'; END IF;
 IF cs_v040_fixture.send('s2',1,'t1',4,'s','wrong') <> 'denied' THEN RAISE EXCEPTION 'T13'; END IF;
 UPDATE cs_v040_fixture.actor SET epoch=2 WHERE id='s1';
 IF cs_v040_fixture.send('s1',1,'t1',4,'s','demo reply') <> 'denied' THEN RAISE EXCEPTION 'T14'; END IF;
 IF cs_v040_fixture.send('s1',2,'t1',4,'s','demo reply') <> 'operation_conflict' THEN RAISE EXCEPTION 'T15'; END IF;
 UPDATE cs_v040_fixture.thread SET staff_id='s2',rev=5 WHERE id='t1';
 IF cs_v040_fixture.send('s1',2,'t1',5,'z','late') <> 'denied' THEN RAISE EXCEPTION 'T16'; END IF;
 IF cs_v040_fixture.send('s2',1,'t1',5,'s','new reply') <> 'sent' THEN RAISE EXCEPTION 'T17'; END IF;
 UPDATE cs_v040_fixture.actor SET enabled=false WHERE id='s2';
 IF cs_v040_fixture.send('s2',1,'t1',6,'z','late') <> 'denied' THEN RAISE EXCEPTION 'T18'; END IF;
 UPDATE cs_v040_fixture.thread SET mode='closed',rev=7 WHERE id='t1';
 IF cs_v040_fixture.send('m1',1,'t1',7,'z','late') <> 'closed' THEN RAISE EXCEPTION 'T19'; END IF;
 IF cs_v040_fixture.send('m2',1,'t2',1,'x','demo other member') <> 'sent' THEN RAISE EXCEPTION 'T20'; END IF;
 IF (SELECT count(*) FROM cs_v040_fixture.message WHERE thread_id='t1')<>3 OR (SELECT count(*) FROM cs_v040_fixture.message WHERE thread_id='t2')<>1 THEN RAISE EXCEPTION 'T21'; END IF;
 -- A deliberately failing subtransaction verifies atomic rollback of message, audit and revision.
 BEGIN
   IF cs_v040_fixture.send('m2',1,'t2',2,'rollback','demo rollback') <> 'sent' THEN RAISE EXCEPTION 'T22_SETUP'; END IF;
   RAISE EXCEPTION USING ERRCODE='P0400',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'P0400' THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM cs_v040_fixture.message WHERE operation='rollback') OR EXISTS(SELECT 1 FROM cs_v040_fixture.audit WHERE thread_id='t2' AND seq=3) OR (SELECT rev FROM cs_v040_fixture.thread WHERE id='t2')<>2 THEN RAISE EXCEPTION 'T22'; END IF;
 IF has_schema_privilege('anon','cs_v040_fixture','USAGE') OR has_schema_privilege('authenticated','cs_v040_fixture','USAGE') OR has_schema_privilege('service_role','cs_v040_fixture','USAGE') THEN RAISE EXCEPTION 'T23'; END IF;
 IF has_function_privilege('anon','cs_v040_fixture.send(text,integer,text,integer,text,text)','EXECUTE') OR has_function_privilege('authenticated','cs_v040_fixture.send(text,integer,text,integer,text,text)','EXECUTE') OR has_function_privilege('service_role','cs_v040_fixture.send(text,integer,text,integer,text,text)','EXECUTE') THEN RAISE EXCEPTION 'T24'; END IF;
END $$;
ROLLBACK;
SELECT to_regnamespace('cs_v040_fixture') IS NULL AS fixture_schema_removed;
