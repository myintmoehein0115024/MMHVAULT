-- Closed staging candidate only, separately approve. Source IP blob 5d99c4ce45deb0e6d43e075b294db87c0a1295be.
-- Trusted INTERNAL fixture role; direct DML does not constitute production authorization isolation.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $base$ DECLARE n oid:=to_regnamespace('cs_v013_chat_integration'); t text; nonempty boolean; BEGIN
 IF n IS NULL OR (SELECT count(*) FROM pg_class WHERE relnamespace=n AND relkind='r')<>19 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=n)<>17 OR (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=n)<>57 THEN RAISE EXCEPTION 'unexpected closed fixture'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker']) AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication OR rolbypassrls) AND rolconnlimit=1)<>4 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='cs_v013_admin_worker') OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker'])) THEN RAISE EXCEPTION 'role collision or active worker'; END IF;
 FOREACH t IN ARRAY ARRAY['feedback','notices','staff','session','ip_rule','assignment','receipt','control','admin','credential','gate','permit','audit','pending_mfa','member_label','staff_read','login_rate_gate','login_rate','mfa_factor'] LOOP
 EXECUTE format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE','cs_v013_chat_integration',t);
 EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I)','cs_v013_chat_integration',t) INTO nonempty;
 IF nonempty THEN RAISE EXCEPTION 'fixture contains rows'; END IF;
 END LOOP;
END $base$;
-- Isolated staging candidate only; separately approve installation.
-- Replace an entire staff-specific IP policy atomically under the staff row lock.
-- Existing IP matching: deny wins; when no allow rule exists, all other IPs are allowed.
-- Removing the last allow rule therefore requires explicit allow_unlisted=true.
-- No changes to the existing authentication service, no grants or activation.

SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $preflight$ BEGIN
 IF to_regnamespace('cs_v013_chat_integration') IS NULL OR to_regprocedure('cs_v013_chat_integration.replace_staff_ip_rules(uuid,uuid,integer,jsonb,boolean)') IS NOT NULL THEN RAISE EXCEPTION 'fixture missing or IP extension exists'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker') AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication))<>4 THEN RAISE EXCEPTION 'worker state'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.staff) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.ip_rule) THEN RAISE EXCEPTION 'fixture not closed and empty'; END IF;
END $preflight$;
CREATE FUNCTION cs_v013_chat_integration.replace_staff_ip_rules(p_admin uuid,p_staff uuid,p_epoch integer,p_rules jsonb,p_allow_unlisted boolean)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_chat_integration.staff%ROWTYPE; item jsonb; n cidr; e text; nets cidr[]:=ARRAY[]::cidr[]; effects text[]:=ARRAY[]::text[]; has_allow boolean:=false;
BEGIN
 IF p_admin IS NULL OR p_staff IS NULL OR p_epoch IS NULL OR p_epoch<1 OR p_allow_unlisted IS NULL OR p_rules IS NULL OR jsonb_typeof(p_rules) IS DISTINCT FROM 'array' THEN RETURN 'invalid'; END IF;
 IF jsonb_array_length(p_rules)>32 OR octet_length(p_rules::text)>4096 THEN RETURN 'invalid'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rules) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RETURN 'invalid'; END IF;
  IF NOT (item ? 'network' AND item ? 'effect') OR (SELECT count(*) FROM jsonb_object_keys(item))<>2 OR jsonb_typeof(item->'network') IS DISTINCT FROM 'string' OR jsonb_typeof(item->'effect') IS DISTINCT FROM 'string' THEN RETURN 'invalid'; END IF;
  e:=item->>'effect';
  IF e NOT IN ('allow','deny') OR length(item->>'network')>49 OR (item->>'network') !~ '^[0-9a-fA-F:.]+/[0-9]{1,3}$' THEN RETURN 'invalid'; END IF;
  BEGIN
   n:=(item->>'network')::cidr;
  EXCEPTION WHEN invalid_text_representation THEN RETURN 'invalid';
  END;
  IF (family(n)=6 AND n <<= '::ffff:0:0/96'::cidr) OR (e='allow' AND masklen(n)=0) THEN RETURN 'invalid'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(nets,effects) AS x(network,effect) WHERE x.network=n AND x.effect=e) THEN RETURN 'invalid'; END IF;
  nets:=array_append(nets,n);effects:=array_append(effects,e);has_allow:=has_allow OR e='allow';
 END LOOP;
 IF p_allow_unlisted IS DISTINCT FROM NOT has_allow THEN RETURN 'mode_conflict'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_chat_integration.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch OR s.epoch>=2147483646 THEN RETURN 'conflict'; END IF;
 IF NOT EXISTS((SELECT network,effect FROM cs_v013_chat_integration.ip_rule WHERE staff_id=s.id EXCEPT SELECT * FROM unnest(nets,effects)) UNION ALL (SELECT * FROM unnest(nets,effects) EXCEPT SELECT network,effect FROM cs_v013_chat_integration.ip_rule WHERE staff_id=s.id)) THEN RETURN 'unchanged'; END IF;
 DELETE FROM cs_v013_chat_integration.ip_rule WHERE staff_id=s.id;
 INSERT INTO cs_v013_chat_integration.ip_rule(staff_id,network,effect) SELECT s.id,x.network,x.effect FROM unnest(nets,effects) AS x(network,effect);
 UPDATE cs_v013_chat_integration.staff SET epoch=epoch+1 WHERE id=s.id;
 UPDATE cs_v013_chat_integration.pending_mfa SET state='aborted' WHERE staff_id=s.id AND state IN ('pending','claimed');
 UPDATE cs_v013_chat_integration.session SET revoked=true WHERE staff_id=s.id AND NOT revoked;
 INSERT INTO cs_v013_chat_integration.audit(staff_id,actor,action,epoch,revision) VALUES(s.id,p_admin,'ip-rules-replaced',s.epoch+1,s.credential_revision);
 RETURN 'saved';
END $$;
REVOKE ALL ON FUNCTION cs_v013_chat_integration.replace_staff_ip_rules(uuid,uuid,integer,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;
-- No EXECUTE grant. Future trusted Admin worker requires separate review and approval.


-- Bounded durable fixed-minute admission. One singleton row, no automatic activation.
-- Global 20 requests per minute; conservative shared cap for all admin actions.
-- Counts admitted attempts even when the later operation fails; not an idempotency receipt.
CREATE TABLE cs_v013_chat_integration.admin_admission(singleton boolean PRIMARY KEY CHECK(singleton),bucket bigint NOT NULL CHECK(bucket>=0),attempts integer NOT NULL CHECK(attempts BETWEEN 1 AND 20));
ALTER TABLE cs_v013_chat_integration.admin_admission ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cs_v013_chat_integration.admin_admission FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v013_chat_integration.reserve_admin_action(p_admin uuid,p_staff uuid,p_action text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE b bigint; prior bigint; used integer;
BEGIN
 IF p_admin IS NULL OR p_staff IS NULL OR p_action IS NULL OR p_action NOT IN ('create','set_password','reset','enable','disable','revoke','stage','confirm','replace_ip_rules') THEN RETURN false; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN false; END IF;
 b:=floor(extract(epoch FROM clock_timestamp())/60)::bigint;
 SELECT bucket,attempts INTO prior,used FROM cs_v013_chat_integration.admin_admission WHERE singleton FOR UPDATE;
 IF FOUND THEN
 IF b<prior OR (b=prior AND used>=20) THEN RETURN false; END IF;
 UPDATE cs_v013_chat_integration.admin_admission SET bucket=b,attempts=CASE WHEN b=prior THEN used+1 ELSE 1 END WHERE singleton;
 ELSE INSERT INTO cs_v013_chat_integration.admin_admission(singleton,bucket,attempts) VALUES(true,b,1); END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION cs_v013_chat_integration.reserve_admin_action(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE ROLE cs_v013_admin_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1;
ALTER ROLE cs_v013_admin_worker SET search_path=pg_catalog;
GRANT USAGE ON SCHEMA cs_v013_chat_integration TO cs_v013_admin_worker;
GRANT SELECT (singleton,enabled) ON cs_v013_chat_integration.control TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.control FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT UPDATE (singleton) ON cs_v013_chat_integration.control TO cs_v013_admin_worker;
CREATE POLICY admin_worker_update ON cs_v013_chat_integration.control FOR UPDATE TO cs_v013_admin_worker USING (true) WITH CHECK (true);
GRANT SELECT (singleton) ON cs_v013_chat_integration.gate TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.gate FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT UPDATE (singleton) ON cs_v013_chat_integration.gate TO cs_v013_admin_worker;
CREATE POLICY admin_worker_update ON cs_v013_chat_integration.gate FOR UPDATE TO cs_v013_admin_worker USING (true) WITH CHECK (true);
GRANT SELECT (id,active,aal) ON cs_v013_chat_integration.admin TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.admin FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT SELECT ON cs_v013_chat_integration.staff TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.staff FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT INSERT (id,account) ON cs_v013_chat_integration.staff TO cs_v013_admin_worker;
CREATE POLICY admin_worker_insert ON cs_v013_chat_integration.staff FOR INSERT TO cs_v013_admin_worker WITH CHECK (true);
GRANT UPDATE (epoch,enabled,reset_pending) ON cs_v013_chat_integration.staff TO cs_v013_admin_worker;
CREATE POLICY admin_worker_update ON cs_v013_chat_integration.staff FOR UPDATE TO cs_v013_admin_worker USING (true) WITH CHECK (true);
GRANT SELECT (staff_id,revision) ON cs_v013_chat_integration.credential TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.credential FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT SELECT ON cs_v013_chat_integration.mfa_factor TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.mfa_factor FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.mfa_factor TO cs_v013_admin_worker;
CREATE POLICY admin_worker_insert ON cs_v013_chat_integration.mfa_factor FOR INSERT TO cs_v013_admin_worker WITH CHECK (true);
GRANT UPDATE (factor_id,version,key_version,ciphertext,nonce,tag,active,last_step,last_claim,enrollment_until) ON cs_v013_chat_integration.mfa_factor TO cs_v013_admin_worker;
CREATE POLICY admin_worker_update ON cs_v013_chat_integration.mfa_factor FOR UPDATE TO cs_v013_admin_worker USING (true) WITH CHECK (true);
GRANT SELECT (staff_id,state) ON cs_v013_chat_integration.pending_mfa TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.pending_mfa FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT UPDATE (state) ON cs_v013_chat_integration.pending_mfa TO cs_v013_admin_worker;
CREATE POLICY admin_worker_update ON cs_v013_chat_integration.pending_mfa FOR UPDATE TO cs_v013_admin_worker USING (true) WITH CHECK (true);
GRANT SELECT (staff_id,revoked) ON cs_v013_chat_integration.session TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.session FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT UPDATE (revoked) ON cs_v013_chat_integration.session TO cs_v013_admin_worker;
CREATE POLICY admin_worker_update ON cs_v013_chat_integration.session FOR UPDATE TO cs_v013_admin_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_chat_integration.ip_rule TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.ip_rule FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.ip_rule TO cs_v013_admin_worker;
CREATE POLICY admin_worker_insert ON cs_v013_chat_integration.ip_rule FOR INSERT TO cs_v013_admin_worker WITH CHECK (true);
GRANT DELETE ON cs_v013_chat_integration.ip_rule TO cs_v013_admin_worker;
CREATE POLICY admin_worker_delete ON cs_v013_chat_integration.ip_rule FOR DELETE TO cs_v013_admin_worker USING (true);
GRANT INSERT (staff_id,actor,action,epoch,revision) ON cs_v013_chat_integration.audit TO cs_v013_admin_worker;
CREATE POLICY admin_worker_insert ON cs_v013_chat_integration.audit FOR INSERT TO cs_v013_admin_worker WITH CHECK (true);
GRANT SELECT ON cs_v013_chat_integration.admin_admission TO cs_v013_admin_worker;
CREATE POLICY admin_worker_select ON cs_v013_chat_integration.admin_admission FOR SELECT TO cs_v013_admin_worker USING (true);
GRANT INSERT ON cs_v013_chat_integration.admin_admission TO cs_v013_admin_worker;
CREATE POLICY admin_worker_insert ON cs_v013_chat_integration.admin_admission FOR INSERT TO cs_v013_admin_worker WITH CHECK (true);
GRANT UPDATE (bucket,attempts) ON cs_v013_chat_integration.admin_admission TO cs_v013_admin_worker;
CREATE POLICY admin_worker_update ON cs_v013_chat_integration.admin_admission FOR UPDATE TO cs_v013_admin_worker USING (true) WITH CHECK (true);
GRANT EXECUTE ON FUNCTION cs_v013_chat_integration.manage(uuid,uuid,integer,text,text),cs_v013_chat_integration.stage_mfa(uuid,uuid,integer,uuid,integer,integer,bytea,bytea,bytea),cs_v013_chat_integration.load_mfa_enrollment(uuid,uuid,integer,uuid),cs_v013_chat_integration.confirm_mfa_enrollment(uuid,uuid,integer,uuid,integer,bigint),cs_v013_chat_integration.revoke_mfa(uuid,uuid,integer,uuid),cs_v013_chat_integration.replace_staff_ip_rules(uuid,uuid,integer,jsonb,boolean),cs_v013_chat_integration.reserve_admin_action(uuid,uuid,text) TO cs_v013_admin_worker;
GRANT USAGE ON SEQUENCE cs_v013_chat_integration.audit_seq_seq TO cs_v013_admin_worker;
DO $check$ DECLARE n oid:=to_regnamespace('cs_v013_chat_integration'); f oid; x text; who text; BEGIN
 IF (SELECT count(*) FROM pg_class WHERE relnamespace=n AND relkind='r' AND relrowsecurity)<>20 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=n AND NOT prosecdef)<>19 OR (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=n)<>80 THEN RAISE EXCEPTION 'D01 counts'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='cs_v013_admin_worker' AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication OR rolbypassrls) AND rolconnlimit=1) THEN RAISE EXCEPTION 'D02 role'; END IF;
 IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='cs_v013_admin_worker') THEN RAISE EXCEPTION 'D03 membership'; END IF;
 IF has_schema_privilege('cs_v013_admin_worker',n,'CREATE') OR NOT has_schema_privilege('cs_v013_admin_worker',n,'USAGE') THEN RAISE EXCEPTION 'D04 schema'; END IF;
 FOREACH x IN ARRAY ARRAY['cs_v013_chat_integration.manage(uuid,uuid,integer,text,text)','cs_v013_chat_integration.stage_mfa(uuid,uuid,integer,uuid,integer,integer,bytea,bytea,bytea)','cs_v013_chat_integration.load_mfa_enrollment(uuid,uuid,integer,uuid)','cs_v013_chat_integration.confirm_mfa_enrollment(uuid,uuid,integer,uuid,integer,bigint)','cs_v013_chat_integration.revoke_mfa(uuid,uuid,integer,uuid)','cs_v013_chat_integration.replace_staff_ip_rules(uuid,uuid,integer,jsonb,boolean)','cs_v013_chat_integration.reserve_admin_action(uuid,uuid,text)'] LOOP
 f:=to_regprocedure(x); IF f IS NULL OR NOT has_function_privilege('cs_v013_admin_worker',f,'EXECUTE') THEN RAISE EXCEPTION 'D05 admin functions'; END IF;
 FOREACH who IN ARRAY ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker','anon','authenticated','service_role'] LOOP IF has_function_privilege(who,f,'EXECUTE') THEN RAISE EXCEPTION 'D06 unauthorized execute'; END IF; END LOOP;
 END LOOP;
 IF has_any_column_privilege('cs_v013_admin_worker','cs_v013_chat_integration.feedback','SELECT') OR has_any_column_privilege('cs_v013_admin_worker','cs_v013_chat_integration.notices','SELECT') OR has_any_column_privilege('cs_v013_admin_worker','cs_v013_chat_integration.assignment','SELECT') OR has_column_privilege('cs_v013_admin_worker','cs_v013_chat_integration.credential','digest','SELECT') OR has_column_privilege('cs_v013_admin_worker','cs_v013_chat_integration.credential','salt','SELECT') THEN RAISE EXCEPTION 'D07 unrelated data'; END IF;
 IF has_column_privilege('cs_v013_admin_worker','cs_v013_chat_integration.admin','active','UPDATE') OR has_column_privilege('cs_v013_admin_worker','cs_v013_chat_integration.credential','digest','UPDATE') OR has_column_privilege('cs_v013_admin_worker','cs_v013_chat_integration.control','enabled','UPDATE') THEN RAISE EXCEPTION 'D08 authority'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin_admission) THEN RAISE EXCEPTION 'D09 closed'; END IF;
 IF cs_v013_chat_integration.reserve_admin_action('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','create') IS DISTINCT FROM false THEN RAISE EXCEPTION 'D10 closed admission'; END IF;
END $check$;
COMMIT;
SELECT to_regclass('cs_v013_chat_integration.admin_admission') IS NOT NULL AS installed,NOT EXISTS(SELECT 1 FROM cs_v013_chat_integration.control) AS control_empty;
