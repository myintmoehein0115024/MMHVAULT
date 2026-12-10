-- V0.4.3: isolated synthetic MFA challenge admission, never a migration.
-- No real passwords, OTPs, provider calls, members or live endpoints.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v043_fixture;
REVOKE ALL ON SCHEMA cs_v043_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v043_fixture.staff(id text PRIMARY KEY,enabled boolean NOT NULL,epoch integer NOT NULL CHECK(epoch>0),revision integer NOT NULL CHECK(revision>0),reset_pending boolean NOT NULL DEFAULT false);
CREATE TABLE cs_v043_fixture.challenge(digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),staff_id text NOT NULL REFERENCES cs_v043_fixture.staff,epoch integer NOT NULL,revision integer NOT NULL,ip_key bytea NOT NULL CHECK(octet_length(ip_key)=32),expires timestamptz NOT NULL,attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),consumed boolean NOT NULL DEFAULT false,attempt_nonce bytea CHECK(attempt_nonce IS NULL OR octet_length(attempt_nonce)=32),used_nonces bytea[] NOT NULL DEFAULT ARRAY[]::bytea[] CHECK(cardinality(used_nonces)<=3));
CREATE TABLE cs_v043_fixture.session(digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),staff_id text NOT NULL REFERENCES cs_v043_fixture.staff,epoch integer NOT NULL,revision integer NOT NULL,expires timestamptz NOT NULL,revoked boolean NOT NULL DEFAULT false);
ALTER TABLE cs_v043_fixture.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v043_fixture.challenge ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v043_fixture.session ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v043_fixture FROM PUBLIC,anon,authenticated,service_role;
-- Only a future trusted service may supply password verification proof, keyed IP digest,
-- and random challenge/session digests. This fixture deliberately uses synthetic inputs.
CREATE FUNCTION cs_v043_fixture.issue(p_staff text,p_epoch integer,p_revision integer,p_password_verified boolean,p_digest bytea,p_ip bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v043_fixture.staff%ROWTYPE;
BEGIN
 IF p_password_verified IS DISTINCT FROM true OR p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL OR octet_length(p_ip)<>32 THEN RETURN false; END IF;
 SELECT * INTO a FROM cs_v043_fixture.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR NOT a.enabled OR a.reset_pending OR a.epoch IS DISTINCT FROM p_epoch OR a.revision IS DISTINCT FROM p_revision THEN RETURN false; END IF;
 -- A new challenge invalidates previous outstanding challenges for this staff identity.
 IF EXISTS(SELECT 1 FROM cs_v043_fixture.challenge WHERE digest=p_digest) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM cs_v043_fixture.session WHERE digest=p_digest) THEN RETURN false; END IF;
 UPDATE cs_v043_fixture.challenge SET consumed=true,attempt_nonce=NULL WHERE staff_id=a.id AND NOT consumed;
 INSERT INTO cs_v043_fixture.challenge(digest,staff_id,epoch,revision,ip_key,expires) VALUES(p_digest,a.id,a.epoch,a.revision,p_ip,clock_timestamp()+interval '5 minutes');
 RETURN true;
END $$;
-- Reserve before external MFA verification. Only one outstanding attempt per challenge.
-- No retry of an uncertain attempt; adapter must abandon the challenge on uncertain outcome.
CREATE FUNCTION cs_v043_fixture.reserve_attempt(p_digest bytea,p_ip bytea,p_nonce bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text;a cs_v043_fixture.staff%ROWTYPE;c cs_v043_fixture.challenge%ROWTYPE;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL OR octet_length(p_ip)<>32 OR p_nonce IS NULL OR octet_length(p_nonce)<>32 THEN RETURN false; END IF;
 SELECT staff_id INTO aid FROM cs_v043_fixture.challenge WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO a FROM cs_v043_fixture.staff WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR NOT a.enabled OR a.reset_pending THEN RETURN false; END IF;
 SELECT * INTO c FROM cs_v043_fixture.challenge WHERE digest=p_digest AND staff_id=a.id FOR UPDATE;
 IF NOT FOUND OR c.consumed OR c.attempt_nonce IS NOT NULL OR c.attempts>=3 OR p_nonce=ANY(c.used_nonces) OR c.expires<=clock_timestamp() OR c.ip_key<>p_ip OR c.epoch<>a.epoch OR c.revision<>a.revision THEN RETURN false; END IF;
 UPDATE cs_v043_fixture.challenge SET attempts=attempts+1,attempt_nonce=p_nonce,used_nonces=array_append(used_nonces,p_nonce) WHERE digest=p_digest;
 RETURN true;
END $$;
-- The MFA result is synthetic; live provider proof and authenticator replay controls are unresolved.
CREATE FUNCTION cs_v043_fixture.finish(p_digest bytea,p_ip bytea,p_nonce bytea,p_mfa_verified boolean,p_session bytea)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text;a cs_v043_fixture.staff%ROWTYPE;c cs_v043_fixture.challenge%ROWTYPE;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL OR octet_length(p_ip)<>32 OR p_nonce IS NULL OR octet_length(p_nonce)<>32 THEN RETURN 'denied'; END IF;
 SELECT staff_id INTO aid FROM cs_v043_fixture.challenge WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO a FROM cs_v043_fixture.staff WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR NOT a.enabled OR a.reset_pending THEN RETURN 'denied'; END IF;
 SELECT * INTO c FROM cs_v043_fixture.challenge WHERE digest=p_digest AND staff_id=a.id FOR UPDATE;
 IF NOT FOUND OR c.consumed OR c.attempt_nonce IS DISTINCT FROM p_nonce OR c.expires<=clock_timestamp() OR c.ip_key<>p_ip OR c.epoch<>a.epoch OR c.revision<>a.revision THEN RETURN 'denied'; END IF;
 IF p_mfa_verified IS DISTINCT FROM true THEN
  UPDATE cs_v043_fixture.challenge SET attempt_nonce=NULL,consumed=(attempts>=3) WHERE digest=p_digest;
  RETURN 'denied';
 END IF;
 -- Consume proof even if session admission fails. All writes share this transaction.
 UPDATE cs_v043_fixture.challenge SET consumed=true,attempt_nonce=NULL WHERE digest=p_digest;
 IF p_session IS NULL OR octet_length(p_session)<>32 OR EXISTS(SELECT 1 FROM cs_v043_fixture.challenge WHERE digest=p_session) THEN RETURN 'denied'; END IF;
 IF (SELECT count(*) FROM cs_v043_fixture.session WHERE staff_id=a.id AND NOT revoked AND expires>clock_timestamp() AND epoch=a.epoch AND revision=a.revision)>=3 THEN RETURN 'denied'; END IF;
 INSERT INTO cs_v043_fixture.session(digest,staff_id,epoch,revision,expires) VALUES(p_session,a.id,a.epoch,a.revision,clock_timestamp()+interval '1 hour') ON CONFLICT(digest) DO NOTHING;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 RETURN 'admitted';
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v043_fixture FROM PUBLIC,anon,authenticated,service_role;
DO $test$
DECLARE x bytea:=sha256(convert_to('fixture-x','UTF8')); y bytea:=sha256(convert_to('fixture-y','UTF8')); z bytea:=sha256(convert_to('fixture-z','UTF8')); w bytea:=sha256(convert_to('fixture-w','UTF8')); i bytea:=sha256(convert_to('fixture-ip-a','UTF8')); j bytea:=sha256(convert_to('fixture-ip-b','UTF8')); n bytea:=sha256(convert_to('fixture-attempt-a','UTF8')); m bytea:=sha256(convert_to('fixture-attempt-b','UTF8')); s bytea:=sha256(convert_to('fixture-session-a','UTF8')); o bytea:=sha256(convert_to('fixture-attempt-c','UTF8'));
BEGIN
 INSERT INTO cs_v043_fixture.staff VALUES('s1',true,1,1,false),('s2',true,1,1,false);
 IF cs_v043_fixture.issue('s1',1,1,false,x,i) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T01'; END IF;
 IF cs_v043_fixture.issue('s1',0,1,true,x,i) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T02'; END IF;
 IF cs_v043_fixture.issue('s1',1,0,true,x,i) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T03'; END IF;
 IF cs_v043_fixture.issue('s1',1,1,true,NULL,i) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T04'; END IF;
 IF cs_v043_fixture.issue('s1',1,1,true,x,i) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T05'; END IF;
 IF cs_v043_fixture.issue('s2',1,1,true,x,j) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T06'; END IF;
 IF cs_v043_fixture.reserve_attempt(x,j,n) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T07'; END IF;
 IF cs_v043_fixture.finish(x,i,n,true,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T08'; END IF;
 IF cs_v043_fixture.reserve_attempt(x,i,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T09'; END IF;
 IF cs_v043_fixture.reserve_attempt(x,i,m) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T10'; END IF;
 IF cs_v043_fixture.finish(x,i,m,true,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T11'; END IF;
 IF cs_v043_fixture.finish(x,i,n,false,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T12'; END IF;
 IF (SELECT attempts FROM cs_v043_fixture.challenge WHERE digest=x)<>1 THEN RAISE EXCEPTION 'T13'; END IF;
 IF cs_v043_fixture.reserve_attempt(x,i,m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T14'; END IF;
 IF cs_v043_fixture.finish(x,i,m,false,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T15'; END IF;
 IF cs_v043_fixture.reserve_attempt(x,i,n) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T34'; END IF;
 IF cs_v043_fixture.reserve_attempt(x,i,o) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T16'; END IF;
 IF cs_v043_fixture.finish(x,i,n,true,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T35'; END IF;
 IF cs_v043_fixture.finish(x,i,o,NULL,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T17'; END IF;
 IF cs_v043_fixture.reserve_attempt(x,i,m) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T18'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v043_fixture.session) THEN RAISE EXCEPTION 'T19'; END IF;
 IF cs_v043_fixture.issue('s1',1,1,true,y,i) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T20'; END IF;
 IF cs_v043_fixture.reserve_attempt(y,i,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T21'; END IF;
 UPDATE cs_v043_fixture.staff SET reset_pending=true,epoch=2 WHERE id='s1';
 IF cs_v043_fixture.finish(y,i,n,true,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T22'; END IF;
 UPDATE cs_v043_fixture.staff SET reset_pending=false,revision=2,epoch=3 WHERE id='s1';
 IF cs_v043_fixture.issue('s1',3,2,true,z,i) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T23'; END IF;
 IF cs_v043_fixture.reserve_attempt(y,i,m) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T24'; END IF;
 IF cs_v043_fixture.reserve_attempt(z,i,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T25'; END IF;
 IF cs_v043_fixture.finish(z,i,n,true,s) IS DISTINCT FROM 'admitted' THEN RAISE EXCEPTION 'T26'; END IF;
 IF cs_v043_fixture.finish(z,i,n,true,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T27'; END IF;
 IF (SELECT count(*) FROM cs_v043_fixture.session)<>1 THEN RAISE EXCEPTION 'T28'; END IF;
 IF cs_v043_fixture.issue('s2',1,1,true,w,j) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T29'; END IF;
 UPDATE cs_v043_fixture.challenge SET expires=clock_timestamp()-interval '1 second' WHERE digest=w;
 IF cs_v043_fixture.reserve_attempt(w,j,n) IS DISTINCT FROM false THEN RAISE EXCEPTION 'T30'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='cs_v043_fixture' AND c.relkind='r' AND c.relrowsecurity)<>3 THEN RAISE EXCEPTION 'T31'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='cs_v043_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T32'; END IF;
 IF has_schema_privilege('anon','cs_v043_fixture','USAGE') OR has_schema_privilege('authenticated','cs_v043_fixture','USAGE') OR has_schema_privilege('service_role','cs_v043_fixture','USAGE') THEN RAISE EXCEPTION 'T33'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='cs_v043_fixture' AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'T36'; END IF;
END $test$;
ROLLBACK;
SELECT to_regnamespace('cs_v043_fixture') IS NULL AS fixture_schema_removed;
