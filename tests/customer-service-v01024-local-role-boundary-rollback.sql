-- V0.10.24 isolated role boundary candidate. NOT a migration.
-- Disposable local PostgreSQL 17 superuser only. No production or staging execution authorized.
-- No real identities, no membership grants to existing roles, no service deployment.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
DO $$BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper) THEN RAISE EXCEPTION 'disposable test superuser required'; END IF;
 IF to_regnamespace('cs_v01024_fixture') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('cs_v01024_owner','cs_v01024_quota','cs_v01024_gateway','cs_v01024_outsider')) THEN RAISE EXCEPTION 'fixture names already exist'; END IF;
END$$;
CREATE ROLE cs_v01024_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE cs_v01024_quota NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE cs_v01024_gateway NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE cs_v01024_outsider NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA cs_v01024_fixture AUTHORIZATION cs_v01024_owner;
SET LOCAL ROLE cs_v01024_owner;
REVOKE ALL ON SCHEMA cs_v01024_fixture FROM PUBLIC;
CREATE TABLE cs_v01024_fixture.session(id text PRIMARY KEY,actor text NOT NULL,epoch bigint NOT NULL CHECK(epoch>0),active boolean NOT NULL,aal int NOT NULL CHECK(aal IN(1,2)));
CREATE TABLE cs_v01024_fixture.quota(actor text NOT NULL,bucket text NOT NULL CHECK(bucket='write'),used int NOT NULL CHECK(used BETWEEN 1 AND 3),PRIMARY KEY(actor,bucket));
CREATE TABLE cs_v01024_fixture.permit(id uuid PRIMARY KEY,sid text NOT NULL REFERENCES cs_v01024_fixture.session(id),actor text NOT NULL,epoch bigint NOT NULL,binding text NOT NULL CHECK(binding ~ '^[0-9a-f]{64}$'),expires_at timestamptz NOT NULL,used boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v01024_fixture.receipt(actor text NOT NULL,op text NOT NULL,binding text NOT NULL,PRIMARY KEY(actor,op));
CREATE TABLE cs_v01024_fixture.audit(actor text NOT NULL,op text NOT NULL,PRIMARY KEY(actor,op),FOREIGN KEY(actor,op) REFERENCES cs_v01024_fixture.receipt(actor,op));
ALTER TABLE cs_v01024_fixture.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v01024_fixture.quota ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v01024_fixture.permit ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v01024_fixture.receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v01024_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v01024_fixture FROM PUBLIC,cs_v01024_quota,cs_v01024_gateway,cs_v01024_outsider;
INSERT INTO cs_v01024_fixture.session VALUES('a1','a',1,true,2),('a2','a',1,true,2),('b1','b',1,true,2),('low','a',1,true,1);
-- The two privileged entrypoints are owned by a dedicated nonlogin, non-superuser table owner.
-- SECURITY DEFINER intentionally enters that owner's private fixture data boundary.
-- p_sid represents verified server context in this test only, NOT a client authentication credential.
CREATE FUNCTION cs_v01024_fixture.quota_issue(p_sid text,p_op text,p_body text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE z cs_v01024_fixture.session%ROWTYPE; permit_id uuid; binding_hash text; used_count int;
BEGIN
 IF p_op IS NULL OR p_op !~ '^op-[a-z0-9]{1,32}$' OR p_body IS NULL OR octet_length(p_body)>1024 THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT * INTO z FROM cs_v01024_fixture.session s WHERE s.id=p_sid AND s.active AND s.aal=2 FOR SHARE;
 IF NOT FOUND THEN RETURN '{"status":"denied"}'; END IF;
 INSERT INTO cs_v01024_fixture.quota AS q VALUES(z.actor,'write',1)
 ON CONFLICT(actor,bucket) DO UPDATE SET used=q.used+1 WHERE q.used<3 RETURNING used INTO used_count;
 IF NOT FOUND THEN RETURN '{"status":"limited"}'; END IF;
 binding_hash:=encode(sha256(convert_to(jsonb_build_array('write',p_op,p_body)::text,'UTF8')),'hex');
 permit_id:=gen_random_uuid();
 INSERT INTO cs_v01024_fixture.permit VALUES(permit_id,z.id,z.actor,z.epoch,binding_hash,clock_timestamp()+interval '60 seconds',false);
 RETURN jsonb_build_object('status','allowed','permit',permit_id);
END$$;
CREATE FUNCTION cs_v01024_fixture.private_write(p_actor text,p_op text,p_binding text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE old_hash text;
BEGIN
 INSERT INTO cs_v01024_fixture.receipt VALUES(p_actor,p_op,p_binding) ON CONFLICT(actor,op) DO NOTHING;
 IF NOT FOUND THEN
  SELECT z.binding INTO STRICT old_hash FROM cs_v01024_fixture.receipt z WHERE z.actor=p_actor AND z.op=p_op;
  RETURN jsonb_build_object('status',CASE WHEN old_hash=p_binding THEN 'duplicate' ELSE 'conflict' END);
 END IF;
 INSERT INTO cs_v01024_fixture.audit VALUES(p_actor,p_op);
 RETURN '{"status":"saved"}';
END$$;
CREATE FUNCTION cs_v01024_fixture.gateway_apply(p_sid text,p_permit uuid,p_op text,p_body text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE z cs_v01024_fixture.session%ROWTYPE; p cs_v01024_fixture.permit%ROWTYPE; binding_hash text;
BEGIN
 IF p_op IS NULL OR p_op !~ '^op-[a-z0-9]{1,32}$' OR p_body IS NULL OR octet_length(p_body)>1024 OR p_permit IS NULL THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT * INTO z FROM cs_v01024_fixture.session s WHERE s.id=p_sid AND s.active AND s.aal=2 FOR SHARE;
 IF NOT FOUND THEN RETURN '{"status":"denied"}'; END IF;
 SELECT * INTO p FROM cs_v01024_fixture.permit t WHERE t.id=p_permit FOR UPDATE;
 IF NOT FOUND OR p.sid<>z.id OR p.actor<>z.actor OR p.epoch<>z.epoch OR p.used OR p.expires_at<=clock_timestamp() THEN RETURN '{"status":"denied"}'; END IF;
 binding_hash:=encode(sha256(convert_to(jsonb_build_array('write',p_op,p_body)::text,'UTF8')),'hex');
 IF p.binding<>binding_hash THEN RETURN '{"status":"denied"}'; END IF;
 UPDATE cs_v01024_fixture.permit t SET used=true WHERE t.id=p_permit;
 -- Catch business failure inside subtransaction, leaving permit consumed if outer transaction commits.
 BEGIN RETURN cs_v01024_fixture.private_write(z.actor,p_op,binding_hash);
 EXCEPTION WHEN OTHERS THEN RETURN '{"status":"unavailable"}'; END;
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v01024_fixture FROM PUBLIC,cs_v01024_quota,cs_v01024_gateway,cs_v01024_outsider;
GRANT USAGE ON SCHEMA cs_v01024_fixture TO cs_v01024_quota,cs_v01024_gateway;
GRANT EXECUTE ON FUNCTION cs_v01024_fixture.quota_issue(text,text,text) TO cs_v01024_quota;
GRANT EXECUTE ON FUNCTION cs_v01024_fixture.gateway_apply(text,uuid,text,text) TO cs_v01024_gateway;
RESET ROLE;
-- Role-switch tests use only disposable fixture roles and superuser harness.
DO $$BEGIN
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN('cs_v01024_owner','cs_v01024_quota','cs_v01024_gateway','cs_v01024_outsider') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolinherit)<>4 THEN RAISE EXCEPTION 'unsafe role flags'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v01024_fixture' AND c.relkind='r' AND c.relrowsecurity AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname='cs_v01024_owner'))<>5 THEN RAISE EXCEPTION 'RLS or owner mismatch'; END IF;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v01024_fixture' AND p.prosecdef AND p.proowner=(SELECT oid FROM pg_roles WHERE rolname='cs_v01024_owner'))<>2 THEN RAISE EXCEPTION 'definer ownership'; END IF;
 IF has_schema_privilege('cs_v01024_outsider','cs_v01024_fixture','USAGE') THEN RAISE EXCEPTION 'outsider schema'; END IF;
 IF NOT has_function_privilege('cs_v01024_quota','cs_v01024_fixture.quota_issue(text,text,text)','EXECUTE') OR has_function_privilege('cs_v01024_quota','cs_v01024_fixture.gateway_apply(text,uuid,text,text)','EXECUTE') THEN RAISE EXCEPTION 'quota permissions'; END IF;
 IF NOT has_function_privilege('cs_v01024_gateway','cs_v01024_fixture.gateway_apply(text,uuid,text,text)','EXECUTE') OR has_function_privilege('cs_v01024_gateway','cs_v01024_fixture.quota_issue(text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'gateway permissions'; END IF;
 IF has_function_privilege('cs_v01024_gateway','cs_v01024_fixture.private_write(text,text,text)','EXECUTE') OR has_function_privilege('cs_v01024_quota','cs_v01024_fixture.private_write(text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'private function bypass'; END IF;
 IF has_table_privilege('cs_v01024_gateway','cs_v01024_fixture.receipt','INSERT') OR has_table_privilege('cs_v01024_quota','cs_v01024_fixture.permit','SELECT') THEN RAISE EXCEPTION 'direct table bypass'; END IF;
END$$;
SET LOCAL ROLE cs_v01024_quota;
DO $$DECLARE res jsonb; BEGIN
 IF cs_v01024_fixture.quota_issue('low','op-one','one')->>'status'<>'denied' THEN RAISE EXCEPTION 'low AAL'; END IF;
 res:=cs_v01024_fixture.quota_issue('a1','op-one','one');
 IF res->>'status'<>'allowed' OR res->>'permit' IS NULL THEN RAISE EXCEPTION 'first permit'; END IF;
 PERFORM set_config('cs_v01024.permit1',res->>'permit',true);
 res:=cs_v01024_fixture.quota_issue('a2','op-two','two');
 IF res->>'status'<>'allowed' OR res->>'permit' IS NULL THEN RAISE EXCEPTION 'second permit'; END IF;
 PERFORM set_config('cs_v01024.permit2',res->>'permit',true);
 res:=cs_v01024_fixture.quota_issue('a1','op-three','three');
 IF res->>'status'<>'allowed' THEN RAISE EXCEPTION 'third permit'; END IF;
 IF cs_v01024_fixture.quota_issue('a2','op-four','four')->>'status'<>'limited' THEN RAISE EXCEPTION 'shared cap'; END IF;
 BEGIN PERFORM cs_v01024_fixture.gateway_apply('a1',current_setting('cs_v01024.permit1')::uuid,'op-one','one'); RAISE EXCEPTION 'quota role dispatched'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;
RESET ROLE;
SET LOCAL ROLE cs_v01024_owner;
UPDATE cs_v01024_fixture.session SET active=false WHERE id='a2';
RESET ROLE;
SET LOCAL ROLE cs_v01024_gateway;
DO $$DECLARE id1 uuid:=current_setting('cs_v01024.permit1')::uuid; id2 uuid:=current_setting('cs_v01024.permit2')::uuid; BEGIN
 IF cs_v01024_fixture.gateway_apply('b1',id1,'op-one','one')->>'status'<>'denied' THEN RAISE EXCEPTION 'actor mismatch'; END IF;
 IF cs_v01024_fixture.gateway_apply('a1',id1,'op-one','changed')->>'status'<>'denied' THEN RAISE EXCEPTION 'digest mismatch'; END IF;
 IF cs_v01024_fixture.gateway_apply('a1',id1,'op-one','one')->>'status'<>'saved' THEN RAISE EXCEPTION 'authorized dispatch'; END IF;
 IF cs_v01024_fixture.gateway_apply('a1',id1,'op-one','one')->>'status'<>'denied' THEN RAISE EXCEPTION 'permit replay'; END IF;
 IF cs_v01024_fixture.gateway_apply('a2',id2,'op-two','two')->>'status'<>'denied' THEN RAISE EXCEPTION 'revoked session'; END IF;
 BEGIN PERFORM cs_v01024_fixture.private_write('a','op-bypass',repeat('a',64)); RAISE EXCEPTION 'gateway private write bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM cs_v01024_fixture.quota_issue('a1','op-bypass','one'); RAISE EXCEPTION 'gateway quota bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO cs_v01024_fixture.receipt VALUES('a','op-bypass',repeat('a',64)); RAISE EXCEPTION 'gateway direct insert bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;
RESET ROLE;
SET LOCAL ROLE cs_v01024_outsider;
DO $$BEGIN
 BEGIN PERFORM cs_v01024_fixture.gateway_apply('a1',current_setting('cs_v01024.permit1')::uuid,'op-one','one'); RAISE EXCEPTION 'outsider dispatch'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;
RESET ROLE;
DO $$BEGIN
 IF (SELECT count(*) FROM cs_v01024_fixture.receipt)<>1 OR (SELECT count(*) FROM cs_v01024_fixture.audit)<>1 THEN RAISE EXCEPTION 'atomic receipt/audit'; END IF;
 IF (SELECT used FROM cs_v01024_fixture.quota WHERE actor='a' AND bucket='write') IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'quota count'; END IF;
 IF (SELECT count(*) FROM cs_v01024_fixture.permit WHERE used)<>1 THEN RAISE EXCEPTION 'only one consumed permit'; END IF;
END$$;
ROLLBACK;
SELECT to_regnamespace('cs_v01024_fixture') IS NULL AS fixture_removed,
 NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('cs_v01024_owner','cs_v01024_quota','cs_v01024_gateway','cs_v01024_outsider')) AS roles_removed;
