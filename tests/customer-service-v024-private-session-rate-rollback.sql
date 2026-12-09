-- Synthetic private credential/session and atomic rate fixture. NOT a production migration.
-- No passwords, real identities, external auth calls or live endpoints.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='25s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA mmh_cs_v024_fixture;
REVOKE ALL ON SCHEMA mmh_cs_v024_fixture FROM PUBLIC;
CREATE TABLE mmh_cs_v024_fixture.staff(
 id uuid PRIMARY KEY, account text UNIQUE NOT NULL CHECK(account~'^[a-z0-9][a-z0-9_-]{1,31}$'),
 enabled boolean NOT NULL DEFAULT true, credential_revision bigint NOT NULL DEFAULT 1 CHECK(credential_revision>0),
 epoch bigint NOT NULL DEFAULT 1 CHECK(epoch>0), reset_pending boolean NOT NULL DEFAULT false
);
-- Credential material is deliberately a synthetic adapter reference, not a password hash.
CREATE TABLE mmh_cs_v024_fixture.credential(
 staff_id uuid PRIMARY KEY REFERENCES mmh_cs_v024_fixture.staff(id),
 revision bigint NOT NULL, fixture_ref text NOT NULL CHECK(fixture_ref IN ('fixture-v1','fixture-v2'))
);
CREATE TABLE mmh_cs_v024_fixture.session(
 digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),
 staff_id uuid NOT NULL REFERENCES mmh_cs_v024_fixture.staff(id),
 epoch bigint NOT NULL, credential_revision bigint NOT NULL, expires timestamptz NOT NULL, revoked boolean NOT NULL DEFAULT false
);
CREATE TABLE mmh_cs_v024_fixture.rate_window(
 singleton boolean PRIMARY KEY CHECK(singleton), bucket bigint NOT NULL, count integer NOT NULL CHECK(count BETWEEN 0 AND 100)
);
CREATE TABLE mmh_cs_v024_fixture.rate_key(
 kind text NOT NULL CHECK(kind IN ('account','ip')), key_digest bytea NOT NULL CHECK(octet_length(key_digest)=32),
 count integer NOT NULL CHECK(count BETWEEN 1 AND 10), PRIMARY KEY(kind,key_digest)
);
CREATE TABLE mmh_cs_v024_fixture.admin_fixture(
 id uuid PRIMARY KEY, active boolean NOT NULL, aal integer NOT NULL
);
ALTER TABLE mmh_cs_v024_fixture.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v024_fixture.credential ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v024_fixture.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v024_fixture.rate_window ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v024_fixture.rate_key ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v024_fixture.admin_fixture ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_cs_v024_fixture FROM PUBLIC;
INSERT INTO mmh_cs_v024_fixture.rate_window VALUES(true,-1,0);
CREATE FUNCTION mmh_cs_v024_fixture.reserve(p_account bytea,p_ip bytea,p_bucket bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE w mmh_cs_v024_fixture.rate_window%ROWTYPE; ac integer; ic integer; keys integer;
BEGIN
 IF p_account IS NULL OR p_ip IS NULL OR octet_length(p_account)<>32 OR octet_length(p_ip)<>32 OR p_bucket IS NULL OR p_bucket<0 THEN RETURN false; END IF;
 -- One lock serializes the complete reservation and rollover. Bucket is fixture clock only.
 SELECT * INTO w FROM mmh_cs_v024_fixture.rate_window WHERE singleton FOR UPDATE;
 IF p_bucket<w.bucket THEN RETURN false; END IF;
 IF p_bucket>w.bucket THEN
  DELETE FROM mmh_cs_v024_fixture.rate_key;
  UPDATE mmh_cs_v024_fixture.rate_window SET bucket=p_bucket,count=0 WHERE singleton;
  w.count:=0;
 END IF;
 SELECT count INTO ac FROM mmh_cs_v024_fixture.rate_key WHERE kind='account' AND key_digest=p_account;
 SELECT count INTO ic FROM mmh_cs_v024_fixture.rate_key WHERE kind='ip' AND key_digest=p_ip;
 IF w.count>=100 OR coalesce(ac,0)>=5 OR coalesce(ic,0)>=10 THEN RETURN false; END IF;
 SELECT count(*) INTO keys FROM mmh_cs_v024_fixture.rate_key;
 IF keys+(CASE WHEN ac IS NULL THEN 1 ELSE 0 END)+(CASE WHEN ic IS NULL THEN 1 ELSE 0 END)>200 THEN RETURN false; END IF;
 INSERT INTO mmh_cs_v024_fixture.rate_key VALUES('account',p_account,1),('ip',p_ip,1)
 ON CONFLICT(kind,key_digest) DO UPDATE SET count=mmh_cs_v024_fixture.rate_key.count+1;
 UPDATE mmh_cs_v024_fixture.rate_window SET count=w.count+1 WHERE singleton;
 RETURN true;
END $$;
CREATE FUNCTION mmh_cs_v024_fixture.admit(p_staff uuid,p_verified_revision bigint,p_verified_epoch bigint,p_digest bytea,p_verified boolean,p_mfa boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE g mmh_cs_v024_fixture.staff%ROWTYPE; c bigint;
BEGIN
 IF p_verified IS DISTINCT FROM true OR p_mfa IS DISTINCT FROM true OR p_digest IS NULL OR octet_length(p_digest)<>32 THEN RETURN false; END IF;
 SELECT * INTO g FROM mmh_cs_v024_fixture.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR NOT g.enabled OR g.reset_pending OR g.credential_revision IS DISTINCT FROM p_verified_revision OR g.epoch IS DISTINCT FROM p_verified_epoch THEN RETURN false; END IF;
 SELECT revision INTO c FROM mmh_cs_v024_fixture.credential WHERE staff_id=g.id;
 IF NOT FOUND OR c IS DISTINCT FROM g.credential_revision THEN RETURN false; END IF;
 IF (SELECT count(*) FROM mmh_cs_v024_fixture.session WHERE staff_id=g.id AND NOT revoked AND expires>clock_timestamp() AND epoch=g.epoch)>=3 THEN RETURN false; END IF;
 INSERT INTO mmh_cs_v024_fixture.session(digest,staff_id,epoch,credential_revision,expires)
 VALUES(p_digest,g.id,g.epoch,g.credential_revision,clock_timestamp()+interval '1 hour')
 ON CONFLICT(digest) DO NOTHING;
 RETURN FOUND;
END $$;
CREATE FUNCTION mmh_cs_v024_fixture.authorize(p_staff uuid,p_digest bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE g mmh_cs_v024_fixture.staff%ROWTYPE;
BEGIN
 SELECT * INTO g FROM mmh_cs_v024_fixture.staff WHERE id=p_staff FOR SHARE;
 IF NOT FOUND OR NOT g.enabled OR g.reset_pending THEN RETURN false; END IF;
 RETURN EXISTS(SELECT 1 FROM mmh_cs_v024_fixture.session s WHERE s.digest=p_digest AND s.staff_id=g.id AND NOT s.revoked AND s.expires>clock_timestamp() AND s.epoch=g.epoch AND s.credential_revision=g.credential_revision);
END $$;
CREATE FUNCTION mmh_cs_v024_fixture.change_credential(p_admin uuid,p_staff uuid,p_revision bigint,p_expected_epoch bigint,p_action text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE g mmh_cs_v024_fixture.staff%ROWTYPE;
BEGIN
 PERFORM 1 FROM mmh_cs_v024_fixture.admin_fixture WHERE id=p_admin AND active AND aal=2 FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO g FROM mmh_cs_v024_fixture.staff WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR g.credential_revision IS DISTINCT FROM p_revision OR g.epoch IS DISTINCT FROM p_expected_epoch THEN RETURN false; END IF;
 IF p_action='begin_reset' AND NOT g.reset_pending THEN
  UPDATE mmh_cs_v024_fixture.staff SET reset_pending=true,epoch=epoch+1 WHERE id=g.id;
 ELSIF p_action='complete_fixture_reset' AND g.reset_pending THEN
  UPDATE mmh_cs_v024_fixture.credential SET revision=p_revision+1,fixture_ref='fixture-v2' WHERE staff_id=g.id AND revision=p_revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'fixture credential conflict'; END IF;
  UPDATE mmh_cs_v024_fixture.staff SET reset_pending=false,credential_revision=p_revision+1,epoch=epoch+1 WHERE id=g.id;
 ELSIF p_action='disable' THEN
  UPDATE mmh_cs_v024_fixture.staff SET enabled=false,epoch=epoch+1 WHERE id=g.id;
 ELSIF p_action='enable' AND NOT g.reset_pending THEN
  UPDATE mmh_cs_v024_fixture.staff SET enabled=true,epoch=epoch+1 WHERE id=g.id;
 ELSE RETURN false;
 END IF;
 RETURN true;
END $$;
CREATE FUNCTION mmh_cs_v024_fixture.logout(p_staff uuid,p_digest bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM 1 FROM mmh_cs_v024_fixture.staff WHERE id=p_staff FOR SHARE;
 UPDATE mmh_cs_v024_fixture.session SET revoked=true WHERE digest=p_digest AND staff_id=p_staff AND NOT revoked;
 RETURN FOUND;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_cs_v024_fixture FROM PUBLIC;
DO $test$
DECLARE a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002';
 adm uuid:='10000000-0000-4000-8000-000000000001'; low uuid:='10000000-0000-4000-8000-000000000002';
 x bytea:=sha256(convert_to('fixture-x','UTF8')); y bytea:=sha256(convert_to('fixture-y','UTF8')); z bytea:=sha256(convert_to('fixture-z','UTF8')); w bytea:=sha256(convert_to('fixture-w','UTF8')); k bytea;
 i integer;
BEGIN
 INSERT INTO mmh_cs_v024_fixture.staff(id,account) VALUES(a,'staff-a'),(b,'staff-b');
 INSERT INTO mmh_cs_v024_fixture.credential VALUES(a,1,'fixture-v1'),(b,1,'fixture-v1');
 INSERT INTO mmh_cs_v024_fixture.admin_fixture VALUES(adm,true,2),(low,true,1);
 IF mmh_cs_v024_fixture.reserve(NULL,x,1) THEN RAISE EXCEPTION 'T01'; END IF;
 FOR i IN 1..5 LOOP IF NOT mmh_cs_v024_fixture.reserve(x,sha256(convert_to('ip-'||i,'UTF8')),1) THEN RAISE EXCEPTION 'T02'; END IF; END LOOP;
 IF mmh_cs_v024_fixture.reserve(x,y,1) THEN RAISE EXCEPTION 'T03'; END IF;
 FOR i IN 1..10 LOOP IF NOT mmh_cs_v024_fixture.reserve(sha256(convert_to('acct-'||i,'UTF8')),y,2) THEN RAISE EXCEPTION 'T04'; END IF; END LOOP;
 IF mmh_cs_v024_fixture.reserve(z,y,2) THEN RAISE EXCEPTION 'T05'; END IF;
 FOR i IN 1..100 LOOP k:=sha256(convert_to('global-'||i,'UTF8')); IF NOT mmh_cs_v024_fixture.reserve(k,k,3) THEN RAISE EXCEPTION 'T06'; END IF; END LOOP;
 IF mmh_cs_v024_fixture.reserve(x,y,3) THEN RAISE EXCEPTION 'T07'; END IF;
 IF (SELECT count(*) FROM mmh_cs_v024_fixture.rate_key)<>200 THEN RAISE EXCEPTION 'T08'; END IF;
 IF mmh_cs_v024_fixture.reserve(x,y,2) THEN RAISE EXCEPTION 'T09'; END IF;
 IF NOT mmh_cs_v024_fixture.reserve(x,y,4) THEN RAISE EXCEPTION 'T10'; END IF;
 IF (SELECT count(*) FROM mmh_cs_v024_fixture.rate_key)<>2 THEN RAISE EXCEPTION 'T37'; END IF;
 IF mmh_cs_v024_fixture.admit(a,1,1,x,false,true) THEN RAISE EXCEPTION 'T11'; END IF;
 IF mmh_cs_v024_fixture.admit(a,1,1,x,true,false) THEN RAISE EXCEPTION 'T12'; END IF;
 IF mmh_cs_v024_fixture.admit(a,0,1,x,true,true) THEN RAISE EXCEPTION 'T13'; END IF;
 IF NOT mmh_cs_v024_fixture.admit(a,1,1,x,true,true) THEN RAISE EXCEPTION 'T14'; END IF;
 IF NOT mmh_cs_v024_fixture.authorize(a,x) THEN RAISE EXCEPTION 'T15'; END IF;
 IF mmh_cs_v024_fixture.authorize(b,x) THEN RAISE EXCEPTION 'T16'; END IF;
 IF mmh_cs_v024_fixture.admit(b,1,1,x,true,true) THEN RAISE EXCEPTION 'T17'; END IF;
 IF NOT mmh_cs_v024_fixture.admit(a,1,1,y,true,true) OR NOT mmh_cs_v024_fixture.admit(a,1,1,z,true,true) THEN RAISE EXCEPTION 'T18'; END IF;
 IF mmh_cs_v024_fixture.admit(a,1,1,w,true,true) THEN RAISE EXCEPTION 'T19'; END IF;
 IF mmh_cs_v024_fixture.logout(b,x) THEN RAISE EXCEPTION 'T20'; END IF;
 IF NOT mmh_cs_v024_fixture.logout(a,x) OR mmh_cs_v024_fixture.authorize(a,x) THEN RAISE EXCEPTION 'T21'; END IF;
 IF NOT mmh_cs_v024_fixture.admit(b,1,1,w,true,true) THEN RAISE EXCEPTION 'T22'; END IF;
 IF mmh_cs_v024_fixture.change_credential(a,a,1,1,'begin_reset') OR mmh_cs_v024_fixture.change_credential(low,a,1,1,'begin_reset') THEN RAISE EXCEPTION 'T23'; END IF;
 IF NOT mmh_cs_v024_fixture.change_credential(adm,a,1,1,'begin_reset') OR mmh_cs_v024_fixture.authorize(a,y) THEN RAISE EXCEPTION 'T24'; END IF;
 IF mmh_cs_v024_fixture.admit(a,1,1,sha256(convert_to('new','UTF8')),true,true) THEN RAISE EXCEPTION 'T25'; END IF;
 IF mmh_cs_v024_fixture.change_credential(adm,a,1,2,'enable') THEN RAISE EXCEPTION 'T26'; END IF;
 IF NOT mmh_cs_v024_fixture.change_credential(adm,a,1,2,'complete_fixture_reset') THEN RAISE EXCEPTION 'T27'; END IF;
 IF mmh_cs_v024_fixture.admit(a,1,1,sha256(convert_to('new','UTF8')),true,true) THEN RAISE EXCEPTION 'T28'; END IF;
 IF NOT mmh_cs_v024_fixture.admit(a,2,3,sha256(convert_to('new','UTF8')),true,true) THEN RAISE EXCEPTION 'T29'; END IF;
 IF mmh_cs_v024_fixture.change_credential(adm,a,1,3,'disable') THEN RAISE EXCEPTION 'T30'; END IF;
 IF NOT mmh_cs_v024_fixture.change_credential(adm,a,2,3,'disable') OR mmh_cs_v024_fixture.authorize(a,sha256(convert_to('new','UTF8'))) THEN RAISE EXCEPTION 'T31'; END IF;
 IF NOT mmh_cs_v024_fixture.change_credential(adm,a,2,4,'enable') OR mmh_cs_v024_fixture.authorize(a,sha256(convert_to('new','UTF8'))) THEN RAISE EXCEPTION 'T32'; END IF;
 IF NOT mmh_cs_v024_fixture.authorize(b,w) THEN RAISE EXCEPTION 'T33'; END IF;
 IF mmh_cs_v024_fixture.admit(a,2,3,sha256(convert_to('stale-proof','UTF8')),true,true) THEN RAISE EXCEPTION 'T38'; END IF;
 IF NOT mmh_cs_v024_fixture.admit(a,2,5,sha256(convert_to('fresh-proof','UTF8')),true,true) THEN RAISE EXCEPTION 'T39'; END IF;
 IF mmh_cs_v024_fixture.change_credential(adm,a,2,3,'disable') THEN RAISE EXCEPTION 'T40'; END IF;
 UPDATE mmh_cs_v024_fixture.session SET expires=clock_timestamp()-interval '1 second' WHERE digest=w;
 IF mmh_cs_v024_fixture.authorize(b,w) THEN RAISE EXCEPTION 'T34'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mmh_cs_v024_fixture' AND c.relkind='r' AND c.relrowsecurity)<>6 THEN RAISE EXCEPTION 'T35'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mmh_cs_v024_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T36'; END IF;
END $test$;
ROLLBACK;
SELECT to_regnamespace('mmh_cs_v024_fixture') IS NULL AS fixture_schema_removed;
