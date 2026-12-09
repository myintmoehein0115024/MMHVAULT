-- V0.1.9 isolated synthetic authorization fixture; NOT a migration or live API.
-- Only for explicitly approved Auth-Staging execution. No real auth rows or passwords.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA mmh_cs_v019_fixture;
REVOKE ALL ON SCHEMA mmh_cs_v019_fixture FROM PUBLIC;
CREATE TABLE mmh_cs_v019_fixture.staff (
 id uuid PRIMARY KEY, login_name text UNIQUE NOT NULL CHECK(login_name~'^[a-z0-9][a-z0-9_-]{1,31}$'),
 display_name text NOT NULL CHECK(char_length(btrim(display_name)) BETWEEN 1 AND 60),
 active boolean NOT NULL DEFAULT true, expires_at timestamptz NOT NULL,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), epoch bigint NOT NULL DEFAULT 1 CHECK(epoch>0)
);
CREATE TABLE mmh_cs_v019_fixture.session_fixture (
 token text PRIMARY KEY, actor_id uuid NOT NULL, role text NOT NULL CHECK(role IN ('admin','staff')),
 aal integer NOT NULL CHECK(aal IN (1,2)), active boolean NOT NULL DEFAULT true,
 expires_at timestamptz NOT NULL, epoch bigint NOT NULL CHECK(epoch>0)
);
CREATE TABLE mmh_cs_v019_fixture.thread (
 id uuid PRIMARY KEY, member_uid text NOT NULL UNIQUE, assignee uuid REFERENCES mmh_cs_v019_fixture.staff(id),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0)
);
CREATE TABLE mmh_cs_v019_fixture.receipt (
 staff_id uuid NOT NULL REFERENCES mmh_cs_v019_fixture.staff(id), op_id uuid NOT NULL,
 thread_id uuid NOT NULL REFERENCES mmh_cs_v019_fixture.thread(id),
 base_revision bigint NOT NULL, result_revision bigint NOT NULL CHECK(result_revision=base_revision+1),
 payload_digest bytea NOT NULL CHECK(octet_length(payload_digest)=32),
 PRIMARY KEY(staff_id,op_id)
);
CREATE TABLE mmh_cs_v019_fixture.audit (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('create','disable','enable','renew','revoke_sessions','assign','reply')),
 subject_id uuid NOT NULL, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE mmh_cs_v019_fixture.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v019_fixture.session_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v019_fixture.thread ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v019_fixture.receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v019_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_cs_v019_fixture FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA mmh_cs_v019_fixture FROM PUBLIC;
-- Owner executes assertions. Tokens simulate already verified identity; no real RLS/MFA proof.
CREATE FUNCTION mmh_cs_v019_fixture.require_actor(p_token text,p_role text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s mmh_cs_v019_fixture.session_fixture%ROWTYPE;
BEGIN
 SELECT * INTO s FROM mmh_cs_v019_fixture.session_fixture x
 WHERE x.token=p_token AND x.role=p_role AND x.active AND x.aal=2 AND x.expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 IF p_role='staff' THEN
  PERFORM 1 FROM mmh_cs_v019_fixture.staff g WHERE g.id=s.actor_id AND g.active
  AND g.expires_at>clock_timestamp() AND g.epoch=s.epoch FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN s.actor_id;
END $$;
CREATE FUNCTION mmh_cs_v019_fixture.create_staff(p_token text,p_id uuid,p_login text,p_name text,p_expires timestamptz)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 actor:=mmh_cs_v019_fixture.require_actor(p_token,'admin');
 IF p_id IS NULL OR p_login IS NULL OR p_login!~'^[a-z0-9][a-z0-9_-]{1,31}$'
 OR p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 60
 OR p_expires IS NULL OR NOT isfinite(p_expires) OR p_expires<=clock_timestamp()
 THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 INSERT INTO mmh_cs_v019_fixture.staff(id,login_name,display_name,expires_at) VALUES(p_id,p_login,btrim(p_name),p_expires);
 INSERT INTO mmh_cs_v019_fixture.audit(actor_id,action,subject_id) VALUES(actor,'create',p_id);
 RETURN 1;
END $$;
CREATE FUNCTION mmh_cs_v019_fixture.change_staff(p_token text,p_id uuid,p_expected bigint,p_action text,p_expiry timestamptz DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid; g mmh_cs_v019_fixture.staff%ROWTYPE;
BEGIN
 actor:=mmh_cs_v019_fixture.require_actor(p_token,'admin');
 SELECT * INTO g FROM mmh_cs_v019_fixture.staff x WHERE x.id=p_id FOR UPDATE;
 IF NOT FOUND OR g.revision IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40001'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('disable','enable','renew','revoke_sessions') THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 IF p_action='enable' AND g.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'expired' USING ERRCODE='23514'; END IF;
 IF p_action='renew' AND (p_expiry IS NULL OR NOT isfinite(p_expiry) OR p_expiry<=greatest(g.expires_at,clock_timestamp()))
 THEN RAISE EXCEPTION 'invalid renewal' USING ERRCODE='22023'; END IF;
 UPDATE mmh_cs_v019_fixture.staff x SET
 active=CASE p_action WHEN 'disable' THEN false WHEN 'enable' THEN true ELSE g.active END,
 expires_at=CASE WHEN p_action='renew' THEN p_expiry ELSE g.expires_at END,
 revision=g.revision+1,epoch=g.epoch+1 WHERE x.id=p_id;
 INSERT INTO mmh_cs_v019_fixture.audit(actor_id,action,subject_id) VALUES(actor,p_action,p_id);
 RETURN g.revision+1;
END $$;
CREATE FUNCTION mmh_cs_v019_fixture.assign_thread(p_token text,p_thread uuid,p_expected bigint,p_staff uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid; t mmh_cs_v019_fixture.thread%ROWTYPE;
BEGIN
 actor:=mmh_cs_v019_fixture.require_actor(p_token,'admin');
 -- Consistent grant-before-thread lock order.
 IF p_staff IS NOT NULL THEN
  PERFORM 1 FROM mmh_cs_v019_fixture.staff g WHERE g.id=p_staff AND g.active AND g.expires_at>clock_timestamp() FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid staff' USING ERRCODE='22023'; END IF;
 END IF;
 SELECT * INTO t FROM mmh_cs_v019_fixture.thread x WHERE x.id=p_thread FOR UPDATE;
 IF NOT FOUND OR t.revision IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40001'; END IF;
 UPDATE mmh_cs_v019_fixture.thread x SET assignee=p_staff,revision=t.revision+1 WHERE x.id=p_thread;
 INSERT INTO mmh_cs_v019_fixture.audit(actor_id,action,subject_id) VALUES(actor,'assign',p_thread);
 RETURN t.revision+1;
END $$;
CREATE FUNCTION mmh_cs_v019_fixture.list_threads(p_token text)
RETURNS TABLE(id uuid,member_uid text,revision bigint)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 actor:=mmh_cs_v019_fixture.require_actor(p_token,'staff');
 RETURN QUERY SELECT t.id,t.member_uid,t.revision FROM mmh_cs_v019_fixture.thread t WHERE t.assignee=actor ORDER BY t.id;
END $$;
CREATE FUNCTION mmh_cs_v019_fixture.reply(p_token text,p_thread uuid,p_expected bigint,p_op uuid,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor uuid; t mmh_cs_v019_fixture.thread%ROWTYPE; r mmh_cs_v019_fixture.receipt%ROWTYPE; digest bytea;
BEGIN
 actor:=mmh_cs_v019_fixture.require_actor(p_token,'staff');
 IF p_op IS NULL OR p_expected IS NULL OR p_expected<1 OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023'; END IF;
 SELECT * INTO t FROM mmh_cs_v019_fixture.thread x WHERE x.id=p_thread AND x.assignee=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 digest:=sha256(convert_to(jsonb_build_array(p_thread,p_expected,btrim(p_body))::text,'UTF8'));
 SELECT * INTO r FROM mmh_cs_v019_fixture.receipt x WHERE x.staff_id=actor AND x.op_id=p_op;
 IF FOUND THEN
  IF r.thread_id IS DISTINCT FROM p_thread OR r.payload_digest IS DISTINCT FROM digest THEN RAISE EXCEPTION 'operation conflict' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('revision',r.result_revision,'replayed',true);
 END IF;
 IF t.revision IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40001'; END IF;
 INSERT INTO mmh_cs_v019_fixture.receipt VALUES(actor,p_op,p_thread,p_expected,p_expected+1,digest);
 UPDATE mmh_cs_v019_fixture.thread x SET revision=t.revision+1 WHERE x.id=p_thread;
 INSERT INTO mmh_cs_v019_fixture.audit(actor_id,action,subject_id) VALUES(actor,'reply',p_thread);
 RETURN jsonb_build_object('revision',p_expected+1,'replayed',false);
 -- No message body stored or delivered; tests only the authorization/receipt boundary.
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_cs_v019_fixture FROM PUBLIC;
INSERT INTO mmh_cs_v019_fixture.session_fixture VALUES
 ('admin','90000000-0000-4000-8000-000000000001','admin',2,true,'infinity',1),
 ('low','90000000-0000-4000-8000-000000000001','admin',1,true,'infinity',1);
INSERT INTO mmh_cs_v019_fixture.thread(id,member_uid) VALUES
 ('10000000-0000-4000-8000-000000000001','0001'),('10000000-0000-4000-8000-000000000002','0002');
DO $test$
DECLARE a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002';
 c uuid:='00000000-0000-4000-8000-000000000003';
 t1 uuid:='10000000-0000-4000-8000-000000000001'; t2 uuid:='10000000-0000-4000-8000-000000000002';
 op1 uuid:='20000000-0000-4000-8000-000000000001'; op2 uuid:='20000000-0000-4000-8000-000000000002';
 future timestamptz:=clock_timestamp()+interval '1 day'; v jsonb; n integer;
BEGIN
 BEGIN PERFORM mmh_cs_v019_fixture.create_staff('none',a,'staff-a','Demo',future); RAISE EXCEPTION 'T01'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.create_staff('low',a,'staff-a','Demo',future); RAISE EXCEPTION 'T02'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF mmh_cs_v019_fixture.create_staff('admin',a,'staff-a','Demo A',future)<>1 THEN RAISE EXCEPTION 'T03'; END IF;
 BEGIN PERFORM mmh_cs_v019_fixture.create_staff('admin',b,'staff-a','Demo B',future); RAISE EXCEPTION 'T04'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.create_staff('admin',b,'!!','Demo',future); RAISE EXCEPTION 'T05'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.create_staff('admin',b,'staff-b','Demo',clock_timestamp()-interval '1 second'); RAISE EXCEPTION 'T06'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF mmh_cs_v019_fixture.create_staff('admin',b,'staff-b','Demo B',future)<>1 THEN RAISE EXCEPTION 'T07'; END IF;
 INSERT INTO mmh_cs_v019_fixture.session_fixture VALUES ('a',a,'staff',2,true,future,1),('b',b,'staff',2,true,future,1),('a-low',a,'staff',1,true,future,1);
 BEGIN PERFORM mmh_cs_v019_fixture.create_staff('a',c,'staff-c','Demo',future); RAISE EXCEPTION 'T08'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM mmh_cs_v019_fixture.list_threads('a')) THEN RAISE EXCEPTION 'T09'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v019_fixture.list_threads('a-low'); RAISE EXCEPTION 'T10'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.assign_thread('a',t1,1,a); RAISE EXCEPTION 'T11'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF mmh_cs_v019_fixture.assign_thread('admin',t1,1,a)<>2 THEN RAISE EXCEPTION 'T12'; END IF;
 BEGIN PERFORM mmh_cs_v019_fixture.assign_thread('admin',t1,1,b); RAISE EXCEPTION 'T13'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.assign_thread('admin',t2,1,c); RAISE EXCEPTION 'T14'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (SELECT count(*) FROM mmh_cs_v019_fixture.list_threads('a'))<>1 OR EXISTS(SELECT 1 FROM mmh_cs_v019_fixture.list_threads('b')) THEN RAISE EXCEPTION 'T15'; END IF;
 BEGIN PERFORM mmh_cs_v019_fixture.reply('b',t1,2,op1,'Mock reply'); RAISE EXCEPTION 'T16'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 v:=mmh_cs_v019_fixture.reply('a',t1,2,op1,'Mock reply');
 IF v->>'revision' IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'T17'; END IF;
 v:=mmh_cs_v019_fixture.reply('a',t1,2,op1,'Mock reply');
 IF v->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'T18'; END IF;
 BEGIN PERFORM mmh_cs_v019_fixture.reply('a',t1,2,op1,'Different'); RAISE EXCEPTION 'T19'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.reply('a',t1,2,op2,'Old'); RAISE EXCEPTION 'T20'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.reply('a',t1,3,op2,' '); RAISE EXCEPTION 'T21'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF mmh_cs_v019_fixture.assign_thread('admin',t1,3,b)<>4 THEN RAISE EXCEPTION 'T22'; END IF;
 BEGIN PERFORM mmh_cs_v019_fixture.reply('a',t1,2,op1,'Mock reply'); RAISE EXCEPTION 'T23'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM mmh_cs_v019_fixture.list_threads('a')) OR (SELECT count(*) FROM mmh_cs_v019_fixture.list_threads('b'))<>1 THEN RAISE EXCEPTION 'T24'; END IF;
 IF mmh_cs_v019_fixture.change_staff('admin',b,1,'disable')<>2 THEN RAISE EXCEPTION 'T25'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v019_fixture.list_threads('b'); RAISE EXCEPTION 'T26'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.assign_thread('admin',t2,1,b); RAISE EXCEPTION 'T27'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.change_staff('admin',b,1,'enable'); RAISE EXCEPTION 'T28'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF mmh_cs_v019_fixture.change_staff('admin',b,2,'enable')<>3 THEN RAISE EXCEPTION 'T29'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v019_fixture.list_threads('b'); RAISE EXCEPTION 'T30'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO mmh_cs_v019_fixture.session_fixture VALUES('b-new',b,'staff',2,true,future,3);
 IF (SELECT count(*) FROM mmh_cs_v019_fixture.list_threads('b-new'))<>1 THEN RAISE EXCEPTION 'T31'; END IF;
 IF mmh_cs_v019_fixture.change_staff('admin',b,3,'revoke_sessions')<>4 THEN RAISE EXCEPTION 'T32'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v019_fixture.list_threads('b-new'); RAISE EXCEPTION 'T33'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF mmh_cs_v019_fixture.change_staff('admin',b,4,'renew',future+interval '1 day')<>5 THEN RAISE EXCEPTION 'T34'; END IF;
 BEGIN PERFORM mmh_cs_v019_fixture.change_staff('admin',b,5,'renew',future); RAISE EXCEPTION 'T35'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO mmh_cs_v019_fixture.session_fixture VALUES('b-renewed',b,'staff',2,true,future,5);
 IF (SELECT count(*) FROM mmh_cs_v019_fixture.list_threads('b-renewed'))<>1 THEN RAISE EXCEPTION 'T36'; END IF;
 UPDATE mmh_cs_v019_fixture.session_fixture SET active=false WHERE token='b-renewed';
 BEGIN PERFORM * FROM mmh_cs_v019_fixture.list_threads('b-renewed'); RAISE EXCEPTION 'T37'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE mmh_cs_v019_fixture.staff SET expires_at=clock_timestamp()-interval '1 second' WHERE id=b;
 INSERT INTO mmh_cs_v019_fixture.session_fixture VALUES('b-expired',b,'staff',2,true,future,5);
 BEGIN PERFORM * FROM mmh_cs_v019_fixture.list_threads('b-expired'); RAISE EXCEPTION 'T38'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM mmh_cs_v019_fixture.change_staff('admin',b,5,'enable'); RAISE EXCEPTION 'T39'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF mmh_cs_v019_fixture.assign_thread('admin',t1,4,NULL)<>5 THEN RAISE EXCEPTION 'T40'; END IF;
 IF (SELECT count(*) FROM mmh_cs_v019_fixture.receipt)<>1 OR (SELECT count(*) FROM mmh_cs_v019_fixture.audit WHERE action='reply')<>1 THEN RAISE EXCEPTION 'T41'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v019_fixture.receipt WHERE octet_length(payload_digest)<>32) THEN RAISE EXCEPTION 'T42'; END IF;
 SELECT count(*) INTO n FROM pg_class q JOIN pg_namespace ns ON ns.oid=q.relnamespace WHERE ns.nspname='mmh_cs_v019_fixture' AND q.relkind='r' AND q.relrowsecurity;
 IF n<>5 THEN RAISE EXCEPTION 'T43'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='mmh_cs_v019_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T44'; END IF;
 RAISE NOTICE '44 checks passed only if this block actually executes';
END $test$;
ROLLBACK;
SELECT to_regnamespace('mmh_cs_v019_fixture') IS NULL AS fixture_schema_removed;
