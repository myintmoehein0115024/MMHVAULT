-- CLOSED Auth-Staging installation candidate ONLY. Separate explicit approval required.
-- Exact accepted 0a8720d ACL definitions and assertions; retain empty fixture instead of rolling back.
-- No production, role login, secrets, activation or API.
-- Isolated ACL acceptance candidate, execute only with separate approval.
-- Source blobs {"chat-transaction-schema.sql":"ee2066020cfb85846262673c2f2a6f69935c5ea2","unified-credential-extension.sql":"8535a8478f8b2a9b58ce96220800220cf0aa0ea3","unified-session-extension.sql":"00a0b6d3df1b7abb682c8b2edc4c0520f6295a52","desk-read-extension.sql":"445caf49d6346d6b720f95b423d62f8346b8ca63","login-rate-extension.sql":"ba473dc2c4ae64cd679f91f52c39e0317cf451cf","fixture-worker-acl.sql":"c15b872983939b75a918556b6a1b1938d87166bc"}
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
-- V0.13 integration candidate; NOT a production migration.
-- Requires separate approval before execution. Synthetic records only.

DO $preflight$ BEGIN
 IF to_regnamespace('cs_v013_chat_integration') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker'])) THEN RAISE EXCEPTION 'fixture collision'; END IF;
END $preflight$;
CREATE SCHEMA cs_v013_chat_integration;
REVOKE ALL ON SCHEMA cs_v013_chat_integration FROM PUBLIC,anon,authenticated,service_role;
-- Shape follows inspected mmh_admin metadata. Constraints below are candidate
-- fixture constraints, not a claim to reproduce all existing production CHECKs.
CREATE TABLE cs_v013_chat_integration.feedback(
 id uuid PRIMARY KEY,user_id uuid NOT NULL,request_id uuid NOT NULL,
 category text NOT NULL,title text NOT NULL,body text NOT NULL,status text NOT NULL CHECK(status IN ('new','working','resolved')),
 reply text NOT NULL CHECK(char_length(reply)<=3900),
 created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,
 revision integer NOT NULL CHECK(revision>=0),rating smallint,photos text[] NOT NULL,
 UNIQUE(user_id,request_id),UNIQUE(id,user_id)
);
CREATE TABLE cs_v013_chat_integration.notices(
 id uuid PRIMARY KEY,recipient uuid NOT NULL,title text NOT NULL,body text NOT NULL,published boolean NOT NULL,created_at timestamptz NOT NULL
);
CREATE TABLE cs_v013_chat_integration.staff(
 id uuid PRIMARY KEY,enabled boolean NOT NULL,epoch integer NOT NULL CHECK(epoch>0),
 credential_revision integer NOT NULL CHECK(credential_revision>0),reset_pending boolean NOT NULL
);
CREATE TABLE cs_v013_chat_integration.session(
 digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,
 epoch integer NOT NULL,credential_revision integer NOT NULL,aal smallint NOT NULL CHECK(aal IN (1,2)),
 expires_at timestamptz NOT NULL,revoked boolean NOT NULL
);
CREATE TABLE cs_v013_chat_integration.ip_rule(
 staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,network cidr NOT NULL,
 effect text NOT NULL CHECK(effect IN ('allow','deny')),PRIMARY KEY(staff_id,network,effect),
 CHECK(NOT (family(network)=6 AND network <<= '::ffff:0:0/96'::cidr))
);
CREATE TABLE cs_v013_chat_integration.assignment(
 id uuid PRIMARY KEY,staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,
 member_id uuid NOT NULL,feedback_id uuid NOT NULL UNIQUE,
 mode text NOT NULL CHECK(mode IN ('waiting','human','closed')),
 FOREIGN KEY(feedback_id,member_id) REFERENCES cs_v013_chat_integration.feedback(id,user_id)
);
CREATE TABLE cs_v013_chat_integration.receipt(
 thread_id uuid NOT NULL REFERENCES cs_v013_chat_integration.assignment,
 staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,epoch integer NOT NULL,
 operation_id uuid NOT NULL,member_id uuid NOT NULL,feedback_id uuid NOT NULL,
 expected_revision integer NOT NULL,revision integer NOT NULL CHECK(revision=expected_revision+1),
 text_digest bytea NOT NULL CHECK(octet_length(text_digest)=32),message_id uuid NOT NULL UNIQUE,
 notice_id uuid NOT NULL UNIQUE REFERENCES cs_v013_chat_integration.notices,
 created_at timestamptz NOT NULL,PRIMARY KEY(thread_id,staff_id,epoch,operation_id)
);
-- Separate global admission switch, empty means disabled.
CREATE TABLE cs_v013_chat_integration.control(singleton boolean PRIMARY KEY CHECK(singleton),enabled boolean NOT NULL);
ALTER TABLE cs_v013_chat_integration.feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.ip_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v013_chat_integration FROM PUBLIC,anon,authenticated,service_role;
-- No roles, grants, policy exceptions, fixture rows, login, RPC or activation.
-- Later dedicated internal worker permission and all admin writers must adopt
-- consistent lock ordering control -> staff -> session -> assignment -> feedback.


-- V0.13 unified credential extension, isolated candidate only.
-- Apply after chat-transaction-schema.sql to an empty private fixture schema.
-- NOT an auth migration; do not run without specific approval.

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


-- Candidate-only session lifecycle extension. Apply after unified-credential-extension.sql.
-- No actual MFA provider, runtime role, grants, public endpoint or seed rows.

SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE TABLE cs_v013_chat_integration.pending_mfa(
 digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),
 staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,
 permit_id text NOT NULL UNIQUE REFERENCES cs_v013_chat_integration.permit,
 epoch integer NOT NULL,credential_revision integer NOT NULL,
 ip inet NOT NULL,expires_at timestamptz NOT NULL,
 state text NOT NULL CHECK(state IN ('pending','claimed','finished','aborted')),
 claim_id uuid UNIQUE,claim_until timestamptz
);
ALTER TABLE cs_v013_chat_integration.pending_mfa ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cs_v013_chat_integration.pending_mfa FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v013_chat_integration.ip_allowed(a uuid,ip inet) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN ip IS NULL OR masklen(ip)<>(CASE family(ip) WHEN 4 THEN 32 ELSE 128 END)
 OR (family(ip)=6 AND ip <<= '::ffff:0:0/96'::cidr) THEN false
 WHEN EXISTS(SELECT 1 FROM cs_v013_chat_integration.ip_rule r WHERE r.staff_id=a AND r.effect='deny' AND ip <<= r.network) THEN false
 ELSE NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.ip_rule r WHERE r.staff_id=a AND r.effect='allow')
 OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.ip_rule r WHERE r.staff_id=a AND r.effect='allow' AND ip <<= r.network) END
$$;
-- Consume only a recently completed verify permit, never a derive permit.
-- All mutation paths lock control -> gate (if needed) -> staff -> pending/session.
CREATE FUNCTION cs_v013_chat_integration.issue_pending(p_staff uuid,p_permit text,p_ip inet,p_digest bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE; v record; t timestamptz;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 THEN RETURN false; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR NOT s.enabled OR s.reset_pending OR NOT cs_v013_chat_integration.ip_allowed(s.id,p_ip) THEN RETURN false; END IF;
 SELECT id,kind,state,epoch,revision,completed_at,login_consumed_at INTO v FROM cs_v013_chat_integration.permit WHERE id=p_permit AND staff_id=s.id AND actor=s.id FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 t:=clock_timestamp();
 IF v.kind<>'verify' OR v.state<>'done' OR v.epoch<>s.epoch OR v.revision<>s.credential_revision OR v.completed_at IS NULL OR v.completed_at>t OR v.completed_at<=t-interval '30 seconds' OR v.login_consumed_at IS NOT NULL THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.pending_mfa WHERE digest=p_digest) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.session WHERE digest=p_digest) THEN RETURN false; END IF;
 UPDATE cs_v013_chat_integration.permit SET login_consumed_at=t WHERE id=v.id;
 UPDATE cs_v013_chat_integration.pending_mfa SET state='aborted' WHERE staff_id=s.id AND state IN ('pending','claimed');
 INSERT INTO cs_v013_chat_integration.pending_mfa(digest,staff_id,permit_id,epoch,credential_revision,ip,expires_at,state) VALUES(p_digest,s.id,v.id,s.epoch,s.credential_revision,p_ip,t+interval '2 minutes','pending');
 RETURN true;
END $$;
-- Commit claim BEFORE contacting verifier. A claim is consumed even if verification fails.
CREATE FUNCTION cs_v013_chat_integration.claim_pending(p_digest bytea,p_ip inet,p_claim uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid uuid; s cs_v013_chat_integration.staff%ROWTYPE; p cs_v013_chat_integration.pending_mfa%ROWTYPE; t timestamptz;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_claim IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT staff_id INTO aid FROM cs_v013_chat_integration.pending_mfa WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=aid FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO p FROM cs_v013_chat_integration.pending_mfa WHERE digest=p_digest AND staff_id=s.id FOR UPDATE;
 IF NOT FOUND OR p.state<>'pending' THEN RETURN NULL; END IF;
 t:=clock_timestamp();
 IF NOT s.enabled OR s.reset_pending OR p.epoch<>s.epoch OR p.credential_revision<>s.credential_revision OR p.expires_at<=t OR p.ip IS DISTINCT FROM p_ip OR NOT cs_v013_chat_integration.ip_allowed(s.id,p_ip) THEN RETURN NULL; END IF;
 UPDATE cs_v013_chat_integration.pending_mfa SET state='claimed',claim_id=p_claim,claim_until=least(p.expires_at,t+interval '30 seconds') WHERE digest=p_digest;
 RETURN s.id;
END $$;
-- Trusted MFA-worker adapter only: p_verified is an internal verifier outcome,
-- NOT an HTTP argument or evidence of a real MFA provider. No grant is made.
CREATE FUNCTION cs_v013_chat_integration.finish_pending(p_digest bytea,p_ip inet,p_claim uuid,p_verified boolean,p_session bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid uuid; s cs_v013_chat_integration.staff%ROWTYPE; p cs_v013_chat_integration.pending_mfa%ROWTYPE; t timestamptz;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_claim IS NULL THEN RETURN false; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT staff_id INTO aid FROM cs_v013_chat_integration.pending_mfa WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=aid FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO p FROM cs_v013_chat_integration.pending_mfa WHERE digest=p_digest AND staff_id=s.id FOR UPDATE;
 IF NOT FOUND OR p.state<>'claimed' OR p.claim_id IS DISTINCT FROM p_claim THEN RETURN false; END IF;
 t:=clock_timestamp();
 UPDATE cs_v013_chat_integration.pending_mfa SET state='aborted' WHERE digest=p_digest;
 IF p_verified IS DISTINCT FROM true OR NOT s.enabled OR s.reset_pending OR p.epoch<>s.epoch OR p.credential_revision<>s.credential_revision OR p.claim_until IS NULL OR p.claim_until<=t OR p.expires_at<=t OR p.ip IS DISTINCT FROM p_ip OR NOT cs_v013_chat_integration.ip_allowed(s.id,p_ip) THEN RETURN false; END IF;
 IF p_session IS NULL OR octet_length(p_session)<>32 OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.pending_mfa WHERE digest=p_session) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.session WHERE digest=p_session) THEN RETURN false; END IF;
 IF (SELECT count(*) FROM cs_v013_chat_integration.session WHERE staff_id=s.id AND NOT revoked AND expires_at>t AND epoch=s.epoch AND credential_revision=s.credential_revision)>=3 THEN RETURN false; END IF;
 INSERT INTO cs_v013_chat_integration.session(digest,staff_id,epoch,credential_revision,aal,expires_at,revoked) VALUES(p_session,s.id,s.epoch,s.credential_revision,2,t+interval '30 minutes',false);
 UPDATE cs_v013_chat_integration.pending_mfa SET state='finished' WHERE digest=p_digest;
 RETURN true;
END $$;
-- No authorization data is returned to browsers, just a boolean.
CREATE FUNCTION cs_v013_chat_integration.session_ok(p_digest bytea,p_ip inet) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled)
 AND EXISTS(SELECT 1 FROM cs_v013_chat_integration.session v JOIN cs_v013_chat_integration.staff s ON s.id=v.staff_id
 WHERE v.digest=p_digest AND v.aal=2 AND NOT v.revoked AND v.expires_at>clock_timestamp() AND s.enabled AND NOT s.reset_pending AND v.epoch=s.epoch AND v.credential_revision=s.credential_revision AND cs_v013_chat_integration.ip_allowed(s.id,p_ip))
$$;
-- Logout remains possible even after disable/IP change; token possession only
-- revokes that exact token. Lock each staff row in a stable order.
CREATE FUNCTION cs_v013_chat_integration.revoke_tokens(p_pending bytea,p_session bytea) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a uuid;
BEGIN
 FOR a IN SELECT id FROM cs_v013_chat_integration.staff WHERE id IN (
 SELECT staff_id FROM cs_v013_chat_integration.pending_mfa WHERE digest=p_pending
 UNION SELECT staff_id FROM cs_v013_chat_integration.session WHERE digest=p_session) ORDER BY id FOR UPDATE
 LOOP
  UPDATE cs_v013_chat_integration.pending_mfa SET state='aborted' WHERE staff_id=a AND digest=p_pending AND state IN ('pending','claimed');
  UPDATE cs_v013_chat_integration.session SET revoked=true WHERE staff_id=a AND digest=p_session;
 END LOOP;
 RETURN true;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v013_chat_integration FROM PUBLIC,anon,authenticated,service_role;
-- No grants, rows or activation. No actual MFA factor or verifier is implemented here.


-- Isolated fixture extension ONLY; apply after unified-session-extension.sql.
-- Not a production migration. No actual member profile data, grants or seed rows.

SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE TABLE cs_v013_chat_integration.member_label(
 member_id uuid PRIMARY KEY,
 uid text NOT NULL CHECK(char_length(uid) BETWEEN 1 AND 40),
 nickname text NOT NULL CHECK(char_length(nickname)<=100)
);
-- A member submission read by an employee, not a member reading a staff reply.
-- Bind to source body digest so an edited body never inherits an old receipt.
CREATE TABLE cs_v013_chat_integration.staff_read(
 thread_id uuid NOT NULL REFERENCES cs_v013_chat_integration.assignment,
 staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,
 epoch integer NOT NULL CHECK(epoch>0),
 body_digest bytea NOT NULL CHECK(octet_length(body_digest)=32),
 read_at timestamptz NOT NULL,
 PRIMARY KEY(thread_id,staff_id,epoch,body_digest)
);
ALTER TABLE cs_v013_chat_integration.member_label ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.staff_read ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cs_v013_chat_integration.member_label,cs_v013_chat_integration.staff_read FROM PUBLIC,anon,authenticated,service_role;
-- No member read receipt is inferred from notice_reads. No attachment paths exposed.
-- All assignment / IP / staff writers must lock the corresponding staff rows
-- before any modification; reassignment locks both staff rows in UUID order.


-- Isolated fixture only. Apply after desk-read-extension.sql.
-- No real accounts, IPs, secrets, grants or automatic activation.

SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE TABLE cs_v013_chat_integration.login_rate_gate(
 singleton boolean PRIMARY KEY CHECK(singleton), bucket bigint NOT NULL CHECK(bucket>=0)
);
CREATE TABLE cs_v013_chat_integration.login_rate(
 bucket bigint NOT NULL CHECK(bucket>=0),
 kind text NOT NULL CHECK(kind IN ('global','ip','account','pending')),
 key_digest bytea NOT NULL CHECK(octet_length(key_digest)=32),
 attempts integer NOT NULL CHECK(attempts BETWEEN 1 AND 100),
 PRIMARY KEY(bucket,kind,key_digest)
);
ALTER TABLE cs_v013_chat_integration.login_rate_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.login_rate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cs_v013_chat_integration.login_rate_gate,cs_v013_chat_integration.login_rate FROM PUBLIC,anon,authenticated,service_role;
-- One global admission gate; charge attempts before account lookup or MFA claim.
-- Limits are candidate settings, shared across instances: 100/min globally,
-- 10/min per IP, 5/min per account or pending token. No automatic retry.
-- Keys are domain-separated HMAC digests supplied by trusted server only.
CREATE FUNCTION cs_v013_chat_integration.reserve_login(p_stage text,p_ip bytea,p_subject bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE prior_bucket bigint; current_bucket bigint; subject_kind text;
 global_key bytea:=decode(repeat('00',32),'hex');
BEGIN
 IF p_stage IS NULL OR p_stage NOT IN ('password','mfa') OR p_ip IS NULL OR p_subject IS NULL OR octet_length(p_ip)<>32 OR octet_length(p_subject)<>32 THEN RETURN false; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT bucket INTO prior_bucket FROM cs_v013_chat_integration.login_rate_gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 current_bucket:=floor(extract(epoch FROM clock_timestamp())/60)::bigint;
 IF current_bucket<prior_bucket THEN RETURN false; END IF;
 IF current_bucket>prior_bucket THEN
  DELETE FROM cs_v013_chat_integration.login_rate WHERE bucket<current_bucket;
  UPDATE cs_v013_chat_integration.login_rate_gate SET bucket=current_bucket WHERE singleton;
 END IF;
 subject_kind:=CASE WHEN p_stage='password' THEN 'account' ELSE 'pending' END;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.login_rate WHERE bucket=current_bucket AND kind='global' AND key_digest=global_key AND attempts>=100)
 OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.login_rate WHERE bucket=current_bucket AND kind='ip' AND key_digest=p_ip AND attempts>=10)
 OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.login_rate WHERE bucket=current_bucket AND kind=subject_kind AND key_digest=p_subject AND attempts>=5) THEN RETURN false; END IF;
 -- At most 201 rows in the active minute: global + 100 IPs + 100 subjects.
 INSERT INTO cs_v013_chat_integration.login_rate(bucket,kind,key_digest,attempts)
 VALUES(current_bucket,'global',global_key,1),(current_bucket,'ip',p_ip,1),(current_bucket,subject_kind,p_subject,1)
 ON CONFLICT(bucket,kind,key_digest) DO UPDATE SET attempts=login_rate.attempts+1;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION cs_v013_chat_integration.reserve_login(text,bytea,bytea) FROM PUBLIC,anon,authenticated,service_role;
-- Gate intentionally empty; no public RPC, role, permission exception or cron.


-- ISOLATED CANDIDATE ONLY. Never apply to production or existing shared schemas.
-- Internal worker roles, NOT employee accounts, NOT exposed to browser.
-- These roles have direct DML needed by invoker functions and row locks.
-- RLS true policies are intentionally restricted to the exact synthetic fixture roles.
-- They do NOT provide member-level isolation against a compromised worker.
-- Admin writer, actual MFA and production bridge are out of scope.
-- Do not enable LOGIN, supply passwords, or activate control.

SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF to_regnamespace('cs_v013_chat_integration') IS NULL THEN RAISE EXCEPTION 'fixture schema missing'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker')) THEN RAISE EXCEPTION 'role collision'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) THEN RAISE EXCEPTION 'fixture not empty or activated'; END IF;
END $$;
CREATE ROLE cs_v013_credential_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1;
ALTER ROLE cs_v013_credential_worker SET search_path=pg_catalog;
GRANT USAGE ON SCHEMA cs_v013_chat_integration TO cs_v013_credential_worker;
GRANT SELECT (singleton,enabled) ON cs_v013_chat_integration.control TO cs_v013_credential_worker;
CREATE POLICY credential_select ON cs_v013_chat_integration.control FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT UPDATE (singleton) ON cs_v013_chat_integration.control TO cs_v013_credential_worker;
CREATE POLICY credential_update ON cs_v013_chat_integration.control FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT (singleton,bucket) ON cs_v013_chat_integration.gate TO cs_v013_credential_worker;
CREATE POLICY credential_select ON cs_v013_chat_integration.gate FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT UPDATE (bucket) ON cs_v013_chat_integration.gate TO cs_v013_credential_worker;
CREATE POLICY credential_update ON cs_v013_chat_integration.gate FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT (id,active,aal) ON cs_v013_chat_integration.admin TO cs_v013_credential_worker;
CREATE POLICY credential_select ON cs_v013_chat_integration.admin FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT SELECT ON cs_v013_chat_integration.staff TO cs_v013_credential_worker;
CREATE POLICY credential_select ON cs_v013_chat_integration.staff FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT UPDATE (credential_revision,reset_pending,enabled,epoch) ON cs_v013_chat_integration.staff TO cs_v013_credential_worker;
CREATE POLICY credential_update ON cs_v013_chat_integration.staff FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_chat_integration.credential TO cs_v013_credential_worker;
CREATE POLICY credential_select ON cs_v013_chat_integration.credential FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.credential TO cs_v013_credential_worker;
CREATE POLICY credential_insert ON cs_v013_chat_integration.credential FOR INSERT TO cs_v013_credential_worker WITH CHECK (true);
GRANT UPDATE (revision,algorithm,salt,digest) ON cs_v013_chat_integration.credential TO cs_v013_credential_worker;
CREATE POLICY credential_update ON cs_v013_chat_integration.credential FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_chat_integration.permit TO cs_v013_credential_worker;
CREATE POLICY credential_select ON cs_v013_chat_integration.permit FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.permit TO cs_v013_credential_worker;
CREATE POLICY credential_insert ON cs_v013_chat_integration.permit FOR INSERT TO cs_v013_credential_worker WITH CHECK (true);
GRANT UPDATE (state,claim_deadline,completed_at) ON cs_v013_chat_integration.permit TO cs_v013_credential_worker;
CREATE POLICY credential_update ON cs_v013_chat_integration.permit FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT INSERT ON cs_v013_chat_integration.audit TO cs_v013_credential_worker;
CREATE POLICY credential_insert ON cs_v013_chat_integration.audit FOR INSERT TO cs_v013_credential_worker WITH CHECK (true);
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.reserve(uuid,uuid,text,text,integer,integer) TO cs_v013_credential_worker;
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.claim(text,uuid,uuid,text,integer) TO cs_v013_credential_worker;
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.finish(text,uuid,uuid,text,integer,boolean,bytea,bytea) TO cs_v013_credential_worker;
CREATE ROLE cs_v013_session_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1;
ALTER ROLE cs_v013_session_worker SET search_path=pg_catalog;
GRANT USAGE ON SCHEMA cs_v013_chat_integration TO cs_v013_session_worker;
GRANT SELECT (singleton,enabled) ON cs_v013_chat_integration.control TO cs_v013_session_worker;
CREATE POLICY session_select ON cs_v013_chat_integration.control FOR SELECT TO cs_v013_session_worker USING (true);
GRANT UPDATE (singleton) ON cs_v013_chat_integration.control TO cs_v013_session_worker;
CREATE POLICY session_update ON cs_v013_chat_integration.control FOR UPDATE TO cs_v013_session_worker USING (true) WITH CHECK (true);
GRANT SELECT (singleton) ON cs_v013_chat_integration.gate TO cs_v013_session_worker;
CREATE POLICY session_select ON cs_v013_chat_integration.gate FOR SELECT TO cs_v013_session_worker USING (true);
GRANT UPDATE (singleton) ON cs_v013_chat_integration.gate TO cs_v013_session_worker;
CREATE POLICY session_update ON cs_v013_chat_integration.gate FOR UPDATE TO cs_v013_session_worker USING (true) WITH CHECK (true);
GRANT SELECT (id,account,enabled,epoch,credential_revision,reset_pending) ON cs_v013_chat_integration.staff TO cs_v013_session_worker;
CREATE POLICY session_select ON cs_v013_chat_integration.staff FOR SELECT TO cs_v013_session_worker USING (true);
GRANT UPDATE (id) ON cs_v013_chat_integration.staff TO cs_v013_session_worker;
CREATE POLICY session_update ON cs_v013_chat_integration.staff FOR UPDATE TO cs_v013_session_worker USING (true) WITH CHECK (true);
GRANT SELECT (id,staff_id,actor,kind,state,epoch,revision,completed_at,login_consumed_at) ON cs_v013_chat_integration.permit TO cs_v013_session_worker;
CREATE POLICY session_select ON cs_v013_chat_integration.permit FOR SELECT TO cs_v013_session_worker USING (true);
GRANT UPDATE (login_consumed_at) ON cs_v013_chat_integration.permit TO cs_v013_session_worker;
CREATE POLICY session_update ON cs_v013_chat_integration.permit FOR UPDATE TO cs_v013_session_worker USING (true) WITH CHECK (true);
GRANT SELECT (staff_id,network,effect) ON cs_v013_chat_integration.ip_rule TO cs_v013_session_worker;
CREATE POLICY session_select ON cs_v013_chat_integration.ip_rule FOR SELECT TO cs_v013_session_worker USING (true);
GRANT SELECT ON cs_v013_chat_integration.pending_mfa TO cs_v013_session_worker;
CREATE POLICY session_select ON cs_v013_chat_integration.pending_mfa FOR SELECT TO cs_v013_session_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.pending_mfa TO cs_v013_session_worker;
CREATE POLICY session_insert ON cs_v013_chat_integration.pending_mfa FOR INSERT TO cs_v013_session_worker WITH CHECK (true);
GRANT UPDATE (state,claim_id,claim_until) ON cs_v013_chat_integration.pending_mfa TO cs_v013_session_worker;
CREATE POLICY session_update ON cs_v013_chat_integration.pending_mfa FOR UPDATE TO cs_v013_session_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_chat_integration.session TO cs_v013_session_worker;
CREATE POLICY session_select ON cs_v013_chat_integration.session FOR SELECT TO cs_v013_session_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.session TO cs_v013_session_worker;
CREATE POLICY session_insert ON cs_v013_chat_integration.session FOR INSERT TO cs_v013_session_worker WITH CHECK (true);
GRANT UPDATE (revoked) ON cs_v013_chat_integration.session TO cs_v013_session_worker;
CREATE POLICY session_update ON cs_v013_chat_integration.session FOR UPDATE TO cs_v013_session_worker USING (true) WITH CHECK (true);
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.ip_allowed(uuid,inet) TO cs_v013_session_worker;
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.issue_pending(uuid,text,inet,bytea) TO cs_v013_session_worker;
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.claim_pending(bytea,inet,uuid) TO cs_v013_session_worker;
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.finish_pending(bytea,inet,uuid,boolean,bytea) TO cs_v013_session_worker;
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.session_ok(bytea,inet) TO cs_v013_session_worker;
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.revoke_tokens(bytea,bytea) TO cs_v013_session_worker;
CREATE ROLE cs_v013_chat_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1;
ALTER ROLE cs_v013_chat_worker SET search_path=pg_catalog;
GRANT USAGE ON SCHEMA cs_v013_chat_integration TO cs_v013_chat_worker;
GRANT SELECT (singleton,enabled) ON cs_v013_chat_integration.control TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.control FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT UPDATE (singleton) ON cs_v013_chat_integration.control TO cs_v013_chat_worker;
CREATE POLICY chat_update ON cs_v013_chat_integration.control FOR UPDATE TO cs_v013_chat_worker USING (true) WITH CHECK (true);
GRANT SELECT (id,enabled,epoch,credential_revision,reset_pending) ON cs_v013_chat_integration.staff TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.staff FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT UPDATE (id) ON cs_v013_chat_integration.staff TO cs_v013_chat_worker;
CREATE POLICY chat_update ON cs_v013_chat_integration.staff FOR UPDATE TO cs_v013_chat_worker USING (true) WITH CHECK (true);
GRANT SELECT (digest,staff_id,epoch,credential_revision,aal,expires_at,revoked) ON cs_v013_chat_integration.session TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.session FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT UPDATE (digest) ON cs_v013_chat_integration.session TO cs_v013_chat_worker;
CREATE POLICY chat_update ON cs_v013_chat_integration.session FOR UPDATE TO cs_v013_chat_worker USING (true) WITH CHECK (true);
GRANT SELECT (staff_id,network,effect) ON cs_v013_chat_integration.ip_rule TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.ip_rule FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT SELECT (id,staff_id,member_id,feedback_id,mode) ON cs_v013_chat_integration.assignment TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.assignment FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT UPDATE (id) ON cs_v013_chat_integration.assignment TO cs_v013_chat_worker;
CREATE POLICY chat_update ON cs_v013_chat_integration.assignment FOR UPDATE TO cs_v013_chat_worker USING (true) WITH CHECK (true);
GRANT SELECT (id,user_id,title,status,body,reply,revision,created_at,updated_at) ON cs_v013_chat_integration.feedback TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.feedback FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT UPDATE (reply,status,revision,updated_at) ON cs_v013_chat_integration.feedback TO cs_v013_chat_worker;
CREATE POLICY chat_update ON cs_v013_chat_integration.feedback FOR UPDATE TO cs_v013_chat_worker USING (true) WITH CHECK (true);
GRANT SELECT (id) ON cs_v013_chat_integration.notices TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.notices FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT INSERT (id,recipient,title,body,published,created_at) ON cs_v013_chat_integration.notices TO cs_v013_chat_worker;
CREATE POLICY chat_insert ON cs_v013_chat_integration.notices FOR INSERT TO cs_v013_chat_worker WITH CHECK (true);
GRANT SELECT ON cs_v013_chat_integration.receipt TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.receipt FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.receipt TO cs_v013_chat_worker;
CREATE POLICY chat_insert ON cs_v013_chat_integration.receipt FOR INSERT TO cs_v013_chat_worker WITH CHECK (true);
GRANT SELECT (member_id,uid,nickname) ON cs_v013_chat_integration.member_label TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.member_label FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT SELECT (thread_id,staff_id,epoch,body_digest) ON cs_v013_chat_integration.staff_read TO cs_v013_chat_worker;
CREATE POLICY chat_select ON cs_v013_chat_integration.staff_read FOR SELECT TO cs_v013_chat_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.staff_read TO cs_v013_chat_worker;
CREATE POLICY chat_insert ON cs_v013_chat_integration.staff_read FOR INSERT TO cs_v013_chat_worker WITH CHECK (true);
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.ip_allowed(uuid,inet) TO cs_v013_chat_worker;
CREATE ROLE cs_v013_rate_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1;
ALTER ROLE cs_v013_rate_worker SET search_path=pg_catalog;
GRANT USAGE ON SCHEMA cs_v013_chat_integration TO cs_v013_rate_worker;
GRANT SELECT (singleton,enabled) ON cs_v013_chat_integration.control TO cs_v013_rate_worker;
CREATE POLICY rate_select ON cs_v013_chat_integration.control FOR SELECT TO cs_v013_rate_worker USING (true);
GRANT UPDATE (singleton) ON cs_v013_chat_integration.control TO cs_v013_rate_worker;
CREATE POLICY rate_update ON cs_v013_chat_integration.control FOR UPDATE TO cs_v013_rate_worker USING (true) WITH CHECK (true);
GRANT SELECT (singleton,bucket) ON cs_v013_chat_integration.login_rate_gate TO cs_v013_rate_worker;
CREATE POLICY rate_select ON cs_v013_chat_integration.login_rate_gate FOR SELECT TO cs_v013_rate_worker USING (true);
GRANT UPDATE (bucket) ON cs_v013_chat_integration.login_rate_gate TO cs_v013_rate_worker;
CREATE POLICY rate_update ON cs_v013_chat_integration.login_rate_gate FOR UPDATE TO cs_v013_rate_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_chat_integration.login_rate TO cs_v013_rate_worker;
CREATE POLICY rate_select ON cs_v013_chat_integration.login_rate FOR SELECT TO cs_v013_rate_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.login_rate TO cs_v013_rate_worker;
CREATE POLICY rate_insert ON cs_v013_chat_integration.login_rate FOR INSERT TO cs_v013_rate_worker WITH CHECK (true);
GRANT UPDATE (attempts) ON cs_v013_chat_integration.login_rate TO cs_v013_rate_worker;
CREATE POLICY rate_update ON cs_v013_chat_integration.login_rate FOR UPDATE TO cs_v013_rate_worker USING (true) WITH CHECK (true);
GRANT DELETE ON cs_v013_chat_integration.login_rate TO cs_v013_rate_worker;
CREATE POLICY rate_delete ON cs_v013_chat_integration.login_rate FOR DELETE TO cs_v013_rate_worker USING (true);
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.reserve_login(text,bytea,bytea) TO cs_v013_rate_worker;
-- Identity-generated audit sequence may require explicit USAGE for inserts.
GRANT USAGE ON SEQUENCE cs_v013_chat_integration.audit_seq_seq TO cs_v013_credential_worker;
-- No grant of manage() or any real admin function; no public RPC.
-- This is a review candidate; must verify exact identities, default ACLs,
-- inherited PUBLIC privileges, column grants, policy coverage and FK/lock behavior.

-- Catalog assertions only; no SET ROLE, activation, or fixture data.
DO $acl_test$
DECLARE
 ns oid:=to_regnamespace('cs_v013_chat_integration');
 role_names text[]:=ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker'];
BEGIN
 IF (SELECT count(*) FROM pg_roles WHERE rolname=ANY(role_names) AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication OR rolbypassrls) AND rolconnlimit=1 AND 'search_path=pg_catalog'=ANY(rolconfig))<>4 THEN RAISE EXCEPTION 'A01 role attributes'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles r JOIN pg_auth_members m ON m.member=r.oid WHERE r.rolname=ANY(role_names)) THEN RAISE EXCEPTION 'A02 unexpected memberships'; END IF;
 IF (SELECT count(*) FROM pg_class WHERE relnamespace=ns AND relkind='r' AND relrowsecurity)<>18 THEN RAISE EXCEPTION 'A03 RLS'; END IF;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=ns AND NOT prosecdef)<>11 THEN RAISE EXCEPTION 'A04 invoker'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(role_names) r WHERE NOT has_schema_privilege(r,ns,'USAGE') OR has_schema_privilege(r,ns,'CREATE')) THEN RAISE EXCEPTION 'A05 schema'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN pg_class c CROSS JOIN (VALUES('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')) op(priv)
 WHERE r.rolname=ANY(role_names) AND c.relnamespace=ns AND c.relkind='r' AND
 has_table_privilege(r.oid,c.oid,op.priv) IS DISTINCT FROM EXISTS(SELECT 1 FROM (VALUES
('cs_v013_credential_worker','staff','SELECT','*'),
('cs_v013_credential_worker','credential','SELECT','*'),
('cs_v013_credential_worker','credential','INSERT','*'),
('cs_v013_credential_worker','permit','SELECT','*'),
('cs_v013_credential_worker','permit','INSERT','*'),
('cs_v013_credential_worker','audit','INSERT','*'),
('cs_v013_session_worker','pending_mfa','SELECT','*'),
('cs_v013_session_worker','pending_mfa','INSERT','*'),
('cs_v013_session_worker','session','SELECT','*'),
('cs_v013_session_worker','session','INSERT','*'),
('cs_v013_chat_worker','receipt','SELECT','*'),
('cs_v013_chat_worker','receipt','INSERT','*'),
('cs_v013_chat_worker','staff_read','INSERT','*'),
('cs_v013_rate_worker','login_rate','SELECT','*'),
('cs_v013_rate_worker','login_rate','INSERT','*'),
('cs_v013_rate_worker','login_rate','DELETE','*')
 ) e(role_name,table_name,priv,col) WHERE e.role_name=r.rolname AND e.table_name=c.relname AND e.priv=op.priv))
 THEN RAISE EXCEPTION 'A06 table ACL'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN pg_class c JOIN pg_attribute a ON a.attrelid=c.oid CROSS JOIN (VALUES('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) op(priv)
 WHERE r.rolname=ANY(role_names) AND c.relnamespace=ns AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped AND
 has_column_privilege(r.oid,c.oid,a.attnum,op.priv) IS DISTINCT FROM EXISTS(SELECT 1 FROM (VALUES
('cs_v013_credential_worker','control','SELECT','singleton'),
('cs_v013_credential_worker','control','SELECT','enabled'),
('cs_v013_credential_worker','control','UPDATE','singleton'),
('cs_v013_credential_worker','gate','SELECT','singleton'),
('cs_v013_credential_worker','gate','SELECT','bucket'),
('cs_v013_credential_worker','gate','UPDATE','bucket'),
('cs_v013_credential_worker','admin','SELECT','id'),
('cs_v013_credential_worker','admin','SELECT','active'),
('cs_v013_credential_worker','admin','SELECT','aal'),
('cs_v013_credential_worker','staff','SELECT','*'),
('cs_v013_credential_worker','staff','UPDATE','credential_revision'),
('cs_v013_credential_worker','staff','UPDATE','reset_pending'),
('cs_v013_credential_worker','staff','UPDATE','enabled'),
('cs_v013_credential_worker','staff','UPDATE','epoch'),
('cs_v013_credential_worker','credential','SELECT','*'),
('cs_v013_credential_worker','credential','INSERT','*'),
('cs_v013_credential_worker','credential','UPDATE','revision'),
('cs_v013_credential_worker','credential','UPDATE','algorithm'),
('cs_v013_credential_worker','credential','UPDATE','salt'),
('cs_v013_credential_worker','credential','UPDATE','digest'),
('cs_v013_credential_worker','permit','SELECT','*'),
('cs_v013_credential_worker','permit','INSERT','*'),
('cs_v013_credential_worker','permit','UPDATE','state'),
('cs_v013_credential_worker','permit','UPDATE','claim_deadline'),
('cs_v013_credential_worker','permit','UPDATE','completed_at'),
('cs_v013_credential_worker','audit','INSERT','*'),
('cs_v013_session_worker','control','SELECT','singleton'),
('cs_v013_session_worker','control','SELECT','enabled'),
('cs_v013_session_worker','control','UPDATE','singleton'),
('cs_v013_session_worker','gate','SELECT','singleton'),
('cs_v013_session_worker','gate','UPDATE','singleton'),
('cs_v013_session_worker','staff','SELECT','id'),
('cs_v013_session_worker','staff','SELECT','account'),
('cs_v013_session_worker','staff','SELECT','enabled'),
('cs_v013_session_worker','staff','SELECT','epoch'),
('cs_v013_session_worker','staff','SELECT','credential_revision'),
('cs_v013_session_worker','staff','SELECT','reset_pending'),
('cs_v013_session_worker','staff','UPDATE','id'),
('cs_v013_session_worker','permit','SELECT','id'),
('cs_v013_session_worker','permit','SELECT','staff_id'),
('cs_v013_session_worker','permit','SELECT','actor'),
('cs_v013_session_worker','permit','SELECT','kind'),
('cs_v013_session_worker','permit','SELECT','state'),
('cs_v013_session_worker','permit','SELECT','epoch'),
('cs_v013_session_worker','permit','SELECT','revision'),
('cs_v013_session_worker','permit','SELECT','completed_at'),
('cs_v013_session_worker','permit','SELECT','login_consumed_at'),
('cs_v013_session_worker','permit','UPDATE','login_consumed_at'),
('cs_v013_session_worker','ip_rule','SELECT','staff_id'),
('cs_v013_session_worker','ip_rule','SELECT','network'),
('cs_v013_session_worker','ip_rule','SELECT','effect'),
('cs_v013_session_worker','pending_mfa','SELECT','*'),
('cs_v013_session_worker','pending_mfa','INSERT','*'),
('cs_v013_session_worker','pending_mfa','UPDATE','state'),
('cs_v013_session_worker','pending_mfa','UPDATE','claim_id'),
('cs_v013_session_worker','pending_mfa','UPDATE','claim_until'),
('cs_v013_session_worker','session','SELECT','*'),
('cs_v013_session_worker','session','INSERT','*'),
('cs_v013_session_worker','session','UPDATE','revoked'),
('cs_v013_chat_worker','control','SELECT','singleton'),
('cs_v013_chat_worker','control','SELECT','enabled'),
('cs_v013_chat_worker','control','UPDATE','singleton'),
('cs_v013_chat_worker','staff','SELECT','id'),
('cs_v013_chat_worker','staff','SELECT','enabled'),
('cs_v013_chat_worker','staff','SELECT','epoch'),
('cs_v013_chat_worker','staff','SELECT','credential_revision'),
('cs_v013_chat_worker','staff','SELECT','reset_pending'),
('cs_v013_chat_worker','staff','UPDATE','id'),
('cs_v013_chat_worker','session','SELECT','digest'),
('cs_v013_chat_worker','session','SELECT','staff_id'),
('cs_v013_chat_worker','session','SELECT','epoch'),
('cs_v013_chat_worker','session','SELECT','credential_revision'),
('cs_v013_chat_worker','session','SELECT','aal'),
('cs_v013_chat_worker','session','SELECT','expires_at'),
('cs_v013_chat_worker','session','SELECT','revoked'),
('cs_v013_chat_worker','session','UPDATE','digest'),
('cs_v013_chat_worker','ip_rule','SELECT','staff_id'),
('cs_v013_chat_worker','ip_rule','SELECT','network'),
('cs_v013_chat_worker','ip_rule','SELECT','effect'),
('cs_v013_chat_worker','assignment','SELECT','id'),
('cs_v013_chat_worker','assignment','SELECT','staff_id'),
('cs_v013_chat_worker','assignment','SELECT','member_id'),
('cs_v013_chat_worker','assignment','SELECT','feedback_id'),
('cs_v013_chat_worker','assignment','SELECT','mode'),
('cs_v013_chat_worker','assignment','UPDATE','id'),
('cs_v013_chat_worker','feedback','SELECT','id'),
('cs_v013_chat_worker','feedback','SELECT','user_id'),
('cs_v013_chat_worker','feedback','SELECT','title'),
('cs_v013_chat_worker','feedback','SELECT','status'),
('cs_v013_chat_worker','feedback','SELECT','body'),
('cs_v013_chat_worker','feedback','SELECT','reply'),
('cs_v013_chat_worker','feedback','SELECT','revision'),
('cs_v013_chat_worker','feedback','SELECT','created_at'),
('cs_v013_chat_worker','feedback','SELECT','updated_at'),
('cs_v013_chat_worker','feedback','UPDATE','reply'),
('cs_v013_chat_worker','feedback','UPDATE','status'),
('cs_v013_chat_worker','feedback','UPDATE','revision'),
('cs_v013_chat_worker','feedback','UPDATE','updated_at'),
('cs_v013_chat_worker','notices','SELECT','id'),
('cs_v013_chat_worker','notices','INSERT','id'),
('cs_v013_chat_worker','notices','INSERT','recipient'),
('cs_v013_chat_worker','notices','INSERT','title'),
('cs_v013_chat_worker','notices','INSERT','body'),
('cs_v013_chat_worker','notices','INSERT','published'),
('cs_v013_chat_worker','notices','INSERT','created_at'),
('cs_v013_chat_worker','receipt','SELECT','*'),
('cs_v013_chat_worker','receipt','INSERT','*'),
('cs_v013_chat_worker','member_label','SELECT','member_id'),
('cs_v013_chat_worker','member_label','SELECT','uid'),
('cs_v013_chat_worker','member_label','SELECT','nickname'),
('cs_v013_chat_worker','staff_read','SELECT','thread_id'),
('cs_v013_chat_worker','staff_read','SELECT','staff_id'),
('cs_v013_chat_worker','staff_read','SELECT','epoch'),
('cs_v013_chat_worker','staff_read','SELECT','body_digest'),
('cs_v013_chat_worker','staff_read','INSERT','*'),
('cs_v013_rate_worker','control','SELECT','singleton'),
('cs_v013_rate_worker','control','SELECT','enabled'),
('cs_v013_rate_worker','control','UPDATE','singleton'),
('cs_v013_rate_worker','login_rate_gate','SELECT','singleton'),
('cs_v013_rate_worker','login_rate_gate','SELECT','bucket'),
('cs_v013_rate_worker','login_rate_gate','UPDATE','bucket'),
('cs_v013_rate_worker','login_rate','SELECT','*'),
('cs_v013_rate_worker','login_rate','INSERT','*'),
('cs_v013_rate_worker','login_rate','UPDATE','attempts'),
('cs_v013_rate_worker','login_rate','DELETE','*')
 ) e(role_name,table_name,priv,col) WHERE e.role_name=r.rolname AND e.table_name=c.relname AND e.priv=op.priv AND (e.col='*' OR e.col=a.attname)))
 THEN RAISE EXCEPTION 'A07 column ACL'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN pg_proc p WHERE r.rolname=ANY(role_names) AND p.pronamespace=ns AND
 has_function_privilege(r.oid,p.oid,'EXECUTE') IS DISTINCT FROM EXISTS(SELECT 1 FROM (VALUES
('cs_v013_credential_worker','cs_v013_chat_integration.reserve(uuid,uuid,text,text,integer,integer)'),
('cs_v013_credential_worker','cs_v013_chat_integration.claim(text,uuid,uuid,text,integer)'),
('cs_v013_credential_worker','cs_v013_chat_integration.finish(text,uuid,uuid,text,integer,boolean,bytea,bytea)'),
('cs_v013_session_worker','cs_v013_chat_integration.ip_allowed(uuid,inet)'),
('cs_v013_session_worker','cs_v013_chat_integration.issue_pending(uuid,text,inet,bytea)'),
('cs_v013_session_worker','cs_v013_chat_integration.claim_pending(bytea,inet,uuid)'),
('cs_v013_session_worker','cs_v013_chat_integration.finish_pending(bytea,inet,uuid,boolean,bytea)'),
('cs_v013_session_worker','cs_v013_chat_integration.session_ok(bytea,inet)'),
('cs_v013_session_worker','cs_v013_chat_integration.revoke_tokens(bytea,bytea)'),
('cs_v013_chat_worker','cs_v013_chat_integration.ip_allowed(uuid,inet)'),
('cs_v013_rate_worker','cs_v013_chat_integration.reserve_login(text,bytea,bytea)')
 ) e(role_name,signature) WHERE e.role_name=r.rolname AND to_regprocedure(e.signature)=p.oid))
 THEN RAISE EXCEPTION 'A08 function ACL'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN pg_class c CROSS JOIN (VALUES('USAGE'),('SELECT'),('UPDATE')) op(priv) WHERE r.rolname=ANY(role_names) AND c.relnamespace=ns AND c.relkind='S' AND has_sequence_privilege(r.oid,c.oid,op.priv) IS DISTINCT FROM (r.rolname='cs_v013_credential_worker' AND c.relname='audit_seq_seq' AND op.priv='USAGE')) THEN RAISE EXCEPTION 'A09 sequence ACL'; END IF;
 IF (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=ns)<>55 OR EXISTS(SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=ns AND (cardinality(p.polroles)<>1 OR NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.oid=p.polroles[1] AND r.rolname=ANY(role_names)))) THEN RAISE EXCEPTION 'A10 policy roles'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r CROSS JOIN pg_proc p WHERE p.pronamespace=ns AND has_function_privilege(r,p.oid,'EXECUTE')) OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r CROSS JOIN pg_class c WHERE c.relnamespace=ns AND c.relkind='r' AND (has_any_column_privilege(r,c.oid,'SELECT') OR has_any_column_privilege(r,c.oid,'INSERT') OR has_any_column_privilege(r,c.oid,'UPDATE') OR has_table_privilege(r,c.oid,'DELETE'))) THEN RAISE EXCEPTION 'A11 public API denied'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.staff) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.credential) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.session) THEN RAISE EXCEPTION 'A12 closed empty fixture'; END IF;
END $acl_test$;
COMMIT;
SELECT to_regnamespace('cs_v013_chat_integration') IS NOT NULL AS installed,
 (SELECT count(*) FROM pg_roles WHERE rolname=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker']) AND NOT rolcanlogin)=4 AS roles_closed,
 NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) AS control_empty;
