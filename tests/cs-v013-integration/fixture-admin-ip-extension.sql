-- Isolated staging candidate only; separately approve installation.
-- Replace an entire staff-specific IP policy atomically under the staff row lock.
-- Existing IP matching: deny wins; when no allow rule exists, all other IPs are allowed.
-- Removing the last allow rule therefore requires explicit allow_unlisted=true.
-- No changes to the existing authentication service, no grants or activation.
BEGIN;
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
COMMIT;
