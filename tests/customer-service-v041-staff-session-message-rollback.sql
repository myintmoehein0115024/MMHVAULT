-- V0.4.1: isolated session-to-message boundary fixture. NOT a migration or live endpoint.
-- Execute only after specific approval, exclusively in Auth-Staging.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v041_fixture;
REVOKE ALL ON SCHEMA cs_v041_fixture FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE cs_v041_fixture.actor(id text PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('member','staff','admin')), enabled boolean NOT NULL, epoch integer NOT NULL CHECK(epoch>0));
CREATE TABLE cs_v041_fixture.thread(id text PRIMARY KEY, member_id text NOT NULL REFERENCES cs_v041_fixture.actor, staff_id text REFERENCES cs_v041_fixture.actor, mode text NOT NULL CHECK(mode IN ('ai','waiting','human','closed')), rev integer NOT NULL CHECK(rev>0));
CREATE TABLE cs_v041_fixture.message(thread_id text NOT NULL REFERENCES cs_v041_fixture.thread, seq integer NOT NULL CHECK(seq>0), actor_id text NOT NULL REFERENCES cs_v041_fixture.actor, actor_epoch integer NOT NULL, operation text NOT NULL CHECK(operation ~ '^[a-zA-Z0-9_-]{1,64}$'), body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 500), PRIMARY KEY(thread_id,seq), UNIQUE(thread_id,actor_id,operation));
CREATE TABLE cs_v041_fixture.audit(thread_id text NOT NULL, seq integer NOT NULL, action text NOT NULL CHECK(action='message'), PRIMARY KEY(thread_id,seq), FOREIGN KEY(thread_id,seq) REFERENCES cs_v041_fixture.message(thread_id,seq));
ALTER TABLE cs_v041_fixture.actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v041_fixture.thread ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v041_fixture.message ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v041_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v041_fixture FROM PUBLIC, anon, authenticated, service_role;
-- The actor and epoch parameters are synthetic fixture inputs, NOT an authentication interface.
-- Actor row before thread row is the provisional lock order for future implementations.
CREATE FUNCTION cs_v041_fixture.send(p_actor text,p_epoch integer,p_thread text,p_rev integer,p_op text,p_body text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v041_fixture.actor%ROWTYPE; t cs_v041_fixture.thread%ROWTYPE; old cs_v041_fixture.message%ROWTYPE; n integer;
BEGIN
 SELECT * INTO a FROM cs_v041_fixture.actor WHERE id=p_actor FOR UPDATE;
 IF NOT FOUND OR a.enabled IS DISTINCT FROM true OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v041_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR NOT ((a.kind='member' AND t.member_id=a.id) OR (a.kind='staff' AND t.staff_id IS NOT DISTINCT FROM a.id AND t.mode='human')) THEN RETURN 'denied'; END IF;
 IF t.mode='closed' THEN RETURN 'closed'; END IF;
 IF p_op IS NULL OR p_op !~ '^[a-zA-Z0-9_-]{1,64}$' OR p_body IS NULL OR length(btrim(p_body))<1 OR length(p_body)>500 THEN RETURN 'invalid'; END IF;
 SELECT * INTO old FROM cs_v041_fixture.message WHERE thread_id=p_thread AND actor_id=p_actor AND operation=p_op;
 IF FOUND THEN
   IF old.body=p_body AND old.actor_epoch=p_epoch THEN RETURN 'duplicate'; ELSE RETURN 'operation_conflict'; END IF;
 END IF;
 IF t.rev IS DISTINCT FROM p_rev THEN RETURN 'conflict'; END IF;
 IF (SELECT count(*) FROM cs_v041_fixture.message WHERE thread_id=p_thread)>=30 THEN RETURN 'fixture_limit'; END IF;
 n=t.rev+1;
 INSERT INTO cs_v041_fixture.message VALUES(p_thread,n,p_actor,p_epoch,p_op,p_body);
 INSERT INTO cs_v041_fixture.audit VALUES(p_thread,n,'message');
 UPDATE cs_v041_fixture.thread SET rev=n WHERE id=p_thread;
 RETURN 'sent';
END $$;
REVOKE ALL ON FUNCTION cs_v041_fixture.send(text,integer,text,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- Session digest and IP are provided by a future trusted server adapter, never browser JSON.
-- Only synthetic identities and documentation-range addresses are used here.
ALTER TABLE cs_v041_fixture.actor ADD COLUMN credential_revision integer NOT NULL DEFAULT 1 CHECK(credential_revision>0), ADD COLUMN reset_pending boolean NOT NULL DEFAULT false;
CREATE TABLE cs_v041_fixture.session(digest bytea PRIMARY KEY CHECK(octet_length(digest)=32), actor_id text NOT NULL REFERENCES cs_v041_fixture.actor, epoch integer NOT NULL, credential_revision integer NOT NULL, expires timestamptz NOT NULL, mfa_verified boolean NOT NULL, revoked boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v041_fixture.ip_rule(actor_id text NOT NULL REFERENCES cs_v041_fixture.actor, network cidr NOT NULL, effect text NOT NULL CHECK(effect IN ('allow','deny')), PRIMARY KEY(actor_id,network,effect));
ALTER TABLE cs_v041_fixture.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v041_fixture.ip_rule ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v041_fixture FROM PUBLIC, anon, authenticated, service_role;
-- Every future revocation/reset/rule writer must acquire the actor row before session or thread.
-- Nonlocking digest lookup is followed by locked identity revalidation.
CREATE FUNCTION cs_v041_fixture.staff_send(p_digest bytea,p_ip inet,p_thread text,p_rev integer,p_op text,p_body text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text; a cs_v041_fixture.actor%ROWTYPE; s cs_v041_fixture.session%ROWTYPE;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL THEN RETURN 'denied'; END IF;
 IF masklen(p_ip)<>(CASE family(p_ip) WHEN 4 THEN 32 WHEN 6 THEN 128 ELSE -1 END) THEN RETURN 'denied'; END IF;
 -- Require normalized address input; mapped IPv6 is rejected rather than silently bypassing IPv4 rules.
 IF family(p_ip)=6 AND p_ip <<= '::ffff:0:0/96'::cidr THEN RETURN 'denied'; END IF;
 SELECT actor_id INTO aid FROM cs_v041_fixture.session WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO a FROM cs_v041_fixture.actor WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR a.kind<>'staff' OR NOT a.enabled OR a.reset_pending THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v041_fixture.session WHERE digest=p_digest AND actor_id=a.id FOR UPDATE;
 IF NOT FOUND OR s.revoked OR NOT s.mfa_verified OR s.expires<=clock_timestamp() OR s.epoch<>a.epoch OR s.credential_revision<>a.credential_revision THEN RETURN 'denied'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v041_fixture.ip_rule WHERE actor_id=a.id AND effect='deny' AND p_ip <<= network) THEN RETURN 'denied'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v041_fixture.ip_rule WHERE actor_id=a.id AND effect='allow') AND NOT EXISTS(SELECT 1 FROM cs_v041_fixture.ip_rule WHERE actor_id=a.id AND effect='allow' AND p_ip <<= network) THEN RETURN 'denied'; END IF;
 RETURN cs_v041_fixture.send(a.id,a.epoch,p_thread,p_rev,p_op,p_body);
END $$;
REVOKE ALL ON FUNCTION cs_v041_fixture.staff_send(bytea,inet,text,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v041_fixture.actor(id,kind,enabled,epoch) VALUES ('m1','member',true,1),('m2','member',true,1),('s1','staff',true,1),('s2','staff',true,1);
INSERT INTO cs_v041_fixture.thread VALUES ('t1','m1','s1','human',1),('t2','m2','s2','human',1);
DO $test$
DECLARE x bytea:=sha256(convert_to('fixture-x','UTF8')); y bytea:=sha256(convert_to('fixture-y','UTF8')); z bytea:=sha256(convert_to('fixture-z','UTF8')); w bytea:=sha256(convert_to('fixture-w','UTF8')); q bytea:=sha256(convert_to('fixture-q','UTF8')); k bytea:=sha256(convert_to('fixture-k','UTF8'));
 ip inet:='192.0.2.10'; ip6 inet:='2001:db8::10';
BEGIN
 INSERT INTO cs_v041_fixture.session(digest,actor_id,epoch,credential_revision,expires,mfa_verified) VALUES
 (x,'s1',1,1,clock_timestamp()+interval '1 hour',true),
 (y,'s2',1,1,clock_timestamp()+interval '1 hour',true),
 (z,'s1',1,1,clock_timestamp()+interval '1 hour',false),
 (w,'s1',1,1,clock_timestamp()-interval '1 hour',true),
 (q,'m1',1,1,clock_timestamp()+interval '1 hour',true);
 IF cs_v041_fixture.staff_send(NULL,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T01'; END IF;
 IF cs_v041_fixture.staff_send(k,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T02'; END IF;
 IF cs_v041_fixture.staff_send(x,NULL,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T03'; END IF;
 IF cs_v041_fixture.staff_send(x,'192.0.2.0/24','t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T04'; END IF;
 IF cs_v041_fixture.staff_send(x,'::ffff:192.0.2.10','t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T05'; END IF;
 IF cs_v041_fixture.staff_send(z,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T06'; END IF;
 IF cs_v041_fixture.staff_send(w,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T07'; END IF;
 IF cs_v041_fixture.staff_send(q,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T08'; END IF;
 IF cs_v041_fixture.staff_send(y,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T09'; END IF;
 IF cs_v041_fixture.staff_send(x,ip,'t1',1,'a','demo') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T10'; END IF;
 IF cs_v041_fixture.staff_send(x,ip,'t1',1,'a','demo') IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'T11'; END IF;
 IF cs_v041_fixture.staff_send(x,ip,'t1',2,'a','changed') IS DISTINCT FROM 'operation_conflict' THEN RAISE EXCEPTION 'T12'; END IF;
 PERFORM 1 FROM cs_v041_fixture.actor WHERE id='s1' FOR UPDATE;
 INSERT INTO cs_v041_fixture.ip_rule VALUES ('s1','192.0.2.0/24','allow'),('s1','192.0.2.10/32','deny'),('s1','2001:db8::/32','allow');
 IF cs_v041_fixture.staff_send(x,ip,'t1',2,'b','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T13'; END IF;
 IF cs_v041_fixture.staff_send(x,'198.51.100.10','t1',2,'b','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T14'; END IF;
 IF cs_v041_fixture.staff_send(x,ip6,'t1',2,'b','demo') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T15'; END IF;
 IF cs_v041_fixture.staff_send(y,ip,'t2',1,'a','other') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T16'; END IF;
 UPDATE cs_v041_fixture.actor SET reset_pending=true,epoch=2 WHERE id='s1';
 IF cs_v041_fixture.staff_send(x,ip6,'t1',3,'c','late') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T17'; END IF;
 UPDATE cs_v041_fixture.actor SET reset_pending=false,credential_revision=2,epoch=3 WHERE id='s1';
 IF cs_v041_fixture.staff_send(x,ip6,'t1',3,'c','late') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T18'; END IF;
 INSERT INTO cs_v041_fixture.session(digest,actor_id,epoch,credential_revision,expires,mfa_verified) VALUES(k,'s1',3,2,clock_timestamp()+interval '1 hour',true);
 IF cs_v041_fixture.staff_send(k,ip6,'t1',3,'c','fresh') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T19'; END IF;
 UPDATE cs_v041_fixture.session SET revoked=true WHERE digest=k;
 IF cs_v041_fixture.staff_send(k,ip6,'t1',4,'d','late') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T20'; END IF;
 UPDATE cs_v041_fixture.thread SET staff_id='s2',rev=5 WHERE id='t1';
 IF cs_v041_fixture.staff_send(y,ip,'t1',5,'d','new staff') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T21'; END IF;
 UPDATE cs_v041_fixture.actor SET enabled=false,epoch=2 WHERE id='s2';
 IF cs_v041_fixture.staff_send(y,ip,'t1',6,'e','late') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T22'; END IF;
 IF (SELECT count(*) FROM cs_v041_fixture.message)<>5 OR (SELECT count(*) FROM cs_v041_fixture.audit)<>5 THEN RAISE EXCEPTION 'T23'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v041_fixture' AND c.relkind='r' AND c.relrowsecurity)<>6 THEN RAISE EXCEPTION 'T24'; END IF;
 IF has_function_privilege('anon','cs_v041_fixture.staff_send(bytea,inet,text,integer,text,text)','EXECUTE') OR has_function_privilege('authenticated','cs_v041_fixture.staff_send(bytea,inet,text,integer,text,text)','EXECUTE') OR has_function_privilege('service_role','cs_v041_fixture.staff_send(bytea,inet,text,integer,text,text)','EXECUTE') THEN RAISE EXCEPTION 'T25'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v041_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T26'; END IF;
END $test$;
ROLLBACK;
SELECT to_regnamespace('cs_v041_fixture') IS NULL AS fixture_schema_removed;
