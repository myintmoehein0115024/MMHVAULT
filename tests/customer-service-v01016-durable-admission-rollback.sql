-- V0.10.16 focused admission journal fixture, NOT a migration.
-- Synthetic identities and clock; execute once only after separate approval.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
SET LOCAL idle_in_transaction_session_timeout='60s';
CREATE SCHEMA cs_v01016_fixture;
REVOKE ALL ON SCHEMA cs_v01016_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v01016_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN('author','member')),epoch bigint NOT NULL CHECK(epoch>0),active boolean NOT NULL);
CREATE TABLE cs_v01016_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v01016_fixture.actor(id),epoch bigint NOT NULL,aal int NOT NULL,active boolean NOT NULL,expires_tick bigint NOT NULL);
CREATE TABLE cs_v01016_fixture.manifest(id int PRIMARY KEY CHECK(id=1),generation bigint NOT NULL CHECK(generation>0),revision bigint NOT NULL CHECK(revision>=0),tick bigint NOT NULL CHECK(tick>=0));
CREATE TABLE cs_v01016_fixture.draft(id text PRIMARY KEY,actor text NOT NULL REFERENCES cs_v01016_fixture.actor(id),revision bigint NOT NULL CHECK(revision>0),body text NOT NULL,publication_allowed boolean NOT NULL DEFAULT false CHECK(NOT publication_allowed));
CREATE TABLE cs_v01016_fixture.operation(actor text NOT NULL REFERENCES cs_v01016_fixture.actor(id),op text NOT NULL CHECK(op ~ '^[a-z][a-z0-9-]{0,63}$'),epoch bigint NOT NULL CHECK(epoch>0),generation bigint NOT NULL CHECK(generation>0),digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),state text NOT NULL CHECK(state IN('pending','committed','closed')),created_tick bigint NOT NULL,deadline bigint NOT NULL CHECK(deadline=created_tick+60),result_revision bigint,PRIMARY KEY(actor,op),CHECK((state='committed' AND result_revision IS NOT NULL AND result_revision>0) OR (state IN('pending','closed') AND result_revision IS NULL)));
CREATE UNIQUE INDEX one_pending_per_actor ON cs_v01016_fixture.operation(actor) WHERE state='pending';
CREATE TABLE cs_v01016_fixture.audit(seq bigint PRIMARY KEY,actor text NOT NULL,op text NOT NULL,draft_id text NOT NULL REFERENCES cs_v01016_fixture.draft(id),revision bigint NOT NULL,UNIQUE(actor,op),FOREIGN KEY(actor,op) REFERENCES cs_v01016_fixture.operation(actor,op));
DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['actor','session','manifest','draft','operation','audit'] LOOP
  EXECUTE format('ALTER TABLE cs_v01016_fixture.%I ENABLE ROW LEVEL SECURITY',t);
 END LOOP;
END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v01016_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v01016_fixture.guard_op() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE SQLSTATE 'P1162' USING MESSAGE='operation deletion denied'; END IF;
 IF OLD.state<>'pending' OR NEW.state NOT IN('committed','closed') OR ROW(NEW.actor,NEW.op,NEW.epoch,NEW.generation,NEW.digest,NEW.created_tick,NEW.deadline) IS DISTINCT FROM ROW(OLD.actor,OLD.op,OLD.epoch,OLD.generation,OLD.digest,OLD.created_tick,OLD.deadline) THEN RAISE SQLSTATE 'P1162' USING MESSAGE='operation binding or terminal state immutable'; END IF;
 RETURN NEW;
END$$;
CREATE FUNCTION cs_v01016_fixture.immutable_audit() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE SQLSTATE 'P1162' USING MESSAGE='audit immutable'; END$$;
CREATE TRIGGER operation_guard BEFORE UPDATE OR DELETE ON cs_v01016_fixture.operation FOR EACH ROW EXECUTE FUNCTION cs_v01016_fixture.guard_op();
CREATE TRIGGER audit_guard BEFORE UPDATE OR DELETE ON cs_v01016_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v01016_fixture.immutable_audit();
CREATE FUNCTION cs_v01016_fixture.expect(ok boolean,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %',label; END IF; RAISE NOTICE 'PASS: %',label; END$$;
-- All operations use manifest lock first, then actor/session lock. No live authentication.
CREATE FUNCTION cs_v01016_fixture.identity(p_sid text,p_tick bigint) RETURNS cs_v01016_fixture.actor LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v01016_fixture.actor%ROWTYPE;
BEGIN
 SELECT x.* INTO a FROM cs_v01016_fixture.actor x JOIN cs_v01016_fixture.session s ON s.actor_id=x.id WHERE s.id=p_sid AND x.active AND s.active AND x.epoch=s.epoch AND x.role='author' AND s.aal=2 AND s.expires_tick>p_tick FOR SHARE OF x,s;
 RETURN a;
END$$;
CREATE FUNCTION cs_v01016_fixture.digest(p_id text,p_expected bigint,p_generation bigint,p_body text) RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(p_id,p_expected,p_generation,p_body)::text,'UTF8')),'hex')
$$;
CREATE FUNCTION cs_v01016_fixture.register_op(p_sid text,p_op text,p_id text,p_expected bigint,p_generation bigint,p_body text,p_confirm boolean,p_fail boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE m cs_v01016_fixture.manifest%ROWTYPE; a cs_v01016_fixture.actor%ROWTYPE; o cs_v01016_fixture.operation%ROWTYPE; h text;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_id IS NULL OR p_id !~ '^[a-z][a-z0-9-]{0,63}$' OR p_expected IS NULL OR p_expected<0 OR p_generation IS NULL OR p_generation<1 OR p_body IS NULL OR length(p_body) NOT BETWEEN 1 AND 4000 OR p_confirm IS DISTINCT FROM true OR p_fail IS NULL THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01016_fixture.manifest WHERE id=1 FOR UPDATE;
 a:=cs_v01016_fixture.identity(p_sid,m.tick);
 IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 h:=cs_v01016_fixture.digest(p_id,p_expected,p_generation,p_body);
 SELECT * INTO o FROM cs_v01016_fixture.operation x WHERE x.actor=a.id AND x.op=p_op;
 IF FOUND THEN
  IF o.epoch<>a.epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
  IF o.digest<>h THEN RETURN '{"status":"receipt-conflict"}'; END IF;
  RETURN jsonb_build_object('status',CASE WHEN o.state='pending' AND o.deadline<=m.tick THEN 'expired' ELSE o.state END,'op',p_op);
 END IF;
 IF m.generation<>p_generation THEN RETURN '{"status":"generation-conflict"}'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v01016_fixture.operation x WHERE x.actor=a.id AND x.state='pending') THEN RETURN '{"status":"pending-exists"}'; END IF;
 INSERT INTO cs_v01016_fixture.operation(actor,op,epoch,generation,digest,state,created_tick,deadline) VALUES(a.id,p_op,a.epoch,p_generation,h,'pending',m.tick,m.tick+60);
 IF p_fail THEN RAISE SQLSTATE 'P1161' USING MESSAGE='injected registration'; END IF;
 RETURN jsonb_build_object('status','pending','op',p_op);
EXCEPTION WHEN SQLSTATE 'P1161' THEN RETURN '{"status":"injected"}';
END$$;
CREATE FUNCTION cs_v01016_fixture.save_op(p_sid text,p_op text,p_id text,p_expected bigint,p_generation bigint,p_body text,p_confirm boolean,p_fail boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE m cs_v01016_fixture.manifest%ROWTYPE; a cs_v01016_fixture.actor%ROWTYPE; o cs_v01016_fixture.operation%ROWTYPE; d cs_v01016_fixture.draft%ROWTYPE; present boolean;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_id IS NULL OR p_id !~ '^[a-z][a-z0-9-]{0,63}$' OR p_expected IS NULL OR p_expected<0 OR p_generation IS NULL OR p_generation<1 OR p_body IS NULL OR length(p_body) NOT BETWEEN 1 AND 4000 OR p_confirm IS DISTINCT FROM true OR p_fail IS NULL THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01016_fixture.manifest WHERE id=1 FOR UPDATE;
 a:=cs_v01016_fixture.identity(p_sid,m.tick);
 IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO o FROM cs_v01016_fixture.operation x WHERE x.actor=a.id AND x.op=p_op FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"status":"unregistered"}'; END IF;
 IF o.state='closed' THEN RETURN '{"status":"closed"}'; END IF;
 IF o.epoch<>a.epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
 IF o.digest<>cs_v01016_fixture.digest(p_id,p_expected,p_generation,p_body) THEN RETURN '{"status":"receipt-conflict"}'; END IF;
 IF m.generation<>p_generation OR o.generation<>p_generation THEN RETURN '{"status":"generation-conflict"}'; END IF;
 IF o.state='committed' THEN RETURN jsonb_build_object('status','duplicate','revision',o.result_revision); END IF;
 IF o.deadline<=m.tick THEN RETURN '{"status":"expired"}'; END IF;
 SELECT * INTO d FROM cs_v01016_fixture.draft x WHERE x.id=p_id FOR UPDATE; present:=FOUND;
 IF present AND d.actor<>a.id THEN RETURN '{"status":"denied"}'; END IF;
 IF (present AND d.revision<>p_expected) OR (NOT present AND p_expected<>0) THEN RETURN '{"status":"revision-conflict"}'; END IF;
 IF present THEN UPDATE cs_v01016_fixture.draft x SET revision=x.revision+1,body=p_body WHERE x.id=p_id;
 ELSE INSERT INTO cs_v01016_fixture.draft(id,actor,revision,body) VALUES(p_id,a.id,1,p_body); END IF;
 UPDATE cs_v01016_fixture.operation x SET state='committed',result_revision=p_expected+1 WHERE x.actor=a.id AND x.op=p_op;
 UPDATE cs_v01016_fixture.manifest x SET revision=x.revision+1 WHERE x.id=1;
 IF p_fail THEN RAISE SQLSTATE 'P1161' USING MESSAGE='injected save'; END IF;
 INSERT INTO cs_v01016_fixture.audit VALUES(m.revision+1,a.id,p_op,p_id,p_expected+1);
 RETURN jsonb_build_object('status','saved','revision',p_expected+1);
EXCEPTION WHEN SQLSTATE 'P1161' THEN RETURN '{"status":"injected"}';
END$$;
CREATE FUNCTION cs_v01016_fixture.close_op(p_sid text,p_op text,p_confirm boolean,p_fail boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE m cs_v01016_fixture.manifest%ROWTYPE; a cs_v01016_fixture.actor%ROWTYPE; o cs_v01016_fixture.operation%ROWTYPE;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_confirm IS DISTINCT FROM true OR p_fail IS NULL THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01016_fixture.manifest WHERE id=1 FOR UPDATE;
 a:=cs_v01016_fixture.identity(p_sid,m.tick);
 IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO o FROM cs_v01016_fixture.operation x WHERE x.actor=a.id AND x.op=p_op FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"status":"unknown"}'; END IF;
 IF o.state='pending' THEN UPDATE cs_v01016_fixture.operation x SET state='closed' WHERE x.actor=a.id AND x.op=p_op; o.state:='closed'; END IF;
 IF p_fail THEN RAISE SQLSTATE 'P1161' USING MESSAGE='injected closure'; END IF;
 RETURN jsonb_build_object('status',o.state,'op',p_op);
EXCEPTION WHEN SQLSTATE 'P1161' THEN RETURN '{"status":"injected"}';
END$$;
CREATE FUNCTION cs_v01016_fixture.lookup_op(p_sid text,p_op text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE m cs_v01016_fixture.manifest%ROWTYPE; a cs_v01016_fixture.actor%ROWTYPE; o cs_v01016_fixture.operation%ROWTYPE;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01016_fixture.manifest WHERE id=1 FOR SHARE;
 a:=cs_v01016_fixture.identity(p_sid,m.tick);
 IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO o FROM cs_v01016_fixture.operation x WHERE x.actor=a.id AND x.op=p_op;
 IF NOT FOUND THEN RETURN '{"status":"unknown"}'; END IF;
 RETURN jsonb_build_object('status',CASE WHEN o.state='pending' AND o.deadline<=m.tick THEN 'expired' ELSE o.state END,'op',p_op);
END$$;
CREATE FUNCTION cs_v01016_fixture.list_ops(p_sid text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE m cs_v01016_fixture.manifest%ROWTYPE; a cs_v01016_fixture.actor%ROWTYPE; pending jsonb; recent jsonb;
BEGIN
 SELECT * INTO STRICT m FROM cs_v01016_fixture.manifest WHERE id=1 FOR SHARE;
 a:=cs_v01016_fixture.identity(p_sid,m.tick);
 IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT jsonb_build_object('op',x.op,'status',CASE WHEN x.deadline<=m.tick THEN 'expired' ELSE 'pending' END) INTO pending FROM cs_v01016_fixture.operation x WHERE x.actor=a.id AND x.state='pending';
 SELECT coalesce(jsonb_agg(jsonb_build_object('op',z.op,'status',z.state) ORDER BY z.created_tick DESC,z.op DESC),'[]'::jsonb) INTO recent FROM (SELECT x.op,x.state,x.created_tick FROM cs_v01016_fixture.operation x WHERE x.actor=a.id AND x.state<>'pending' ORDER BY x.created_tick DESC,x.op DESC LIMIT 20) z;
 RETURN jsonb_build_object('status','ok','pending',pending,'recent',recent);
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v01016_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v01016_fixture.actor VALUES('a','author',1,true),('b','author',1,true),('m','member',1,true);
INSERT INTO cs_v01016_fixture.session VALUES('a1','a',1,2,true,10000),('a2','a',1,2,true,10000),('b1','b',1,2,true,10000),('m1','m',1,2,true,10000),('low','a',1,1,true,10000),('expired','a',1,2,true,100),('revoked','a',1,2,false,10000);
INSERT INTO cs_v01016_fixture.manifest VALUES(1,1,0,100);
DO $$DECLARE sid text; role_id text; i int; oid text;
BEGIN
 FOREACH sid IN ARRAY ARRAY['missing','m1','low','expired','revoked'] LOOP
  PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op(sid,'first','demo',0,1,'First',true)->>'status'='denied','admission identity '||sid);
  PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.list_ops(sid)->>'status'='denied','list identity '||sid);
 END LOOP;
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.save_op('a1','first','demo',0,1,'First',true)->>'status'='unregistered','unregistered save');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a1','first','demo',0,1,'First',false)->>'status'='invalid','confirm registration');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a1','first','demo',0,1,'First',true,true)->>'status'='injected','registration injected failure');
 PERFORM cs_v01016_fixture.expect((SELECT count(*) FROM cs_v01016_fixture.operation)=0,'registration rollback');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a1','first','demo',0,1,'First',true)->>'status'='pending','registered');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a2','first','demo',0,1,'First',true)->>'status'='pending' AND (SELECT count(*) FROM cs_v01016_fixture.operation)=1,'registration idempotent');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a2','first','demo',0,1,'Changed',true)->>'status'='receipt-conflict','registration binding');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a2','second','demo',0,1,'First',true)->>'status'='pending-exists','single pending');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.list_ops('a2')->'pending'='{"op":"first","status":"pending"}'::jsonb,'second device discovery minimal');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.list_ops('b1')->'pending'='null'::jsonb,'actor list isolation');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.lookup_op('b1','first')->>'status'='unknown','actor lookup isolation');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.close_op('b1','first',true)->>'status'='unknown','actor close isolation');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.save_op('a2','first','demo',0,1,'Changed',true)->>'status'='receipt-conflict','payload mismatch');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.save_op('a1','first','demo',0,1,'First',true,true)->>'status'='injected','save injected failure');
 PERFORM cs_v01016_fixture.expect((SELECT count(*) FROM cs_v01016_fixture.draft)=0 AND (SELECT count(*) FROM cs_v01016_fixture.audit)=0 AND cs_v01016_fixture.lookup_op('a2','first')->>'status'='pending' AND (SELECT revision FROM cs_v01016_fixture.manifest)=0,'atomic save rollback');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.save_op('a2','first','demo',0,1,'First',true)->>'status'='saved','second device exact save');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.save_op('a1','first','demo',0,1,'First',true)->>'status'='duplicate','duplicate save');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.close_op('a2','first',true)->>'status'='committed','committed close no reversal');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.list_ops('a1')->'recent'='[{"op":"first","status":"committed"}]'::jsonb,'terminal list');
 PERFORM cs_v01016_fixture.expect((SELECT count(*) FROM cs_v01016_fixture.audit)=1,'one audit');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a1','second','demo',1,1,'Second',true)->>'status'='pending','second admission');
 UPDATE cs_v01016_fixture.manifest SET tick=160 WHERE id=1;
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.lookup_op('a2','second')->>'status'='expired','deadline exact boundary');
 PERFORM cs_v01016_fixture.expect((SELECT x.state FROM cs_v01016_fixture.operation x WHERE x.actor='a' AND x.op='second')='pending','read does not close');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.save_op('a1','second','demo',1,1,'Second',true)->>'status'='expired','expired save blocked');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a2','third','demo',1,1,'Third',true)->>'status'='pending-exists','expired pending still blocks');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.close_op('a2','second',false)->>'status'='invalid','close confirmation');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.close_op('a2','second',true,true)->>'status'='injected','closure failure');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.lookup_op('a2','second')->>'status'='expired','closure rollback');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.close_op('a2','second',true)->>'status'='closed','expired closed');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.save_op('a1','second','demo',1,1,'Second',true)->>'status'='closed','late save blocked');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a1','second','demo',1,1,'Second',true)->>'status'='closed','cannot reopen terminal');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a1','third','demo',1,1,'Third',true)->>'status'='pending','new operation after closure');
 -- Fixture-only identity rotation; same manifest lock already held.
 UPDATE cs_v01016_fixture.actor SET epoch=2 WHERE id='a';
 UPDATE cs_v01016_fixture.session SET epoch=2 WHERE id='a2';
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.list_ops('a1')->>'status'='denied','old epoch session denied');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.list_ops('a2')->'pending'='{"op":"third","status":"pending"}'::jsonb,'new epoch discovers pending');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.save_op('a2','third','demo',1,1,'Third',true)->>'status'='epoch-conflict','new epoch cannot save old admission');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.close_op('a2','third',true)->>'status'='closed','new epoch can close');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a2','fourth','demo',1,1,'Fourth',true)->>'status'='pending','new epoch admission');
 UPDATE cs_v01016_fixture.manifest SET generation=2 WHERE id=1;
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.save_op('a2','fourth','demo',1,1,'Fourth',true)->>'status'='generation-conflict','generation gate');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.close_op('a2','fourth',true)->>'status'='closed','generation independent closure');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a2','fifth','demo',1,1,'Fourth',true)->>'status'='generation-conflict','old generation registration');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a2','fifth','demo',1,2,'Fourth',true)->>'status'='pending','new generation registration');
 BEGIN UPDATE cs_v01016_fixture.operation SET digest=repeat('0',64) WHERE actor='a' AND op='fifth'; RAISE EXCEPTION 'binding mutable'; EXCEPTION WHEN SQLSTATE 'P1162' THEN PERFORM cs_v01016_fixture.expect(true,'pending binding immutable'); END;
 BEGIN UPDATE cs_v01016_fixture.operation SET state='pending' WHERE actor='a' AND op='second'; RAISE EXCEPTION 'terminal mutable'; EXCEPTION WHEN SQLSTATE 'P1162' THEN PERFORM cs_v01016_fixture.expect(true,'terminal immutable'); END;
 BEGIN DELETE FROM cs_v01016_fixture.operation WHERE actor='a' AND op='second'; RAISE EXCEPTION 'terminal deleted'; EXCEPTION WHEN SQLSTATE 'P1162' THEN PERFORM cs_v01016_fixture.expect(true,'terminal deletion blocked'); END;
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.close_op('a2','fifth',true)->>'status'='closed','close fifth');
 -- Populate bounded discovery response without deleting terminal fences.
 FOR i IN 1..21 LOOP
  oid:='bulk-'||lpad(i::text,2,'0');
  PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.register_op('a2',oid,'demo',1,2,'Fourth',true)->>'status'='pending','bounded list fixture admission '||oid);
  PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.close_op('a2',oid,true)->>'status'='closed','bounded list fixture closure '||oid);
 END LOOP;
 PERFORM cs_v01016_fixture.expect(jsonb_array_length(cs_v01016_fixture.list_ops('a2')->'recent')=20,'bounded recent list');
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.lookup_op('a2','second')->>'status'='closed','older fence preserved');
 UPDATE cs_v01016_fixture.session SET active=false WHERE id='a2';
 PERFORM cs_v01016_fixture.expect(cs_v01016_fixture.lookup_op('a2','first')->>'status'='denied','revoked discovery denied');
 PERFORM cs_v01016_fixture.expect((SELECT count(*) FROM cs_v01016_fixture.audit)=1 AND (SELECT d.body='First' AND NOT d.publication_allowed FROM cs_v01016_fixture.draft d WHERE d.id='demo'),'only one actual synthetic draft write');
 FOREACH role_id IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  PERFORM cs_v01016_fixture.expect(NOT has_schema_privilege(role_id,'cs_v01016_fixture','USAGE') AND NOT has_table_privilege(role_id,'cs_v01016_fixture.operation','SELECT') AND NOT has_function_privilege(role_id,'cs_v01016_fixture.register_op(text,text,text,bigint,bigint,text,boolean,boolean)','EXECUTE') AND NOT has_function_privilege(role_id,'cs_v01016_fixture.list_ops(text)','EXECUTE'),'fixture privileges '||role_id);
 END LOOP;
 PERFORM cs_v01016_fixture.expect((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v01016_fixture' AND c.relkind='r' AND c.relrowsecurity)=6,'all RLS tables');
END$$;
ROLLBACK;
SELECT to_regnamespace('cs_v01016_fixture') IS NULL AS fixture_removed;
