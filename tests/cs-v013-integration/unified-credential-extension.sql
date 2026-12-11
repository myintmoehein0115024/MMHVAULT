-- V0.13 unified credential extension, isolated candidate only.
-- Apply after chat-transaction-schema.sql to an empty private fixture schema.
-- NOT an auth migration; do not run without specific approval.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
ALTER TABLE cs_v013_chat_integration.staff
 ADD COLUMN account text NOT NULL UNIQUE CHECK(account ~ '^[a-z0-9][a-z0-9_-]{1,31}$'),
 ALTER COLUMN enabled SET DEFAULT false,
 ALTER COLUMN epoch SET DEFAULT 1,
 ALTER COLUMN credential_revision SET DEFAULT 0,
 ALTER COLUMN reset_pending SET DEFAULT true,
 DROP CONSTRAINT staff_credential_revision_check,
 ADD CONSTRAINT staff_credential_revision_nonnegative CHECK(credential_revision>=0),
 ADD CONSTRAINT staff_enabled_requires_credential CHECK(NOT enabled OR (NOT reset_pending AND credential_revision>0));
CREATE TABLE cs_v013_chat_integration.admin(id uuid PRIMARY KEY,active boolean NOT NULL,aal smallint NOT NULL CHECK(aal IN (1,2)));
CREATE TABLE cs_v013_chat_integration.credential(staff_id uuid PRIMARY KEY REFERENCES cs_v013_chat_integration.staff,revision integer NOT NULL CHECK(revision>0),algorithm text NOT NULL CHECK(algorithm='scrypt-v1'),salt bytea NOT NULL CHECK(octet_length(salt)=32),digest bytea NOT NULL CHECK(octet_length(digest)=32));
CREATE TABLE cs_v013_chat_integration.gate(singleton boolean PRIMARY KEY CHECK(singleton),bucket bigint NOT NULL CHECK(bucket>=0));
CREATE TABLE cs_v013_chat_integration.permit(id text PRIMARY KEY CHECK(id ~ '^permit-[a-z0-9-]{1,48}$'),staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,actor uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('derive','verify')),epoch integer NOT NULL,revision integer NOT NULL,bucket bigint NOT NULL,expires_at timestamptz NOT NULL,state text NOT NULL CHECK(state IN ('reserved','claimed','done','aborted','expired')),claim_deadline timestamptz,completed_at timestamptz,login_consumed_at timestamptz);
CREATE TABLE cs_v013_chat_integration.audit(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,actor uuid NOT NULL,action text NOT NULL,epoch integer NOT NULL,revision integer NOT NULL,permit_id text);
ALTER TABLE cs_v013_chat_integration.admin ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.credential ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.permit ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v013_chat_integration FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cs_v013_chat_integration FROM PUBLIC,anon,authenticated,service_role;
-- All writers lock control -> gate -> staff; chat locks control -> staff.
-- Admin table and actor parameters are trusted synthetic service inputs only.
-- No browser-supplied actor or password-verification boolean is authorized.
CREATE FUNCTION cs_v013_chat_integration.manage(p_admin uuid,p_staff uuid,p_epoch integer,p_action text,p_account text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE;
BEGIN
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN 'denied'; END IF;
 IF p_staff IS NULL OR p_action IS NULL OR p_action NOT IN ('create','reset','enable','disable','revoke') THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF p_action='create' THEN
  IF FOUND OR p_epoch IS DISTINCT FROM 0 OR p_account IS NULL OR p_account !~ '^[a-z0-9][a-z0-9_-]{1,31}$' OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.staff WHERE account=p_account) THEN RETURN 'conflict'; END IF;
  INSERT INTO cs_v013_chat_integration.staff(id,account) VALUES(p_staff,p_account);
 ELSE
  IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch OR p_account IS NOT NULL OR s.epoch>=2147483646 THEN RETURN 'conflict'; END IF;
  IF p_action='enable' AND (s.reset_pending OR s.enabled OR NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.credential WHERE staff_id=s.id AND revision=s.credential_revision)) THEN RETURN 'state'; END IF;
  IF p_action='reset' AND s.reset_pending THEN RETURN 'pending'; END IF;
  UPDATE cs_v013_chat_integration.staff SET epoch=epoch+1,enabled=CASE WHEN p_action IN ('reset','disable') THEN false WHEN p_action='enable' THEN true ELSE enabled END,reset_pending=CASE WHEN p_action='reset' THEN true ELSE reset_pending END WHERE id=p_staff;
 END IF;
 INSERT INTO cs_v013_chat_integration.audit(staff_id,actor,action,epoch,revision) SELECT id,p_admin,p_action,epoch,credential_revision FROM cs_v013_chat_integration.staff WHERE id=p_staff;
 RETURN 'saved';
END $$;
CREATE FUNCTION cs_v013_chat_integration.reserve(p_actor uuid,p_staff uuid,p_kind text,p_id text,p_epoch integer,p_revision integer)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE; b bigint; t timestamptz; current_bucket bigint;
BEGIN
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT bucket INTO b FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF p_id IS NULL OR p_id !~ '^permit-[a-z0-9-]{1,48}$' OR p_kind IS NULL OR p_kind NOT IN ('derive','verify') THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch OR s.epoch>=2147483646 OR s.credential_revision>=2147483646 THEN RETURN 'denied'; END IF;
 IF p_kind='derive' THEN
  IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p_actor AND active AND aal=2) OR NOT s.reset_pending OR s.enabled OR p_revision IS DISTINCT FROM s.credential_revision+1 THEN RETURN 'denied'; END IF;
 ELSE
  IF p_actor IS DISTINCT FROM s.id OR NOT s.enabled OR s.reset_pending OR p_revision IS DISTINCT FROM s.credential_revision OR NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.credential WHERE staff_id=s.id AND revision=p_revision) THEN RETURN 'denied'; END IF;
 END IF;
 t:=clock_timestamp(); current_bucket:=floor(extract(epoch FROM t)/60)::bigint;
 IF current_bucket<b THEN RETURN 'denied'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.permit WHERE id=p_id) THEN RETURN 'replay'; END IF;
 UPDATE cs_v013_chat_integration.permit SET state='expired' WHERE state='reserved' AND expires_at<=t;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.permit WHERE state IN ('reserved','claimed')) THEN RETURN 'busy'; END IF;
 UPDATE cs_v013_chat_integration.gate SET bucket=current_bucket WHERE singleton;
 IF (SELECT count(*) FROM cs_v013_chat_integration.permit WHERE bucket=current_bucket)>=10 OR (SELECT count(*) FROM cs_v013_chat_integration.permit WHERE bucket=current_bucket AND staff_id=p_staff)>=3 THEN RETURN 'limited'; END IF;
 INSERT INTO cs_v013_chat_integration.permit(id,staff_id,actor,kind,epoch,revision,bucket,expires_at,state) VALUES(p_id,p_staff,p_actor,p_kind,p_epoch,p_revision,current_bucket,t+interval '15 seconds','reserved');
 RETURN 'reserved';
END $$;
CREATE FUNCTION cs_v013_chat_integration.claim(p_id text,p_actor uuid,p_staff uuid,p_kind text,p_revision integer)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p cs_v013_chat_integration.permit%ROWTYPE; s cs_v013_chat_integration.staff%ROWTYPE; t timestamptz;
BEGIN
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO p FROM cs_v013_chat_integration.permit WHERE id=p_id;
 IF NOT FOUND OR p.state<>'reserved' OR p.actor IS DISTINCT FROM p_actor OR p.staff_id IS DISTINCT FROM p_staff OR p.kind IS DISTINCT FROM p_kind OR p.revision IS DISTINCT FROM p_revision THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p.staff_id FOR UPDATE;
 IF NOT FOUND OR s.epoch<>p.epoch OR (p.kind='derive' AND (NOT s.reset_pending OR s.enabled OR s.credential_revision+1<>p.revision OR NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p.actor AND active AND aal=2))) OR (p.kind='verify' AND (NOT s.enabled OR s.reset_pending OR s.credential_revision<>p.revision)) THEN
  UPDATE cs_v013_chat_integration.permit SET state='aborted' WHERE id=p_id; RETURN 'denied';
 END IF;
 t:=clock_timestamp();
 IF p.expires_at<=t THEN UPDATE cs_v013_chat_integration.permit SET state='expired' WHERE id=p_id; RETURN 'expired'; END IF;
 UPDATE cs_v013_chat_integration.permit SET state='claimed',claim_deadline=t+interval '10 seconds' WHERE id=p_id;
 RETURN 'claimed';
END $$;
CREATE FUNCTION cs_v013_chat_integration.finish(p_id text,p_actor uuid,p_staff uuid,p_kind text,p_revision integer,p_success boolean,p_salt bytea,p_digest bytea)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p cs_v013_chat_integration.permit%ROWTYPE; s cs_v013_chat_integration.staff%ROWTYPE; t timestamptz;
BEGIN
 -- Only a trusted worker may certify that its computation actually ended.
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton FOR SHARE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO p FROM cs_v013_chat_integration.permit WHERE id=p_id;
 IF NOT FOUND OR p.state<>'claimed' OR p.actor IS DISTINCT FROM p_actor OR p.staff_id IS DISTINCT FROM p_staff OR p.kind IS DISTINCT FROM p_kind OR p.revision IS DISTINCT FROM p_revision THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p.staff_id FOR UPDATE;
 t:=clock_timestamp();
 IF NOT FOUND OR p.claim_deadline<=t OR s.epoch<>p.epoch OR p_success IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled) OR (p.kind='derive' AND (NOT s.reset_pending OR s.enabled OR s.credential_revision+1<>p.revision OR NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p.actor AND active AND aal=2))) OR (p.kind='verify' AND (NOT s.enabled OR s.reset_pending OR s.credential_revision<>p.revision)) THEN
  UPDATE cs_v013_chat_integration.permit SET state='aborted' WHERE id=p_id; RETURN 'denied';
 END IF;
 IF p.kind='derive' THEN
  IF p_salt IS NULL OR p_digest IS NULL OR octet_length(p_salt)<>32 OR octet_length(p_digest)<>32 THEN UPDATE cs_v013_chat_integration.permit SET state='aborted' WHERE id=p_id; RETURN 'invalid'; END IF;
  INSERT INTO cs_v013_chat_integration.credential(staff_id,revision,algorithm,salt,digest) VALUES(s.id,p.revision,'scrypt-v1',p_salt,p_digest)
  ON CONFLICT(staff_id) DO UPDATE SET revision=EXCLUDED.revision,algorithm=EXCLUDED.algorithm,salt=EXCLUDED.salt,digest=EXCLUDED.digest;
  UPDATE cs_v013_chat_integration.staff SET credential_revision=p.revision,reset_pending=false,enabled=false,epoch=epoch+1 WHERE id=s.id;
 ELSE
  IF p_salt IS NOT NULL OR p_digest IS NOT NULL THEN UPDATE cs_v013_chat_integration.permit SET state='aborted' WHERE id=p_id; RETURN 'invalid'; END IF;
 END IF;
 UPDATE cs_v013_chat_integration.permit SET state='done',completed_at=t WHERE id=p_id;
 INSERT INTO cs_v013_chat_integration.audit(staff_id,actor,action,epoch,revision,permit_id) SELECT id,p.actor,p.kind||'-done',epoch,credential_revision,p.id FROM cs_v013_chat_integration.staff WHERE id=p.staff_id;
 RETURN CASE WHEN p.kind='derive' THEN 'saved' ELSE 'password-verified-only' END;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v013_chat_integration FROM PUBLIC,anon,authenticated,service_role;
-- No initial rows, policies, roles, credentials, activation or public RPC.
-- A completed verify permit is not a login session; pending MFA issuance and
-- trusted IP binding are required in the next integration layer.
COMMIT;
