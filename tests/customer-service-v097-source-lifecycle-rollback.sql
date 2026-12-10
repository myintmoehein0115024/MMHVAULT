-- V0.9.7 rollback-only synthetic release-generation and source retirement fixture.
-- Execute only once in approved isolated Auth-Staging. No production data.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v097_fixture;
REVOKE ALL ON SCHEMA cs_v097_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v097_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN ('author','reviewer','publisher','member')),epoch int NOT NULL,active boolean NOT NULL);
CREATE TABLE cs_v097_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v097_fixture.actor(id),epoch int NOT NULL,aal int NOT NULL CHECK(aal IN (1,2)),active boolean NOT NULL);
CREATE TABLE cs_v097_fixture.source(id text PRIMARY KEY,release_id text NOT NULL,sha text NOT NULL CHECK(sha ~ '^[0-9a-f]{64}$'),active boolean NOT NULL);
CREATE TABLE cs_v097_fixture.article(id text PRIMARY KEY,topic text UNIQUE NOT NULL,revision int NOT NULL,head int NOT NULL,live int,deleted boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v097_fixture.manifest(id int PRIMARY KEY CHECK(id=1),release_id text NOT NULL,generation bigint NOT NULL CHECK(generation>0));
CREATE TABLE cs_v097_fixture.retired_hash(sha text PRIMARY KEY CHECK(sha ~ '^[0-9a-f]{64}$'),source_id text NOT NULL REFERENCES cs_v097_fixture.source(id),actor text NOT NULL REFERENCES cs_v097_fixture.actor(id));
CREATE TABLE cs_v097_fixture.source_audit(seq bigint PRIMARY KEY,actor text NOT NULL REFERENCES cs_v097_fixture.actor(id),action text NOT NULL,subject text NOT NULL,generation bigint NOT NULL);
CREATE TABLE cs_v097_fixture.version(article text REFERENCES cs_v097_fixture.article(id),v int,author text NOT NULL REFERENCES cs_v097_fixture.actor(id),source_id text NOT NULL REFERENCES cs_v097_fixture.source(id),release_id text NOT NULL,source_sha text NOT NULL,generation bigint NOT NULL,body jsonb NOT NULL,digest text NOT NULL,PRIMARY KEY(article,v));
CREATE TABLE cs_v097_fixture.review(article text,v int,reviewer text NOT NULL REFERENCES cs_v097_fixture.actor(id),digest text NOT NULL,PRIMARY KEY(article,v),FOREIGN KEY(article,v) REFERENCES cs_v097_fixture.version(article,v));
CREATE TABLE cs_v097_fixture.revocation(article text,v int,actor text NOT NULL REFERENCES cs_v097_fixture.actor(id),reason text NOT NULL,PRIMARY KEY(article,v),FOREIGN KEY(article,v) REFERENCES cs_v097_fixture.version(article,v));
CREATE TABLE cs_v097_fixture.audit(article text REFERENCES cs_v097_fixture.article(id),revision int,actor text NOT NULL REFERENCES cs_v097_fixture.actor(id),action text NOT NULL,v int NOT NULL,PRIMARY KEY(article,revision));
ALTER TABLE cs_v097_fixture.actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.source ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.article ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.version ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.review ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.revocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.manifest ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.retired_hash ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v097_fixture.source_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v097_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v097_fixture.identity(p_session text,p_roles text[]) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text;
BEGIN
 SELECT a.id INTO who FROM cs_v097_fixture.actor a JOIN cs_v097_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND s.active AND a.active AND s.epoch=a.epoch AND a.role=ANY(p_roles) AND (a.role='member' OR s.aal=2) FOR SHARE OF a,s;
 RETURN who;
END;
$$;
CREATE FUNCTION cs_v097_fixture.fingerprint(p_article text,p_v int,p_author text,p_source text,p_release text,p_sha text,p_generation bigint,p_body jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(p_article,p_v,p_author,p_source,p_release,p_sha,p_generation,p_body)::text,'UTF8')),'hex')
$$;
CREATE FUNCTION cs_v097_fixture.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE SQLSTATE 'P0971' USING MESSAGE='immutable fixture record'; END;
$$;
CREATE TRIGGER version_immutable BEFORE UPDATE OR DELETE ON cs_v097_fixture.version FOR EACH ROW EXECUTE FUNCTION cs_v097_fixture.immutable();
CREATE TRIGGER review_immutable BEFORE UPDATE OR DELETE ON cs_v097_fixture.review FOR EACH ROW EXECUTE FUNCTION cs_v097_fixture.immutable();
CREATE TRIGGER revocation_immutable BEFORE UPDATE OR DELETE ON cs_v097_fixture.revocation FOR EACH ROW EXECUTE FUNCTION cs_v097_fixture.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v097_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v097_fixture.immutable();
CREATE TRIGGER source_immutable BEFORE UPDATE OR DELETE ON cs_v097_fixture.source FOR EACH ROW EXECUTE FUNCTION cs_v097_fixture.immutable();
CREATE TRIGGER retired_hash_immutable BEFORE UPDATE OR DELETE ON cs_v097_fixture.retired_hash FOR EACH ROW EXECUTE FUNCTION cs_v097_fixture.immutable();
CREATE TRIGGER source_audit_immutable BEFORE UPDATE OR DELETE ON cs_v097_fixture.source_audit FOR EACH ROW EXECUTE FUNCTION cs_v097_fixture.immutable();
CREATE FUNCTION cs_v097_fixture.manifest_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE SQLSTATE 'P0971' USING MESSAGE='manifest cannot be deleted'; END IF;
 IF NEW.id<>OLD.id OR NEW.generation<>OLD.generation+1 OR NEW.release_id=OLD.release_id THEN RAISE SQLSTATE 'P0971' USING MESSAGE='manifest generation conflict'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER manifest_guard BEFORE UPDATE OR DELETE ON cs_v097_fixture.manifest FOR EACH ROW EXECUTE FUNCTION cs_v097_fixture.manifest_guard();
-- Trusted fixture operation only. Role checks do not replace actual MFA.
CREATE FUNCTION cs_v097_fixture.change(p_session text,p_action text,p_id text,p_rev int,p_v int DEFAULT NULL,p_topic text DEFAULT NULL,p_source text DEFAULT NULL,p_body jsonb DEFAULT NULL,p_digest text DEFAULT NULL,p_confirm boolean DEFAULT false,p_fail boolean DEFAULT false) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; who_role text; ar cs_v097_fixture.article%ROWTYPE; vv cs_v097_fixture.version%ROWTYPE; rr cs_v097_fixture.review%ROWTYPE; src cs_v097_fixture.source%ROWTYPE;
 man cs_v097_fixture.manifest%ROWTYPE; roles text[]; next_v int; next_rev int; body_value jsonb; source_value text; result text;
BEGIN
 roles:=CASE WHEN p_action IN ('create','draft','restore') THEN ARRAY['author'] WHEN p_action='approve' THEN ARRAY['reviewer'] WHEN p_action IN ('publish','withdraw','delete') THEN ARRAY['publisher'] WHEN p_action='revoke' THEN ARRAY['reviewer','publisher'] ELSE ARRAY[]::text[] END;
 who:=cs_v097_fixture.identity(p_session,roles);
 IF who IS NULL OR p_confirm IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
 SELECT role INTO who_role FROM cs_v097_fixture.actor WHERE id=who;
 SELECT * INTO man FROM cs_v097_fixture.manifest WHERE id=1 FOR SHARE;
 IF NOT FOUND THEN RETURN 'source_unavailable'; END IF;
 IF p_id IS NULL OR p_id !~ '^[a-z0-9-]{1,40}$' OR p_rev IS NULL OR p_rev<0 THEN RETURN 'invalid'; END IF;
 SELECT * INTO ar FROM cs_v097_fixture.article WHERE id=p_id FOR UPDATE;
 IF p_action='create' THEN
  IF FOUND OR p_rev<>0 OR p_topic IS NULL OR p_topic !~ '^[a-z0-9-]{1,40}$' OR EXISTS(SELECT 1 FROM cs_v097_fixture.article WHERE topic=p_topic) THEN RETURN 'conflict'; END IF;
 ELSE
  IF NOT FOUND OR ar.deleted OR ar.revision<>p_rev THEN RETURN 'conflict'; END IF;
 END IF;
 next_rev:=p_rev+1;
 IF p_action IN ('create','draft','restore') THEN
  IF p_action='restore' THEN
   SELECT * INTO vv FROM cs_v097_fixture.version WHERE article=p_id AND v=p_v;
   IF NOT FOUND THEN RETURN 'conflict'; END IF;
   body_value:=vv.body;source_value:=vv.source_id;
  ELSE body_value:=p_body;source_value:=p_source;
  END IF;
  IF jsonb_typeof(body_value) IS DISTINCT FROM 'object' THEN RETURN 'invalid'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(body_value))<>3 OR EXISTS(SELECT 1 FROM unnest(ARRAY['en','zh','my']) AS l(lang) WHERE jsonb_typeof(body_value->l.lang) IS DISTINCT FROM 'string' OR length(btrim(body_value->>l.lang)) NOT BETWEEN 1 AND 1000) THEN RETURN 'invalid'; END IF;
  SELECT * INTO src FROM cs_v097_fixture.source WHERE id=source_value FOR SHARE;
  IF NOT FOUND OR NOT src.active OR src.release_id<>man.release_id OR EXISTS(SELECT 1 FROM cs_v097_fixture.retired_hash WHERE sha=src.sha) THEN RETURN 'source_unavailable'; END IF;
  IF p_action='restore' AND (vv.source_sha<>src.sha OR vv.release_id<>src.release_id OR vv.generation<>man.generation) THEN RETURN 'source_unavailable'; END IF;
  IF p_action='create' THEN
   INSERT INTO cs_v097_fixture.article VALUES(p_id,p_topic,1,1,NULL,false) ON CONFLICT DO NOTHING;
   IF NOT FOUND THEN RETURN 'conflict'; END IF;
   next_v:=1;
  ELSE
   next_v:=ar.head+1;
   UPDATE cs_v097_fixture.article SET head=next_v,revision=next_rev WHERE id=p_id;
  END IF;
  INSERT INTO cs_v097_fixture.version VALUES(p_id,next_v,who,src.id,src.release_id,src.sha,man.generation,body_value,cs_v097_fixture.fingerprint(p_id,next_v,who,src.id,src.release_id,src.sha,man.generation,body_value));
  result:='saved';
 ELSIF p_action IN ('approve','publish','revoke') THEN
  SELECT * INTO vv FROM cs_v097_fixture.version WHERE article=p_id AND v=p_v;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM cs_v097_fixture.revocation WHERE article=p_id AND v=p_v) THEN RETURN 'conflict'; END IF;
  SELECT * INTO rr FROM cs_v097_fixture.review WHERE article=p_id AND v=p_v;
  IF p_action='revoke' THEN
   IF rr.reviewer IS NULL THEN RETURN 'conflict'; END IF;
   IF who_role='reviewer' AND who<>rr.reviewer THEN RETURN 'denied'; END IF;
   INSERT INTO cs_v097_fixture.revocation VALUES(p_id,p_v,who,'revoked');
   UPDATE cs_v097_fixture.article SET live=CASE WHEN live=p_v THEN NULL ELSE live END,revision=next_rev WHERE id=p_id;
   result:='revoked';
  ELSE
   IF ar.head<>p_v OR vv.digest<>cs_v097_fixture.fingerprint(vv.article,vv.v,vv.author,vv.source_id,vv.release_id,vv.source_sha,vv.generation,vv.body) THEN RETURN 'conflict'; END IF;
   SELECT * INTO src FROM cs_v097_fixture.source WHERE id=vv.source_id FOR SHARE;
   IF NOT FOUND OR NOT src.active OR src.sha<>vv.source_sha OR src.release_id<>vv.release_id OR vv.release_id<>man.release_id OR vv.generation<>man.generation OR EXISTS(SELECT 1 FROM cs_v097_fixture.retired_hash WHERE sha=src.sha) THEN RETURN 'source_unavailable'; END IF;
   IF p_action='approve' THEN
    IF rr.reviewer IS NOT NULL OR who=vv.author OR p_digest IS DISTINCT FROM vv.digest THEN RETURN 'conflict'; END IF;
    INSERT INTO cs_v097_fixture.review VALUES(p_id,p_v,who,vv.digest);result:='approved';
   ELSE
    IF ar.live IS NOT DISTINCT FROM p_v OR rr.reviewer IS NULL OR rr.digest<>vv.digest OR who IN (vv.author,rr.reviewer) THEN RETURN 'conflict'; END IF;
    UPDATE cs_v097_fixture.article SET live=p_v WHERE id=p_id;result:='published';
   END IF;
   UPDATE cs_v097_fixture.article SET revision=next_rev WHERE id=p_id;
  END IF;
  next_v:=p_v;
 ELSE
  IF p_action='withdraw' AND ar.live IS NULL THEN RETURN 'conflict'; END IF;
  IF ar.live IS NOT NULL THEN INSERT INTO cs_v097_fixture.revocation VALUES(p_id,ar.live,who,p_action) ON CONFLICT DO NOTHING; END IF;
  UPDATE cs_v097_fixture.article SET live=NULL,deleted=(p_action='delete'),revision=next_rev WHERE id=p_id;
  next_v:=coalesce(ar.live,ar.head);result:=CASE WHEN p_action='delete' THEN 'deleted' ELSE 'withdrawn' END;
 END IF;
 IF p_fail THEN RAISE SQLSTATE 'P0972' USING MESSAGE='fixture audit rollback'; END IF;
 INSERT INTO cs_v097_fixture.audit VALUES(p_id,next_rev,who,p_action,next_v);
 RETURN result;
END;
$$;
-- Private lookup: runtime release comes only from the fixture manifest.
CREATE FUNCTION cs_v097_fixture.lookup_internal(p_session text,p_topic text,p_lang text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE ar cs_v097_fixture.article%ROWTYPE; vv cs_v097_fixture.version%ROWTYPE; src cs_v097_fixture.source%ROWTYPE; man cs_v097_fixture.manifest%ROWTYPE;
BEGIN
 IF cs_v097_fixture.identity(p_session,ARRAY['member']) IS NULL OR p_lang IS NULL OR p_lang NOT IN ('en','zh','my') THEN RETURN NULL; END IF;
 SELECT * INTO man FROM cs_v097_fixture.manifest WHERE id=1 FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO ar FROM cs_v097_fixture.article WHERE topic=p_topic AND NOT deleted AND live IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO vv FROM cs_v097_fixture.version WHERE article=ar.id AND v=ar.live;
 IF NOT FOUND OR vv.release_id<>man.release_id OR vv.generation<>man.generation OR vv.digest<>cs_v097_fixture.fingerprint(vv.article,vv.v,vv.author,vv.source_id,vv.release_id,vv.source_sha,vv.generation,vv.body) OR EXISTS(SELECT 1 FROM cs_v097_fixture.revocation WHERE article=ar.id AND v=ar.live) OR NOT EXISTS(SELECT 1 FROM cs_v097_fixture.review r WHERE r.article=ar.id AND r.v=ar.live AND r.digest=vv.digest) THEN RETURN NULL; END IF;
 SELECT * INTO src FROM cs_v097_fixture.source WHERE id=vv.source_id FOR SHARE;
 IF NOT FOUND OR NOT src.active OR src.sha<>vv.source_sha OR src.release_id<>vv.release_id OR EXISTS(SELECT 1 FROM cs_v097_fixture.retired_hash WHERE sha=src.sha) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('answer',vv.body->>p_lang,'version',vv.v,'source',vv.source_id,'release',vv.release_id,'generation',vv.generation,'revision',ar.revision,'article',ar.id,'digest',vv.digest);
END;
$$;
-- Exclusive manifest lock serializes lifecycle changes against shared admission/lookup locks.
CREATE FUNCTION cs_v097_fixture.source_control(p_session text,p_action text,p_subject text,p_generation bigint,p_confirm boolean DEFAULT false,p_fail boolean DEFAULT false) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; man cs_v097_fixture.manifest%ROWTYPE; src cs_v097_fixture.source%ROWTYPE; g bigint; result text;
BEGIN
 who:=cs_v097_fixture.identity(p_session,ARRAY['publisher']);
 IF who IS NULL OR p_confirm IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
 SELECT * INTO man FROM cs_v097_fixture.manifest WHERE id=1 FOR UPDATE;
 IF NOT FOUND OR p_generation IS DISTINCT FROM man.generation THEN RETURN 'conflict'; END IF;
 g:=man.generation;
 IF p_action='activate' THEN
  IF p_subject IS NULL OR p_subject=man.release_id THEN RETURN 'conflict'; END IF;
  IF NOT EXISTS(SELECT 1 FROM cs_v097_fixture.source s WHERE s.release_id=p_subject AND s.active AND NOT EXISTS(SELECT 1 FROM cs_v097_fixture.retired_hash x WHERE x.sha=s.sha)) THEN RETURN 'source_unavailable'; END IF;
  g:=g+1;
  UPDATE cs_v097_fixture.manifest SET release_id=p_subject,generation=g WHERE id=1;
  result:='activated';
 ELSIF p_action='retire' THEN
  SELECT * INTO src FROM cs_v097_fixture.source WHERE id=p_subject FOR SHARE;
  IF NOT FOUND OR NOT src.active THEN RETURN 'source_unavailable'; END IF;
  INSERT INTO cs_v097_fixture.retired_hash VALUES(src.sha,src.id,who) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'conflict'; END IF;
  result:='retired';
 ELSE RETURN 'invalid'; END IF;
 INSERT INTO cs_v097_fixture.source_audit VALUES((SELECT coalesce(max(seq),0)+1 FROM cs_v097_fixture.source_audit),who,p_action,p_subject,g);
 IF p_fail THEN RAISE SQLSTATE 'P0972' USING MESSAGE='fixture source audit rollback'; END IF;
 RETURN result;
END;
$$;
-- Internal descriptor is not an authorization token. No answer stored in it.
CREATE FUNCTION cs_v097_fixture.fenced_lookup(p_session text,p_topic text,p_lang text,p_phase text,p_fence jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE x jsonb; f jsonb;
BEGIN
 x:=cs_v097_fixture.lookup_internal(p_session,p_topic,p_lang);
 IF x IS NULL THEN RETURN NULL; END IF;
 f:=(x-'answer')||jsonb_build_object('session',p_session,'topic',p_topic,'lang',p_lang);
 IF p_phase='prepare' AND p_fence IS NULL THEN RETURN f; END IF;
 IF p_phase='deliver' AND p_fence=f THEN RETURN x-ARRAY['revision','article','digest']; END IF;
 RETURN NULL;
END;
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v097_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v097_fixture.actor VALUES('a','author',1,true),('r','reviewer',1,true),('r2','reviewer',1,true),('p','publisher',1,true),('m','member',1,true);
INSERT INTO cs_v097_fixture.session VALUES('a','a',1,2,true),('a1','a',1,1,true),('r','r',1,2,true),('r2','r2',1,2,true),('p','p',1,2,true),('m','m',1,1,true),('m-alt','m',1,1,true);
INSERT INTO cs_v097_fixture.source VALUES('s1','demo-r1',repeat('a',64),true),('s2','demo-r2',repeat('b',64),true),('off','demo-r0',repeat('c',64),false),('alias','demo-r1',repeat('a',64),true),('replacement','demo-r1',repeat('d',64),true);
INSERT INTO cs_v097_fixture.manifest VALUES(1,'demo-r1',1);
DO $test$
DECLARE b jsonb:='{"en":"Demo answer","zh":"示例回答","my":"နမူနာ"}'; f jsonb; f2 jsonb; f3 jsonb;
BEGIN
 IF (cs_v097_fixture.change('a','create','x',0,p_topic=>'topic',p_source=>'s2',p_body=>b,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 1: wrong release draft denied'; END IF;
 IF (cs_v097_fixture.change('a','create','x',0,p_topic=>'topic',p_source=>'s1',p_body=>b,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 2: current source saved'; END IF;
 IF (cs_v097_fixture.change('r','approve','x',1,p_v=>1,p_digest=>(SELECT digest FROM cs_v097_fixture.version WHERE article='x' AND v=1),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 3: review first version'; END IF;
 IF (cs_v097_fixture.change('p','publish','x',2,p_v=>1,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 4: publish first version'; END IF;
 f:=cs_v097_fixture.fenced_lookup('m','topic','en','prepare');
 IF (f IS NOT NULL AND NOT (f?'answer') AND f->>'generation'='1') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 5: descriptor has no answer'; END IF;
 IF (cs_v097_fixture.fenced_lookup('m','topic','en','deliver',f)->>'answer'='Demo answer') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 6: current delivery'; END IF;
 IF (cs_v097_fixture.fenced_lookup('m-alt','topic','en','deliver',f) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 7: other session descriptor denied'; END IF;
 IF (cs_v097_fixture.fenced_lookup('m','topic','zh','deliver',f) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 8: other language descriptor denied'; END IF;
 IF (cs_v097_fixture.fenced_lookup('m','topic','en','deliver',f||jsonb_build_object('generation',9)) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 9: tampered descriptor denied'; END IF;
 IF (cs_v097_fixture.source_control('m','activate','demo-r2',1,true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 10: member activation denied'; END IF;
 IF (cs_v097_fixture.source_control('r','retire','s1',1,true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 11: reviewer retirement denied'; END IF;
 IF (cs_v097_fixture.source_control('p','activate','demo-r2',1)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 12: unconfirmed activation denied'; END IF;
 IF (cs_v097_fixture.source_control('p','activate','demo-r2',0,true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 13: stale generation denied'; END IF;
 IF (cs_v097_fixture.source_control('p','activate','missing',1,true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 14: unknown release denied'; END IF;
 BEGIN
 PERFORM cs_v097_fixture.source_control('p','activate','demo-r2',1,true,true);
 RAISE EXCEPTION 'expected rollback missing';
 EXCEPTION WHEN SQLSTATE 'P0972' THEN NULL; END;
 IF ((SELECT generation=1 FROM cs_v097_fixture.manifest) AND cs_v097_fixture.fenced_lookup('m','topic','en','deliver',f)->>'answer'='Demo answer' AND (SELECT count(*)=0 FROM cs_v097_fixture.source_audit)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 15: activation rollback preserves answer'; END IF;
 IF (cs_v097_fixture.source_control('p','activate','demo-r2',1,true)='activated') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 16: activate next release'; END IF;
 IF (cs_v097_fixture.lookup_internal('m','topic','en') IS NULL AND cs_v097_fixture.fenced_lookup('m','topic','en','deliver',f) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 17: old answer invalid'; END IF;
 IF (cs_v097_fixture.change('a','draft','x',3,p_source=>'s2',p_body=>b,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 18: new release draft'; END IF;
 IF (cs_v097_fixture.change('r','approve','x',4,p_v=>2,p_digest=>(SELECT digest FROM cs_v097_fixture.version WHERE article='x' AND v=2),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 19: new release review'; END IF;
 IF (cs_v097_fixture.source_control('p','activate','demo-r1',2,true)='activated') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 20: rollback release increments generation'; END IF;
 IF ((SELECT generation=3 FROM cs_v097_fixture.manifest) AND cs_v097_fixture.lookup_internal('m','topic','en') IS NULL AND cs_v097_fixture.fenced_lookup('m','topic','en','deliver',f) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 21: rollback cannot revive generation one'; END IF;
 IF (cs_v097_fixture.change('p','publish','x',5,p_v=>2,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 22: old generation review unusable'; END IF;
 IF (cs_v097_fixture.change('a','restore','x',5,p_v=>1,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 23: old generation restore denied'; END IF;
 IF (cs_v097_fixture.change('a','draft','x',5,p_source=>'s1',p_body=>b,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 24: fresh generation draft'; END IF;
 IF (cs_v097_fixture.change('p','publish','x',6,p_v=>3,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 25: fresh generation needs review'; END IF;
 IF (cs_v097_fixture.change('r','approve','x',6,p_v=>3,p_digest=>(SELECT digest FROM cs_v097_fixture.version WHERE article='x' AND v=3),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 26: fresh review'; END IF;
 IF (cs_v097_fixture.change('p','publish','x',7,p_v=>3,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 27: fresh publication'; END IF;
 f2:=cs_v097_fixture.fenced_lookup('m','topic','en','prepare');
 BEGIN
 PERFORM cs_v097_fixture.source_control('p','retire','s1',3,true,true);
 RAISE EXCEPTION 'expected rollback missing';
 EXCEPTION WHEN SQLSTATE 'P0972' THEN NULL; END;
 IF (cs_v097_fixture.fenced_lookup('m','topic','en','deliver',f2)->>'generation'='3' AND (SELECT count(*)=0 FROM cs_v097_fixture.retired_hash)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 28: retirement rollback preserves live'; END IF;
 IF (cs_v097_fixture.source_control('p','retire','s1',3,true)='retired') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 29: retire content fingerprint'; END IF;
 IF (cs_v097_fixture.lookup_internal('m','topic','en') IS NULL AND cs_v097_fixture.fenced_lookup('m','topic','en','deliver',f2) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 30: retired lookup and pending descriptor denied'; END IF;
 IF (cs_v097_fixture.change('a','draft','x',8,p_source=>'s1',p_body=>b,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 31: retired source draft denied'; END IF;
 IF (cs_v097_fixture.change('a','draft','x',8,p_source=>'alias',p_body=>b,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 32: different source id same digest denied'; END IF;
 IF (cs_v097_fixture.source_control('p','retire','alias',3,true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 33: same hash retirement duplicate'; END IF;
 BEGIN
 UPDATE cs_v097_fixture.source SET sha=repeat('e',64) WHERE id='s1';
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT sha=repeat('a',64) FROM cs_v097_fixture.source WHERE id='s1')) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 34: source immutable'; END IF;
 BEGIN
 DELETE FROM cs_v097_fixture.retired_hash;
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT count(*)=1 FROM cs_v097_fixture.retired_hash)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 35: retirement immutable'; END IF;
 BEGIN
 UPDATE cs_v097_fixture.manifest SET generation=1 WHERE id=1;
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT generation=3 FROM cs_v097_fixture.manifest)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 36: generation monotonic'; END IF;
 BEGIN
 DELETE FROM cs_v097_fixture.manifest;
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT count(*)=1 FROM cs_v097_fixture.manifest)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 37: manifest not deletable'; END IF;
 BEGIN
 DELETE FROM cs_v097_fixture.source_audit;
 RAISE EXCEPTION 'expected guard missing';
 EXCEPTION WHEN SQLSTATE 'P0971' THEN NULL; END;
 IF ((SELECT count(*)=3 FROM cs_v097_fixture.source_audit)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 38: source audit immutable'; END IF;
 IF (cs_v097_fixture.change('a','draft','x',8,p_source=>'replacement',p_body=>b,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 39: replacement distinct hash draft'; END IF;
 IF (cs_v097_fixture.change('r','approve','x',9,p_v=>4,p_digest=>(SELECT digest FROM cs_v097_fixture.version WHERE article='x' AND v=4),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 40: replacement reviewed'; END IF;
 IF (cs_v097_fixture.change('p','publish','x',10,p_v=>4,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 41: replacement published'; END IF;
 IF (cs_v097_fixture.fenced_lookup('m','topic','en','deliver',f2) IS NULL AND cs_v097_fixture.lookup_internal('m','topic','en')->>'source'='replacement') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 42: old fence cannot return replacement'; END IF;
 f3:=cs_v097_fixture.fenced_lookup('m','topic','en','prepare');
 UPDATE cs_v097_fixture.actor SET epoch=2 WHERE id='m';
 IF (cs_v097_fixture.fenced_lookup('m','topic','en','deliver',f3) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 43: old epoch denied'; END IF;
 INSERT INTO cs_v097_fixture.session VALUES('m-new','m',2,1,true);
 IF (cs_v097_fixture.fenced_lookup('m-new','topic','en','deliver',f3) IS NULL AND cs_v097_fixture.lookup_internal('m-new','topic','en')->>'source'='replacement') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 44: new session cannot use old descriptor'; END IF;
 f3:=cs_v097_fixture.fenced_lookup('m-new','topic','en','prepare');
 IF (cs_v097_fixture.change('r','revoke','x',11,p_v=>4,p_confirm=>true)='revoked') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 45: review revoke'; END IF;
 IF (cs_v097_fixture.fenced_lookup('m-new','topic','en','deliver',f3) IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 46: review revocation invalidates descriptor'; END IF;
 IF ((SELECT jsonb_agg(jsonb_build_array(action,subject,generation) ORDER BY seq) FROM cs_v097_fixture.source_audit)='[["activate","demo-r2",2],["activate","demo-r1",3],["retire","s1",3]]'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 47: audit exact successful lifecycle events'; END IF;
 IF ((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v097_fixture' AND c.relkind='r' AND c.relrowsecurity)=11) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 48: eleven RLS tables'; END IF;
 IF ((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v097_fixture' AND NOT p.prosecdef)=8) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 49: eight invoker functions'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE has_schema_privilege(r.role_name,'cs_v097_fixture','USAGE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 50: client schema denied'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v097_fixture' AND has_function_privilege(r.role_name,p.oid,'EXECUTE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 51: client function execute denied'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v097_fixture' AND c.relkind='r' AND (has_table_privilege(r.role_name,c.oid,'SELECT') OR has_table_privilege(r.role_name,c.oid,'INSERT') OR has_table_privilege(r.role_name,c.oid,'UPDATE') OR has_table_privilege(r.role_name,c.oid,'DELETE')))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V097 assertion 52: client table access denied'; END IF;
END;
$test$;
ROLLBACK;
SELECT to_regnamespace('cs_v097_fixture') IS NULL AS fixture_schema_removed;
