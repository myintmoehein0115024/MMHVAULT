-- V0.10.19 READ PATH CANDIDATE ONLY; no deployment or permanent schema migration.
-- Synthetic data only, run once in separately approved Auth-Staging.
-- In case of an unexpected error, rollback the same session; never retry automatically.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
SET LOCAL idle_in_transaction_session_timeout='60s';
CREATE SCHEMA cs_v01023_fixture;
REVOKE ALL ON SCHEMA cs_v01023_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v01023_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN('author','reviewer','member')),epoch bigint NOT NULL CHECK(epoch>0),active boolean NOT NULL);
CREATE TABLE cs_v01023_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v01023_fixture.actor(id),epoch bigint NOT NULL,aal int NOT NULL CHECK(aal IN(1,2)),active boolean NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE cs_v01023_fixture.manifest(id int PRIMARY KEY CHECK(id=1),release_id text NOT NULL,generation bigint NOT NULL CHECK(generation>0),revision bigint NOT NULL CHECK(revision>=0),tick bigint NOT NULL DEFAULT 100 CHECK(tick>=0));
CREATE TABLE cs_v01023_fixture.source(id text PRIMARY KEY,release_id text NOT NULL,fingerprint text NOT NULL UNIQUE CHECK(fingerprint ~ '^[0-9a-f]{64}$'),retired boolean NOT NULL DEFAULT false,UNIQUE(id,release_id,fingerprint));
CREATE TABLE cs_v01023_fixture.article(id text PRIMARY KEY CHECK(id ~ '^[a-z][a-z0-9-]{0,63}$'),category text NOT NULL CHECK(length(btrim(category)) BETWEEN 1 AND 80),author text NOT NULL REFERENCES cs_v01023_fixture.actor(id),source_id text NOT NULL,release_id text NOT NULL,fingerprint text NOT NULL,generation bigint NOT NULL CHECK(generation>0),revision bigint NOT NULL CHECK(revision>0),head int NOT NULL CHECK(head>0),round int NOT NULL CHECK(round>=0),state text NOT NULL CHECK(state IN('draft','in-review','reviewed')),publication_allowed boolean NOT NULL DEFAULT false CHECK(NOT publication_allowed),FOREIGN KEY(source_id,release_id,fingerprint) REFERENCES cs_v01023_fixture.source(id,release_id,fingerprint));
CREATE TABLE cs_v01023_fixture.version(article_id text NOT NULL REFERENCES cs_v01023_fixture.article(id),v int NOT NULL CHECK(v>0),author text NOT NULL REFERENCES cs_v01023_fixture.actor(id),source_id text NOT NULL,release_id text NOT NULL,fingerprint text NOT NULL,generation bigint NOT NULL CHECK(generation>0),body jsonb NOT NULL,digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),PRIMARY KEY(article_id,v),UNIQUE(article_id,v,digest),FOREIGN KEY(source_id,release_id,fingerprint) REFERENCES cs_v01023_fixture.source(id,release_id,fingerprint));
ALTER TABLE cs_v01023_fixture.article ADD CONSTRAINT head_fk FOREIGN KEY(id,head) REFERENCES cs_v01023_fixture.version(article_id,v) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE cs_v01023_fixture.submission(article_id text NOT NULL,round int NOT NULL CHECK(round>0),v int NOT NULL,digest text NOT NULL,submit_revision bigint NOT NULL CHECK(submit_revision>0),author text NOT NULL REFERENCES cs_v01023_fixture.actor(id),PRIMARY KEY(article_id,round),UNIQUE(article_id,round,v,digest,submit_revision),FOREIGN KEY(article_id,v,digest) REFERENCES cs_v01023_fixture.version(article_id,v,digest));
CREATE TABLE cs_v01023_fixture.decision(article_id text NOT NULL,round int NOT NULL,v int NOT NULL,digest text NOT NULL,submit_revision bigint NOT NULL,decision_revision bigint NOT NULL CHECK(decision_revision=submit_revision+1),reviewer text NOT NULL REFERENCES cs_v01023_fixture.actor(id),outcome text NOT NULL CHECK(outcome IN('approved','returned')),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),PRIMARY KEY(article_id,round),FOREIGN KEY(article_id,round,v,digest,submit_revision) REFERENCES cs_v01023_fixture.submission(article_id,round,v,digest,submit_revision));
CREATE TABLE cs_v01023_fixture.admission(actor text NOT NULL REFERENCES cs_v01023_fixture.actor(id),op text NOT NULL CHECK(op ~ '^[a-z][a-z0-9-]{0,63}$'),epoch bigint NOT NULL CHECK(epoch>0),generation bigint,request_digest text,state text NOT NULL CHECK(state IN('pending','committed','closed')),deadline bigint,PRIMARY KEY(actor,op),CHECK((generation IS NOT NULL AND generation>0 AND request_digest IS NOT NULL AND request_digest ~ '^[0-9a-f]{64}$' AND deadline IS NOT NULL) OR (state='closed' AND generation IS NULL AND request_digest IS NULL AND deadline IS NULL)));
CREATE UNIQUE INDEX one_pending_per_actor ON cs_v01023_fixture.admission(actor) WHERE state='pending';
CREATE TABLE cs_v01023_fixture.receipt(actor text NOT NULL REFERENCES cs_v01023_fixture.actor(id),op text NOT NULL,request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),result jsonb NOT NULL,PRIMARY KEY(actor,op));
ALTER TABLE cs_v01023_fixture.receipt ADD CONSTRAINT receipt_admission_fk FOREIGN KEY(actor,op) REFERENCES cs_v01023_fixture.admission(actor,op);
CREATE TABLE cs_v01023_fixture.audit(seq bigint PRIMARY KEY CHECK(seq>0),actor text NOT NULL,op text NOT NULL,article_id text NOT NULL,revision bigint NOT NULL,action text NOT NULL CHECK(action IN('create','edit','submit','approve','return')),v int NOT NULL,digest text NOT NULL,UNIQUE(actor,op),UNIQUE(article_id,revision),FOREIGN KEY(actor,op) REFERENCES cs_v01023_fixture.receipt(actor,op),FOREIGN KEY(article_id,v,digest) REFERENCES cs_v01023_fixture.version(article_id,v,digest));
DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['actor','session','manifest','source','article','version','submission','decision','receipt','audit','admission'] LOOP
  EXECUTE format('ALTER TABLE cs_v01023_fixture.%I ENABLE ROW LEVEL SECURITY',t);
 END LOOP;
END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v01023_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v01023_fixture.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE SQLSTATE 'P1012' USING MESSAGE='immutable fixture history'; END$$;
CREATE TRIGGER version_immutable BEFORE UPDATE OR DELETE ON cs_v01023_fixture.version FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.immutable();
CREATE TRIGGER submission_immutable BEFORE UPDATE OR DELETE ON cs_v01023_fixture.submission FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.immutable();
CREATE TRIGGER decision_immutable BEFORE UPDATE OR DELETE ON cs_v01023_fixture.decision FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.immutable();
CREATE TRIGGER receipt_immutable BEFORE UPDATE OR DELETE ON cs_v01023_fixture.receipt FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v01023_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.immutable();
CREATE FUNCTION cs_v01023_fixture.admission_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE SQLSTATE 'P1012' USING MESSAGE='admission deletion denied'; END IF;
 IF OLD.state<>'pending' OR NEW.state NOT IN('committed','closed') OR ROW(NEW.actor,NEW.op,NEW.epoch,NEW.generation,NEW.request_digest,NEW.deadline) IS DISTINCT FROM ROW(OLD.actor,OLD.op,OLD.epoch,OLD.generation,OLD.request_digest,OLD.deadline) THEN RAISE SQLSTATE 'P1012' USING MESSAGE='admission binding immutable'; END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER admission_guard BEFORE UPDATE OR DELETE ON cs_v01023_fixture.admission FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.admission_guard();
CREATE FUNCTION cs_v01023_fixture.source_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE SQLSTATE 'P1012' USING MESSAGE='source cannot be deleted'; END IF;
 IF NEW.id<>OLD.id OR NEW.release_id<>OLD.release_id OR NEW.fingerprint<>OLD.fingerprint OR OLD.retired OR NOT NEW.retired THEN RAISE SQLSTATE 'P1012' USING MESSAGE='source retirement only'; END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER source_guard BEFORE UPDATE OR DELETE ON cs_v01023_fixture.source FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.source_guard();
CREATE FUNCTION cs_v01023_fixture.expect(ok boolean,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %',label; END IF; RAISE NOTICE 'PASS: %',label; END$$;
CREATE FUNCTION cs_v01023_fixture.digest(j jsonb) RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(j::text,'UTF8')),'hex')
$$;
CREATE FUNCTION cs_v01023_fixture.valid_body(b jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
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
CREATE FUNCTION cs_v01023_fixture.recover(p_session text,p_action text,p_id text,p_expected bigint,p_generation bigint,p_op text,p_confirm boolean,p_body jsonb DEFAULT NULL,p_source text DEFAULT NULL,p_category text DEFAULT NULL,p_reason text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; actor_role text; actor_epoch bigint; ad cs_v01023_fixture.admission%ROWTYPE; man cs_v01023_fixture.manifest%ROWTYPE; ar cs_v01023_fixture.article%ROWTYPE; src cs_v01023_fixture.source%ROWTYPE; ver cs_v01023_fixture.version%ROWTYPE; sub cs_v01023_fixture.submission%ROWTYPE; rec cs_v01023_fixture.receipt%ROWTYPE; request_hash text; next_hash text; result jsonb; exists_article boolean; writing boolean; reviewing boolean;
BEGIN
 IF p_action IS NULL OR p_action NOT IN('create','edit','submit','approve','return') OR p_id IS NULL OR p_id !~ '^[a-z][a-z0-9-]{0,63}$' OR p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_expected IS NULL OR p_expected<0 OR p_generation IS NULL OR p_generation<1 OR p_confirm IS DISTINCT FROM true THEN RETURN '{"status":"invalid"}'; END IF;
 writing:=p_action IN('create','edit'); reviewing:=p_action IN('approve','return');
 IF (writing AND NOT cs_v01023_fixture.valid_body(p_body)) OR (NOT writing AND p_body IS NOT NULL) OR (p_action='create' AND (p_source IS NULL OR p_category IS NULL OR length(btrim(p_category)) NOT BETWEEN 1 AND 80)) OR (p_action<>'create' AND (p_source IS NOT NULL OR p_category IS NOT NULL)) OR (reviewing AND (p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000)) OR (NOT reviewing AND p_reason IS NOT NULL) THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT a.id,a.role,a.epoch INTO who,actor_role,actor_epoch FROM cs_v01023_fixture.actor a JOIN cs_v01023_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role=CASE WHEN reviewing THEN 'reviewer' ELSE 'author' END FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01023_fixture.manifest WHERE id=1 FOR SHARE;
 request_hash:=cs_v01023_fixture.digest(jsonb_build_array(p_action,p_id,p_expected,p_generation,p_body,p_source,p_category,btrim(p_reason)));
 SELECT * INTO ad FROM cs_v01023_fixture.admission x WHERE x.actor=who AND x.op=p_op FOR SHARE;
 IF FOUND AND ad.state='closed' THEN RETURN jsonb_build_object('status','closed','op',p_op); END IF;
 IF ad.op IS NULL THEN RETURN jsonb_build_object('status','not-found'); END IF;
 IF ad.epoch<>actor_epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
 IF ad.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
 IF man.generation<>p_generation THEN RETURN '{"status":"generation-conflict"}'; END IF;
 SELECT * INTO ar FROM cs_v01023_fixture.article WHERE id=p_id FOR SHARE; exists_article:=FOUND;
 IF exists_article THEN
  SELECT * INTO STRICT src FROM cs_v01023_fixture.source WHERE id=ar.source_id FOR SHARE;
  IF src.retired OR src.release_id<>man.release_id OR ar.release_id<>man.release_id OR ar.generation<>man.generation OR src.fingerprint<>ar.fingerprint THEN RETURN '{"status":"source-stale"}'; END IF;
 END IF;
 SELECT * INTO rec FROM cs_v01023_fixture.receipt WHERE actor=who AND op=p_op;
 IF FOUND THEN
  IF rec.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
  RETURN rec.result||'{"status":"duplicate"}'::jsonb;
 END IF;
 RETURN '{"status":"not-found"}';
END$$;
CREATE FUNCTION cs_v01023_fixture.change(p_session text,p_action text,p_id text,p_expected bigint,p_generation bigint,p_op text,p_confirm boolean,p_body jsonb DEFAULT NULL,p_source text DEFAULT NULL,p_category text DEFAULT NULL,p_reason text DEFAULT NULL,p_fail boolean DEFAULT false,p_mode text DEFAULT 'execute') RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; actor_role text; actor_epoch bigint; ad cs_v01023_fixture.admission%ROWTYPE; man cs_v01023_fixture.manifest%ROWTYPE; ar cs_v01023_fixture.article%ROWTYPE; src cs_v01023_fixture.source%ROWTYPE; ver cs_v01023_fixture.version%ROWTYPE; sub cs_v01023_fixture.submission%ROWTYPE; rec cs_v01023_fixture.receipt%ROWTYPE; request_hash text; next_hash text; result jsonb; exists_article boolean; writing boolean; reviewing boolean;
BEGIN
 IF p_action IS NULL OR p_action NOT IN('create','edit','submit','approve','return') OR p_id IS NULL OR p_id !~ '^[a-z][a-z0-9-]{0,63}$' OR p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_expected IS NULL OR p_expected<0 OR p_generation IS NULL OR p_generation<1 OR p_confirm IS DISTINCT FROM true OR p_fail IS NULL OR p_mode IS NULL OR p_mode NOT IN('register','execute') THEN RETURN '{"status":"invalid"}'; END IF;
 writing:=p_action IN('create','edit'); reviewing:=p_action IN('approve','return');
 IF (writing AND NOT cs_v01023_fixture.valid_body(p_body)) OR (NOT writing AND p_body IS NOT NULL) OR (p_action='create' AND (p_source IS NULL OR p_category IS NULL OR length(btrim(p_category)) NOT BETWEEN 1 AND 80)) OR (p_action<>'create' AND (p_source IS NOT NULL OR p_category IS NOT NULL)) OR (reviewing AND (p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000)) OR (NOT reviewing AND p_reason IS NOT NULL) THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT a.id,a.role,a.epoch INTO who,actor_role,actor_epoch FROM cs_v01023_fixture.actor a JOIN cs_v01023_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role=CASE WHEN reviewing THEN 'reviewer' ELSE 'author' END FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01023_fixture.manifest WHERE id=1 FOR UPDATE;
 request_hash:=cs_v01023_fixture.digest(jsonb_build_array(p_action,p_id,p_expected,p_generation,p_body,p_source,p_category,btrim(p_reason)));
 SELECT * INTO ad FROM cs_v01023_fixture.admission x WHERE x.actor=who AND x.op=p_op FOR UPDATE;
 IF FOUND AND ad.state='closed' THEN RETURN jsonb_build_object('status','closed','op',p_op); END IF;
 IF p_mode='register' THEN
  IF ad.op IS NOT NULL THEN
   IF ad.epoch<>actor_epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
   IF ad.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
   RETURN jsonb_build_object('status',CASE WHEN ad.state='pending' AND ad.deadline<=man.tick THEN 'expired' ELSE ad.state END,'op',p_op);
  END IF;
  IF man.generation<>p_generation THEN RETURN '{"status":"generation-conflict"}'; END IF;
  IF EXISTS(SELECT 1 FROM cs_v01023_fixture.admission x WHERE x.actor=who AND x.state='pending') THEN RETURN '{"status":"pending-exists"}'; END IF;
  INSERT INTO cs_v01023_fixture.admission VALUES(who,p_op,actor_epoch,p_generation,request_hash,'pending',man.tick+60);
  IF p_fail THEN RAISE SQLSTATE 'P1011' USING MESSAGE='injected admission failure'; END IF;
  RETURN jsonb_build_object('status','pending','op',p_op);
 END IF;
 IF ad.op IS NULL THEN RETURN jsonb_build_object('status','unregistered'); END IF;
 IF ad.epoch<>actor_epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
 IF ad.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
 IF man.generation<>p_generation THEN RETURN '{"status":"generation-conflict"}'; END IF;
 SELECT * INTO ar FROM cs_v01023_fixture.article WHERE id=p_id FOR UPDATE; exists_article:=FOUND;
 IF exists_article THEN
  SELECT * INTO STRICT src FROM cs_v01023_fixture.source WHERE id=ar.source_id FOR SHARE;
  IF src.retired OR src.release_id<>man.release_id OR ar.release_id<>man.release_id OR ar.generation<>man.generation OR src.fingerprint<>ar.fingerprint THEN RETURN '{"status":"source-stale"}'; END IF;
 END IF;
 SELECT * INTO rec FROM cs_v01023_fixture.receipt WHERE actor=who AND op=p_op;
 IF FOUND THEN
  IF rec.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
  RETURN rec.result||'{"status":"duplicate"}'::jsonb;
 END IF;
 IF ad.state<>'pending' OR ad.deadline<=man.tick THEN RETURN '{"status":"expired"}'; END IF;
 IF p_action='create' THEN
  IF exists_article OR p_expected<>0 THEN RETURN '{"status":"revision-conflict"}'; END IF;
  SELECT * INTO src FROM cs_v01023_fixture.source WHERE id=p_source FOR SHARE;
  IF NOT FOUND OR src.retired OR src.release_id<>man.release_id THEN RETURN '{"status":"source-stale"}'; END IF;
  INSERT INTO cs_v01023_fixture.article(id,category,author,source_id,release_id,fingerprint,generation,revision,head,round,state) VALUES(p_id,btrim(p_category),who,src.id,src.release_id,src.fingerprint,man.generation,1,1,0,'draft') RETURNING * INTO ar;
 ELSE
  IF NOT exists_article OR ar.revision<>p_expected THEN RETURN '{"status":"revision-conflict"}'; END IF;
  IF NOT reviewing AND ar.author<>who THEN RETURN '{"status":"owner-conflict"}'; END IF;
  IF (NOT reviewing AND ar.state<>'draft') OR (reviewing AND (ar.state<>'in-review' OR ar.author=who)) THEN RETURN '{"status":"state-conflict"}'; END IF;
  SELECT * INTO STRICT ver FROM cs_v01023_fixture.version WHERE article_id=ar.id AND v=ar.head;
  IF ver.digest<>cs_v01023_fixture.digest(jsonb_build_array(ver.article_id,ver.v,ver.author,ver.source_id,ver.release_id,ver.fingerprint,ver.generation,ver.body)) OR ver.source_id<>ar.source_id OR ver.release_id<>ar.release_id OR ver.fingerprint<>ar.fingerprint OR ver.generation<>ar.generation THEN RETURN '{"status":"version-conflict"}'; END IF;
  ar.revision:=ar.revision+1;
  IF p_action='edit' THEN ar.head:=ar.head+1; END IF;
 END IF;
 IF writing THEN
  next_hash:=cs_v01023_fixture.digest(jsonb_build_array(ar.id,ar.head,who,ar.source_id,ar.release_id,ar.fingerprint,ar.generation,p_body));
  INSERT INTO cs_v01023_fixture.version VALUES(ar.id,ar.head,who,ar.source_id,ar.release_id,ar.fingerprint,ar.generation,p_body,next_hash);
 ELSE next_hash:=ver.digest;
 END IF;
 IF p_action='submit' THEN
  ar.round:=ar.round+1; ar.state:='in-review';
  INSERT INTO cs_v01023_fixture.submission VALUES(ar.id,ar.round,ar.head,next_hash,ar.revision,who);
 ELSIF reviewing THEN
  SELECT * INTO sub FROM cs_v01023_fixture.submission WHERE article_id=ar.id AND round=ar.round;
  IF NOT FOUND OR sub.v<>ar.head OR sub.digest<>next_hash OR sub.submit_revision<>ar.revision-1 OR sub.author=who OR EXISTS(SELECT 1 FROM cs_v01023_fixture.decision d WHERE d.article_id=ar.id AND d.round=ar.round) THEN RETURN '{"status":"review-binding"}'; END IF;
  INSERT INTO cs_v01023_fixture.decision VALUES(ar.id,ar.round,ar.head,next_hash,sub.submit_revision,ar.revision,who,CASE WHEN p_action='approve' THEN 'approved' ELSE 'returned' END,btrim(p_reason));
  ar.state:=CASE WHEN p_action='approve' THEN 'reviewed' ELSE 'draft' END;
 END IF;
 UPDATE cs_v01023_fixture.article SET revision=ar.revision,head=ar.head,round=ar.round,state=ar.state WHERE id=ar.id;
 UPDATE cs_v01023_fixture.manifest SET revision=man.revision+1 WHERE id=1;
 result:=jsonb_build_object('status','saved','id',ar.id,'revision',ar.revision,'version',ar.head,'round',ar.round,'state',ar.state,'generation',ar.generation);
 UPDATE cs_v01023_fixture.admission x SET state='committed' WHERE x.actor=who AND x.op=p_op;
 INSERT INTO cs_v01023_fixture.receipt VALUES(who,p_op,request_hash,result);
 IF p_fail THEN RAISE SQLSTATE 'P1011' USING MESSAGE='injected audit failure'; END IF;
 INSERT INTO cs_v01023_fixture.audit VALUES(man.revision+1,who,p_op,ar.id,ar.revision,p_action,ar.head,next_hash);
 RETURN result;
EXCEPTION WHEN SQLSTATE 'P1011' THEN RETURN '{"status":"injected"}';
END$$;
CREATE FUNCTION cs_v01023_fixture.status(p_session text,p_op text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; ae bigint; man cs_v01023_fixture.manifest%ROWTYPE; ad cs_v01023_fixture.admission%ROWTYPE;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT a.id,a.epoch INTO who,ae FROM cs_v01023_fixture.actor a JOIN cs_v01023_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role IN('author','reviewer') FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01023_fixture.manifest WHERE id=1 FOR SHARE;
 SELECT * INTO ad FROM cs_v01023_fixture.admission x WHERE x.actor=who AND x.op=p_op FOR SHARE;
 RETURN jsonb_build_object('op',p_op,'status',CASE WHEN ad.state='pending' AND ad.deadline<=man.tick THEN 'expired' ELSE coalesce(ad.state,'unknown') END);
END$$;
CREATE FUNCTION cs_v01023_fixture.operation(p_session text,p_op text,p_close boolean DEFAULT false,p_confirm boolean DEFAULT false,p_fail boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; ae bigint; man cs_v01023_fixture.manifest%ROWTYPE; ad cs_v01023_fixture.admission%ROWTYPE;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_close IS DISTINCT FROM true OR p_fail IS NULL OR p_confirm IS DISTINCT FROM true THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT a.id,a.epoch INTO who,ae FROM cs_v01023_fixture.actor a JOIN cs_v01023_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role IN('author','reviewer') FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01023_fixture.manifest WHERE id=1 FOR UPDATE;
 SELECT * INTO ad FROM cs_v01023_fixture.admission x WHERE x.actor=who AND x.op=p_op FOR UPDATE;
 IF p_close THEN
  IF ad.op IS NULL THEN INSERT INTO cs_v01023_fixture.admission VALUES(who,p_op,ae,NULL,NULL,'closed',NULL); ad.state:='closed';
  ELSIF ad.state='pending' THEN UPDATE cs_v01023_fixture.admission x SET state='closed' WHERE x.actor=who AND x.op=p_op; ad.state:='closed'; END IF;
  IF p_fail THEN RAISE SQLSTATE 'P1011' USING MESSAGE='injected close failure'; END IF;
 END IF;
 RETURN jsonb_build_object('op',p_op,'status',CASE WHEN ad.state='pending' AND ad.deadline<=man.tick THEN 'expired' ELSE coalesce(ad.state,'unknown') END);
EXCEPTION WHEN SQLSTATE 'P1011' THEN RETURN '{"status":"injected"}';
END$$;
CREATE FUNCTION cs_v01023_fixture.list_pending(p_session text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; man cs_v01023_fixture.manifest%ROWTYPE; items jsonb;
BEGIN
 SELECT a.id INTO who FROM cs_v01023_fixture.actor a JOIN cs_v01023_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role IN('author','reviewer') FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01023_fixture.manifest WHERE id=1 FOR SHARE;
 SELECT coalesce(jsonb_agg(jsonb_build_object('op',x.op,'status',CASE WHEN x.deadline<=man.tick THEN 'expired' ELSE 'pending' END)),'[]'::jsonb) INTO items FROM cs_v01023_fixture.admission x WHERE x.actor=who AND x.state='pending';
 RETURN jsonb_build_object('status','ok','pending',items);
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v01023_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v01023_fixture.actor VALUES('a','author',1,true),('b','reviewer',1,true),('c','member',1,true),('d','author',1,true);
INSERT INTO cs_v01023_fixture.session VALUES('author','a',1,2,true,clock_timestamp()+interval '1 hour'),('reviewer','b',1,2,true,clock_timestamp()+interval '1 hour'),('member','c',1,2,true,clock_timestamp()+interval '1 hour'),('other','d',1,2,true,clock_timestamp()+interval '1 hour'),('low','a',1,1,true,clock_timestamp()+interval '1 hour'),('expired','a',1,2,true,clock_timestamp()-interval '1 second'),('old','a',0,2,true,clock_timestamp()+interval '1 hour'),('revoked','a',1,2,false,clock_timestamp()+interval '1 hour');
INSERT INTO cs_v01023_fixture.session VALUES('author2','a',1,2,true,clock_timestamp()+interval '1 hour'),('reviewer2','b',1,2,true,clock_timestamp()+interval '1 hour');
INSERT INTO cs_v01023_fixture.manifest VALUES(1,'demo-release',1,0,100);
INSERT INTO cs_v01023_fixture.source VALUES('guide','demo-release',repeat('a',64),false);
-- V0.10.21 additional private gateway fixture; no exposed API.
CREATE TABLE cs_v01023_fixture.ticket(actor text NOT NULL REFERENCES cs_v01023_fixture.actor(id),nonce text NOT NULL CHECK(nonce ~ '^req-[a-f0-9]{32}$'),epoch bigint NOT NULL,window_id bigint NOT NULL,PRIMARY KEY(actor,nonce));
CREATE TABLE cs_v01023_fixture.issuance(actor text NOT NULL,nonce text NOT NULL,epoch bigint NOT NULL,op text UNIQUE CHECK(op ~ '^op-[a-f0-9]{32}$'),deadline bigint,state text NOT NULL CHECK(state IN('active','closed','committed','rejected')),PRIMARY KEY(actor,nonce),UNIQUE(actor,op),FOREIGN KEY(actor,nonce) REFERENCES cs_v01023_fixture.ticket(actor,nonce),CHECK((state='rejected' AND op IS NULL AND deadline IS NULL) OR (state<>'rejected' AND op IS NOT NULL AND deadline IS NOT NULL)));
CREATE UNIQUE INDEX one_active_issuance ON cs_v01023_fixture.issuance(actor) WHERE state='active';
CREATE TABLE cs_v01023_fixture.quota(actor text NOT NULL REFERENCES cs_v01023_fixture.actor(id),bucket text NOT NULL CHECK(bucket IN('write','read','close')),window_id bigint NOT NULL,count_used int NOT NULL CHECK(count_used BETWEEN 1 AND CASE bucket WHEN 'write' THEN 6 WHEN 'read' THEN 12 ELSE 4 END),PRIMARY KEY(actor,bucket));
CREATE TABLE cs_v01023_fixture.closure_audit(actor text NOT NULL,op text NOT NULL,epoch bigint NOT NULL,tick bigint NOT NULL,PRIMARY KEY(actor,op),FOREIGN KEY(actor,op) REFERENCES cs_v01023_fixture.issuance(actor,op));
ALTER TABLE cs_v01023_fixture.ticket ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v01023_fixture.issuance ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v01023_fixture.quota ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v01023_fixture.closure_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v01023_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER ticket_immutable BEFORE UPDATE OR DELETE ON cs_v01023_fixture.ticket FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.immutable();
CREATE TRIGGER closure_immutable BEFORE UPDATE OR DELETE ON cs_v01023_fixture.closure_audit FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.immutable();
CREATE FUNCTION cs_v01023_fixture.issuance_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE SQLSTATE 'P1012' USING MESSAGE='issuance deletion denied'; END IF;
 IF OLD.state<>'active' OR NEW.state NOT IN('closed','committed') OR ROW(NEW.actor,NEW.nonce,NEW.epoch,NEW.op,NEW.deadline) IS DISTINCT FROM ROW(OLD.actor,OLD.nonce,OLD.epoch,OLD.op,OLD.deadline) THEN RAISE SQLSTATE 'P1012' USING MESSAGE='issuance immutable'; END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER issuance_guard BEFORE UPDATE OR DELETE ON cs_v01023_fixture.issuance FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.issuance_guard();
CREATE FUNCTION cs_v01023_fixture.staff(p_session text) RETURNS cs_v01023_fixture.actor LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE arow cs_v01023_fixture.actor%ROWTYPE;
BEGIN
 SELECT a.* INTO arow FROM cs_v01023_fixture.actor a JOIN cs_v01023_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role IN('author','reviewer') FOR SHARE OF a,s;
 RETURN arow;
END$$;
CREATE FUNCTION cs_v01023_fixture.issue(p_session text,p_nonce text,p_confirm boolean,p_fail boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v01023_fixture.actor%ROWTYPE; m cs_v01023_fixture.manifest%ROWTYPE; t cs_v01023_fixture.ticket%ROWTYPE; i cs_v01023_fixture.issuance%ROWTYPE; new_op text;
BEGIN
 IF p_nonce IS NULL OR p_nonce !~ '^req-[a-f0-9]{32}$' OR p_confirm IS DISTINCT FROM true OR p_fail IS NULL THEN RETURN '{"status":"invalid"}'; END IF;
 a:=cs_v01023_fixture.staff(p_session); IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01023_fixture.manifest WHERE id=1 FOR UPDATE;
 SELECT * INTO t FROM cs_v01023_fixture.ticket z WHERE z.actor=a.id AND z.nonce=p_nonce;
 IF NOT FOUND OR t.epoch<>a.epoch THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO i FROM cs_v01023_fixture.issuance z WHERE z.actor=a.id AND z.nonce=p_nonce;
 IF FOUND THEN
  IF i.epoch<>a.epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
  IF i.state='rejected' THEN RETURN '{"status":"pending-exists"}'; END IF;
  RETURN jsonb_build_object('op',i.op,'status',CASE WHEN i.state='active' AND i.deadline<=m.tick THEN 'expired' WHEN i.state='active' THEN 'issued' ELSE i.state END);
 END IF;
 IF t.window_id<>m.tick/60 THEN RETURN '{"status":"ticket-expired"}'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v01023_fixture.issuance z WHERE z.actor=a.id AND z.state='active') THEN
  INSERT INTO cs_v01023_fixture.issuance VALUES(a.id,p_nonce,a.epoch,NULL,NULL,'rejected');
  RETURN '{"status":"pending-exists"}';
 END IF;
 new_op:='op-'||replace(gen_random_uuid()::text,'-','');
 INSERT INTO cs_v01023_fixture.issuance VALUES(a.id,p_nonce,a.epoch,new_op,m.tick+60,'active');
 IF p_fail THEN RAISE SQLSTATE 'P1021' USING MESSAGE='injected issuance'; END IF;
 RETURN jsonb_build_object('op',new_op,'status','issued');
EXCEPTION WHEN SQLSTATE 'P1021' OR unique_violation THEN RETURN '{"status":"injected"}';
END$$;
CREATE FUNCTION cs_v01023_fixture.charge(p_session text,p_bucket text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v01023_fixture.actor%ROWTYPE; w bigint; cap int; used int;
BEGIN
 IF p_bucket IS NULL OR p_bucket NOT IN('write','read','close') THEN RETURN '{"status":"invalid"}'; END IF;
 a:=cs_v01023_fixture.staff(p_session); IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT m.tick/60 INTO STRICT w FROM cs_v01023_fixture.manifest m WHERE m.id=1 FOR SHARE;
 cap:=CASE p_bucket WHEN 'write' THEN 6 WHEN 'read' THEN 12 ELSE 4 END;
 INSERT INTO cs_v01023_fixture.quota AS q VALUES(a.id,p_bucket,w,1)
 ON CONFLICT(actor,bucket) DO UPDATE SET window_id=EXCLUDED.window_id,count_used=CASE WHEN q.window_id<EXCLUDED.window_id THEN 1 ELSE q.count_used+1 END
 WHERE q.window_id<EXCLUDED.window_id OR (q.window_id=EXCLUDED.window_id AND q.count_used<cap) RETURNING count_used INTO used;
 IF NOT FOUND THEN RETURN '{"status":"limited"}'; END IF;
 RETURN jsonb_build_object('status','allowed','used',used);
END$$;
-- This private wrapper is the only candidate review mutation entry. charge is separate; no real gateway.
CREATE FUNCTION cs_v01023_fixture.issued_change(p_session text,p_action text,p_id text,p_expected bigint,p_generation bigint,p_op text,p_confirm boolean,p_body jsonb DEFAULT NULL,p_source text DEFAULT NULL,p_category text DEFAULT NULL,p_reason text DEFAULT NULL,p_fail boolean DEFAULT false,p_mode text DEFAULT 'execute') RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v01023_fixture.actor%ROWTYPE; m cs_v01023_fixture.manifest%ROWTYPE; i cs_v01023_fixture.issuance%ROWTYPE; res jsonb;
BEGIN
 a:=cs_v01023_fixture.staff(p_session); IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01023_fixture.manifest WHERE id=1 FOR UPDATE;
 SELECT * INTO i FROM cs_v01023_fixture.issuance z WHERE z.actor=a.id AND z.op=p_op FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"status":"unregistered"}'; END IF;
 IF i.state='closed' THEN RETURN '{"status":"closed"}'; END IF;
 IF i.epoch<>a.epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
 IF i.state='active' AND i.deadline<=m.tick THEN RETURN '{"status":"expired"}'; END IF;
 res:=cs_v01023_fixture.change(p_session,p_action,p_id,p_expected,p_generation,p_op,p_confirm,p_body,p_source,p_category,p_reason,p_fail,p_mode);
 IF res->>'status'='saved' THEN UPDATE cs_v01023_fixture.issuance z SET state='committed' WHERE z.actor=a.id AND z.op=p_op; END IF;
 RETURN res;
END$$;
CREATE FUNCTION cs_v01023_fixture.issued_close(p_session text,p_op text,p_confirm boolean,p_fail boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v01023_fixture.actor%ROWTYPE; m cs_v01023_fixture.manifest%ROWTYPE; i cs_v01023_fixture.issuance%ROWTYPE; res jsonb;
BEGIN
 IF p_confirm IS DISTINCT FROM true OR p_fail IS NULL THEN RETURN '{"status":"invalid"}'; END IF;
 a:=cs_v01023_fixture.staff(p_session); IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01023_fixture.manifest WHERE id=1 FOR UPDATE;
 SELECT * INTO i FROM cs_v01023_fixture.issuance z WHERE z.actor=a.id AND z.op=p_op FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"status":"unknown"}'; END IF;
 IF i.state<>'active' THEN RETURN jsonb_build_object('status',i.state,'op',p_op); END IF;
 res:=cs_v01023_fixture.operation(p_session,p_op,true,true,false);
 IF res->>'status'<>'closed' THEN RETURN res; END IF;
 UPDATE cs_v01023_fixture.issuance z SET state='closed' WHERE z.actor=a.id AND z.op=p_op;
 INSERT INTO cs_v01023_fixture.closure_audit VALUES(a.id,p_op,a.epoch,m.tick);
 IF p_fail THEN RAISE SQLSTATE 'P1021' USING MESSAGE='injected closure'; END IF;
 RETURN jsonb_build_object('status','closed','op',p_op);
EXCEPTION WHEN SQLSTATE 'P1021' THEN RETURN '{"status":"injected"}';
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v01023_fixture FROM PUBLIC,anon,authenticated,service_role;
-- V0.10.23 isolated gateway candidate. All legacy functions and new entry remain private.
CREATE TABLE cs_v01023_fixture.preparation(actor text NOT NULL REFERENCES cs_v01023_fixture.actor(id),request_id text NOT NULL CHECK(request_id ~ '^prep-[a-f0-9]{32}$'),epoch bigint NOT NULL,window_id bigint NOT NULL CHECK(window_id>=0),result jsonb NOT NULL,PRIMARY KEY(actor,request_id));
CREATE TABLE cs_v01023_fixture.ticket_cancel(actor text NOT NULL,nonce text NOT NULL,epoch bigint NOT NULL,tick bigint NOT NULL,PRIMARY KEY(actor,nonce),FOREIGN KEY(actor,nonce) REFERENCES cs_v01023_fixture.ticket(actor,nonce));
ALTER TABLE cs_v01023_fixture.preparation ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v01023_fixture.ticket_cancel ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER preparation_immutable BEFORE UPDATE OR DELETE ON cs_v01023_fixture.preparation FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.immutable();
CREATE TRIGGER ticket_cancel_immutable BEFORE UPDATE OR DELETE ON cs_v01023_fixture.ticket_cancel FOR EACH ROW EXECUTE FUNCTION cs_v01023_fixture.immutable();
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v01023_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v01023_fixture.prepare_request(p_session text,p_key text,p_window bigint,p_confirm boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v01023_fixture.actor%ROWTYPE; m cs_v01023_fixture.manifest%ROWTYPE; pr cs_v01023_fixture.preparation%ROWTYPE; nonce_id text; op_id text; res jsonb;
BEGIN
 IF p_key IS NULL OR p_key !~ '^prep-[a-f0-9]{32}$' OR p_window IS NULL OR p_window<0 OR p_confirm IS DISTINCT FROM true THEN RETURN '{"status":"invalid"}'; END IF;
 a:=cs_v01023_fixture.staff(p_session); IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01023_fixture.manifest WHERE id=1 FOR UPDATE;
 SELECT * INTO pr FROM cs_v01023_fixture.preparation z WHERE z.actor=a.id AND z.request_id=p_key;
 IF FOUND THEN
  IF pr.epoch<>a.epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
  IF pr.window_id<>p_window THEN RETURN '{"status":"receipt-conflict"}'; END IF;
  RETURN pr.result;
 END IF;
 IF p_window<>m.tick/60 THEN RETURN '{"status":"ticket-expired"}'; END IF;
 SELECT z.op INTO op_id FROM cs_v01023_fixture.issuance z WHERE z.actor=a.id AND z.state='active';
 IF FOUND THEN res:=jsonb_build_object('status','pending-exists','op',op_id);
 ELSE
  SELECT t.nonce INTO nonce_id FROM cs_v01023_fixture.ticket t WHERE t.actor=a.id AND t.epoch=a.epoch AND t.window_id=p_window AND NOT EXISTS(SELECT 1 FROM cs_v01023_fixture.issuance i WHERE i.actor=t.actor AND i.nonce=t.nonce) AND NOT EXISTS(SELECT 1 FROM cs_v01023_fixture.ticket_cancel c WHERE c.actor=t.actor AND c.nonce=t.nonce) ORDER BY t.nonce LIMIT 1;
  IF NOT FOUND THEN
   nonce_id:='req-'||replace(gen_random_uuid()::text,'-','');
   INSERT INTO cs_v01023_fixture.ticket VALUES(a.id,nonce_id,a.epoch,p_window);
  END IF;
  res:=jsonb_build_object('status','prepared','nonce',nonce_id);
 END IF;
 INSERT INTO cs_v01023_fixture.preparation VALUES(a.id,p_key,a.epoch,p_window,res);
 RETURN res;
END$$;
CREATE FUNCTION cs_v01023_fixture.unified_status(p_session text,p_op text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v01023_fixture.actor%ROWTYPE; m cs_v01023_fixture.manifest%ROWTYPE; i cs_v01023_fixture.issuance%ROWTYPE; d cs_v01023_fixture.admission%ROWTYPE; state_label text;
BEGIN
 IF p_op IS NULL OR p_op !~ '^op-[a-f0-9]{32}$' THEN RETURN '{"status":"invalid"}'; END IF;
 a:=cs_v01023_fixture.staff(p_session); IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01023_fixture.manifest WHERE id=1 FOR SHARE;
 SELECT * INTO i FROM cs_v01023_fixture.issuance z WHERE z.actor=a.id AND z.op=p_op;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unknown','op',p_op); END IF;
 SELECT * INTO d FROM cs_v01023_fixture.admission z WHERE z.actor=a.id AND z.op=p_op;
 state_label:=CASE WHEN i.state IN('closed','committed') THEN i.state WHEN i.deadline<=m.tick OR (d.state='pending' AND d.deadline<=m.tick) THEN 'expired' WHEN d.state='pending' THEN 'pending' WHEN d.op IS NULL THEN 'issued' ELSE 'inconsistent' END;
 RETURN jsonb_build_object('status',state_label,'op',p_op);
END$$;
CREATE FUNCTION cs_v01023_fixture.ticket_lookup(p_session text,p_nonce text,p_cancel boolean DEFAULT false,p_confirm boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v01023_fixture.actor%ROWTYPE; m cs_v01023_fixture.manifest%ROWTYPE; t cs_v01023_fixture.ticket%ROWTYPE; i cs_v01023_fixture.issuance%ROWTYPE;
BEGIN
 IF p_nonce IS NULL OR p_nonce !~ '^req-[a-f0-9]{32}$' OR p_cancel IS NULL OR (p_cancel AND p_confirm IS DISTINCT FROM true) THEN RETURN '{"status":"invalid"}'; END IF;
 a:=cs_v01023_fixture.staff(p_session); IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 IF p_cancel THEN SELECT * INTO STRICT m FROM cs_v01023_fixture.manifest WHERE id=1 FOR UPDATE;
 ELSE SELECT * INTO STRICT m FROM cs_v01023_fixture.manifest WHERE id=1 FOR SHARE; END IF;
 SELECT * INTO t FROM cs_v01023_fixture.ticket z WHERE z.actor=a.id AND z.nonce=p_nonce;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unknown','nonce',p_nonce); END IF;
 IF EXISTS(SELECT 1 FROM cs_v01023_fixture.ticket_cancel z WHERE z.actor=a.id AND z.nonce=p_nonce) THEN RETURN jsonb_build_object('status','cancelled','nonce',p_nonce); END IF;
 SELECT * INTO i FROM cs_v01023_fixture.issuance z WHERE z.actor=a.id AND z.nonce=p_nonce;
 IF FOUND THEN
  IF i.state='rejected' THEN RETURN jsonb_build_object('status','pending-exists','nonce',p_nonce); END IF;
  RETURN cs_v01023_fixture.unified_status(p_session,i.op)||jsonb_build_object('nonce',p_nonce);
 END IF;
 IF p_cancel THEN INSERT INTO cs_v01023_fixture.ticket_cancel VALUES(a.id,p_nonce,a.epoch,m.tick); RETURN jsonb_build_object('status','cancelled','nonce',p_nonce); END IF;
 RETURN jsonb_build_object('nonce',p_nonce,'status',CASE WHEN t.epoch<>a.epoch OR t.window_id<>m.tick/60 THEN 'ticket-expired' ELSE 'prepared' END);
END$$;
CREATE FUNCTION cs_v01023_fixture.discover(p_session text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v01023_fixture.actor%ROWTYPE; m cs_v01023_fixture.manifest%ROWTYPE; p jsonb; recent jsonb; ticket_info jsonb;
BEGIN
 a:=cs_v01023_fixture.staff(p_session); IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT m FROM cs_v01023_fixture.manifest WHERE id=1 FOR SHARE;
 SELECT coalesce(jsonb_agg(cs_v01023_fixture.unified_status(p_session,z.op)),'[]'::jsonb) INTO p FROM cs_v01023_fixture.issuance z WHERE z.actor=a.id AND z.state='active';
 SELECT coalesce(jsonb_agg(jsonb_build_object('op',q.op,'status',q.state) ORDER BY q.deadline DESC,q.op),'[]'::jsonb) INTO recent FROM (SELECT z.op,z.state,z.deadline FROM cs_v01023_fixture.issuance z WHERE z.actor=a.id AND z.state IN('closed','committed') ORDER BY z.deadline DESC,z.op LIMIT 20) q;
 SELECT jsonb_build_object('nonce',t.nonce,'status','prepared') INTO ticket_info FROM cs_v01023_fixture.ticket t WHERE t.actor=a.id AND t.epoch=a.epoch AND t.window_id=m.tick/60 AND NOT EXISTS(SELECT 1 FROM cs_v01023_fixture.issuance i WHERE i.actor=t.actor AND i.nonce=t.nonce) AND NOT EXISTS(SELECT 1 FROM cs_v01023_fixture.ticket_cancel c WHERE c.actor=t.actor AND c.nonce=t.nonce) ORDER BY t.nonce LIMIT 1;
 RETURN jsonb_build_object('status','ok','pending',p,'recent',recent,'ticket',ticket_info);
END$$;
-- Sole candidate dispatch interface; no grants to runtime roles. Internal core and quota remain owner-only.
-- Quota charged before dispatch subtransaction. Business errors do not undo charge inside the outer transaction.
CREATE FUNCTION cs_v01023_fixture.gateway(p_session text,p_kind text,p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE bucket text; q jsonb; wanted text[]; actual text[]; act text; res jsonb; a cs_v01023_fixture.actor%ROWTYPE;
BEGIN
 IF p_kind IS NULL OR p_kind NOT IN('prepare','issue','ticketStatus','cancelTicket','status','list','register','execute','recover','close') OR p IS NULL OR jsonb_typeof(p)<>'object' THEN RETURN '{"status":"invalid"}'; END IF;
 bucket:=CASE WHEN p_kind IN('cancelTicket','close') THEN 'close' WHEN p_kind IN('ticketStatus','status','list','recover') THEN 'read' ELSE 'write' END;
 -- Charge uses a manifest shared lock. Acquire manifest exclusively first for mutation routes to avoid shared->exclusive lock upgrades.
 a:=cs_v01023_fixture.staff(p_session); IF a.id IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 IF bucket IN('write','close') THEN PERFORM 1 FROM cs_v01023_fixture.manifest WHERE id=1 FOR UPDATE; END IF;
 q:=cs_v01023_fixture.charge(p_session,bucket);
 IF q->>'status'<>'allowed' THEN RETURN q||CASE WHEN q->>'status'='limited' THEN '{"retry":"next-window"}'::jsonb ELSE '{}'::jsonb END; END IF;
 BEGIN
  act:=p->>'action';
  wanted:=CASE p_kind WHEN 'prepare' THEN ARRAY['confirm','requestId','window'] WHEN 'issue' THEN ARRAY['confirm','nonce'] WHEN 'ticketStatus' THEN ARRAY['nonce'] WHEN 'cancelTicket' THEN ARRAY['confirm','nonce'] WHEN 'status' THEN ARRAY['op'] WHEN 'list' THEN ARRAY[]::text[] WHEN 'close' THEN ARRAY['confirm','op'] ELSE ARRAY['action','confirm','expected','generation','id','op']||CASE WHEN act='create' THEN ARRAY['body','category','source'] WHEN act='edit' THEN ARRAY['body'] WHEN act IN('approve','return') THEN ARRAY['reason'] ELSE ARRAY[]::text[] END END;
  SELECT coalesce(array_agg(k ORDER BY k),ARRAY[]::text[]) INTO actual FROM jsonb_object_keys(p) k;
  IF actual IS DISTINCT FROM (SELECT coalesce(array_agg(k ORDER BY k),ARRAY[]::text[]) FROM unnest(wanted) k) THEN RETURN '{"status":"invalid"}'; END IF;
  IF ('confirm'=ANY(wanted) AND p->'confirm' IS DISTINCT FROM 'true'::jsonb) OR ('window'=ANY(wanted) AND jsonb_typeof(p->'window') IS DISTINCT FROM 'number') OR ('expected'=ANY(wanted) AND jsonb_typeof(p->'expected') IS DISTINCT FROM 'number') OR ('generation'=ANY(wanted) AND jsonb_typeof(p->'generation') IS DISTINCT FROM 'number') THEN RETURN '{"status":"invalid"}'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(wanted) k WHERE k IN('requestId','nonce','op','action','id','source','category','reason') AND jsonb_typeof(p->k) IS DISTINCT FROM 'string') THEN RETURN '{"status":"invalid"}'; END IF;
  IF p_kind='prepare' THEN RETURN cs_v01023_fixture.prepare_request(p_session,p->>'requestId',(p->>'window')::bigint,(p->>'confirm')::boolean); END IF;
  IF p_kind='issue' THEN
   IF p->'confirm' IS DISTINCT FROM 'true'::jsonb THEN RETURN '{"status":"invalid"}'; END IF;
   IF NOT EXISTS(SELECT 1 FROM cs_v01023_fixture.ticket t WHERE t.actor=a.id AND t.nonce=p->>'nonce' AND t.epoch=a.epoch) THEN RETURN '{"status":"denied"}'; END IF;
   res:=cs_v01023_fixture.ticket_lookup(p_session,p->>'nonce');
   IF res->>'status'='cancelled' THEN RETURN res; END IF;
   IF res->>'status' IN('issued','pending','committed','closed','expired') THEN RETURN res; END IF;
   RETURN cs_v01023_fixture.issue(p_session,p->>'nonce',true,false);
  END IF;
  IF p_kind='ticketStatus' THEN RETURN cs_v01023_fixture.ticket_lookup(p_session,p->>'nonce'); END IF;
  IF p_kind='cancelTicket' THEN RETURN cs_v01023_fixture.ticket_lookup(p_session,p->>'nonce',true,(p->>'confirm')::boolean); END IF;
  IF p_kind='status' THEN RETURN cs_v01023_fixture.unified_status(p_session,p->>'op'); END IF;
  IF p_kind='list' THEN RETURN cs_v01023_fixture.discover(p_session); END IF;
  IF p_kind='close' THEN RETURN cs_v01023_fixture.issued_close(p_session,p->>'op',(p->>'confirm')::boolean,false); END IF;
  IF p_kind='recover' THEN RETURN cs_v01023_fixture.recover(p_session,act,p->>'id',(p->>'expected')::bigint,(p->>'generation')::bigint,p->>'op',(p->>'confirm')::boolean,p->'body',p->>'source',p->>'category',p->>'reason'); END IF;
  RETURN cs_v01023_fixture.issued_change(p_session,act,p->>'id',(p->>'expected')::bigint,(p->>'generation')::bigint,p->>'op',(p->>'confirm')::boolean,p->'body',p->>'source',p->>'category',p->>'reason',false,p_kind);
 EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN '{"status":"invalid"}';
 WHEN OTHERS THEN RETURN '{"status":"unavailable"}';
 END;
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v01023_fixture FROM PUBLIC,anon,authenticated,service_role;
DO $$DECLARE b jsonb:='{"en":{"title":"Demo","answer":"First"},"zh":{"title":"测试","answer":"模拟"},"my":{"title":"စမ်းသပ်","answer":"စမ်းသပ်ချက်"}}'; b2 jsonb; result jsonb; first_op text; create_op text; return_op text; expire_op text; epoch_op text; oid text; tab text; role_id text;
BEGIN
 b2:=jsonb_set(b,'{en,answer}','"Second"');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('member',('req-'||lpad('1',32,'0')),true,false)->>'status'='denied','member denied');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('1',32,'0')),true,false)->>'status'='denied','no ticket');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_close('author',('op-'||repeat('f',32)),true,false)->>'status'='unknown','unknown close');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,('op-'||repeat('f',32)),true,b,'guide','General',NULL,false,'execute')->>'status'='unregistered','unknown execute');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,('op-'||repeat('f',32)),true,b,'guide','General',NULL,false,'register')->>'status'='unregistered','unknown register');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('1',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('1',32,'0')),true,true)->>'status'='injected','issue rollback');
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.issuance)=0,'rollback no issue');
 result:=cs_v01023_fixture.issue('author',('req-'||lpad('1',32,'0')),true,false); first_op:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND first_op ~ '^op-[a-f0-9]{32}$','first issue');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author2',('req-'||lpad('1',32,'0')),true,false)->>'op'=first_op,'same nonce');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('other',('req-'||lpad('1',32,'0')),true,false)->>'status'='denied','other ticket');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,first_op,true,b,'guide','General',NULL,false,'execute')->>'status'='unregistered','issued not registered');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('2',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('2',32,'0')),true,false)->>'status'='pending-exists','busy rejection');
 PERFORM cs_v01023_fixture.expect((SELECT z.op IS NULL AND z.state='rejected' FROM cs_v01023_fixture.issuance z WHERE z.actor='a' AND z.nonce=('req-'||lpad('2',32,'0'))),'rejected no ID');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_close('author',first_op,true,true)->>'status'='injected','closure rollback');
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.closure_audit)=0 AND (SELECT count(*) FROM cs_v01023_fixture.admission)=0,'rollback no fence');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_close('author2',first_op,true,false)->>'status'='closed','close issued');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_close('author',first_op,true,false)->>'status'='closed','duplicate close');
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.closure_audit)=1,'closure audited once');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('2',32,'0')),true,false)->>'status'='pending-exists','rejected replay after close');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('1',32,'0')),true,false)->>'op'=first_op,'same ID after close');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,first_op,true,b,'guide','General',NULL,false,'register')->>'status'='closed','late register blocked');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('3',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 UPDATE cs_v01023_fixture.manifest SET tick=160 WHERE id=1;
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('3',32,'0')),true,false)->>'status'='ticket-expired','expired unseen');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('2',32,'0')),true,false)->>'status'='pending-exists','old rejection');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('1',32,'0')),true,false)->>'op'=first_op,'old accepted');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('4',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 result:=cs_v01023_fixture.issue('author',('req-'||lpad('4',32,'0')),true,false); create_op:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND create_op ~ '^op-[a-f0-9]{32}$','issued 4');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,create_op,true,b,'guide','General',NULL,true,'register')->>'status'='injected','registration rollback');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.status('author',create_op)->>'status'='unknown','no registered record');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,create_op,true,b,'guide','General',NULL,false,'register')->>'status'='pending','create register');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,create_op,true,b2,'guide','General',NULL,false,'execute')->>'status'='receipt-conflict','changed body');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,create_op,true,b,'guide','General',NULL,true,'execute')->>'status'='injected','create rollback');
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.article)=0 AND (SELECT count(*) FROM cs_v01023_fixture.audit)=0 AND cs_v01023_fixture.status('author',create_op)->>'status'='pending','rollback preserves registration');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author2','create','demo',0,1,create_op,true,b,'guide','General',NULL,false,'execute')->>'status'='saved','create save');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.recover('author','create','demo',0,1,create_op,true,b,'guide','General',NULL)->>'status'='duplicate','receipt recovery');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,create_op,true,b,'guide','General',NULL,false,'execute')->>'status'='duplicate','duplicate execute');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_close('author',create_op,true,false)->>'status'='committed','close committed');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('4',32,'0')),true,false)->>'op'=create_op,'committed nonce replay');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('5',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 result:=cs_v01023_fixture.issue('author',('req-'||lpad('5',32,'0')),true,false); oid:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND oid ~ '^op-[a-f0-9]{32}$','issued 5');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','edit','demo',1,1,oid,true,b2,NULL,NULL,NULL,false,'register')->>'status'='pending','edit register');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','edit','demo',1,1,oid,true,b2,NULL,NULL,NULL,false,'execute')->>'status'='saved','edit execute');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('6',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 result:=cs_v01023_fixture.issue('author',('req-'||lpad('6',32,'0')),true,false); oid:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND oid ~ '^op-[a-f0-9]{32}$','issued 6');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','submit','demo',2,1,oid,true,NULL,NULL,NULL,NULL,false,'register')->>'status'='pending','submit register');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','submit','demo',2,1,oid,true,NULL,NULL,NULL,NULL,false,'execute')->>'status'='saved','submit execute');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'b',('req-'||lpad('7',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='b' AND m.id=1;
 result:=cs_v01023_fixture.issue('reviewer',('req-'||lpad('7',32,'0')),true,false); return_op:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND return_op ~ '^op-[a-f0-9]{32}$','issued 7');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('reviewer','return','demo',3,1,return_op,true,NULL,NULL,NULL,'Clarify',false,'register')->>'status'='pending','return register');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('reviewer','return','demo',3,1,return_op,true,NULL,NULL,NULL,'Changed',false,'execute')->>'status'='receipt-conflict','review reason bind');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('reviewer','return','demo',3,1,return_op,true,NULL,NULL,NULL,'Clarify',true,'execute')->>'status'='injected','review rollback');
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.decision)=0,'no decision on failure');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('reviewer2','return','demo',3,1,return_op,true,NULL,NULL,NULL,'Clarify',false,'execute')->>'status'='saved','return save');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('8',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 result:=cs_v01023_fixture.issue('author',('req-'||lpad('8',32,'0')),true,false); oid:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND oid ~ '^op-[a-f0-9]{32}$','issued 8');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','edit','demo',4,1,oid,true,b,NULL,NULL,NULL,false,'register')->>'status'='pending','edit register');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','edit','demo',4,1,oid,true,b,NULL,NULL,NULL,false,'execute')->>'status'='saved','edit execute');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('9',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 result:=cs_v01023_fixture.issue('author',('req-'||lpad('9',32,'0')),true,false); oid:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND oid ~ '^op-[a-f0-9]{32}$','issued 9');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','submit','demo',5,1,oid,true,NULL,NULL,NULL,NULL,false,'register')->>'status'='pending','submit register');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','submit','demo',5,1,oid,true,NULL,NULL,NULL,NULL,false,'execute')->>'status'='saved','submit execute');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'b',('req-'||lpad('10',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='b' AND m.id=1;
 result:=cs_v01023_fixture.issue('reviewer',('req-'||lpad('10',32,'0')),true,false); oid:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND oid ~ '^op-[a-f0-9]{32}$','issued 10');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('reviewer','approve','demo',6,1,oid,true,NULL,NULL,NULL,'Reviewed',false,'register')->>'status'='pending','approve register');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('reviewer','approve','demo',6,1,oid,true,NULL,NULL,NULL,'Reviewed',false,'execute')->>'status'='saved','approve execute');
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.submission)=2 AND (SELECT count(*) FROM cs_v01023_fixture.decision)=2,'two review rounds');
 PERFORM cs_v01023_fixture.expect((SELECT z.reason='Clarify' AND z.v=2 FROM cs_v01023_fixture.decision z WHERE z.round=1) AND (SELECT z.reason='Reviewed' AND z.v=3 FROM cs_v01023_fixture.decision z WHERE z.round=2),'historical reasons');
 PERFORM cs_v01023_fixture.expect((SELECT z.state='reviewed' AND NOT z.publication_allowed FROM cs_v01023_fixture.article z WHERE z.id='demo'),'no publication');
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.receipt)=7 AND (SELECT count(*) FROM cs_v01023_fixture.audit)=7 AND (SELECT count(*) FROM cs_v01023_fixture.issuance z WHERE z.state='committed')=7,'atomic seven writes');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('member','read')->>'status'='denied','member quota denied');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','write')->>'status'='allowed','write quota 0');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author2','write')->>'status'='allowed','write quota 1');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','write')->>'status'='allowed','write quota 2');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author2','write')->>'status'='allowed','write quota 3');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','write')->>'status'='allowed','write quota 4');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author2','write')->>'status'='allowed','write quota 5');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','write')->>'status'='limited','write cap');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','independent read');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','close')->>'status'='allowed','independent close');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('11',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 result:=cs_v01023_fixture.issue('author',('req-'||lpad('11',32,'0')),true,false); expire_op:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND expire_op ~ '^op-[a-f0-9]{32}$','issued 11');
 UPDATE cs_v01023_fixture.manifest SET tick=220 WHERE id=1;
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('11',32,'0')),true,false)->>'status'='expired','operation expiry');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author','create','demo',0,1,expire_op,true,b,'guide','General',NULL,false,'register')->>'status'='expired','expired register');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_close('author',expire_op,true,false)->>'status'='closed','expired close');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','write')->>'status'='allowed','quota reset');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('other','write')->>'status'='allowed','actor quota isolated');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 0');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 1');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 2');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 3');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 4');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 5');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 6');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 7');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 8');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 9');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 10');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','read')->>'status'='allowed','read quota 11');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author2','read')->>'status'='limited','read cap');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.charge('author','close')->>'status'='allowed','close independent');
 INSERT INTO cs_v01023_fixture.ticket SELECT 'a',('req-'||lpad('12',32,'0')),z.epoch,m.tick/60 FROM cs_v01023_fixture.actor z CROSS JOIN cs_v01023_fixture.manifest m WHERE z.id='a' AND m.id=1;
 result:=cs_v01023_fixture.issue('author',('req-'||lpad('12',32,'0')),true,false); epoch_op:=result->>'op';
 PERFORM cs_v01023_fixture.expect(result->>'status'='issued' AND epoch_op ~ '^op-[a-f0-9]{32}$','issued 12');
 UPDATE cs_v01023_fixture.actor SET epoch=2 WHERE id='a'; UPDATE cs_v01023_fixture.session SET epoch=2 WHERE id='author2';
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author',('req-'||lpad('12',32,'0')),true,false)->>'status'='denied','old session denied');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issue('author2',('req-'||lpad('12',32,'0')),true,false)->>'status'='denied','old ticket epoch denied');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_change('author2','create','demo',0,1,epoch_op,true,b,'guide','General',NULL,false,'register')->>'status'='epoch-conflict','epoch register denied');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.issued_close('author2',epoch_op,true,false)->>'status'='closed','epoch close');
 UPDATE cs_v01023_fixture.source SET retired=true WHERE id='guide';
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.recover('reviewer','return','demo',3,1,return_op,true,NULL,NULL,NULL,'Clarify')->>'status'='source-stale','retired receipt');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.status('reviewer',return_op)->>'status'='committed','minimal receipt survives');
 FOREACH tab IN ARRAY ARRAY['ticket','issuance','closure_audit','version','decision','receipt','audit'] LOOP
 BEGIN EXECUTE format('DELETE FROM cs_v01023_fixture.%I',tab); RAISE EXCEPTION 'missing guard'; EXCEPTION WHEN SQLSTATE 'P1012' THEN PERFORM cs_v01023_fixture.expect(true,'immutable '||tab); END; END LOOP;
 FOREACH role_id IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
 PERFORM cs_v01023_fixture.expect(NOT has_schema_privilege(role_id,'cs_v01023_fixture','USAGE') AND NOT has_function_privilege(role_id,'cs_v01023_fixture.issue(text,text,boolean,boolean)','EXECUTE') AND NOT has_function_privilege(role_id,'cs_v01023_fixture.charge(text,text)','EXECUTE') AND NOT has_table_privilege(role_id,'cs_v01023_fixture.issuance','SELECT'),'private grants '||role_id); END LOOP;
 SET CONSTRAINTS ALL IMMEDIATE;
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM pg_class c JOIN pg_namespace z ON z.oid=c.relnamespace WHERE z.nspname='cs_v01023_fixture' AND c.relkind='r' AND c.relrowsecurity)=17,'all RLS');
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.article a JOIN cs_v01023_fixture.version v ON v.article_id=a.id AND v.v=a.head)=1,'head FK');
END$$;
DO $$DECLARE res jsonb; nonce_id text; first_nonce text; op_id text; role_id text; b jsonb:='{"en":{"title":"Gateway","answer":"First"},"zh":{"title":"测试","answer":"模拟"},"my":{"title":"စမ်းသပ်","answer":"စမ်းသပ်ချက်"}}'; b2 jsonb;
BEGIN
 b2:=jsonb_set(b,'{en,answer}','"Second"');
 SET CONSTRAINTS ALL DEFERRED;
 UPDATE cs_v01023_fixture.manifest SET tick=300 WHERE id=1;
 INSERT INTO cs_v01023_fixture.source VALUES('guide-two','demo-release',repeat('b',64),false);
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('member','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('1',32,'0'),'window',5))->>'status'='denied','member gateway denied');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','charge','{}'::jsonb)->>'status'='invalid','unknown route');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','prepare','{"confirm":true,"actor":"a"}'::jsonb)->>'status'='invalid','client override rejected');
 res:=cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('1',32,'0'),'window',5)); first_nonce:=res->>'nonce';
 PERFORM cs_v01023_fixture.expect(res->>'status'='prepared' AND first_nonce ~ '^req-[a-f0-9]{32}$','prepared 1');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('1',32,'0'),'window',5))->>'nonce'=first_nonce,'same prepare replay');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','list','{}'::jsonb)->'ticket'->>'nonce'=first_nonce,'prepared discovery');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('author2','ticketStatus',jsonb_build_object('nonce',first_nonce))->>'status'='unknown','actor ticket isolated');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','cancelTicket',jsonb_build_object('nonce',first_nonce,'confirm',true))->>'status'='cancelled','cancel prepared');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('1',32,'0'),'window',5))->>'nonce'=first_nonce,'late prepare stable');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','issue',jsonb_build_object('nonce',first_nonce,'confirm',true))->>'status'='cancelled','late issue denied');
 res:=cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('2',32,'0'),'window',5)); nonce_id:=res->>'nonce';
 PERFORM cs_v01023_fixture.expect(res->>'status'='prepared' AND nonce_id ~ '^req-[a-f0-9]{32}$','prepared 2');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','issue',jsonb_build_object('nonce',nonce_id,'confirm',true))->>'status'='limited','gateway write cap');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','list','{}'::jsonb)->'ticket'->>'nonce'=nonce_id,'discover after write cap');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','cancelTicket',jsonb_build_object('nonce',nonce_id,'confirm',true))->>'status'='cancelled','cancel after write cap');
 UPDATE cs_v01023_fixture.manifest SET tick=360 WHERE id=1;
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('3',32,'0'),'window',5))->>'status'='ticket-expired','unseen old prepare');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('1',32,'0'),'window',5))->>'nonce'=first_nonce,'old receipt stable');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('1',32,'0'),'window',6))->>'status'='receipt-conflict','changed window denied');
 res:=cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('4',32,'0'),'window',6)); nonce_id:=res->>'nonce';
 PERFORM cs_v01023_fixture.expect(res->>'status'='prepared' AND nonce_id ~ '^req-[a-f0-9]{32}$','prepared 4');
 res:=cs_v01023_fixture.gateway('other','issue',jsonb_build_object('nonce',nonce_id,'confirm',true)); op_id:=res->>'op';
 PERFORM cs_v01023_fixture.expect(res->>'status'='issued' AND op_id ~ '^op-[a-f0-9]{32}$','issued op_id');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','unregistered status');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','list','{}'::jsonb)->'pending'->0->>'op'=op_id,'issued discovered');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','cancelTicket',jsonb_build_object('nonce',nonce_id,'confirm',true))->>'status'='issued','issued cancellation reports op');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('author2','status',jsonb_build_object('op',op_id))->>'status'='unknown','other actor op isolated');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('4',32,'0'),'window',6))->>'nonce'=nonce_id,'sixth write attempt stable replay');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','execute',jsonb_build_object('action','create','id','gateway-demo','expected',0,'generation',1,'op',op_id,'confirm',true,'body',b,'source','guide-two','category','General'))->>'status'='limited','gateway cap prevents execute');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','close',jsonb_build_object('op',op_id,'confirm',true))->>'status'='closed','close at write cap');
 UPDATE cs_v01023_fixture.manifest SET tick=420 WHERE id=1;
 res:=cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('5',32,'0'),'window',7)); nonce_id:=res->>'nonce';
 PERFORM cs_v01023_fixture.expect(res->>'status'='prepared' AND nonce_id ~ '^req-[a-f0-9]{32}$','prepared 5');
 res:=cs_v01023_fixture.gateway('other','issue',jsonb_build_object('nonce',nonce_id,'confirm',true)); op_id:=res->>'op';
 PERFORM cs_v01023_fixture.expect(res->>'status'='issued' AND op_id ~ '^op-[a-f0-9]{32}$','issued op_id');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','execute',jsonb_build_object('action','create','id','gateway-demo','expected',0,'generation',1,'op',op_id,'confirm',true,'body',b,'source','guide-two','category','General'))->>'status'='unregistered','issued no registration');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','register',jsonb_build_object('action','create','id','gateway-demo','expected',0,'generation',1,'op',op_id,'confirm',true,'body',b,'source','guide-two','category','General'))->>'status'='pending','register through gateway');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='pending','pending unified status');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','ticketStatus',jsonb_build_object('nonce',nonce_id))->>'status'='pending','ticket pending status');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','execute',jsonb_build_object('action','create','id','gateway-demo','expected',0,'generation',1,'op',op_id,'confirm',true,'body',b2,'source','guide-two','category','General'))->>'status'='receipt-conflict','digest mismatch');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','execute',jsonb_build_object('action','create','id','gateway-demo','expected',0,'generation',1,'op',op_id,'confirm',true,'body',b,'source','guide-two','category','General'))->>'status'='saved','sixth write saves');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','execute',jsonb_build_object('action','create','id','gateway-demo','expected',0,'generation',1,'op',op_id,'confirm',true,'body',b,'source','guide-two','category','General'))->>'status'='limited','write limit after save');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','recover',jsonb_build_object('action','create','id','gateway-demo','expected',0,'generation',1,'op',op_id,'confirm',true,'body',b,'source','guide-two','category','General'))->>'status'='duplicate','read recovery at write cap');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='committed','committed status');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','close',jsonb_build_object('op',op_id,'confirm',true))->>'status'='committed','no undo');
 UPDATE cs_v01023_fixture.manifest SET tick=480 WHERE id=1;
 res:=cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('6',32,'0'),'window',8)); nonce_id:=res->>'nonce';
 PERFORM cs_v01023_fixture.expect(res->>'status'='prepared' AND nonce_id ~ '^req-[a-f0-9]{32}$','prepared 6');
 res:=cs_v01023_fixture.gateway('other','issue',jsonb_build_object('nonce',nonce_id,'confirm',true)); op_id:=res->>'op';
 PERFORM cs_v01023_fixture.expect(res->>'status'='issued' AND op_id ~ '^op-[a-f0-9]{32}$','issued op_id');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 0');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 1');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 2');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 3');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 4');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 5');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 6');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 7');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 8');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 9');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 10');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='issued','read quota 11');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','list','{}'::jsonb)->>'status'='limited','read quota capped');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','close',jsonb_build_object('op',op_id,'confirm',true))->>'status'='closed','close after read cap');
 UPDATE cs_v01023_fixture.manifest SET tick=540 WHERE id=1;
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='closed','after reset closed');
 res:=cs_v01023_fixture.gateway('other','prepare',jsonb_build_object('confirm',true,'requestId','prep-'||lpad('7',32,'0'),'window',9)); nonce_id:=res->>'nonce';
 PERFORM cs_v01023_fixture.expect(res->>'status'='prepared' AND nonce_id ~ '^req-[a-f0-9]{32}$','prepared 7');
 res:=cs_v01023_fixture.gateway('other','issue',jsonb_build_object('nonce',nonce_id,'confirm',true)); op_id:=res->>'op';
 PERFORM cs_v01023_fixture.expect(res->>'status'='issued' AND op_id ~ '^op-[a-f0-9]{32}$','issued op_id');
 UPDATE cs_v01023_fixture.manifest SET tick=600 WHERE id=1;
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','status',jsonb_build_object('op',op_id))->>'status'='expired','unregistered expiry');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','close',jsonb_build_object('op',op_id,'confirm',true))->>'status'='closed','expired close');
 FOREACH role_id IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
 PERFORM cs_v01023_fixture.expect(NOT has_schema_privilege(role_id,'cs_v01023_fixture','USAGE') AND NOT has_function_privilege(role_id,'cs_v01023_fixture.gateway(text,text,jsonb)','EXECUTE') AND NOT has_function_privilege(role_id,'cs_v01023_fixture.issued_change(text,text,text,bigint,bigint,text,boolean,jsonb,text,text,text,boolean,text)','EXECUTE') AND NOT has_function_privilege(role_id,'cs_v01023_fixture.charge(text,text)','EXECUTE'),'no external gateway or bypass grants '||role_id); END LOOP;
 BEGIN DELETE FROM cs_v01023_fixture.preparation; RAISE EXCEPTION 'mutable preparation'; EXCEPTION WHEN SQLSTATE 'P1012' THEN PERFORM cs_v01023_fixture.expect(true,'immutable preparation'); END;
 BEGIN DELETE FROM cs_v01023_fixture.ticket_cancel; RAISE EXCEPTION 'mutable cancellation'; EXCEPTION WHEN SQLSTATE 'P1012' THEN PERFORM cs_v01023_fixture.expect(true,'immutable cancellation'); END;
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.article z WHERE z.id='gateway-demo' AND z.revision=1 AND NOT z.publication_allowed)=1,'single gateway knowledge write');
 PERFORM cs_v01023_fixture.expect(cs_v01023_fixture.gateway('other','close',jsonb_build_object('confirm','true','op',op_id))->>'status'='invalid','string confirmation rejected');
 SET CONSTRAINTS ALL IMMEDIATE;
 PERFORM cs_v01023_fixture.expect((SELECT count(*) FROM cs_v01023_fixture.audit)=8 AND (SELECT count(*) FROM cs_v01023_fixture.receipt)=8,'baseline plus gateway audit');
END$$;
ROLLBACK;
SELECT to_regnamespace('cs_v01023_fixture') IS NULL AS fixture_removed;
