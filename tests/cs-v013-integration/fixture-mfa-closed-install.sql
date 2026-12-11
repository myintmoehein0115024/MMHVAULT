-- Approved closed Auth-Staging fixture extension only. No activation or seed.
-- Sources: f87d53fa1f38e6e580a5ecb1b9acc63f7a253a96, fe418350e9efaddce039ad64b9f4a5462914e1d8
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $base_guard$
DECLARE n oid:=to_regnamespace('cs_v013_chat_integration'); t text; nonempty boolean;
BEGIN
 IF n IS NULL OR (SELECT count(*) FROM pg_class WHERE relnamespace=n AND relkind='r')<>18 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=n)<>11 OR (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=n)<>55 THEN RAISE EXCEPTION 'unexpected base fixture'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker']) AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication OR rolbypassrls) AND rolconnlimit=1)<>4 THEN RAISE EXCEPTION 'worker state'; END IF;
 IF EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker'])) THEN RAISE EXCEPTION 'active connection'; END IF;
 FOREACH t IN ARRAY ARRAY['feedback','notices','staff','session','ip_rule','assignment','receipt','control','admin','credential','gate','permit','audit','pending_mfa','member_label','staff_read','login_rate_gate','login_rate'] LOOP
  EXECUTE format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE','cs_v013_chat_integration',t);
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I)','cs_v013_chat_integration',t) INTO nonempty;
  IF nonempty THEN RAISE EXCEPTION 'fixture contains rows'; END IF;
 END LOOP;
END $base_guard$;
-- Isolated staging candidate ONLY; requires explicit approval before applying.
-- Existing fixture must remain empty, closed, and all workers NOLOGIN.
-- No enrollment, no real secret or account, no new role, no public RPC.
-- Trusted session service must decrypt and verify the TOTP before consume_mfa_step.
-- Its direct internal DML privileges are NOT a production tenant/security boundary.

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


-- Isolated staging candidate; execute only after separately approved factor extension.
-- No Admin runtime role or EXECUTE grants yet. No actual enrollment or activation.
-- Admin identity/AAL2 must come from a trusted, live server verifier, never client fields.
-- All changes lock control -> gate -> staff -> factor. Enrollment requires disabled staff.

SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $preflight$ BEGIN
 IF to_regclass('cs_v013_chat_integration.mfa_factor') IS NULL THEN RAISE EXCEPTION 'factor extension missing'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker') AND NOT rolcanlogin AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))<>4 THEN RAISE EXCEPTION 'worker state'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.staff) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.mfa_factor) THEN RAISE EXCEPTION 'fixture not closed and empty'; END IF;
END $preflight$;
ALTER TABLE cs_v013_chat_integration.mfa_factor ADD COLUMN enrollment_until timestamptz,
 ADD CONSTRAINT active_factor_not_pending CHECK(NOT active OR enrollment_until IS NULL);
-- Stage a new independently generated factor; replacing an active factor is forbidden
-- until an explicit revoke. Existing factor generation cannot be reused.
CREATE FUNCTION cs_v013_chat_integration.stage_mfa(p_admin uuid,p_staff uuid,p_epoch integer,p_factor uuid,p_version integer,p_key_version integer,p_ciphertext bytea,p_nonce bytea,p_tag bytea)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE; f cs_v013_chat_integration.mfa_factor%ROWTYPE; v integer;
BEGIN
 IF p_admin IS NULL OR p_staff IS NULL OR p_epoch IS NULL OR p_factor IS NULL OR p_version IS NULL OR p_version<1 OR p_key_version IS NULL OR p_key_version<1 OR p_ciphertext IS NULL OR octet_length(p_ciphertext)<>20 OR p_nonce IS NULL OR octet_length(p_nonce)<>12 OR p_tag IS NULL OR octet_length(p_tag)<>16 THEN RETURN 'invalid'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch OR s.epoch>=2147483646 OR s.enabled OR s.reset_pending OR s.credential_revision<1 OR NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.credential WHERE staff_id=s.id AND revision=s.credential_revision) THEN RETURN 'state'; END IF;
 SELECT * INTO f FROM cs_v013_chat_integration.mfa_factor WHERE staff_id=s.id FOR UPDATE;
 IF FOUND THEN
  IF f.active OR f.factor_id=p_factor OR f.version>=2147483646 OR (f.key_version=p_key_version AND f.nonce=p_nonce) THEN RETURN 'conflict'; END IF;
  v:=f.version+1;
 ELSE v:=1; END IF;
 IF p_version IS DISTINCT FROM v THEN RETURN 'conflict'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.mfa_factor WHERE factor_id=p_factor OR (key_version=p_key_version AND nonce=p_nonce)) THEN RETURN 'conflict'; END IF;
 INSERT INTO cs_v013_chat_integration.mfa_factor(staff_id,factor_id,version,key_version,ciphertext,nonce,tag,active,last_step,last_claim,enrollment_until)
 VALUES(s.id,p_factor,v,p_key_version,p_ciphertext,p_nonce,p_tag,false,-1,NULL,clock_timestamp()+interval '10 minutes')
 ON CONFLICT(staff_id) DO UPDATE SET factor_id=EXCLUDED.factor_id,version=EXCLUDED.version,key_version=EXCLUDED.key_version,ciphertext=EXCLUDED.ciphertext,nonce=EXCLUDED.nonce,tag=EXCLUDED.tag,active=false,last_step=-1,last_claim=NULL,enrollment_until=EXCLUDED.enrollment_until;
 UPDATE cs_v013_chat_integration.staff SET epoch=epoch+1 WHERE id=s.id;
 INSERT INTO cs_v013_chat_integration.audit(staff_id,actor,action,epoch,revision) VALUES(s.id,p_admin,'mfa-stage',s.epoch+1,s.credential_revision);
 RETURN 'staged';
END $$;
-- Server-only retrieval for enrollment confirmation; never expose ciphertext, key,
-- or plaintext factor in an ordinary Admin list/details API.
CREATE FUNCTION cs_v013_chat_integration.load_mfa_enrollment(p_admin uuid,p_staff uuid,p_epoch integer,p_factor uuid)
RETURNS TABLE(factor_id uuid,version integer,key_version integer,ciphertext bytea,nonce bytea,tag bytea,current_step bigint)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE; t timestamptz;
BEGIN
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch OR s.enabled OR s.reset_pending THEN RETURN; END IF;
 t:=clock_timestamp();
 RETURN QUERY SELECT f.factor_id,f.version,f.key_version,f.ciphertext,f.nonce,f.tag,floor(extract(epoch FROM t)/30)::bigint FROM cs_v013_chat_integration.mfa_factor f WHERE f.staff_id=s.id AND f.factor_id=p_factor AND NOT f.active AND f.enrollment_until>t AND f.last_step=-1;
END $$;
-- Trusted enrollment verifier must first decrypt and verify possession.
-- Never expose p_step as an Admin/browser action; it is an internal verified result.
CREATE FUNCTION cs_v013_chat_integration.confirm_mfa_enrollment(p_admin uuid,p_staff uuid,p_epoch integer,p_factor uuid,p_version integer,p_step bigint)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE; f cs_v013_chat_integration.mfa_factor%ROWTYPE; t timestamptz; step_now bigint;
BEGIN
 IF p_version IS NULL OR p_version<1 OR p_step IS NULL OR p_step<0 THEN RETURN 'invalid'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch OR s.epoch>=2147483646 OR s.enabled OR s.reset_pending THEN RETURN 'state'; END IF;
 SELECT * INTO f FROM cs_v013_chat_integration.mfa_factor WHERE staff_id=s.id AND factor_id=p_factor FOR UPDATE;
 IF NOT FOUND THEN RETURN 'state'; END IF;
 t:=clock_timestamp();step_now:=floor(extract(epoch FROM t)/30)::bigint;
 IF f.active OR f.version IS DISTINCT FROM p_version OR f.enrollment_until IS NULL OR f.enrollment_until<=t OR f.last_step<>-1 OR p_step<greatest(0,step_now-1) OR p_step>step_now THEN RETURN 'state'; END IF;
 -- Enrollment code is also consumed. factor_id serves as the unique enrollment marker.
 UPDATE cs_v013_chat_integration.mfa_factor SET active=true,enrollment_until=NULL,last_step=p_step,last_claim=f.factor_id WHERE staff_id=s.id;
 UPDATE cs_v013_chat_integration.staff SET epoch=epoch+1 WHERE id=s.id;
 INSERT INTO cs_v013_chat_integration.audit(staff_id,actor,action,epoch,revision) VALUES(s.id,p_admin,'mfa-confirm',s.epoch+1,s.credential_revision);
 RETURN 'confirmed-disabled';
END $$;
CREATE FUNCTION cs_v013_chat_integration.revoke_mfa(p_admin uuid,p_staff uuid,p_epoch integer,p_factor uuid)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE; f cs_v013_chat_integration.mfa_factor%ROWTYPE;
BEGIN
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch OR s.epoch>=2147483646 THEN RETURN 'state'; END IF;
 SELECT * INTO f FROM cs_v013_chat_integration.mfa_factor WHERE staff_id=s.id AND factor_id=p_factor FOR UPDATE;
 IF NOT FOUND OR (NOT f.active AND f.enrollment_until IS NULL) THEN RETURN 'state'; END IF;
 UPDATE cs_v013_chat_integration.mfa_factor SET active=false,enrollment_until=NULL WHERE staff_id=s.id;
 UPDATE cs_v013_chat_integration.staff SET enabled=false,epoch=epoch+1 WHERE id=s.id;
 UPDATE cs_v013_chat_integration.pending_mfa SET state='aborted' WHERE staff_id=s.id AND state IN ('pending','claimed');
 UPDATE cs_v013_chat_integration.session SET revoked=true WHERE staff_id=s.id AND NOT revoked;
 INSERT INTO cs_v013_chat_integration.audit(staff_id,actor,action,epoch,revision) VALUES(s.id,p_admin,'mfa-revoke',s.epoch+1,s.credential_revision);
 RETURN 'revoked-disabled';
END $$;
REVOKE ALL ON FUNCTION cs_v013_chat_integration.stage_mfa(uuid,uuid,integer,uuid,integer,integer,bytea,bytea,bytea),cs_v013_chat_integration.load_mfa_enrollment(uuid,uuid,integer,uuid),cs_v013_chat_integration.confirm_mfa_enrollment(uuid,uuid,integer,uuid,integer,bigint),cs_v013_chat_integration.revoke_mfa(uuid,uuid,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION cs_v013_chat_integration.manage(p_admin uuid,p_staff uuid,p_epoch integer,p_action text,p_account text)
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
  IF p_action='enable' AND NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.mfa_factor WHERE staff_id=s.id AND active AND enrollment_until IS NULL) THEN RETURN 'mfa_required'; END IF;
  IF p_action='reset' AND s.reset_pending THEN RETURN 'pending'; END IF;
  UPDATE cs_v013_chat_integration.staff SET epoch=epoch+1,enabled=CASE WHEN p_action IN ('reset','disable') THEN false WHEN p_action='enable' THEN true ELSE enabled END,reset_pending=CASE WHEN p_action='reset' THEN true ELSE reset_pending END WHERE id=p_staff;
 END IF;
 INSERT INTO cs_v013_chat_integration.audit(staff_id,actor,action,epoch,revision) SELECT id,p_admin,p_action,epoch,credential_revision FROM cs_v013_chat_integration.staff WHERE id=p_staff;
 RETURN 'saved';
END $$;
REVOKE ALL ON FUNCTION cs_v013_chat_integration.manage(uuid,uuid,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;
-- No runtime role grants. Enrollment and Admin authorization adapter remain required.


DO $extension_check$
DECLARE n oid:=to_regnamespace('cs_v013_chat_integration'); t oid:=to_regclass('cs_v013_chat_integration.mfa_factor'); f oid; worker text; x text;
BEGIN
 IF (SELECT count(*) FROM pg_class WHERE relnamespace=n AND relkind='r' AND relrowsecurity)<>19 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=n AND NOT prosecdef)<>17 OR (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=n)<>57 THEN RAISE EXCEPTION 'M01 object counts'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.mfa_factor) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) THEN RAISE EXCEPTION 'M02 closed empty'; END IF;
 FOREACH x IN ARRAY ARRAY['cs_v013_chat_integration.load_mfa_factor(uuid,uuid,inet)','cs_v013_chat_integration.consume_mfa_step(uuid,uuid,inet,uuid,integer,bigint)','cs_v013_chat_integration.stage_mfa(uuid,uuid,integer,uuid,integer,integer,bytea,bytea,bytea)','cs_v013_chat_integration.load_mfa_enrollment(uuid,uuid,integer,uuid)','cs_v013_chat_integration.confirm_mfa_enrollment(uuid,uuid,integer,uuid,integer,bigint)','cs_v013_chat_integration.revoke_mfa(uuid,uuid,integer,uuid)'] LOOP
  f:=to_regprocedure(x);
  IF f IS NULL THEN RAISE EXCEPTION 'M03 missing function'; END IF;
  FOREACH worker IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(worker,f,'EXECUTE') THEN RAISE EXCEPTION 'M04 public execution'; END IF;
  END LOOP;
  FOREACH worker IN ARRAY ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker'] LOOP
   IF has_function_privilege(worker,f,'EXECUTE') IS DISTINCT FROM (worker='cs_v013_session_worker' AND x IN ('cs_v013_chat_integration.load_mfa_factor(uuid,uuid,inet)','cs_v013_chat_integration.consume_mfa_step(uuid,uuid,inet,uuid,integer,bigint)')) THEN RAISE EXCEPTION 'M05 worker execute scope'; END IF;
  END LOOP;
 END LOOP;
 FOREACH worker IN ARRAY ARRAY['anon','authenticated','service_role','cs_v013_credential_worker','cs_v013_chat_worker','cs_v013_rate_worker'] LOOP
  IF has_any_column_privilege(worker,t,'SELECT') OR has_any_column_privilege(worker,t,'UPDATE') OR has_any_column_privilege(worker,t,'INSERT') OR has_table_privilege(worker,t,'DELETE') THEN RAISE EXCEPTION 'M06 factor access isolation'; END IF;
 END LOOP;
 IF NOT has_table_privilege('cs_v013_session_worker',t,'SELECT') OR NOT has_column_privilege('cs_v013_session_worker',t,'last_step','UPDATE') OR NOT has_column_privilege('cs_v013_session_worker',t,'last_claim','UPDATE') OR has_column_privilege('cs_v013_session_worker',t,'active','UPDATE') OR has_column_privilege('cs_v013_session_worker',t,'ciphertext','UPDATE') OR has_any_column_privilege('cs_v013_session_worker',t,'INSERT') OR has_table_privilege('cs_v013_session_worker',t,'DELETE') THEN RAISE EXCEPTION 'M07 replay writer isolation'; END IF;
 IF cs_v013_chat_integration.finish_pending(decode(repeat('00',32),'hex'),'192.0.2.1'::inet,'00000000-0000-4000-8000-000000000001',true,decode(repeat('11',32),'hex')) IS DISTINCT FROM false THEN RAISE EXCEPTION 'M08 closed session'; END IF;
 IF cs_v013_chat_integration.manage('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',0,'create','fixture-agent') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'M09 closed manage'; END IF;
END $extension_check$;
COMMIT;
SELECT to_regclass('cs_v013_chat_integration.mfa_factor') IS NOT NULL AS installed,
 NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) AS control_empty,
 NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.mfa_factor) AS factor_empty;
