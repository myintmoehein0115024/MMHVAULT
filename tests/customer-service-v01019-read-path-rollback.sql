-- V0.10.19 READ PATH CANDIDATE ONLY; no deployment or permanent schema migration.
-- Synthetic data only, run once in separately approved Auth-Staging.
-- In case of an unexpected error, rollback the same session; never retry automatically.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
SET LOCAL idle_in_transaction_session_timeout='60s';
CREATE SCHEMA cs_v01019_fixture;
REVOKE ALL ON SCHEMA cs_v01019_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v01019_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN('author','reviewer','member')),epoch bigint NOT NULL CHECK(epoch>0),active boolean NOT NULL);
CREATE TABLE cs_v01019_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v01019_fixture.actor(id),epoch bigint NOT NULL,aal int NOT NULL CHECK(aal IN(1,2)),active boolean NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE cs_v01019_fixture.manifest(id int PRIMARY KEY CHECK(id=1),release_id text NOT NULL,generation bigint NOT NULL CHECK(generation>0),revision bigint NOT NULL CHECK(revision>=0),tick bigint NOT NULL DEFAULT 100 CHECK(tick>=0));
CREATE TABLE cs_v01019_fixture.source(id text PRIMARY KEY,release_id text NOT NULL,fingerprint text NOT NULL UNIQUE CHECK(fingerprint ~ '^[0-9a-f]{64}$'),retired boolean NOT NULL DEFAULT false,UNIQUE(id,release_id,fingerprint));
CREATE TABLE cs_v01019_fixture.article(id text PRIMARY KEY CHECK(id ~ '^[a-z][a-z0-9-]{0,63}$'),category text NOT NULL CHECK(length(btrim(category)) BETWEEN 1 AND 80),author text NOT NULL REFERENCES cs_v01019_fixture.actor(id),source_id text NOT NULL,release_id text NOT NULL,fingerprint text NOT NULL,generation bigint NOT NULL CHECK(generation>0),revision bigint NOT NULL CHECK(revision>0),head int NOT NULL CHECK(head>0),round int NOT NULL CHECK(round>=0),state text NOT NULL CHECK(state IN('draft','in-review','reviewed')),publication_allowed boolean NOT NULL DEFAULT false CHECK(NOT publication_allowed),FOREIGN KEY(source_id,release_id,fingerprint) REFERENCES cs_v01019_fixture.source(id,release_id,fingerprint));
CREATE TABLE cs_v01019_fixture.version(article_id text NOT NULL REFERENCES cs_v01019_fixture.article(id),v int NOT NULL CHECK(v>0),author text NOT NULL REFERENCES cs_v01019_fixture.actor(id),source_id text NOT NULL,release_id text NOT NULL,fingerprint text NOT NULL,generation bigint NOT NULL CHECK(generation>0),body jsonb NOT NULL,digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),PRIMARY KEY(article_id,v),UNIQUE(article_id,v,digest),FOREIGN KEY(source_id,release_id,fingerprint) REFERENCES cs_v01019_fixture.source(id,release_id,fingerprint));
ALTER TABLE cs_v01019_fixture.article ADD CONSTRAINT head_fk FOREIGN KEY(id,head) REFERENCES cs_v01019_fixture.version(article_id,v) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE cs_v01019_fixture.submission(article_id text NOT NULL,round int NOT NULL CHECK(round>0),v int NOT NULL,digest text NOT NULL,submit_revision bigint NOT NULL CHECK(submit_revision>0),author text NOT NULL REFERENCES cs_v01019_fixture.actor(id),PRIMARY KEY(article_id,round),UNIQUE(article_id,round,v,digest,submit_revision),FOREIGN KEY(article_id,v,digest) REFERENCES cs_v01019_fixture.version(article_id,v,digest));
CREATE TABLE cs_v01019_fixture.decision(article_id text NOT NULL,round int NOT NULL,v int NOT NULL,digest text NOT NULL,submit_revision bigint NOT NULL,decision_revision bigint NOT NULL CHECK(decision_revision=submit_revision+1),reviewer text NOT NULL REFERENCES cs_v01019_fixture.actor(id),outcome text NOT NULL CHECK(outcome IN('approved','returned')),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),PRIMARY KEY(article_id,round),FOREIGN KEY(article_id,round,v,digest,submit_revision) REFERENCES cs_v01019_fixture.submission(article_id,round,v,digest,submit_revision));
CREATE TABLE cs_v01019_fixture.admission(actor text NOT NULL REFERENCES cs_v01019_fixture.actor(id),op text NOT NULL CHECK(op ~ '^[a-z][a-z0-9-]{0,63}$'),epoch bigint NOT NULL CHECK(epoch>0),generation bigint,request_digest text,state text NOT NULL CHECK(state IN('pending','committed','closed')),deadline bigint,PRIMARY KEY(actor,op),CHECK((generation IS NOT NULL AND generation>0 AND request_digest IS NOT NULL AND request_digest ~ '^[0-9a-f]{64}$' AND deadline IS NOT NULL) OR (state='closed' AND generation IS NULL AND request_digest IS NULL AND deadline IS NULL)));
CREATE UNIQUE INDEX one_pending_per_actor ON cs_v01019_fixture.admission(actor) WHERE state='pending';
CREATE TABLE cs_v01019_fixture.receipt(actor text NOT NULL REFERENCES cs_v01019_fixture.actor(id),op text NOT NULL,request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),result jsonb NOT NULL,PRIMARY KEY(actor,op));
ALTER TABLE cs_v01019_fixture.receipt ADD CONSTRAINT receipt_admission_fk FOREIGN KEY(actor,op) REFERENCES cs_v01019_fixture.admission(actor,op);
CREATE TABLE cs_v01019_fixture.audit(seq bigint PRIMARY KEY CHECK(seq>0),actor text NOT NULL,op text NOT NULL,article_id text NOT NULL,revision bigint NOT NULL,action text NOT NULL CHECK(action IN('create','edit','submit','approve','return')),v int NOT NULL,digest text NOT NULL,UNIQUE(actor,op),UNIQUE(article_id,revision),FOREIGN KEY(actor,op) REFERENCES cs_v01019_fixture.receipt(actor,op),FOREIGN KEY(article_id,v,digest) REFERENCES cs_v01019_fixture.version(article_id,v,digest));
DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['actor','session','manifest','source','article','version','submission','decision','receipt','audit','admission'] LOOP
  EXECUTE format('ALTER TABLE cs_v01019_fixture.%I ENABLE ROW LEVEL SECURITY',t);
 END LOOP;
END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v01019_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v01019_fixture.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE SQLSTATE 'P1012' USING MESSAGE='immutable fixture history'; END$$;
CREATE TRIGGER version_immutable BEFORE UPDATE OR DELETE ON cs_v01019_fixture.version FOR EACH ROW EXECUTE FUNCTION cs_v01019_fixture.immutable();
CREATE TRIGGER submission_immutable BEFORE UPDATE OR DELETE ON cs_v01019_fixture.submission FOR EACH ROW EXECUTE FUNCTION cs_v01019_fixture.immutable();
CREATE TRIGGER decision_immutable BEFORE UPDATE OR DELETE ON cs_v01019_fixture.decision FOR EACH ROW EXECUTE FUNCTION cs_v01019_fixture.immutable();
CREATE TRIGGER receipt_immutable BEFORE UPDATE OR DELETE ON cs_v01019_fixture.receipt FOR EACH ROW EXECUTE FUNCTION cs_v01019_fixture.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v01019_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v01019_fixture.immutable();
CREATE FUNCTION cs_v01019_fixture.admission_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE SQLSTATE 'P1012' USING MESSAGE='admission deletion denied'; END IF;
 IF OLD.state<>'pending' OR NEW.state NOT IN('committed','closed') OR ROW(NEW.actor,NEW.op,NEW.epoch,NEW.generation,NEW.request_digest,NEW.deadline) IS DISTINCT FROM ROW(OLD.actor,OLD.op,OLD.epoch,OLD.generation,OLD.request_digest,OLD.deadline) THEN RAISE SQLSTATE 'P1012' USING MESSAGE='admission binding immutable'; END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER admission_guard BEFORE UPDATE OR DELETE ON cs_v01019_fixture.admission FOR EACH ROW EXECUTE FUNCTION cs_v01019_fixture.admission_guard();
CREATE FUNCTION cs_v01019_fixture.source_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE SQLSTATE 'P1012' USING MESSAGE='source cannot be deleted'; END IF;
 IF NEW.id<>OLD.id OR NEW.release_id<>OLD.release_id OR NEW.fingerprint<>OLD.fingerprint OR OLD.retired OR NOT NEW.retired THEN RAISE SQLSTATE 'P1012' USING MESSAGE='source retirement only'; END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER source_guard BEFORE UPDATE OR DELETE ON cs_v01019_fixture.source FOR EACH ROW EXECUTE FUNCTION cs_v01019_fixture.source_guard();
CREATE FUNCTION cs_v01019_fixture.expect(ok boolean,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %',label; END IF; RAISE NOTICE 'PASS: %',label; END$$;
CREATE FUNCTION cs_v01019_fixture.digest(j jsonb) RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(j::text,'UTF8')),'hex')
$$;
CREATE FUNCTION cs_v01019_fixture.valid_body(b jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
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
CREATE FUNCTION cs_v01019_fixture.recover(p_session text,p_action text,p_id text,p_expected bigint,p_generation bigint,p_op text,p_confirm boolean,p_body jsonb DEFAULT NULL,p_source text DEFAULT NULL,p_category text DEFAULT NULL,p_reason text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; actor_role text; actor_epoch bigint; ad cs_v01019_fixture.admission%ROWTYPE; man cs_v01019_fixture.manifest%ROWTYPE; ar cs_v01019_fixture.article%ROWTYPE; src cs_v01019_fixture.source%ROWTYPE; ver cs_v01019_fixture.version%ROWTYPE; sub cs_v01019_fixture.submission%ROWTYPE; rec cs_v01019_fixture.receipt%ROWTYPE; request_hash text; next_hash text; result jsonb; exists_article boolean; writing boolean; reviewing boolean;
BEGIN
 IF p_action IS NULL OR p_action NOT IN('create','edit','submit','approve','return') OR p_id IS NULL OR p_id !~ '^[a-z][a-z0-9-]{0,63}$' OR p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_expected IS NULL OR p_expected<0 OR p_generation IS NULL OR p_generation<1 OR p_confirm IS DISTINCT FROM true THEN RETURN '{"status":"invalid"}'; END IF;
 writing:=p_action IN('create','edit'); reviewing:=p_action IN('approve','return');
 IF (writing AND NOT cs_v01019_fixture.valid_body(p_body)) OR (NOT writing AND p_body IS NOT NULL) OR (p_action='create' AND (p_source IS NULL OR p_category IS NULL OR length(btrim(p_category)) NOT BETWEEN 1 AND 80)) OR (p_action<>'create' AND (p_source IS NOT NULL OR p_category IS NOT NULL)) OR (reviewing AND (p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000)) OR (NOT reviewing AND p_reason IS NOT NULL) THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT a.id,a.role,a.epoch INTO who,actor_role,actor_epoch FROM cs_v01019_fixture.actor a JOIN cs_v01019_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role=CASE WHEN reviewing THEN 'reviewer' ELSE 'author' END FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01019_fixture.manifest WHERE id=1 FOR SHARE;
 request_hash:=cs_v01019_fixture.digest(jsonb_build_array(p_action,p_id,p_expected,p_generation,p_body,p_source,p_category,btrim(p_reason)));
 SELECT * INTO ad FROM cs_v01019_fixture.admission x WHERE x.actor=who AND x.op=p_op FOR SHARE;
 IF FOUND AND ad.state='closed' THEN RETURN jsonb_build_object('status','closed','op',p_op); END IF;
 IF ad.op IS NULL THEN RETURN jsonb_build_object('status','not-found'); END IF;
 IF ad.epoch<>actor_epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
 IF ad.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
 IF man.generation<>p_generation THEN RETURN '{"status":"generation-conflict"}'; END IF;
 SELECT * INTO ar FROM cs_v01019_fixture.article WHERE id=p_id FOR SHARE; exists_article:=FOUND;
 IF exists_article THEN
  SELECT * INTO STRICT src FROM cs_v01019_fixture.source WHERE id=ar.source_id FOR SHARE;
  IF src.retired OR src.release_id<>man.release_id OR ar.release_id<>man.release_id OR ar.generation<>man.generation OR src.fingerprint<>ar.fingerprint THEN RETURN '{"status":"source-stale"}'; END IF;
 END IF;
 SELECT * INTO rec FROM cs_v01019_fixture.receipt WHERE actor=who AND op=p_op;
 IF FOUND THEN
  IF rec.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
  RETURN rec.result||'{"status":"duplicate"}'::jsonb;
 END IF;
 RETURN '{"status":"not-found"}';
END$$;
CREATE FUNCTION cs_v01019_fixture.change(p_session text,p_action text,p_id text,p_expected bigint,p_generation bigint,p_op text,p_confirm boolean,p_body jsonb DEFAULT NULL,p_source text DEFAULT NULL,p_category text DEFAULT NULL,p_reason text DEFAULT NULL,p_fail boolean DEFAULT false,p_mode text DEFAULT 'execute') RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; actor_role text; actor_epoch bigint; ad cs_v01019_fixture.admission%ROWTYPE; man cs_v01019_fixture.manifest%ROWTYPE; ar cs_v01019_fixture.article%ROWTYPE; src cs_v01019_fixture.source%ROWTYPE; ver cs_v01019_fixture.version%ROWTYPE; sub cs_v01019_fixture.submission%ROWTYPE; rec cs_v01019_fixture.receipt%ROWTYPE; request_hash text; next_hash text; result jsonb; exists_article boolean; writing boolean; reviewing boolean;
BEGIN
 IF p_action IS NULL OR p_action NOT IN('create','edit','submit','approve','return') OR p_id IS NULL OR p_id !~ '^[a-z][a-z0-9-]{0,63}$' OR p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_expected IS NULL OR p_expected<0 OR p_generation IS NULL OR p_generation<1 OR p_confirm IS DISTINCT FROM true OR p_fail IS NULL OR p_mode IS NULL OR p_mode NOT IN('register','execute') THEN RETURN '{"status":"invalid"}'; END IF;
 writing:=p_action IN('create','edit'); reviewing:=p_action IN('approve','return');
 IF (writing AND NOT cs_v01019_fixture.valid_body(p_body)) OR (NOT writing AND p_body IS NOT NULL) OR (p_action='create' AND (p_source IS NULL OR p_category IS NULL OR length(btrim(p_category)) NOT BETWEEN 1 AND 80)) OR (p_action<>'create' AND (p_source IS NOT NULL OR p_category IS NOT NULL)) OR (reviewing AND (p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000)) OR (NOT reviewing AND p_reason IS NOT NULL) THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT a.id,a.role,a.epoch INTO who,actor_role,actor_epoch FROM cs_v01019_fixture.actor a JOIN cs_v01019_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role=CASE WHEN reviewing THEN 'reviewer' ELSE 'author' END FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01019_fixture.manifest WHERE id=1 FOR UPDATE;
 request_hash:=cs_v01019_fixture.digest(jsonb_build_array(p_action,p_id,p_expected,p_generation,p_body,p_source,p_category,btrim(p_reason)));
 SELECT * INTO ad FROM cs_v01019_fixture.admission x WHERE x.actor=who AND x.op=p_op FOR UPDATE;
 IF FOUND AND ad.state='closed' THEN RETURN jsonb_build_object('status','closed','op',p_op); END IF;
 IF p_mode='register' THEN
  IF ad.op IS NOT NULL THEN
   IF ad.epoch<>actor_epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
   IF ad.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
   RETURN jsonb_build_object('status',CASE WHEN ad.state='pending' AND ad.deadline<=man.tick THEN 'expired' ELSE ad.state END,'op',p_op);
  END IF;
  IF man.generation<>p_generation THEN RETURN '{"status":"generation-conflict"}'; END IF;
  IF EXISTS(SELECT 1 FROM cs_v01019_fixture.admission x WHERE x.actor=who AND x.state='pending') THEN RETURN '{"status":"pending-exists"}'; END IF;
  INSERT INTO cs_v01019_fixture.admission VALUES(who,p_op,actor_epoch,p_generation,request_hash,'pending',man.tick+60);
  IF p_fail THEN RAISE SQLSTATE 'P1011' USING MESSAGE='injected admission failure'; END IF;
  RETURN jsonb_build_object('status','pending','op',p_op);
 END IF;
 IF ad.op IS NULL THEN RETURN jsonb_build_object('status','unregistered'); END IF;
 IF ad.epoch<>actor_epoch THEN RETURN '{"status":"epoch-conflict"}'; END IF;
 IF ad.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
 IF man.generation<>p_generation THEN RETURN '{"status":"generation-conflict"}'; END IF;
 SELECT * INTO ar FROM cs_v01019_fixture.article WHERE id=p_id FOR UPDATE; exists_article:=FOUND;
 IF exists_article THEN
  SELECT * INTO STRICT src FROM cs_v01019_fixture.source WHERE id=ar.source_id FOR SHARE;
  IF src.retired OR src.release_id<>man.release_id OR ar.release_id<>man.release_id OR ar.generation<>man.generation OR src.fingerprint<>ar.fingerprint THEN RETURN '{"status":"source-stale"}'; END IF;
 END IF;
 SELECT * INTO rec FROM cs_v01019_fixture.receipt WHERE actor=who AND op=p_op;
 IF FOUND THEN
  IF rec.request_digest<>request_hash THEN RETURN '{"status":"receipt-conflict"}'; END IF;
  RETURN rec.result||'{"status":"duplicate"}'::jsonb;
 END IF;
 IF ad.state<>'pending' OR ad.deadline<=man.tick THEN RETURN '{"status":"expired"}'; END IF;
 IF p_action='create' THEN
  IF exists_article OR p_expected<>0 THEN RETURN '{"status":"revision-conflict"}'; END IF;
  SELECT * INTO src FROM cs_v01019_fixture.source WHERE id=p_source FOR SHARE;
  IF NOT FOUND OR src.retired OR src.release_id<>man.release_id THEN RETURN '{"status":"source-stale"}'; END IF;
  INSERT INTO cs_v01019_fixture.article(id,category,author,source_id,release_id,fingerprint,generation,revision,head,round,state) VALUES(p_id,btrim(p_category),who,src.id,src.release_id,src.fingerprint,man.generation,1,1,0,'draft') RETURNING * INTO ar;
 ELSE
  IF NOT exists_article OR ar.revision<>p_expected THEN RETURN '{"status":"revision-conflict"}'; END IF;
  IF NOT reviewing AND ar.author<>who THEN RETURN '{"status":"owner-conflict"}'; END IF;
  IF (NOT reviewing AND ar.state<>'draft') OR (reviewing AND (ar.state<>'in-review' OR ar.author=who)) THEN RETURN '{"status":"state-conflict"}'; END IF;
  SELECT * INTO STRICT ver FROM cs_v01019_fixture.version WHERE article_id=ar.id AND v=ar.head;
  IF ver.digest<>cs_v01019_fixture.digest(jsonb_build_array(ver.article_id,ver.v,ver.author,ver.source_id,ver.release_id,ver.fingerprint,ver.generation,ver.body)) OR ver.source_id<>ar.source_id OR ver.release_id<>ar.release_id OR ver.fingerprint<>ar.fingerprint OR ver.generation<>ar.generation THEN RETURN '{"status":"version-conflict"}'; END IF;
  ar.revision:=ar.revision+1;
  IF p_action='edit' THEN ar.head:=ar.head+1; END IF;
 END IF;
 IF writing THEN
  next_hash:=cs_v01019_fixture.digest(jsonb_build_array(ar.id,ar.head,who,ar.source_id,ar.release_id,ar.fingerprint,ar.generation,p_body));
  INSERT INTO cs_v01019_fixture.version VALUES(ar.id,ar.head,who,ar.source_id,ar.release_id,ar.fingerprint,ar.generation,p_body,next_hash);
 ELSE next_hash:=ver.digest;
 END IF;
 IF p_action='submit' THEN
  ar.round:=ar.round+1; ar.state:='in-review';
  INSERT INTO cs_v01019_fixture.submission VALUES(ar.id,ar.round,ar.head,next_hash,ar.revision,who);
 ELSIF reviewing THEN
  SELECT * INTO sub FROM cs_v01019_fixture.submission WHERE article_id=ar.id AND round=ar.round;
  IF NOT FOUND OR sub.v<>ar.head OR sub.digest<>next_hash OR sub.submit_revision<>ar.revision-1 OR sub.author=who OR EXISTS(SELECT 1 FROM cs_v01019_fixture.decision d WHERE d.article_id=ar.id AND d.round=ar.round) THEN RETURN '{"status":"review-binding"}'; END IF;
  INSERT INTO cs_v01019_fixture.decision VALUES(ar.id,ar.round,ar.head,next_hash,sub.submit_revision,ar.revision,who,CASE WHEN p_action='approve' THEN 'approved' ELSE 'returned' END,btrim(p_reason));
  ar.state:=CASE WHEN p_action='approve' THEN 'reviewed' ELSE 'draft' END;
 END IF;
 UPDATE cs_v01019_fixture.article SET revision=ar.revision,head=ar.head,round=ar.round,state=ar.state WHERE id=ar.id;
 UPDATE cs_v01019_fixture.manifest SET revision=man.revision+1 WHERE id=1;
 result:=jsonb_build_object('status','saved','id',ar.id,'revision',ar.revision,'version',ar.head,'round',ar.round,'state',ar.state,'generation',ar.generation);
 UPDATE cs_v01019_fixture.admission x SET state='committed' WHERE x.actor=who AND x.op=p_op;
 INSERT INTO cs_v01019_fixture.receipt VALUES(who,p_op,request_hash,result);
 IF p_fail THEN RAISE SQLSTATE 'P1011' USING MESSAGE='injected audit failure'; END IF;
 INSERT INTO cs_v01019_fixture.audit VALUES(man.revision+1,who,p_op,ar.id,ar.revision,p_action,ar.head,next_hash);
 RETURN result;
EXCEPTION WHEN SQLSTATE 'P1011' THEN RETURN '{"status":"injected"}';
END$$;
CREATE FUNCTION cs_v01019_fixture.status(p_session text,p_op text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; ae bigint; man cs_v01019_fixture.manifest%ROWTYPE; ad cs_v01019_fixture.admission%ROWTYPE;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT a.id,a.epoch INTO who,ae FROM cs_v01019_fixture.actor a JOIN cs_v01019_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role IN('author','reviewer') FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01019_fixture.manifest WHERE id=1 FOR SHARE;
 SELECT * INTO ad FROM cs_v01019_fixture.admission x WHERE x.actor=who AND x.op=p_op FOR SHARE;
 RETURN jsonb_build_object('op',p_op,'status',CASE WHEN ad.state='pending' AND ad.deadline<=man.tick THEN 'expired' ELSE coalesce(ad.state,'unknown') END);
END$$;
CREATE FUNCTION cs_v01019_fixture.operation(p_session text,p_op text,p_close boolean DEFAULT false,p_confirm boolean DEFAULT false,p_fail boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; ae bigint; man cs_v01019_fixture.manifest%ROWTYPE; ad cs_v01019_fixture.admission%ROWTYPE;
BEGIN
 IF p_op IS NULL OR p_op !~ '^[a-z][a-z0-9-]{0,63}$' OR p_close IS DISTINCT FROM true OR p_fail IS NULL OR p_confirm IS DISTINCT FROM true THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT a.id,a.epoch INTO who,ae FROM cs_v01019_fixture.actor a JOIN cs_v01019_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role IN('author','reviewer') FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01019_fixture.manifest WHERE id=1 FOR UPDATE;
 SELECT * INTO ad FROM cs_v01019_fixture.admission x WHERE x.actor=who AND x.op=p_op FOR UPDATE;
 IF p_close THEN
  IF ad.op IS NULL THEN INSERT INTO cs_v01019_fixture.admission VALUES(who,p_op,ae,NULL,NULL,'closed',NULL); ad.state:='closed';
  ELSIF ad.state='pending' THEN UPDATE cs_v01019_fixture.admission x SET state='closed' WHERE x.actor=who AND x.op=p_op; ad.state:='closed'; END IF;
  IF p_fail THEN RAISE SQLSTATE 'P1011' USING MESSAGE='injected close failure'; END IF;
 END IF;
 RETURN jsonb_build_object('op',p_op,'status',CASE WHEN ad.state='pending' AND ad.deadline<=man.tick THEN 'expired' ELSE coalesce(ad.state,'unknown') END);
EXCEPTION WHEN SQLSTATE 'P1011' THEN RETURN '{"status":"injected"}';
END$$;
CREATE FUNCTION cs_v01019_fixture.list_pending(p_session text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; man cs_v01019_fixture.manifest%ROWTYPE; items jsonb;
BEGIN
 SELECT a.id INTO who FROM cs_v01019_fixture.actor a JOIN cs_v01019_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND s.epoch=a.epoch AND s.aal=2 AND s.expires_at>clock_timestamp() AND a.role IN('author','reviewer') FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO STRICT man FROM cs_v01019_fixture.manifest WHERE id=1 FOR SHARE;
 SELECT coalesce(jsonb_agg(jsonb_build_object('op',x.op,'status',CASE WHEN x.deadline<=man.tick THEN 'expired' ELSE 'pending' END)),'[]'::jsonb) INTO items FROM cs_v01019_fixture.admission x WHERE x.actor=who AND x.state='pending';
 RETURN jsonb_build_object('status','ok','pending',items);
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v01019_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v01019_fixture.actor VALUES('a','author',1,true),('b','reviewer',1,true),('c','member',1,true),('d','author',1,true);
INSERT INTO cs_v01019_fixture.session VALUES('author','a',1,2,true,clock_timestamp()+interval '1 hour'),('reviewer','b',1,2,true,clock_timestamp()+interval '1 hour'),('member','c',1,2,true,clock_timestamp()+interval '1 hour'),('other','d',1,2,true,clock_timestamp()+interval '1 hour'),('low','a',1,1,true,clock_timestamp()+interval '1 hour'),('expired','a',1,2,true,clock_timestamp()-interval '1 second'),('old','a',0,2,true,clock_timestamp()+interval '1 hour'),('revoked','a',1,2,false,clock_timestamp()+interval '1 hour');
INSERT INTO cs_v01019_fixture.session VALUES('author2','a',1,2,true,clock_timestamp()+interval '1 hour'),('reviewer2','b',1,2,true,clock_timestamp()+interval '1 hour');
INSERT INTO cs_v01019_fixture.manifest VALUES(1,'demo-release',1,0,100);
INSERT INTO cs_v01019_fixture.source VALUES('guide','demo-release',repeat('a',64),false);
DO $$DECLARE b jsonb:='{"en":{"title":"Demo","answer":"First"},"zh":{"title":"测试","answer":"模拟"},"my":{"title":"စမ်းသပ်","answer":"စမ်းသပ်ချက်"}}'; b2 jsonb; t text; role_id text;
BEGIN
 b2:=jsonb_set(b,'{en,answer}','"Second"');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'execute')->>'status'='unregistered','unregistered mutation');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('member','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'register')->>'status'='denied','identity member');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'register')->>'status'='denied','identity reviewer');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('low','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'register')->>'status'='denied','identity low');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('old','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'register')->>'status'='denied','identity old');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('expired','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'register')->>'status'='denied','identity expired');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('revoked','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'register')->>'status'='denied','identity revoked');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('missing','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'register')->>'status'='denied','identity missing');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.status('author','late')->>'status'='unknown','unknown delivery');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('author','late',true,false,false)->>'status'='invalid','close confirmation');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('author','late',true,true,true)->>'status'='injected','close rollback');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.status('author','late')->>'status'='unknown','rollback no fence');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('author','late',true,true,false)->>'status'='closed','pre arrival close');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','demo',0,1,'late',true,b,'guide','General',NULL,false,'register')->>'status'='closed','late register fenced');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','demo',0,1,'late',true,b,'guide','General',NULL,false,'execute')->>'status'='closed','late execute fenced');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.status('other','late')->>'status'='unknown','other actor isolated');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','demo',0,1,'create',true,b,'guide','General',NULL,true,'register')->>'status'='injected','registration rollback');
 PERFORM cs_v01019_fixture.expect((SELECT count(*) FROM cs_v01019_fixture.admission x WHERE x.state='pending')=0,'no pending after rollback');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'register')->>'status'='pending','register create');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author2','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'register')->>'status'='pending','idempotent register');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','demo',0,1,'create',true,b2,'guide','General',NULL,false,'register')->>'status'='receipt-conflict','changed content register');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','demo',0,1,'other-op',true,b,'guide','General',NULL,false,'register')->>'status'='pending-exists','one pending');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.list_pending('author2')->'pending'='[{"op":"create","status":"pending"}]'::jsonb,'second session discovery');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.list_pending('other')->'pending'='[]'::jsonb,'other actor discovery');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.list_pending('member')->>'status'='denied','member discovery');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.recover('author','create','demo',0,1,'create',true,b,'guide','General',NULL)->>'status'='not-found','read before commit');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','demo',0,1,'create',true,b,'guide','General',NULL,true,'execute')->>'status'='injected','create rollback');
 PERFORM cs_v01019_fixture.expect((SELECT count(*) FROM cs_v01019_fixture.article)=0 AND (SELECT count(*) FROM cs_v01019_fixture.version)=0 AND (SELECT count(*) FROM cs_v01019_fixture.receipt)=0 AND (SELECT count(*) FROM cs_v01019_fixture.audit)=0 AND (SELECT revision FROM cs_v01019_fixture.manifest)=0 AND cs_v01019_fixture.status('author','create')->>'status'='pending','atomic rollback retains admission');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author2','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'execute')->>'status'='saved','create second session');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','demo',0,1,'create',true,b,'guide','General',NULL,false,'execute')->>'status'='duplicate','create replay');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.recover('author','create','demo',0,1,'create',true,b,'guide','General',NULL)->>'status'='duplicate','exact recovery');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.recover('author','create','demo',0,1,'create',true,b2,'guide','General',NULL)->>'status'='receipt-conflict','changed recovery');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('author','create',true,true,false)->>'status'='committed','committed close');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('other','edit','demo',1,1,'other-edit',true,b2,NULL,NULL,NULL,false,'register')->>'status'='pending','other edit registration');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('other','edit','demo',1,1,'other-edit',true,b2,NULL,NULL,NULL,false,'execute')->>'status'='owner-conflict','other edit denied');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('other','other-edit',true,true,false)->>'status'='closed','close other edit');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','submit','demo',1,1,'submit',true,NULL,NULL,NULL,NULL,false,'register')->>'status'='pending','submit register');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','submit','demo',1,1,'submit',true,NULL,NULL,NULL,NULL,false,'execute')->>'status'='saved','submit execute');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','edit','demo',2,1,'during-review',true,b2,NULL,NULL,NULL,false,'register')->>'status'='pending','review edit register');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','edit','demo',2,1,'during-review',true,b2,NULL,NULL,NULL,false,'execute')->>'status'='state-conflict','review edit denied');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('author','during-review',true,true,false)->>'status'='closed','review edit closure');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','return','demo',2,1,'self',true,NULL,NULL,NULL,'Reason',false,'register')->>'status'='denied','self review');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer','return','demo',2,1,'blank',true,NULL,NULL,NULL,' ',false,'register')->>'status'='invalid','blank reason');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer','return','demo',2,1,'return',true,NULL,NULL,NULL,'Clarify',false,'register')->>'status'='pending','return register');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.list_pending('reviewer2')->'pending'='[{"op":"return","status":"pending"}]'::jsonb,'reviewer second session');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer','return','demo',2,1,'return',true,NULL,NULL,NULL,'Changed',false,'execute')->>'status'='receipt-conflict','reason binding');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer','return','demo',2,1,'return',true,NULL,NULL,NULL,'Clarify',true,'execute')->>'status'='injected','review rollback');
 PERFORM cs_v01019_fixture.expect((SELECT count(*) FROM cs_v01019_fixture.decision)=0 AND (SELECT x.state='in-review' AND x.revision=2 FROM cs_v01019_fixture.article x WHERE x.id='demo') AND (SELECT count(*) FROM cs_v01019_fixture.receipt)=2 AND (SELECT count(*) FROM cs_v01019_fixture.audit)=2 AND cs_v01019_fixture.status('reviewer','return')->>'status'='pending','review rollback atomic');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer2','return','demo',2,1,'return',true,NULL,NULL,NULL,'Clarify',false,'execute')->>'status'='saved','return execute');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.recover('reviewer','return','demo',2,1,'return',true,NULL,NULL,NULL,'Clarify')->>'status'='duplicate','return recovery');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','edit','demo',3,1,'edit',true,b2,NULL,NULL,NULL,false,'register')->>'status'='pending','edit register');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','edit','demo',3,1,'edit',true,b2,NULL,NULL,NULL,false,'execute')->>'status'='saved','edit execute');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','edit','demo',3,1,'stale',true,b,NULL,NULL,NULL,false,'register')->>'status'='pending','stale register');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','edit','demo',3,1,'stale',true,b,NULL,NULL,NULL,false,'execute')->>'status'='revision-conflict','stale execute');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('author','stale',true,true,false)->>'status'='closed','stale closure');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','submit','demo',4,1,'resubmit',true,NULL,NULL,NULL,NULL,false,'register')->>'status'='pending','resubmit register');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','submit','demo',4,1,'resubmit',true,NULL,NULL,NULL,NULL,false,'execute')->>'status'='saved','resubmit execute');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer','approve','demo',5,1,'approve',true,NULL,NULL,NULL,'Reviewed',false,'register')->>'status'='pending','approve register');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer2','approve','demo',5,1,'approve',true,NULL,NULL,NULL,'Reviewed',false,'execute')->>'status'='saved','approve execute');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.recover('reviewer','approve','demo',5,1,'approve',true,NULL,NULL,NULL,'Reviewed')->>'status'='duplicate','approval recovery');
 PERFORM cs_v01019_fixture.expect((SELECT count(*) FROM cs_v01019_fixture.decision)=2 AND (SELECT count(*) FROM cs_v01019_fixture.submission)=2,'two review rounds');
 PERFORM cs_v01019_fixture.expect((SELECT x.outcome='returned' AND x.reason='Clarify' AND x.v=1 AND x.decision_revision=3 FROM cs_v01019_fixture.decision x WHERE x.article_id='demo' AND x.round=1),'first decision');
 PERFORM cs_v01019_fixture.expect((SELECT x.outcome='approved' AND x.reason='Reviewed' AND x.v=2 AND x.decision_revision=6 FROM cs_v01019_fixture.decision x WHERE x.article_id='demo' AND x.round=2),'second decision');
 PERFORM cs_v01019_fixture.expect((SELECT x.body=b FROM cs_v01019_fixture.version x WHERE x.article_id='demo' AND x.v=1) AND (SELECT x.body=b2 FROM cs_v01019_fixture.version x WHERE x.article_id='demo' AND x.v=2),'history content');
 PERFORM cs_v01019_fixture.expect((SELECT count(*) FROM cs_v01019_fixture.decision d JOIN cs_v01019_fixture.version v ON v.article_id=d.article_id AND v.v=d.v AND v.digest=d.digest)=2,'history digest');
 PERFORM cs_v01019_fixture.expect((SELECT x.state='reviewed' AND NOT x.publication_allowed FROM cs_v01019_fixture.article x WHERE x.id='demo'),'not published');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer','publish','demo',6,1,'publish',true,NULL,NULL,NULL,NULL,false,'execute')->>'status'='invalid','no publish');
 PERFORM cs_v01019_fixture.expect((SELECT count(*) FROM cs_v01019_fixture.receipt)=6 AND (SELECT count(*) FROM cs_v01019_fixture.audit)=6 AND (SELECT count(*) FROM cs_v01019_fixture.admission x WHERE x.state='committed')=6 AND (SELECT revision FROM cs_v01019_fixture.manifest)=6,'six atomic writes');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','next',0,1,'expire',true,b,'guide','General',NULL,false,'register')->>'status'='pending','expiry register');
 UPDATE cs_v01019_fixture.manifest SET tick=160 WHERE id=1;
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.status('author2','expire')->>'status'='expired','deadline');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','next',0,1,'expire',true,b,'guide','General',NULL,false,'execute')->>'status'='expired','expired execute');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','next',0,1,'new-op',true,b,'guide','General',NULL,false,'register')->>'status'='pending-exists','expired pending blocks');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('author2','expire',true,true,false)->>'status'='closed','expired close');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author','create','next',0,1,'epoch',true,b,'guide','General',NULL,false,'register')->>'status'='pending','epoch register');
 UPDATE cs_v01019_fixture.actor SET epoch=2 WHERE id='a';
 UPDATE cs_v01019_fixture.session SET epoch=2 WHERE id='author2';
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.status('author','epoch')->>'status'='denied','old identity');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.status('author2','epoch')->>'status'='pending','new identity discovery');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author2','create','next',0,1,'epoch',true,b,'guide','General',NULL,false,'execute')->>'status'='epoch-conflict','epoch execute denied');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('author2','epoch',true,true,false)->>'status'='closed','epoch close');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author2','create','next',0,1,'retire',true,b,'guide','General',NULL,false,'register')->>'status'='pending','retirement register');
 UPDATE cs_v01019_fixture.source SET retired=true WHERE id='guide';
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author2','create','next',0,1,'retire',true,b,'guide','General',NULL,false,'execute')->>'status'='source-stale','retired execute');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.recover('reviewer','approve','demo',5,1,'approve',true,NULL,NULL,NULL,'Reviewed')->>'status'='source-stale','retired recover');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.status('reviewer','approve')->>'status'='committed','minimal status survives');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('author2','retire',true,true,false)->>'status'='closed','retirement close');
 UPDATE cs_v01019_fixture.manifest SET generation=2 WHERE id=1;
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('author2','create','next',0,1,'old-gen',true,b,'guide','General',NULL,false,'register')->>'status'='generation-conflict','generation denial');
 FOREACH t IN ARRAY ARRAY['version','submission','decision','receipt','audit','admission'] LOOP
  BEGIN EXECUTE format('DELETE FROM cs_v01019_fixture.%I',t); RAISE EXCEPTION 'missing guard'; EXCEPTION WHEN SQLSTATE 'P1012' THEN PERFORM cs_v01019_fixture.expect(true,'immutable '||t); END;
 END LOOP;
 BEGIN UPDATE cs_v01019_fixture.admission SET state='pending' WHERE actor='a' AND op='create'; RAISE EXCEPTION 'terminal reopened'; EXCEPTION WHEN SQLSTATE 'P1012' THEN PERFORM cs_v01019_fixture.expect(true,'terminal immutable'); END;
 BEGIN UPDATE cs_v01019_fixture.source SET retired=false WHERE id='guide'; RAISE EXCEPTION 'retirement reversed'; EXCEPTION WHEN SQLSTATE 'P1012' THEN PERFORM cs_v01019_fixture.expect(true,'source immutable'); END;
 FOREACH role_id IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  PERFORM cs_v01019_fixture.expect(NOT has_schema_privilege(role_id,'cs_v01019_fixture','USAGE') AND NOT has_table_privilege(role_id,'cs_v01019_fixture.admission','SELECT') AND NOT has_function_privilege(role_id,'cs_v01019_fixture.change(text,text,text,bigint,bigint,text,boolean,jsonb,text,text,text,boolean,text)','EXECUTE') AND NOT has_function_privilege(role_id,'cs_v01019_fixture.operation(text,text,boolean,boolean,boolean)','EXECUTE') AND NOT has_function_privilege(role_id,'cs_v01019_fixture.list_pending(text)','EXECUTE'),'no runtime grants '||role_id);
 END LOOP;
 PERFORM cs_v01019_fixture.expect((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v01019_fixture' AND c.relkind='r' AND c.relrowsecurity)=11,'RLS');
 PERFORM cs_v01019_fixture.expect(NOT has_function_privilege('authenticated','cs_v01019_fixture.recover(text,text,text,bigint,bigint,text,boolean,jsonb,text,text,text)','EXECUTE') AND NOT has_function_privilege('authenticated','cs_v01019_fixture.status(text,text)','EXECUTE'),'independent reader private');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.operation('reviewer','approve',false,false,false)->>'status'='invalid','mixed status denied');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.change('reviewer','approve','demo',5,1,'approve',true,NULL,NULL,NULL,'Reviewed',false,'recover')->>'status'='invalid','mixed recovery denied');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.status('member','approve')->>'status'='denied','member status denied');
 PERFORM cs_v01019_fixture.expect(cs_v01019_fixture.recover('member','approve','demo',5,1,'approve',true,NULL,NULL,NULL,'Reviewed')->>'status'='denied','member recovery denied');
 PERFORM cs_v01019_fixture.expect((SELECT count(*) FROM cs_v01019_fixture.receipt)=6 AND (SELECT count(*) FROM cs_v01019_fixture.audit)=6,'read paths no extra writes');
 SET CONSTRAINTS ALL IMMEDIATE;
 PERFORM cs_v01019_fixture.expect((SELECT count(*) FROM cs_v01019_fixture.article a JOIN cs_v01019_fixture.version v ON v.article_id=a.id AND v.v=a.head)=1,'head FK');
END$$;
ROLLBACK;
SELECT to_regnamespace('cs_v01019_fixture') IS NULL AS fixture_removed;
