-- V0.10.13 focused operation fence fixture. NOT a migration.
-- Synthetic data only; one execution after separate approval.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
SET LOCAL idle_in_transaction_session_timeout='60s';
CREATE SCHEMA cs_v01013_fixture;
REVOKE ALL ON SCHEMA cs_v01013_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v01013_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN('author','reviewer','member')),epoch bigint NOT NULL,active boolean NOT NULL);
CREATE TABLE cs_v01013_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v01013_fixture.actor(id),epoch bigint NOT NULL,aal int NOT NULL CHECK(aal IN(1,2)),active boolean NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE cs_v01013_fixture.manifest(id int PRIMARY KEY CHECK(id=1),generation bigint NOT NULL CHECK(generation>0),revision bigint NOT NULL CHECK(revision>=0),retired boolean NOT NULL);
CREATE TABLE cs_v01013_fixture.draft(id text PRIMARY KEY,author text NOT NULL REFERENCES cs_v01013_fixture.actor(id),revision bigint NOT NULL CHECK(revision>0),generation bigint NOT NULL CHECK(generation>0),body jsonb NOT NULL,publication_allowed boolean NOT NULL DEFAULT false CHECK(NOT publication_allowed));
-- One mutually exclusive terminal record: committed OR closed.
CREATE TABLE cs_v01013_fixture.operation(actor text NOT NULL REFERENCES cs_v01013_fixture.actor(id),op text NOT NULL CHECK(op ~ '^[a-z][a-z0-9-]{0,63}$'),status text NOT NULL CHECK(status IN('committed','closed')),digest text,result jsonb,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(actor,op),CHECK((status='closed' AND digest IS NULL AND result IS NULL) OR (status='committed' AND digest IS NOT NULL AND digest ~ '^[0-9a-f]{64}$' AND result IS NOT NULL)));
CREATE TABLE cs_v01013_fixture.audit(seq bigint PRIMARY KEY,actor text NOT NULL,op text NOT NULL,draft_id text NOT NULL REFERENCES cs_v01013_fixture.draft(id),revision bigint NOT NULL,UNIQUE(actor,op),FOREIGN KEY(actor,op) REFERENCES cs_v01013_fixture.operation(actor,op));
DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['actor','session','manifest','draft','operation','audit'] LOOP
  EXECUTE format('ALTER TABLE cs_v01013_fixture.%I ENABLE ROW LEVEL SECURITY',t);
 END LOOP;
END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v01013_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v01013_fixture.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE SQLSTATE 'P1132' USING MESSAGE='immutable terminal record'; END$$;
CREATE TRIGGER operation_immutable BEFORE UPDATE OR DELETE ON cs_v01013_fixture.operation FOR EACH ROW EXECUTE FUNCTION cs_v01013_fixture.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v01013_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v01013_fixture.immutable();
CREATE FUNCTION cs_v01013_fixture.expect(ok boolean,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %',label; END IF; RAISE NOTICE 'PASS: %',label; END$$;
CREATE FUNCTION cs_v01013_fixture.identity(p_sid text,p_roles text[]) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text;
BEGIN
 SELECT a.id INTO who FROM cs_v01013_fixture.actor a JOIN cs_v01013_fixture.session s ON s.actor_id=a.id WHERE s.id=p_sid AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role=ANY(p_roles) FOR SHARE OF a,s;
 RETURN who;
END$$;
CREATE FUNCTION cs_v01013_fixture.digest(p_id text,p_expected bigint,p_generation bigint,p_body jsonb) RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(p_id,p_expected,p_generation,p_body)::text,'UTF8')),'hex')
$$;
-- Minimal metadata-only status, no terminal creation or draft write.
CREATE FUNCTION cs_v01013_fixture.status(p_sid text,p_op text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; st text;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' THEN RETURN '{"status":"invalid"}'; END IF;
 who:=cs_v01013_fixture.identity(p_sid,ARRAY['author','reviewer']);
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 PERFORM 1 FROM cs_v01013_fixture.manifest WHERE id=1 FOR SHARE;
 IF NOT FOUND THEN RETURN '{"status":"unavailable"}'; END IF;
 SELECT o.status INTO st FROM cs_v01013_fixture.operation o WHERE actor=who AND op=p_op;
 RETURN jsonb_build_object('status',coalesce(st,'unknown'),'op',p_op);
END$$;
-- Confirmed closure is a terminal write, never a draft write. Same manifest lock as save.
CREATE FUNCTION cs_v01013_fixture.close_op(p_sid text,p_op text,p_confirm boolean,p_fail boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; st text;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_confirm IS DISTINCT FROM true OR p_fail IS NULL THEN RETURN '{"status":"invalid"}'; END IF;
 who:=cs_v01013_fixture.identity(p_sid,ARRAY['author','reviewer']);
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 PERFORM 1 FROM cs_v01013_fixture.manifest WHERE id=1 FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"status":"unavailable"}'; END IF;
 INSERT INTO cs_v01013_fixture.operation(actor,op,status) VALUES(who,p_op,'closed') ON CONFLICT DO NOTHING;
 IF p_fail THEN RAISE SQLSTATE 'P1131' USING MESSAGE='injected close failure'; END IF;
 SELECT o.status INTO STRICT st FROM cs_v01013_fixture.operation o WHERE actor=who AND op=p_op;
 RETURN jsonb_build_object('status',st,'op',p_op);
EXCEPTION WHEN SQLSTATE 'P1131' THEN RETURN '{"status":"injected"}';
END$$;
-- Focused synthetic draft mutation. Full V0.10.10 review workflow is not copied here.
CREATE FUNCTION cs_v01013_fixture.save(p_sid text,p_op text,p_id text,p_expected bigint,p_generation bigint,p_body jsonb,p_confirm boolean,p_fail boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; m cs_v01013_fixture.manifest%ROWTYPE; d cs_v01013_fixture.draft%ROWTYPE; o cs_v01013_fixture.operation%ROWTYPE; h text; result jsonb; present boolean;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_id IS NULL OR p_id !~ '^[a-z][a-z0-9-]{0,63}$' OR p_expected IS NULL OR p_expected<0 OR p_generation IS NULL OR p_confirm IS DISTINCT FROM true OR p_fail IS NULL OR jsonb_typeof(p_body) IS DISTINCT FROM 'object' THEN RETURN '{"status":"invalid"}'; END IF;
 who:=cs_v01013_fixture.identity(p_sid,ARRAY['author']);
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01013_fixture.manifest WHERE id=1 FOR UPDATE;
 SELECT * INTO o FROM cs_v01013_fixture.operation WHERE actor=who AND op=p_op;
 IF FOUND AND o.status='closed' THEN RETURN '{"status":"operation-closed"}'; END IF;
 IF m.generation<>p_generation OR m.retired THEN RETURN '{"status":"source-stale"}'; END IF;
 h:=cs_v01013_fixture.digest(p_id,p_expected,p_generation,p_body);
 IF o.status='committed' THEN
  IF o.digest<>h THEN RETURN '{"status":"receipt-conflict"}'; END IF;
  RETURN o.result||'{"status":"duplicate"}'::jsonb;
 END IF;
 SELECT * INTO d FROM cs_v01013_fixture.draft WHERE id=p_id FOR UPDATE; present:=FOUND;
 IF present AND d.author<>who THEN RETURN '{"status":"denied"}'; END IF;
 IF (present AND (d.revision<>p_expected OR d.generation<>p_generation)) OR (NOT present AND p_expected<>0) THEN RETURN '{"status":"revision-conflict"}'; END IF;
 IF present THEN UPDATE cs_v01013_fixture.draft SET revision=revision+1,body=p_body WHERE id=p_id;
 ELSE INSERT INTO cs_v01013_fixture.draft(id,author,revision,generation,body) VALUES(p_id,who,1,p_generation,p_body); END IF;
 result:=jsonb_build_object('status','saved','id',p_id,'revision',p_expected+1,'generation',p_generation);
 INSERT INTO cs_v01013_fixture.operation(actor,op,status,digest,result) VALUES(who,p_op,'committed',h,result);
 UPDATE cs_v01013_fixture.manifest SET revision=revision+1 WHERE id=1;
 IF p_fail THEN RAISE SQLSTATE 'P1131' USING MESSAGE='injected save failure'; END IF;
 INSERT INTO cs_v01013_fixture.audit VALUES(m.revision+1,who,p_op,p_id,p_expected+1);
 RETURN result;
EXCEPTION WHEN SQLSTATE 'P1131' THEN RETURN '{"status":"injected"}';
END$$;
-- Exact receipt lookup is separately callable and performs no DML.
CREATE FUNCTION cs_v01013_fixture.recover(p_sid text,p_op text,p_id text,p_expected bigint,p_generation bigint,p_body jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; m cs_v01013_fixture.manifest%ROWTYPE; o cs_v01013_fixture.operation%ROWTYPE;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_id IS NULL OR p_id !~ '^[a-z][a-z0-9-]{0,63}$' OR p_expected IS NULL OR p_expected<0 OR p_generation IS NULL OR jsonb_typeof(p_body) IS DISTINCT FROM 'object' THEN RETURN '{"status":"invalid"}'; END IF;
 who:=cs_v01013_fixture.identity(p_sid,ARRAY['author']);
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01013_fixture.manifest WHERE id=1 FOR SHARE;
 SELECT * INTO o FROM cs_v01013_fixture.operation WHERE actor=who AND op=p_op;
 IF FOUND AND o.status='closed' THEN RETURN '{"status":"operation-closed"}'; END IF;
 IF m.generation<>p_generation OR m.retired THEN RETURN '{"status":"source-stale"}'; END IF;
 IF o.status IS NULL THEN RETURN '{"status":"not-found"}'; END IF;
 IF o.digest<>cs_v01013_fixture.digest(p_id,p_expected,p_generation,p_body) THEN RETURN '{"status":"receipt-conflict"}'; END IF;
 RETURN o.result||'{"status":"duplicate"}'::jsonb;
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v01013_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v01013_fixture.actor VALUES('a','author',1,true),('b','author',1,true),('r','reviewer',1,true),('m','member',1,true);
INSERT INTO cs_v01013_fixture.session VALUES('a','a',1,2,true,clock_timestamp()+interval '1 hour'),('b','b',1,2,true,clock_timestamp()+interval '1 hour'),('r','r',1,2,true,clock_timestamp()+interval '1 hour'),('m','m',1,2,true,clock_timestamp()+interval '1 hour'),('low','a',1,1,true,clock_timestamp()+interval '1 hour'),('old','a',0,2,true,clock_timestamp()+interval '1 hour'),('expired','a',1,2,true,clock_timestamp()-interval '1 second'),('revoked','a',1,2,false,clock_timestamp()+interval '1 hour');
INSERT INTO cs_v01013_fixture.manifest VALUES(1,1,0,false);
DO $$DECLARE body jsonb:='{"en":"Demo","zh":"模拟","my":"စမ်းသပ်"}'; changed jsonb:='{"en":"Changed","zh":"模拟","my":"စမ်းသပ်"}'; sid text; role_id text;
BEGIN
 FOREACH sid IN ARRAY ARRAY['missing','m','low','old','expired','revoked'] LOOP
  PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.status(sid,'late')->>'status'='denied','status identity '||sid);
  PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.close_op(sid,'late',true)->>'status'='denied','close identity '||sid);
  PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save(sid,'late','demo',0,1,body,true)->>'status'='denied','save identity '||sid);
 END LOOP;
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.status('a','late')='{"status":"unknown","op":"late"}'::jsonb,'unknown status');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.recover('a','late','demo',0,1,body)->>'status'='not-found','unknown exact receipt');
 PERFORM cs_v01013_fixture.expect((SELECT count(*) FROM cs_v01013_fixture.operation)=0,'reads create no terminal record');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.close_op('a','late',false)->>'status'='invalid','explicit confirmation');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.close_op('a','late',true,true)->>'status'='injected','injected close');
 PERFORM cs_v01013_fixture.expect((SELECT count(*) FROM cs_v01013_fixture.operation)=0,'close rollback');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.close_op('a','late',true)='{"status":"closed","op":"late"}'::jsonb,'close wins');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.close_op('a','late',true)->>'status'='closed' AND (SELECT count(*) FROM cs_v01013_fixture.operation)=1,'idempotent close');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('a','late','demo',0,1,body,true)->>'status'='operation-closed','late save fenced');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.recover('a','late','demo',0,1,body)->>'status'='operation-closed','closed exact lookup');
 PERFORM cs_v01013_fixture.expect((SELECT count(*) FROM cs_v01013_fixture.draft)=0 AND (SELECT count(*) FROM cs_v01013_fixture.audit)=0,'closed save no knowledge writes');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.status('b','late')->>'status'='unknown','cross actor status');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('b','late','other-demo',0,1,body,true)->>'status'='saved','other actor own operation');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.status('a','late')->>'status'='closed' AND cs_v01013_fixture.status('b','late')->>'status'='committed','actor scoped terminal records');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('a','first','demo',0,1,body,true,true)->>'status'='injected','injected save');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.status('a','first')->>'status'='unknown' AND NOT EXISTS(SELECT 1 FROM cs_v01013_fixture.draft WHERE id='demo') AND (SELECT count(*) FROM cs_v01013_fixture.audit)=1 AND (SELECT revision FROM cs_v01013_fixture.manifest)=1,'save rollback');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('a','first','demo',0,1,body,true)->>'status'='saved','save wins');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.close_op('a','first',true)='{"status":"committed","op":"first"}'::jsonb,'committed cannot close');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.status('a','first')='{"status":"committed","op":"first"}'::jsonb,'minimal status');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.recover('a','first','demo',0,1,body)->>'status'='duplicate','exact receipt');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.recover('a','first','demo',0,1,changed)->>'status'='receipt-conflict','wrong payload');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.recover('b','first','demo',0,1,body)->>'status'='not-found','cross actor receipt');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('a','first','demo',0,1,body,true)->>'status'='duplicate','save retry no mutation');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('a','first','demo',0,1,changed,true)->>'status'='receipt-conflict','changed retry rejected');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('b','steal','demo',1,1,changed,true)->>'status'='denied','other actor cannot edit');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('r','review-write','demo',1,1,changed,true)->>'status'='denied','reviewer cannot save');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('a','second','demo',1,1,changed,true)->>'revision'='2','fresh operation saves');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('a','stale','demo',1,1,body,true)->>'status'='revision-conflict','stale revision');
 PERFORM cs_v01013_fixture.expect((SELECT count(*) FROM cs_v01013_fixture.audit)=3 AND (SELECT count(*) FROM cs_v01013_fixture.operation WHERE status='committed')=3 AND (SELECT revision FROM cs_v01013_fixture.manifest)=3,'atomic receipts and audit');
 PERFORM cs_v01013_fixture.expect((SELECT d.body=changed AND NOT d.publication_allowed FROM cs_v01013_fixture.draft d WHERE d.id='demo'),'draft only');
 BEGIN UPDATE cs_v01013_fixture.operation SET status='committed' WHERE actor='a' AND op='late'; RAISE EXCEPTION 'terminal mutable'; EXCEPTION WHEN SQLSTATE 'P1132' THEN PERFORM cs_v01013_fixture.expect(true,'terminal update blocked'); END;
 BEGIN DELETE FROM cs_v01013_fixture.operation WHERE actor='a' AND op='late'; RAISE EXCEPTION 'terminal removable'; EXCEPTION WHEN SQLSTATE 'P1132' THEN PERFORM cs_v01013_fixture.expect(true,'terminal delete blocked'); END;
 BEGIN DELETE FROM cs_v01013_fixture.audit; RAISE EXCEPTION 'audit removable'; EXCEPTION WHEN SQLSTATE 'P1132' THEN PERFORM cs_v01013_fixture.expect(true,'audit immutable'); END;
 -- Lifecycle changes by fixture owner only, following the same manifest lock.
 PERFORM 1 FROM cs_v01013_fixture.manifest WHERE id=1 FOR UPDATE;
 UPDATE cs_v01013_fixture.manifest SET retired=true,generation=2 WHERE id=1;
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.status('a','first')->>'status'='committed','metadata survives retirement');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.status('a','late')->>'status'='closed','fence survives generation');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.recover('a','first','demo',0,1,body)->>'status'='source-stale','exact receipt retirement guard');
 PERFORM cs_v01013_fixture.expect(cs_v01013_fixture.save('a','late','demo',0,1,body,true)->>'status'='operation-closed','late fence remains authoritative');
 FOREACH role_id IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  PERFORM cs_v01013_fixture.expect(NOT has_schema_privilege(role_id,'cs_v01013_fixture','USAGE') AND NOT has_table_privilege(role_id,'cs_v01013_fixture.operation','SELECT') AND NOT has_function_privilege(role_id,'cs_v01013_fixture.status(text,text)','EXECUTE') AND NOT has_function_privilege(role_id,'cs_v01013_fixture.close_op(text,text,boolean,boolean)','EXECUTE') AND NOT has_function_privilege(role_id,'cs_v01013_fixture.save(text,text,text,bigint,bigint,jsonb,boolean,boolean)','EXECUTE') AND NOT has_function_privilege(role_id,'cs_v01013_fixture.recover(text,text,text,bigint,bigint,jsonb)','EXECUTE'),'no fixture grants '||role_id);
 END LOOP;
 PERFORM cs_v01013_fixture.expect((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v01013_fixture' AND c.relkind='r' AND c.relrowsecurity)=6,'all six RLS tables');
END$$;
ROLLBACK;
SELECT to_regnamespace('cs_v01013_fixture') IS NULL AS fixture_removed;
