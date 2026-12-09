-- Synthetic IP/session policy fixture ONLY. Requires separate Auth-Staging approval.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='25s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA mmh_cs_v022_fixture;
REVOKE ALL ON SCHEMA mmh_cs_v022_fixture FROM PUBLIC;
CREATE TABLE mmh_cs_v022_fixture.grant_fixture(
 id uuid PRIMARY KEY, active boolean NOT NULL DEFAULT true, mode text NOT NULL DEFAULT 'normal' CHECK(mode IN ('normal','allowlist')),
 allow_ips cidr[] NOT NULL DEFAULT '{}', deny_ips cidr[] NOT NULL DEFAULT '{}',
 revision bigint NOT NULL DEFAULT 1, epoch bigint NOT NULL DEFAULT 1, reset_id uuid,
 CHECK(cardinality(allow_ips)<=32 AND cardinality(deny_ips)<=32)
);
CREATE TABLE mmh_cs_v022_fixture.provider_session(
 id uuid PRIMARY KEY, actor uuid NOT NULL, role text NOT NULL CHECK(role IN ('admin','staff')),
 aal integer NOT NULL, active boolean NOT NULL DEFAULT true, expires timestamptz NOT NULL,
 credential_epoch bigint NOT NULL
);
CREATE TABLE mmh_cs_v022_fixture.admission(
 session_id uuid PRIMARY KEY REFERENCES mmh_cs_v022_fixture.provider_session(id),
 staff_id uuid NOT NULL REFERENCES mmh_cs_v022_fixture.grant_fixture(id), epoch bigint NOT NULL
);
CREATE TABLE mmh_cs_v022_fixture.login_log(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, staff_id uuid, observed_ip inet,
 outcome text NOT NULL CHECK(outcome IN ('allowed','denied')), at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE mmh_cs_v022_fixture.audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor uuid NOT NULL, staff_id uuid NOT NULL,
 action text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE mmh_cs_v022_fixture.reset_operation(
 id uuid PRIMARY KEY, staff_id uuid NOT NULL REFERENCES mmh_cs_v022_fixture.grant_fixture(id),
 state text NOT NULL CHECK(state IN ('pending','complete')), started_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE mmh_cs_v022_fixture.grant_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v022_fixture.provider_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v022_fixture.admission ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v022_fixture.login_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v022_fixture.audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v022_fixture.reset_operation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_cs_v022_fixture FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA mmh_cs_v022_fixture FROM PUBLIC;
CREATE FUNCTION mmh_cs_v022_fixture.normalize_ip(p_ip inet)
RETURNS inet LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v bigint;
BEGIN
 IF p_ip IS NULL OR masklen(p_ip)<>(CASE family(p_ip) WHEN 4 THEN 32 ELSE 128 END) THEN RETURN NULL; END IF;
 IF family(p_ip)=6 AND p_ip <<= '::ffff:0:0/96'::cidr THEN
  v:=p_ip-'::ffff:0:0'::inet;
  RETURN '0.0.0.0'::inet+v;
 END IF;
 RETURN p_ip;
END $$;
CREATE FUNCTION mmh_cs_v022_fixture.require_admin(p_session uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor_id uuid;
BEGIN
 SELECT actor INTO actor_id FROM mmh_cs_v022_fixture.provider_session s
 WHERE s.id=p_session AND s.role='admin' AND s.aal=2 AND s.active AND s.expires>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 RETURN actor_id;
END $$;
CREATE FUNCTION mmh_cs_v022_fixture.ip_allowed(p_mode text,p_allow cidr[],p_deny cidr[],p_ip inet,p_trusted boolean)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE ip inet:=mmh_cs_v022_fixture.normalize_ip(p_ip);
BEGIN
 IF p_trusted IS DISTINCT FROM true OR ip IS NULL OR p_mode IS NULL OR p_allow IS NULL OR p_deny IS NULL THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_deny) r WHERE ip <<= r) THEN RETURN false; END IF;
 RETURN p_mode='normal' OR (p_mode='allowlist' AND EXISTS(SELECT 1 FROM unnest(p_allow) r WHERE ip <<= r));
END $$;
CREATE FUNCTION mmh_cs_v022_fixture.set_rules(p_session uuid,p_staff uuid,p_rev bigint,p_mode text,p_allow cidr[],p_deny cidr[])
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor_id uuid; g mmh_cs_v022_fixture.grant_fixture%ROWTYPE;
BEGIN
 actor_id:=mmh_cs_v022_fixture.require_admin(p_session);
 SELECT * INTO g FROM mmh_cs_v022_fixture.grant_fixture WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR g.revision IS DISTINCT FROM p_rev THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40001'; END IF;
 IF p_mode IS NULL OR p_mode NOT IN ('normal','allowlist') OR p_allow IS NULL OR p_deny IS NULL
 OR cardinality(p_allow)>32 OR cardinality(p_deny)>32 OR (p_mode='allowlist' AND cardinality(p_allow)=0)
 OR EXISTS(SELECT 1 FROM unnest(p_allow||p_deny) r WHERE r IS NULL OR (family(r)=6 AND r <<= '::ffff:0:0/96'::cidr))
 THEN RAISE EXCEPTION 'invalid rules' USING ERRCODE='22023'; END IF;
 UPDATE mmh_cs_v022_fixture.grant_fixture SET mode=p_mode,allow_ips=p_allow,deny_ips=p_deny,revision=g.revision+1,epoch=g.epoch+1 WHERE id=p_staff;
 INSERT INTO mmh_cs_v022_fixture.audit(actor,staff_id,action) VALUES(actor_id,p_staff,'ip_rules');
 RETURN g.revision+1;
END $$;
CREATE FUNCTION mmh_cs_v022_fixture.admit(p_session uuid,p_ip inet,p_trusted boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s mmh_cs_v022_fixture.provider_session%ROWTYPE; g mmh_cs_v022_fixture.grant_fixture%ROWTYPE;
 allowed boolean:=false; log_actor uuid;
BEGIN
 -- Synthetic provider claims only. Grant-before-session lock order everywhere for staff operations.
 SELECT * INTO s FROM mmh_cs_v022_fixture.provider_session WHERE id=p_session AND role='staff';
 IF FOUND THEN
  SELECT * INTO g FROM mmh_cs_v022_fixture.grant_fixture WHERE id=s.actor FOR UPDATE;
  IF FOUND THEN
   SELECT * INTO s FROM mmh_cs_v022_fixture.provider_session WHERE id=p_session AND actor=g.id AND role='staff' FOR SHARE;
   IF FOUND AND s.active AND s.aal=2 AND s.expires>clock_timestamp() THEN
    log_actor:=s.actor;
    allowed:=g.active AND g.reset_id IS NULL AND s.credential_epoch=g.epoch
      AND mmh_cs_v022_fixture.ip_allowed(g.mode,g.allow_ips,g.deny_ips,p_ip,p_trusted);
    IF allowed THEN
     INSERT INTO mmh_cs_v022_fixture.admission VALUES(s.id,g.id,g.epoch)
     ON CONFLICT(session_id) DO UPDATE SET epoch=EXCLUDED.epoch WHERE mmh_cs_v022_fixture.admission.staff_id=EXCLUDED.staff_id;
    END IF;
   END IF;
  END IF;
 END IF;
 INSERT INTO mmh_cs_v022_fixture.login_log(staff_id,observed_ip,outcome)
 VALUES(log_actor,CASE WHEN p_trusted IS TRUE THEN mmh_cs_v022_fixture.normalize_ip(p_ip) ELSE NULL END,CASE WHEN allowed THEN 'allowed' ELSE 'denied' END);
 RETURN allowed;
END $$;
CREATE FUNCTION mmh_cs_v022_fixture.authorize(p_session uuid,p_ip inet,p_trusted boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s mmh_cs_v022_fixture.provider_session%ROWTYPE; g mmh_cs_v022_fixture.grant_fixture%ROWTYPE;
BEGIN
 SELECT * INTO s FROM mmh_cs_v022_fixture.provider_session WHERE id=p_session AND role='staff';
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO g FROM mmh_cs_v022_fixture.grant_fixture WHERE id=s.actor FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO s FROM mmh_cs_v022_fixture.provider_session WHERE id=p_session AND actor=g.id AND role='staff' FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 RETURN g.active AND g.reset_id IS NULL AND s.active AND s.aal=2 AND s.expires>clock_timestamp()
 AND s.credential_epoch=g.epoch AND EXISTS(SELECT 1 FROM mmh_cs_v022_fixture.admission a WHERE a.session_id=s.id AND a.staff_id=g.id AND a.epoch=g.epoch)
 AND mmh_cs_v022_fixture.ip_allowed(g.mode,g.allow_ips,g.deny_ips,p_ip,p_trusted);
END $$;
CREATE FUNCTION mmh_cs_v022_fixture.account_action(p_admin uuid,p_staff uuid,p_rev bigint,p_action text,p_op uuid DEFAULT NULL,p_confirmed boolean DEFAULT false)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor_id uuid; g mmh_cs_v022_fixture.grant_fixture%ROWTYPE;
BEGIN
 actor_id:=mmh_cs_v022_fixture.require_admin(p_admin);
 SELECT * INTO g FROM mmh_cs_v022_fixture.grant_fixture WHERE id=p_staff FOR UPDATE;
 IF NOT FOUND OR g.revision IS DISTINCT FROM p_rev THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40001'; END IF;
 IF p_action='begin_reset' THEN
  IF g.reset_id IS NOT NULL OR p_op IS NULL THEN RAISE EXCEPTION 'pending/invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO mmh_cs_v022_fixture.reset_operation(id,staff_id,state) VALUES(p_op,p_staff,'pending');
  UPDATE mmh_cs_v022_fixture.grant_fixture SET reset_id=p_op WHERE id=p_staff;
 ELSIF p_action='confirm_reset' THEN
  IF p_op IS NULL OR g.reset_id IS DISTINCT FROM p_op OR p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'unconfirmed' USING ERRCODE='22023'; END IF;
  UPDATE mmh_cs_v022_fixture.reset_operation SET state='complete' WHERE id=p_op AND staff_id=p_staff AND state='pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40001'; END IF;
  UPDATE mmh_cs_v022_fixture.grant_fixture SET reset_id=NULL WHERE id=p_staff;
 ELSIF p_action='disable' THEN
  UPDATE mmh_cs_v022_fixture.grant_fixture SET active=false WHERE id=p_staff;
 ELSIF p_action='enable' THEN
  IF g.reset_id IS NOT NULL THEN RAISE EXCEPTION 'pending' USING ERRCODE='22023'; END IF;
  UPDATE mmh_cs_v022_fixture.grant_fixture SET active=true WHERE id=p_staff;
 ELSIF p_action IS DISTINCT FROM 'revoke' THEN RAISE EXCEPTION 'invalid' USING ERRCODE='22023';
 END IF;
 UPDATE mmh_cs_v022_fixture.grant_fixture SET revision=g.revision+1,epoch=g.epoch+1 WHERE id=p_staff;
 INSERT INTO mmh_cs_v022_fixture.audit(actor,staff_id,action) VALUES(actor_id,p_staff,p_action);
 RETURN g.revision+1;
END $$;
CREATE FUNCTION mmh_cs_v022_fixture.read_and_prune(p_admin uuid)
RETURNS TABLE(id bigint,staff_id uuid,observed_ip inet,outcome text,at timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM mmh_cs_v022_fixture.require_admin(p_admin);
 DELETE FROM mmh_cs_v022_fixture.login_log l WHERE l.at<clock_timestamp()-interval '7 days';
 DELETE FROM mmh_cs_v022_fixture.login_log l WHERE l.id IN (SELECT x.id FROM mmh_cs_v022_fixture.login_log x ORDER BY x.at DESC,x.id DESC OFFSET 200);
 RETURN QUERY SELECT l.id,l.staff_id,l.observed_ip,l.outcome,l.at FROM mmh_cs_v022_fixture.login_log l ORDER BY l.at DESC,l.id DESC;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_cs_v022_fixture FROM PUBLIC;
DO $test$
DECLARE a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002';
 admin uuid:='10000000-0000-4000-8000-000000000001'; low uuid:='10000000-0000-4000-8000-000000000002';
 sa uuid:='20000000-0000-4000-8000-000000000001'; sb uuid:='20000000-0000-4000-8000-000000000002';
 sa2 uuid:='20000000-0000-4000-8000-000000000003'; sa3 uuid:='20000000-0000-4000-8000-000000000004';
 sa4 uuid:='20000000-0000-4000-8000-000000000005'; op uuid:='30000000-0000-4000-8000-000000000001';
 wrong uuid:='30000000-0000-4000-8000-000000000002'; expiry timestamptz:=clock_timestamp()+interval '1 hour';
 n bigint;
BEGIN
 INSERT INTO mmh_cs_v022_fixture.grant_fixture(id) VALUES(a),(b);
 INSERT INTO mmh_cs_v022_fixture.provider_session VALUES(admin,admin,'admin',2,true,expiry,1),(low,admin,'admin',1,true,expiry,1),(sa,a,'staff',2,true,expiry,1),(sb,b,'staff',2,true,expiry,1);
 IF mmh_cs_v022_fixture.normalize_ip('::ffff:192.0.2.10') IS DISTINCT FROM '192.0.2.10'::inet THEN RAISE EXCEPTION 'T01'; END IF;
 IF mmh_cs_v022_fixture.normalize_ip('192.0.2.0/24') IS NOT NULL THEN RAISE EXCEPTION 'T02'; END IF;
 IF mmh_cs_v022_fixture.normalize_ip('2001:db8::1') IS DISTINCT FROM '2001:db8::1'::inet THEN RAISE EXCEPTION 'T03'; END IF;
 IF mmh_cs_v022_fixture.ip_allowed('normal','{}','{}','192.0.2.10',false) THEN RAISE EXCEPTION 'T04'; END IF;
 IF mmh_cs_v022_fixture.ip_allowed('normal','{}','{}',NULL,true) THEN RAISE EXCEPTION 'T05'; END IF;
 IF mmh_cs_v022_fixture.ip_allowed('normal','{}','{192.0.2.0/24}','::ffff:192.0.2.10',true) THEN RAISE EXCEPTION 'T06'; END IF;
 IF NOT mmh_cs_v022_fixture.ip_allowed('allowlist','{2001:db8::/32}','{}','2001:db8::1',true) THEN RAISE EXCEPTION 'T07'; END IF;
 IF mmh_cs_v022_fixture.ip_allowed('allowlist','{192.0.2.0/24}','{192.0.2.10/32}','192.0.2.10',true) THEN RAISE EXCEPTION 'T08'; END IF;
 IF mmh_cs_v022_fixture.authorize(sa,'192.0.2.10',true) THEN RAISE EXCEPTION 'T09'; END IF;
 IF NOT mmh_cs_v022_fixture.admit(sa,'192.0.2.10',true) THEN RAISE EXCEPTION 'T10'; END IF;
 IF NOT mmh_cs_v022_fixture.authorize(sa,'192.0.2.10',true) THEN RAISE EXCEPTION 'T11'; END IF;
 IF mmh_cs_v022_fixture.authorize(sa,'192.0.2.10',false) THEN RAISE EXCEPTION 'T12'; END IF;
 IF mmh_cs_v022_fixture.admit(admin,'192.0.2.10',true) THEN RAISE EXCEPTION 'T13'; END IF;
 BEGIN PERFORM mmh_cs_v022_fixture.set_rules(sa,a,1,'normal','{}','{}');RAISE EXCEPTION 'T14';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM mmh_cs_v022_fixture.set_rules(low,a,1,'normal','{}','{}');RAISE EXCEPTION 'T15';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM mmh_cs_v022_fixture.set_rules(admin,a,1,'allowlist','{}','{}');RAISE EXCEPTION 'T16';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM mmh_cs_v022_fixture.set_rules(admin,a,1,'normal','{}','{::ffff:192.0.2.10/128}');RAISE EXCEPTION 'T17';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 IF mmh_cs_v022_fixture.set_rules(admin,a,1,'allowlist','{192.0.2.0/24,2001:db8::/32}','{192.0.2.10/32}')<>2 THEN RAISE EXCEPTION 'T18'; END IF;
 IF mmh_cs_v022_fixture.authorize(sa,'2001:db8::1',true) THEN RAISE EXCEPTION 'T19'; END IF;
 IF mmh_cs_v022_fixture.admit(sa,'2001:db8::1',true) THEN RAISE EXCEPTION 'T20'; END IF;
 IF NOT mmh_cs_v022_fixture.admit(sb,'192.0.2.10',true) THEN RAISE EXCEPTION 'T21'; END IF;
 BEGIN PERFORM mmh_cs_v022_fixture.set_rules(admin,a,1,'normal','{}','{}');RAISE EXCEPTION 'T22';EXCEPTION WHEN serialization_failure THEN NULL;END;
 INSERT INTO mmh_cs_v022_fixture.provider_session VALUES(sa2,a,'staff',2,true,expiry,2);
 IF mmh_cs_v022_fixture.admit(sa2,'192.0.2.10',true) THEN RAISE EXCEPTION 'T23'; END IF;
 IF mmh_cs_v022_fixture.admit(sa2,'198.51.100.1',true) THEN RAISE EXCEPTION 'T24'; END IF;
 IF NOT mmh_cs_v022_fixture.admit(sa2,'2001:db8::1',true) THEN RAISE EXCEPTION 'T25'; END IF;
 IF mmh_cs_v022_fixture.authorize(sa2,'198.51.100.1',true) THEN RAISE EXCEPTION 'T26'; END IF;
 BEGIN PERFORM mmh_cs_v022_fixture.account_action(sa2,a,2,'begin_reset',op);RAISE EXCEPTION 'T27';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF mmh_cs_v022_fixture.account_action(admin,a,2,'begin_reset',op)<>3 THEN RAISE EXCEPTION 'T28'; END IF;
 IF mmh_cs_v022_fixture.authorize(sa2,'2001:db8::1',true) THEN RAISE EXCEPTION 'T29'; END IF;
 INSERT INTO mmh_cs_v022_fixture.provider_session VALUES(sa3,a,'staff',2,true,expiry,3);
 IF mmh_cs_v022_fixture.admit(sa3,'2001:db8::1',true) THEN RAISE EXCEPTION 'T30'; END IF;
 BEGIN PERFORM mmh_cs_v022_fixture.account_action(admin,a,3,'enable');RAISE EXCEPTION 'T31';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM mmh_cs_v022_fixture.account_action(admin,a,3,'confirm_reset',wrong,true);RAISE EXCEPTION 'T32';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM mmh_cs_v022_fixture.account_action(admin,a,3,'confirm_reset',op,false);RAISE EXCEPTION 'T33';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 IF mmh_cs_v022_fixture.admit(sa3,'2001:db8::1',true) THEN RAISE EXCEPTION 'T34'; END IF;
 IF mmh_cs_v022_fixture.account_action(admin,a,3,'confirm_reset',op,true)<>4 THEN RAISE EXCEPTION 'T35'; END IF;
 IF mmh_cs_v022_fixture.admit(sa3,'2001:db8::1',true) THEN RAISE EXCEPTION 'T36'; END IF;
 INSERT INTO mmh_cs_v022_fixture.provider_session VALUES(sa4,a,'staff',2,true,expiry,4);
 IF NOT mmh_cs_v022_fixture.admit(sa4,'2001:db8::1',true) THEN RAISE EXCEPTION 'T37'; END IF;
 IF mmh_cs_v022_fixture.account_action(admin,a,4,'disable')<>5 THEN RAISE EXCEPTION 'T38'; END IF;
 IF mmh_cs_v022_fixture.authorize(sa4,'2001:db8::1',true) THEN RAISE EXCEPTION 'T39'; END IF;
 IF mmh_cs_v022_fixture.account_action(admin,a,5,'enable')<>6 THEN RAISE EXCEPTION 'T40'; END IF;
 IF mmh_cs_v022_fixture.admit(sa4,'2001:db8::1',true) THEN RAISE EXCEPTION 'T41'; END IF;
 IF NOT mmh_cs_v022_fixture.authorize(sb,'192.0.2.10',true) THEN RAISE EXCEPTION 'T42'; END IF;
 BEGIN PERFORM * FROM mmh_cs_v022_fixture.read_and_prune(sb);RAISE EXCEPTION 'T43';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM mmh_cs_v022_fixture.admit(sb,'192.0.2.10',false);
 IF NOT EXISTS(SELECT 1 FROM mmh_cs_v022_fixture.login_log WHERE observed_ip IS NULL AND outcome='denied') THEN RAISE EXCEPTION 'T44'; END IF;
 INSERT INTO mmh_cs_v022_fixture.login_log(staff_id,observed_ip,outcome,at) VALUES(a,'192.0.2.10','denied',clock_timestamp()-interval '8 days');
 INSERT INTO mmh_cs_v022_fixture.login_log(staff_id,observed_ip,outcome) SELECT a,'192.0.2.10','allowed' FROM generate_series(1,205);
 SELECT count(*) INTO n FROM mmh_cs_v022_fixture.read_and_prune(admin);
 IF n<>200 THEN RAISE EXCEPTION 'T45'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_cs_v022_fixture.login_log WHERE at<clock_timestamp()-interval '7 days') THEN RAISE EXCEPTION 'T46'; END IF;
 IF (SELECT state FROM mmh_cs_v022_fixture.reset_operation WHERE id=op) IS DISTINCT FROM 'complete' THEN RAISE EXCEPTION 'T47'; END IF;
 IF (SELECT count(*) FROM mmh_cs_v022_fixture.audit WHERE staff_id=a)<>5 THEN RAISE EXCEPTION 'T48'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mmh_cs_v022_fixture' AND c.relkind='r' AND c.relrowsecurity)<>6 THEN RAISE EXCEPTION 'T49'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mmh_cs_v022_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T50'; END IF;
END $test$;
ROLLBACK;
SELECT to_regnamespace('mmh_cs_v022_fixture') IS NULL AS fixture_schema_removed;
