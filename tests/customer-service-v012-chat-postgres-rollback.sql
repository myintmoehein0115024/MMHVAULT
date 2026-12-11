-- V0.12 rollback-only chat database candidate. No auth schema access, no real identities.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
SET LOCAL idle_in_transaction_session_timeout='60s';
CREATE SCHEMA cs_v012_chat_fixture;
REVOKE ALL ON SCHEMA cs_v012_chat_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v012_chat_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN('member','agent','lead')),active boolean NOT NULL DEFAULT true,epoch bigint NOT NULL DEFAULT 1,presence text NOT NULL DEFAULT 'online' CHECK(presence IN('online','busy','offline')));
CREATE TABLE cs_v012_chat_fixture.session(id text PRIMARY KEY,actor text NOT NULL REFERENCES cs_v012_chat_fixture.actor(id),epoch bigint NOT NULL,aal int NOT NULL CHECK(aal IN(1,2)),active boolean NOT NULL DEFAULT true,expires_at timestamptz NOT NULL);
CREATE TABLE cs_v012_chat_fixture.conversation(id uuid PRIMARY KEY,member text NOT NULL REFERENCES cs_v012_chat_fixture.actor(id),topic text NOT NULL CHECK(length(btrim(topic)) BETWEEN 1 AND 80),owner text REFERENCES cs_v012_chat_fixture.actor(id),state text NOT NULL CHECK(state IN('open','human','resolved','closed')),rev bigint NOT NULL DEFAULT 1,public_rev bigint NOT NULL DEFAULT 1,public_seq bigint NOT NULL DEFAULT 0,note_seq bigint NOT NULL DEFAULT 0,CHECK((state='open')=(owner IS NULL)),CHECK(public_rev>0 AND rev>=public_rev AND public_seq BETWEEN 0 AND 500 AND note_seq BETWEEN 0 AND 500));
CREATE TABLE cs_v012_chat_fixture.message(cid uuid NOT NULL REFERENCES cs_v012_chat_fixture.conversation(id),seq bigint NOT NULL CHECK(seq>0),actor text NOT NULL REFERENCES cs_v012_chat_fixture.actor(id),kind text NOT NULL CHECK(kind IN('member','staff')),body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 1500),PRIMARY KEY(cid,seq));
CREATE TABLE cs_v012_chat_fixture.note(cid uuid NOT NULL REFERENCES cs_v012_chat_fixture.conversation(id),seq bigint NOT NULL CHECK(seq>0),actor text NOT NULL REFERENCES cs_v012_chat_fixture.actor(id),body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 1500),PRIMARY KEY(cid,seq));
CREATE TABLE cs_v012_chat_fixture.receipt(actor text NOT NULL REFERENCES cs_v012_chat_fixture.actor(id),request_key text NOT NULL CHECK(request_key ~ '^req-[a-f0-9]{32}$'),binding text NOT NULL CHECK(binding ~ '^[a-f0-9]{64}$'),cid uuid REFERENCES cs_v012_chat_fixture.conversation(id),result jsonb NOT NULL,PRIMARY KEY(actor,request_key));
CREATE TABLE cs_v012_chat_fixture.audit(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL REFERENCES cs_v012_chat_fixture.actor(id),cid uuid REFERENCES cs_v012_chat_fixture.conversation(id),action text NOT NULL);
CREATE TABLE cs_v012_chat_fixture.seen(actor text NOT NULL REFERENCES cs_v012_chat_fixture.actor(id),cid uuid NOT NULL REFERENCES cs_v012_chat_fixture.conversation(id),seq bigint NOT NULL CHECK(seq>=0),PRIMARY KEY(actor,cid));
CREATE INDEX conversation_member ON cs_v012_chat_fixture.conversation(member,id);
CREATE INDEX conversation_owner ON cs_v012_chat_fixture.conversation(owner,id);
DO $$DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['actor','session','conversation','message','note','receipt','audit','seen'] LOOP EXECUTE format('ALTER TABLE cs_v012_chat_fixture.%I ENABLE ROW LEVEL SECURITY',t); END LOOP; END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v012_chat_fixture FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cs_v012_chat_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v012_chat_fixture.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$BEGIN RAISE SQLSTATE 'P1212' USING MESSAGE='immutable fixture record'; END$$;
CREATE TRIGGER message_immutable BEFORE UPDATE OR DELETE ON cs_v012_chat_fixture.message FOR EACH ROW EXECUTE FUNCTION cs_v012_chat_fixture.immutable();
CREATE TRIGGER note_immutable BEFORE UPDATE OR DELETE ON cs_v012_chat_fixture.note FOR EACH ROW EXECUTE FUNCTION cs_v012_chat_fixture.immutable();
CREATE TRIGGER receipt_immutable BEFORE UPDATE OR DELETE ON cs_v012_chat_fixture.receipt FOR EACH ROW EXECUTE FUNCTION cs_v012_chat_fixture.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v012_chat_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v012_chat_fixture.immutable();
CREATE FUNCTION cs_v012_chat_fixture.identity(p_session text) RETURNS cs_v012_chat_fixture.actor LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v012_chat_fixture.actor%ROWTYPE;
BEGIN
 SELECT z.* INTO a FROM cs_v012_chat_fixture.actor z JOIN cs_v012_chat_fixture.session s ON s.actor=z.id WHERE s.id=p_session AND z.active AND s.active AND s.epoch=z.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() FOR SHARE OF z,s;
 RETURN a;
END$$;
CREATE FUNCTION cs_v012_chat_fixture.visible(a cs_v012_chat_fixture.actor,c cs_v012_chat_fixture.conversation) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT CASE WHEN a.role='member' THEN c.member=a.id WHEN a.role='agent' THEN c.owner=a.id OR c.owner IS NULL WHEN a.role='lead' THEN true ELSE false END$$;
CREATE FUNCTION cs_v012_chat_fixture.summary(a cs_v012_chat_fixture.actor,c cs_v012_chat_fixture.conversation) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
SELECT jsonb_build_object('id',c.id,'topic',c.topic,'state',c.state,'rev',CASE WHEN a.role='member' THEN c.public_rev ELSE c.rev END,'support',CASE WHEN c.owner IS NULL THEN 'waiting' ELSE 'human' END,'unread',(SELECT count(*) FROM cs_v012_chat_fixture.message m WHERE m.cid=c.id AND m.kind=CASE WHEN a.role='member' THEN 'staff' ELSE 'member' END AND m.seq>coalesce((SELECT z.seq FROM cs_v012_chat_fixture.seen z WHERE z.actor=a.id AND z.cid=c.id),0))) || CASE WHEN a.role='member' THEN '{}'::jsonb ELSE jsonb_build_object('member',c.member,'owner',c.owner) END
$$;
CREATE FUNCTION cs_v012_chat_fixture.read(p_session text,p_route text,p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v012_chat_fixture.actor%ROWTYPE; c cs_v012_chat_fixture.conversation%ROWTYPE; result jsonb; mid uuid;
BEGIN
 a:=cs_v012_chat_fixture.identity(p_session);IF a.id IS NULL THEN RETURN '{"status":"denied"}';END IF;
 IF p IS NULL OR jsonb_typeof(p)<>'object' THEN RETURN '{"status":"invalid"}';END IF;
 IF p_route='list' AND p='{}'::jsonb THEN SELECT coalesce(jsonb_agg(cs_v012_chat_fixture.summary(a,z) ORDER BY z.id),'[]'::jsonb) INTO result FROM cs_v012_chat_fixture.conversation z WHERE z.id IN (SELECT q.id FROM cs_v012_chat_fixture.conversation q WHERE cs_v012_chat_fixture.visible(a,q) ORDER BY q.id LIMIT 100); RETURN jsonb_build_object('status','ok','cases',result); END IF;
 IF p_route='agents' AND p='{}'::jsonb THEN IF a.role='member' THEN RETURN '{"status":"denied"}';END IF;SELECT coalesce(jsonb_agg(jsonb_build_object('actor',z.id,'state',z.presence)),'[]'::jsonb) INTO result FROM cs_v012_chat_fixture.actor z WHERE z.active AND z.role IN('agent','lead');RETURN jsonb_build_object('status','ok','agents',result);END IF;
 IF p_route='audit' AND p='{}'::jsonb THEN IF a.role<>'lead' THEN RETURN '{"status":"denied"}';END IF;SELECT coalesce(jsonb_agg(to_jsonb(z)),'[]'::jsonb) INTO result FROM (SELECT seq,actor,cid,action FROM cs_v012_chat_fixture.audit ORDER BY seq DESC LIMIT 100) z;RETURN jsonb_build_object('status','ok','events',result);END IF;
 IF p_route IS DISTINCT FROM 'detail' OR NOT (p?'id') OR p- 'id'<>'{}'::jsonb OR jsonb_typeof(p->'id')<>'string' THEN RETURN '{"status":"invalid"}';END IF;
 mid:=(p->>'id')::uuid;SELECT * INTO c FROM cs_v012_chat_fixture.conversation z WHERE z.id=mid FOR SHARE;IF NOT FOUND OR NOT cs_v012_chat_fixture.visible(a,c) THEN RETURN '{"status":"not-found"}';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('seq',z.seq,'kind',z.kind,'body',z.body) ORDER BY z.seq),'[]'::jsonb) INTO result FROM cs_v012_chat_fixture.message z WHERE z.cid=c.id;
 result:=cs_v012_chat_fixture.summary(a,c)||jsonb_build_object('status','ok','messages',result,'lastSeq',c.public_seq);
 IF a.role<>'member' THEN result:=result||jsonb_build_object('notes',(SELECT coalesce(jsonb_agg(jsonb_build_object('seq',z.seq,'body',z.body) ORDER BY z.seq),'[]'::jsonb) FROM cs_v012_chat_fixture.note z WHERE z.cid=c.id));END IF;
 RETURN result;
EXCEPTION WHEN invalid_text_representation THEN RETURN '{"status":"invalid"}';
END$$;
CREATE FUNCTION cs_v012_chat_fixture.write(p_session text,p_route text,p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v012_chat_fixture.actor%ROWTYPE; c cs_v012_chat_fixture.conversation%ROWTYPE; old cs_v012_chat_fixture.receipt%ROWTYPE; actual text[]; wanted text[]; cid uuid; req text; digest text; target text; body text; kind text; res jsonb; expected bigint; seen_seq bigint; public_change boolean:=true;
BEGIN
 a:=cs_v012_chat_fixture.identity(p_session);IF a.id IS NULL THEN RETURN '{"status":"denied"}';END IF;
 IF p IS NULL OR jsonb_typeof(p)<>'object' THEN RETURN '{"status":"invalid"}';END IF;
 wanted:=CASE p_route WHEN 'create' THEN ARRAY['body','key','topic'] WHEN 'send' THEN ARRAY['body','id','key','rev'] WHEN 'note' THEN ARRAY['body','id','key','rev'] WHEN 'assign' THEN ARRAY['id','key','rev','target'] WHEN 'take' THEN ARRAY['id','key','rev'] WHEN 'resolve' THEN ARRAY['id','key','rev'] WHEN 'close' THEN ARRAY['id','key','rev'] WHEN 'seen' THEN ARRAY['id','key','seq'] ELSE NULL END;
 SELECT array_agg(k ORDER BY k) INTO actual FROM jsonb_object_keys(p) k;
 IF wanted IS NULL OR actual IS DISTINCT FROM wanted OR EXISTS(SELECT 1 FROM unnest(wanted) k WHERE jsonb_typeof(p->k) IS DISTINCT FROM CASE WHEN k IN('seq','rev') THEN 'number' ELSE 'string' END) THEN RETURN '{"status":"invalid"}';END IF;
 req:=p->>'key';IF req !~ '^req-[a-f0-9]{32}$' THEN RETURN '{"status":"invalid"}';END IF;
 digest:=encode(sha256(convert_to(jsonb_build_array(p_route,p)::text,'UTF8')),'hex');
 -- Per-actor transaction lock serializes identical requests. Conversation row serializes cross-actor mutation.
 PERFORM pg_advisory_xact_lock(hashtextextended('cs_v012_chat_fixture:'||a.id,0));
 SELECT * INTO old FROM cs_v012_chat_fixture.receipt z WHERE z.actor=a.id AND z.request_key=req;
 IF FOUND THEN
  IF old.cid IS NOT NULL THEN SELECT * INTO c FROM cs_v012_chat_fixture.conversation z WHERE z.id=old.cid FOR SHARE;IF NOT FOUND OR NOT cs_v012_chat_fixture.visible(a,c) THEN RETURN '{"status":"not-found"}';END IF;END IF;
  IF old.binding<>digest THEN RETURN '{"status":"receipt-conflict"}';END IF;RETURN old.result||'{"replayed":true}'::jsonb;
 END IF;
 IF p_route='create' THEN
  IF a.role<>'member' THEN RETURN '{"status":"denied"}';END IF;
  body:=btrim(p->>'body');IF length(body) NOT BETWEEN 1 AND 1500 OR length(btrim(p->>'topic')) NOT BETWEEN 1 AND 80 THEN RETURN '{"status":"invalid"}';END IF;
  IF (SELECT count(*) FROM cs_v012_chat_fixture.conversation z WHERE z.member=a.id)>=100 THEN RETURN '{"status":"conversation-limit"}';END IF;
  cid:=gen_random_uuid();INSERT INTO cs_v012_chat_fixture.conversation(id,member,topic,state,public_seq) VALUES(cid,a.id,btrim(p->>'topic'),'open',1);
  INSERT INTO cs_v012_chat_fixture.message VALUES(cid,1,a.id,'member',body);
 ELSE
  cid:=(p->>'id')::uuid;SELECT * INTO c FROM cs_v012_chat_fixture.conversation z WHERE z.id=cid FOR UPDATE;
  IF NOT FOUND OR NOT cs_v012_chat_fixture.visible(a,c) THEN RETURN '{"status":"not-found"}';END IF;
  IF p_route='seen' THEN
   seen_seq:=(p->>'seq')::bigint;IF seen_seq<0 OR seen_seq>c.public_seq THEN RETURN '{"status":"invalid"}';END IF;
   INSERT INTO cs_v012_chat_fixture.seen AS z VALUES(a.id,cid,seen_seq) ON CONFLICT ON CONSTRAINT seen_pkey DO UPDATE SET seq=greatest(z.seq,EXCLUDED.seq);
   res:=jsonb_build_object('status','saved','id',cid,'rev',CASE WHEN a.role='member' THEN c.public_rev ELSE c.rev END);
   INSERT INTO cs_v012_chat_fixture.receipt VALUES(a.id,req,digest,cid,res);RETURN res||'{"replayed":false}'::jsonb;
  END IF;
  IF a.role='member' AND p_route<>'send' THEN RETURN '{"status":"denied"}';END IF;
  expected:=(p->>'rev')::bigint;IF expected<>(CASE WHEN a.role='member' THEN c.public_rev ELSE c.rev END) THEN RETURN '{"status":"revision-conflict"}';END IF;
  IF p_route IN('send','note') THEN
   IF c.state NOT IN('open','human') THEN RETURN '{"status":"closed"}';END IF;
   IF a.role<>'member' AND (c.owner IS DISTINCT FROM a.id OR c.state<>'human') THEN RETURN '{"status":"denied"}';END IF;
   body:=btrim(p->>'body');IF length(body) NOT BETWEEN 1 AND 1500 THEN RETURN '{"status":"invalid"}';END IF;
   IF p_route='note' THEN
    IF c.note_seq>=500 THEN RETURN '{"status":"conversation-full"}';END IF;
    INSERT INTO cs_v012_chat_fixture.note VALUES(cid,c.note_seq+1,a.id,body);UPDATE cs_v012_chat_fixture.conversation z SET note_seq=z.note_seq+1 WHERE z.id=cid;public_change:=false;
   ELSE
    IF c.public_seq>=500 THEN RETURN '{"status":"conversation-full"}';END IF;
    kind:=CASE WHEN a.role='member' THEN 'member' ELSE 'staff' END;
    INSERT INTO cs_v012_chat_fixture.message VALUES(cid,c.public_seq+1,a.id,kind,body);UPDATE cs_v012_chat_fixture.conversation z SET public_seq=z.public_seq+1 WHERE z.id=cid;
   END IF;
  ELSIF p_route IN('take','assign') THEN
   IF c.state NOT IN('open','human') THEN RETURN '{"status":"closed"}';END IF;
   IF (p_route='take' AND c.owner IS NOT NULL) OR (p_route='assign' AND a.role<>'lead') THEN RETURN '{"status":"denied"}';END IF;
   target:=CASE WHEN p_route='take' THEN a.id ELSE p->>'target' END;
   IF NOT EXISTS(SELECT 1 FROM cs_v012_chat_fixture.actor z WHERE z.id=target AND z.active AND z.role IN('agent','lead') AND z.presence<>'offline') THEN RETURN '{"status":"offline"}';END IF;
   UPDATE cs_v012_chat_fixture.conversation z SET owner=target,state='human' WHERE z.id=cid;
  ELSIF p_route='resolve' THEN
   IF c.owner IS DISTINCT FROM a.id OR c.state<>'human' THEN RETURN '{"status":"denied"}';END IF;UPDATE cs_v012_chat_fixture.conversation z SET state='resolved' WHERE z.id=cid;
  ELSIF p_route='close' THEN
   IF a.role<>'lead' OR c.state<>'resolved' THEN RETURN '{"status":"denied"}';END IF;UPDATE cs_v012_chat_fixture.conversation z SET state='closed' WHERE z.id=cid;
  END IF;
  UPDATE cs_v012_chat_fixture.conversation z SET rev=z.rev+1,public_rev=z.public_rev+CASE WHEN public_change THEN 1 ELSE 0 END WHERE z.id=cid;
 END IF;
 SELECT * INTO STRICT c FROM cs_v012_chat_fixture.conversation z WHERE z.id=cid;
 res:=jsonb_build_object('status','saved','id',cid,'rev',CASE WHEN a.role='member' THEN c.public_rev ELSE c.rev END);
 INSERT INTO cs_v012_chat_fixture.audit(actor,cid,action) VALUES(a.id,cid,p_route);
 INSERT INTO cs_v012_chat_fixture.receipt VALUES(a.id,req,digest,cid,res);RETURN res||'{"replayed":false}'::jsonb;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN '{"status":"invalid"}';
END$$;
CREATE FUNCTION cs_v012_chat_fixture.expect(v boolean,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$BEGIN IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'assertion failed: %',label;END IF;END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v012_chat_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v012_chat_fixture.actor(id,role) VALUES('a','member'),('b','member'),('agent','agent'),('lead','lead'),('other','agent');
INSERT INTO cs_v012_chat_fixture.session SELECT id,id,1,2,true,clock_timestamp()+interval '1 hour' FROM cs_v012_chat_fixture.actor;
INSERT INTO cs_v012_chat_fixture.session VALUES('a2','a',1,2,true,clock_timestamp()+interval '1 hour'),('low','a',1,1,true,clock_timestamp()+interval '1 hour');
DO $$DECLARE cid uuid;res jsonb;tab text;rr text;BEGIN
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('low','list','{}'::jsonb)->>'status'='denied','low AAL');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('missing','list','{}'::jsonb)->>'status'='denied','missing identity');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('a','agents','{}'::jsonb)->>'status'='denied','member agents');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('a','audit','{}'::jsonb)->>'status'='denied','member audit');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('agent','create',jsonb_build_object('key','req-'||lpad('1',32,'0'),'topic','Help','body','First'))->>'status'='denied','staff create');
 res:=cs_v012_chat_fixture.write('a','create',jsonb_build_object('key','req-'||lpad('1',32,'0'),'topic','Help','body','First'));cid:=(res->>'id')::uuid;
 PERFORM cs_v012_chat_fixture.expect(res->>'status'='saved' AND cid IS NOT NULL,'create');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('a2','create',jsonb_build_object('key','req-'||lpad('1',32,'0'),'topic','Help','body','First'))->>'id'=cid::text,'same actor replay');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('a','create',jsonb_build_object('key','req-'||lpad('1',32,'0'),'topic','Changed','body','First'))->>'status'='receipt-conflict','changed replay');
 PERFORM cs_v012_chat_fixture.expect(jsonb_array_length(cs_v012_chat_fixture.read('b','list','{}'::jsonb)->'cases')=0,'other member no list');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('b','detail',jsonb_build_object('id',cid))->>'status'='not-found','other member detail');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('b','send',jsonb_build_object('key','req-'||lpad('1',32,'0'),'id',cid,'rev',1,'body','Forbidden'))->>'status'='not-found','other member send');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('a','note',jsonb_build_object('key','req-'||lpad('2',32,'0'),'id',cid,'rev',1,'body','Forbidden'))->>'status'='denied','member note denied');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('agent','send',jsonb_build_object('key','req-'||lpad('2',32,'0'),'id',cid,'rev',1,'body','Forbidden'))->>'status'='denied','unassigned cannot reply');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('agent','take',jsonb_build_object('key','req-'||lpad('3',32,'0'),'id',cid,'rev',1))->>'status'='saved','take');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('other','detail',jsonb_build_object('id',cid))->>'status'='not-found','other agent not assigned');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('agent','note',jsonb_build_object('key','req-'||lpad('4',32,'0'),'id',cid,'rev',2,'body','Private note'))->>'status'='saved','note save');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('a','detail',jsonb_build_object('id',cid))->>'rev'='2' AND cs_v012_chat_fixture.read('a','detail',jsonb_build_object('id',cid))->>'lastSeq'='1' AND NOT ((cs_v012_chat_fixture.read('a','detail',jsonb_build_object('id',cid)))?'notes') AND NOT ((cs_v012_chat_fixture.read('a','detail',jsonb_build_object('id',cid)))?'owner'),'note invisible public cursor');
 PERFORM cs_v012_chat_fixture.expect(jsonb_array_length(cs_v012_chat_fixture.read('agent','detail',jsonb_build_object('id',cid))->'notes')=1,'assigned note visible');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('a','send',jsonb_build_object('key','req-'||lpad('3',32,'0'),'id',cid,'rev',2,'body','Followup'))->>'status'='saved','member public rev accepts');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('agent','send',jsonb_build_object('key','req-'||lpad('5',32,'0'),'id',cid,'rev',3,'body','Stale'))->>'status'='revision-conflict','staff stale version');
 -- Inject an audit failure in a subtransaction, then verify no public message/version/receipt survives.
 BEGIN
  ALTER TABLE cs_v012_chat_fixture.audit ADD CONSTRAINT reject_reply CHECK(action<>'send') NOT VALID;
  PERFORM cs_v012_chat_fixture.write('agent','send',jsonb_build_object('key','req-'||lpad('6',32,'0'),'id',cid,'rev',4,'body','Reply'));
  RAISE EXCEPTION 'audit rejection missing';
 EXCEPTION WHEN check_violation THEN
  PERFORM cs_v012_chat_fixture.expect((SELECT count(*) FROM cs_v012_chat_fixture.message)=2 AND (SELECT rev=4 AND public_rev=3 FROM cs_v012_chat_fixture.conversation z WHERE z.id=cid) AND NOT EXISTS(SELECT 1 FROM cs_v012_chat_fixture.receipt z WHERE z.actor='agent' AND z.request_key='req-'||lpad('6',32,'0')),'audit failure atomic rollback');
 END;
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('agent','send',jsonb_build_object('key','req-'||lpad('6',32,'0'),'id',cid,'rev',4,'body','Reply'))->>'status'='saved','staff reply');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('a','detail',jsonb_build_object('id',cid))->>'lastSeq'='3' AND cs_v012_chat_fixture.read('a','detail',jsonb_build_object('id',cid))->>'unread'='1' AND jsonb_array_length(cs_v012_chat_fixture.read('a','detail',jsonb_build_object('id',cid))->'messages')=3,'public sequence and unread');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('a','seen',jsonb_build_object('key','req-'||lpad('4',32,'0'),'id',cid,'seq',4))->>'status'='invalid','future cursor');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('a','seen',jsonb_build_object('key','req-'||lpad('5',32,'0'),'id',cid,'seq',3))->>'status'='saved','seen');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('a','seen',jsonb_build_object('key','req-'||lpad('6',32,'0'),'id',cid,'seq',1))->>'status'='saved','seen monotone');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('a','detail',jsonb_build_object('id',cid))->>'unread'='0','read marker');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('lead','assign',jsonb_build_object('key','req-'||lpad('7',32,'0'),'id',cid,'rev',5,'target','other'))->>'status'='saved','supervisor reassign');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('agent','detail',jsonb_build_object('id',cid))->>'status'='not-found','old owner lost access');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('agent','send',jsonb_build_object('key','req-'||lpad('6',32,'0'),'id',cid,'rev',4,'body','Reply'))->>'status'='not-found','old owner receipt denied');
 UPDATE cs_v012_chat_fixture.session SET active=false WHERE id='a';
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('a','detail',jsonb_build_object('id',cid))->>'status'='denied','revoked session');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.read('a2','detail',jsonb_build_object('id',cid))->>'status'='ok','second session valid');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('other','resolve',jsonb_build_object('key','req-'||lpad('8',32,'0'),'id',cid,'rev',6))->>'status'='saved','resolve');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('a2','send',jsonb_build_object('key','req-'||lpad('9',32,'0'),'id',cid,'rev',6,'body','Late'))->>'status'='closed','closed member send');
 PERFORM cs_v012_chat_fixture.expect(cs_v012_chat_fixture.write('lead','close',jsonb_build_object('key','req-'||lpad('9',32,'0'),'id',cid,'rev',7))->>'status'='saved','close');
 PERFORM cs_v012_chat_fixture.expect((SELECT count(*) FROM cs_v012_chat_fixture.message WHERE message.cid=(res->>'id')::uuid)=3,'three public messages');
 PERFORM cs_v012_chat_fixture.expect((SELECT count(*) FROM cs_v012_chat_fixture.note)=1 AND (SELECT count(*) FROM cs_v012_chat_fixture.audit)=8,'atomic audit count');
 FOREACH tab IN ARRAY ARRAY['message','note','receipt','audit'] LOOP BEGIN EXECUTE format('DELETE FROM cs_v012_chat_fixture.%I',tab); RAISE EXCEPTION 'missing immutability'; EXCEPTION WHEN SQLSTATE 'P1212' THEN PERFORM cs_v012_chat_fixture.expect(true,'immutable '||tab); END; END LOOP;
 FOREACH rr IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP PERFORM cs_v012_chat_fixture.expect(NOT has_schema_privilege(rr,'cs_v012_chat_fixture','USAGE') AND NOT has_function_privilege(rr,'cs_v012_chat_fixture.write(text,text,jsonb)','EXECUTE') AND NOT has_table_privilege(rr,'cs_v012_chat_fixture.note','SELECT'),'private privileges '||rr);END LOOP;
 PERFORM cs_v012_chat_fixture.expect((SELECT count(*) FROM pg_class c JOIN pg_namespace z ON z.oid=c.relnamespace WHERE z.nspname='cs_v012_chat_fixture' AND c.relkind='r' AND c.relrowsecurity)=8,'all RLS');
END$$;
ROLLBACK;
SELECT to_regnamespace('cs_v012_chat_fixture') IS NULL AS fixture_removed;
