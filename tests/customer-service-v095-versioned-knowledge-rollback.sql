-- V0.9.5 rollback-only synthetic versioned knowledge fixture.
-- Execute only once in approved isolated Auth-Staging. No production data.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v095_fixture;
REVOKE ALL ON SCHEMA cs_v095_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v095_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN ('author','reviewer','publisher','member')),epoch int NOT NULL,active boolean NOT NULL);
CREATE TABLE cs_v095_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v095_fixture.actor(id),epoch int NOT NULL,aal int NOT NULL CHECK(aal IN (1,2)),active boolean NOT NULL);
CREATE TABLE cs_v095_fixture.source(id text PRIMARY KEY,release_id text NOT NULL,sha text NOT NULL CHECK(sha ~ '^[0-9a-f]{64}$'),active boolean NOT NULL);
CREATE TABLE cs_v095_fixture.article(id text PRIMARY KEY,topic text UNIQUE NOT NULL,revision int NOT NULL,head int NOT NULL,live int,deleted boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v095_fixture.version(article text REFERENCES cs_v095_fixture.article(id),v int,author text NOT NULL REFERENCES cs_v095_fixture.actor(id),source_id text NOT NULL REFERENCES cs_v095_fixture.source(id),release_id text NOT NULL,source_sha text NOT NULL,body jsonb NOT NULL,digest text NOT NULL,PRIMARY KEY(article,v));
CREATE TABLE cs_v095_fixture.review(article text,v int,reviewer text NOT NULL REFERENCES cs_v095_fixture.actor(id),digest text NOT NULL,PRIMARY KEY(article,v),FOREIGN KEY(article,v) REFERENCES cs_v095_fixture.version(article,v));
CREATE TABLE cs_v095_fixture.revocation(article text,v int,actor text NOT NULL REFERENCES cs_v095_fixture.actor(id),reason text NOT NULL,PRIMARY KEY(article,v),FOREIGN KEY(article,v) REFERENCES cs_v095_fixture.version(article,v));
CREATE TABLE cs_v095_fixture.audit(article text REFERENCES cs_v095_fixture.article(id),revision int,actor text NOT NULL REFERENCES cs_v095_fixture.actor(id),action text NOT NULL,v int NOT NULL,PRIMARY KEY(article,revision));
ALTER TABLE cs_v095_fixture.actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v095_fixture.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v095_fixture.source ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v095_fixture.article ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v095_fixture.version ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v095_fixture.review ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v095_fixture.revocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v095_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v095_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v095_fixture.identity(p_session text,p_roles text[]) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text;
BEGIN
 SELECT a.id INTO who FROM cs_v095_fixture.actor a JOIN cs_v095_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND s.active AND a.active AND s.epoch=a.epoch AND a.role=ANY(p_roles) AND (a.role='member' OR s.aal=2) FOR SHARE OF a,s;
 RETURN who;
END;
$$;
CREATE FUNCTION cs_v095_fixture.fingerprint(p_article text,p_v int,p_author text,p_source text,p_release text,p_sha text,p_body jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(p_article,p_v,p_author,p_source,p_release,p_sha,p_body)::text,'UTF8')),'hex')
$$;
CREATE FUNCTION cs_v095_fixture.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE SQLSTATE 'P0951' USING MESSAGE='immutable fixture record'; END;
$$;
CREATE TRIGGER version_immutable BEFORE UPDATE OR DELETE ON cs_v095_fixture.version FOR EACH ROW EXECUTE FUNCTION cs_v095_fixture.immutable();
CREATE TRIGGER review_immutable BEFORE UPDATE OR DELETE ON cs_v095_fixture.review FOR EACH ROW EXECUTE FUNCTION cs_v095_fixture.immutable();
CREATE TRIGGER revocation_immutable BEFORE UPDATE OR DELETE ON cs_v095_fixture.revocation FOR EACH ROW EXECUTE FUNCTION cs_v095_fixture.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v095_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v095_fixture.immutable();
-- Trusted fixture operation only. Role checks do not replace actual MFA.
CREATE FUNCTION cs_v095_fixture.change(p_session text,p_action text,p_id text,p_rev int,p_v int DEFAULT NULL,p_topic text DEFAULT NULL,p_source text DEFAULT NULL,p_body jsonb DEFAULT NULL,p_digest text DEFAULT NULL,p_confirm boolean DEFAULT false,p_fail boolean DEFAULT false) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; who_role text; ar cs_v095_fixture.article%ROWTYPE; vv cs_v095_fixture.version%ROWTYPE; rr cs_v095_fixture.review%ROWTYPE; src cs_v095_fixture.source%ROWTYPE;
 roles text[]; next_v int; next_rev int; body_value jsonb; source_value text; result text;
BEGIN
 roles:=CASE WHEN p_action IN ('create','draft','restore') THEN ARRAY['author'] WHEN p_action='approve' THEN ARRAY['reviewer'] WHEN p_action IN ('publish','withdraw','delete') THEN ARRAY['publisher'] WHEN p_action='revoke' THEN ARRAY['reviewer','publisher'] ELSE ARRAY[]::text[] END;
 who:=cs_v095_fixture.identity(p_session,roles);
 IF who IS NULL OR p_confirm IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
 SELECT role INTO who_role FROM cs_v095_fixture.actor WHERE id=who;
 IF p_id IS NULL OR p_id !~ '^[a-z0-9-]{1,40}$' OR p_rev IS NULL OR p_rev<0 THEN RETURN 'invalid'; END IF;
 SELECT * INTO ar FROM cs_v095_fixture.article WHERE id=p_id FOR UPDATE;
 IF p_action='create' THEN
  IF FOUND OR p_rev<>0 OR p_topic IS NULL OR p_topic !~ '^[a-z0-9-]{1,40}$' OR EXISTS(SELECT 1 FROM cs_v095_fixture.article WHERE topic=p_topic) THEN RETURN 'conflict'; END IF;
 ELSE
  IF NOT FOUND OR ar.deleted OR ar.revision<>p_rev THEN RETURN 'conflict'; END IF;
 END IF;
 next_rev:=p_rev+1;
 IF p_action IN ('create','draft','restore') THEN
  IF p_action='restore' THEN
   SELECT * INTO vv FROM cs_v095_fixture.version WHERE article=p_id AND v=p_v;
   IF NOT FOUND THEN RETURN 'conflict'; END IF;
   body_value:=vv.body;source_value:=vv.source_id;
  ELSE body_value:=p_body;source_value:=p_source;
  END IF;
  IF jsonb_typeof(body_value) IS DISTINCT FROM 'object' THEN RETURN 'invalid'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(body_value))<>3 OR EXISTS(SELECT 1 FROM unnest(ARRAY['en','zh','my']) AS l(lang) WHERE jsonb_typeof(body_value->l.lang) IS DISTINCT FROM 'string' OR length(btrim(body_value->>l.lang)) NOT BETWEEN 1 AND 1000) THEN RETURN 'invalid'; END IF;
  SELECT * INTO src FROM cs_v095_fixture.source WHERE id=source_value FOR SHARE;
  IF NOT FOUND OR NOT src.active THEN RETURN 'source_unavailable'; END IF;
  IF p_action='restore' AND (vv.source_sha<>src.sha OR vv.release_id<>src.release_id) THEN RETURN 'source_unavailable'; END IF;
  IF p_action='create' THEN
   INSERT INTO cs_v095_fixture.article VALUES(p_id,p_topic,1,1,NULL,false) ON CONFLICT DO NOTHING;
   IF NOT FOUND THEN RETURN 'conflict'; END IF;
   next_v:=1;
  ELSE
   next_v:=ar.head+1;
   UPDATE cs_v095_fixture.article SET head=next_v,revision=next_rev WHERE id=p_id;
  END IF;
  INSERT INTO cs_v095_fixture.version VALUES(p_id,next_v,who,src.id,src.release_id,src.sha,body_value,cs_v095_fixture.fingerprint(p_id,next_v,who,src.id,src.release_id,src.sha,body_value));
  result:='saved';
 ELSIF p_action IN ('approve','publish','revoke') THEN
  SELECT * INTO vv FROM cs_v095_fixture.version WHERE article=p_id AND v=p_v;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM cs_v095_fixture.revocation WHERE article=p_id AND v=p_v) THEN RETURN 'conflict'; END IF;
  SELECT * INTO rr FROM cs_v095_fixture.review WHERE article=p_id AND v=p_v;
  IF p_action='revoke' THEN
   IF rr.reviewer IS NULL THEN RETURN 'conflict'; END IF;
   IF who_role='reviewer' AND who<>rr.reviewer THEN RETURN 'denied'; END IF;
   INSERT INTO cs_v095_fixture.revocation VALUES(p_id,p_v,who,'revoked');
   UPDATE cs_v095_fixture.article SET live=CASE WHEN live=p_v THEN NULL ELSE live END,revision=next_rev WHERE id=p_id;
   result:='revoked';
  ELSE
   IF ar.head<>p_v OR vv.digest<>cs_v095_fixture.fingerprint(vv.article,vv.v,vv.author,vv.source_id,vv.release_id,vv.source_sha,vv.body) THEN RETURN 'conflict'; END IF;
   SELECT * INTO src FROM cs_v095_fixture.source WHERE id=vv.source_id FOR SHARE;
   IF NOT FOUND OR NOT src.active OR src.sha<>vv.source_sha OR src.release_id<>vv.release_id THEN RETURN 'source_unavailable'; END IF;
   IF p_action='approve' THEN
    IF rr.reviewer IS NOT NULL OR who=vv.author OR p_digest IS DISTINCT FROM vv.digest THEN RETURN 'conflict'; END IF;
    INSERT INTO cs_v095_fixture.review VALUES(p_id,p_v,who,vv.digest);result:='approved';
   ELSE
    IF ar.live IS NOT DISTINCT FROM p_v OR rr.reviewer IS NULL OR rr.digest<>vv.digest OR who IN (vv.author,rr.reviewer) THEN RETURN 'conflict'; END IF;
    UPDATE cs_v095_fixture.article SET live=p_v WHERE id=p_id;result:='published';
   END IF;
   UPDATE cs_v095_fixture.article SET revision=next_rev WHERE id=p_id;
  END IF;
  next_v:=p_v;
 ELSE
  IF p_action='withdraw' AND ar.live IS NULL THEN RETURN 'conflict'; END IF;
  IF ar.live IS NOT NULL THEN INSERT INTO cs_v095_fixture.revocation VALUES(p_id,ar.live,who,p_action) ON CONFLICT DO NOTHING; END IF;
  UPDATE cs_v095_fixture.article SET live=NULL,deleted=(p_action='delete'),revision=next_rev WHERE id=p_id;
  next_v:=coalesce(ar.live,ar.head);result:=CASE WHEN p_action='delete' THEN 'deleted' ELSE 'withdrawn' END;
 END IF;
 IF p_fail THEN RAISE SQLSTATE 'P0952' USING MESSAGE='fixture audit rollback'; END IF;
 INSERT INTO cs_v095_fixture.audit VALUES(p_id,next_rev,who,p_action,next_v);
 RETURN result;
END;
$$;
-- p_release is a synthetic trusted runtime release selector, not browser-supplied authority.
CREATE FUNCTION cs_v095_fixture.lookup(p_session text,p_topic text,p_lang text,p_release text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE ar cs_v095_fixture.article%ROWTYPE; vv cs_v095_fixture.version%ROWTYPE; src cs_v095_fixture.source%ROWTYPE;
BEGIN
 IF cs_v095_fixture.identity(p_session,ARRAY['member']) IS NULL OR p_lang IS NULL OR p_lang NOT IN ('en','zh','my') OR p_release IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO ar FROM cs_v095_fixture.article WHERE topic=p_topic AND NOT deleted AND live IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO vv FROM cs_v095_fixture.version WHERE article=ar.id AND v=ar.live;
 IF NOT FOUND OR vv.release_id<>p_release OR vv.digest<>cs_v095_fixture.fingerprint(vv.article,vv.v,vv.author,vv.source_id,vv.release_id,vv.source_sha,vv.body) OR EXISTS(SELECT 1 FROM cs_v095_fixture.revocation WHERE article=ar.id AND v=ar.live) OR NOT EXISTS(SELECT 1 FROM cs_v095_fixture.review r WHERE r.article=ar.id AND r.v=ar.live AND r.digest=vv.digest) THEN RETURN NULL; END IF;
 SELECT * INTO src FROM cs_v095_fixture.source WHERE id=vv.source_id FOR SHARE;
 IF NOT FOUND OR NOT src.active OR src.sha<>vv.source_sha OR src.release_id<>vv.release_id THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('answer',vv.body->>p_lang,'version',vv.v,'source',vv.source_id,'release',vv.release_id);
END;
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v095_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v095_fixture.actor VALUES('a','author',1,true),('r','reviewer',1,true),('r2','reviewer',1,true),('p','publisher',1,true),('m','member',1,true);
INSERT INTO cs_v095_fixture.session VALUES('a','a',1,2,true),('a1','a',1,1,true),('r','r',1,2,true),('r2','r2',1,2,true),('p','p',1,2,true),('m','m',1,1,true);
INSERT INTO cs_v095_fixture.source VALUES('s1','demo-r1',repeat('a',64),true),('s2','demo-r2',repeat('b',64),true),('off','demo-r0',repeat('c',64),false);
DO $test$
DECLARE b jsonb:='{"en":"Demo one","zh":"示例一","my":"နမူနာ"}'; b2 jsonb:='{"en":"Demo two","zh":"示例二","my":"နမူနာ ၂"}';
BEGIN
 IF (cs_v095_fixture.change('m','create','x',0,p_topic=>'topic',p_source=>'s1',p_body=>b,p_confirm=>true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 1: member create denied'; END IF;
 IF (cs_v095_fixture.change('a1','create','x',0,p_topic=>'topic',p_source=>'s1',p_body=>b,p_confirm=>true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 2: aal1 author denied'; END IF;
 IF (cs_v095_fixture.change('a','create','x',0,p_topic=>'topic',p_source=>'off',p_body=>b,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 3: inactive source rejected'; END IF;
 IF (cs_v095_fixture.change('a','create','x',0,p_topic=>'topic',p_source=>'missing',p_body=>b,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 4: unregistered source rejected'; END IF;
 IF (cs_v095_fixture.change('a','create','x',0,p_topic=>'topic',p_source=>'s1',p_body=>'{"en":"one"}'::jsonb,p_confirm=>true)='invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 5: incomplete languages denied'; END IF;
 IF (cs_v095_fixture.change('a','create','x',0,p_topic=>'topic',p_source=>'s1',p_body=>b,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 6: create draft'; END IF;
 IF (cs_v095_fixture.lookup('m','topic','en','demo-r1') IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 7: draft not visible'; END IF;
 IF (cs_v095_fixture.change('a','create','y',0,p_topic=>'topic',p_source=>'s1',p_body=>b,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 8: duplicate topic denied'; END IF;
 IF (cs_v095_fixture.change('a','approve','x',1,p_v=>1,p_digest=>(SELECT digest FROM cs_v095_fixture.version WHERE article='x' AND v=1),p_confirm=>true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 9: author cannot review'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',1,p_v=>1,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 10: publish without review denied'; END IF;
 IF (cs_v095_fixture.change('r','approve','x',1,p_v=>1,p_digest=>'wrong',p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 11: wrong digest denied'; END IF;
 IF (cs_v095_fixture.change('r','approve','x',1,p_v=>1,p_digest=>(SELECT digest FROM cs_v095_fixture.version WHERE article='x' AND v=1),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 12: review exact digest'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',2,p_v=>1)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 13: publish confirmation required'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',1,p_v=>1,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 14: stale publish denied'; END IF;
 IF (cs_v095_fixture.change('r','publish','x',2,p_v=>1,p_confirm=>true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 15: reviewer cannot publish'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',2,p_v=>1,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 16: publish reviewed version'; END IF;
 IF (cs_v095_fixture.lookup('m','topic','en','demo-r1')->>'answer'='Demo one' AND cs_v095_fixture.lookup('m','topic','zh','demo-r1')->>'answer'='示例一' AND cs_v095_fixture.lookup('m','topic','my','demo-r1')->>'answer'='နမူနာ') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 17: three language lookup'; END IF;
 IF (cs_v095_fixture.lookup('m','topic','en','demo-r2') IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 18: wrong release denied'; END IF;
 IF (cs_v095_fixture.lookup('m','topic','fr','demo-r1') IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 19: invalid language denied'; END IF;
 IF (cs_v095_fixture.lookup('r','topic','en','demo-r1') IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 20: nonmember lookup denied'; END IF;
 IF (cs_v095_fixture.change('a','draft','x',3,p_source=>'s2',p_body=>b2,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 21: new draft'; END IF;
 IF (cs_v095_fixture.lookup('m','topic','en','demo-r1')->>'version'='1' AND cs_v095_fixture.lookup('m','topic','en','demo-r2') IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 22: live version stable'; END IF;
 IF (cs_v095_fixture.change('a','draft','x',3,p_source=>'s1',p_body=>b,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 23: stale edit denied'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',4,p_v=>2,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 24: old review not reusable'; END IF;
 IF (cs_v095_fixture.change('r','approve','x',4,p_v=>2,p_digest=>(SELECT digest FROM cs_v095_fixture.version WHERE article='x' AND v=2),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 25: review second version'; END IF;
 IF (cs_v095_fixture.change('r2','revoke','x',5,p_v=>2,p_confirm=>true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 26: other reviewer revoke denied'; END IF;
 BEGIN
 PERFORM cs_v095_fixture.change('p','publish','x',5,p_v=>2,p_confirm=>true,p_fail=>true);
 RAISE EXCEPTION 'expected rollback missing';
 EXCEPTION WHEN SQLSTATE 'P0952' THEN NULL; END;
 IF ((SELECT revision=5 AND live=1 FROM cs_v095_fixture.article WHERE id='x') AND (SELECT count(*)=5 FROM cs_v095_fixture.audit)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 27: publish audit failure atomic'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',5,p_v=>2,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 28: publish second version'; END IF;
 IF (cs_v095_fixture.lookup('m','topic','en','demo-r1') IS NULL AND cs_v095_fixture.lookup('m','topic','en','demo-r2')->>'answer'='Demo two') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 29: current release only'; END IF;
 UPDATE cs_v095_fixture.source SET active=false WHERE id='s2';
 IF (cs_v095_fixture.lookup('m','topic','en','demo-r2') IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 30: retired source hidden immediately'; END IF;
 IF (cs_v095_fixture.change('a','restore','x',6,p_v=>2,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 31: retired source restore denied'; END IF;
 IF (cs_v095_fixture.change('r','revoke','x',6,p_v=>2,p_confirm=>true)='revoked') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 32: revoke retired live version'; END IF;
 IF (cs_v095_fixture.change('r','revoke','x',7,p_v=>2,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 33: duplicate revocation denied'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',7,p_v=>2,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 34: revoked version publish denied'; END IF;
 IF (cs_v095_fixture.change('a','restore','x',7,p_v=>1,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 35: restore old content as new draft'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',8,p_v=>3,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 36: restored version requires review'; END IF;
 IF (cs_v095_fixture.change('r','approve','x',8,p_v=>3,p_digest=>(SELECT digest FROM cs_v095_fixture.version WHERE article='x' AND v=3),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 37: review restored version'; END IF;
 UPDATE cs_v095_fixture.source SET sha=repeat('d',64) WHERE id='s1';
 IF (cs_v095_fixture.change('p','publish','x',9,p_v=>3,p_confirm=>true)='source_unavailable') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 38: changed source fingerprint blocks publish'; END IF;
 UPDATE cs_v095_fixture.source SET sha=repeat('a',64) WHERE id='s1';
 IF (cs_v095_fixture.change('p','publish','x',9,p_v=>3,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 39: matching source publish'; END IF;
 BEGIN
 PERFORM cs_v095_fixture.change('p','withdraw','x',10,p_confirm=>true,p_fail=>true);
 RAISE EXCEPTION 'expected rollback missing';
 EXCEPTION WHEN SQLSTATE 'P0952' THEN NULL; END;
 IF (cs_v095_fixture.lookup('m','topic','en','demo-r1')->>'version'='3' AND NOT EXISTS(SELECT 1 FROM cs_v095_fixture.revocation WHERE article='x' AND v=3)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 40: withdraw failure restores live'; END IF;
 IF (cs_v095_fixture.change('p','withdraw','x',10,p_confirm=>true)='withdrawn') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 41: withdraw live'; END IF;
 IF (cs_v095_fixture.lookup('m','topic','en','demo-r1') IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 42: withdraw hidden'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',11,p_v=>3,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 43: withdrawn approval unusable'; END IF;
 IF (cs_v095_fixture.change('r','approve','x',11,p_v=>3,p_digest=>(SELECT digest FROM cs_v095_fixture.version WHERE article='x' AND v=3),p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 44: withdrawn review cannot repeat'; END IF;
 IF (cs_v095_fixture.change('a','restore','x',11,p_v=>1,p_confirm=>true)='saved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 45: new draft after withdraw'; END IF;
 IF (cs_v095_fixture.change('r','approve','x',12,p_v=>4,p_digest=>(SELECT digest FROM cs_v095_fixture.version WHERE article='x' AND v=4),p_confirm=>true)='approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 46: review new draft'; END IF;
 IF (cs_v095_fixture.change('p','publish','x',13,p_v=>4,p_confirm=>true)='published') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 47: publish new draft'; END IF;
 UPDATE cs_v095_fixture.actor SET epoch=2 WHERE id='p';
 IF (cs_v095_fixture.change('p','delete','x',14,p_confirm=>true)='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 48: stale publisher epoch denied'; END IF;
 INSERT INTO cs_v095_fixture.session VALUES('p2','p',2,2,true);
 IF (cs_v095_fixture.change('p2','delete','x',14,p_confirm=>true)='deleted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 49: new publisher session delete'; END IF;
 IF (cs_v095_fixture.lookup('m','topic','en','demo-r1') IS NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 50: tombstone lookup denied'; END IF;
 IF (cs_v095_fixture.change('a','restore','x',15,p_v=>1,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 51: deleted record restore denied'; END IF;
 IF (cs_v095_fixture.change('a','create','y',0,p_topic=>'topic',p_source=>'s1',p_body=>b,p_confirm=>true)='conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 52: deleted topic remains reserved'; END IF;
 IF ((SELECT count(*) FROM cs_v095_fixture.version)=4) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 53: four immutable content versions retained'; END IF;
 IF ((SELECT count(*) FROM cs_v095_fixture.review)=4) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 54: four approvals retained'; END IF;
 IF ((SELECT count(*) FROM cs_v095_fixture.revocation)=3) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 55: three revocations retained'; END IF;
 IF ((SELECT array_agg(revision ORDER BY revision) FROM cs_v095_fixture.audit)=ARRAY(SELECT generate_series(1,15))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 56: audit revision continuity'; END IF;
 BEGIN
 DELETE FROM cs_v095_fixture.version;
 RAISE EXCEPTION 'immutable guard missing: version';
 EXCEPTION WHEN SQLSTATE 'P0951' THEN NULL; END;
 IF ((SELECT count(*) FROM cs_v095_fixture.version)>0) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 57: version delete rollback retained'; END IF;
 BEGIN
 DELETE FROM cs_v095_fixture.review;
 RAISE EXCEPTION 'immutable guard missing: review';
 EXCEPTION WHEN SQLSTATE 'P0951' THEN NULL; END;
 IF ((SELECT count(*) FROM cs_v095_fixture.review)>0) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 58: review delete rollback retained'; END IF;
 BEGIN
 DELETE FROM cs_v095_fixture.revocation;
 RAISE EXCEPTION 'immutable guard missing: revocation';
 EXCEPTION WHEN SQLSTATE 'P0951' THEN NULL; END;
 IF ((SELECT count(*) FROM cs_v095_fixture.revocation)>0) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 59: revocation delete rollback retained'; END IF;
 BEGIN
 DELETE FROM cs_v095_fixture.audit;
 RAISE EXCEPTION 'immutable guard missing: audit';
 EXCEPTION WHEN SQLSTATE 'P0951' THEN NULL; END;
 IF ((SELECT count(*) FROM cs_v095_fixture.audit)>0) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 60: audit delete rollback retained'; END IF;
 IF ((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v095_fixture' AND c.relkind='r' AND c.relrowsecurity)=8) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 61: eight RLS tables'; END IF;
 IF ((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v095_fixture' AND NOT p.prosecdef)=5) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 62: five invoker functions'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE has_schema_privilege(r.role_name,'cs_v095_fixture','USAGE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 63: client schema denied'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v095_fixture' AND has_function_privilege(r.role_name,p.oid,'EXECUTE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 64: client execute denied'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v095_fixture' AND c.relkind='r' AND (has_table_privilege(r.role_name,c.oid,'SELECT') OR has_table_privilege(r.role_name,c.oid,'INSERT') OR has_table_privilege(r.role_name,c.oid,'UPDATE') OR has_table_privilege(r.role_name,c.oid,'DELETE')))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V095 assertion 65: client table access denied'; END IF;
END;
$test$;
ROLLBACK;
SELECT to_regnamespace('cs_v095_fixture') IS NULL AS fixture_schema_removed;
