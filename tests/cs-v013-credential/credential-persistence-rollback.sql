-- V0.13 isolated credential persistence and durable admission design fixture.
-- NOT a migration. Only public synthetic byte values; no real password, hash or identity.
-- Approved Auth-Staging rollback execution required. One transaction cannot prove independent commits.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA cs_v013_credential_fixture;
REVOKE ALL ON SCHEMA cs_v013_credential_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v013_credential_fixture.admin(id text PRIMARY KEY, active boolean NOT NULL, aal integer NOT NULL);
CREATE TABLE cs_v013_credential_fixture.staff(id text PRIMARY KEY CHECK(id ~ '^demo-[a-z0-9-]{1,24}$'), enabled boolean NOT NULL DEFAULT false, epoch integer NOT NULL DEFAULT 1 CHECK(epoch>0), credential_revision integer NOT NULL DEFAULT 0 CHECK(credential_revision>=0), pending boolean NOT NULL DEFAULT true);
CREATE TABLE cs_v013_credential_fixture.credential(staff_id text PRIMARY KEY REFERENCES cs_v013_credential_fixture.staff, revision integer NOT NULL CHECK(revision>0), algorithm text NOT NULL CHECK(algorithm='scrypt-v1'), salt bytea NOT NULL CHECK(octet_length(salt)=32), digest bytea NOT NULL CHECK(octet_length(digest)=32));
CREATE TABLE cs_v013_credential_fixture.gate(singleton boolean PRIMARY KEY CHECK(singleton), bucket bigint NOT NULL CHECK(bucket>=0));
CREATE TABLE cs_v013_credential_fixture.permit(id text PRIMARY KEY CHECK(id ~ '^permit-[a-z0-9-]{1,48}$'),staff_id text NOT NULL REFERENCES cs_v013_credential_fixture.staff,actor text NOT NULL,kind text NOT NULL CHECK(kind IN ('derive','verify')),epoch integer NOT NULL,revision integer NOT NULL,bucket bigint NOT NULL,expires_at timestamptz NOT NULL,state text NOT NULL CHECK(state IN ('reserved','claimed','done','aborted','expired')),claim_deadline timestamptz);
CREATE TABLE cs_v013_credential_fixture.audit(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,staff_id text NOT NULL REFERENCES cs_v013_credential_fixture.staff,action text NOT NULL,epoch integer NOT NULL,revision integer NOT NULL,permit_id text);
ALTER TABLE cs_v013_credential_fixture.admin ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_credential_fixture.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_credential_fixture.credential ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_credential_fixture.gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_credential_fixture.permit ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_credential_fixture.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v013_credential_fixture FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cs_v013_credential_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v013_credential_fixture.gate VALUES(true,0);
INSERT INTO cs_v013_credential_fixture.admin VALUES('admin-demo',true,2),('admin-low',true,1);
-- All writes lock the singleton first. Clock inputs for quota and proof expiry are fixture only.
-- In real use reserve/claim must commit independently before any KDF starts.
CREATE FUNCTION cs_v013_credential_fixture.manage(p_admin text,p_staff text,p_epoch integer,p_action text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_credential_fixture.staff%ROWTYPE;
BEGIN
 PERFORM 1 FROM cs_v013_credential_fixture.gate WHERE singleton FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM cs_v013_credential_fixture.admin WHERE id=p_admin AND active AND aal=2) THEN RETURN 'denied'; END IF;
 IF p_staff IS NULL OR p_staff !~ '^demo-[a-z0-9-]{1,24}$' OR p_action IS NULL OR p_action NOT IN ('create','reset','enable','disable','revoke') THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM cs_v013_credential_fixture.staff WHERE id=p_staff FOR UPDATE;
 IF p_action='create' THEN
  IF FOUND OR p_epoch IS DISTINCT FROM 0 THEN RETURN 'conflict'; END IF;
  INSERT INTO cs_v013_credential_fixture.staff(id) VALUES(p_staff);
 ELSE
  IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch THEN RETURN 'conflict'; END IF;
  IF p_action='enable' AND (s.pending OR s.enabled OR s.credential_revision<1 OR NOT EXISTS(SELECT 1 FROM cs_v013_credential_fixture.credential WHERE staff_id=s.id AND revision=s.credential_revision)) THEN RETURN 'state'; END IF;
  IF p_action='reset' AND s.pending THEN RETURN 'pending'; END IF;
  UPDATE cs_v013_credential_fixture.staff SET epoch=epoch+1,enabled=CASE WHEN p_action IN ('reset','disable') THEN false WHEN p_action='enable' THEN true ELSE enabled END,pending=CASE WHEN p_action='reset' THEN true ELSE pending END WHERE id=p_staff;
 END IF;
 INSERT INTO cs_v013_credential_fixture.audit(staff_id,action,epoch,revision) SELECT id,p_action,epoch,credential_revision FROM cs_v013_credential_fixture.staff WHERE id=p_staff;
 RETURN 'saved';
END $$;
CREATE FUNCTION cs_v013_credential_fixture.reserve(p_actor text,p_staff text,p_kind text,p_id text,p_epoch integer,p_revision integer,p_bucket bigint,p_now timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s cs_v013_credential_fixture.staff%ROWTYPE; old cs_v013_credential_fixture.permit%ROWTYPE; b bigint;
BEGIN
 SELECT bucket INTO b FROM cs_v013_credential_fixture.gate WHERE singleton FOR UPDATE;
 IF p_now IS NULL OR p_bucket IS NULL OR p_bucket<b OR p_id IS NULL OR p_id !~ '^permit-[a-z0-9-]{1,48}$' OR p_kind IS NULL OR p_kind NOT IN ('derive','verify') THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM cs_v013_credential_fixture.staff WHERE id=p_staff;
 IF NOT FOUND OR s.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 IF p_kind='derive' THEN
  IF NOT EXISTS(SELECT 1 FROM cs_v013_credential_fixture.admin WHERE id=p_actor AND active AND aal=2) OR NOT s.pending OR s.enabled OR p_revision IS DISTINCT FROM s.credential_revision+1 THEN RETURN 'denied'; END IF;
 ELSE
  IF p_actor IS DISTINCT FROM s.id OR NOT s.enabled OR s.pending OR p_revision IS DISTINCT FROM s.credential_revision OR NOT EXISTS(SELECT 1 FROM cs_v013_credential_fixture.credential WHERE staff_id=s.id AND revision=p_revision) THEN RETURN 'denied'; END IF;
 END IF;
 SELECT * INTO old FROM cs_v013_credential_fixture.permit WHERE id=p_id;
 IF FOUND THEN RETURN 'replay'; END IF;
 UPDATE cs_v013_credential_fixture.permit SET state='expired' WHERE state='reserved' AND expires_at<=p_now;
 IF EXISTS(SELECT 1 FROM cs_v013_credential_fixture.permit WHERE state IN ('reserved','claimed')) THEN RETURN 'busy'; END IF;
 -- Never automatically release a claimed permit even after its deadline: worker termination is not proven.
 UPDATE cs_v013_credential_fixture.gate SET bucket=p_bucket WHERE singleton;
 IF (SELECT count(*) FROM cs_v013_credential_fixture.permit WHERE bucket=p_bucket)>=10 OR (SELECT count(*) FROM cs_v013_credential_fixture.permit WHERE bucket=p_bucket AND staff_id=p_staff)>=3 THEN RETURN 'limited'; END IF;
 INSERT INTO cs_v013_credential_fixture.permit(id,staff_id,actor,kind,epoch,revision,bucket,expires_at,state) VALUES(p_id,p_staff,p_actor,p_kind,p_epoch,p_revision,p_bucket,p_now+interval '15 seconds','reserved');
 RETURN 'reserved';
END $$;
CREATE FUNCTION cs_v013_credential_fixture.claim(p_id text,p_actor text,p_staff text,p_kind text,p_revision integer,p_now timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p cs_v013_credential_fixture.permit%ROWTYPE; s cs_v013_credential_fixture.staff%ROWTYPE;
BEGIN
 PERFORM 1 FROM cs_v013_credential_fixture.gate WHERE singleton FOR UPDATE;
 SELECT * INTO p FROM cs_v013_credential_fixture.permit WHERE id=p_id;
 IF NOT FOUND OR p.state<>'reserved' OR p.actor IS DISTINCT FROM p_actor OR p.staff_id IS DISTINCT FROM p_staff OR p.kind IS DISTINCT FROM p_kind OR p.revision IS DISTINCT FROM p_revision OR p_now IS NULL THEN RETURN 'denied'; END IF;
 IF p.expires_at<=p_now THEN UPDATE cs_v013_credential_fixture.permit SET state='expired' WHERE id=p_id; RETURN 'expired'; END IF;
 SELECT * INTO s FROM cs_v013_credential_fixture.staff WHERE id=p.staff_id;
 IF NOT FOUND OR s.epoch<>p.epoch OR (p.kind='derive' AND (NOT s.pending OR s.enabled OR s.credential_revision+1<>p.revision OR NOT EXISTS(SELECT 1 FROM cs_v013_credential_fixture.admin WHERE id=p.actor AND active AND aal=2))) OR (p.kind='verify' AND (NOT s.enabled OR s.pending OR s.credential_revision<>p.revision)) THEN UPDATE cs_v013_credential_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'denied'; END IF;
 UPDATE cs_v013_credential_fixture.permit SET state='claimed',claim_deadline=p_now+interval '10 seconds' WHERE id=p_id;
 RETURN 'claimed';
END $$;
CREATE FUNCTION cs_v013_credential_fixture.finish(p_id text,p_actor text,p_staff text,p_kind text,p_revision integer,p_now timestamptz,p_success boolean,p_salt bytea,p_digest bytea)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p cs_v013_credential_fixture.permit%ROWTYPE; s cs_v013_credential_fixture.staff%ROWTYPE;
BEGIN
 -- Fixture caller certifies computation ended. Real worker proof/role separation remains required.
 PERFORM 1 FROM cs_v013_credential_fixture.gate WHERE singleton FOR UPDATE;
 SELECT * INTO p FROM cs_v013_credential_fixture.permit WHERE id=p_id;
 IF NOT FOUND OR p.state<>'claimed' OR p.actor IS DISTINCT FROM p_actor OR p.staff_id IS DISTINCT FROM p_staff OR p.kind IS DISTINCT FROM p_kind OR p.revision IS DISTINCT FROM p_revision OR p_now IS NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM cs_v013_credential_fixture.staff WHERE id=p.staff_id;
 IF NOT FOUND OR p.claim_deadline<=p_now OR s.epoch<>p.epoch OR p_success IS DISTINCT FROM true OR (p.kind='derive' AND (NOT s.pending OR s.enabled OR s.credential_revision+1<>p.revision OR NOT EXISTS(SELECT 1 FROM cs_v013_credential_fixture.admin WHERE id=p.actor AND active AND aal=2))) OR (p.kind='verify' AND (NOT s.enabled OR s.pending OR s.credential_revision<>p.revision)) THEN
  UPDATE cs_v013_credential_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'denied';
 END IF;
 IF p.kind='derive' THEN
  IF p_salt IS NULL OR p_digest IS NULL OR octet_length(p_salt)<>32 OR octet_length(p_digest)<>32 THEN UPDATE cs_v013_credential_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'invalid'; END IF;
  INSERT INTO cs_v013_credential_fixture.credential(staff_id,revision,algorithm,salt,digest) VALUES(s.id,p.revision,'scrypt-v1',p_salt,p_digest)
  ON CONFLICT(staff_id) DO UPDATE SET revision=EXCLUDED.revision,algorithm=EXCLUDED.algorithm,salt=EXCLUDED.salt,digest=EXCLUDED.digest;
  UPDATE cs_v013_credential_fixture.staff SET credential_revision=p.revision,pending=false,enabled=false,epoch=epoch+1 WHERE id=s.id;
 ELSE
  IF p_salt IS NOT NULL OR p_digest IS NOT NULL THEN UPDATE cs_v013_credential_fixture.permit SET state='aborted' WHERE id=p_id; RETURN 'invalid'; END IF;
 END IF;
 UPDATE cs_v013_credential_fixture.permit SET state='done' WHERE id=p_id;
 INSERT INTO cs_v013_credential_fixture.audit(staff_id,action,epoch,revision,permit_id) SELECT id,p.kind||'-done',epoch,credential_revision,p.id FROM cs_v013_credential_fixture.staff WHERE id=p.staff_id;
 RETURN CASE WHEN p.kind='derive' THEN 'saved' ELSE 'password-verified-only' END;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v013_credential_fixture FROM PUBLIC,anon,authenticated,service_role;
DO $test$
DECLARE t timestamptz:='2030-01-01T00:00:00Z'; x bytea:=decode(repeat('11',32),'hex'); y bytea:=decode(repeat('22',32),'hex');
BEGIN
 IF cs_v013_credential_fixture.manage('admin-low','demo-a',0,'create') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'C01'; END IF;
 IF cs_v013_credential_fixture.manage('admin-demo','demo-a',0,'create') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'C02'; END IF;
 IF cs_v013_credential_fixture.manage('admin-demo','demo-b',0,'create') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'C03'; END IF;
 IF cs_v013_credential_fixture.manage('admin-demo','demo-a',1,'enable') IS DISTINCT FROM 'state' THEN RAISE EXCEPTION 'C04'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','derive','permit-bad',1,1,1,t) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'C05'; END IF;
 IF cs_v013_credential_fixture.reserve('admin-demo','demo-a','derive','permit-one',1,1,1,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'C06'; END IF;
 IF cs_v013_credential_fixture.reserve('admin-demo','demo-b','derive','permit-two',1,1,1,t) IS DISTINCT FROM 'busy' THEN RAISE EXCEPTION 'C07'; END IF;
 IF cs_v013_credential_fixture.claim('permit-one','admin-demo','demo-b','derive',1,t) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'C08'; END IF;
 IF cs_v013_credential_fixture.claim('permit-one','admin-demo','demo-a','derive',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'C09'; END IF;
 IF cs_v013_credential_fixture.claim('permit-one','admin-demo','demo-a','derive',1,t) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'C10'; END IF;
 IF cs_v013_credential_fixture.reserve('admin-demo','demo-b','derive','permit-two',1,1,2,t+interval '1 minute') IS DISTINCT FROM 'busy' THEN RAISE EXCEPTION 'C11'; END IF;
 IF cs_v013_credential_fixture.finish('permit-one','admin-demo','demo-a','derive',1,t,true,x,y) IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'C12'; END IF;
 IF cs_v013_credential_fixture.finish('permit-one','admin-demo','demo-a','derive',1,t,true,x,y) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'C13'; END IF;
 IF cs_v013_credential_fixture.manage('admin-demo','demo-a',2,'enable') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'C14'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','verify','permit-v1',3,1,2,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'C15'; END IF;
 IF cs_v013_credential_fixture.claim('permit-v1','demo-a','demo-a','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'C16'; END IF;
 IF cs_v013_credential_fixture.finish('permit-v1','demo-a','demo-a','verify',1,t,true,NULL,NULL) IS DISTINCT FROM 'password-verified-only' THEN RAISE EXCEPTION 'C17'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','verify','permit-v2',3,1,2,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'C18'; END IF;
 IF cs_v013_credential_fixture.claim('permit-v2','demo-a','demo-a','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'C19'; END IF;
 IF cs_v013_credential_fixture.manage('admin-demo','demo-a',3,'reset') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'C20'; END IF;
 IF cs_v013_credential_fixture.finish('permit-v2','demo-a','demo-a','verify',1,t,true,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'C21'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','verify','permit-old',4,1,2,t) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'C22'; END IF;
 IF cs_v013_credential_fixture.reserve('admin-demo','demo-a','derive','permit-reset',4,2,2,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'C23'; END IF;
 IF cs_v013_credential_fixture.claim('permit-reset','admin-demo','demo-a','derive',2,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'C24'; END IF;
 IF cs_v013_credential_fixture.finish('permit-reset','admin-demo','demo-a','derive',2,t,true,y,x) IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'C25'; END IF;
 IF cs_v013_credential_fixture.reserve('admin-demo','demo-a','derive','permit-extra',5,3,2,t) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'C26'; END IF;
 IF cs_v013_credential_fixture.manage('admin-demo','demo-a',5,'enable') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'C27'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','verify','permit-cap',6,2,2,t) IS DISTINCT FROM 'limited' THEN RAISE EXCEPTION 'C28'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','verify','permit-stale',6,1,3,t) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'C29'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','verify','permit-v3',6,2,3,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'C30'; END IF;
 IF cs_v013_credential_fixture.claim('permit-v3','demo-a','demo-a','verify',2,t+interval '16 seconds') IS DISTINCT FROM 'expired' THEN RAISE EXCEPTION 'C31'; END IF;
 IF cs_v013_credential_fixture.reserve('admin-demo','demo-b','derive','permit-b1',1,1,3,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'C32'; END IF;
 IF cs_v013_credential_fixture.claim('permit-b1','admin-demo','demo-b','derive',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'C33'; END IF;
 IF cs_v013_credential_fixture.finish('permit-b1','admin-demo','demo-b','derive',1,t,true,x,NULL) IS DISTINCT FROM 'invalid' THEN RAISE EXCEPTION 'C34'; END IF;
 IF cs_v013_credential_fixture.reserve('admin-demo','demo-b','derive','permit-b2',1,1,3,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'C35'; END IF;
 IF cs_v013_credential_fixture.claim('permit-b2','admin-demo','demo-b','derive',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'C36'; END IF;
 IF cs_v013_credential_fixture.finish('permit-b2','admin-demo','demo-b','derive',1,t,true,x,y) IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'C37'; END IF;
 IF cs_v013_credential_fixture.reserve('admin-demo','demo-b','derive','permit-back',2,2,1,t) IS DISTINCT FROM 'invalid' THEN RAISE EXCEPTION 'C38'; END IF;
 IF (SELECT count(*) FROM cs_v013_credential_fixture.credential)<>2 THEN RAISE EXCEPTION 'C39'; END IF; -- credential count
 IF NOT EXISTS(SELECT 1 FROM cs_v013_credential_fixture.credential WHERE staff_id='demo-a' AND revision=2 AND salt=y AND digest=x) THEN RAISE EXCEPTION 'C40'; END IF; -- replacement
 IF NOT EXISTS(SELECT 1 FROM cs_v013_credential_fixture.staff WHERE id='demo-a' AND enabled AND NOT pending AND credential_revision=2 AND epoch=6) THEN RAISE EXCEPTION 'C41'; END IF; -- staff state
 IF NOT EXISTS(SELECT 1 FROM cs_v013_credential_fixture.staff WHERE id='demo-b' AND NOT enabled AND NOT pending AND credential_revision=1) THEN RAISE EXCEPTION 'C42'; END IF; -- new account disabled
 IF EXISTS(SELECT 1 FROM cs_v013_credential_fixture.permit WHERE state IN ('reserved','claimed')) THEN RAISE EXCEPTION 'C43'; END IF; -- no active permits
 IF (SELECT count(*) FROM cs_v013_credential_fixture.permit WHERE bucket=2 AND staff_id='demo-a')<>3 THEN RAISE EXCEPTION 'C44'; END IF; -- quota retained
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v013_credential_fixture' AND c.relkind='r' AND c.relrowsecurity)<>6 THEN RAISE EXCEPTION 'C45'; END IF; -- RLS
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v013_credential_fixture' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'C46'; END IF; -- privileges
END $test$;
-- Cross-account quota and expired claimed worker regression (synthetic time).
INSERT INTO cs_v013_credential_fixture.staff(id,enabled,epoch,credential_revision,pending) VALUES('demo-c',true,1,1,false),('demo-d',true,1,1,false);
INSERT INTO cs_v013_credential_fixture.credential(staff_id,revision,algorithm,salt,digest) VALUES
('demo-c',1,'scrypt-v1',decode(repeat('33',32),'hex'),decode(repeat('44',32),'hex')),
('demo-d',1,'scrypt-v1',decode(repeat('55',32),'hex'),decode(repeat('66',32),'hex'));
DO $global$
DECLARE t timestamptz:='2030-01-01T00:03:00Z';
BEGIN
 IF cs_v013_credential_fixture.manage('admin-demo','demo-b',2,'enable') IS DISTINCT FROM 'saved' THEN RAISE EXCEPTION 'G01'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','verify','permit-g1',6,2,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G02'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g1','demo-a','demo-a','verify',2,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G03'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g1','demo-a','demo-a','verify',2,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G04'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','verify','permit-g2',6,2,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G05'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g2','demo-a','demo-a','verify',2,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G06'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g2','demo-a','demo-a','verify',2,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G07'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-a','demo-a','verify','permit-g3',6,2,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G08'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g3','demo-a','demo-a','verify',2,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G09'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g3','demo-a','demo-a','verify',2,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G10'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-b','demo-b','verify','permit-g4',3,1,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G11'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g4','demo-b','demo-b','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G12'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g4','demo-b','demo-b','verify',1,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G13'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-b','demo-b','verify','permit-g5',3,1,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G14'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g5','demo-b','demo-b','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G15'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g5','demo-b','demo-b','verify',1,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G16'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-b','demo-b','verify','permit-g6',3,1,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G17'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g6','demo-b','demo-b','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G18'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g6','demo-b','demo-b','verify',1,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G19'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-c','demo-c','verify','permit-g7',1,1,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G20'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g7','demo-c','demo-c','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G21'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g7','demo-c','demo-c','verify',1,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G22'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-c','demo-c','verify','permit-g8',1,1,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G23'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g8','demo-c','demo-c','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G24'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g8','demo-c','demo-c','verify',1,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G25'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-c','demo-c','verify','permit-g9',1,1,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G26'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g9','demo-c','demo-c','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G27'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g9','demo-c','demo-c','verify',1,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G28'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-d','demo-d','verify','permit-g10',1,1,4,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G29'; END IF;
 IF cs_v013_credential_fixture.claim('permit-g10','demo-d','demo-d','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G30'; END IF;
 IF cs_v013_credential_fixture.finish('permit-g10','demo-d','demo-d','verify',1,t,false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G31'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-d','demo-d','verify','permit-g11',1,1,4,t) IS DISTINCT FROM 'limited' THEN RAISE EXCEPTION 'G32'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-d','demo-d','verify','permit-late',1,1,5,t) IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G33'; END IF;
 IF cs_v013_credential_fixture.claim('permit-late','demo-d','demo-d','verify',1,t) IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G34'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-c','demo-c','verify','permit-after',1,1,6,t+interval '1 minute') IS DISTINCT FROM 'busy' THEN RAISE EXCEPTION 'G35'; END IF;
 IF cs_v013_credential_fixture.finish('permit-late','demo-d','demo-d','verify',1,t+interval '11 seconds',true,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G36'; END IF;
 IF cs_v013_credential_fixture.reserve('demo-c','demo-c','verify','permit-after',1,1,6,t+interval '1 minute') IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'G37'; END IF;
 IF cs_v013_credential_fixture.claim('permit-after','demo-c','demo-c','verify',1,t+interval '1 minute') IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'G38'; END IF;
 IF cs_v013_credential_fixture.finish('permit-after','demo-c','demo-c','verify',1,t+interval '1 minute',false,NULL,NULL) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'G39'; END IF;
 IF (SELECT count(*) FROM cs_v013_credential_fixture.permit WHERE bucket=4)<>10 THEN RAISE EXCEPTION 'G40'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v013_credential_fixture.permit WHERE state IN ('reserved','claimed')) THEN RAISE EXCEPTION 'G41'; END IF;
 IF (SELECT count(*) FROM cs_v013_credential_fixture.permit WHERE bucket=4 AND state='aborted')<>10 THEN RAISE EXCEPTION 'G42'; END IF;
END $global$;
ROLLBACK;
SELECT to_regnamespace('cs_v013_credential_fixture') IS NULL AS fixture_schema_removed;
