-- V0.13 isolated credential persistence and durable admission design fixture.
-- NOT a migration. Only public synthetic byte values; no real password, hash or identity.
-- Approved Auth-Staging rollback execution required. One transaction cannot prove independent commits.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA cs_v013_role_fixture;
REVOKE ALL ON SCHEMA cs_v013_role_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v013_role_fixture.admin(id text PRIMARY KEY, active boolean NOT NULL, aal integer NOT NULL);
CREATE TABLE cs_v013_role_fixture.staff(id text PRIMARY KEY CHECK(id ~ '^demo-[a-z0-9-]{1,24}$'), enabled boolean NOT NULL DEFAULT false, epoch integer NOT NULL DEFAULT 1 CHECK(epoch>0), credential_revision integer NOT NULL DEFAULT 0 CHECK(credential_revision>=0), pending boolean NOT NULL DEFAULT true);
CREATE TABLE cs_v013_role_fixture.credential(staff_id text PRIMARY KEY REFERENCES cs_v013_role_fixture.staff, revision integer NOT NULL CHECK(revision>0), algorithm text NOT NULL CHECK(algorithm='scrypt-v1'), salt bytea NOT NULL CHECK(octet_length(salt)=32), digest bytea NOT NULL CHECK(octet_length(digest)=32));
CREATE TABLE cs_v013_role_fixture.gate(singleton boolean PRIMARY KEY CHECK(singleton), bucket bigint NOT NULL CHECK(bucket>=0));
CREATE TABLE cs_v013_role_fixture.permit(id text PRIMARY KEY CHECK(id ~ '^permit-[a-z0-9-]{1,48}$'),staff_id text NOT NULL REFERENCES cs_v013_role_fixture.staff,actor text NOT NULL,kind text NOT NULL CHECK(kind IN ('derive','verify')),epoch integer NOT NULL,revision integer NOT NULL,bucket bigint NOT NULL,expires_at timestamptz NOT NULL,state text NOT NULL CHECK(state IN ('reserved','claimed','done','aborted','expired')),claim_deadline timestamptz);
CREATE TABLE cs_v013_role_fixture.audit(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,staff_id text NOT NULL REFERENCES cs_v013_role_fixture.staff,action text NOT NULL,epoch integer NOT NULL,revision integer NOT NULL,permit_id text);
ALTER TABLE cs_v013_role_fixture.admin ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_role_fixture.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_role_fixture.credential ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_role_fixture.gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_role_fixture.permit ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_role_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v013_role_fixture FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cs_v013_role_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v013_role_fixture.gate VALUES(true,0);
INSERT INTO cs_v013_role_fixture.admin VALUES('admin-demo',true,2),('admin-low',true,1);
-- All writes lock the singleton first. Clock inputs for quota and proof expiry are fixture only.
-- In real use reserve/claim must commit independently before any KDF starts.
CREATE FUNCTION cs_v013_role_fixture.manage(p_admin text,p_staff text,p_epoch integer,p_action text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_role_fixture.staff%ROWTYPE;
BEGIN
 PERFORM 1 FROM cs_v013_role_fixture.gate WHERE singleton FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_role_fixture.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN 'denied'; END IF;
 IF p_staff IS NULL OR p_staff !~ '^demo-[a-z0-9-]{1,24}$' OR p_action IS NULL OR p_action NOT IN ('create','reset','enable','disable','revoke') THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM cs_v013_role_fixture.staff WHERE id=p_staff FOR UPDATE;
 IF p_action='create' THEN
  IF FOUND OR p_epoch IS DISTINCT FROM 0 THEN RETURN 'conflict'; END IF;
  INSERT INTO cs_v013_role_fixture.staff(id) VALUES(p_staff);
 ELSE
  IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch THEN RETURN 'conflict'; END IF;
  IF p_action='enable' AND (s.pending OR s.enabled OR s.credential_revision<1 OR NOT EXISTS(SELECT 1 FROM cs_v013_role_fixture.credential WHERE staff_id=s.id AND revision=s.credential_revision)) THEN RETURN 'state'; END IF;
  IF p_action='reset' AND s.pending THEN RETURN 'pending'; END IF;
  UPDATE cs_v013_role_fixture.staff SET epoch=epoch+1,enabled=CASE WHEN p_action IN ('reset','disable') THEN false WHEN p_action='enable' THEN true ELSE enabled END,pending=CASE WHEN p_action='reset' THEN true ELSE pending END WHERE id=p_staff;
 END IF;
 INSERT INTO cs_v013_role_fixture.audit(staff_id,action,epoch,revision) SELECT id,p_action,epoch,credential_revision FROM cs_v013_role_fixture.staff WHERE id=p_staff;
 RETURN 'saved';
END $$;
CREATE FUNCTION cs_v013_role_fixture.reserve(p_actor text,p_staff text,p_kind text,p_id text,p_epoch integer,p_revision integer,p_bucket bigint,p_now timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_role_fixture.staff%ROWTYPE; old cs_v013_role_fixture.permit%ROWTYPE; b bigint;
BEGIN
 SELECT bucket INTO b FROM cs_v013_role_fixture.gate WHERE singleton FOR UPDATE;
 IF p_now IS NULL OR p_bucket IS NULL OR p_bucket<b OR p_id IS NULL OR p_id !~ '^permit-[a-z0-9-]{1,48}$' OR p_kind IS NULL OR p_kind NOT IN ('derive','verify') THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM cs_v013_role_fixture.staff WHERE id=p_staff;
 IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 IF p_kind='derive' THEN
  IF NOT EXISTS(SELECT 1 FROM cs_v013_role_fixture.admin WHERE id=p_actor AND active AND aal=2) OR NOT s.pending OR s.enabled OR p_revision IS DISTINCT FROM s.credential_revision+1 THEN RETURN 'denied'; END IF;
 ELSE
  IF p_actor IS DISTINCT FROM s.id OR NOT s.enabled OR s.pending OR p_revision IS DISTINCT FROM s.credential_revision OR NOT EXISTS(SELECT 1 FROM cs_v013_role_fixture.credential WHERE staff_id=s.id AND revision=p_revision) THEN RETURN 'denied'; END IF;
 END IF;
 SELECT * INTO old FROM cs_v013_role_fixture.permit WHERE id=p_id;
 IF FOUND THEN RETURN 'replay'; END IF;
 UPDATE cs_v013_role_fixture.permit SET state='expired' WHERE state='reserved' AND expires_at<=p_now;
 IF EXISTS(SELECT 1 FROM cs_v013_role_fixture.permit WHERE state IN ('reserved','claimed')) THEN RETURN 'busy'; END IF;
 -- Never automatically release a claimed permit even after its deadline: worker termination is not proven.
 UPDATE cs_v013_role_fixture.gate SET bucket=p_bucket WHERE singleton;
 IF (SELECT count(*) FROM cs_v013_role_fixture.permit WHERE bucket=p_bucket)>=10 OR (SELECT count(*) FROM cs_v013_role_fixture.permit WHERE bucket=p_bucket AND staff_id=p_staff)>=3 THEN RETURN 'limited'; END IF;
 INSERT INTO cs_v013_role_fixture.permit(id,staff_id,actor,kind,epoch,revision,bucket,expires_at,state) VALUES(p_id,p_staff,p_actor,p_kind,p_epoch,p_revision,p_bucket,p_now+interval '15 seconds','reserved');
 RETURN 'reserved';
END $$;
CREATE FUNCTION cs_v013_role_fixture.claim(p_id text,p_actor text,p_staff text,p_kind text,p_revision integer,p_now timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p cs_v013_role_fixture.permit%ROWTYPE; s cs_v013_role_fixture.staff%ROWTYPE;
BEGIN
 PERFORM 1 FROM cs_v013_role_fixture.gate WHERE singleton FOR UPDATE;
 SELECT * INTO p FROM cs_v013_role_fixture.permit WHERE id=p_id;
 IF NOT FOUND OR p.state<>'reserved' OR p.actor IS DISTINCT FROM p_actor OR p.staff_id IS DISTINCT FROM p_staff OR p.kind IS DISTINCT FROM p_kind OR p.revision IS DISTINCT FROM p_revision OR p_now IS NULL THEN RETURN 'denied'; END IF;
 IF p.expires_at<=p_now THEN UPDATE cs_v013_role_fixture.permit SET state='expired' WHERE id=p_id; RETURN 'expired'; END IF;
 SELECT * INTO s FROM cs_v013_role_fixture.staff WHERE id=p.staff_id;
 IF NOT FOUND OR s.epoch<>p.epoch OR (p.kind='derive' AND (NOT s.pending OR s.enabled OR s.credential_revision+1<>p.revision OR NOT EXISTS(SELECT 1 FROM cs_v013_role_fixture.admin WHERE id=p.actor AND active AND aal=2))) OR (p.kind='verify' AND (NOT s.enabled OR s.pending OR s.credential_revision<>p.revision)) THEN UPDATE cs_v013_role_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'denied'; END IF;
 UPDATE cs_v013_role_fixture.permit SET state='claimed',claim_deadline=p_now+interval '10 seconds' WHERE id=p_id;
 RETURN 'claimed';
END $$;
CREATE FUNCTION cs_v013_role_fixture.finish(p_id text,p_actor text,p_staff text,p_kind text,p_revision integer,p_now timestamptz,p_success boolean,p_salt bytea,p_digest bytea)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p cs_v013_role_fixture.permit%ROWTYPE; s cs_v013_role_fixture.staff%ROWTYPE;
BEGIN
 -- Fixture caller certifies computation ended. Real worker proof/role separation remains required.
 PERFORM 1 FROM cs_v013_role_fixture.gate WHERE singleton FOR UPDATE;
 SELECT * INTO p FROM cs_v013_role_fixture.permit WHERE id=p_id;
 IF NOT FOUND OR p.state<>'claimed' OR p.actor IS DISTINCT FROM p_actor OR p.staff_id IS DISTINCT FROM p_staff OR p.kind IS DISTINCT FROM p_kind OR p.revision IS DISTINCT FROM p_revision OR p_now IS NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_role_fixture.staff WHERE id=p.staff_id;
 IF NOT FOUND OR p.claim_deadline<=p_now OR s.epoch<>p.epoch OR p_success IS DISTINCT FROM true OR (p.kind='derive' AND (NOT s.pending OR s.enabled OR s.credential_revision+1<>p.revision OR NOT EXISTS(SELECT 1 FROM cs_v013_role_fixture.admin WHERE id=p.actor AND active AND aal=2))) OR (p.kind='verify' AND (NOT s.enabled OR s.pending OR s.credential_revision<>p.revision)) THEN
  UPDATE cs_v013_role_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'denied';
 END IF;
 IF p.kind='derive' THEN
  IF p_salt IS NULL OR p_digest IS NULL OR octet_length(p_salt)<>32 OR octet_length(p_digest)<>32 THEN UPDATE cs_v013_role_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'invalid'; END IF;
  INSERT INTO cs_v013_role_fixture.credential(staff_id,revision,algorithm,salt,digest) VALUES(s.id,p.revision,'scrypt-v1',p_salt,p_digest)
  ON CONFLICT(staff_id) DO UPDATE SET revision=EXCLUDED.revision,algorithm=EXCLUDED.algorithm,salt=EXCLUDED.salt,digest=EXCLUDED.digest;
  UPDATE cs_v013_role_fixture.staff SET credential_revision=p.revision,pending=false,enabled=false,epoch=epoch+1 WHERE id=s.id;
 ELSE
  IF p_salt IS NOT NULL OR p_digest IS NOT NULL THEN UPDATE cs_v013_role_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'invalid'; END IF;
 END IF;
 UPDATE cs_v013_role_fixture.permit SET state='done' WHERE id=p_id;
 INSERT INTO cs_v013_role_fixture.audit(staff_id,action,epoch,revision,permit_id) SELECT id,p.kind||'-done',epoch,credential_revision,p.id FROM cs_v013_role_fixture.staff WHERE id=p.staff_id;
 RETURN CASE WHEN p.kind='derive' THEN 'saved' ELSE 'password-verified-only' END;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v013_role_fixture FROM PUBLIC,anon,authenticated,service_role;

-- New isolated NOLOGIN roles only. No login passwords or application role changes.
CREATE ROLE cs_v013_credential_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA cs_v013_role_fixture TO cs_v013_credential_worker;
CREATE ROLE cs_v013_credential_admin NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA cs_v013_role_fixture TO cs_v013_credential_admin;
CREATE ROLE cs_v013_credential_audit NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA cs_v013_role_fixture TO cs_v013_credential_audit;
GRANT SELECT ON cs_v013_role_fixture.admin TO cs_v013_credential_worker;
CREATE POLICY p1 ON cs_v013_role_fixture.admin FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT SELECT ON cs_v013_role_fixture.staff TO cs_v013_credential_worker;
CREATE POLICY p2 ON cs_v013_role_fixture.staff FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT UPDATE (epoch,credential_revision,pending,enabled) ON cs_v013_role_fixture.staff TO cs_v013_credential_worker;
CREATE POLICY p3 ON cs_v013_role_fixture.staff FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_role_fixture.credential TO cs_v013_credential_worker;
CREATE POLICY p4 ON cs_v013_role_fixture.credential FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT INSERT (staff_id,revision,algorithm,salt,digest) ON cs_v013_role_fixture.credential TO cs_v013_credential_worker;
CREATE POLICY p5 ON cs_v013_role_fixture.credential FOR INSERT TO cs_v013_credential_worker WITH CHECK (true);
GRANT UPDATE (revision,algorithm,salt,digest) ON cs_v013_role_fixture.credential TO cs_v013_credential_worker;
CREATE POLICY p6 ON cs_v013_role_fixture.credential FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_role_fixture.gate TO cs_v013_credential_worker;
CREATE POLICY p7 ON cs_v013_role_fixture.gate FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT UPDATE (bucket) ON cs_v013_role_fixture.gate TO cs_v013_credential_worker;
CREATE POLICY p8 ON cs_v013_role_fixture.gate FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_role_fixture.permit TO cs_v013_credential_worker;
CREATE POLICY p9 ON cs_v013_role_fixture.permit FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT INSERT (id,staff_id,actor,kind,epoch,revision,bucket,expires_at,state) ON cs_v013_role_fixture.permit TO cs_v013_credential_worker;
CREATE POLICY p10 ON cs_v013_role_fixture.permit FOR INSERT TO cs_v013_credential_worker WITH CHECK (true);
GRANT UPDATE (state,claim_deadline) ON cs_v013_role_fixture.permit TO cs_v013_credential_worker;
CREATE POLICY p11 ON cs_v013_role_fixture.permit FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT INSERT (staff_id,action,epoch,revision,permit_id) ON cs_v013_role_fixture.audit TO cs_v013_credential_worker;
CREATE POLICY p12 ON cs_v013_role_fixture.audit FOR INSERT TO cs_v013_credential_worker WITH CHECK (true);
GRANT SELECT ON cs_v013_role_fixture.admin TO cs_v013_credential_admin;
CREATE POLICY p13 ON cs_v013_role_fixture.admin FOR SELECT TO cs_v013_credential_admin USING (true);
GRANT SELECT ON cs_v013_role_fixture.staff TO cs_v013_credential_admin;
CREATE POLICY p14 ON cs_v013_role_fixture.staff FOR SELECT TO cs_v013_credential_admin USING (true);
GRANT INSERT (id) ON cs_v013_role_fixture.staff TO cs_v013_credential_admin;
CREATE POLICY p15 ON cs_v013_role_fixture.staff FOR INSERT TO cs_v013_credential_admin WITH CHECK (true);
GRANT UPDATE (epoch,enabled,pending) ON cs_v013_role_fixture.staff TO cs_v013_credential_admin;
CREATE POLICY p16 ON cs_v013_role_fixture.staff FOR UPDATE TO cs_v013_credential_admin USING (true) WITH CHECK (true);
GRANT SELECT (staff_id,revision) ON cs_v013_role_fixture.credential TO cs_v013_credential_admin;
CREATE POLICY p17 ON cs_v013_role_fixture.credential FOR SELECT TO cs_v013_credential_admin USING (true);
GRANT SELECT ON cs_v013_role_fixture.gate TO cs_v013_credential_admin;
CREATE POLICY p18 ON cs_v013_role_fixture.gate FOR SELECT TO cs_v013_credential_admin USING (true);
GRANT UPDATE (bucket) ON cs_v013_role_fixture.gate TO cs_v013_credential_admin;
CREATE POLICY p19 ON cs_v013_role_fixture.gate FOR UPDATE TO cs_v013_credential_admin USING (true) WITH CHECK (true);
GRANT INSERT (staff_id,action,epoch,revision) ON cs_v013_role_fixture.audit TO cs_v013_credential_admin;
CREATE POLICY p20 ON cs_v013_role_fixture.audit FOR INSERT TO cs_v013_credential_admin WITH CHECK (true);
GRANT SELECT ON cs_v013_role_fixture.audit TO cs_v013_credential_audit;
CREATE POLICY p21 ON cs_v013_role_fixture.audit FOR SELECT TO cs_v013_credential_audit USING (true);
GRANT USAGE ON SEQUENCE cs_v013_role_fixture.audit_seq_seq TO cs_v013_credential_worker,cs_v013_credential_admin;
GRANT EXECUTE ON FUNCTION cs_v013_role_fixture.reserve(text,text,text,text,integer,integer,bigint,timestamptz),cs_v013_role_fixture.claim(text,text,text,text,integer,timestamptz),cs_v013_role_fixture.finish(text,text,text,text,integer,timestamptz,boolean,bytea,bytea) TO cs_v013_credential_worker;
GRANT EXECUTE ON FUNCTION cs_v013_role_fixture.manage(text,text,integer,text) TO cs_v013_credential_admin;
-- Explicitly test effective privileges; these roles are service roles, not employee identities.
-- Never use an INVOKER service role as a client-facing role. Column DML remains trusted internal capability.
DO $acl$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cs_v013_credential_worker' AND (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR rolinherit)) THEN RAISE EXCEPTION 'R01'; END IF;
 IF NOT has_schema_privilege('cs_v013_credential_worker','cs_v013_role_fixture','USAGE') THEN RAISE EXCEPTION 'R02'; END IF;
 IF has_schema_privilege('cs_v013_credential_worker','cs_v013_role_fixture','CREATE') THEN RAISE EXCEPTION 'R03'; END IF;
 IF has_table_privilege('cs_v013_credential_worker','cs_v013_role_fixture.admin','DELETE') THEN RAISE EXCEPTION 'R04'; END IF;
 IF has_table_privilege('cs_v013_credential_worker','cs_v013_role_fixture.staff','DELETE') THEN RAISE EXCEPTION 'R05'; END IF;
 IF has_table_privilege('cs_v013_credential_worker','cs_v013_role_fixture.credential','DELETE') THEN RAISE EXCEPTION 'R06'; END IF;
 IF has_table_privilege('cs_v013_credential_worker','cs_v013_role_fixture.gate','DELETE') THEN RAISE EXCEPTION 'R07'; END IF;
 IF has_table_privilege('cs_v013_credential_worker','cs_v013_role_fixture.permit','DELETE') THEN RAISE EXCEPTION 'R08'; END IF;
 IF has_table_privilege('cs_v013_credential_worker','cs_v013_role_fixture.audit','DELETE') THEN RAISE EXCEPTION 'R09'; END IF;
 IF has_table_privilege('cs_v013_credential_worker','cs_v013_role_fixture.admin','UPDATE') THEN RAISE EXCEPTION 'R10'; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cs_v013_credential_admin' AND (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR rolinherit)) THEN RAISE EXCEPTION 'R11'; END IF;
 IF NOT has_schema_privilege('cs_v013_credential_admin','cs_v013_role_fixture','USAGE') THEN RAISE EXCEPTION 'R12'; END IF;
 IF has_schema_privilege('cs_v013_credential_admin','cs_v013_role_fixture','CREATE') THEN RAISE EXCEPTION 'R13'; END IF;
 IF has_table_privilege('cs_v013_credential_admin','cs_v013_role_fixture.admin','DELETE') THEN RAISE EXCEPTION 'R14'; END IF;
 IF has_table_privilege('cs_v013_credential_admin','cs_v013_role_fixture.staff','DELETE') THEN RAISE EXCEPTION 'R15'; END IF;
 IF has_table_privilege('cs_v013_credential_admin','cs_v013_role_fixture.credential','DELETE') THEN RAISE EXCEPTION 'R16'; END IF;
 IF has_table_privilege('cs_v013_credential_admin','cs_v013_role_fixture.gate','DELETE') THEN RAISE EXCEPTION 'R17'; END IF;
 IF has_table_privilege('cs_v013_credential_admin','cs_v013_role_fixture.permit','DELETE') THEN RAISE EXCEPTION 'R18'; END IF;
 IF has_table_privilege('cs_v013_credential_admin','cs_v013_role_fixture.audit','DELETE') THEN RAISE EXCEPTION 'R19'; END IF;
 IF has_table_privilege('cs_v013_credential_admin','cs_v013_role_fixture.admin','UPDATE') THEN RAISE EXCEPTION 'R20'; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cs_v013_credential_audit' AND (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR rolinherit)) THEN RAISE EXCEPTION 'R21'; END IF;
 IF NOT has_schema_privilege('cs_v013_credential_audit','cs_v013_role_fixture','USAGE') THEN RAISE EXCEPTION 'R22'; END IF;
 IF has_schema_privilege('cs_v013_credential_audit','cs_v013_role_fixture','CREATE') THEN RAISE EXCEPTION 'R23'; END IF;
 IF has_table_privilege('cs_v013_credential_audit','cs_v013_role_fixture.admin','DELETE') THEN RAISE EXCEPTION 'R24'; END IF;
 IF has_table_privilege('cs_v013_credential_audit','cs_v013_role_fixture.staff','DELETE') THEN RAISE EXCEPTION 'R25'; END IF;
 IF has_table_privilege('cs_v013_credential_audit','cs_v013_role_fixture.credential','DELETE') THEN RAISE EXCEPTION 'R26'; END IF;
 IF has_table_privilege('cs_v013_credential_audit','cs_v013_role_fixture.gate','DELETE') THEN RAISE EXCEPTION 'R27'; END IF;
 IF has_table_privilege('cs_v013_credential_audit','cs_v013_role_fixture.permit','DELETE') THEN RAISE EXCEPTION 'R28'; END IF;
 IF has_table_privilege('cs_v013_credential_audit','cs_v013_role_fixture.audit','DELETE') THEN RAISE EXCEPTION 'R29'; END IF;
 IF has_table_privilege('cs_v013_credential_audit','cs_v013_role_fixture.admin','UPDATE') THEN RAISE EXCEPTION 'R30'; END IF;
 IF has_column_privilege('cs_v013_credential_admin','cs_v013_role_fixture.credential','salt','SELECT') THEN RAISE EXCEPTION 'R31'; END IF;
 IF has_column_privilege('cs_v013_credential_admin','cs_v013_role_fixture.credential','digest','SELECT') THEN RAISE EXCEPTION 'R32'; END IF;
 IF has_column_privilege('cs_v013_credential_audit','cs_v013_role_fixture.credential','salt','SELECT') THEN RAISE EXCEPTION 'R33'; END IF;
 IF has_column_privilege('cs_v013_credential_audit','cs_v013_role_fixture.credential','digest','SELECT') THEN RAISE EXCEPTION 'R34'; END IF;
 IF has_function_privilege('cs_v013_credential_worker','cs_v013_role_fixture.manage(text,text,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'R35'; END IF;
 IF has_function_privilege('cs_v013_credential_audit','cs_v013_role_fixture.manage(text,text,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'R36'; END IF;
 IF has_function_privilege('cs_v013_credential_admin','cs_v013_role_fixture.reserve(text,text,text,text,integer,integer,bigint,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'R37'; END IF;
 IF has_function_privilege('cs_v013_credential_admin','cs_v013_role_fixture.claim(text,text,text,text,integer,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'R38'; END IF;
 IF has_function_privilege('cs_v013_credential_admin','cs_v013_role_fixture.finish(text,text,text,text,integer,timestamptz,boolean,bytea,bytea)','EXECUTE') THEN RAISE EXCEPTION 'R39'; END IF;
 IF has_function_privilege('cs_v013_credential_audit','cs_v013_role_fixture.reserve(text,text,text,text,integer,integer,bigint,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'R40'; END IF;
 IF has_function_privilege('cs_v013_credential_audit','cs_v013_role_fixture.claim(text,text,text,text,integer,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'R41'; END IF;
 IF has_function_privilege('cs_v013_credential_audit','cs_v013_role_fixture.finish(text,text,text,text,integer,timestamptz,boolean,bytea,bytea)','EXECUTE') THEN RAISE EXCEPTION 'R42'; END IF;
 IF NOT has_column_privilege('cs_v013_credential_worker','cs_v013_role_fixture.credential','digest','SELECT') THEN RAISE EXCEPTION 'R43'; END IF;
 IF NOT has_column_privilege('cs_v013_credential_worker','cs_v013_role_fixture.credential','digest','UPDATE') THEN RAISE EXCEPTION 'R44'; END IF;
 IF NOT has_function_privilege('cs_v013_credential_admin','cs_v013_role_fixture.manage(text,text,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'R45'; END IF;
 IF NOT has_table_privilege('cs_v013_credential_audit','cs_v013_role_fixture.audit','SELECT') THEN RAISE EXCEPTION 'R46'; END IF;
 IF has_table_privilege('cs_v013_credential_audit','cs_v013_role_fixture.audit','INSERT') THEN RAISE EXCEPTION 'R47'; END IF;
 IF has_column_privilege('cs_v013_credential_admin','cs_v013_role_fixture.staff','credential_revision','UPDATE') THEN RAISE EXCEPTION 'R48'; END IF;
 IF has_column_privilege('cs_v013_credential_worker','cs_v013_role_fixture.staff','id','UPDATE') THEN RAISE EXCEPTION 'R49'; END IF;
 IF has_column_privilege('cs_v013_credential_worker','cs_v013_role_fixture.permit','actor','UPDATE') THEN RAISE EXCEPTION 'R50'; END IF;
 IF has_column_privilege('cs_v013_credential_worker','cs_v013_role_fixture.permit','revision','UPDATE') THEN RAISE EXCEPTION 'R51'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='cs_v013_role_fixture')<>21 THEN RAISE EXCEPTION 'R52'; END IF;
 IF has_schema_privilege('anon','cs_v013_role_fixture','USAGE') THEN RAISE EXCEPTION 'R53'; END IF;
 IF has_function_privilege('anon','cs_v013_role_fixture.manage(text,text,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'R54'; END IF;
 IF has_schema_privilege('authenticated','cs_v013_role_fixture','USAGE') THEN RAISE EXCEPTION 'R55'; END IF;
 IF has_function_privilege('authenticated','cs_v013_role_fixture.manage(text,text,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'R56'; END IF;
 IF has_schema_privilege('service_role','cs_v013_role_fixture','USAGE') THEN RAISE EXCEPTION 'R57'; END IF;
 IF has_function_privilege('service_role','cs_v013_role_fixture.manage(text,text,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'R58'; END IF;
END $acl$;
-- Role-switch execution must not be assumed until the staging connector's SET ROLE capability is checked.
-- This script checks ACL and policy metadata only, does not impersonate users.
ROLLBACK;
SELECT to_regnamespace('cs_v013_role_fixture') IS NULL AS fixture_schema_removed,
       NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('cs_v013_credential_worker','cs_v013_credential_admin','cs_v013_credential_audit')) AS fixture_roles_removed;
