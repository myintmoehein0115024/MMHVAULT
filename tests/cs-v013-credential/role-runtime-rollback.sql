-- V0.13 isolated credential persistence and durable admission design fixture.
-- NOT a migration. Only public synthetic byte values; no real password, hash or identity.
-- Approved Auth-Staging rollback execution required. One transaction cannot prove independent commits.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA cs_v013_runtime_fixture;
REVOKE ALL ON SCHEMA cs_v013_runtime_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v013_runtime_fixture.admin(id text PRIMARY KEY, active boolean NOT NULL, aal integer NOT NULL);
CREATE TABLE cs_v013_runtime_fixture.staff(id text PRIMARY KEY CHECK(id ~ '^demo-[a-z0-9-]{1,24}$'), enabled boolean NOT NULL DEFAULT false, epoch integer NOT NULL DEFAULT 1 CHECK(epoch>0), credential_revision integer NOT NULL DEFAULT 0 CHECK(credential_revision>=0), pending boolean NOT NULL DEFAULT true);
CREATE TABLE cs_v013_runtime_fixture.credential(staff_id text PRIMARY KEY REFERENCES cs_v013_runtime_fixture.staff, revision integer NOT NULL CHECK(revision>0), algorithm text NOT NULL CHECK(algorithm='scrypt-v1'), salt bytea NOT NULL CHECK(octet_length(salt)=32), digest bytea NOT NULL CHECK(octet_length(digest)=32));
CREATE TABLE cs_v013_runtime_fixture.gate(singleton boolean PRIMARY KEY CHECK(singleton), bucket bigint NOT NULL CHECK(bucket>=0));
CREATE TABLE cs_v013_runtime_fixture.permit(id text PRIMARY KEY CHECK(id ~ '^permit-[a-z0-9-]{1,48}$'),staff_id text NOT NULL REFERENCES cs_v013_runtime_fixture.staff,actor text NOT NULL,kind text NOT NULL CHECK(kind IN ('derive','verify')),epoch integer NOT NULL,revision integer NOT NULL,bucket bigint NOT NULL,expires_at timestamptz NOT NULL,state text NOT NULL CHECK(state IN ('reserved','claimed','done','aborted','expired')),claim_deadline timestamptz);
CREATE TABLE cs_v013_runtime_fixture.audit(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,staff_id text NOT NULL REFERENCES cs_v013_runtime_fixture.staff,action text NOT NULL,epoch integer NOT NULL,revision integer NOT NULL,permit_id text);
ALTER TABLE cs_v013_runtime_fixture.admin ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_runtime_fixture.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_runtime_fixture.credential ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_runtime_fixture.gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_runtime_fixture.permit ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_runtime_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v013_runtime_fixture FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cs_v013_runtime_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v013_runtime_fixture.gate VALUES(true,0);
INSERT INTO cs_v013_runtime_fixture.admin VALUES('admin-demo',true,2),('admin-low',true,1);
-- All writes lock the singleton first. Clock inputs for quota and proof expiry are fixture only.
-- In real use reserve/claim must commit independently before any KDF starts.
CREATE FUNCTION cs_v013_runtime_fixture.manage(p_admin text,p_staff text,p_epoch integer,p_action text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_runtime_fixture.staff%ROWTYPE;
BEGIN
 PERFORM 1 FROM cs_v013_runtime_fixture.gate WHERE singleton FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN 'denied'; END IF;
 IF p_staff IS NULL OR p_staff !~ '^demo-[a-z0-9-]{1,24}$' OR p_action IS NULL OR p_action NOT IN ('create','reset','enable','disable','revoke') THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM cs_v013_runtime_fixture.staff WHERE id=p_staff FOR UPDATE;
 IF p_action='create' THEN
  IF FOUND OR p_epoch IS DISTINCT FROM 0 THEN RETURN 'conflict'; END IF;
  INSERT INTO cs_v013_runtime_fixture.staff(id) VALUES(p_staff);
 ELSE
  IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch THEN RETURN 'conflict'; END IF;
  IF p_action='enable' AND (s.pending OR s.enabled OR s.credential_revision<1 OR NOT EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.credential WHERE staff_id=s.id AND revision=s.credential_revision)) THEN RETURN 'state'; END IF;
  IF p_action='reset' AND s.pending THEN RETURN 'pending'; END IF;
  UPDATE cs_v013_runtime_fixture.staff SET epoch=epoch+1,enabled=CASE WHEN p_action IN ('reset','disable') THEN false WHEN p_action='enable' THEN true ELSE enabled END,pending=CASE WHEN p_action='reset' THEN true ELSE pending END WHERE id=p_staff;
 END IF;
 INSERT INTO cs_v013_runtime_fixture.audit(staff_id,action,epoch,revision) SELECT id,p_action,epoch,credential_revision FROM cs_v013_runtime_fixture.staff WHERE id=p_staff;
 RETURN 'saved';
END $$;
CREATE FUNCTION cs_v013_runtime_fixture.reserve(p_actor text,p_staff text,p_kind text,p_id text,p_epoch integer,p_revision integer,p_bucket bigint,p_now timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_runtime_fixture.staff%ROWTYPE; old cs_v013_runtime_fixture.permit%ROWTYPE; b bigint;
BEGIN
 SELECT bucket INTO b FROM cs_v013_runtime_fixture.gate WHERE singleton FOR UPDATE;
 IF p_now IS NULL OR p_bucket IS NULL OR p_bucket<b OR p_id IS NULL OR p_id !~ '^permit-[a-z0-9-]{1,48}$' OR p_kind IS NULL OR p_kind NOT IN ('derive','verify') THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM cs_v013_runtime_fixture.staff WHERE id=p_staff;
 IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 IF p_kind='derive' THEN
  IF NOT EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.admin WHERE id=p_actor AND active AND aal=2) OR NOT s.pending OR s.enabled OR p_revision IS DISTINCT FROM s.credential_revision+1 THEN RETURN 'denied'; END IF;
 ELSE
  IF p_actor IS DISTINCT FROM s.id OR NOT s.enabled OR s.pending OR p_revision IS DISTINCT FROM s.credential_revision OR NOT EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.credential WHERE staff_id=s.id AND revision=p_revision) THEN RETURN 'denied'; END IF;
 END IF;
 SELECT * INTO old FROM cs_v013_runtime_fixture.permit WHERE id=p_id;
 IF FOUND THEN RETURN 'replay'; END IF;
 UPDATE cs_v013_runtime_fixture.permit SET state='expired' WHERE state='reserved' AND expires_at<=p_now;
 IF EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.permit WHERE state IN ('reserved','claimed')) THEN RETURN 'busy'; END IF;
 -- Never automatically release a claimed permit even after its deadline: worker termination is not proven.
 UPDATE cs_v013_runtime_fixture.gate SET bucket=p_bucket WHERE singleton;
 IF (SELECT count(*) FROM cs_v013_runtime_fixture.permit WHERE bucket=p_bucket)>=10 OR (SELECT count(*) FROM cs_v013_runtime_fixture.permit WHERE bucket=p_bucket AND staff_id=p_staff)>=3 THEN RETURN 'limited'; END IF;
 INSERT INTO cs_v013_runtime_fixture.permit(id,staff_id,actor,kind,epoch,revision,bucket,expires_at,state) VALUES(p_id,p_staff,p_actor,p_kind,p_epoch,p_revision,p_bucket,p_now+interval '15 seconds','reserved');
 RETURN 'reserved';
END $$;
CREATE FUNCTION cs_v013_runtime_fixture.claim(p_id text,p_actor text,p_staff text,p_kind text,p_revision integer,p_now timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p cs_v013_runtime_fixture.permit%ROWTYPE; s cs_v013_runtime_fixture.staff%ROWTYPE;
BEGIN
 PERFORM 1 FROM cs_v013_runtime_fixture.gate WHERE singleton FOR UPDATE;
 SELECT * INTO p FROM cs_v013_runtime_fixture.permit WHERE id=p_id;
 IF NOT FOUND OR p.state<>'reserved' OR p.actor IS DISTINCT FROM p_actor OR p.staff_id IS DISTINCT FROM p_staff OR p.kind IS DISTINCT FROM p_kind OR p.revision IS DISTINCT FROM p_revision OR p_now IS NULL THEN RETURN 'denied'; END IF;
 IF p.expires_at<=p_now THEN UPDATE cs_v013_runtime_fixture.permit SET state='expired' WHERE id=p_id; RETURN 'expired'; END IF;
 SELECT * INTO s FROM cs_v013_runtime_fixture.staff WHERE id=p.staff_id;
 IF NOT FOUND OR s.epoch<>p.epoch OR (p.kind='derive' AND (NOT s.pending OR s.enabled OR s.credential_revision+1<>p.revision OR NOT EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.admin WHERE id=p.actor AND active AND aal=2))) OR (p.kind='verify' AND (NOT s.enabled OR s.pending OR s.credential_revision<>p.revision)) THEN UPDATE cs_v013_runtime_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'denied'; END IF;
 UPDATE cs_v013_runtime_fixture.permit SET state='claimed',claim_deadline=p_now+interval '10 seconds' WHERE id=p_id;
 RETURN 'claimed';
END $$;
CREATE FUNCTION cs_v013_runtime_fixture.finish(p_id text,p_actor text,p_staff text,p_kind text,p_revision integer,p_now timestamptz,p_success boolean,p_salt bytea,p_digest bytea)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p cs_v013_runtime_fixture.permit%ROWTYPE; s cs_v013_runtime_fixture.staff%ROWTYPE;
BEGIN
 -- Fixture caller certifies computation ended. Real worker proof/role separation remains required.
 PERFORM 1 FROM cs_v013_runtime_fixture.gate WHERE singleton FOR UPDATE;
 SELECT * INTO p FROM cs_v013_runtime_fixture.permit WHERE id=p_id;
 IF NOT FOUND OR p.state<>'claimed' OR p.actor IS DISTINCT FROM p_actor OR p.staff_id IS DISTINCT FROM p_staff OR p.kind IS DISTINCT FROM p_kind OR p.revision IS DISTINCT FROM p_revision OR p_now IS NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_runtime_fixture.staff WHERE id=p.staff_id;
 IF NOT FOUND OR p.claim_deadline<=p_now OR s.epoch<>p.epoch OR p_success IS DISTINCT FROM true OR (p.kind='derive' AND (NOT s.pending OR s.enabled OR s.credential_revision+1<>p.revision OR NOT EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.admin WHERE id=p.actor AND active AND aal=2))) OR (p.kind='verify' AND (NOT s.enabled OR s.pending OR s.credential_revision<>p.revision)) THEN
  UPDATE cs_v013_runtime_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'denied';
 END IF;
 IF p.kind='derive' THEN
  IF p_salt IS NULL OR p_digest IS NULL OR octet_length(p_salt)<>32 OR octet_length(p_digest)<>32 THEN UPDATE cs_v013_runtime_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'invalid'; END IF;
  INSERT INTO cs_v013_runtime_fixture.credential(staff_id,revision,algorithm,salt,digest) VALUES(s.id,p.revision,'scrypt-v1',p_salt,p_digest)
  ON CONFLICT(staff_id) DO UPDATE SET revision=EXCLUDED.revision,algorithm=EXCLUDED.algorithm,salt=EXCLUDED.salt,digest=EXCLUDED.digest;
  UPDATE cs_v013_runtime_fixture.staff SET credential_revision=p.revision,pending=false,enabled=false,epoch=epoch+1 WHERE id=s.id;
 ELSE
  IF p_salt IS NOT NULL OR p_digest IS NOT NULL THEN UPDATE cs_v013_runtime_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'invalid'; END IF;
 END IF;
 UPDATE cs_v013_runtime_fixture.permit SET state='done' WHERE id=p_id;
 INSERT INTO cs_v013_runtime_fixture.audit(staff_id,action,epoch,revision,permit_id) SELECT id,p.kind||'-done',epoch,credential_revision,p.id FROM cs_v013_runtime_fixture.staff WHERE id=p.staff_id;
 RETURN CASE WHEN p.kind='derive' THEN 'saved' ELSE 'password-verified-only' END;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v013_runtime_fixture FROM PUBLIC,anon,authenticated,service_role;

-- New isolated NOLOGIN roles only. No login passwords or application role changes.
CREATE ROLE cs_v013_credential_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA cs_v013_runtime_fixture TO cs_v013_credential_worker;
CREATE ROLE cs_v013_credential_admin NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA cs_v013_runtime_fixture TO cs_v013_credential_admin;
CREATE ROLE cs_v013_credential_audit NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA cs_v013_runtime_fixture TO cs_v013_credential_audit;
GRANT SELECT ON cs_v013_runtime_fixture.admin TO cs_v013_credential_worker;
CREATE POLICY p1 ON cs_v013_runtime_fixture.admin FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT SELECT ON cs_v013_runtime_fixture.staff TO cs_v013_credential_worker;
CREATE POLICY p2 ON cs_v013_runtime_fixture.staff FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT UPDATE (epoch,credential_revision,pending,enabled) ON cs_v013_runtime_fixture.staff TO cs_v013_credential_worker;
CREATE POLICY p3 ON cs_v013_runtime_fixture.staff FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_runtime_fixture.credential TO cs_v013_credential_worker;
CREATE POLICY p4 ON cs_v013_runtime_fixture.credential FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT INSERT (staff_id,revision,algorithm,salt,digest) ON cs_v013_runtime_fixture.credential TO cs_v013_credential_worker;
CREATE POLICY p5 ON cs_v013_runtime_fixture.credential FOR INSERT TO cs_v013_credential_worker WITH CHECK (true);
GRANT UPDATE (revision,algorithm,salt,digest) ON cs_v013_runtime_fixture.credential TO cs_v013_credential_worker;
CREATE POLICY p6 ON cs_v013_runtime_fixture.credential FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_runtime_fixture.gate TO cs_v013_credential_worker;
CREATE POLICY p7 ON cs_v013_runtime_fixture.gate FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT UPDATE (bucket) ON cs_v013_runtime_fixture.gate TO cs_v013_credential_worker;
CREATE POLICY p8 ON cs_v013_runtime_fixture.gate FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT SELECT ON cs_v013_runtime_fixture.permit TO cs_v013_credential_worker;
CREATE POLICY p9 ON cs_v013_runtime_fixture.permit FOR SELECT TO cs_v013_credential_worker USING (true);
GRANT INSERT (id,staff_id,actor,kind,epoch,revision,bucket,expires_at,state) ON cs_v013_runtime_fixture.permit TO cs_v013_credential_worker;
CREATE POLICY p10 ON cs_v013_runtime_fixture.permit FOR INSERT TO cs_v013_credential_worker WITH CHECK (true);
GRANT UPDATE (state,claim_deadline) ON cs_v013_runtime_fixture.permit TO cs_v013_credential_worker;
CREATE POLICY p11 ON cs_v013_runtime_fixture.permit FOR UPDATE TO cs_v013_credential_worker USING (true) WITH CHECK (true);
GRANT INSERT (staff_id,action,epoch,revision,permit_id) ON cs_v013_runtime_fixture.audit TO cs_v013_credential_worker;
CREATE POLICY p12 ON cs_v013_runtime_fixture.audit FOR INSERT TO cs_v013_credential_worker WITH CHECK (true);
GRANT SELECT ON cs_v013_runtime_fixture.admin TO cs_v013_credential_admin;
CREATE POLICY p13 ON cs_v013_runtime_fixture.admin FOR SELECT TO cs_v013_credential_admin USING (true);
GRANT SELECT ON cs_v013_runtime_fixture.staff TO cs_v013_credential_admin;
CREATE POLICY p14 ON cs_v013_runtime_fixture.staff FOR SELECT TO cs_v013_credential_admin USING (true);
GRANT INSERT (id) ON cs_v013_runtime_fixture.staff TO cs_v013_credential_admin;
CREATE POLICY p15 ON cs_v013_runtime_fixture.staff FOR INSERT TO cs_v013_credential_admin WITH CHECK (true);
GRANT UPDATE (epoch,enabled,pending) ON cs_v013_runtime_fixture.staff TO cs_v013_credential_admin;
CREATE POLICY p16 ON cs_v013_runtime_fixture.staff FOR UPDATE TO cs_v013_credential_admin USING (true) WITH CHECK (true);
GRANT SELECT (staff_id,revision) ON cs_v013_runtime_fixture.credential TO cs_v013_credential_admin;
CREATE POLICY p17 ON cs_v013_runtime_fixture.credential FOR SELECT TO cs_v013_credential_admin USING (true);
GRANT SELECT ON cs_v013_runtime_fixture.gate TO cs_v013_credential_admin;
CREATE POLICY p18 ON cs_v013_runtime_fixture.gate FOR SELECT TO cs_v013_credential_admin USING (true);
GRANT UPDATE (bucket) ON cs_v013_runtime_fixture.gate TO cs_v013_credential_admin;
CREATE POLICY p19 ON cs_v013_runtime_fixture.gate FOR UPDATE TO cs_v013_credential_admin USING (true) WITH CHECK (true);
GRANT INSERT (staff_id,action,epoch,revision) ON cs_v013_runtime_fixture.audit TO cs_v013_credential_admin;
CREATE POLICY p20 ON cs_v013_runtime_fixture.audit FOR INSERT TO cs_v013_credential_admin WITH CHECK (true);
GRANT SELECT ON cs_v013_runtime_fixture.audit TO cs_v013_credential_audit;
CREATE POLICY p21 ON cs_v013_runtime_fixture.audit FOR SELECT TO cs_v013_credential_audit USING (true);
GRANT USAGE ON SEQUENCE cs_v013_runtime_fixture.audit_seq_seq TO cs_v013_credential_worker,cs_v013_credential_admin;
GRANT EXECUTE ON FUNCTION cs_v013_runtime_fixture.reserve(text,text,text,text,integer,integer,bigint,timestamptz),cs_v013_runtime_fixture.claim(text,text,text,text,integer,timestamptz),cs_v013_runtime_fixture.finish(text,text,text,text,integer,timestamptz,boolean,bytea,bytea) TO cs_v013_credential_worker;
GRANT EXECUTE ON FUNCTION cs_v013_runtime_fixture.manage(text,text,integer,text) TO cs_v013_credential_admin;
-- Explicitly test effective privileges; these roles are service roles, not employee identities.
-- Never use an INVOKER service role as a client-facing role. Column DML remains trusted internal capability.

-- Actual role execution only in an approved rollback transaction. No membership grants to existing roles.
-- Abort if the creating role cannot SET ROLE; never repair the permission by escalating.
DO $preflight$
BEGIN
 IF NOT (pg_has_role(current_user,'cs_v013_credential_worker','SET') AND pg_has_role(current_user,'cs_v013_credential_admin','SET') AND pg_has_role(current_user,'cs_v013_credential_audit','SET')) THEN RAISE EXCEPTION 'X01'; END IF;
END $preflight$;
SET LOCAL ROLE cs_v013_credential_admin;
DO $run$
DECLARE t timestamptz:='2030-01-01T00:00:00Z'; x bytea:=decode(repeat('11',32),'hex'); y bytea:=decode(repeat('22',32),'hex');
BEGIN
 IF current_user<>'cs_v013_credential_admin' THEN RAISE EXCEPTION 'X02'; END IF;
 IF cs_v013_runtime_fixture.manage('admin-low','demo-a',0,'create') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'X03'; END IF;
 IF cs_v013_runtime_fixture.manage('admin-demo','demo-a',0,'create') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'X04'; END IF;
 IF cs_v013_runtime_fixture.manage('admin-demo','demo-a',1,'enable') IS DISTINCT FROM 'state' THEN RAISE EXCEPTION 'X05'; END IF;
 BEGIN PERFORM digest FROM cs_v013_runtime_fixture.credential; RAISE EXCEPTION 'X06'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM cs_v013_runtime_fixture.reserve('admin-demo','demo-a','derive','permit-bad',1,1,1,t); RAISE EXCEPTION 'X07'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE cs_v013_runtime_fixture.staff SET credential_revision=1 WHERE id='demo-a'; RAISE EXCEPTION 'X08'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $run$;
RESET ROLE;
SET LOCAL ROLE cs_v013_credential_worker;
DO $run$
DECLARE t timestamptz:='2030-01-01T00:00:00Z'; x bytea:=decode(repeat('11',32),'hex'); y bytea:=decode(repeat('22',32),'hex');
BEGIN
 IF current_user<>'cs_v013_credential_worker' THEN RAISE EXCEPTION 'X09'; END IF;
 IF cs_v013_runtime_fixture.reserve('admin-demo','demo-a','derive','permit-one',1,1,1,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'X10'; END IF;
 IF cs_v013_runtime_fixture.claim('permit-one','admin-demo','demo-a','derive',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'X11'; END IF;
 IF cs_v013_runtime_fixture.finish('permit-one','admin-demo','demo-a','derive',1,t,true,x,y) IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'X12'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.credential WHERE staff_id='demo-a' AND revision=1 AND digest=y) THEN RAISE EXCEPTION 'X13'; END IF;
 BEGIN PERFORM cs_v013_runtime_fixture.manage('admin-demo','demo-a',2,'enable'); RAISE EXCEPTION 'X14'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM cs_v013_runtime_fixture.credential WHERE staff_id='demo-a'; RAISE EXCEPTION 'X15'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE cs_v013_runtime_fixture.permit SET actor='another' WHERE id='permit-one'; RAISE EXCEPTION 'X16'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $run$;
RESET ROLE;
SET LOCAL ROLE cs_v013_credential_admin;
DO $run$
DECLARE t timestamptz:='2030-01-01T00:00:00Z'; x bytea:=decode(repeat('11',32),'hex'); y bytea:=decode(repeat('22',32),'hex');
BEGIN
 IF cs_v013_runtime_fixture.manage('admin-demo','demo-a',2,'enable') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'X17'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.credential WHERE staff_id='demo-a' AND revision=1) THEN RAISE EXCEPTION 'X18'; END IF;
 BEGIN PERFORM salt FROM cs_v013_runtime_fixture.credential; RAISE EXCEPTION 'X19'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $run$;
RESET ROLE;
SET LOCAL ROLE cs_v013_credential_worker;
DO $run$
DECLARE t timestamptz:='2030-01-01T00:00:00Z'; x bytea:=decode(repeat('11',32),'hex'); y bytea:=decode(repeat('22',32),'hex');
BEGIN
 IF cs_v013_runtime_fixture.reserve('demo-a','demo-a','verify','permit-v1',3,1,2,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'X20'; END IF;
 IF cs_v013_runtime_fixture.claim('permit-v1','demo-a','demo-a','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'X21'; END IF;
 IF cs_v013_runtime_fixture.finish('permit-v1','demo-a','demo-a','verify',1,t,true,NULL,NULL) IS DISTINCT FROM 'password-verified-only' THEN RAISE EXCEPTION 'X22'; END IF;
 IF cs_v013_runtime_fixture.claim('permit-v1','demo-a','demo-a','verify',1,t) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'X23'; END IF;
END $run$;
RESET ROLE;
SET LOCAL ROLE cs_v013_credential_admin;
DO $run$
DECLARE t timestamptz:='2030-01-01T00:00:00Z'; x bytea:=decode(repeat('11',32),'hex'); y bytea:=decode(repeat('22',32),'hex');
BEGIN
 IF cs_v013_runtime_fixture.manage('admin-demo','demo-a',3,'reset') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'X24'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_runtime_fixture.staff WHERE id='demo-a' AND pending AND NOT enabled AND epoch=4) THEN RAISE EXCEPTION 'X25'; END IF;
END $run$;
RESET ROLE;
SET LOCAL ROLE cs_v013_credential_audit;
DO $run$
DECLARE t timestamptz:='2030-01-01T00:00:00Z'; x bytea:=decode(repeat('11',32),'hex'); y bytea:=decode(repeat('22',32),'hex');
BEGIN
 IF current_user<>'cs_v013_credential_audit' THEN RAISE EXCEPTION 'X26'; END IF;
 IF (SELECT count(*) FROM cs_v013_runtime_fixture.audit)<>5 THEN RAISE EXCEPTION 'X27'; END IF;
 BEGIN PERFORM digest FROM cs_v013_runtime_fixture.credential; RAISE EXCEPTION 'X28'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO cs_v013_runtime_fixture.audit(staff_id,action,epoch,revision) VALUES('demo-a','invalid',4,1); RAISE EXCEPTION 'X29'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM cs_v013_runtime_fixture.manage('admin-demo','demo-a',4,'enable'); RAISE EXCEPTION 'X30'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $run$;
RESET ROLE;
-- Catalog only: no cross-schema application data reads or writes.
DO $isolation$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['cs_v013_credential_worker','cs_v013_credential_admin','cs_v013_credential_audit'] LOOP
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname NOT LIKE 'pg_%' AND ns.nspname NOT IN ('information_schema','cs_v013_runtime_fixture') AND c.relkind IN ('r','p','v','m','f') AND has_schema_privilege(r,ns.oid,'USAGE') AND (has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'X31'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname NOT LIKE 'pg_%' AND ns.nspname NOT IN ('information_schema','cs_v013_runtime_fixture') AND has_schema_privilege(r,ns.oid,'USAGE') AND has_function_privilege(r,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'X32'; END IF;
 IF EXISTS(SELECT 1 FROM pg_namespace ns WHERE ns.nspname NOT LIKE 'pg_%' AND ns.nspname NOT IN ('information_schema','cs_v013_runtime_fixture') AND has_schema_privilege(r,ns.oid,'CREATE')) THEN RAISE EXCEPTION 'X33'; END IF;
 END LOOP;
END $isolation$;
ROLLBACK;
SELECT to_regnamespace('cs_v013_runtime_fixture') IS NULL AS fixture_schema_removed, NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('cs_v013_credential_worker','cs_v013_credential_admin','cs_v013_credential_audit')) AS fixture_roles_removed;
