-- V0.1.1 synthetic knowledge base fixture. NOT a migration or live interface.
-- Execute only with explicit approval in Auth-Staging; no real records or credentials.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA mmh_cs_v011_fixture;
REVOKE ALL ON SCHEMA mmh_cs_v011_fixture FROM PUBLIC;
CREATE TABLE mmh_cs_v011_fixture.actor (
 token text PRIMARY KEY, actor_id uuid NOT NULL, role text NOT NULL CHECK(role IN ('editor','reviewer')),
 active boolean NOT NULL, aal integer NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE mmh_cs_v011_fixture.source (
 id text PRIMARY KEY, current_version text NOT NULL CHECK(char_length(current_version) BETWEEN 1 AND 64)
);
CREATE TABLE mmh_cs_v011_fixture.article (
 id uuid PRIMARY KEY, category text NOT NULL CHECK(category IN ('Registration & Login','Account & Security','Transactions','Investment','Cash Flow','Analyze','Budget','Future Assets','Report','Exchange & Market','Business Management','Settings','Email & Notifications','Installation & Tutorials','FAQ & Troubleshooting')),
 product text NOT NULL CHECK(product IN ('personal','business','shared'))
);
CREATE TABLE mmh_cs_v011_fixture.revision (
 article_id uuid NOT NULL REFERENCES mmh_cs_v011_fixture.article(id) ON DELETE CASCADE,
 lang text NOT NULL CHECK(lang IN ('zh','en','my')), rev bigint NOT NULL CHECK(rev BETWEEN 1 AND 9007199254740991),
 state text NOT NULL CHECK(state IN ('draft','review','approved','published','disabled')),
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 120),
 body text NOT NULL CHECK(char_length(btrim(body)) BETWEEN 1 AND 5000),
 source_id text NOT NULL REFERENCES mmh_cs_v011_fixture.source(id),
 source_version text NOT NULL CHECK(char_length(source_version) BETWEEN 1 AND 64),
 author uuid NOT NULL, reviewer uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(article_id,lang,rev),
 CHECK ((state IN ('draft','review') AND reviewer IS NULL) OR (state IN ('approved','published','disabled') AND reviewer IS NOT NULL AND reviewer<>author))
);
CREATE TABLE mmh_cs_v011_fixture.head (
 article_id uuid NOT NULL, lang text NOT NULL, rev bigint NOT NULL,
 PRIMARY KEY(article_id,lang),
 FOREIGN KEY(article_id,lang,rev) REFERENCES mmh_cs_v011_fixture.revision(article_id,lang,rev) ON DELETE CASCADE
);
ALTER TABLE mmh_cs_v011_fixture.actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v011_fixture.source ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v011_fixture.article ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v011_fixture.revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v011_fixture.head ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_cs_v011_fixture FROM PUBLIC;
-- Owner-executed assertions; synthetic role gate only, not live MFA/RLS validation.
CREATE FUNCTION mmh_cs_v011_fixture.require_actor(p_token text,p_role text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_actor uuid;
BEGIN
 SELECT a.actor_id INTO v_actor FROM mmh_cs_v011_fixture.actor a WHERE a.token=p_token AND a.role=p_role AND a.active AND a.aal=2 AND a.expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 RETURN v_actor;
END $$;
CREATE FUNCTION mmh_cs_v011_fixture.save_draft(p_token text,p_id uuid,p_lang text,p_expected bigint,p_title text,p_body text,p_source text,p_source_version text)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_actor uuid; v_current bigint; v_next bigint;
BEGIN
 v_actor:=mmh_cs_v011_fixture.require_actor(p_token,'editor');
 IF p_id IS NULL OR p_lang IS NULL OR p_lang NOT IN ('zh','en','my') OR p_expected IS NULL OR p_expected<0 OR p_expected>=9007199254740991
 OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 5000
 OR p_source_version IS NULL OR char_length(p_source_version) NOT BETWEEN 1 AND 64 THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM mmh_cs_v011_fixture.article a WHERE a.id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM mmh_cs_v011_fixture.source s WHERE s.id=p_source FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 SELECT h.rev INTO v_current FROM mmh_cs_v011_fixture.head h WHERE h.article_id=p_id AND h.lang=p_lang;
 IF coalesce(v_current,0)<>p_expected THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40001'; END IF;
 v_next:=p_expected+1;
 INSERT INTO mmh_cs_v011_fixture.revision(article_id,lang,rev,state,title,body,source_id,source_version,author)
 VALUES(p_id,p_lang,v_next,'draft',btrim(p_title),btrim(p_body),p_source,p_source_version,v_actor);
 INSERT INTO mmh_cs_v011_fixture.head(article_id,lang,rev) VALUES(p_id,p_lang,v_next)
 ON CONFLICT ON CONSTRAINT head_pkey DO UPDATE SET rev=excluded.rev;
 RETURN v_next;
END $$;
CREATE FUNCTION mmh_cs_v011_fixture.transition(p_token text,p_id uuid,p_lang text,p_expected bigint,p_action text,p_restore bigint DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_actor uuid; v_row mmh_cs_v011_fixture.revision%ROWTYPE; v_old mmh_cs_v011_fixture.revision%ROWTYPE;
 v_state text; v_reviewer uuid; v_author uuid; v_source_version text; v_next bigint;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('submit','approve','publish','disable','restore') OR p_expected IS NULL OR p_expected<1 OR p_expected>=9007199254740991
 THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 v_actor:=mmh_cs_v011_fixture.require_actor(p_token,CASE WHEN p_action IN ('submit','restore') THEN 'editor' ELSE 'reviewer' END);
 PERFORM 1 FROM mmh_cs_v011_fixture.article a WHERE a.id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40001'; END IF;
 SELECT r.* INTO v_row FROM mmh_cs_v011_fixture.head h JOIN mmh_cs_v011_fixture.revision r
 ON (r.article_id,r.lang,r.rev)=(h.article_id,h.lang,h.rev) WHERE h.article_id=p_id AND h.lang=p_lang;
 IF NOT FOUND OR v_row.rev<>p_expected THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40001'; END IF;
 v_old:=v_row; v_author:=v_row.author; v_reviewer:=v_row.reviewer;
 IF p_action IN ('approve','publish') THEN
  SELECT s.current_version INTO v_source_version FROM mmh_cs_v011_fixture.source s WHERE s.id=v_row.source_id FOR SHARE;
  IF v_source_version IS DISTINCT FROM v_row.source_version THEN RAISE EXCEPTION 'stale' USING ERRCODE='23514'; END IF;
 END IF;
 IF p_action='submit' AND v_row.state='draft' THEN v_state:='review';
 ELSIF p_action='approve' AND v_row.state='review' AND v_actor<>v_row.author THEN v_state:='approved'; v_reviewer:=v_actor;
 ELSIF p_action='publish' AND v_row.state='approved' AND v_actor=v_row.reviewer THEN v_state:='published';
 ELSIF p_action='disable' AND v_row.state='published' THEN v_state:='disabled';
 ELSIF p_action='restore' THEN
  SELECT r.* INTO v_old FROM mmh_cs_v011_fixture.revision r WHERE r.article_id=p_id AND r.lang=p_lang AND r.rev=p_restore AND r.state='published';
  IF NOT FOUND THEN RAISE EXCEPTION 'state' USING ERRCODE='23514'; END IF;
  v_state:='draft'; v_author:=v_actor; v_reviewer:=NULL;
 ELSE RAISE EXCEPTION 'state' USING ERRCODE='23514'; END IF;
 v_next:=p_expected+1;
 INSERT INTO mmh_cs_v011_fixture.revision(article_id,lang,rev,state,title,body,source_id,source_version,author,reviewer)
 VALUES(p_id,p_lang,v_next,v_state,v_old.title,v_old.body,v_old.source_id,v_old.source_version,v_author,v_reviewer);
 UPDATE mmh_cs_v011_fixture.head h SET rev=v_next WHERE h.article_id=p_id AND h.lang=p_lang;
 RETURN v_next;
END $$;
CREATE FUNCTION mmh_cs_v011_fixture.retrieve(p_lang text,p_product text,p_query text)
RETURNS TABLE(article_id uuid,rev bigint,title text,body text,source_id text,source_version text,kind text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT r.article_id,r.rev,r.title,r.body,r.source_id,r.source_version,'untrusted_knowledge_data'::text
 FROM mmh_cs_v011_fixture.head h JOIN mmh_cs_v011_fixture.revision r ON (r.article_id,r.lang,r.rev)=(h.article_id,h.lang,h.rev)
 JOIN mmh_cs_v011_fixture.article a ON a.id=r.article_id JOIN mmh_cs_v011_fixture.source s ON s.id=r.source_id
 WHERE p_lang IN ('zh','en','my') AND p_product IN ('personal','business') AND char_length(btrim(p_query)) BETWEEN 1 AND 100
 AND r.lang=p_lang AND r.state='published' AND r.reviewer IS NOT NULL AND s.current_version=r.source_version
 AND a.product IN (p_product,'shared') AND (strpos(lower(r.title),lower(btrim(p_query)))>0 OR strpos(lower(r.body),lower(btrim(p_query)))>0)
 ORDER BY r.article_id LIMIT 5
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_cs_v011_fixture FROM PUBLIC;
INSERT INTO mmh_cs_v011_fixture.actor VALUES
 ('editor','00000000-0000-4000-8000-000000000001','editor',true,2,'infinity'),
 ('reviewer','00000000-0000-4000-8000-000000000002','reviewer',true,2,'infinity'),
 ('other-reviewer','00000000-0000-4000-8000-000000000003','reviewer',true,2,'infinity'),
 ('self-review','00000000-0000-4000-8000-000000000001','reviewer',true,2,'infinity'),
 ('low','00000000-0000-4000-8000-000000000004','editor',true,1,'infinity');
INSERT INTO mmh_cs_v011_fixture.source VALUES('mock-source','1');
INSERT INTO mmh_cs_v011_fixture.article VALUES
 ('10000000-0000-4000-8000-000000000001','Settings','personal'),
 ('10000000-0000-4000-8000-000000000002','FAQ & Troubleshooting','shared');
DO $test$
DECLARE a uuid:='10000000-0000-4000-8000-000000000001'; b uuid:='10000000-0000-4000-8000-000000000002'; v bigint; n int;
BEGIN
 v:=mmh_cs_v011_fixture.save_draft('editor',a,'zh',0,'Mock title','Mock body','mock-source','1');
 IF v<>1 THEN RAISE EXCEPTION 'T01'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','mock')) THEN RAISE EXCEPTION 'T02'; END IF;
 BEGIN PERFORM mmh_cs_v011_fixture.save_draft('low',a,'en',0,'Mock','Mock','mock-source','1'); RAISE EXCEPTION 'T03'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM mmh_cs_v011_fixture.save_draft('editor',a,'fr',0,'Mock','Mock','mock-source','1'); RAISE EXCEPTION 'T04'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM mmh_cs_v011_fixture.save_draft('editor',a,'en',0,'Mock',repeat('x',5001),'mock-source','1'); RAISE EXCEPTION 'T05'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM mmh_cs_v011_fixture.transition('reviewer',a,'zh',1,'publish'); RAISE EXCEPTION 'T06'; EXCEPTION WHEN check_violation THEN NULL; END;
 v:=mmh_cs_v011_fixture.transition('editor',a,'zh',1,'submit');
 IF v<>2 OR EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','mock')) THEN RAISE EXCEPTION 'T07'; END IF;
 BEGIN PERFORM mmh_cs_v011_fixture.transition('editor',a,'zh',2,'approve'); RAISE EXCEPTION 'T08'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM mmh_cs_v011_fixture.transition('self-review',a,'zh',2,'approve'); RAISE EXCEPTION 'T09'; EXCEPTION WHEN check_violation THEN NULL; END;
 v:=mmh_cs_v011_fixture.transition('reviewer',a,'zh',2,'approve');
 IF v<>3 OR EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','mock')) THEN RAISE EXCEPTION 'T10'; END IF;
 BEGIN PERFORM mmh_cs_v011_fixture.transition('other-reviewer',a,'zh',3,'publish'); RAISE EXCEPTION 'T11'; EXCEPTION WHEN check_violation THEN NULL; END;
 v:=mmh_cs_v011_fixture.transition('reviewer',a,'zh',3,'publish');
 IF v<>4 OR NOT EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','mock') q WHERE q.article_id=a AND q.rev=4 AND q.kind='untrusted_knowledge_data') THEN RAISE EXCEPTION 'T12'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','business','mock')) THEN RAISE EXCEPTION 'T13'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('en','personal','mock')) THEN RAISE EXCEPTION 'T14'; END IF;
 v:=mmh_cs_v011_fixture.save_draft('editor',a,'en',0,'Mock English','Mock body','mock-source','1');
 IF v<>1 OR EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('en','personal','mock')) THEN RAISE EXCEPTION 'T15'; END IF;
 v:=mmh_cs_v011_fixture.save_draft('editor',a,'my',0,'Mock Myanmar','Mock body','mock-source','1');
 IF v<>1 OR (SELECT count(*) FROM mmh_cs_v011_fixture.head WHERE article_id=a)<>3 THEN RAISE EXCEPTION 'T16'; END IF;
 BEGIN PERFORM mmh_cs_v011_fixture.save_draft('editor',a,'zh',1,'Old','Old','mock-source','1'); RAISE EXCEPTION 'T17'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 UPDATE mmh_cs_v011_fixture.source SET current_version='2' WHERE id='mock-source';
 IF EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','mock')) THEN RAISE EXCEPTION 'T18'; END IF;
 v:=mmh_cs_v011_fixture.transition('editor',a,'en',1,'submit');
 BEGIN PERFORM mmh_cs_v011_fixture.transition('reviewer',a,'en',2,'approve'); RAISE EXCEPTION 'T19'; EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE mmh_cs_v011_fixture.source SET current_version='1' WHERE id='mock-source';
 v:=mmh_cs_v011_fixture.transition('reviewer',a,'zh',4,'disable');
 IF v<>5 OR EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','mock')) THEN RAISE EXCEPTION 'T20'; END IF;
 v:=mmh_cs_v011_fixture.transition('editor',a,'zh',5,'restore',4);
 IF v<>6 OR EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','mock')) THEN RAISE EXCEPTION 'T21'; END IF;
 BEGIN PERFORM mmh_cs_v011_fixture.transition('editor',a,'zh',6,'restore',2); RAISE EXCEPTION 'T22'; EXCEPTION WHEN check_violation THEN NULL; END;
 v:=mmh_cs_v011_fixture.transition('editor',a,'zh',6,'submit');
 v:=mmh_cs_v011_fixture.transition('reviewer',a,'zh',7,'approve');
 UPDATE mmh_cs_v011_fixture.source SET current_version='2' WHERE id='mock-source';
 BEGIN PERFORM mmh_cs_v011_fixture.transition('reviewer',a,'zh',8,'publish'); RAISE EXCEPTION 'T23'; EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE mmh_cs_v011_fixture.source SET current_version='1' WHERE id='mock-source';
 v:=mmh_cs_v011_fixture.transition('reviewer',a,'zh',8,'publish');
 v:=mmh_cs_v011_fixture.save_draft('editor',a,'zh',9,'Updated','Mock body new','mock-source','1');
 IF v<>10 OR EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','mock')) THEN RAISE EXCEPTION 'T24'; END IF;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.revision r WHERE r.article_id=a AND r.lang='zh' AND r.rev=4 AND r.state='published') THEN RAISE EXCEPTION 'T25'; END IF;
 v:=mmh_cs_v011_fixture.save_draft('editor',b,'zh',0,'Mock shared','Mock body','mock-source','1');
 v:=mmh_cs_v011_fixture.transition('editor',b,'zh',1,'submit'); v:=mmh_cs_v011_fixture.transition('reviewer',b,'zh',2,'approve'); v:=mmh_cs_v011_fixture.transition('reviewer',b,'zh',3,'publish');
 IF (SELECT count(*) FROM mmh_cs_v011_fixture.retrieve('zh','business','mock'))<>1 OR (SELECT count(*) FROM mmh_cs_v011_fixture.retrieve('zh','personal','mock'))<>1 THEN RAISE EXCEPTION 'T26'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','unmatched')) THEN RAISE EXCEPTION 'T27'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','')) THEN RAISE EXCEPTION 'T28'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v011_fixture.retrieve('zh','personal','%')) THEN RAISE EXCEPTION 'T29'; END IF;
 UPDATE mmh_cs_v011_fixture.actor SET active=false WHERE token='editor';
 BEGIN PERFORM mmh_cs_v011_fixture.save_draft('editor',b,'en',0,'Mock','Mock','mock-source','1'); RAISE EXCEPTION 'T30'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE mmh_cs_v011_fixture.actor SET expires_at=clock_timestamp()-interval '1 second' WHERE token='reviewer';
 BEGIN PERFORM mmh_cs_v011_fixture.transition('reviewer',b,'zh',4,'disable'); RAISE EXCEPTION 'T31'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='mmh_cs_v011_fixture' AND c.relkind='r' AND c.relrowsecurity;
 IF n<>5 THEN RAISE EXCEPTION 'T32'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='mmh_cs_v011_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T33'; END IF;
 RAISE NOTICE '33 fixture checks passed only if this block actually executes';
END $test$;
ROLLBACK;
SELECT to_regnamespace('mmh_cs_v011_fixture') IS NULL AS fixture_schema_removed;
