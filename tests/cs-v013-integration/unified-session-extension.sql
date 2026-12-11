-- Candidate-only session lifecycle extension. Apply after unified-credential-extension.sql.
-- No actual MFA provider, runtime role, grants, public endpoint or seed rows.
BEGIN;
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
COMMIT;
