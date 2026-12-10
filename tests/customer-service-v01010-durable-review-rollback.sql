-- V0.10.10 CANDIDATE ONLY; no deployment or permanent schema migration.
-- Synthetic data only, run once in separately approved Auth-Staging.
-- In case of an unexpected error, rollback the same session; never retry automatically.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
SET LOCAL idle_in_transaction_session_timeout='60s';
CREATE SCHEMA cs_v01010_fixture;
REVOKE ALL ON SCHEMA cs_v01010_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v01010_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN('author','reviewer','member')),epoch bigint NOT NULL CHECK(epoch>0),active boolean NOT NULL);
CREATE TABLE cs_v01010_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v01010_fixture.actor(id),epoch bigint NOT NULL,aal int NOT NULL CHECK(aal IN(1,2)),active boolean NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE cs_v01010_fixture.manifest(id int PRIMARY KEY CHECK(id=1),release_id text NOT NULL,generation bigint NOT NULL CHECK(generation>0),revision bigint NOT NULL CHECK(revision>=0));
CREATE TABLE cs_v01010_fixture.source(id text PRIMARY KEY,release_id text NOT NULL,fingerprint text NOT NULL UNIQUE CHECK(fingerprint ~ '^[0-9a-f]{64}$'),retired boolean NOT NULL DEFAULT false,UNIQUE(id,release_id,fingerprint));
CREATE TABLE cs_v01010_fixture.article(id text PRIMARY KEY CHECK(id ~ '^[a-z][a-z0-9-]{0,63}$'),category text NOT NULL CHECK(length(btrim(category)) BETWEEN 1 AND 80),author text NOT NULL REFERENCES cs_v01010_fixture.actor(id),source_id text NOT NULL,release_id text NOT NULL,fingerprint text NOT NULL,generation bigint NOT NULL CHECK(generation>0),revision bigint NOT NULL CHECK(revision>0),head int NOT NULL CHECK(head>0),round int NOT NULL CHECK(round>=0),state text NOT NULL CHECK(state IN('draft','in-review','reviewed')),publication_allowed boolean NOT NULL DEFAULT false CHECK(NOT publication_allowed),FOREIGN KEY(source_id,release_id,fingerprint) REFERENCES cs_v01010_fixture.source(id,release_id,fingerprint));
CREATE TABLE cs_v01010_fixture.version(article_id text NOT NULL REFERENCES cs_v01010_fixture.article(id),v int NOT NULL CHECK(v>0),author text NOT NULL REFERENCES cs_v01010_fixture.actor(id),source_id text NOT NULL,release_id text NOT NULL,fingerprint text NOT NULL,generation bigint NOT NULL CHECK(generation>0),body jsonb NOT NULL,digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),PRIMARY KEY(article_id,v),UNIQUE(article_id,v,digest),FOREIGN KEY(source_id,release_id,fingerprint) REFERENCES cs_v01010_fixture.source(id,release_id,fingerprint));
ALTER TABLE cs_v01010_fixture.article ADD CONSTRAINT head_fk FOREIGN KEY(id,head) REFERENCES cs_v01010_fixture.version(article_id,v) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE cs_v01010_fixture.submission(article_id text NOT NULL,round int NOT NULL CHECK(round>0),v int NOT NULL,digest text NOT NULL,submit_revision bigint NOT NULL CHECK(submit_revision>0),author text NOT NULL REFERENCES cs_v01010_fixture.actor(id),PRIMARY KEY(article_id,round),UNIQUE(article_id,round,v,digest,submit_revision),FOREIGN KEY(article_id,v,digest) REFERENCES cs_v01010_fixture.version(article_id,v,digest));
CREATE TABLE cs_v01010_fixture.decision(article_id text NOT NULL,round int NOT NULL,v int NOT NULL,digest text NOT NULL,submit_revision bigint NOT NULL,decision_revision bigint NOT NULL CHECK(decision_revision=submit_revision+1),reviewer text NOT NULL REFERENCES cs_v01010_fixture.actor(id),outcome text NOT NULL CHECK(outcome IN('approved','returned')),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),PRIMARY KEY(article_id,round),FOREIGN KEY(article_id,round,v,digest,submit_revision) REFERENCES cs_v01010_fixture.submission(article_id,round,v,digest,submit_revision));
CREATE TABLE cs_v01010_fixture.receipt(actor text NOT NULL REFERENCES cs_v01010_fixture.actor(id),op text NOT NULL,request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),result jsonb NOT NULL,PRIMARY KEY(actor,op));
CREATE TABLE cs_v01010_fixture.audit(seq bigint PRIMARY KEY CHECK(seq>0),actor text NOT NULL,op text NOT NULL,article_id text NOT NULL,revision bigint NOT NULL,action text NOT NULL CHECK(action IN('create','edit','submit','approve','return')),v int NOT NULL,digest text NOT NULL,UNIQUE(actor,op),UNIQUE(article_id,revision),FOREIGN KEY(actor,op) REFERENCES cs_v01010_fixture.receipt(actor,op),FOREIGN KEY(article_id,v,digest) REFERENCES cs_v01010_fixture.version(article_id,v,digest));
DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['actor','session','manifest','source','article','version','submission','decision','receipt','audit'] LOOP
  EXECUTE format('ALTER TABLE cs_v01010_fixture.%I ENABLE ROW LEVEL SECURITY',t);
 END LOOP;
END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v01010_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v01010_fixture.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE SQLSTATE 'P1012' USING MESSAGE='immutable fixture history'; END$$;
CREATE TRIGGER version_immutable BEFORE UPDATE OR DELETE ON cs_v01010_fixture.version FOR EACH ROW EXECUTE FUNCTION cs_v01010_fixture.immutable();
CREATE TRIGGER submission_immutable BEFORE UPDATE OR DELETE ON cs_v01010_fixture.submission FOR EACH ROW EXECUTE FUNCTION cs_v01010_fixture.immutable();
CREATE TRIGGER decision_immutable BEFORE UPDATE OR DELETE ON cs_v01010_fixture.decision FOR EACH ROW EXECUTE FUNCTION cs_v01010_fixture.immutable();
CREATE TRIGGER receipt_immutable BEFORE UPDATE OR DELETE ON cs_v01010_fixture.receipt FOR EACH ROW EXECUTE FUNCTION cs_v01010_fixture.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v01010_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v01010_fixture.immutable();
CREATE FUNCTION cs_v01010_fixture.source_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE SQLSTATE 'P1012' USING MESSAGE='source cannot be deleted'; END IF;
 IF NEW.id<>OLD.id OR NEW.release_id<>OLD.release_id OR NEW.fingerprint<>OLD.fingerprint OR OLD.retired OR NOT NEW.retired THEN RAISE SQLSTATE 'P1012' USING MESSAGE='source retirement only'; END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER source_guard BEFORE UPDATE OR DELETE ON cs_v01010_fixture.source FOR EACH ROW EXECUTE FUNCTION cs_v01010_fixture.source_guard();
CREATE FUNCTION cs_v01010_fixture.expect(ok boolean,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %',label; END IF; RAISE NOTICE 'PASS: %',label; END$$;
CREATE FUNCTION cs_v01010_fixture.digest(j jsonb) RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(j::text,'UTF8')),'hex')
$$;
CREATE FUNCTION cs_v01010_fixture.valid_body(b jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE l text; x jsonb;
BEGIN
 IF jsonb_typeof(b) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(b))<>3 THEN RETURN false; END IF;
 FOREACH l IN ARRAY ARRAY['en','zh','my'] LOOP
  x:=b->l;
  IF jsonb_typeof(x) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(x))<>2 OR jsonb_typeof(x->'title') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'answer') IS DISTINCT FROM 'string' OR length(btrim(x->>'title')) NOT BETWEEN 1 AND 200 OR length(btrim(x->>'answer')) NOT BETWEEN 1 AND 4000 THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END$$;
-- Private fixture function, no real JWT; all mutation and retirement paths must take manifest lock.
CREATE FUNCTION cs_v01010_fixture.change(p_session text,p_action text,p_id text,p_expected bigint,p_generation bigint,p_op text,p_confirm boolean,p_body jsonb DEFAULT NULL,p_source text DEFAULT NULL,p_category text DEFAULT NULL,p_reason text DEFAULT NULL,p_fail boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; actor_role text; man cs_v01010_fixture.manifest%ROWTYPE; ar cs_v01010_fixture.article%ROWTYPE; src cs_v01010_fixture.source%ROWTYPE; ver cs_v01010_fixture.version%ROWTYPE; sub cs_v01010_fixture.submission%ROWTYPE; rec cs_v01010_fixture.receipt%ROWTYPE; request_hash text; next_hash text; result jsonb; exists_article boolean; writing boolean; reviewing boolean;
BEGIN
 IF p_action IS NULL OR p_action NOT IN('create','edit','submit','approve','return') OR p_id IS NULL OR p_id !~ '^[a-z][a-z0-9-]{0,63}$' OR p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_expected IS NULL OR p_expected<0 OR p_generation IS NULL OR p_generation<1 OR p_confirm IS DISTINCT FROM true OR p_fail IS NULL THEN RETURN '{"status":"invalid"}'; END IF;
 writing:=p_action IN('create','edit'); reviewing:=p_action IN('approve','return');
 IF (writing AND NOT cs_v01010_fixture.valid_body(p_body)) OR (NOT writing AND p_body IS NOT NULL) OR (p_action='create' AND (p_source IS NULL OR p_category IS NULL OR length(btrim(p_category)) NOT BETWEEN 1 AND 80)) OR (p_action<>'create' AND (p_source IS NOT NULL OR p_category IS NOT NULL)) OR (reviewing AND (p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000)) OR (NOT reviewing AND p_reason IS NOT NULL) THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT a.id,a.role INTO who,actor_role FROM cs_v01010_fixture.actor a JOIN cs_v01010_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role=CASE WHEN reviewing THEN 'reviewer' ELSE 'author' END FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01010_fixture.manifest WHERE id=1 FOR UPDATE;
 IF man.generation<>p_generation THEN RETURN '{"status":"generation-conflict"}'; END IF;
 SELECT * INTO ar FROM cs_v01010_fixture.article WHERE id=p_id FOR UPDATE; exists_article:=FOUND;
 IF exists_article THEN
  SELECT * INTO STRICT src FROM cs_v01010_fixture.source WHERE id=ar.source_id FOR SHARE;
  IF src.retired OR src.release_id<>man.release_id OR ar.release_id<>man.release_id OR ar.generation<>man.generation OR src.fingerprint<>ar.fingerprint THEN RETURN '{"status":"source-stale"}'; END IF;
 END IF;
 request_hash:=cs_v01010_fixture.digest(jsonb_build_array(p_action,p_id,p_expected,p_generation,p_body,p_source,p_category,btrim(p_reason)));
 SELECT * INTO rec FROM cs_v01010_fixture.receipt WHERE actor=who AND op=p_op;
 IF FOUND THEN
  IF rec.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
  RETURN rec.result||'{"status":"duplicate"}'::jsonb;
 END IF;
 IF p_action='create' THEN
  IF exists_article OR p_expected<>0 THEN RETURN '{"status":"revision-conflict"}'; END IF;
  SELECT * INTO src FROM cs_v01010_fixture.source WHERE id=p_source FOR SHARE;
  IF NOT FOUND OR src.retired OR src.release_id<>man.release_id THEN RETURN '{"status":"source-stale"}'; END IF;
  INSERT INTO cs_v01010_fixture.article(id,category,author,source_id,release_id,fingerprint,generation,revision,head,round,state) VALUES(p_id,btrim(p_category),who,src.id,src.release_id,src.fingerprint,man.generation,1,1,0,'draft') RETURNING * INTO ar;
 ELSE
  IF NOT exists_article OR ar.revision<>p_expected THEN RETURN '{"status":"revision-conflict"}'; END IF;
  IF NOT reviewing AND ar.author<>who THEN RETURN '{"status":"owner-conflict"}'; END IF;
  IF (NOT reviewing AND ar.state<>'draft') OR (reviewing AND (ar.state<>'in-review' OR ar.author=who)) THEN RETURN '{"status":"state-conflict"}'; END IF;
  SELECT * INTO STRICT ver FROM cs_v01010_fixture.version WHERE article_id=ar.id AND v=ar.head;
  IF ver.digest<>cs_v01010_fixture.digest(jsonb_build_array(ver.article_id,ver.v,ver.author,ver.source_id,ver.release_id,ver.fingerprint,ver.generation,ver.body)) OR ver.source_id<>ar.source_id OR ver.release_id<>ar.release_id OR ver.fingerprint<>ar.fingerprint OR ver.generation<>ar.generation THEN RETURN '{"status":"version-conflict"}'; END IF;
  ar.revision:=ar.revision+1;
  IF p_action='edit' THEN ar.head:=ar.head+1; END IF;
 END IF;
 IF writing THEN
  next_hash:=cs_v01010_fixture.digest(jsonb_build_array(ar.id,ar.head,who,ar.source_id,ar.release_id,ar.fingerprint,ar.generation,p_body));
  INSERT INTO cs_v01010_fixture.version VALUES(ar.id,ar.head,who,ar.source_id,ar.release_id,ar.fingerprint,ar.generation,p_body,next_hash);
 ELSE next_hash:=ver.digest;
 END IF;
 IF p_action='submit' THEN
  ar.round:=ar.round+1; ar.state:='in-review';
  INSERT INTO cs_v01010_fixture.submission VALUES(ar.id,ar.round,ar.head,next_hash,ar.revision,who);
 ELSIF reviewing THEN
  SELECT * INTO sub FROM cs_v01010_fixture.submission WHERE article_id=ar.id AND round=ar.round;
  IF NOT FOUND OR sub.v<>ar.head OR sub.digest<>next_hash OR sub.submit_revision<>ar.revision-1 OR sub.author=who OR EXISTS(SELECT 1 FROM cs_v01010_fixture.decision d WHERE d.article_id=ar.id AND d.round=ar.round) THEN RETURN '{"status":"review-binding"}'; END IF;
  INSERT INTO cs_v01010_fixture.decision VALUES(ar.id,ar.round,ar.head,next_hash,sub.submit_revision,ar.revision,who,CASE WHEN p_action='approve' THEN 'approved' ELSE 'returned' END,btrim(p_reason));
  ar.state:=CASE WHEN p_action='approve' THEN 'reviewed' ELSE 'draft' END;
 END IF;
 UPDATE cs_v01010_fixture.article SET revision=ar.revision,head=ar.head,round=ar.round,state=ar.state WHERE id=ar.id;
 UPDATE cs_v01010_fixture.manifest SET revision=man.revision+1 WHERE id=1;
 result:=jsonb_build_object('status','saved','id',ar.id,'revision',ar.revision,'version',ar.head,'round',ar.round,'state',ar.state,'generation',ar.generation);
 INSERT INTO cs_v01010_fixture.receipt VALUES(who,p_op,request_hash,result);
 IF p_fail THEN RAISE SQLSTATE 'P1011' USING MESSAGE='injected audit failure'; END IF;
 INSERT INTO cs_v01010_fixture.audit VALUES(man.revision+1,who,p_op,ar.id,ar.revision,p_action,ar.head,next_hash);
 RETURN result;
EXCEPTION WHEN SQLSTATE 'P1011' THEN RETURN '{"status":"injected"}';
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v01010_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v01010_fixture.actor VALUES('a','author',1,true),('b','reviewer',1,true),('c','member',1,true),('d','author',1,true);
INSERT INTO cs_v01010_fixture.session VALUES('author','a',1,2,true,clock_timestamp()+interval '1 hour'),('reviewer','b',1,2,true,clock_timestamp()+interval '1 hour'),('member','c',1,2,true,clock_timestamp()+interval '1 hour'),('other','d',1,2,true,clock_timestamp()+interval '1 hour'),('low','a',1,1,true,clock_timestamp()+interval '1 hour'),('expired','a',1,2,true,clock_timestamp()-interval '1 second'),('old','a',0,2,true,clock_timestamp()+interval '1 hour'),('revoked','a',1,2,false,clock_timestamp()+interval '1 hour');
INSERT INTO cs_v01010_fixture.manifest VALUES(1,'demo-release',1,0);
INSERT INTO cs_v01010_fixture.source VALUES('guide','demo-release',repeat('a',64),false);
DO $$DECLARE b jsonb:='{"en":{"title":"Demo","answer":"First"},"zh":{"title":"测试","answer":"模拟"},"my":{"title":"စမ်းသပ်","answer":"စမ်းသပ်ချက်"}}'; b2 jsonb; result jsonb; sid text; role_id text; t text; k int;
BEGIN
 b2:=jsonb_set(b,'{en,answer}','"Second"');
 FOREACH sid IN ARRAY ARRAY['unknown','member','reviewer','low','expired','old','revoked'] LOOP
  PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change(sid,'create','demo',0,1,'create',true,b,'guide','General')->>'status'='denied','identity denial '||sid);
 END LOOP;
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','create','demo',0,1,'create',false,b,'guide','General')->>'status'='invalid','confirmation');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','create','demo',0,1,'create',true,b-'my','guide','General')->>'status'='invalid','missing language');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','create','demo',0,1,'create',true,b,'missing','General')->>'status'='source-stale','unknown source');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','create','demo',0,1,'create',true,b,'guide','General',NULL,true)->>'status'='injected','create failure');
 PERFORM cs_v01010_fixture.expect((SELECT count(*) FROM cs_v01010_fixture.article)=0 AND (SELECT count(*) FROM cs_v01010_fixture.version)=0 AND (SELECT count(*) FROM cs_v01010_fixture.receipt)=0 AND (SELECT count(*) FROM cs_v01010_fixture.audit)=0 AND (SELECT revision FROM cs_v01010_fixture.manifest)=0,'create rollback complete');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','create','demo',0,1,'create',true,b,'guide','General')->>'status'='saved','create');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','create','demo',0,1,'create',true,b,'guide','General')->>'status'='duplicate','create receipt retry');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','create','demo',0,1,'create',true,b,'guide','Changed')->>'status'='receipt-conflict','changed receipt');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('other','edit','demo',1,1,'other',true,b2)->>'status'='owner-conflict','other author denied');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','submit','demo',1,1,'submit',true)->>'state'='in-review','submission round one');
 PERFORM cs_v01010_fixture.expect((SELECT v=1 AND submit_revision=2 FROM cs_v01010_fixture.submission WHERE article_id='demo' AND round=1),'submission bound');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','edit','demo',2,1,'during-review',true,b2)->>'status'='state-conflict','edit during review blocked');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','return','demo',2,1,'self',true,NULL,NULL,NULL,'Reason')->>'status'='denied','self review denied');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('reviewer','return','demo',2,1,'return',true,NULL,NULL,NULL,' ')->>'status'='invalid','review reason required');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('reviewer','return','demo',2,1,'return',true,NULL,NULL,NULL,'Clarify',true)->>'status'='injected','decision failure');
 PERFORM cs_v01010_fixture.expect((SELECT count(*) FROM cs_v01010_fixture.decision)=0 AND (SELECT state='in-review' AND revision=2 FROM cs_v01010_fixture.article WHERE id='demo') AND (SELECT count(*) FROM cs_v01010_fixture.receipt)=2 AND (SELECT count(*) FROM cs_v01010_fixture.audit)=2 AND (SELECT revision FROM cs_v01010_fixture.manifest)=2,'decision rollback complete');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('reviewer','return','demo',2,1,'return',true,NULL,NULL,NULL,'Clarify')->>'state'='draft','return with reason');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('reviewer','return','demo',2,1,'return',true,NULL,NULL,NULL,'Clarify')->>'status'='duplicate','decision retry');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('reviewer','return','demo',2,1,'return',true,NULL,NULL,NULL,'Changed')->>'status'='receipt-conflict','decision reason mismatch');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','edit','demo',3,1,'edit',true,b2)->>'version'='2','edit version two');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','edit','demo',3,1,'stale-edit',true,b)->>'status'='revision-conflict','stale edit');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','submit','demo',4,1,'resubmit',true)->>'round'='2','submit round two');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('reviewer','approve','demo',2,1,'old-review',true,NULL,NULL,NULL,'Old')->>'status'='revision-conflict','stale review');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('reviewer','approve','demo',5,1,'approve',true,NULL,NULL,NULL,'Reviewed')->>'state'='reviewed','approval');
 PERFORM cs_v01010_fixture.expect((SELECT count(*) FROM cs_v01010_fixture.decision)=2 AND (SELECT count(*) FROM cs_v01010_fixture.submission)=2,'both rounds retained');
 PERFORM cs_v01010_fixture.expect((SELECT outcome='returned' AND reason='Clarify' AND v=1 AND submit_revision=2 AND decision_revision=3 FROM cs_v01010_fixture.decision WHERE article_id='demo' AND round=1),'first decision retained');
 PERFORM cs_v01010_fixture.expect((SELECT outcome='approved' AND reason='Reviewed' AND v=2 AND submit_revision=5 AND decision_revision=6 FROM cs_v01010_fixture.decision WHERE article_id='demo' AND round=2),'second decision bound');
 PERFORM cs_v01010_fixture.expect((SELECT body=b FROM cs_v01010_fixture.version WHERE article_id='demo' AND v=1) AND (SELECT body=b2 FROM cs_v01010_fixture.version WHERE article_id='demo' AND v=2),'both immutable content versions');
 PERFORM cs_v01010_fixture.expect((SELECT count(*) FROM cs_v01010_fixture.decision d JOIN cs_v01010_fixture.version v ON v.article_id=d.article_id AND v.v=d.v AND v.digest=d.digest)=2,'decision content digest binding');
 PERFORM cs_v01010_fixture.expect((SELECT NOT publication_allowed FROM cs_v01010_fixture.article WHERE id='demo') AND cs_v01010_fixture.change('reviewer','publish','demo',6,1,'publish',true)->>'status'='invalid','no publication');
 PERFORM cs_v01010_fixture.expect((SELECT count(*) FROM cs_v01010_fixture.receipt)=6 AND (SELECT count(*) FROM cs_v01010_fixture.audit)=6 AND (SELECT revision FROM cs_v01010_fixture.manifest)=6,'atomic audit receipt revision');
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('reviewer','approve','demo',5,1,'approve',true,NULL,NULL,NULL,'Reviewed')->>'status'='duplicate','approval retry');
 FOREACH t IN ARRAY ARRAY['version','submission','decision','receipt','audit'] LOOP
  BEGIN EXECUTE format('DELETE FROM cs_v01010_fixture.%I',t); RAISE EXCEPTION 'missing immutable guard: %',t;
  EXCEPTION WHEN SQLSTATE 'P1012' THEN PERFORM cs_v01010_fixture.expect(true,'immutable history '||t); END;
 END LOOP;
 -- Fixture-only retirement; same lock order as change.
 PERFORM 1 FROM cs_v01010_fixture.manifest WHERE id=1 FOR UPDATE;
 UPDATE cs_v01010_fixture.source SET retired=true WHERE id='guide';
 UPDATE cs_v01010_fixture.manifest SET revision=revision+1 WHERE id=1;
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('reviewer','approve','demo',5,1,'approve',true,NULL,NULL,NULL,'Reviewed')->>'status'='source-stale','retired retry blocked');
 BEGIN UPDATE cs_v01010_fixture.source SET retired=false WHERE id='guide'; RAISE EXCEPTION 'retirement reverted';
 EXCEPTION WHEN SQLSTATE 'P1012' THEN PERFORM cs_v01010_fixture.expect(true,'irreversible retirement'); END;
 PERFORM cs_v01010_fixture.expect((SELECT count(*) FROM cs_v01010_fixture.decision)=2,'retired history preserved');
 UPDATE cs_v01010_fixture.manifest SET generation=2,revision=revision+1 WHERE id=1;
 PERFORM cs_v01010_fixture.expect(cs_v01010_fixture.change('author','create','demo',0,1,'create',true,b,'guide','General')->>'status'='generation-conflict','stale generation');
 FOREACH role_id IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  PERFORM cs_v01010_fixture.expect(NOT has_schema_privilege(role_id,'cs_v01010_fixture','USAGE') AND NOT has_table_privilege(role_id,'cs_v01010_fixture.decision','SELECT') AND NOT has_function_privilege(role_id,'cs_v01010_fixture.change(text,text,text,bigint,bigint,text,boolean,jsonb,text,text,text,boolean)','EXECUTE'),'no fixture access '||role_id);
 END LOOP;
 PERFORM cs_v01010_fixture.expect((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v01010_fixture' AND c.relkind='r' AND c.relrowsecurity)=10,'ten RLS tables');
 -- Force deferred head FK validation before rollback, otherwise rollback alone would skip validation.
 SET CONSTRAINTS ALL IMMEDIATE;
 PERFORM cs_v01010_fixture.expect((SELECT count(*) FROM cs_v01010_fixture.article a JOIN cs_v01010_fixture.version v ON v.article_id=a.id AND v.v=a.head)=1,'head reference valid');
END$$;
ROLLBACK;
SELECT to_regnamespace('cs_v01010_fixture') IS NULL AS fixture_removed;
