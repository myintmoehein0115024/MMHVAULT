-- V0.4.4: isolated synthetic admin lifecycle and admission boundaries, never a migration.
-- No real passwords, OTPs, provider calls, members or live endpoints.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v044_fixture;
REVOKE ALL ON SCHEMA cs_v044_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v044_fixture.staff(id text PRIMARY KEY,enabled boolean NOT NULL,epoch integer NOT NULL CHECK(epoch>0),revision integer NOT NULL CHECK(revision>0),reset_pending boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v044_fixture.challenge(digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),staff_id text NOT NULL REFERENCES cs_v044_fixture.staff,epoch integer NOT NULL,revision integer NOT NULL,ip_key bytea NOT NULL CHECK(octet_length(ip_key)=32),expires timestamptz NOT NULL,attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),consumed boolean NOT NULL DEFAULT false,attempt_nonce bytea CHECK(attempt_nonce IS NULL OR octet_length(attempt_nonce)=32),used_nonces bytea[] NOT NULL DEFAULT ARRAY[]::bytea[] CHECK(cardinality(used_nonces)<=3));
CREATE TABLE cs_v044_fixture.session(digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),staff_id text NOT NULL REFERENCES cs_v044_fixture.staff,epoch integer NOT NULL,revision integer NOT NULL,expires timestamptz NOT NULL,revoked boolean NOT NULL DEFAULT false);
ALTER TABLE cs_v044_fixture.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v044_fixture.challenge ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v044_fixture.session ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v044_fixture FROM PUBLIC,anon,authenticated,service_role;
-- Only a future trusted service may supply password verification proof, keyed IP digest,
-- and random challenge/session digests. This fixture deliberately uses synthetic inputs.
CREATE FUNCTION cs_v044_fixture.issue(p_staff text,p_epoch integer,p_revision integer,p_password_verified boolean,p_digest bytea,p_ip bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v044_fixture.staff%ROWTYPE;
BEGIN
 IF p_password_verified IS DISTINCT FROM true OR p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL OR octet_length(p_ip)<>32 THEN RETURN false; END IF;
 SELECT * INTO a FROM cs_v044_fixture.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR NOT a.enabled OR a.reset_pending OR a.epoch IS DISTINCT FROM p_epoch OR a.revision IS DISTINCT FROM p_revision THEN RETURN false; END IF;
 -- A new challenge invalidates previous outstanding challenges for this staff identity.
 IF EXISTS(SELECT 1 FROM cs_v044_fixture.challenge WHERE digest=p_digest) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM cs_v044_fixture.session WHERE digest=p_digest) THEN RETURN false; END IF;
 UPDATE cs_v044_fixture.challenge SET consumed=true,attempt_nonce=NULL WHERE staff_id=a.id AND NOT consumed;
 INSERT INTO cs_v044_fixture.challenge(digest,staff_id,epoch,revision,ip_key,expires) VALUES(p_digest,a.id,a.epoch,a.revision,p_ip,clock_timestamp()+interval '5 minutes');
 RETURN true;
END $$;
-- Reserve before external MFA verification. Only one outstanding attempt per challenge.
-- No retry of an uncertain attempt; adapter must abandon the challenge on uncertain outcome.
CREATE FUNCTION cs_v044_fixture.reserve_attempt(p_digest bytea,p_ip bytea,p_nonce bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text;a cs_v044_fixture.staff%ROWTYPE;c cs_v044_fixture.challenge%ROWTYPE;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL OR octet_length(p_ip)<>32 OR p_nonce IS NULL OR octet_length(p_nonce)<>32 THEN RETURN false; END IF;
 SELECT staff_id INTO aid FROM cs_v044_fixture.challenge WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO a FROM cs_v044_fixture.staff WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR NOT a.enabled OR a.reset_pending THEN RETURN false; END IF;
 SELECT * INTO c FROM cs_v044_fixture.challenge WHERE digest=p_digest AND staff_id=a.id FOR UPDATE;
 IF NOT FOUND OR c.consumed OR c.attempt_nonce IS NOT NULL OR c.attempts>=3 OR p_nonce=ANY(c.used_nonces) OR c.expires<=clock_timestamp() OR c.ip_key<>p_ip OR c.epoch<>a.epoch OR c.revision<>a.revision THEN RETURN false; END IF;
 UPDATE cs_v044_fixture.challenge SET attempts=attempts+1,attempt_nonce=p_nonce,used_nonces=array_append(used_nonces,p_nonce) WHERE digest=p_digest;
 RETURN true;
END $$;
-- The MFA result is synthetic; live provider proof and authenticator replay controls are unresolved.
CREATE FUNCTION cs_v044_fixture.finish(p_digest bytea,p_ip bytea,p_nonce bytea,p_mfa_verified boolean,p_session bytea)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text;a cs_v044_fixture.staff%ROWTYPE;c cs_v044_fixture.challenge%ROWTYPE;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL OR octet_length(p_ip)<>32 OR p_nonce IS NULL OR octet_length(p_nonce)<>32 THEN RETURN 'denied'; END IF;
 SELECT staff_id INTO aid FROM cs_v044_fixture.challenge WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO a FROM cs_v044_fixture.staff WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR NOT a.enabled OR a.reset_pending THEN RETURN 'denied'; END IF;
 SELECT * INTO c FROM cs_v044_fixture.challenge WHERE digest=p_digest AND staff_id=a.id FOR UPDATE;
 IF NOT FOUND OR c.consumed OR c.attempt_nonce IS DISTINCT FROM p_nonce OR c.expires<=clock_timestamp() OR c.ip_key<>p_ip OR c.epoch<>a.epoch OR c.revision<>a.revision THEN RETURN 'denied'; END IF;
 IF p_mfa_verified IS DISTINCT FROM true THEN
  UPDATE cs_v044_fixture.challenge SET attempt_nonce=NULL,consumed=(attempts>=3) WHERE digest=p_digest;
  RETURN 'denied';
 END IF;
 -- Consume proof even if session admission fails. All writes share this transaction.
 UPDATE cs_v044_fixture.challenge SET consumed=true,attempt_nonce=NULL WHERE digest=p_digest;
 IF p_session IS NULL OR octet_length(p_session)<>32 OR EXISTS(SELECT 1 FROM cs_v044_fixture.challenge WHERE digest=p_session) THEN RETURN 'denied'; END IF;
 IF (SELECT count(*) FROM cs_v044_fixture.session WHERE staff_id=a.id AND NOT revoked AND expires>clock_timestamp() AND epoch=a.epoch AND revision=a.revision)>=3 THEN RETURN 'denied'; END IF;
 INSERT INTO cs_v044_fixture.session(digest,staff_id,epoch,revision,expires) VALUES(p_session,a.id,a.epoch,a.revision,clock_timestamp()+interval '1 hour') ON CONFLICT(digest) DO NOTHING;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 RETURN 'admitted';
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v044_fixture FROM PUBLIC,anon,authenticated,service_role;

-- Synthetic verified admin context; no actual admin role or authentication changes.
CREATE TABLE cs_v044_fixture.admin_actor(id text PRIMARY KEY,enabled boolean NOT NULL,aal integer NOT NULL);
CREATE TABLE cs_v044_fixture.receipt(admin_id text NOT NULL REFERENCES cs_v044_fixture.admin_actor,op text NOT NULL,staff_id text NOT NULL,action text NOT NULL,expected_epoch integer NOT NULL,PRIMARY KEY(admin_id,op));
ALTER TABLE cs_v044_fixture.admin_actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v044_fixture.receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v044_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v044_fixture.manage(p_admin text,p_staff text,p_epoch integer,p_action text,p_op text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v044_fixture.staff%ROWTYPE;r cs_v044_fixture.receipt%ROWTYPE;
BEGIN
 IF p_staff IS NULL OR p_staff !~ '^[a-z0-9_-]{1,32}$' OR p_op IS NULL OR p_op !~ '^[a-z0-9_-]{1,64}$' OR p_epoch IS NULL OR p_action IS NULL OR p_action NOT IN ('create','disable','enable','begin_reset','complete_reset','revoke') THEN RETURN 'denied'; END IF;
 PERFORM 1 FROM cs_v044_fixture.admin_actor WHERE id=p_admin AND enabled AND aal=2 FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO r FROM cs_v044_fixture.receipt WHERE admin_id=p_admin AND op=p_op;
 IF FOUND THEN
  IF r.staff_id=p_staff AND r.action=p_action AND r.expected_epoch=p_epoch THEN RETURN 'duplicate'; END IF;
  RETURN 'conflict';
 END IF;
 IF p_action='create' THEN
  IF p_epoch<>0 THEN RETURN 'conflict'; END IF;
  INSERT INTO cs_v044_fixture.staff(id,enabled,epoch,revision,reset_pending) VALUES(p_staff,false,1,1,true) ON CONFLICT(id) DO NOTHING;
  IF NOT FOUND THEN RETURN 'conflict'; END IF;
 ELSE
  SELECT * INTO a FROM cs_v044_fixture.staff WHERE id=p_staff FOR UPDATE;
  IF NOT FOUND OR a.epoch<>p_epoch THEN RETURN 'conflict'; END IF;
  IF p_action='begin_reset' AND NOT a.reset_pending THEN
   UPDATE cs_v044_fixture.staff SET reset_pending=true,epoch=epoch+1 WHERE id=a.id;
  ELSIF p_action='complete_reset' AND a.reset_pending THEN
   UPDATE cs_v044_fixture.staff SET reset_pending=false,revision=revision+1,epoch=epoch+1 WHERE id=a.id;
  ELSIF p_action='disable' AND a.enabled THEN
   UPDATE cs_v044_fixture.staff SET enabled=false,epoch=epoch+1 WHERE id=a.id;
  ELSIF p_action='enable' AND NOT a.enabled AND NOT a.reset_pending THEN
   UPDATE cs_v044_fixture.staff SET enabled=true,epoch=epoch+1 WHERE id=a.id;
  ELSIF p_action='revoke' THEN
   UPDATE cs_v044_fixture.staff SET epoch=epoch+1 WHERE id=a.id;
  ELSE RETURN 'conflict'; END IF;
  UPDATE cs_v044_fixture.challenge SET consumed=true,attempt_nonce=NULL WHERE staff_id=a.id AND NOT consumed;
  UPDATE cs_v044_fixture.session SET revoked=true WHERE staff_id=a.id AND NOT revoked;
 END IF;
 INSERT INTO cs_v044_fixture.receipt VALUES(p_admin,p_op,p_staff,p_action,p_epoch);
 RETURN 'applied';
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v044_fixture FROM PUBLIC,anon,authenticated,service_role;
DO $test$
DECLARE ip bytea:=sha256(convert_to('fixture-ip','UTF8')); n bytea:=sha256(convert_to('fixture-n','UTF8')); c bytea; s bytea; k integer;
BEGIN
 INSERT INTO cs_v044_fixture.admin_actor VALUES ('adm',true,2),('low',true,1),('off',false,2);
 IF cs_v044_fixture.manage('low','s1',0,'create','c1') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T01'; END IF;
 IF cs_v044_fixture.manage('off','s1',0,'create','c1') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T02'; END IF;
 IF cs_v044_fixture.manage('adm','s1',0,'create','c1') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T03'; END IF;
 IF cs_v044_fixture.manage('adm','s1',0,'create','c1') IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'T04'; END IF;
 IF cs_v044_fixture.manage('adm','s2',0,'create','c1') IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'T05'; END IF;
 IF cs_v044_fixture.manage('adm','s1',0,'create','c2') IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'T06'; END IF;
 IF cs_v044_fixture.manage('adm','s1',1,'enable','e0') IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'T07'; END IF;
 IF cs_v044_fixture.manage('adm','s1',1,'complete_reset','r1') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T08'; END IF;
 IF cs_v044_fixture.manage('adm','s1',2,'enable','e1') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T09'; END IF;
 -- Sequential admissions test lock-guarded capacity, not actual parallel transactions.
 FOR k IN 1..3 LOOP
  c:=sha256(convert_to('fixture-cap-challenge-'||k,'UTF8'));s:=sha256(convert_to('fixture-cap-session-'||k,'UTF8'));
  IF cs_v044_fixture.issue('s1',3,2,true,c,ip) IS DISTINCT FROM true OR cs_v044_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true OR cs_v044_fixture.finish(c,ip,n,true,s) IS DISTINCT FROM 'admitted' THEN RAISE EXCEPTION 'T10'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM cs_v044_fixture.session WHERE staff_id='s1' AND NOT revoked)<>3 THEN RAISE EXCEPTION 'T11'; END IF;
 c:=sha256(convert_to('fixture-cap-challenge-4','UTF8'));s:=sha256(convert_to('fixture-cap-session-4','UTF8'));
 IF cs_v044_fixture.issue('s1',3,2,true,c,ip) IS DISTINCT FROM true OR cs_v044_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true OR cs_v044_fixture.finish(c,ip,n,true,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T12'; END IF;
 IF NOT (SELECT consumed FROM cs_v044_fixture.challenge WHERE digest=c) OR EXISTS(SELECT 1 FROM cs_v044_fixture.session WHERE digest=s) THEN RAISE EXCEPTION 'T13'; END IF;
 UPDATE cs_v044_fixture.session SET expires=clock_timestamp()-interval '1 second' WHERE digest=sha256(convert_to('fixture-cap-session-1','UTF8'));
 c:=sha256(convert_to('fixture-cap-challenge-5','UTF8'));
 IF cs_v044_fixture.issue('s1',3,2,true,c,ip) IS DISTINCT FROM true OR cs_v044_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true OR cs_v044_fixture.finish(c,ip,n,true,s) IS DISTINCT FROM 'admitted' THEN RAISE EXCEPTION 'T14'; END IF;
 INSERT INTO cs_v044_fixture.staff VALUES('s2',true,1,1,false);
 INSERT INTO cs_v044_fixture.session VALUES(sha256(convert_to('fixture-other-session','UTF8')),'s2',1,1,clock_timestamp()+interval '1 hour',false);
 c:=sha256(convert_to('fixture-before-reset','UTF8'));
 IF cs_v044_fixture.issue('s1',3,2,true,c,ip) IS DISTINCT FROM true OR cs_v044_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T15'; END IF;
 IF cs_v044_fixture.manage('adm','s1',3,'begin_reset','r2') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T16'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v044_fixture.session WHERE staff_id='s1' AND NOT revoked) THEN RAISE EXCEPTION 'T17'; END IF;
 IF cs_v044_fixture.finish(c,ip,n,true,sha256(convert_to('fixture-late','UTF8'))) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T18'; END IF;
 IF cs_v044_fixture.manage('adm','s1',3,'complete_reset','r3') IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'T19'; END IF;
 IF cs_v044_fixture.manage('adm','s1',4,'complete_reset','r3') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T20'; END IF;
 IF cs_v044_fixture.manage('adm','s1',5,'disable','d1') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T21'; END IF;
 IF cs_v044_fixture.issue('s1',6,3,true,sha256(convert_to('fixture-disabled','UTF8')),ip) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T22'; END IF;
 IF cs_v044_fixture.manage('adm','s1',6,'enable','e2') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T23'; END IF;
 IF cs_v044_fixture.manage('adm','s1',7,'revoke','v1') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T24'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v044_fixture.session WHERE staff_id='s2' AND NOT revoked) THEN RAISE EXCEPTION 'T25'; END IF;
 BEGIN
  IF cs_v044_fixture.manage('adm','s2',1,'disable','rollback') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'fixture setup'; END IF;
  RAISE EXCEPTION USING ERRCODE='P0440',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'P0440' THEN NULL;
 END;
 IF NOT EXISTS(SELECT 1 FROM cs_v044_fixture.staff WHERE id='s2' AND enabled AND epoch=1) OR NOT EXISTS(SELECT 1 FROM cs_v044_fixture.session WHERE staff_id='s2' AND NOT revoked) OR EXISTS(SELECT 1 FROM cs_v044_fixture.receipt WHERE op='rollback') THEN RAISE EXCEPTION 'T26'; END IF;
 IF (SELECT count(*) FROM pg_class c1 JOIN pg_namespace ns ON ns.oid=c1.relnamespace WHERE ns.nspname='cs_v044_fixture' AND c1.relkind='r' AND c1.relrowsecurity)<>5 THEN RAISE EXCEPTION 'T27'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='cs_v044_fixture' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'T28'; END IF;
END $test$;
ROLLBACK;
SELECT to_regnamespace('cs_v044_fixture') IS NULL AS fixture_schema_removed;
