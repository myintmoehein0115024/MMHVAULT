-- V0.10.4 combined rollback-only fixture, inherited V097 assertions plus batch integration.
-- Execute only once in approved isolated Auth-Staging. No production data.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v0104_fixture;
REVOKE ALL ON SCHEMA cs_v0104_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v0104_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN ('author','reviewer','publisher','member')),epoch int NOT NULL,active boolean NOT NULL);
CREATE TABLE cs_v0104_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v0104_fixture.actor(id),epoch int NOT NULL,aal int NOT NULL CHECK(aal IN (1,2)),active boolean NOT NULL);
CREATE TABLE cs_v0104_fixture.source(id text PRIMARY KEY,release_id text NOT NULL,sha text NOT NULL CHECK(sha ~ '^[0-9a-f]{64}$'),active boolean NOT NULL);
CREATE TABLE cs_v0104_fixture.article(id text PRIMARY KEY,topic text UNIQUE NOT NULL,revision int NOT NULL,head int NOT NULL,live int,deleted boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v0104_fixture.manifest(id int PRIMARY KEY CHECK(id=1),release_id text NOT NULL,generation bigint NOT NULL CHECK(generation>0));
CREATE TABLE cs_v0104_fixture.retired_hash(sha text PRIMARY KEY CHECK(sha ~ '^[0-9a-f]{64}$'),source_id text NOT NULL REFERENCES cs_v0104_fixture.source(id),actor text NOT NULL REFERENCES cs_v0104_fixture.actor(id));
CREATE TABLE cs_v0104_fixture.source_audit(seq bigint PRIMARY KEY,actor text NOT NULL REFERENCES cs_v0104_fixture.actor(id),action text NOT NULL,subject text NOT NULL,generation bigint NOT NULL);
CREATE TABLE cs_v0104_fixture.version(article text REFERENCES cs_v0104_fixture.article(id),v int,author text NOT NULL REFERENCES cs_v0104_fixture.actor(id),source_id text NOT NULL REFERENCES cs_v0104_fixture.source(id),release_id text NOT NULL,source_sha text NOT NULL,generation bigint NOT NULL,body jsonb NOT NULL,digest text NOT NULL,PRIMARY KEY(article,v));
CREATE TABLE cs_v0104_fixture.review(article text,v int,reviewer text NOT NULL REFERENCES cs_v0104_fixture.actor(id),digest text NOT NULL,PRIMARY KEY(article,v),FOREIGN KEY(article,v) REFERENCES cs_v0104_fixture.version(article,v));
CREATE TABLE cs_v0104_fixture.revocation(article text,v int,actor text NOT NULL REFERENCES cs_v0104_fixture.actor(id),reason text NOT NULL,PRIMARY KEY(article,v),FOREIGN KEY(article,v) REFERENCES cs_v0104_fixture.version(article,v));
CREATE TABLE cs_v0104_fixture.audit(article text REFERENCES cs_v0104_fixture.article(id),revision int,actor text NOT NULL REFERENCES cs_v0104_fixture.actor(id),action text NOT NULL,v int NOT NULL,PRIMARY KEY(article,revision));
ALTER TABLE cs_v0104_fixture.actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.source ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.article ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.version ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.review ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.revocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.manifest ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.retired_hash ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.source_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v0104_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v0104_fixture.identity(p_session text,p_roles text[]) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text;
BEGIN
 SELECT a.id INTO who FROM cs_v0104_fixture.actor a JOIN cs_v0104_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND s.active AND a.active AND s.epoch=a.epoch AND a.role=ANY(p_roles) AND (a.role='member' OR s.aal=2) FOR SHARE OF a,s;
 RETURN who;
END;
$$;
CREATE FUNCTION cs_v0104_fixture.fingerprint(p_article text,p_v int,p_author text,p_source text,p_release text,p_sha text,p_generation bigint,p_body jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(p_article,p_v,p_author,p_source,p_release,p_sha,p_generation,p_body)::text,'UTF8')),'hex')
$$;
CREATE FUNCTION cs_v0104_fixture.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE SQLSTATE 'P0971' USING MESSAGE='immutable fixture record'; END;
$$;
CREATE TRIGGER version_immutable BEFORE UPDATE OR DELETE ON cs_v0104_fixture.version FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.immutable();
CREATE TRIGGER review_immutable BEFORE UPDATE OR DELETE ON cs_v0104_fixture.review FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.immutable();
CREATE TRIGGER revocation_immutable BEFORE UPDATE OR DELETE ON cs_v0104_fixture.revocation FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v0104_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.immutable();
CREATE TRIGGER source_immutable BEFORE UPDATE OR DELETE ON cs_v0104_fixture.source FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.immutable();
CREATE TRIGGER retired_hash_immutable BEFORE UPDATE OR DELETE ON cs_v0104_fixture.retired_hash FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.immutable();
CREATE TRIGGER source_audit_immutable BEFORE UPDATE OR DELETE ON cs_v0104_fixture.source_audit FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.immutable();
CREATE FUNCTION cs_v0104_fixture.manifest_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE SQLSTATE 'P0971' USING MESSAGE='manifest cannot be deleted'; END IF;
 IF NEW.id<>OLD.id OR NEW.generation<>OLD.generation+1 OR NEW.release_id=OLD.release_id THEN RAISE SQLSTATE 'P0971' USING MESSAGE='manifest generation conflict'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER manifest_guard BEFORE UPDATE OR DELETE ON cs_v0104_fixture.manifest FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.manifest_guard();
-- Trusted fixture operation only. Role checks do not replace actual MFA.
CREATE FUNCTION cs_v0104_fixture.change(p_session text,p_action text,p_id text,p_rev int,p_v int DEFAULT NULL,p_topic text DEFAULT NULL,p_source text DEFAULT NULL,p_body jsonb DEFAULT NULL,p_digest text DEFAULT NULL,p_confirm boolean DEFAULT false,p_fail boolean DEFAULT false) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; who_role text; ar cs_v0104_fixture.article%ROWTYPE; vv cs_v0104_fixture.version%ROWTYPE; rr cs_v0104_fixture.review%ROWTYPE; src cs_v0104_fixture.source%ROWTYPE;
 man cs_v0104_fixture.manifest%ROWTYPE; roles text[]; next_v int; next_rev int; body_value jsonb; source_value text; result text;
BEGIN
 roles:=CASE WHEN p_action IN ('create','draft','restore') THEN ARRAY['author'] WHEN p_action='approve' THEN ARRAY['reviewer'] WHEN p_action IN ('publish','withdraw','delete') THEN ARRAY['publisher'] WHEN p_action='revoke' THEN ARRAY['reviewer','publisher'] ELSE ARRAY[]::text[] END;
 who:=cs_v0104_fixture.identity(p_session,roles);
 IF who IS NULL OR p_confirm IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
 SELECT role INTO who_role FROM cs_v0104_fixture.actor WHERE id=who;
 SELECT * INTO man FROM cs_v0104_fixture.manifest WHERE id=1 FOR SHARE;
 IF NOT FOUND THEN RETURN 'source_unavailable'; END IF;
 IF p_id IS NULL OR p_id !~ '^[a-z0-9-]{1,40}$' OR p_rev IS NULL OR p_rev<0 THEN RETURN 'invalid'; END IF;
 SELECT * INTO ar FROM cs_v0104_fixture.article WHERE id=p_id FOR UPDATE;
 IF p_action='create' THEN
  IF FOUND OR p_rev<>0 OR p_topic IS NULL OR p_topic !~ '^[a-z0-9-]{1,40}$' OR EXISTS(SELECT 1 FROM cs_v0104_fixture.article WHERE topic=p_topic) THEN RETURN 'conflict'; END IF;
 ELSE
  IF NOT FOUND OR ar.deleted OR ar.revision<>p_rev THEN RETURN 'conflict'; END IF;
 END IF;
 next_rev:=p_rev+1;
 IF p_action IN ('create','draft','restore') THEN
  IF p_action='restore' THEN
   SELECT * INTO vv FROM cs_v0104_fixture.version WHERE article=p_id AND v=p_v;
   IF NOT FOUND THEN RETURN 'conflict'; END IF;
   body_value:=vv.body;source_value:=vv.source_id;
  ELSE body_value:=p_body;source_value:=p_source;
  END IF;
  IF jsonb_typeof(body_value) IS DISTINCT FROM 'object' THEN RETURN 'invalid'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(body_value))<>3 OR EXISTS(SELECT 1 FROM unnest(ARRAY['en','zh','my']) AS l(lang) WHERE jsonb_typeof(body_value->l.lang) IS DISTINCT FROM 'string' OR length(btrim(body_value->>l.lang)) NOT BETWEEN 1 AND 1000) THEN RETURN 'invalid'; END IF;
  SELECT * INTO src FROM cs_v0104_fixture.source WHERE id=source_value FOR SHARE;
  IF NOT FOUND OR NOT src.active OR src.release_id<>man.release_id OR EXISTS(SELECT 1 FROM cs_v0104_fixture.retired_hash WHERE sha=src.sha) THEN RETURN 'source_unavailable'; END IF;
  IF p_action='restore' AND (vv.source_sha<>src.sha OR vv.release_id<>src.release_id OR vv.generation<>man.generation) THEN RETURN 'source_unavailable'; END IF;
  IF p_action='create' THEN
   INSERT INTO cs_v0104_fixture.article VALUES(p_id,p_topic,1,1,NULL,false) ON CONFLICT DO NOTHING;
   IF NOT FOUND THEN RETURN 'conflict'; END IF;
   next_v:=1;
  ELSE
   next_v:=ar.head+1;
   UPDATE cs_v0104_fixture.article SET head=next_v,revision=next_rev WHERE id=p_id;
  END IF;
  INSERT INTO cs_v0104_fixture.version VALUES(p_id,next_v,who,src.id,src.release_id,src.sha,man.generation,body_value,cs_v0104_fixture.fingerprint(p_id,next_v,who,src.id,src.release_id,src.sha,man.generation,body_value));
  result:='saved';
 ELSIF p_action IN ('approve','publish','revoke') THEN
  SELECT * INTO vv FROM cs_v0104_fixture.version WHERE article=p_id AND v=p_v;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM cs_v0104_fixture.revocation WHERE article=p_id AND v=p_v) THEN RETURN 'conflict'; END IF;
  SELECT * INTO rr FROM cs_v0104_fixture.review WHERE article=p_id AND v=p_v;
  IF p_action='revoke' THEN
   IF rr.reviewer IS NULL THEN RETURN 'conflict'; END IF;
   IF who_role='reviewer' AND who<>rr.reviewer THEN RETURN 'denied'; END IF;
   INSERT INTO cs_v0104_fixture.revocation VALUES(p_id,p_v,who,'revoked');
   UPDATE cs_v0104_fixture.article SET live=CASE WHEN live=p_v THEN NULL ELSE live END,revision=next_rev WHERE id=p_id;
   result:='revoked';
  ELSE
   IF ar.head<>p_v OR vv.digest<>cs_v0104_fixture.fingerprint(vv.article,vv.v,vv.author,vv.source_id,vv.release_id,vv.source_sha,vv.generation,vv.body) THEN RETURN 'conflict'; END IF;
   SELECT * INTO src FROM cs_v0104_fixture.source WHERE id=vv.source_id FOR SHARE;
   IF NOT FOUND OR NOT src.active OR src.sha<>vv.source_sha OR src.release_id<>vv.release_id OR vv.release_id<>man.release_id OR vv.generation<>man.generation OR EXISTS(SELECT 1 FROM cs_v0104_fixture.retired_hash WHERE sha=src.sha) THEN RETURN 'source_unavailable'; END IF;
   IF p_action='approve' THEN
    IF rr.reviewer IS NOT NULL OR who=vv.author OR p_digest IS DISTINCT FROM vv.digest THEN RETURN 'conflict'; END IF;
    INSERT INTO cs_v0104_fixture.review VALUES(p_id,p_v,who,vv.digest);result:='approved';
   ELSE
    IF ar.live IS NOT DISTINCT FROM p_v OR rr.reviewer IS NULL OR rr.digest<>vv.digest OR who IN (vv.author,rr.reviewer) THEN RETURN 'conflict'; END IF;
    UPDATE cs_v0104_fixture.article SET live=p_v WHERE id=p_id;result:='published';
   END IF;
   UPDATE cs_v0104_fixture.article SET revision=next_rev WHERE id=p_id;
  END IF;
  next_v:=p_v;
 ELSE
  IF p_action='withdraw' AND ar.live IS NULL THEN RETURN 'conflict'; END IF;
  IF ar.live IS NOT NULL THEN INSERT INTO cs_v0104_fixture.revocation VALUES(p_id,ar.live,who,p_action) ON CONFLICT DO NOTHING; END IF;
  UPDATE cs_v0104_fixture.article SET live=NULL,deleted=(p_action='delete'),revision=next_rev WHERE id=p_id;
  next_v:=coalesce(ar.live,ar.head);result:=CASE WHEN p_action='delete' THEN 'deleted' ELSE 'withdrawn' END;
 END IF;
 IF p_fail THEN RAISE SQLSTATE 'P0972' USING MESSAGE='fixture audit rollback'; END IF;
 INSERT INTO cs_v0104_fixture.audit VALUES(p_id,next_rev,who,p_action,next_v);
 RETURN result;
END;
$$;
-- Private lookup: runtime release comes only from the fixture manifest.
CREATE FUNCTION cs_v0104_fixture.lookup_internal(p_session text,p_topic text,p_lang text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE ar cs_v0104_fixture.article%ROWTYPE; vv cs_v0104_fixture.version%ROWTYPE; src cs_v0104_fixture.source%ROWTYPE; man cs_v0104_fixture.manifest%ROWTYPE;
BEGIN
 IF cs_v0104_fixture.identity(p_session,ARRAY['member']) IS NULL OR p_lang IS NULL OR p_lang NOT IN ('en','zh','my') THEN RETURN NULL; END IF;
 SELECT * INTO man FROM cs_v0104_fixture.manifest WHERE id=1 FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO ar FROM cs_v0104_fixture.article WHERE topic=p_topic AND NOT deleted AND live IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO vv FROM cs_v0104_fixture.version WHERE article=ar.id AND v=ar.live;
 IF NOT FOUND OR vv.release_id<>man.release_id OR vv.generation<>man.generation OR vv.digest<>cs_v0104_fixture.fingerprint(vv.article,vv.v,vv.author,vv.source_id,vv.release_id,vv.source_sha,vv.generation,vv.body) OR EXISTS(SELECT 1 FROM cs_v0104_fixture.revocation WHERE article=ar.id AND v=ar.live) OR NOT EXISTS(SELECT 1 FROM cs_v0104_fixture.review r WHERE r.article=ar.id AND r.v=ar.live AND r.digest=vv.digest) THEN RETURN NULL; END IF;
 SELECT * INTO src FROM cs_v0104_fixture.source WHERE id=vv.source_id FOR SHARE;
 IF NOT FOUND OR NOT src.active OR src.sha<>vv.source_sha OR src.release_id<>vv.release_id OR EXISTS(SELECT 1 FROM cs_v0104_fixture.retired_hash WHERE sha=src.sha) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('answer',vv.body->>p_lang,'version',vv.v,'source',vv.source_id,'release',vv.release_id,'generation',vv.generation,'revision',ar.revision,'article',ar.id,'digest',vv.digest);
END;
$$;
-- Exclusive manifest lock serializes lifecycle changes against shared admission/lookup locks.
CREATE FUNCTION cs_v0104_fixture.source_control(p_session text,p_action text,p_subject text,p_generation bigint,p_confirm boolean DEFAULT false,p_fail boolean DEFAULT false) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; man cs_v0104_fixture.manifest%ROWTYPE; src cs_v0104_fixture.source%ROWTYPE; g bigint; result text;
BEGIN
 who:=cs_v0104_fixture.identity(p_session,ARRAY['publisher']);
 IF who IS NULL OR p_confirm IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
 SELECT * INTO man FROM cs_v0104_fixture.manifest WHERE id=1 FOR UPDATE;
 IF NOT FOUND OR p_generation IS DISTINCT FROM man.generation THEN RETURN 'conflict'; END IF;
 g:=man.generation;
 IF p_action='activate' THEN
  IF p_subject IS NULL OR p_subject=man.release_id THEN RETURN 'conflict'; END IF;
  IF NOT EXISTS(SELECT 1 FROM cs_v0104_fixture.source s WHERE s.release_id=p_subject AND s.active AND NOT EXISTS(SELECT 1 FROM cs_v0104_fixture.retired_hash x WHERE x.sha=s.sha)) THEN RETURN 'source_unavailable'; END IF;
  g:=g+1;
  UPDATE cs_v0104_fixture.manifest SET release_id=p_subject,generation=g WHERE id=1;
  result:='activated';
 ELSIF p_action='retire' THEN
  SELECT * INTO src FROM cs_v0104_fixture.source WHERE id=p_subject FOR SHARE;
  IF NOT FOUND OR NOT src.active THEN RETURN 'source_unavailable'; END IF;
  INSERT INTO cs_v0104_fixture.retired_hash VALUES(src.sha,src.id,who) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'conflict'; END IF;
  result:='retired';
 ELSE RETURN 'invalid'; END IF;
 INSERT INTO cs_v0104_fixture.source_audit VALUES((SELECT coalesce(max(seq),0)+1 FROM cs_v0104_fixture.source_audit),who,p_action,p_subject,g);
 IF p_fail THEN RAISE SQLSTATE 'P0972' USING MESSAGE='fixture source audit rollback'; END IF;
 RETURN result;
END;
$$;
-- Internal descriptor is not an authorization token. No answer stored in it.
CREATE FUNCTION cs_v0104_fixture.fenced_lookup(p_session text,p_topic text,p_lang text,p_phase text,p_fence jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE x jsonb; f jsonb;
BEGIN
 x:=cs_v0104_fixture.lookup_internal(p_session,p_topic,p_lang);
 IF x IS NULL THEN RETURN NULL; END IF;
 f:=(x-'answer')||jsonb_build_object('session',p_session,'topic',p_topic,'lang',p_lang);
 IF p_phase='prepare' AND p_fence IS NULL THEN RETURN f; END IF;
 IF p_phase='deliver' AND p_fence=f THEN RETURN x-ARRAY['revision','article','digest']; END IF;
 RETURN NULL;
END;
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v0104_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v0104_fixture.actor VALUES('a','author',1,true),('r','reviewer',1,true),('r2','reviewer',1,true),('p','publisher',1,true),('m','member',1,true);
INSERT INTO cs_v0104_fixture.session VALUES('a','a',1,2,true),('a1','a',1,1,true),('r','r',1,2,true),('r2','r2',1,2,true),('p','p',1,2,true),('m','m',1,1,true),('m-alt','m',1,1,true);
INSERT INTO cs_v0104_fixture.source VALUES('s1','demo-r1',repeat('a',64),true),('s2','demo-r2',repeat('b',64),true),('off','demo-r0',repeat('c',64),false),('alias','demo-r1',repeat('a',64),true),('replacement','demo-r1',repeat('d',64),true);
INSERT INTO cs_v0104_fixture.manifest VALUES(1,'demo-r1',1);
DO $test$
DECLARE b jsonb:='{"en":"Demo answer","zh":"示例回答","my":"နမူနာ"}'; f jsonb; f2 jsonb; f3 jsonb;
BEGIN
 IF (cs_v0104_fixture.change('a','create','x',0,p_topic=>'topic',p_source=>'s2',p_body=>b,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 1: wrong release draft denied'; END IF;
 IF (cs_v0104_fixture.change('a','create','x',0,p_topic=>'topic',p_source=>'s1',p_body=>b,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 2: current source saved'; END IF;
 IF (cs_v0104_fixture.change('r','approve','x',1,p_v=>1,p_digest=>(SELECT digest FROM cs_v0104_fixture.version WHERE article='x' AND v=1),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 3: review first version'; END IF;
 IF (cs_v0104_fixture.change('p','publish','x',2,p_v=>1,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 4: publish first version'; END IF;
 f:=cs_v0104_fixture.fenced_lookup('m','topic','en','prepare');
 IF (f IS NOT NULL AND NOT (f?'answer') AND f->>'generation'='1') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 5: descriptor has no answer'; END IF;
 IF (cs_v0104_fixture.fenced_lookup('m','topic','en','deliver',f)->>'answer'='Demo answer') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 6: current delivery'; END IF;
 IF (cs_v0104_fixture.fenced_lookup('m-alt','topic','en','deliver',f) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 7: other session descriptor denied'; END IF;
 IF (cs_v0104_fixture.fenced_lookup('m','topic','zh','deliver',f) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 8: other language descriptor denied'; END IF;
 IF (cs_v0104_fixture.fenced_lookup('m','topic','en','deliver',f||jsonb_build_object('generation',9)) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 9: tampered descriptor denied'; END IF;
 IF (cs_v0104_fixture.source_control('m','activate','demo-r2',1,true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 10: member activation denied'; END IF;
 IF (cs_v0104_fixture.source_control('r','retire','s1',1,true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 11: reviewer retirement denied'; END IF;
 IF (cs_v0104_fixture.source_control('p','activate','demo-r2',1)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 12: unconfirmed activation denied'; END IF;
 IF (cs_v0104_fixture.source_control('p','activate','demo-r2',0,true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 13: stale generation denied'; END IF;
 IF (cs_v0104_fixture.source_control('p','activate','missing',1,true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 14: unknown release denied'; END IF;
 BEGIN
 PERFORM cs_v0104_fixture.source_control('p','activate','demo-r2',1,true,true);
 RAISE EXCEPTION 'expected rollback missing';
 EXCEPTION WHEN SQLSTATE 'P0972' THEN NULL; END;
 IF ((SELECT generation=1 FROM cs_v0104_fixture.manifest) AND cs_v0104_fixture.fenced_lookup('m','topic','en','deliver',f)->>'answer'='Demo answer' AND (SELECT count(*)=0 FROM cs_v0104_fixture.source_audit)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 15: activation rollback preserves answer'; END IF;
 IF (cs_v0104_fixture.source_control('p','activate','demo-r2',1,true)='activated') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 16: activate next release'; END IF;
 IF (cs_v0104_fixture.lookup_internal('m','topic','en') IS NULL AND cs_v0104_fixture.fenced_lookup('m','topic','en','deliver',f) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 17: old answer invalid'; END IF;
 IF (cs_v0104_fixture.change('a','draft','x',3,p_source=>'s2',p_body=>b,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 18: new release draft'; END IF;
 IF (cs_v0104_fixture.change('r','approve','x',4,p_v=>2,p_digest=>(SELECT digest FROM cs_v0104_fixture.version WHERE article='x' AND v=2),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 19: new release review'; END IF;
 IF (cs_v0104_fixture.source_control('p','activate','demo-r1',2,true)='activated') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 20: rollback release increments generation'; END IF;
 IF ((SELECT generation=3 FROM cs_v0104_fixture.manifest) AND cs_v0104_fixture.lookup_internal('m','topic','en') IS NULL AND cs_v0104_fixture.fenced_lookup('m','topic','en','deliver',f) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 21: rollback cannot revive generation one'; END IF;
 IF (cs_v0104_fixture.change('p','publish','x',5,p_v=>2,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 22: old generation review unusable'; END IF;
 IF (cs_v0104_fixture.change('a','restore','x',5,p_v=>1,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 23: old generation restore denied'; END IF;
 IF (cs_v0104_fixture.change('a','draft','x',5,p_source=>'s1',p_body=>b,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 24: fresh generation draft'; END IF;
 IF (cs_v0104_fixture.change('p','publish','x',6,p_v=>3,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 25: fresh generation needs review'; END IF;
 IF (cs_v0104_fixture.change('r','approve','x',6,p_v=>3,p_digest=>(SELECT digest FROM cs_v0104_fixture.version WHERE article='x' AND v=3),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 26: fresh review'; END IF;
 IF (cs_v0104_fixture.change('p','publish','x',7,p_v=>3,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 27: fresh publication'; END IF;
 f2:=cs_v0104_fixture.fenced_lookup('m','topic','en','prepare');
 BEGIN
 PERFORM cs_v0104_fixture.source_control('p','retire','s1',3,true,true);
 RAISE EXCEPTION 'expected rollback missing';
 EXCEPTION WHEN SQLSTATE 'P0972' THEN NULL; END;
 IF (cs_v0104_fixture.fenced_lookup('m','topic','en','deliver',f2)->>'generation'='3' AND (SELECT count(*)=0 FROM cs_v0104_fixture.retired_hash)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 28: retirement rollback preserves live'; END IF;
 IF (cs_v0104_fixture.source_control('p','retire','s1',3,true)='retired') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 29: retire content fingerprint'; END IF;
 IF (cs_v0104_fixture.lookup_internal('m','topic','en') IS NULL AND cs_v0104_fixture.fenced_lookup('m','topic','en','deliver',f2) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 30: retired lookup and pending descriptor denied'; END IF;
 IF (cs_v0104_fixture.change('a','draft','x',8,p_source=>'s1',p_body=>b,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 31: retired source draft denied'; END IF;
 IF (cs_v0104_fixture.change('a','draft','x',8,p_source=>'alias',p_body=>b,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 32: different source id same digest denied'; END IF;
 IF (cs_v0104_fixture.source_control('p','retire','alias',3,true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 33: same hash retirement duplicate'; END IF;
 BEGIN
 UPDATE cs_v0104_fixture.source SET sha=repeat('e',64) WHERE id='s1';
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT sha=repeat('a',64) FROM cs_v0104_fixture.source WHERE id='s1')) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 34: source immutable'; END IF;
 BEGIN
 DELETE FROM cs_v0104_fixture.retired_hash;
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT count(*)=1 FROM cs_v0104_fixture.retired_hash)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 35: retirement immutable'; END IF;
 BEGIN
 UPDATE cs_v0104_fixture.manifest SET generation=1 WHERE id=1;
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT generation=3 FROM cs_v0104_fixture.manifest)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 36: generation monotonic'; END IF;
 BEGIN
 DELETE FROM cs_v0104_fixture.manifest;
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT count(*)=1 FROM cs_v0104_fixture.manifest)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 37: manifest not deletable'; END IF;
 BEGIN
 DELETE FROM cs_v0104_fixture.source_audit;
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT count(*)=3 FROM cs_v0104_fixture.source_audit)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 38: source audit immutable'; END IF;
 IF (cs_v0104_fixture.change('a','draft','x',8,p_source=>'replacement',p_body=>b,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 39: replacement distinct hash draft'; END IF;
 IF (cs_v0104_fixture.change('r','approve','x',9,p_v=>4,p_digest=>(SELECT digest FROM cs_v0104_fixture.version WHERE article='x' AND v=4),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 40: replacement reviewed'; END IF;
 IF (cs_v0104_fixture.change('p','publish','x',10,p_v=>4,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 41: replacement published'; END IF;
 IF (cs_v0104_fixture.fenced_lookup('m','topic','en','deliver',f2) IS NULL AND cs_v0104_fixture.lookup_internal('m','topic','en')->>'source'='replacement') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 42: old fence cannot return replacement'; END IF;
 f3:=cs_v0104_fixture.fenced_lookup('m','topic','en','prepare');
 UPDATE cs_v0104_fixture.actor SET epoch=2 WHERE id='m';
 IF (cs_v0104_fixture.fenced_lookup('m','topic','en','deliver',f3) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 43: old epoch denied'; END IF;
 INSERT INTO cs_v0104_fixture.session VALUES('m-new','m',2,1,true);
 IF (cs_v0104_fixture.fenced_lookup('m-new','topic','en','deliver',f3) IS NULL AND cs_v0104_fixture.lookup_internal('m-new','topic','en')->>'source'='replacement') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 44: new session cannot use old descriptor'; END IF;
 f3:=cs_v0104_fixture.fenced_lookup('m-new','topic','en','prepare');
 IF (cs_v0104_fixture.change('r','revoke','x',11,p_v=>4,p_confirm=>true)='revoked') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 45: review revoke'; END IF;
 IF (cs_v0104_fixture.fenced_lookup('m-new','topic','en','deliver',f3) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 46: review revocation invalidates descriptor'; END IF;
 IF ((SELECT jsonb_agg(jsonb_build_array(action,subject,generation) ORDER BY seq) FROM cs_v0104_fixture.source_audit)='[["activate","demo-r2",2],["activate","demo-r1",3],["retire","s1",3]]'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 47: audit exact successful lifecycle events'; END IF;
 IF ((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v0104_fixture' AND c.relkind='r' AND c.relrowsecurity)=11) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 48: eleven RLS tables'; END IF;
 IF ((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v0104_fixture' AND NOT p.prosecdef)=8) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 49: eight invoker functions'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE has_schema_privilege(r.role_name,'cs_v0104_fixture','USAGE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 50: client schema denied'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v0104_fixture' AND has_function_privilege(r.role_name,p.oid,'EXECUTE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 51: client function execute denied'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v0104_fixture' AND c.relkind='r' AND (has_table_privilege(r.role_name,c.oid,'SELECT') OR has_table_privilege(r.role_name,c.oid,'INSERT') OR has_table_privilege(r.role_name,c.oid,'UPDATE') OR has_table_privilege(r.role_name,c.oid,'DELETE')))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 52: client table access denied'; END IF;
END;
$test$;

-- Additional V0104 rollback-only integrated catalog import. All content synthetic.
-- The fixture owner seeds the immutable trusted catalog registry; clients cannot register catalogs.
CREATE TABLE cs_v0104_fixture.catalog_registry(
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 release_id text NOT NULL, generation bigint NOT NULL CHECK(generation>0),
 raw text NOT NULL CHECK(octet_length(raw) BETWEEN 1 AND 200000),
 CHECK(digest=encode(sha256(convert_to(raw,'UTF8')),'hex'))
);
CREATE TABLE cs_v0104_fixture.import_receipt(
 digest text PRIMARY KEY REFERENCES cs_v0104_fixture.catalog_registry(digest),
 actor text NOT NULL REFERENCES cs_v0104_fixture.actor(id),
 generation bigint NOT NULL, article_count int NOT NULL CHECK(article_count BETWEEN 1 AND 100)
);
ALTER TABLE cs_v0104_fixture.catalog_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v0104_fixture.import_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cs_v0104_fixture.catalog_registry,cs_v0104_fixture.import_receipt FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER catalog_immutable BEFORE UPDATE OR DELETE ON cs_v0104_fixture.catalog_registry FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.immutable();
CREATE TRIGGER receipt_immutable BEFORE UPDATE OR DELETE ON cs_v0104_fixture.import_receipt FOR EACH ROW EXECUTE FUNCTION cs_v0104_fixture.immutable();
CREATE FUNCTION cs_v0104_fixture.import_catalog(p_session text,p_raw text,p_generation bigint,p_confirm boolean DEFAULT false,p_fail boolean DEFAULT false) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; man cs_v0104_fixture.manifest%ROWTYPE; reg cs_v0104_fixture.catalog_registry%ROWTYPE;
 d jsonb; a jsonb; n int; h text; ids text[]:=ARRAY[]::text[]; topics text[]:=ARRAY[]::text[];
 src cs_v0104_fixture.source%ROWTYPE; outcome text;
BEGIN
 who:=cs_v0104_fixture.identity(p_session,ARRAY['author']);
 IF who IS NULL OR p_confirm IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
 IF p_raw IS NULL OR octet_length(p_raw) NOT BETWEEN 1 AND 200000 THEN RETURN 'invalid'; END IF;
 -- Exclusive manifest lock serializes batch import, other imports and source retirement/activation.
 SELECT * INTO man FROM cs_v0104_fixture.manifest WHERE id=1 FOR UPDATE;
 IF NOT FOUND OR p_generation IS DISTINCT FROM man.generation THEN RETURN 'conflict'; END IF;
 h:=encode(sha256(convert_to(p_raw,'UTF8')),'hex');
 SELECT * INTO reg FROM cs_v0104_fixture.catalog_registry WHERE digest=h FOR SHARE;
 IF NOT FOUND OR reg.raw IS DISTINCT FROM p_raw THEN RETURN 'untrusted_catalog'; END IF;
 IF reg.release_id<>man.release_id OR reg.generation<>man.generation THEN RETURN 'source_unavailable'; END IF;
 BEGIN d:=p_raw::jsonb; EXCEPTION WHEN invalid_text_representation THEN RETURN 'invalid'; END;
 IF jsonb_typeof(d) IS DISTINCT FROM 'object' THEN RETURN 'invalid'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(d))<>3 OR d->'mode' IS DISTINCT FROM '"draft-only"'::jsonb OR d->'release' IS DISTINCT FROM to_jsonb(man.release_id) OR jsonb_typeof(d->'articles') IS DISTINCT FROM 'array' THEN RETURN 'invalid'; END IF;
 n:=jsonb_array_length(d->'articles');
 IF n NOT BETWEEN 1 AND 100 THEN RETURN 'invalid'; END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(d->'articles') LOOP
  IF jsonb_typeof(a) IS DISTINCT FROM 'object' THEN RETURN 'invalid'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(a))<>7 OR a->'state' IS DISTINCT FROM '"draft"'::jsonb OR a->'publication_allowed' IS DISTINCT FROM 'false'::jsonb OR a->'review_required' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(a->'id') IS DISTINCT FROM 'string' OR jsonb_typeof(a->'topic') IS DISTINCT FROM 'string' OR jsonb_typeof(a->'source') IS DISTINCT FROM 'string' OR jsonb_typeof(a->'body') IS DISTINCT FROM 'object' THEN RETURN 'invalid'; END IF;
  IF a->>'id' !~ '^[a-z0-9-]{1,40}$' OR a->>'topic' !~ '^[a-z0-9-]{1,40}$' OR a->>'id'=ANY(ids) OR a->>'topic'=ANY(topics) THEN RETURN 'invalid'; END IF;
  ids:=array_append(ids,a->>'id');topics:=array_append(topics,a->>'topic');
  IF (SELECT count(*) FROM jsonb_object_keys(a->'body'))<>3 OR EXISTS(SELECT 1 FROM unnest(ARRAY['en','zh','my']) l(lang) WHERE jsonb_typeof((a->'body')->l.lang) IS DISTINCT FROM 'string' OR length(btrim((a->'body')->>l.lang)) NOT BETWEEN 1 AND 1000) THEN RETURN 'invalid'; END IF;
  SELECT * INTO src FROM cs_v0104_fixture.source WHERE id=a->>'source' FOR SHARE;
  IF NOT FOUND OR NOT src.active OR src.release_id<>man.release_id OR EXISTS(SELECT 1 FROM cs_v0104_fixture.retired_hash WHERE sha=src.sha) THEN RETURN 'source_unavailable'; END IF;
 END LOOP;
 -- An old receipt never bypasses current source eligibility.
 IF EXISTS(SELECT 1 FROM cs_v0104_fixture.import_receipt WHERE digest=h) THEN RETURN 'duplicate'; END IF;
 -- Nested exception block rolls back every article write when any later article conflicts.
 BEGIN
  FOR a IN SELECT value FROM jsonb_array_elements(d->'articles') LOOP
   outcome:=cs_v0104_fixture.change(p_session,'create',a->>'id',0,p_topic=>a->>'topic',p_source=>a->>'source',p_body=>a->'body',p_confirm=>true);
   IF outcome IS DISTINCT FROM 'saved' THEN RAISE SQLSTATE 'P1041' USING MESSAGE='batch conflict'; END IF;
  END LOOP;
  INSERT INTO cs_v0104_fixture.import_receipt VALUES(h,who,man.generation,n);
  IF p_fail THEN RAISE SQLSTATE 'P1042' USING MESSAGE='synthetic batch abort'; END IF;
 EXCEPTION WHEN SQLSTATE 'P1041' THEN RETURN 'batch_conflict';
 END;
 RETURN 'imported';
END;
$$;
REVOKE ALL ON FUNCTION cs_v0104_fixture.import_catalog(text,text,bigint,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
-- Synthetic catalogs only; actual V0100 catalog format is not accepted by this adapter.
DO $integrated$
DECLARE body jsonb:='{"en":"Demo","zh":"示例","my":"နမူနာ"}';
 a jsonb; b jsonb; good text; bad text; collision text; retired text; oldgen text; fence jsonb;
BEGIN
 a:=jsonb_build_object('id','batch-a','topic','batch-topic-a','source','replacement','state','draft','publication_allowed',false,'review_required',true,'body',body);
 b:=a||'{"id":"batch-b","topic":"batch-topic-b"}'::jsonb;
 good:=jsonb_build_object('mode','draft-only','release','demo-r1','articles',jsonb_build_array(a,b))::text;
 bad:=jsonb_build_object('mode','draft-only','release','demo-r1','articles',jsonb_build_array(a||'{"publication_allowed":true}'::jsonb))::text;
 collision:=jsonb_build_object('mode','draft-only','release','demo-r1','articles',jsonb_build_array(a||'{"id":"batch-c","topic":"batch-topic-c"}'::jsonb,b))::text;
 retired:=jsonb_build_object('mode','draft-only','release','demo-r1','articles',jsonb_build_array(a||'{"id":"retired-a","topic":"retired-topic","source":"alias"}'::jsonb))::text;
 oldgen:=good||' ';
 INSERT INTO cs_v0104_fixture.catalog_registry SELECT encode(sha256(convert_to(v.raw,'UTF8')),'hex'),'demo-r1',v.g,v.raw FROM (VALUES(good,3),(bad,3),(collision,3),(retired,3),(oldgen,1)) v(raw,g);
 IF (cs_v0104_fixture.import_catalog('m-new',good,3,true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 1: member import denied'; END IF;
 IF (cs_v0104_fixture.import_catalog('a1',good,3,true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 2: low assurance denied'; END IF;
 IF (cs_v0104_fixture.import_catalog('a',good,3,false)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 3: confirmation required'; END IF;
 IF (cs_v0104_fixture.import_catalog('a',good,2,true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 4: stale generation'; END IF;
 IF (cs_v0104_fixture.import_catalog('a',good||'  ',3,true)='untrusted_catalog') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 5: byte mismatch'; END IF;
 IF (cs_v0104_fixture.import_catalog('a',bad,3,true)='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 6: publication flag denied'; END IF;
 IF (cs_v0104_fixture.import_catalog('a',retired,3,true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 7: retired alias denied'; END IF;
 IF (cs_v0104_fixture.import_catalog('a',oldgen,3,true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 8: old registry generation denied'; END IF;
 BEGIN
 PERFORM cs_v0104_fixture.import_catalog('a',good,3,true,true);
 RAISE EXCEPTION 'expected synthetic abort';
 EXCEPTION WHEN SQLSTATE 'P1042' THEN NULL; END;
 IF (NOT EXISTS(SELECT 1 FROM cs_v0104_fixture.article WHERE id IN ('batch-a','batch-b')) AND NOT EXISTS(SELECT 1 FROM cs_v0104_fixture.import_receipt)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 9: whole batch rollback'; END IF;
 IF (cs_v0104_fixture.import_catalog('a',good,3,true)='imported') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 10: valid batch'; END IF;
 IF ((SELECT count(*)=2 FROM cs_v0104_fixture.article WHERE id IN ('batch-a','batch-b') AND live IS NULL) AND (SELECT count(*)=1 FROM cs_v0104_fixture.import_receipt WHERE article_count=2)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 11: two drafts one receipt'; END IF;
 IF (cs_v0104_fixture.import_catalog('a',good,3,true)='duplicate') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 12: duplicate no-op'; END IF;
 IF (cs_v0104_fixture.import_catalog('a',collision,3,true)='batch_conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 13: second item conflict'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM cs_v0104_fixture.article WHERE id='batch-c') AND (SELECT count(*)=1 FROM cs_v0104_fixture.import_receipt)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 14: conflict rolls back first item'; END IF;
 IF (cs_v0104_fixture.lookup_internal('m-new','batch-topic-a','en') IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 15: imported draft hidden'; END IF;
 IF (cs_v0104_fixture.change('p','publish','batch-a',1,p_v=>1,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 16: no review no publication'; END IF;
 IF (cs_v0104_fixture.change('r','approve','batch-a',1,p_v=>1,p_digest=>(SELECT digest FROM cs_v0104_fixture.version WHERE article='batch-a' AND v=1),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 17: exact imported version review'; END IF;
 IF (cs_v0104_fixture.change('p','publish','batch-a',2,p_v=>1,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 18: synthetic reviewed publication'; END IF;
 fence:=cs_v0104_fixture.fenced_lookup('m-new','batch-topic-a','zh','prepare');
 IF (fence IS NOT NULL AND NOT fence?'answer' AND cs_v0104_fixture.fenced_lookup('m-new','batch-topic-a','zh','deliver',fence)->>'answer'='示例') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 19: fenced synthetic lookup'; END IF;
 IF (cs_v0104_fixture.source_control('p','retire','replacement',3,true)='retired') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 20: retire imported source'; END IF;
 IF (cs_v0104_fixture.fenced_lookup('m-new','batch-topic-a','zh','deliver',fence) IS NULL AND cs_v0104_fixture.import_catalog('a',good,3,true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 21: fence and receipt cannot bypass retirement'; END IF;
 BEGIN DELETE FROM cs_v0104_fixture.import_receipt; RAISE EXCEPTION 'immutable receipt missing'; EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT count(*)=1 FROM cs_v0104_fixture.import_receipt)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 22: receipt immutable'; END IF;
 IF ((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v0104_fixture' AND c.relkind='r' AND c.relrowsecurity)=13) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 23: thirteen RLS tables'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v0104_fixture' AND (p.prosecdef OR has_function_privilege(r.role_name,p.oid,'EXECUTE')))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 24: private invoker functions'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v0104_fixture' AND c.relkind='r' AND (has_table_privilege(r.role_name,c.oid,'SELECT') OR has_table_privilege(r.role_name,c.oid,'INSERT') OR has_table_privilege(r.role_name,c.oid,'UPDATE') OR has_table_privilege(r.role_name,c.oid,'DELETE')))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V104 assertion 25: client table privileges denied'; END IF;
END;
$integrated$;
ROLLBACK;
SELECT to_regnamespace('cs_v0104_fixture') IS NULL AS fixture_schema_removed;
