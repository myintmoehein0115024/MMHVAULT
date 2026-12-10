-- V0.5.6: isolated synthetic factor-step and session-admission transaction; never a migration.
-- No real passwords, OTPs, provider calls, members or live endpoints.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v056_fixture;
REVOKE ALL ON SCHEMA cs_v056_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v056_fixture.staff(id text PRIMARY KEY,enabled boolean NOT NULL,epoch integer NOT NULL CHECK(epoch>0),revision integer NOT NULL CHECK(revision>0),reset_pending boolean NOT NULL DEFAULT false,factor_revision integer NOT NULL DEFAULT 1 CHECK(factor_revision>0),last_step bigint NOT NULL DEFAULT -1 CHECK(last_step>=-1));
CREATE TABLE cs_v056_fixture.challenge(digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),staff_id text NOT NULL REFERENCES cs_v056_fixture.staff,epoch integer NOT NULL,revision integer NOT NULL,factor_revision integer NOT NULL CHECK(factor_revision>0),ip_key bytea NOT NULL CHECK(octet_length(ip_key)=32),expires timestamptz NOT NULL,attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),consumed boolean NOT NULL DEFAULT false,attempt_nonce bytea CHECK(attempt_nonce IS NULL OR octet_length(attempt_nonce)=32),used_nonces bytea[] NOT NULL DEFAULT ARRAY[]::bytea[] CHECK(cardinality(used_nonces)<=3));
CREATE TABLE cs_v056_fixture.session(digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),staff_id text NOT NULL REFERENCES cs_v056_fixture.staff,epoch integer NOT NULL,revision integer NOT NULL,expires timestamptz NOT NULL,revoked boolean NOT NULL DEFAULT false);
ALTER TABLE cs_v056_fixture.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v056_fixture.challenge ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v056_fixture.session ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v056_fixture FROM PUBLIC,anon,authenticated,service_role;
-- Only a future trusted service may supply password verification proof, keyed IP digest,
-- and random challenge/session digests. This fixture deliberately uses synthetic inputs.
CREATE FUNCTION cs_v056_fixture.issue(p_staff text,p_epoch integer,p_revision integer,p_password_verified boolean,p_digest bytea,p_ip bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v056_fixture.staff%ROWTYPE;
BEGIN
 IF p_password_verified IS DISTINCT FROM true OR p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL OR octet_length(p_ip)<>32 THEN RETURN false; END IF;
 SELECT * INTO a FROM cs_v056_fixture.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR NOT a.enabled OR a.reset_pending OR a.epoch IS DISTINCT FROM p_epoch OR a.revision IS DISTINCT FROM p_revision THEN RETURN false; END IF;
 -- A new challenge invalidates previous outstanding challenges for this staff identity.
 IF EXISTS(SELECT 1 FROM cs_v056_fixture.challenge WHERE digest=p_digest) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM cs_v056_fixture.session WHERE digest=p_digest) THEN RETURN false; END IF;
 UPDATE cs_v056_fixture.challenge SET consumed=true,attempt_nonce=NULL WHERE staff_id=a.id AND NOT consumed;
 INSERT INTO cs_v056_fixture.challenge(digest,staff_id,epoch,revision,factor_revision,ip_key,expires) VALUES(p_digest,a.id,a.epoch,a.revision,a.factor_revision,p_ip,clock_timestamp()+interval '5 minutes');
 RETURN true;
END $$;
-- Reserve before external MFA verification. Only one outstanding attempt per challenge.
-- No retry of an uncertain attempt; adapter must abandon the challenge on uncertain outcome.
CREATE FUNCTION cs_v056_fixture.reserve_attempt(p_digest bytea,p_ip bytea,p_nonce bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text;a cs_v056_fixture.staff%ROWTYPE;c cs_v056_fixture.challenge%ROWTYPE;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL OR octet_length(p_ip)<>32 OR p_nonce IS NULL OR octet_length(p_nonce)<>32 THEN RETURN false; END IF;
 SELECT staff_id INTO aid FROM cs_v056_fixture.challenge WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO a FROM cs_v056_fixture.staff WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR NOT a.enabled OR a.reset_pending THEN RETURN false; END IF;
 SELECT * INTO c FROM cs_v056_fixture.challenge WHERE digest=p_digest AND staff_id=a.id FOR UPDATE;
 IF NOT FOUND OR c.consumed OR c.attempt_nonce IS NOT NULL OR c.attempts>=3 OR p_nonce=ANY(c.used_nonces) OR c.expires<=clock_timestamp() OR c.ip_key<>p_ip OR c.epoch<>a.epoch OR c.revision<>a.revision OR c.factor_revision<>a.factor_revision THEN RETURN false; END IF;
 UPDATE cs_v056_fixture.challenge SET attempts=attempts+1,attempt_nonce=p_nonce,used_nonces=array_append(used_nonces,p_nonce) WHERE digest=p_digest;
 RETURN true;
END $$;
-- Synthetic verification only. Fixed test reference step 1000, not trusted production time.
-- Actual authenticator proof, enrollment, server clock, and live service remain unimplemented.
CREATE FUNCTION cs_v056_fixture.finish(p_digest bytea,p_ip bytea,p_nonce bytea,p_mfa_verified boolean,p_factor_revision integer,p_step bigint,p_session bytea)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE aid text;a cs_v056_fixture.staff%ROWTYPE;c cs_v056_fixture.challenge%ROWTYPE;
BEGIN
 IF p_digest IS NULL OR octet_length(p_digest)<>32 OR p_ip IS NULL OR octet_length(p_ip)<>32 OR p_nonce IS NULL OR octet_length(p_nonce)<>32 THEN RETURN 'denied'; END IF;
 SELECT staff_id INTO aid FROM cs_v056_fixture.challenge WHERE digest=p_digest;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO a FROM cs_v056_fixture.staff WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR NOT a.enabled OR a.reset_pending THEN RETURN 'denied'; END IF;
 SELECT * INTO c FROM cs_v056_fixture.challenge WHERE digest=p_digest AND staff_id=a.id FOR UPDATE;
 IF NOT FOUND OR c.consumed OR c.attempt_nonce IS DISTINCT FROM p_nonce OR c.expires<=clock_timestamp() OR c.ip_key<>p_ip OR c.epoch<>a.epoch OR c.revision<>a.revision OR c.factor_revision<>a.factor_revision THEN RETURN 'denied'; END IF;
 IF p_mfa_verified IS DISTINCT FROM true THEN
  UPDATE cs_v056_fixture.challenge SET attempt_nonce=NULL,consumed=(attempts>=3) WHERE digest=p_digest;
  RETURN 'denied';
 END IF;
 -- Consume verified challenge even when a stale step or capacity denial follows.
 UPDATE cs_v056_fixture.challenge SET consumed=true,attempt_nonce=NULL WHERE digest=p_digest;
 IF p_factor_revision IS DISTINCT FROM a.factor_revision OR p_step IS NULL OR p_step NOT BETWEEN 999 AND 1001 OR p_step<=a.last_step THEN RETURN 'denied'; END IF;
 -- Accept each factor step at most once, even if capacity or digest prevents session admission.
 -- Actor lock serializes step consumption and session insertion. Real crypto proof required outside fixture.
 UPDATE cs_v056_fixture.staff SET last_step=p_step WHERE id=a.id;
 IF p_session IS NULL OR octet_length(p_session)<>32 OR EXISTS(SELECT 1 FROM cs_v056_fixture.challenge WHERE digest=p_session) THEN RETURN 'denied'; END IF;
 IF (SELECT count(*) FROM cs_v056_fixture.session WHERE staff_id=a.id AND NOT revoked AND expires>clock_timestamp() AND epoch=a.epoch AND revision=a.revision)>=3 THEN RETURN 'denied'; END IF;
 INSERT INTO cs_v056_fixture.session(digest,staff_id,epoch,revision,expires) VALUES(p_session,a.id,a.epoch,a.revision,clock_timestamp()+interval '1 hour') ON CONFLICT(digest) DO NOTHING;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 RETURN 'admitted';
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v056_fixture FROM PUBLIC,anon,authenticated,service_role;

-- Synthetic verified admin context; no actual admin role or authentication changes.
CREATE TABLE cs_v056_fixture.admin_actor(id text PRIMARY KEY,enabled boolean NOT NULL,aal integer NOT NULL);
CREATE TABLE cs_v056_fixture.receipt(admin_id text NOT NULL REFERENCES cs_v056_fixture.admin_actor,op text NOT NULL,staff_id text NOT NULL,action text NOT NULL,expected_epoch integer NOT NULL,PRIMARY KEY(admin_id,op));
ALTER TABLE cs_v056_fixture.admin_actor ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v056_fixture.receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v056_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v056_fixture.manage(p_admin text,p_staff text,p_epoch integer,p_action text,p_op text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v056_fixture.staff%ROWTYPE;r cs_v056_fixture.receipt%ROWTYPE;
BEGIN
 IF p_staff IS NULL OR p_staff !~ '^[a-z0-9_-]{1,32}$' OR p_op IS NULL OR p_op !~ '^[a-z0-9_-]{1,64}$' OR p_epoch IS NULL OR p_action IS NULL OR p_action NOT IN ('create','disable','enable','begin_reset','complete_reset','revoke') THEN RETURN 'denied'; END IF;
 PERFORM 1 FROM cs_v056_fixture.admin_actor WHERE id=p_admin AND enabled AND aal=2 FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO r FROM cs_v056_fixture.receipt WHERE admin_id=p_admin AND op=p_op;
 IF FOUND THEN
  IF r.staff_id=p_staff AND r.action=p_action AND r.expected_epoch=p_epoch THEN RETURN 'duplicate'; END IF;
  RETURN 'conflict';
 END IF;
 IF p_action='create' THEN
  IF p_epoch<>0 THEN RETURN 'conflict'; END IF;
  INSERT INTO cs_v056_fixture.staff(id,enabled,epoch,revision,reset_pending) VALUES(p_staff,false,1,1,true) ON CONFLICT(id) DO NOTHING;
  IF NOT FOUND THEN RETURN 'conflict'; END IF;
 ELSE
  SELECT * INTO a FROM cs_v056_fixture.staff WHERE id=p_staff FOR UPDATE;
  IF NOT FOUND OR a.epoch<>p_epoch THEN RETURN 'conflict'; END IF;
  IF p_action='begin_reset' AND NOT a.reset_pending THEN
   UPDATE cs_v056_fixture.staff SET reset_pending=true,epoch=epoch+1 WHERE id=a.id;
  ELSIF p_action='complete_reset' AND a.reset_pending THEN
   UPDATE cs_v056_fixture.staff SET reset_pending=false,revision=revision+1,epoch=epoch+1 WHERE id=a.id;
  ELSIF p_action='disable' AND a.enabled THEN
   UPDATE cs_v056_fixture.staff SET enabled=false,epoch=epoch+1 WHERE id=a.id;
  ELSIF p_action='enable' AND NOT a.enabled AND NOT a.reset_pending THEN
   UPDATE cs_v056_fixture.staff SET enabled=true,epoch=epoch+1 WHERE id=a.id;
  ELSIF p_action='revoke' THEN
   UPDATE cs_v056_fixture.staff SET epoch=epoch+1 WHERE id=a.id;
  ELSE RETURN 'conflict'; END IF;
  UPDATE cs_v056_fixture.challenge SET consumed=true,attempt_nonce=NULL WHERE staff_id=a.id AND NOT consumed;
  UPDATE cs_v056_fixture.session SET revoked=true WHERE staff_id=a.id AND NOT revoked;
 END IF;
 INSERT INTO cs_v056_fixture.receipt VALUES(p_admin,p_op,p_staff,p_action,p_epoch);
 RETURN 'applied';
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v056_fixture FROM PUBLIC,anon,authenticated,service_role;
DO $test$
DECLARE ip bytea:=sha256(convert_to('fixture-ip','UTF8')); n bytea:=sha256(convert_to('fixture-n','UTF8')); c bytea; s bytea; k integer;
BEGIN
 INSERT INTO cs_v056_fixture.admin_actor VALUES ('adm',true,2),('low',true,1);
 INSERT INTO cs_v056_fixture.staff(id,enabled,epoch,revision) VALUES ('a',true,1,1),('b',true,1,1),('cap',true,1,1),('roll',true,1,1),('fresh',true,1,1);
 -- Explicit sequential calls avoid unspecified SQL expression evaluation ordering.
 c:=sha256(convert_to('a-first','UTF8')); s:=sha256(convert_to('a-session','UTF8'));
 IF cs_v056_fixture.issue('a',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T01'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T02'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,false,1,1000,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T03'; END IF;
 IF (SELECT last_step FROM cs_v056_fixture.staff WHERE id='a')<>-1 THEN RAISE EXCEPTION 'T04'; END IF;
 n:=sha256(convert_to('fixture-n2','UTF8'));
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'T05'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1000,s) IS DISTINCT FROM 'admitted' THEN RAISE EXCEPTION 'T06'; END IF;
 IF (SELECT last_step FROM cs_v056_fixture.staff WHERE id='a')<>1000 OR NOT EXISTS(SELECT 1 FROM cs_v056_fixture.session WHERE digest=s) THEN RAISE EXCEPTION 'T07'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1000,s) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T08'; END IF;
 c:=sha256(convert_to('a-second','UTF8'));
 IF cs_v056_fixture.issue('a',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup a2'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup a2 reserve'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1000,sha256(convert_to('a-replay-session','UTF8'))) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T09'; END IF;
 IF NOT (SELECT consumed FROM cs_v056_fixture.challenge WHERE digest=c) THEN RAISE EXCEPTION 'T10'; END IF;
 c:=sha256(convert_to('b-first','UTF8'));
 IF cs_v056_fixture.issue('b',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup b'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup b reserve'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1000,sha256(convert_to('b-session','UTF8'))) IS DISTINCT FROM 'admitted' THEN RAISE EXCEPTION 'T11'; END IF;
 c:=sha256(convert_to('a-old','UTF8'));
 IF cs_v056_fixture.issue('a',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup old'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup old reserve'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,999,sha256(convert_to('a-old-session','UTF8'))) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T12'; END IF;
 c:=sha256(convert_to('fresh-future','UTF8'));
 IF cs_v056_fixture.issue('fresh',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup future'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup future reserve'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1002,sha256(convert_to('future-session','UTF8'))) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T13'; END IF;
 c:=sha256(convert_to('fresh-wrong-factor','UTF8'));
 IF cs_v056_fixture.issue('fresh',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup factor'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup factor reserve'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,2,1000,sha256(convert_to('wrong-factor-session','UTF8'))) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T14'; END IF;
 IF (SELECT last_step FROM cs_v056_fixture.staff WHERE id='fresh')<>-1 THEN RAISE EXCEPTION 'T15'; END IF;
 -- Simulate enrollment revision change while an attempt is pending. Not an enrollment implementation.
 c:=sha256(convert_to('fresh-stale','UTF8'));
 IF cs_v056_fixture.issue('fresh',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup stale'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup stale reserve'; END IF;
 UPDATE cs_v056_fixture.staff SET factor_revision=2 WHERE id='fresh';
 IF cs_v056_fixture.finish(c,ip,n,true,1,1000,sha256(convert_to('stale-session','UTF8'))) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T16'; END IF;
 -- Seed three valid sessions to isolate capacity behavior without moving the fixture clock.
 FOR k IN 1..3 LOOP
  INSERT INTO cs_v056_fixture.session VALUES(sha256(convert_to('cap-seed-'||k,'UTF8')),'cap',1,1,clock_timestamp()+interval '1 hour',false);
 END LOOP;
 c:=sha256(convert_to('cap-first','UTF8'));
 IF cs_v056_fixture.issue('cap',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup cap'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup cap reserve'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1000,sha256(convert_to('cap-extra','UTF8'))) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T17'; END IF;
 IF (SELECT last_step FROM cs_v056_fixture.staff WHERE id='cap')<>1000 OR (SELECT count(*) FROM cs_v056_fixture.session WHERE staff_id='cap')<>3 THEN RAISE EXCEPTION 'T18'; END IF;
 UPDATE cs_v056_fixture.session SET revoked=true WHERE digest=sha256(convert_to('cap-seed-1','UTF8'));
 c:=sha256(convert_to('cap-new','UTF8'));
 IF cs_v056_fixture.issue('cap',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup cap new'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup cap new reserve'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1000,sha256(convert_to('cap-replay','UTF8'))) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T19'; END IF;
 c:=sha256(convert_to('cap-later','UTF8'));
 IF cs_v056_fixture.issue('cap',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup cap later'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup cap later reserve'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1001,sha256(convert_to('cap-later-session','UTF8'))) IS DISTINCT FROM 'admitted' THEN RAISE EXCEPTION 'T20'; END IF;
 IF (SELECT count(*) FROM cs_v056_fixture.session WHERE staff_id='cap' AND NOT revoked)<>3 THEN RAISE EXCEPTION 'T21'; END IF;
 -- Forced rollback after both step consumption and session insertion.
 c:=sha256(convert_to('rollback-first','UTF8')); s:=sha256(convert_to('rollback-session','UTF8'));
 IF cs_v056_fixture.issue('roll',1,1,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup rollback'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup rollback reserve'; END IF;
 BEGIN
  IF cs_v056_fixture.finish(c,ip,n,true,1,1000,s) IS DISTINCT FROM 'admitted' THEN RAISE EXCEPTION 'rollback setup'; END IF;
  RAISE EXCEPTION USING ERRCODE='P0560',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'P0560' THEN NULL;
 END;
 IF (SELECT last_step FROM cs_v056_fixture.staff WHERE id='roll')<>-1 OR EXISTS(SELECT 1 FROM cs_v056_fixture.session WHERE digest=s) OR NOT EXISTS(SELECT 1 FROM cs_v056_fixture.challenge WHERE digest=c AND NOT consumed AND attempt_nonce=n) THEN RAISE EXCEPTION 'T22'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1000,s) IS DISTINCT FROM 'admitted' THEN RAISE EXCEPTION 'T23'; END IF;
 -- Admin password reset must retain consumed factor step and revoke prior sessions.
 IF cs_v056_fixture.manage('low','a',1,'begin_reset','low') IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T24'; END IF;
 IF cs_v056_fixture.manage('adm','a',1,'begin_reset','reset1') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T25'; END IF;
 IF cs_v056_fixture.manage('adm','a',2,'complete_reset','reset2') IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'T26'; END IF;
 IF (SELECT last_step FROM cs_v056_fixture.staff WHERE id='a')<>1000 OR EXISTS(SELECT 1 FROM cs_v056_fixture.session WHERE staff_id='a' AND NOT revoked) THEN RAISE EXCEPTION 'T27'; END IF;
 c:=sha256(convert_to('a-reset-replay','UTF8'));
 IF cs_v056_fixture.issue('a',3,2,true,c,ip) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup reset replay'; END IF;
 IF cs_v056_fixture.reserve_attempt(c,ip,n) IS DISTINCT FROM true THEN RAISE EXCEPTION 'setup reset reserve'; END IF;
 IF cs_v056_fixture.finish(c,ip,n,true,1,1000,sha256(convert_to('a-reset-session','UTF8'))) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'T28'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cs_v056_fixture.session WHERE staff_id='b' AND NOT revoked) THEN RAISE EXCEPTION 'T29'; END IF;
 IF (SELECT count(*) FROM pg_class c1 JOIN pg_namespace ns ON ns.oid=c1.relnamespace WHERE ns.nspname='cs_v056_fixture' AND c1.relkind='r' AND c1.relrowsecurity)<>5 THEN RAISE EXCEPTION 'T30'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='cs_v056_fixture' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'T31'; END IF;
END $test$;
ROLLBACK;
SELECT to_regnamespace('cs_v056_fixture') IS NULL AS fixture_schema_removed;
