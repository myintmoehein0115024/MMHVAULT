-- V0.12 staging persistent candidate ONLY. NOT authorized for execution.
-- CLOSED install only; requires explicit approval for two new roles, temporary role switching, and one existing verifier EXECUTE grant.
-- No direct auth schema/table privileges, no seeded identities, no credentials, no runtime activation.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
DO $$BEGIN
 IF to_regnamespace('cs_v012_trial') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('cs_v012_trial_owner','cs_v012_trial_runner')) THEN RAISE EXCEPTION 'trial names already exist';END IF;
 IF current_user<>'postgres' OR NOT (SELECT rolcreaterole FROM pg_roles WHERE rolname=current_user) THEN RAISE EXCEPTION 'unexpected installer';END IF;
 IF encode(sha256(convert_to(pg_get_functiondef('public.mmh_n10_recovery_session_active(uuid,uuid,text)'::regprocedure),'UTF8')),'hex') IS DISTINCT FROM 'dfa9326d3e8bd83b2147b6ae0e96438f5cefd2282eb935bb13796e4d595b1cae' THEN RAISE EXCEPTION 'verifier changed';END IF;
 IF NOT has_function_privilege(current_user,'public.mmh_n10_recovery_session_active(uuid,uuid,text)','EXECUTE WITH GRANT OPTION') OR NOT EXISTS(SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE n.nspname='public' AND a.grantee=0 AND a.privilege_type='USAGE') THEN RAISE EXCEPTION 'verifier permission unavailable';END IF;
 IF has_function_privilege('anon','public.mmh_n10_recovery_session_active(uuid,uuid,text)','EXECUTE') OR has_function_privilege('authenticated','public.mmh_n10_recovery_session_active(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'unexpected verifier access';END IF;
END$$;
CREATE ROLE cs_v012_trial_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE cs_v012_trial_runner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT cs_v012_trial_owner TO postgres WITH INHERIT FALSE;
GRANT cs_v012_trial_owner TO postgres WITH SET TRUE;
CREATE SCHEMA cs_v012_trial AUTHORIZATION cs_v012_trial_owner;
REVOKE ALL ON SCHEMA cs_v012_trial FROM PUBLIC,anon,authenticated,service_role;
-- Reuse audited existing three-argument boolean verifier; no auth record access by new roles.
GRANT EXECUTE ON FUNCTION public.mmh_n10_recovery_session_active(uuid,uuid,text) TO cs_v012_trial_owner;
SET LOCAL ROLE cs_v012_trial_owner;
CREATE TABLE cs_v012_trial.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN('member','agent','lead')),active boolean NOT NULL DEFAULT true,epoch bigint NOT NULL DEFAULT 1,presence text NOT NULL DEFAULT 'online' CHECK(presence IN('online','busy','offline')));
CREATE TABLE cs_v012_trial.session(id text PRIMARY KEY,actor text NOT NULL REFERENCES cs_v012_trial.actor(id),epoch bigint NOT NULL,aal int NOT NULL CHECK(aal IN(1,2)),active boolean NOT NULL DEFAULT true,expires_at timestamptz NOT NULL);
CREATE TABLE cs_v012_trial.conversation(id uuid PRIMARY KEY,member text NOT NULL REFERENCES cs_v012_trial.actor(id),topic text NOT NULL CHECK(length(btrim(topic)) BETWEEN 1 AND 80),owner text REFERENCES cs_v012_trial.actor(id),state text NOT NULL CHECK(state IN('open','human','resolved','closed')),rev bigint NOT NULL DEFAULT 1,public_rev bigint NOT NULL DEFAULT 1,public_seq bigint NOT NULL DEFAULT 0,note_seq bigint NOT NULL DEFAULT 0,CHECK((state='open')=(owner IS NULL)),CHECK(public_rev>0 AND rev>=public_rev AND public_seq BETWEEN 0 AND 500 AND note_seq BETWEEN 0 AND 500));
CREATE TABLE cs_v012_trial.message(cid uuid NOT NULL REFERENCES cs_v012_trial.conversation(id),seq bigint NOT NULL CHECK(seq>0),actor text NOT NULL REFERENCES cs_v012_trial.actor(id),kind text NOT NULL CHECK(kind IN('member','staff')),body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 1500),PRIMARY KEY(cid,seq));
CREATE TABLE cs_v012_trial.note(cid uuid NOT NULL REFERENCES cs_v012_trial.conversation(id),seq bigint NOT NULL CHECK(seq>0),actor text NOT NULL REFERENCES cs_v012_trial.actor(id),body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 1500),PRIMARY KEY(cid,seq));
CREATE TABLE cs_v012_trial.receipt(actor text NOT NULL REFERENCES cs_v012_trial.actor(id),request_key text NOT NULL CHECK(request_key ~ '^req-[a-f0-9]{32}$'),binding text NOT NULL CHECK(binding ~ '^[a-f0-9]{64}$'),cid uuid REFERENCES cs_v012_trial.conversation(id),result jsonb NOT NULL,PRIMARY KEY(actor,request_key));
CREATE TABLE cs_v012_trial.audit(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL REFERENCES cs_v012_trial.actor(id),cid uuid REFERENCES cs_v012_trial.conversation(id),action text NOT NULL);
CREATE TABLE cs_v012_trial.seen(actor text NOT NULL REFERENCES cs_v012_trial.actor(id),cid uuid NOT NULL REFERENCES cs_v012_trial.conversation(id),seq bigint NOT NULL CHECK(seq>=0),PRIMARY KEY(actor,cid));
CREATE INDEX conversation_member ON cs_v012_trial.conversation(member,id);
CREATE INDEX conversation_owner ON cs_v012_trial.conversation(owner,id);
DO $$DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['actor','session','conversation','message','note','receipt','audit','seen'] LOOP EXECUTE format('ALTER TABLE cs_v012_trial.%I ENABLE ROW LEVEL SECURITY',t); END LOOP; END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v012_trial FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cs_v012_trial FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v012_trial.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$BEGIN RAISE SQLSTATE 'P1212' USING MESSAGE='immutable fixture record'; END$$;
CREATE TRIGGER message_immutable BEFORE UPDATE OR DELETE ON cs_v012_trial.message FOR EACH ROW EXECUTE FUNCTION cs_v012_trial.immutable();
CREATE TRIGGER note_immutable BEFORE UPDATE OR DELETE ON cs_v012_trial.note FOR EACH ROW EXECUTE FUNCTION cs_v012_trial.immutable();
CREATE TRIGGER receipt_immutable BEFORE UPDATE OR DELETE ON cs_v012_trial.receipt FOR EACH ROW EXECUTE FUNCTION cs_v012_trial.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v012_trial.audit FOR EACH ROW EXECUTE FUNCTION cs_v012_trial.immutable();
CREATE FUNCTION cs_v012_trial.identity(p_session text) RETURNS cs_v012_trial.actor LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v012_trial.actor%ROWTYPE;
BEGIN
 SELECT z.* INTO a FROM cs_v012_trial.actor z JOIN cs_v012_trial.session s ON s.actor=z.id WHERE s.id=p_session AND z.active AND s.active AND s.epoch=z.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() FOR SHARE OF z,s;
 RETURN a;
END$$;
CREATE FUNCTION cs_v012_trial.visible(a cs_v012_trial.actor,c cs_v012_trial.conversation) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT CASE WHEN a.role='member' THEN c.member=a.id WHEN a.role='agent' THEN c.owner=a.id OR c.owner IS NULL WHEN a.role='lead' THEN true ELSE false END$$;
CREATE FUNCTION cs_v012_trial.summary(a cs_v012_trial.actor,c cs_v012_trial.conversation) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
SELECT jsonb_build_object('id',c.id,'topic',c.topic,'state',c.state,'rev',CASE WHEN a.role='member' THEN c.public_rev ELSE c.rev END,'support',CASE WHEN c.owner IS NULL THEN 'waiting' ELSE 'human' END,'unread',(SELECT count(*) FROM cs_v012_trial.message m WHERE m.cid=c.id AND m.kind=CASE WHEN a.role='member' THEN 'staff' ELSE 'member' END AND m.seq>coalesce((SELECT z.seq FROM cs_v012_trial.seen z WHERE z.actor=a.id AND z.cid=c.id),0))) || CASE WHEN a.role='member' THEN '{}'::jsonb ELSE jsonb_build_object('member',c.member,'owner',c.owner) END
$$;
CREATE FUNCTION cs_v012_trial.read(p_session text,p_route text,p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v012_trial.actor%ROWTYPE; c cs_v012_trial.conversation%ROWTYPE; result jsonb; mid uuid;
BEGIN
 a:=cs_v012_trial.identity(p_session);IF a.id IS NULL THEN RETURN '{"status":"denied"}';END IF;
 IF p IS NULL OR jsonb_typeof(p)<>'object' THEN RETURN '{"status":"invalid"}';END IF;
 IF p_route='list' AND p='{}'::jsonb THEN SELECT coalesce(jsonb_agg(cs_v012_trial.summary(a,z) ORDER BY z.id),'[]'::jsonb) INTO result FROM cs_v012_trial.conversation z WHERE z.id IN (SELECT q.id FROM cs_v012_trial.conversation q WHERE cs_v012_trial.visible(a,q) ORDER BY q.id LIMIT 100); RETURN jsonb_build_object('status','ok','cases',result); END IF;
 IF p_route='agents' AND p='{}'::jsonb THEN IF a.role='member' THEN RETURN '{"status":"denied"}';END IF;SELECT coalesce(jsonb_agg(jsonb_build_object('actor',z.id,'state',z.presence)),'[]'::jsonb) INTO result FROM cs_v012_trial.actor z WHERE z.active AND z.role IN('agent','lead');RETURN jsonb_build_object('status','ok','agents',result);END IF;
 IF p_route='audit' AND p='{}'::jsonb THEN IF a.role<>'lead' THEN RETURN '{"status":"denied"}';END IF;SELECT coalesce(jsonb_agg(to_jsonb(z)),'[]'::jsonb) INTO result FROM (SELECT seq,actor,cid,action FROM cs_v012_trial.audit ORDER BY seq DESC LIMIT 100) z;RETURN jsonb_build_object('status','ok','events',result);END IF;
 IF p_route IS DISTINCT FROM 'detail' OR NOT (p?'id') OR p- 'id'<>'{}'::jsonb OR jsonb_typeof(p->'id')<>'string' THEN RETURN '{"status":"invalid"}';END IF;
 mid:=(p->>'id')::uuid;SELECT * INTO c FROM cs_v012_trial.conversation z WHERE z.id=mid FOR SHARE;IF NOT FOUND OR NOT cs_v012_trial.visible(a,c) THEN RETURN '{"status":"not-found"}';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('seq',z.seq,'kind',z.kind,'body',z.body) ORDER BY z.seq),'[]'::jsonb) INTO result FROM cs_v012_trial.message z WHERE z.cid=c.id;
 result:=cs_v012_trial.summary(a,c)||jsonb_build_object('status','ok','messages',result,'lastSeq',c.public_seq);
 IF a.role<>'member' THEN result:=result||jsonb_build_object('notes',(SELECT coalesce(jsonb_agg(jsonb_build_object('seq',z.seq,'body',z.body) ORDER BY z.seq),'[]'::jsonb) FROM cs_v012_trial.note z WHERE z.cid=c.id));END IF;
 RETURN result;
EXCEPTION WHEN invalid_text_representation THEN RETURN '{"status":"invalid"}';
END$$;
CREATE FUNCTION cs_v012_trial.write(p_session text,p_route text,p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v012_trial.actor%ROWTYPE; c cs_v012_trial.conversation%ROWTYPE; old cs_v012_trial.receipt%ROWTYPE; actual text[]; wanted text[]; cid uuid; req text; digest text; target text; body text; kind text; res jsonb; expected bigint; seen_seq bigint; public_change boolean:=true;
BEGIN
 a:=cs_v012_trial.identity(p_session);IF a.id IS NULL THEN RETURN '{"status":"denied"}';END IF;
 IF p IS NULL OR jsonb_typeof(p)<>'object' THEN RETURN '{"status":"invalid"}';END IF;
 wanted:=CASE p_route WHEN 'create' THEN ARRAY['body','key','topic'] WHEN 'send' THEN ARRAY['body','id','key','rev'] WHEN 'note' THEN ARRAY['body','id','key','rev'] WHEN 'assign' THEN ARRAY['id','key','rev','target'] WHEN 'take' THEN ARRAY['id','key','rev'] WHEN 'resolve' THEN ARRAY['id','key','rev'] WHEN 'close' THEN ARRAY['id','key','rev'] WHEN 'seen' THEN ARRAY['id','key','seq'] ELSE NULL END;
 SELECT array_agg(k ORDER BY k) INTO actual FROM jsonb_object_keys(p) k;
 IF wanted IS NULL OR actual IS DISTINCT FROM wanted OR EXISTS(SELECT 1 FROM unnest(wanted) k WHERE jsonb_typeof(p->k) IS DISTINCT FROM CASE WHEN k IN('seq','rev') THEN 'number' ELSE 'string' END) THEN RETURN '{"status":"invalid"}';END IF;
 req:=p->>'key';IF req !~ '^req-[a-f0-9]{32}$' THEN RETURN '{"status":"invalid"}';END IF;
 digest:=encode(sha256(convert_to(jsonb_build_array(p_route,p)::text,'UTF8')),'hex');
 -- Per-actor transaction lock serializes identical requests. Conversation row serializes cross-actor mutation.
 PERFORM pg_advisory_xact_lock(hashtextextended('cs_v012_trial:'||a.id,0));
 SELECT * INTO old FROM cs_v012_trial.receipt z WHERE z.actor=a.id AND z.request_key=req;
 IF FOUND THEN
  IF old.cid IS NOT NULL THEN SELECT * INTO c FROM cs_v012_trial.conversation z WHERE z.id=old.cid FOR SHARE;IF NOT FOUND OR NOT cs_v012_trial.visible(a,c) THEN RETURN '{"status":"not-found"}';END IF;END IF;
  IF old.binding<>digest THEN RETURN '{"status":"receipt-conflict"}';END IF;RETURN old.result||'{"replayed":true}'::jsonb;
 END IF;
 IF p_route='create' THEN
  IF a.role<>'member' THEN RETURN '{"status":"denied"}';END IF;
  body:=btrim(p->>'body');IF length(body) NOT BETWEEN 1 AND 1500 OR length(btrim(p->>'topic')) NOT BETWEEN 1 AND 80 THEN RETURN '{"status":"invalid"}';END IF;
  IF (SELECT count(*) FROM cs_v012_trial.conversation z WHERE z.member=a.id)>=100 THEN RETURN '{"status":"conversation-limit"}';END IF;
  cid:=gen_random_uuid();INSERT INTO cs_v012_trial.conversation(id,member,topic,state,public_seq) VALUES(cid,a.id,btrim(p->>'topic'),'open',1);
  INSERT INTO cs_v012_trial.message VALUES(cid,1,a.id,'member',body);
 ELSE
  cid:=(p->>'id')::uuid;SELECT * INTO c FROM cs_v012_trial.conversation z WHERE z.id=cid FOR UPDATE;
  IF NOT FOUND OR NOT cs_v012_trial.visible(a,c) THEN RETURN '{"status":"not-found"}';END IF;
  IF p_route='seen' THEN
   seen_seq:=(p->>'seq')::bigint;IF seen_seq<0 OR seen_seq>c.public_seq THEN RETURN '{"status":"invalid"}';END IF;
   INSERT INTO cs_v012_trial.seen AS z VALUES(a.id,cid,seen_seq) ON CONFLICT ON CONSTRAINT seen_pkey DO UPDATE SET seq=greatest(z.seq,EXCLUDED.seq);
   res:=jsonb_build_object('status','saved','id',cid,'rev',CASE WHEN a.role='member' THEN c.public_rev ELSE c.rev END);
   INSERT INTO cs_v012_trial.receipt VALUES(a.id,req,digest,cid,res);RETURN res||'{"replayed":false}'::jsonb;
  END IF;
  IF a.role='member' AND p_route<>'send' THEN RETURN '{"status":"denied"}';END IF;
  expected:=(p->>'rev')::bigint;IF expected<>(CASE WHEN a.role='member' THEN c.public_rev ELSE c.rev END) THEN RETURN '{"status":"revision-conflict"}';END IF;
  IF p_route IN('send','note') THEN
   IF c.state NOT IN('open','human') THEN RETURN '{"status":"closed"}';END IF;
   IF a.role<>'member' AND (c.owner IS DISTINCT FROM a.id OR c.state<>'human') THEN RETURN '{"status":"denied"}';END IF;
   body:=btrim(p->>'body');IF length(body) NOT BETWEEN 1 AND 1500 THEN RETURN '{"status":"invalid"}';END IF;
   IF p_route='note' THEN
    IF c.note_seq>=500 THEN RETURN '{"status":"conversation-full"}';END IF;
    INSERT INTO cs_v012_trial.note VALUES(cid,c.note_seq+1,a.id,body);UPDATE cs_v012_trial.conversation z SET note_seq=z.note_seq+1 WHERE z.id=cid;public_change:=false;
   ELSE
    IF c.public_seq>=500 THEN RETURN '{"status":"conversation-full"}';END IF;
    kind:=CASE WHEN a.role='member' THEN 'member' ELSE 'staff' END;
    INSERT INTO cs_v012_trial.message VALUES(cid,c.public_seq+1,a.id,kind,body);UPDATE cs_v012_trial.conversation z SET public_seq=z.public_seq+1 WHERE z.id=cid;
   END IF;
  ELSIF p_route IN('take','assign') THEN
   IF c.state NOT IN('open','human') THEN RETURN '{"status":"closed"}';END IF;
   IF (p_route='take' AND c.owner IS NOT NULL) OR (p_route='assign' AND a.role<>'lead') THEN RETURN '{"status":"denied"}';END IF;
   target:=CASE WHEN p_route='take' THEN a.id ELSE p->>'target' END;
   IF NOT EXISTS(SELECT 1 FROM cs_v012_trial.actor z WHERE z.id=target AND z.active AND z.role IN('agent','lead') AND z.presence<>'offline') THEN RETURN '{"status":"offline"}';END IF;
   UPDATE cs_v012_trial.conversation z SET owner=target,state='human' WHERE z.id=cid;
  ELSIF p_route='resolve' THEN
   IF c.owner IS DISTINCT FROM a.id OR c.state<>'human' THEN RETURN '{"status":"denied"}';END IF;UPDATE cs_v012_trial.conversation z SET state='resolved' WHERE z.id=cid;
  ELSIF p_route='close' THEN
   IF a.role<>'lead' OR c.state<>'resolved' THEN RETURN '{"status":"denied"}';END IF;UPDATE cs_v012_trial.conversation z SET state='closed' WHERE z.id=cid;
  END IF;
  UPDATE cs_v012_trial.conversation z SET rev=z.rev+1,public_rev=z.public_rev+CASE WHEN public_change THEN 1 ELSE 0 END WHERE z.id=cid;
 END IF;
 SELECT * INTO STRICT c FROM cs_v012_trial.conversation z WHERE z.id=cid;
 res:=jsonb_build_object('status','saved','id',cid,'rev',CASE WHEN a.role='member' THEN c.public_rev ELSE c.rev END);
 INSERT INTO cs_v012_trial.audit(actor,cid,action) VALUES(a.id,cid,p_route);
 INSERT INTO cs_v012_trial.receipt VALUES(a.id,req,digest,cid,res);RETURN res||'{"replayed":false}'::jsonb;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN '{"status":"invalid"}';
END$$;

CREATE TABLE cs_v012_trial.control(singleton boolean PRIMARY KEY CHECK(singleton),enabled boolean NOT NULL DEFAULT false,expires_at timestamptz NOT NULL,used integer NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND 300));
INSERT INTO cs_v012_trial.control VALUES(true,false,clock_timestamp(),0);
CREATE TABLE cs_v012_trial.quota(actor text NOT NULL REFERENCES cs_v012_trial.actor(id),bucket text NOT NULL CHECK(bucket IN('read','write')),window_id bigint NOT NULL,used integer NOT NULL CHECK(used>0),PRIMARY KEY(actor,bucket));
ALTER TABLE cs_v012_trial.control ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v012_trial.quota ENABLE ROW LEVEL SECURITY;
-- UUIDs come from verified JWT and preapproved private session bindings, never browser payload.
-- Sole runtime entrypoint; owner is nonlogin/non-superuser, fixed search_path.
CREATE FUNCTION cs_v012_trial.presence_write(a cs_v012_trial.actor,p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE old cs_v012_trial.receipt%ROWTYPE; h text; res jsonb;
BEGIN
 IF a.role NOT IN('agent','lead') OR (a.role<>'lead' AND p->>'target'<>a.id) THEN RETURN '{"status":"denied"}';END IF;
 h:=encode(sha256(convert_to(jsonb_build_array('presence',p)::text,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended('cs_v012_trial:'||a.id,0));
 SELECT * INTO old FROM cs_v012_trial.receipt z WHERE z.actor=a.id AND z.request_key=p->>'key';
 IF FOUND THEN IF old.binding<>h THEN RETURN '{"status":"receipt-conflict"}';END IF;RETURN old.result||'{"replayed":true}'::jsonb;END IF;
 UPDATE cs_v012_trial.actor z SET presence=p->>'state' WHERE z.id=p->>'target' AND z.active AND z.role IN('agent','lead');
 IF NOT FOUND THEN RETURN '{"status":"not-found"}';END IF;
 res:=jsonb_build_object('status','saved','state',p->>'state');
 INSERT INTO cs_v012_trial.audit(actor,cid,action) VALUES(a.id,NULL,'presence');
 INSERT INTO cs_v012_trial.receipt VALUES(a.id,p->>'key',h,NULL,res);
 RETURN res||'{"replayed":false}'::jsonb;
END$$;
CREATE FUNCTION cs_v012_trial.dispatch(p_user uuid,p_session uuid,p_epoch bigint,p_exp bigint,p_route text,p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a cs_v012_trial.actor%ROWTYPE; ctl cs_v012_trial.control%ROWTYPE; bucket_name text; w bigint; used_count integer; cap integer; result jsonb;
BEGIN
 IF p_user IS NULL OR p_session IS NULL OR p_epoch IS NULL OR p_epoch<1 OR p_exp IS NULL OR p_exp<=extract(epoch FROM clock_timestamp()) OR p IS NULL OR jsonb_typeof(p)<>'object' OR octet_length(p::text)>12000 OR p_route IS NULL OR p_route NOT IN('me','list','detail','agents','audit','create','send','note','assign','take','resolve','close','seen','presence') THEN RETURN '{"status":"denied"}';END IF;
 -- Global bounded trial budget; no automatic activation or extension.
 SELECT * INTO ctl FROM cs_v012_trial.control z WHERE z.singleton FOR UPDATE;
 IF NOT FOUND OR NOT ctl.enabled OR ctl.expires_at<=clock_timestamp() OR ctl.used>=300 THEN RETURN '{"status":"disabled"}';END IF;
 a:=cs_v012_trial.identity(p_session::text);
 IF a.id IS NULL OR a.id<>p_user::text OR a.epoch<>p_epoch OR NOT coalesce(public.mmh_n10_recovery_session_active(p_user,p_session,'aal2'),false) THEN RETURN '{"status":"denied"}';END IF;
 IF (a.role='member' AND p_route IN('agents','audit','note','assign','take','resolve','close','presence')) OR (a.role<>'lead' AND p_route IN('assign','close','audit')) OR (a.role<>'member' AND p_route='create') THEN RETURN '{"status":"denied"}';END IF;
 bucket_name:=CASE WHEN p_route IN('me','list','detail','agents','audit') THEN 'read' ELSE 'write' END;
 cap:=CASE WHEN bucket_name='read' THEN 30 ELSE 15 END;
 w:=floor(extract(epoch FROM clock_timestamp())/60)::bigint;
 INSERT INTO cs_v012_trial.quota AS q VALUES(a.id,bucket_name,w,1) ON CONFLICT ON CONSTRAINT quota_pkey DO UPDATE SET window_id=EXCLUDED.window_id,used=CASE WHEN q.window_id=EXCLUDED.window_id THEN q.used+1 ELSE 1 END WHERE q.window_id<>EXCLUDED.window_id OR q.used<cap RETURNING used INTO used_count;
 IF NOT FOUND THEN RETURN '{"status":"limited"}';END IF;
 UPDATE cs_v012_trial.control SET used=used+1 WHERE singleton;
 -- Recheck existing boolean verifier before dispatch. STABLE snapshot is not a concurrent revocation fence; required acceptance item.
 IF NOT coalesce(public.mmh_n10_recovery_session_active(p_user,p_session,'aal2'),false) THEN RETURN '{"status":"denied"}';END IF;
 BEGIN
  IF p_route='me' THEN IF p<>'{}'::jsonb THEN RETURN '{"status":"invalid"}';END IF;RETURN jsonb_build_object('status','ok','identity',a.id,'role',a.role);
  ELSIF p_route='presence' THEN
   IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) k) IS DISTINCT FROM ARRAY['key','state','target'] OR jsonb_typeof(p->'key') IS DISTINCT FROM 'string' OR jsonb_typeof(p->'state') IS DISTINCT FROM 'string' OR jsonb_typeof(p->'target') IS DISTINCT FROM 'string' OR p->>'key' !~ '^req-[a-f0-9]{32}$' OR p->>'state' NOT IN('online','busy','offline') OR (a.role<>'lead' AND p->>'target'<>a.id) THEN RETURN '{"status":"invalid"}';END IF;
   -- Presence is idempotent for an exact request; never creates or grants staff accounts.
   RETURN cs_v012_trial.presence_write(a,p);
  ELSIF p_route IN('list','detail','agents','audit') THEN RETURN cs_v012_trial.read(p_session::text,p_route,p);
  ELSE RETURN cs_v012_trial.write(p_session::text,p_route,p);
  END IF;
 EXCEPTION WHEN OTHERS THEN RETURN '{"status":"unavailable"}';END;
END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v012_trial FROM PUBLIC,anon,authenticated,service_role,cs_v012_trial_runner;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cs_v012_trial FROM PUBLIC,anon,authenticated,service_role,cs_v012_trial_runner;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v012_trial FROM PUBLIC,anon,authenticated,service_role,cs_v012_trial_runner;
GRANT USAGE ON SCHEMA cs_v012_trial TO cs_v012_trial_runner;
GRANT EXECUTE ON FUNCTION cs_v012_trial.dispatch(uuid,uuid,bigint,bigint,text,jsonb) TO cs_v012_trial_runner;
DO $$BEGIN
 IF (SELECT count(*) FROM cs_v012_trial.control WHERE singleton AND NOT enabled AND used=0 AND expires_at<=clock_timestamp())<>1 OR EXISTS(SELECT 1 FROM cs_v012_trial.actor) OR EXISTS(SELECT 1 FROM cs_v012_trial.session) THEN RAISE EXCEPTION 'trial not closed or not empty';END IF;
END$$;
RESET ROLE;
REVOKE SET OPTION FOR cs_v012_trial_owner FROM postgres;
DO $$BEGIN
 IF pg_has_role('postgres','cs_v012_trial_owner','SET') OR pg_has_role('postgres','cs_v012_trial_owner','USAGE') THEN RAISE EXCEPTION 'installer retains owner access';END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN('cs_v012_trial_owner','cs_v012_trial_runner') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit AND NOT rolcreaterole AND NOT rolcreatedb)<>2 THEN RAISE EXCEPTION 'role flags';END IF;
 IF NOT has_function_privilege('cs_v012_trial_owner','public.mmh_n10_recovery_session_active(uuid,uuid,text)','EXECUTE') OR has_function_privilege('cs_v012_trial_runner','public.mmh_n10_recovery_session_active(uuid,uuid,text)','EXECUTE') OR has_function_privilege('anon','public.mmh_n10_recovery_session_active(uuid,uuid,text)','EXECUTE') OR has_function_privilege('authenticated','public.mmh_n10_recovery_session_active(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'verifier ACL';END IF;
 IF has_schema_privilege('cs_v012_trial_owner','auth','USAGE') OR has_schema_privilege('cs_v012_trial_runner','auth','USAGE') THEN RAISE EXCEPTION 'unexpected auth schema privilege';END IF;
 IF NOT has_function_privilege('cs_v012_trial_runner','cs_v012_trial.dispatch(uuid,uuid,bigint,bigint,text,jsonb)','EXECUTE') OR has_function_privilege('cs_v012_trial_runner','cs_v012_trial.write(text,text,jsonb)','EXECUTE') OR has_table_privilege('cs_v012_trial_runner','cs_v012_trial.message','SELECT') THEN RAISE EXCEPTION 'runner scope';END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v012_trial' AND c.relkind='r' AND c.relrowsecurity)<>10 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v012_trial')<>8 THEN RAISE EXCEPTION 'object inventory';END IF;
END$$;
-- No identities, endpoint or login enabled.
COMMIT;
