-- Isolated staging candidate; execute only after separately approved factor extension.
-- No Admin runtime role or EXECUTE grants yet. No actual enrollment or activation.
-- Admin identity/AAL2 must come from a trusted, live server verifier, never client fields.
-- All changes lock control -> gate -> staff -> factor. Enrollment requires disabled staff.
BEGIN;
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
COMMIT;
