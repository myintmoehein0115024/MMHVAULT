-- Restore previous closed staging fixture. Explicit approval required.
-- No CASCADE, role changes, deletes or other schema changes.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $restore_guard$
DECLARE n oid:=to_regnamespace('cs_v013_chat_integration'); t text; nonempty boolean;
BEGIN
 IF n IS NULL OR (SELECT count(*) FROM pg_class WHERE relnamespace=n AND relkind='r')<>19 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=n)<>17 OR (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=n)<>57 THEN RAISE EXCEPTION 'unexpected extension shape'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker']) AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication OR rolbypassrls) AND rolconnlimit=1)<>4 OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker'])) THEN RAISE EXCEPTION 'worker state'; END IF;
 FOREACH t IN ARRAY ARRAY['feedback','notices','staff','session','ip_rule','assignment','receipt','control','admin','credential','gate','permit','audit','pending_mfa','member_label','staff_read','login_rate_gate','login_rate','mfa_factor'] LOOP
  EXECUTE format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE','cs_v013_chat_integration',t);
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I)','cs_v013_chat_integration',t) INTO nonempty;
  IF nonempty THEN RAISE EXCEPTION 'fixture contains rows'; END IF;
 END LOOP;
END $restore_guard$;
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
 IF p_session IS NULL OR octet_length(p_session)<>32 OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.pending_mfa WHERE digest=p_session) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.session WHERE digest=p_session) THEN RETURN false; END IF;
 IF (SELECT count(*) FROM cs_v013_chat_integration.session WHERE staff_id=s.id AND NOT revoked AND expires_at>t AND epoch=s.epoch AND credential_revision=s.credential_revision)>=3 THEN RETURN false; END IF;
 INSERT INTO cs_v013_chat_integration.session(digest,staff_id,epoch,credential_revision,aal,expires_at,revoked) VALUES(p_session,s.id,s.epoch,s.credential_revision,2,t+interval '30 minutes',false);
 UPDATE cs_v013_chat_integration.pending_mfa SET state='finished' WHERE digest=p_digest;
 RETURN true;
END $$;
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
  IF p_action='reset' AND s.reset_pending THEN RETURN 'pending'; END IF;
  UPDATE cs_v013_chat_integration.staff SET epoch=epoch+1,enabled=CASE WHEN p_action IN ('reset','disable') THEN false WHEN p_action='enable' THEN true ELSE enabled END,reset_pending=CASE WHEN p_action='reset' THEN true ELSE reset_pending END WHERE id=p_staff;
 END IF;
 INSERT INTO cs_v013_chat_integration.audit(staff_id,actor,action,epoch,revision) SELECT id,p_admin,p_action,epoch,credential_revision FROM cs_v013_chat_integration.staff WHERE id=p_staff;
 RETURN 'saved';
END $$;
DROP FUNCTION cs_v013_chat_integration.load_mfa_factor(uuid,uuid,inet),
 cs_v013_chat_integration.consume_mfa_step(uuid,uuid,inet,uuid,integer,bigint),
 cs_v013_chat_integration.stage_mfa(uuid,uuid,integer,uuid,integer,integer,bytea,bytea,bytea),
 cs_v013_chat_integration.load_mfa_enrollment(uuid,uuid,integer,uuid),
 cs_v013_chat_integration.confirm_mfa_enrollment(uuid,uuid,integer,uuid,integer,bigint),
 cs_v013_chat_integration.revoke_mfa(uuid,uuid,integer,uuid) RESTRICT;
DROP TABLE cs_v013_chat_integration.mfa_factor RESTRICT;
COMMIT;
SELECT to_regclass('cs_v013_chat_integration.mfa_factor') IS NULL AS extension_removed,
 NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) AS control_empty;
