-- Closed, empty fixture uninstall candidate only. Separate approval required.
-- Not a runtime-data cleanup. If any rows, login, unexpected objects or dependencies exist, stop.
-- No CASCADE, DROP OWNED, REASSIGN OWNED, session termination or other schema writes.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $cleanup$
DECLARE target oid:=to_regnamespace('cs_v013_chat_integration'); t text; populated boolean;
BEGIN
 IF target IS NULL THEN RAISE EXCEPTION 'fixture absent'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker']) AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication OR rolbypassrls) AND rolconnlimit=1)<>4 THEN RAISE EXCEPTION 'unexpected role state'; END IF;
 IF EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker'])) THEN RAISE EXCEPTION 'active fixture connection'; END IF;
 IF (SELECT count(*) FROM pg_class WHERE relnamespace=target AND relkind='r')<>18 OR EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=target AND relkind='r' AND NOT relname=ANY(ARRAY['feedback','notices','staff','session','ip_rule','assignment','receipt','control','admin','credential','gate','permit','audit','pending_mfa','member_label','staff_read','login_rate_gate','login_rate'])) THEN RAISE EXCEPTION 'unexpected table set'; END IF;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=target)<>11 OR EXISTS(SELECT 1 FROM unnest(ARRAY['cs_v013_chat_integration.manage(uuid,uuid,integer,text,text)','cs_v013_chat_integration.reserve(uuid,uuid,text,text,integer,integer)','cs_v013_chat_integration.claim(text,uuid,uuid,text,integer)','cs_v013_chat_integration.finish(text,uuid,uuid,text,integer,boolean,bytea,bytea)','cs_v013_chat_integration.ip_allowed(uuid,inet)','cs_v013_chat_integration.issue_pending(uuid,text,inet,bytea)','cs_v013_chat_integration.claim_pending(bytea,inet,uuid)','cs_v013_chat_integration.finish_pending(bytea,inet,uuid,boolean,bytea)','cs_v013_chat_integration.session_ok(bytea,inet)','cs_v013_chat_integration.revoke_tokens(bytea,bytea)','cs_v013_chat_integration.reserve_login(text,bytea,bytea)']) x WHERE to_regprocedure(x) IS NULL) THEN RAISE EXCEPTION 'unexpected function set'; END IF;
 IF (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=target)<>55 THEN RAISE EXCEPTION 'unexpected policy set'; END IF;
 FOREACH t IN ARRAY ARRAY['feedback','notices','staff','session','ip_rule','assignment','receipt','control','admin','credential','gate','permit','audit','pending_mfa','member_label','staff_read','login_rate_gate','login_rate'] LOOP
  EXECUTE format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE','cs_v013_chat_integration',t);
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I)','cs_v013_chat_integration',t) INTO populated;
  IF populated THEN RAISE EXCEPTION 'fixture contains rows: %',t; END IF;
 END LOOP;
END $cleanup$;
DROP FUNCTION cs_v013_chat_integration.manage(uuid,uuid,integer,text,text),
 cs_v013_chat_integration.reserve(uuid,uuid,text,text,integer,integer),
 cs_v013_chat_integration.claim(text,uuid,uuid,text,integer),
 cs_v013_chat_integration.finish(text,uuid,uuid,text,integer,boolean,bytea,bytea),
 cs_v013_chat_integration.ip_allowed(uuid,inet),
 cs_v013_chat_integration.issue_pending(uuid,text,inet,bytea),
 cs_v013_chat_integration.claim_pending(bytea,inet,uuid),
 cs_v013_chat_integration.finish_pending(bytea,inet,uuid,boolean,bytea),
 cs_v013_chat_integration.session_ok(bytea,inet),
 cs_v013_chat_integration.revoke_tokens(bytea,bytea),
 cs_v013_chat_integration.reserve_login(text,bytea,bytea) RESTRICT;
DROP TABLE cs_v013_chat_integration.feedback,
 cs_v013_chat_integration.notices,
 cs_v013_chat_integration.staff,
 cs_v013_chat_integration.session,
 cs_v013_chat_integration.ip_rule,
 cs_v013_chat_integration.assignment,
 cs_v013_chat_integration.receipt,
 cs_v013_chat_integration.control,
 cs_v013_chat_integration.admin,
 cs_v013_chat_integration.credential,
 cs_v013_chat_integration.gate,
 cs_v013_chat_integration.permit,
 cs_v013_chat_integration.audit,
 cs_v013_chat_integration.pending_mfa,
 cs_v013_chat_integration.member_label,
 cs_v013_chat_integration.staff_read,
 cs_v013_chat_integration.login_rate_gate,
 cs_v013_chat_integration.login_rate RESTRICT;
DROP SCHEMA cs_v013_chat_integration RESTRICT;
DROP ROLE cs_v013_credential_worker, cs_v013_session_worker, cs_v013_chat_worker, cs_v013_rate_worker;
COMMIT;
SELECT to_regnamespace('cs_v013_chat_integration') IS NULL AS schema_removed,
 (SELECT count(*) FROM pg_roles WHERE rolname=ANY(ARRAY['cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker']))=0 AS roles_removed;
