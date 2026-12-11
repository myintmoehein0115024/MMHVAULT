-- V0.4.1: isolated session-to-message boundary fixture. NOT a migration or live endpoint.
-- Execute only after specific approval, exclusively in Auth-Staging.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v013_staff_fixture;
REVOKE ALL ON SCHEMA cs_v013_staff_fixture FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE cs_v013_staff_fixture.actor(id text PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('member','staff','admin')), enabled boolean NOT NULL, epoch integer NOT NULL CHECK(epoch>0));
CREATE TABLE cs_v013_staff_fixture.thread(id text PRIMARY KEY, member_id text NOT NULL REFERENCES cs_v013_staff_fixture.actor, staff_id text REFERENCES cs_v013_staff_fixture.actor, mode text NOT NULL CHECK(mode IN ('ai','waiting','human','closed')), rev integer NOT NULL CHECK(rev>0));
CREATE TABLE cs_v013_staff_fixture.message(thread_id text NOT NULL REFERENCES cs_v013_staff_fixture.thread, seq integer NOT NULL CHECK(seq>0), actor_id text NOT NULL REFERENCES cs_v013_staff_fixture.actor, actor_epoch integer NOT NULL, operation text NOT NULL CHECK(operation ~ '^[a-zA-Z0-9_-]{1,64}$'), body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 500), PRIMARY KEY(thread_id,seq), UNIQUE(thread_id,actor_id,operation));
CREATE TABLE cs_v013_staff_fixture.audit(thread_id text NOT NULL, seq integer NOT NULL, action text NOT NULL CHECK(action='message'), PRIMARY KEY(thread_id,seq), FOREIGN KEY(thread_id,seq) REFERENCES cs_v013_staff_fixture.message(thread_id,seq));
ALTER TABLE cs_v013_staff_fixture.actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_staff_fixture.thread ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_staff_fixture.message ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_staff_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v013_staff_fixture FROM PUBLIC, anon, authenticated, service_role;
-- The actor and epoch parameters are synthetic fixture inputs, NOT an authentication interface.
-- Actor row before thread row is the provisional lock order for future implementations.
CREATE FUNCTION cs_v013_staff_fixture.send(p_actor text,p_epoch integer,p_thread text,p_rev integer,p_op text,p_body text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v013_staff_fixture.actor%ROWTYPE; t cs_v013_staff_fixture.thread%ROWTYPE; old cs_v013_staff_fixture.message%ROWTYPE; n integer;
BEGIN
 SELECT * INTO a FROM cs_v013_staff_fixture.actor WHERE id=p_actor FOR UPDATE;
 IF NOT FOUND OR a.enabled IS DISTINCT FROM true OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v013_staff_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR NOT ((a.kind='member' AND t.member_id=a.id) OR (a.kind='staff' AND t.staff_id IS NOT DISTINCT FROM a.id AND t.mode='human')) THEN RETURN 'denied'; END IF;
 IF t.mode='closed' THEN RETURN 'closed'; END IF;
 IF p_op IS NULL OR p_op !~ '^[a-zA-Z0-9_-]{1,64}$' OR p_body IS NULL OR length(btrim(p_body))<1 OR length(p_body)>500 THEN RETURN 'invalid'; END IF;
 SELECT * INTO old FROM cs_v013_staff_fixture.message WHERE thread_id=p_thread AND actor_id=p_actor AND operation=p_op;
 IF FOUND THEN
   IF old.body=p_body AND old.actor_epoch=p_epoch THEN RETURN 'duplicate'; ELSE RETURN 'operation_conflict'; END IF;
 END IF;
 IF t.rev IS DISTINCT FROM p_rev THEN RETURN 'conflict'; END IF;
 IF (SELECT count(*) FROM cs_v013_staff_fixture.message WHERE thread_id=p_thread)>=30 THEN RETURN 'fixture_limit'; END IF;
 n=t.rev+1;
 INSERT INTO cs_v013_staff_fixture.message VALUES(p_thread,n,p_actor,p_epoch,p_op,p_body);
 INSERT INTO cs_v013_staff_fixture.audit VALUES(p_thread,n,'message');
 UPDATE cs_v013_staff_fixture.thread SET rev=n WHERE id=p_thread;
 RETURN 'sent';
END $$;
REVOKE ALL ON FUNCTION cs_v013_staff_fixture.send(text,integer,text,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- Session digest and IP are provided by a future trusted server adapter, never browser JSON.
-- Only synthetic identities and documentation-range addresses are used here.
ALTER TABLE cs_v013_staff_fixture.actor ADD COLUMN credential_revision integer NOT NULL DEFAULT 1 CHECK(credential_revision>0), ADD COLUMN reset_pending boolean NOT NULL DEFAULT false;
CREATE TABLE cs_v013_staff_fixture.session(digest bytea PRIMARY KEY CHECK(octet_length(digest)=32), actor_id text NOT NULL REFERENCES cs_v013_staff_fixture.actor, epoch integer NOT NULL, credential_revision integer NOT NULL, expires timestamptz NOT NULL, mfa_verified boolean NOT NULL, revoked boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v013_staff_fixture.ip_rule(actor_id text NOT NULL REFERENCES cs_v013_staff_fixture.actor, network cidr NOT NULL, effect text NOT NULL CHECK(effect IN ('allow','deny')), PRIMARY KEY(actor_id,network,effect));
ALTER TABLE cs_v013_staff_fixture.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_staff_fixture.ip_rule ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v013_staff_fixture FROM PUBLIC, anon, authenticated, service_role;
-- Every future revocation/reset/rule writer must acquire the actor row before session or thread.
-- Nonlocking digest lookup is followed by locked identity revalidation.
CREATE FUNCTION cs_v013_staff_fixture.staff_send(p_digest bytea,p_ip inet,p_thread text,p_rev integer,p_op text,p_body text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text; a cs_v013_staff_fixture.actor%ROWTYPE; s cs_v013_staff_fixture.session%ROWTYPE;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL THEN RETURN 'denied'; END IF;
 IF masklen(p_ip)<>(CASE family(p_ip) WHEN 4 THEN 32 WHEN 6 THEN 128 ELSE -1 END) THEN RETURN 'denied'; END IF;
 -- Require normalized address input; mapped IPv6 is rejected rather than silently bypassing IPv4 rules.
 IF family(p_ip)=6 AND p_ip <<= '::ffff:0:0/96'::cidr THEN RETURN 'denied'; END IF;
 SELECT actor_id INTO aid FROM cs_v013_staff_fixture.session WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO a FROM cs_v013_staff_fixture.actor WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR a.kind<>'staff' OR NOT a.enabled OR a.reset_pending THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_staff_fixture.session WHERE digest=p_digest AND actor_id=a.id FOR UPDATE;
 IF NOT FOUND OR s.revoked OR NOT s.mfa_verified OR s.expires<=clock_timestamp() OR s.epoch<>a.epoch OR s.credential_revision<>a.credential_revision THEN RETURN 'denied'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_staff_fixture.ip_rule WHERE actor_id=a.id AND effect='deny' AND p_ip <<= network) THEN RETURN 'denied'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_staff_fixture.ip_rule WHERE actor_id=a.id AND effect='allow') AND NOT EXISTS(SELECT 1 FROM cs_v013_staff_fixture.ip_rule WHERE actor_id=a.id AND effect='allow' AND p_ip <<= network) THEN RETURN 'denied'; END IF;
 RETURN cs_v013_staff_fixture.send(a.id,a.epoch,p_thread,p_rev,p_op,p_body);
END $$;
REVOKE ALL ON FUNCTION cs_v013_staff_fixture.staff_send(bytea,inet,text,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v013_staff_fixture.actor(id,kind,enabled,epoch) VALUES ('m1','member',true,1),('m2','member',true,1),('s1','staff',true,1),('s2','staff',true,1);
INSERT INTO cs_v013_staff_fixture.thread VALUES ('t1','m1','s1','human',1),('t2','m2','s2','human',1);
DO $test$
DECLARE x bytea:=sha256(convert_to('fixture-x','UTF8')); y bytea:=sha256(convert_to('fixture-y','UTF8')); z bytea:=sha256(convert_to('fixture-z','UTF8')); w bytea:=sha256(convert_to('fixture-w','UTF8')); q bytea:=sha256(convert_to('fixture-q','UTF8')); k bytea:=sha256(convert_to('fixture-k','UTF8'));
 ip inet:='192.0.2.10'; ip6 inet:='2001:db8::10';
BEGIN
 INSERT INTO cs_v013_staff_fixture.session(digest,actor_id,epoch,credential_revision,expires,mfa_verified) VALUES
 (x,'s1',1,1,clock_timestamp()+interval '1 hour',true),
 (y,'s2',1,1,clock_timestamp()+interval '1 hour',true),
 (z,'s1',1,1,clock_timestamp()+interval '1 hour',false),
 (w,'s1',1,1,clock_timestamp()-interval '1 hour',true),
 (q,'m1',1,1,clock_timestamp()+interval '1 hour',true);
 IF cs_v013_staff_fixture.staff_send(NULL,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T01'; END IF;
 IF cs_v013_staff_fixture.staff_send(k,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T02'; END IF;
 IF cs_v013_staff_fixture.staff_send(x,NULL,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T03'; END IF;
 IF cs_v013_staff_fixture.staff_send(x,'192.0.2.0/24','t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T04'; END IF;
 IF cs_v013_staff_fixture.staff_send(x,'::ffff:192.0.2.10','t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T05'; END IF;
 IF cs_v013_staff_fixture.staff_send(z,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T06'; END IF;
 IF cs_v013_staff_fixture.staff_send(w,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T07'; END IF;
 IF cs_v013_staff_fixture.staff_send(q,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T08'; END IF;
 IF cs_v013_staff_fixture.staff_send(y,ip,'t1',1,'a','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T09'; END IF;
 IF cs_v013_staff_fixture.staff_send(x,ip,'t1',1,'a','demo') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T10'; END IF;
 IF cs_v013_staff_fixture.staff_send(x,ip,'t1',1,'a','demo') IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'T11'; END IF;
 IF cs_v013_staff_fixture.staff_send(x,ip,'t1',2,'a','changed') IS DISTINCT FROM 'operation_conflict' THEN RAISE EXCEPTION 'T12'; END IF;
 PERFORM 1 FROM cs_v013_staff_fixture.actor WHERE id='s1' FOR UPDATE;
 INSERT INTO cs_v013_staff_fixture.ip_rule VALUES ('s1','192.0.2.0/24','allow'),('s1','192.0.2.10/32','deny'),('s1','2001:db8::/32','allow');
 IF cs_v013_staff_fixture.staff_send(x,ip,'t1',2,'b','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T13'; END IF;
 IF cs_v013_staff_fixture.staff_send(x,'198.51.100.10','t1',2,'b','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T14'; END IF;
 IF cs_v013_staff_fixture.staff_send(x,ip6,'t1',2,'b','demo') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T15'; END IF;
 IF cs_v013_staff_fixture.staff_send(y,ip,'t2',1,'a','other') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T16'; END IF;
 UPDATE cs_v013_staff_fixture.actor SET reset_pending=true,epoch=2 WHERE id='s1';
 IF cs_v013_staff_fixture.staff_send(x,ip6,'t1',3,'c','late') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T17'; END IF;
 UPDATE cs_v013_staff_fixture.actor SET reset_pending=false,credential_revision=2,epoch=3 WHERE id='s1';
 IF cs_v013_staff_fixture.staff_send(x,ip6,'t1',3,'c','late') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T18'; END IF;
 INSERT INTO cs_v013_staff_fixture.session(digest,actor_id,epoch,credential_revision,expires,mfa_verified) VALUES(k,'s1',3,2,clock_timestamp()+interval '1 hour',true);
 IF cs_v013_staff_fixture.staff_send(k,ip6,'t1',3,'c','fresh') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T19'; END IF;
 UPDATE cs_v013_staff_fixture.session SET revoked=true WHERE digest=k;
 IF cs_v013_staff_fixture.staff_send(k,ip6,'t1',4,'d','late') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T20'; END IF;
 UPDATE cs_v013_staff_fixture.thread SET staff_id='s2',rev=5 WHERE id='t1';
 IF cs_v013_staff_fixture.staff_send(y,ip,'t1',5,'d','new staff') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'T21'; END IF;
 UPDATE cs_v013_staff_fixture.actor SET enabled=false,epoch=2 WHERE id='s2';
 IF cs_v013_staff_fixture.staff_send(y,ip,'t1',6,'e','late') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T22'; END IF;
 IF (SELECT count(*) FROM cs_v013_staff_fixture.message)<>5 OR (SELECT count(*) FROM cs_v013_staff_fixture.audit)<>5 THEN RAISE EXCEPTION 'T23'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v013_staff_fixture' AND c.relkind='r' AND c.relrowsecurity)<>6 THEN RAISE EXCEPTION 'T24'; END IF;
 IF has_function_privilege('anon','cs_v013_staff_fixture.staff_send(bytea,inet,text,integer,text,text)','EXECUTE') OR has_function_privilege('authenticated','cs_v013_staff_fixture.staff_send(bytea,inet,text,integer,text,text)','EXECUTE') OR has_function_privilege('service_role','cs_v013_staff_fixture.staff_send(bytea,inet,text,integer,text,text)','EXECUTE') THEN RAISE EXCEPTION 'T25'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v013_staff_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T26'; END IF;
END $test$;

-- V0.13 appended integration fixture; synthetic proofs ONLY, no runtime endpoints.
CREATE TABLE cs_v013_staff_fixture.pending_mfa(digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),actor_id text NOT NULL REFERENCES cs_v013_staff_fixture.actor,epoch integer NOT NULL,credential_revision integer NOT NULL,expires timestamptz NOT NULL,used boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v013_staff_fixture.account_op(id text PRIMARY KEY,staff_id text NOT NULL REFERENCES cs_v013_staff_fixture.actor,admin_id text NOT NULL REFERENCES cs_v013_staff_fixture.actor,action text NOT NULL CHECK(action IN ('reset','enable','disable','revoke')),expected integer NOT NULL,result_epoch integer NOT NULL,confirmed boolean NOT NULL DEFAULT false);
ALTER TABLE cs_v013_staff_fixture.pending_mfa ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_staff_fixture.account_op ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v013_staff_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v013_staff_fixture.ip_ok(a text,ip inet) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
SELECT CASE WHEN ip IS NULL OR masklen(ip)<>(CASE family(ip) WHEN 4 THEN 32 WHEN 6 THEN 128 ELSE -1 END) OR (family(ip)=6 AND ip <<= '::ffff:0:0/96'::cidr) THEN false
WHEN EXISTS(SELECT 1 FROM cs_v013_staff_fixture.ip_rule r WHERE r.actor_id=a AND effect='deny' AND ip <<= network) THEN false
ELSE NOT EXISTS(SELECT 1 FROM cs_v013_staff_fixture.ip_rule r WHERE r.actor_id=a AND effect='allow') OR EXISTS(SELECT 1 FROM cs_v013_staff_fixture.ip_rule r WHERE r.actor_id=a AND effect='allow' AND ip <<= network) END
$$;
CREATE FUNCTION cs_v013_staff_fixture.begin_mfa(aid text,proof boolean,ip inet,d bytea) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v013_staff_fixture.actor%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v013_staff_fixture.actor WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR a.kind<>'staff' OR NOT a.enabled OR a.reset_pending OR proof IS DISTINCT FROM true OR NOT cs_v013_staff_fixture.ip_ok(a.id,ip) OR d IS NULL OR octet_length(d)<>32 THEN RETURN 'denied'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_staff_fixture.session WHERE digest=d) OR EXISTS(SELECT 1 FROM cs_v013_staff_fixture.pending_mfa WHERE digest=d) THEN RETURN 'conflict'; END IF;
 UPDATE cs_v013_staff_fixture.pending_mfa SET used=true WHERE actor_id=aid AND NOT used;
 INSERT INTO cs_v013_staff_fixture.pending_mfa(digest,actor_id,epoch,credential_revision,expires) VALUES(d,aid,a.epoch,a.credential_revision,clock_timestamp()+interval '2 minutes'); RETURN 'pending';
END $$;
CREATE FUNCTION cs_v013_staff_fixture.finish_mfa(d bytea,proof boolean,ip inet,new_digest bytea) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text; a cs_v013_staff_fixture.actor%ROWTYPE; p cs_v013_staff_fixture.pending_mfa%ROWTYPE;
BEGIN
 SELECT actor_id INTO aid FROM cs_v013_staff_fixture.pending_mfa WHERE digest=d; IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO a FROM cs_v013_staff_fixture.actor WHERE id=aid FOR UPDATE; IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO p FROM cs_v013_staff_fixture.pending_mfa WHERE digest=d AND actor_id=aid FOR UPDATE; IF NOT FOUND OR p.used THEN RETURN 'denied'; END IF;
 UPDATE cs_v013_staff_fixture.pending_mfa SET used=true WHERE digest=d;
 IF a.kind<>'staff' OR NOT a.enabled OR a.reset_pending OR p.expires<=clock_timestamp() OR p.epoch<>a.epoch OR p.credential_revision<>a.credential_revision OR proof IS DISTINCT FROM true OR NOT cs_v013_staff_fixture.ip_ok(a.id,ip) THEN RETURN 'denied'; END IF;
 IF new_digest IS NULL OR octet_length(new_digest)<>32 OR EXISTS(SELECT 1 FROM cs_v013_staff_fixture.pending_mfa WHERE digest=new_digest) OR EXISTS(SELECT 1 FROM cs_v013_staff_fixture.session WHERE digest=new_digest) THEN RETURN 'conflict'; END IF;
 INSERT INTO cs_v013_staff_fixture.session(digest,actor_id,epoch,credential_revision,expires,mfa_verified) VALUES(new_digest,aid,a.epoch,a.credential_revision,clock_timestamp()+interval '30 minutes',true); RETURN 'authenticated';
END $$;
CREATE FUNCTION cs_v013_staff_fixture.admin_actor(d bytea) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text; a cs_v013_staff_fixture.actor%ROWTYPE; s cs_v013_staff_fixture.session%ROWTYPE;
BEGIN
 SELECT actor_id INTO aid FROM cs_v013_staff_fixture.session WHERE digest=d; IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO a FROM cs_v013_staff_fixture.actor WHERE id=aid FOR SHARE; IF NOT FOUND OR a.kind<>'admin' OR NOT a.enabled THEN RETURN NULL; END IF;
 SELECT * INTO s FROM cs_v013_staff_fixture.session WHERE digest=d AND actor_id=aid FOR SHARE;
 IF NOT FOUND OR s.revoked OR NOT s.mfa_verified OR s.expires<=clock_timestamp() OR s.epoch<>a.epoch OR s.credential_revision<>a.credential_revision THEN RETURN NULL; END IF; RETURN aid;
END $$;
CREATE FUNCTION cs_v013_staff_fixture.manage(ad bytea,aid text,expected_epoch integer,op text,act text) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE adm text; a cs_v013_staff_fixture.actor%ROWTYPE; o cs_v013_staff_fixture.account_op%ROWTYPE;
BEGIN
 adm:=cs_v013_staff_fixture.admin_actor(ad); IF adm IS NULL THEN RETURN 'denied'; END IF;
 IF op IS NULL OR op !~ '^[a-z0-9-]{1,64}$' OR act IS NULL OR act NOT IN ('reset','enable','disable','revoke') THEN RETURN 'invalid'; END IF;
 SELECT * INTO a FROM cs_v013_staff_fixture.actor WHERE id=aid FOR UPDATE; IF NOT FOUND OR a.kind<>'staff' THEN RETURN 'denied'; END IF;
 SELECT * INTO o FROM cs_v013_staff_fixture.account_op WHERE id=op;
 IF FOUND THEN IF o.admin_id=adm AND o.staff_id=aid AND o.expected=expected_epoch AND o.action=act THEN RETURN 'duplicate'; END IF; RETURN 'conflict'; END IF;
 IF a.epoch IS DISTINCT FROM expected_epoch THEN RETURN 'conflict'; END IF;
 IF a.reset_pending THEN RETURN 'pending'; END IF;
 IF (act='enable' AND a.enabled) OR (act='disable' AND NOT a.enabled) THEN RETURN 'state'; END IF;
 UPDATE cs_v013_staff_fixture.actor SET epoch=epoch+1,enabled=CASE WHEN act IN ('reset','disable') THEN false WHEN act='enable' THEN true ELSE enabled END,reset_pending=(act='reset') WHERE id=aid;
 INSERT INTO cs_v013_staff_fixture.account_op VALUES(op,aid,adm,act,expected_epoch,a.epoch+1,act<>'reset'); RETURN 'saved';
END $$;
CREATE FUNCTION cs_v013_staff_fixture.confirm_reset(ad bytea,aid text,op text,proof boolean,next_version integer) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE adm text; a cs_v013_staff_fixture.actor%ROWTYPE; o cs_v013_staff_fixture.account_op%ROWTYPE;
BEGIN
 adm:=cs_v013_staff_fixture.admin_actor(ad); IF adm IS NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO a FROM cs_v013_staff_fixture.actor WHERE id=aid FOR UPDATE; IF NOT FOUND OR a.kind<>'staff' THEN RETURN 'denied'; END IF;
 SELECT * INTO o FROM cs_v013_staff_fixture.account_op WHERE id=op AND staff_id=aid AND action='reset' FOR UPDATE;
 IF NOT FOUND OR o.confirmed OR NOT a.reset_pending OR a.epoch<>o.result_epoch THEN RETURN 'conflict'; END IF;
 IF proof IS DISTINCT FROM true OR next_version IS DISTINCT FROM a.credential_revision+1 THEN RETURN 'unconfirmed'; END IF;
 UPDATE cs_v013_staff_fixture.actor SET reset_pending=false,credential_revision=next_version,enabled=false,epoch=epoch+1 WHERE id=aid;
 UPDATE cs_v013_staff_fixture.account_op SET confirmed=true WHERE id=op; RETURN 'saved';
END $$;
CREATE FUNCTION cs_v013_staff_fixture.set_ip(ad bytea,aid text,expected_epoch integer,net cidr,eff text) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v013_staff_fixture.actor%ROWTYPE;
BEGIN
 IF cs_v013_staff_fixture.admin_actor(ad) IS NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO a FROM cs_v013_staff_fixture.actor WHERE id=aid FOR UPDATE; IF NOT FOUND OR a.kind<>'staff' THEN RETURN 'denied'; END IF;
 IF a.epoch IS DISTINCT FROM expected_epoch OR a.reset_pending THEN RETURN 'conflict'; END IF;
 IF net IS NULL OR eff IS NULL OR eff NOT IN ('allow','deny') OR (family(net)=6 AND net <<= '::ffff:0:0/96'::cidr) THEN RETURN 'invalid'; END IF;
 IF (SELECT count(*) FROM cs_v013_staff_fixture.ip_rule WHERE actor_id=aid)>=32 THEN RETURN 'limit'; END IF;
 INSERT INTO cs_v013_staff_fixture.ip_rule VALUES(aid,net,eff) ON CONFLICT DO NOTHING; IF NOT FOUND THEN RETURN 'duplicate'; END IF;
 UPDATE cs_v013_staff_fixture.actor SET epoch=epoch+1 WHERE id=aid; RETURN 'saved';
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v013_staff_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v013_staff_fixture.actor(id,kind,enabled,epoch) VALUES ('admin3','admin',true,1),('s3','staff',true,1),('s4','staff',true,1),('m3','member',true,1);
INSERT INTO cs_v013_staff_fixture.thread VALUES ('t3','m3','s3','human',1);
DO $integration$
DECLARE adm bytea:=sha256(convert_to('admin3','UTF8')); low bytea:=sha256(convert_to('admin3-low','UTF8'));
 p1 bytea:=sha256(convert_to('pending1','UTF8')); p2 bytea:=sha256(convert_to('pending2','UTF8')); p3 bytea:=sha256(convert_to('pending3','UTF8')); p4 bytea:=sha256(convert_to('pending4','UTF8')); p5 bytea:=sha256(convert_to('pending5','UTF8')); p6 bytea:=sha256(convert_to('pending6','UTF8'));
 s1 bytea:=sha256(convert_to('session1','UTF8')); s2 bytea:=sha256(convert_to('session2','UTF8')); s3 bytea:=sha256(convert_to('session3','UTF8')); ip inet:='192.0.2.10'; ip6 inet:='2001:db8::10';
BEGIN
 INSERT INTO cs_v013_staff_fixture.session(digest,actor_id,epoch,credential_revision,expires,mfa_verified) VALUES (adm,'admin3',1,1,clock_timestamp()+interval '1 hour',true),(low,'admin3',1,1,clock_timestamp()+interval '1 hour',false);
 IF cs_v013_staff_fixture.begin_mfa('s3',false,ip,p1) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I01'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('m3',true,ip,p1) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I02'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,NULL,p1) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I03'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,ip,p1) IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'I04'; END IF;
 IF cs_v013_staff_fixture.staff_send(p1,ip,'t3',1,'x','pre-mfa') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I05'; END IF;
 IF cs_v013_staff_fixture.finish_mfa(p1,false,ip,s1) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I06'; END IF;
 IF cs_v013_staff_fixture.finish_mfa(p1,true,ip,s1) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I07'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,ip,p2) IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'I08'; END IF;
 IF cs_v013_staff_fixture.finish_mfa(p2,true,ip,s1) IS DISTINCT FROM 'authenticated' THEN RAISE EXCEPTION 'I09'; END IF;
 IF cs_v013_staff_fixture.manage(s1,'s3',1,'bad','disable') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I10'; END IF;
 IF cs_v013_staff_fixture.manage(low,'s3',1,'bad','disable') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I11'; END IF;
 IF cs_v013_staff_fixture.staff_send(s1,ip,'t3',1,'x','demo') IS DISTINCT FROM 'sent' THEN RAISE EXCEPTION 'I12'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,ip,p3) IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'I13'; END IF;
 IF cs_v013_staff_fixture.manage(adm,'s3',1,'reset-1','reset') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'I14'; END IF;
 IF cs_v013_staff_fixture.manage(adm,'s3',1,'reset-1','reset') IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'I15'; END IF;
 IF cs_v013_staff_fixture.staff_send(s1,ip,'t3',2,'x','demo') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I16'; END IF;
 IF cs_v013_staff_fixture.finish_mfa(p3,true,ip,s2) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I17'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,ip,p4) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I18'; END IF;
 IF cs_v013_staff_fixture.confirm_reset(adm,'s3','reset-1',false,2) IS DISTINCT FROM 'unconfirmed' THEN RAISE EXCEPTION 'I19'; END IF;
 IF cs_v013_staff_fixture.manage(adm,'s3',2,'enable-early','enable') IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'I20'; END IF;
 IF cs_v013_staff_fixture.confirm_reset(adm,'s3','reset-1',true,2) IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'I21'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,ip,p4) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I22'; END IF;
 IF cs_v013_staff_fixture.manage(adm,'s3',3,'enable-1','enable') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'I23'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,ip,p4) IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'I24'; END IF;
 IF cs_v013_staff_fixture.finish_mfa(p4,true,ip,s2) IS DISTINCT FROM 'authenticated' THEN RAISE EXCEPTION 'I25'; END IF;
 IF cs_v013_staff_fixture.set_ip(adm,'s3',4,'2001:db8::/32','allow') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'I26'; END IF;
 IF cs_v013_staff_fixture.staff_send(s2,ip6,'t3',2,'y','old session') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I27'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,ip,p5) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I28'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,ip6,p5) IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'I29'; END IF;
 IF cs_v013_staff_fixture.set_ip(adm,'s3',5,'2001:db8::10/128','deny') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'I30'; END IF;
 IF cs_v013_staff_fixture.finish_mfa(p5,true,ip6,s3) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I31'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s3',true,ip6,p6) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'I32'; END IF;
 IF cs_v013_staff_fixture.begin_mfa('s4',true,ip,p6) IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'I33'; END IF;
 IF (SELECT count(*) FROM cs_v013_staff_fixture.message WHERE thread_id='t3')<>1 THEN RAISE EXCEPTION 'I34'; END IF;
 IF (SELECT count(*) FROM cs_v013_staff_fixture.account_op)<>2 THEN RAISE EXCEPTION 'I35'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v013_staff_fixture' AND c.relkind='r' AND c.relrowsecurity)<>8 THEN RAISE EXCEPTION 'I36'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v013_staff_fixture' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'I37'; END IF;
END $integration$;
ROLLBACK;
SELECT to_regnamespace('cs_v013_staff_fixture') IS NULL AS fixture_schema_removed;
