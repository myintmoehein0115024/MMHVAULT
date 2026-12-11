-- Isolated staging candidate ONLY; requires explicit approval before applying.
-- Existing fixture must remain empty, closed, and all workers NOLOGIN.
-- No enrollment, no real secret or account, no new role, no public RPC.
-- Trusted session service must decrypt and verify the TOTP before consume_mfa_step.
-- Its direct internal DML privileges are NOT a production tenant/security boundary.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $preflight$ BEGIN
 IF to_regnamespace('cs_v013_chat_integration') IS NULL OR to_regclass('cs_v013_chat_integration.mfa_factor') IS NOT NULL THEN RAISE EXCEPTION 'fixture absent or MFA extension exists'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker') AND NOT rolcanlogin AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))<>4 THEN RAISE EXCEPTION 'worker state'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.staff) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.session) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.pending_mfa) THEN RAISE EXCEPTION 'fixture not closed and empty'; END IF;
END $preflight$;
CREATE TABLE cs_v013_chat_integration.mfa_factor(
 staff_id uuid PRIMARY KEY REFERENCES cs_v013_chat_integration.staff(id),
 factor_id uuid NOT NULL UNIQUE,
 version integer NOT NULL CHECK(version>0),
 key_version integer NOT NULL CHECK(key_version>0),
 ciphertext bytea NOT NULL CHECK(octet_length(ciphertext)=20),
 nonce bytea NOT NULL CHECK(octet_length(nonce)=12),
 tag bytea NOT NULL CHECK(octet_length(tag)=16),
 active boolean NOT NULL DEFAULT false,
 last_step bigint NOT NULL DEFAULT -1 CHECK(last_step>=-1),
 last_claim uuid UNIQUE,
 UNIQUE(key_version,nonce),
 CHECK((last_step=-1 AND last_claim IS NULL) OR (last_step>=0 AND last_claim IS NOT NULL))
);
ALTER TABLE cs_v013_chat_integration.mfa_factor ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cs_v013_chat_integration.mfa_factor FROM PUBLIC,anon,authenticated,service_role;
-- Encrypted ciphertext only. AES-256-GCM keys must be separate server-only secrets.
-- Factor enrollment, key rotation and revocation must lock staff before factor,
-- increment account epoch for a changed/revoked factor, and never reset replay state
-- for an unchanged factor. No enrollment writer is authorized by this extension.
GRANT SELECT ON cs_v013_chat_integration.mfa_factor TO cs_v013_session_worker;
GRANT UPDATE(last_step,last_claim) ON cs_v013_chat_integration.mfa_factor TO cs_v013_session_worker;
CREATE POLICY session_factor_select ON cs_v013_chat_integration.mfa_factor FOR SELECT TO cs_v013_session_worker USING (true);
CREATE POLICY session_factor_update ON cs_v013_chat_integration.mfa_factor FOR UPDATE TO cs_v013_session_worker USING (true) WITH CHECK (true);
CREATE FUNCTION cs_v013_chat_integration.load_mfa_factor(p_staff uuid,p_claim uuid,p_ip inet)
RETURNS TABLE(factor_id uuid,version integer,key_version integer,ciphertext bytea,nonce bytea,tag bytea,current_step bigint)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE; p cs_v013_chat_integration.pending_mfa%ROWTYPE; t timestamptz;
BEGIN
 IF p_staff IS NULL OR p_claim IS NULL OR p_ip IS NULL THEN RETURN; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR NOT s.enabled OR s.reset_pending OR NOT cs_v013_chat_integration.ip_allowed(s.id,p_ip) THEN RETURN; END IF;
 SELECT * INTO p FROM cs_v013_chat_integration.pending_mfa WHERE staff_id=s.id AND claim_id=p_claim FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 t:=clock_timestamp();
 IF p.state<>'claimed' OR p.ip IS DISTINCT FROM p_ip OR p.epoch<>s.epoch OR p.credential_revision<>s.credential_revision OR p.claim_until IS NULL OR p.claim_until<=t OR p.expires_at<=t THEN RETURN; END IF;
 RETURN QUERY SELECT f.factor_id,f.version,f.key_version,f.ciphertext,f.nonce,f.tag,floor(extract(epoch FROM t)/30)::bigint FROM cs_v013_chat_integration.mfa_factor f WHERE f.staff_id=s.id AND f.active AND f.last_claim IS DISTINCT FROM p_claim;
END $$;
CREATE FUNCTION cs_v013_chat_integration.consume_mfa_step(p_staff uuid,p_claim uuid,p_ip inet,p_factor uuid,p_version integer,p_step bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE; p cs_v013_chat_integration.pending_mfa%ROWTYPE; f cs_v013_chat_integration.mfa_factor%ROWTYPE; t timestamptz; current_step bigint;
BEGIN
 IF p_staff IS NULL OR p_claim IS NULL OR p_ip IS NULL OR p_factor IS NULL OR p_version IS NULL OR p_version<1 OR p_step IS NULL OR p_step<0 THEN RETURN false; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR NOT s.enabled OR s.reset_pending OR NOT cs_v013_chat_integration.ip_allowed(s.id,p_ip) THEN RETURN false; END IF;
 SELECT * INTO p FROM cs_v013_chat_integration.pending_mfa WHERE staff_id=s.id AND claim_id=p_claim FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO f FROM cs_v013_chat_integration.mfa_factor WHERE staff_id=s.id AND factor_id=p_factor FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 t:=clock_timestamp(); current_step:=floor(extract(epoch FROM t)/30)::bigint;
 IF p.state<>'claimed' OR p.ip IS DISTINCT FROM p_ip OR p.epoch<>s.epoch OR p.credential_revision<>s.credential_revision OR p.claim_until IS NULL OR p.claim_until<=t OR p.expires_at<=t OR NOT f.active OR f.version<>p_version OR f.last_claim IS NOT DISTINCT FROM p_claim OR p_step<=f.last_step OR p_step<greatest(0,current_step-1) OR p_step>current_step THEN RETURN false; END IF;
 UPDATE cs_v013_chat_integration.mfa_factor SET last_step=p_step,last_claim=p_claim WHERE staff_id=s.id AND factor_id=p_factor AND version=p_version AND last_step<p_step;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION cs_v013_chat_integration.load_mfa_factor(uuid,uuid,inet),cs_v013_chat_integration.consume_mfa_step(uuid,uuid,inet,uuid,integer,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.load_mfa_factor(uuid,uuid,inet),cs_v013_chat_integration.consume_mfa_step(uuid,uuid,inet,uuid,integer,bigint) TO cs_v013_session_worker;
-- Existing session completion now additionally requires a durable consumed claim.
CREATE OR REPLACE FUNCTION cs_v013_chat_integration.finish_pending(p_digest bytea,p_ip inet,p_claim uuid,p_verified boolean,p_session bytea)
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
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.mfa_factor WHERE staff_id=s.id AND active AND last_claim=p_claim AND last_step>=0) THEN RETURN false; END IF;
 IF p_session IS NULL OR octet_length(p_session)<>32 OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.pending_mfa WHERE digest=p_session) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.session WHERE digest=p_session) THEN RETURN false; END IF;
 IF (SELECT count(*) FROM cs_v013_chat_integration.session WHERE staff_id=s.id AND NOT revoked AND expires_at>t AND epoch=s.epoch AND credential_revision=s.credential_revision)>=3 THEN RETURN false; END IF;
 INSERT INTO cs_v013_chat_integration.session(digest,staff_id,epoch,credential_revision,aal,expires_at,revoked) VALUES(p_session,s.id,s.epoch,s.credential_revision,2,t+interval '30 minutes',false);
 UPDATE cs_v013_chat_integration.pending_mfa SET state='finished' WHERE digest=p_digest;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION cs_v013_chat_integration.finish_pending(bytea,inet,uuid,boolean,bytea) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
