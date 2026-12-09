-- V0.0.7: composite-key and staff grant compatibility fixture. NOT A MIGRATION OR PUBLIC API.
-- Synthetic copies of observed staging structure; do not touch existing support or auth tables.
-- Run only in an explicitly approved isolated PostgreSQL test session.
-- All IDs and profiles are synthetic. No auth.users, auth.sessions, business tables,
-- production grants, public endpoints, network, or external calls.
-- Simulated tokens are fixtures, NOT a real authentication mechanism.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '20s';
SET LOCAL search_path = pg_catalog;

CREATE SCHEMA mmh_cs_v007_fixture;
REVOKE ALL ON SCHEMA mmh_cs_v007_fixture FROM PUBLIC;

CREATE TABLE mmh_cs_v007_fixture.profile (
  member_id uuid PRIMARY KEY,
  uid text NOT NULL UNIQUE CHECK (uid ~ '^[0-9]+$'),
  nickname text CHECK (nickname IS NULL OR (char_length(nickname) BETWEEN 1 AND 40 AND nickname = btrim(nickname)))
);
CREATE TABLE mmh_cs_v007_fixture.conversation (
  id uuid PRIMARY KEY,
  member_id uuid NOT NULL REFERENCES mmh_cs_v007_fixture.profile(member_id) ON DELETE CASCADE,
  UNIQUE (id,member_id)
);
CREATE TABLE mmh_cs_v007_fixture.message (
  id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  member_id uuid NOT NULL,
  direction text NOT NULL CHECK (direction IN ('member','support')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (conversation_id,member_id) REFERENCES mmh_cs_v007_fixture.conversation(id,member_id) ON DELETE CASCADE,
  PRIMARY KEY (member_id,id),
  UNIQUE (id,conversation_id,member_id,direction)
);
CREATE TABLE mmh_cs_v007_fixture.receipt (
  message_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  member_id uuid NOT NULL,
  direction text NOT NULL DEFAULT 'support' CHECK (direction = 'support'),
  first_read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (member_id,message_id),
  FOREIGN KEY (message_id,conversation_id,member_id,direction)
    REFERENCES mmh_cs_v007_fixture.message(id,conversation_id,member_id,direction) ON DELETE CASCADE
);
CREATE TABLE mmh_cs_v007_fixture.fixture_session (
  token text PRIMARY KEY, actor_id uuid NOT NULL,
  actor_kind text NOT NULL CHECK (actor_kind IN ('agent','member')),
  active boolean NOT NULL, mfa boolean NOT NULL
);
CREATE TABLE mmh_cs_v007_fixture.fixture_staff_grant (
  agent_id uuid PRIMARY KEY,
  active boolean NOT NULL,
  expires_at timestamptz,
  revoked_at timestamptz,
  CHECK (NOT active OR revoked_at IS NULL)
);
CREATE TABLE mmh_cs_v007_fixture.fixture_assignment (
  agent_id uuid NOT NULL REFERENCES mmh_cs_v007_fixture.fixture_staff_grant(agent_id),
  conversation_id uuid NOT NULL REFERENCES mmh_cs_v007_fixture.conversation(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true,
  revoked_at timestamptz,
  CHECK (NOT active OR revoked_at IS NULL),
  PRIMARY KEY (agent_id,conversation_id)
);
ALTER TABLE mmh_cs_v007_fixture.profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v007_fixture.conversation ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v007_fixture.message ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v007_fixture.receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v007_fixture.fixture_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v007_fixture.fixture_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v007_fixture.fixture_staff_grant ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_cs_v007_fixture FROM PUBLIC;
-- No policies or new grants: default-deny for non-owner access. The test runner is
-- the fixture owner. This does NOT demonstrate real authenticated-user RLS.

CREATE FUNCTION mmh_cs_v007_fixture.require_agent(p_token text,p_conversation uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_actor uuid; v_owner uuid;
BEGIN
  SELECT s.actor_id INTO v_actor FROM mmh_cs_v007_fixture.fixture_session AS s
    WHERE s.token=p_token AND s.active AND s.mfa AND s.actor_kind='agent' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
  SELECT c.member_id INTO v_owner FROM mmh_cs_v007_fixture.conversation AS c
    WHERE c.id=p_conversation FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM mmh_cs_v007_fixture.fixture_staff_grant AS g
    WHERE g.agent_id=v_actor AND g.active AND g.revoked_at IS NULL
      AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp()) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM mmh_cs_v007_fixture.fixture_assignment AS a
    WHERE a.agent_id=v_actor AND a.conversation_id=p_conversation AND a.active AND a.revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
  RETURN v_owner;
END $$;

CREATE FUNCTION mmh_cs_v007_fixture.detail(p_token text,p_conversation uuid)
RETURNS TABLE(uid text,nickname text) LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_owner uuid;
BEGIN
  v_owner:=mmh_cs_v007_fixture.require_agent(p_token,p_conversation);
  RETURN QUERY SELECT p.uid,p.nickname FROM mmh_cs_v007_fixture.profile AS p WHERE p.member_id=v_owner;
END $$;

CREATE FUNCTION mmh_cs_v007_fixture.ack(p_token text,p_conversation uuid,p_ids uuid[])
RETURNS TABLE(message_id uuid,first_read_at timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_actor uuid; v_owner uuid; v_expected integer; v_locked integer;
BEGIN
  SELECT s.actor_id INTO v_actor FROM mmh_cs_v007_fixture.fixture_session AS s
    WHERE s.token=p_token AND s.active AND s.actor_kind='member' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
  -- Serialize acknowledgment against deletion or other writes to this conversation.
  SELECT c.member_id INTO v_owner FROM mmh_cs_v007_fixture.conversation AS c
    WHERE c.id=p_conversation AND c.member_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
  IF p_ids IS NULL OR cardinality(p_ids) NOT BETWEEN 1 AND 50 OR array_ndims(p_ids)<>1
    OR array_position(p_ids,NULL::uuid) IS NOT NULL THEN
    RAISE EXCEPTION 'denied' USING ERRCODE='42501';
  END IF;
  SELECT count(DISTINCT x.id) INTO v_expected FROM unnest(p_ids) AS x(id);
  PERFORM m.id FROM mmh_cs_v007_fixture.message AS m
    WHERE m.id=ANY(p_ids) AND m.conversation_id=p_conversation
      AND m.member_id=v_owner AND m.direction='support' ORDER BY m.id FOR SHARE;
  GET DIAGNOSTICS v_locked=ROW_COUNT;
  IF v_locked<>v_expected THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
  INSERT INTO mmh_cs_v007_fixture.receipt AS r (message_id,conversation_id,member_id)
    SELECT DISTINCT x.id,p_conversation,v_owner FROM unnest(p_ids) AS x(id)
    ORDER BY x.id ON CONFLICT ON CONSTRAINT receipt_pkey DO NOTHING;
  RETURN QUERY SELECT r.message_id,r.first_read_at FROM mmh_cs_v007_fixture.receipt AS r
    WHERE r.conversation_id=p_conversation AND r.member_id=v_owner AND r.message_id=ANY(p_ids)
    ORDER BY r.message_id;
END $$;

CREATE FUNCTION mmh_cs_v007_fixture.read_states(p_token text,p_conversation uuid,p_ids uuid[])
RETURNS TABLE(message_id uuid,first_read_at timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_owner uuid;
BEGIN
  v_owner:=mmh_cs_v007_fixture.require_agent(p_token,p_conversation);
  IF p_ids IS NULL OR cardinality(p_ids)>50 OR (cardinality(p_ids)>0 AND array_ndims(p_ids)<>1)
    OR array_position(p_ids,NULL::uuid) IS NOT NULL THEN
    RAISE EXCEPTION 'denied' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT x.id,r.first_read_at FROM unnest(p_ids) AS x(id)
    LEFT JOIN mmh_cs_v007_fixture.receipt AS r ON r.message_id=x.id
      AND r.conversation_id=p_conversation AND r.member_id=v_owner;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_cs_v007_fixture FROM PUBLIC;

INSERT INTO mmh_cs_v007_fixture.profile VALUES
 ('00000000-0000-4000-8000-000000000001','0001','Mock A'),
 ('00000000-0000-4000-8000-000000000002','0002',NULL);
INSERT INTO mmh_cs_v007_fixture.conversation VALUES
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002');
INSERT INTO mmh_cs_v007_fixture.message(id,conversation_id,member_id,direction) VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','support'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','support'),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','member'),
 ('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','support');
INSERT INTO mmh_cs_v007_fixture.fixture_session VALUES
 ('agent-a','30000000-0000-4000-8000-000000000001','agent',true,true),
 ('agent-b','30000000-0000-4000-8000-000000000002','agent',true,true),
 ('agent-low','30000000-0000-4000-8000-000000000001','agent',true,false),
 ('member-a-phone','00000000-0000-4000-8000-000000000001','member',true,false),
 ('member-a-desktop','00000000-0000-4000-8000-000000000001','member',true,false),
 ('member-b','00000000-0000-4000-8000-000000000002','member',true,false);
INSERT INTO mmh_cs_v007_fixture.fixture_staff_grant(agent_id,active) VALUES
 ('30000000-0000-4000-8000-000000000001',true),
 ('30000000-0000-4000-8000-000000000002',true);
INSERT INTO mmh_cs_v007_fixture.fixture_assignment(agent_id,conversation_id) VALUES
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002');

-- Each failed check raises an error; no PL/pgSQL ASSERT setting dependency.
DO $test$
DECLARE
 a uuid:='10000000-0000-4000-8000-000000000001'; b uuid:='10000000-0000-4000-8000-000000000002';
 r1 uuid:='20000000-0000-4000-8000-000000000001'; r2 uuid:='20000000-0000-4000-8000-000000000002';
 incoming uuid:='20000000-0000-4000-8000-000000000003'; foreign_reply uuid:='20000000-0000-4000-8000-000000000004';
 unknown_id uuid:='20000000-0000-4000-8000-000000000099';
 owner_a uuid:='00000000-0000-4000-8000-000000000001'; owner_b uuid:='00000000-0000-4000-8000-000000000002';
 t1 timestamptz; t2 timestamptz; n integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.detail('agent-a',a) d WHERE d.uid='0001' AND d.nickname='Mock A') THEN RAISE EXCEPTION 'T01'; END IF;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.detail('agent-b',b) d WHERE d.nickname IS NULL) THEN RAISE EXCEPTION 'T02'; END IF;
 UPDATE mmh_cs_v007_fixture.profile SET nickname='Updated' WHERE member_id=owner_a;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.detail('agent-a',a) d WHERE d.nickname='Updated') THEN RAISE EXCEPTION 'T03'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.detail('agent-a',b); RAISE EXCEPTION 'T04'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.detail('agent-low',a); RAISE EXCEPTION 'T05'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.detail('member-a-phone',a); RAISE EXCEPTION 'T06'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.detail('agent-a',owner_a); RAISE EXCEPTION 'T07'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.detail('unknown',a); RAISE EXCEPTION 'T08'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.read_states('agent-a',a,ARRAY[r1]) s WHERE s.first_read_at IS NULL) THEN RAISE EXCEPTION 'T09'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.ack('member-b',a,ARRAY[r1]); RAISE EXCEPTION 'T10'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.ack('member-a-phone',a,ARRAY[foreign_reply]); RAISE EXCEPTION 'T11'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.ack('member-a-phone',a,ARRAY[incoming]); RAISE EXCEPTION 'T12'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.ack('member-a-phone',a,ARRAY[r1,unknown_id]); RAISE EXCEPTION 'T13'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.receipt) THEN RAISE EXCEPTION 'T14'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.ack('member-a-phone',a,ARRAY[]::uuid[]); RAISE EXCEPTION 'T15'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.ack('member-a-phone',a,array_fill(r1,ARRAY[51])); RAISE EXCEPTION 'T16'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.ack('agent-a',a,ARRAY[r1]); RAISE EXCEPTION 'T17'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT s.first_read_at INTO t1 FROM mmh_cs_v007_fixture.ack('member-a-phone',a,ARRAY[r1]) s;
 IF t1 IS NULL THEN RAISE EXCEPTION 'T18'; END IF;
 SELECT s.first_read_at INTO t2 FROM mmh_cs_v007_fixture.ack('member-a-desktop',a,ARRAY[r1,r1]) s;
 IF t1 IS DISTINCT FROM t2 OR (SELECT count(*) FROM mmh_cs_v007_fixture.receipt WHERE message_id=r1)<>1 THEN RAISE EXCEPTION 'T19'; END IF;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.read_states('agent-a',a,ARRAY[r1]) s WHERE s.first_read_at=t1) THEN RAISE EXCEPTION 'T20'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.read_states('agent-a',a,ARRAY[r2,foreign_reply,unknown_id]) s WHERE s.first_read_at IS NOT NULL) THEN RAISE EXCEPTION 'T21'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.read_states('agent-b',a,ARRAY[r1]); RAISE EXCEPTION 'T22'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.read_states('agent-low',a,ARRAY[r1]); RAISE EXCEPTION 'T23'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE mmh_cs_v007_fixture.fixture_session SET active=false WHERE token='agent-a';
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.detail('agent-a',a); RAISE EXCEPTION 'T24'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE mmh_cs_v007_fixture.fixture_session SET active=true WHERE token='agent-a';
 DELETE FROM mmh_cs_v007_fixture.fixture_assignment WHERE conversation_id=a;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.detail('agent-a',a); RAISE EXCEPTION 'T25'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO mmh_cs_v007_fixture.receipt(message_id,conversation_id,member_id) VALUES(incoming,a,owner_a); RAISE EXCEPTION 'T26'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN INSERT INTO mmh_cs_v007_fixture.receipt(message_id,conversation_id,member_id) VALUES(r2,a,owner_b); RAISE EXCEPTION 'T27'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 PERFORM * FROM mmh_cs_v007_fixture.ack('member-b',b,ARRAY[foreign_reply]);
 DELETE FROM mmh_cs_v007_fixture.conversation WHERE id=a;
 IF EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.receipt WHERE conversation_id=a) OR EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.message WHERE conversation_id=a) THEN RAISE EXCEPTION 'T28'; END IF;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.receipt WHERE message_id=foreign_reply) THEN RAISE EXCEPTION 'T29'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.ack('member-a-phone',a,ARRAY[r1]); RAISE EXCEPTION 'T30'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
  WHERE s.nspname='mmh_cs_v007_fixture' AND c.relkind='r' AND c.relrowsecurity;
 IF n<>7 THEN RAISE EXCEPTION 'T31'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='mmh_cs_v007_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T32'; END IF;
 -- Additional cases: the same request ID may legitimately occur for another owner.
 -- At this point conversation a was deleted by T28. Restore synthetic a for further tests.
 INSERT INTO mmh_cs_v007_fixture.conversation VALUES(a,owner_a);
 INSERT INTO mmh_cs_v007_fixture.fixture_assignment(agent_id,conversation_id)
 VALUES('30000000-0000-4000-8000-000000000001',a);
 INSERT INTO mmh_cs_v007_fixture.message(id,conversation_id,member_id,direction)
 VALUES(foreign_reply,a,owner_a,'support');
 IF (SELECT count(*) FROM mmh_cs_v007_fixture.message WHERE id=foreign_reply)<>2 THEN RAISE EXCEPTION 'T33'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.read_states('agent-a',a,ARRAY[foreign_reply]) s WHERE s.first_read_at IS NOT NULL) THEN RAISE EXCEPTION 'T34'; END IF;
 PERFORM * FROM mmh_cs_v007_fixture.ack('member-a-phone',a,ARRAY[foreign_reply]);
 IF (SELECT count(*) FROM mmh_cs_v007_fixture.receipt WHERE message_id=foreign_reply)<>2 THEN RAISE EXCEPTION 'T35'; END IF;
 UPDATE mmh_cs_v007_fixture.fixture_staff_grant SET expires_at=clock_timestamp()-interval '1 second'
 WHERE agent_id='30000000-0000-4000-8000-000000000001';
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.detail('agent-a',a); RAISE EXCEPTION 'T36'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.read_states('agent-a',a,ARRAY[foreign_reply]); RAISE EXCEPTION 'T37'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE mmh_cs_v007_fixture.fixture_staff_grant SET expires_at=NULL,active=false,revoked_at=clock_timestamp()
 WHERE agent_id='30000000-0000-4000-8000-000000000001';
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.detail('agent-a',a); RAISE EXCEPTION 'T38'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE mmh_cs_v007_fixture.fixture_staff_grant SET active=true,revoked_at=NULL
 WHERE agent_id='30000000-0000-4000-8000-000000000001';
 UPDATE mmh_cs_v007_fixture.fixture_assignment SET active=false,revoked_at=clock_timestamp() WHERE conversation_id=a;
 BEGIN PERFORM * FROM mmh_cs_v007_fixture.read_states('agent-a',a,ARRAY[foreign_reply]); RAISE EXCEPTION 'T39'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE mmh_cs_v007_fixture.fixture_assignment SET active=true,revoked_at=NULL WHERE conversation_id=a;
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.read_states('agent-a',a,ARRAY[foreign_reply]) s WHERE s.first_read_at IS NOT NULL) THEN RAISE EXCEPTION 'T40'; END IF;
 DELETE FROM mmh_cs_v007_fixture.conversation WHERE id=a;
 IF (SELECT count(*) FROM mmh_cs_v007_fixture.receipt WHERE message_id=foreign_reply AND member_id=owner_b)<>1 THEN RAISE EXCEPTION 'T41'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v007_fixture.receipt WHERE member_id=owner_a) THEN RAISE EXCEPTION 'T42'; END IF;
 RAISE NOTICE '42 fixture checks passed (only when this block actually executes)';
END $test$;
ROLLBACK;
-- Verify cleanup after rollback in the same test session.
SELECT to_regnamespace('mmh_cs_v007_fixture') IS NULL AS fixture_schema_removed;
