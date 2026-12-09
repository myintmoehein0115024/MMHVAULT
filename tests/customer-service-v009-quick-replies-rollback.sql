-- V0.0.9 isolated test fixture only. NOT a migration or exposed API.
-- Run in explicitly approved Auth-Staging only. Synthetic identities and contents.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA mmh_cs_v009_fixture;
REVOKE ALL ON SCHEMA mmh_cs_v009_fixture FROM PUBLIC;
CREATE TABLE mmh_cs_v009_fixture.staff (
 id uuid PRIMARY KEY, active boolean NOT NULL, expires_at timestamptz,
 revoked_at timestamptz, CHECK (NOT active OR revoked_at IS NULL)
);
CREATE TABLE mmh_cs_v009_fixture.session_fixture (
 token text PRIMARY KEY, staff_id uuid NOT NULL, active boolean NOT NULL,
 aal integer NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE mmh_cs_v009_fixture.template (
 staff_id uuid NOT NULL REFERENCES mmh_cs_v009_fixture.staff(id) ON DELETE CASCADE,
 id uuid NOT NULL, lang text NOT NULL CHECK (lang IN ('zh','en','my')),
 body text, revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
 deleted boolean NOT NULL DEFAULT false,
 PRIMARY KEY (staff_id,id),
 CHECK ((deleted AND body IS NULL) OR (NOT deleted AND body IS NOT NULL AND char_length(body) BETWEEN 1 AND 300 AND body=btrim(body)))
);
CREATE UNIQUE INDEX template_live_text ON mmh_cs_v009_fixture.template(staff_id,lang,body) WHERE NOT deleted;
CREATE TABLE mmh_cs_v009_fixture.operation (
 staff_id uuid NOT NULL REFERENCES mmh_cs_v009_fixture.staff(id) ON DELETE CASCADE,
 op_id uuid NOT NULL, payload jsonb NOT NULL, result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(staff_id,op_id)
);
ALTER TABLE mmh_cs_v009_fixture.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v009_fixture.session_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v009_fixture.template ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v009_fixture.operation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_cs_v009_fixture FROM PUBLIC;
-- Fixture owner runs assertions; simulated role tokens do not establish live RLS/MFA.
CREATE FUNCTION mmh_cs_v009_fixture.require_staff(p_token text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_owner uuid;
BEGIN
 SELECT s.staff_id INTO v_owner FROM mmh_cs_v009_fixture.session_fixture s
 WHERE s.token=p_token AND s.active AND s.aal=2 AND s.expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 -- Staff row is the serialization gate for template changes and per-language limits.
 PERFORM 1 FROM mmh_cs_v009_fixture.staff g WHERE g.id=v_owner AND g.active AND g.revoked_at IS NULL
 AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp()) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 RETURN v_owner;
END $$;
CREATE FUNCTION mmh_cs_v009_fixture.list_templates(p_token text,p_lang text)
RETURNS TABLE(id uuid,lang text,body text,revision bigint)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_owner uuid;
BEGIN
 v_owner:=mmh_cs_v009_fixture.require_staff(p_token);
 IF p_lang IS NULL OR p_lang NOT IN ('zh','en','my') THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT t.id,t.lang,t.body,t.revision FROM mmh_cs_v009_fixture.template t
 WHERE t.staff_id=v_owner AND t.lang=p_lang AND NOT t.deleted ORDER BY t.id;
END $$;
CREATE FUNCTION mmh_cs_v009_fixture.mutate(p_token text,p_op uuid,p_id uuid,p_lang text,p_action text,p_expected bigint,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_owner uuid; v_body text; v_payload jsonb; v_previous jsonb; v_result jsonb;
 v_old mmh_cs_v009_fixture.template%ROWTYPE; v_exists boolean;
BEGIN
 v_owner:=mmh_cs_v009_fixture.require_staff(p_token);
 IF p_op IS NULL OR p_id IS NULL OR p_lang IS NULL OR p_lang NOT IN ('zh','en','my')
 OR p_action IS NULL OR p_action NOT IN ('add','edit','delete') OR p_expected IS NULL
 OR p_expected<0 OR p_expected>=9007199254740991 THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 v_body:=CASE WHEN p_action='delete' THEN NULL ELSE btrim(p_body) END;
 IF p_action<>'delete' AND (v_body IS NULL OR char_length(v_body) NOT BETWEEN 1 AND 300)
 THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 v_payload:=jsonb_build_array(p_id,p_lang,p_action,p_expected,v_body);
 SELECT o.payload,o.result INTO v_previous,v_result FROM mmh_cs_v009_fixture.operation o
 WHERE o.staff_id=v_owner AND o.op_id=p_op;
 IF FOUND THEN
  IF v_previous IS DISTINCT FROM v_payload THEN RAISE EXCEPTION 'operation conflict' USING ERRCODE='23505'; END IF;
  RETURN v_result||jsonb_build_object('replayed',true);
 END IF;
 SELECT * INTO v_old FROM mmh_cs_v009_fixture.template t WHERE t.staff_id=v_owner AND t.id=p_id;
 v_exists:=FOUND;
 IF p_action='add' THEN
  IF v_exists OR p_expected<>0 THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='40001'; END IF;
  IF (SELECT count(*) FROM mmh_cs_v009_fixture.template t WHERE t.staff_id=v_owner AND t.lang=p_lang AND NOT t.deleted)>=12
  THEN RAISE EXCEPTION 'template limit' USING ERRCODE='23514'; END IF;
 ELSE
  IF NOT v_exists OR v_old.deleted OR v_old.lang<>p_lang OR v_old.revision<>p_expected
  THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='40001'; END IF;
 END IF;
 IF p_action='add' THEN
  INSERT INTO mmh_cs_v009_fixture.template(staff_id,id,lang,body,revision) VALUES(v_owner,p_id,p_lang,v_body,1);
 ELSE
  UPDATE mmh_cs_v009_fixture.template t SET body=v_body,revision=p_expected+1,deleted=(p_action='delete')
  WHERE t.staff_id=v_owner AND t.id=p_id;
 END IF;
 v_result:=jsonb_build_object('id',p_id,'lang',p_lang,'revision',p_expected+1,'deleted',p_action='delete');
 INSERT INTO mmh_cs_v009_fixture.operation(staff_id,op_id,payload,result) VALUES(v_owner,p_op,v_payload,v_result);
 RETURN v_result||jsonb_build_object('replayed',false);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_cs_v009_fixture FROM PUBLIC;
INSERT INTO mmh_cs_v009_fixture.staff VALUES
 ('00000000-0000-4000-8000-000000000001',true,NULL,NULL),
 ('00000000-0000-4000-8000-000000000002',true,NULL,NULL);
INSERT INTO mmh_cs_v009_fixture.session_fixture VALUES
 ('a1','00000000-0000-4000-8000-000000000001',true,2,'infinity'),
 ('a2','00000000-0000-4000-8000-000000000001',true,2,'infinity'),
 ('b1','00000000-0000-4000-8000-000000000002',true,2,'infinity'),
 ('low','00000000-0000-4000-8000-000000000001',true,1,'infinity'),
 ('member','00000000-0000-4000-8000-000000000099',true,2,'infinity');
DO $test$
DECLARE
 a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002';
 t1 uuid:='10000000-0000-4000-8000-000000000001'; t2 uuid:='10000000-0000-4000-8000-000000000002';
 t3 uuid:='10000000-0000-4000-8000-000000000003'; t4 uuid:='10000000-0000-4000-8000-000000000004';
 o1 uuid:='20000000-0000-4000-8000-000000000001'; o2 uuid:='20000000-0000-4000-8000-000000000002';
 o3 uuid:='20000000-0000-4000-8000-000000000003'; o4 uuid:='20000000-0000-4000-8000-000000000004';
 o5 uuid:='20000000-0000-4000-8000-000000000005'; o6 uuid:='20000000-0000-4000-8000-000000000006';
 v jsonb; n int; i int;
BEGIN
 IF EXISTS(SELECT 1 FROM mmh_cs_v009_fixture.list_templates('a1','zh')) THEN RAISE EXCEPTION 'T01'; END IF;
 v:=mmh_cs_v009_fixture.mutate('a1',o1,t1,'zh','add',0,'Mock text');
 IF v->>'revision' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'T02'; END IF;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v009_fixture.list_templates('a2','zh') t WHERE t.body='Mock text') THEN RAISE EXCEPTION 'T03'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v009_fixture.list_templates('b1','zh')) THEN RAISE EXCEPTION 'T04'; END IF;
 v:=mmh_cs_v009_fixture.mutate('b1',o1,t1,'zh','add',0,'Mock text');
 IF v->>'revision' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'T05'; END IF;
 v:=mmh_cs_v009_fixture.mutate('a2',o1,t1,'zh','add',0,'Mock text');
 IF v->>'replayed' IS DISTINCT FROM 'true' OR (SELECT count(*) FROM mmh_cs_v009_fixture.list_templates('a1','zh'))<>1 THEN RAISE EXCEPTION 'T06'; END IF;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o1,t1,'zh','add',0,'Different'); RAISE EXCEPTION 'T07'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o2,t2,'zh','add',0,'Mock text'); RAISE EXCEPTION 'T08'; EXCEPTION WHEN unique_violation THEN NULL; END;
 v:=mmh_cs_v009_fixture.mutate('a1',o3,t3,'en','add',0,'Mock text');
 IF v->>'revision' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'T09'; END IF;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o4,t4,'fr','add',0,'Mock'); RAISE EXCEPTION 'T10'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o4,t4,'zh','add',0,' '); RAISE EXCEPTION 'T11'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o4,t4,'zh','add',0,repeat('x',301)); RAISE EXCEPTION 'T12'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 v:=mmh_cs_v009_fixture.mutate('a2',o4,t1,'zh','edit',1,'Updated');
 IF v->>'revision' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'T13'; END IF;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o5,t1,'zh','edit',1,'Stale'); RAISE EXCEPTION 'T14'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 v:=mmh_cs_v009_fixture.mutate('a1',o4,t1,'zh','edit',1,'Updated');
 IF v->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'T15'; END IF;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('b1',o5,t1,'zh','edit',2,'Wrong'); RAISE EXCEPTION 'T16'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v009_fixture.list_templates('a1','zh') t WHERE t.body='Updated' AND t.revision=2) THEN RAISE EXCEPTION 'T17'; END IF;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o5,t1,'en','edit',2,'Wrong'); RAISE EXCEPTION 'T18'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v009_fixture.list_templates('low','zh'); RAISE EXCEPTION 'T19'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('member',o5,t1,'zh','delete',2,NULL); RAISE EXCEPTION 'T20'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 v:=mmh_cs_v009_fixture.mutate('a1',o5,t1,'zh','delete',2,NULL);
 IF v->>'deleted' IS DISTINCT FROM 'true' OR EXISTS(SELECT 1 FROM mmh_cs_v009_fixture.list_templates('a2','zh')) THEN RAISE EXCEPTION 'T21'; END IF;
 v:=mmh_cs_v009_fixture.mutate('a2',o5,t1,'zh','delete',2,NULL);
 IF v->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'T22'; END IF;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o6,t1,'zh','add',0,'Restore'); RAISE EXCEPTION 'T23'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a2',o6,t1,'zh','edit',2,'Late'); RAISE EXCEPTION 'T24'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v009_fixture.template t WHERE t.staff_id=a AND t.id=t1 AND t.deleted AND t.body IS NULL) THEN RAISE EXCEPTION 'T25'; END IF;
 IF (SELECT count(*) FROM mmh_cs_v009_fixture.list_templates('b1','zh'))<>1 THEN RAISE EXCEPTION 'T26'; END IF;
 IF (SELECT count(*) FROM mmh_cs_v009_fixture.list_templates('a1','en'))<>1 THEN RAISE EXCEPTION 'T27'; END IF;
 FOR i IN 1..12 LOOP
  PERFORM mmh_cs_v009_fixture.mutate('a1',('30000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,('40000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'zh','add',0,'Mock '||i);
 END LOOP;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o6,t4,'zh','add',0,'Overflow'); RAISE EXCEPTION 'T28'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF (SELECT count(*) FROM mmh_cs_v009_fixture.list_templates('a1','zh'))<>12 THEN RAISE EXCEPTION 'T29'; END IF;
 UPDATE mmh_cs_v009_fixture.staff SET expires_at=clock_timestamp()-interval '1 second' WHERE id=a;
 BEGIN PERFORM * FROM mmh_cs_v009_fixture.list_templates('a1','zh'); RAISE EXCEPTION 'T30'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE mmh_cs_v009_fixture.staff SET expires_at=NULL,active=false,revoked_at=clock_timestamp() WHERE id=a;
 BEGIN PERFORM mmh_cs_v009_fixture.mutate('a1',o5,t1,'zh','delete',2,NULL); RAISE EXCEPTION 'T31'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE mmh_cs_v009_fixture.staff SET active=true,revoked_at=NULL WHERE id=a;
 UPDATE mmh_cs_v009_fixture.session_fixture SET active=false WHERE token='a1';
 BEGIN PERFORM * FROM mmh_cs_v009_fixture.list_templates('a1','zh'); RAISE EXCEPTION 'T32'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT count(*) FROM mmh_cs_v009_fixture.list_templates('a2','zh'))<>12 THEN RAISE EXCEPTION 'T33'; END IF;
 UPDATE mmh_cs_v009_fixture.session_fixture SET expires_at=clock_timestamp()-interval '1 second' WHERE token='a2';
 BEGIN PERFORM * FROM mmh_cs_v009_fixture.list_templates('a2','zh'); RAISE EXCEPTION 'T34'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='mmh_cs_v009_fixture' AND c.relkind='r' AND c.relrowsecurity;
 IF n<>4 THEN RAISE EXCEPTION 'T35'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='mmh_cs_v009_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T36'; END IF;
 RAISE NOTICE '36 checks passed only if this block actually executes';
END $test$;
ROLLBACK;
SELECT to_regnamespace('mmh_cs_v009_fixture') IS NULL AS fixture_schema_removed;
