-- V0.1.3 synthetic transaction fixture ONLY; not a production migration/API.
-- No external requests. Execute only after approval in Auth-Staging.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
SET LOCAL search_path=pg_catalog;
CREATE SCHEMA mmh_cs_v013_fixture;
REVOKE ALL ON SCHEMA mmh_cs_v013_fixture FROM PUBLIC;
CREATE TABLE mmh_cs_v013_fixture.settings (
 id integer PRIMARY KEY CHECK(id=1), enabled boolean NOT NULL DEFAULT false,
 healthy boolean NOT NULL DEFAULT true, unresolved boolean NOT NULL DEFAULT false,
 paid_allowed boolean NOT NULL DEFAULT false CHECK(NOT paid_allowed),
 epoch bigint NOT NULL DEFAULT 1 CHECK(epoch BETWEEN 1 AND 9007199254740991),
 day_cap integer NOT NULL CHECK(day_cap BETWEEN 1 AND 100),
 month_cap integer NOT NULL CHECK(month_cap BETWEEN day_cap AND 1000),
 member_cap integer NOT NULL CHECK(member_cap BETWEEN 1 AND least(day_cap,20)),
 parallel_cap integer NOT NULL CHECK(parallel_cap BETWEEN 1 AND 3)
);
CREATE TABLE mmh_cs_v013_fixture.thread (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, human boolean NOT NULL DEFAULT false,
 epoch bigint NOT NULL DEFAULT 1, UNIQUE(id,owner_id)
);
CREATE TABLE mmh_cs_v013_fixture.counter (
 bucket text PRIMARY KEY, used integer NOT NULL CHECK(used BETWEEN 0 AND 1000)
);
CREATE TABLE mmh_cs_v013_fixture.request (
 owner_id uuid NOT NULL, request_id uuid NOT NULL, thread_id uuid NOT NULL,
 accepted_at timestamptz NOT NULL, settings_epoch bigint NOT NULL, thread_epoch bigint NOT NULL,
 state text NOT NULL CHECK(state IN ('reserved','mock_complete','suppressed','unknown')),
 PRIMARY KEY(owner_id,request_id),
 FOREIGN KEY(thread_id,owner_id) REFERENCES mmh_cs_v013_fixture.thread(id,owner_id)
);
CREATE UNIQUE INDEX one_active_thread ON mmh_cs_v013_fixture.request(thread_id) WHERE state='reserved';
ALTER TABLE mmh_cs_v013_fixture.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v013_fixture.thread ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v013_fixture.counter ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_cs_v013_fixture.request ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_cs_v013_fixture FROM PUBLIC;
-- Fixture owner executes all assertions. Inputs are synthetic trusted upstream facts.
-- Lock order: settings singleton, then thread. All operations follow that order.
CREATE FUNCTION mmh_cs_v013_fixture.configure(p_epoch bigint,p_enabled boolean,p_healthy boolean,p_day integer,p_month integer,p_member integer,p_parallel integer)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s mmh_cs_v013_fixture.settings%ROWTYPE;
BEGIN
 SELECT * INTO s FROM mmh_cs_v013_fixture.settings x WHERE x.id=1 FOR UPDATE;
 IF p_epoch IS DISTINCT FROM s.epoch THEN RETURN 'revision_conflict'; END IF;
 IF p_enabled IS NULL OR p_healthy IS NULL OR p_day IS NULL OR p_month IS NULL OR p_member IS NULL OR p_parallel IS NULL
 OR p_day NOT BETWEEN 1 AND 100 OR p_month NOT BETWEEN p_day AND 1000 OR p_member NOT BETWEEN 1 AND least(p_day,20)
 OR p_parallel NOT BETWEEN 1 AND 3 THEN RETURN 'invalid_limit'; END IF;
 IF s.unresolved AND p_enabled AND p_healthy THEN RETURN 'unresolved'; END IF;
 UPDATE mmh_cs_v013_fixture.settings SET enabled=p_enabled,healthy=p_healthy,epoch=s.epoch+1,
 day_cap=p_day,month_cap=p_month,member_cap=p_member,parallel_cap=p_parallel WHERE id=1;
 RETURN 'saved';
END $$;
CREATE FUNCTION mmh_cs_v013_fixture.takeover(p_thread uuid,p_owner uuid,p_human boolean)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM 1 FROM mmh_cs_v013_fixture.settings x WHERE x.id=1 FOR UPDATE;
 IF p_human IS NULL THEN RETURN 'invalid'; END IF;
 UPDATE mmh_cs_v013_fixture.thread t SET human=p_human,epoch=t.epoch+1 WHERE t.id=p_thread AND t.owner_id=p_owner;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 RETURN 'saved';
END $$;
CREATE FUNCTION mmh_cs_v013_fixture.reserve(p_owner uuid,p_thread uuid,p_request uuid,p_at timestamptz,p_authorized boolean,p_free boolean,p_knowledge boolean,p_sensitive boolean)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s mmh_cs_v013_fixture.settings%ROWTYPE; t mmh_cs_v013_fixture.thread%ROWTYPE;
 old_thread uuid; d text; m text; u text; k text; n int;
BEGIN
 IF p_authorized IS DISTINCT FROM true OR p_owner IS NULL OR p_thread IS NULL OR p_request IS NULL OR p_at IS NULL OR NOT isfinite(p_at)
 THEN RETURN 'denied'; END IF;
 SELECT * INTO s FROM mmh_cs_v013_fixture.settings x WHERE x.id=1 FOR UPDATE;
 SELECT * INTO t FROM mmh_cs_v013_fixture.thread x WHERE x.id=p_thread AND x.owner_id=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT r.thread_id INTO old_thread FROM mmh_cs_v013_fixture.request r WHERE r.owner_id=p_owner AND r.request_id=p_request;
 IF FOUND THEN RETURN CASE WHEN old_thread=p_thread THEN 'duplicate' ELSE 'request_conflict' END; END IF;
 IF NOT s.enabled OR NOT s.healthy OR s.unresolved OR s.paid_allowed THEN RETURN 'service_unavailable'; END IF;
 IF t.human THEN RETURN 'human_assigned'; END IF;
 IF p_free IS DISTINCT FROM true OR p_knowledge IS DISTINCT FROM true OR p_sensitive IS DISTINCT FROM false THEN RETURN 'unverified'; END IF;
 -- p_at is a synthetic server-clock fixture. Real API must not accept client timestamps.
 d:='d:'||to_char(p_at AT TIME ZONE 'UTC','YYYY-MM-DD');
 m:='m:'||to_char(p_at AT TIME ZONE 'UTC','YYYY-MM');
 u:='u:'||to_char(p_at AT TIME ZONE 'UTC','YYYY-MM-DD')||':'||p_owner::text;
 IF coalesce((SELECT c.used FROM mmh_cs_v013_fixture.counter c WHERE c.bucket=d),0)>=s.day_cap THEN RETURN 'daily_limit'; END IF;
 IF coalesce((SELECT c.used FROM mmh_cs_v013_fixture.counter c WHERE c.bucket=m),0)>=s.month_cap THEN RETURN 'monthly_limit'; END IF;
 IF coalesce((SELECT c.used FROM mmh_cs_v013_fixture.counter c WHERE c.bucket=u),0)>=s.member_cap THEN RETURN 'member_limit'; END IF;
 SELECT count(*) INTO n FROM mmh_cs_v013_fixture.request r WHERE r.state='reserved';
 IF n>=s.parallel_cap OR EXISTS(SELECT 1 FROM mmh_cs_v013_fixture.request r WHERE r.thread_id=p_thread AND r.state='reserved') THEN RETURN 'busy'; END IF;
 INSERT INTO mmh_cs_v013_fixture.request VALUES(p_owner,p_request,p_thread,p_at,s.epoch,t.epoch,'reserved');
 FOREACH k IN ARRAY ARRAY[d,m,u] LOOP
 INSERT INTO mmh_cs_v013_fixture.counter AS c VALUES(k,1) ON CONFLICT(bucket) DO UPDATE SET used=c.used+1;
 END LOOP;
 RETURN 'reserved';
END $$;
CREATE FUNCTION mmh_cs_v013_fixture.finish(p_owner uuid,p_request uuid,p_outcome text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE s mmh_cs_v013_fixture.settings%ROWTYPE; r mmh_cs_v013_fixture.request%ROWTYPE; t mmh_cs_v013_fixture.thread%ROWTYPE; v_state text;
BEGIN
 IF p_outcome IS NULL OR p_outcome NOT IN ('success','failure','unknown') THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM mmh_cs_v013_fixture.settings x WHERE x.id=1 FOR UPDATE;
 SELECT * INTO r FROM mmh_cs_v013_fixture.request x WHERE x.owner_id=p_owner AND x.request_id=p_request;
 IF NOT FOUND THEN RETURN 'unknown_ticket'; END IF;
 IF r.state<>'reserved' THEN RETURN 'already_final'; END IF;
 SELECT * INTO t FROM mmh_cs_v013_fixture.thread x WHERE x.id=r.thread_id AND x.owner_id=r.owner_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'fixture thread missing'; END IF;
 IF p_outcome='unknown' THEN
  v_state:='unknown';
  UPDATE mmh_cs_v013_fixture.settings SET healthy=false,unresolved=true,epoch=s.epoch+1 WHERE id=1;
 ELSIF p_outcome='success' AND s.enabled AND s.healthy AND NOT s.unresolved AND NOT t.human AND s.epoch=r.settings_epoch AND t.epoch=r.thread_epoch
 THEN v_state:='mock_complete';
 ELSE v_state:='suppressed'; END IF;
 UPDATE mmh_cs_v013_fixture.request x SET state=v_state WHERE x.owner_id=p_owner AND x.request_id=p_request;
 -- No delivery, automatic retry or refund. Unknown cannot be cleared by ordinary configuration.
 RETURN v_state;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_cs_v013_fixture FROM PUBLIC;
INSERT INTO mmh_cs_v013_fixture.settings(id,day_cap,month_cap,member_cap,parallel_cap) VALUES(1,3,4,2,2);
INSERT INTO mmh_cs_v013_fixture.thread(id,owner_id) VALUES
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002'),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003'),
 ('10000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001');
DO $test$
DECLARE a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002'; c uuid:='00000000-0000-4000-8000-000000000003';
 ta uuid:='10000000-0000-4000-8000-000000000001'; tb uuid:='10000000-0000-4000-8000-000000000002'; tc uuid:='10000000-0000-4000-8000-000000000003'; ta2 uuid:='10000000-0000-4000-8000-000000000004';
 r1 uuid:='20000000-0000-4000-8000-000000000001'; r2 uuid:='20000000-0000-4000-8000-000000000002'; r3 uuid:='20000000-0000-4000-8000-000000000003'; r4 uuid:='20000000-0000-4000-8000-000000000004'; r5 uuid:='20000000-0000-4000-8000-000000000005';
 t timestamptz:='2026-12-10 12:00:00+00'; e bigint; n int;
BEGIN
 IF mmh_cs_v013_fixture.reserve(a,ta,r1,t,true,true,true,false)<>'service_unavailable' THEN RAISE EXCEPTION 'T01'; END IF;
 IF mmh_cs_v013_fixture.configure(0,true,true,3,4,2,2)<>'revision_conflict' THEN RAISE EXCEPTION 'T02'; END IF;
 IF mmh_cs_v013_fixture.configure(1,true,true,101,200,2,2)<>'invalid_limit' THEN RAISE EXCEPTION 'T03'; END IF;
 IF mmh_cs_v013_fixture.configure(1,true,true,3,2,2,2)<>'invalid_limit' THEN RAISE EXCEPTION 'T04'; END IF;
 IF mmh_cs_v013_fixture.configure(1,true,true,3,4,4,2)<>'invalid_limit' THEN RAISE EXCEPTION 'T05'; END IF;
 IF mmh_cs_v013_fixture.configure(1,true,true,3,4,2,4)<>'invalid_limit' THEN RAISE EXCEPTION 'T06'; END IF;
 IF mmh_cs_v013_fixture.configure(1,true,true,3,4,2,2)<>'saved' THEN RAISE EXCEPTION 'T07'; END IF;
 BEGIN UPDATE mmh_cs_v013_fixture.settings SET paid_allowed=true; RAISE EXCEPTION 'T08'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF mmh_cs_v013_fixture.reserve(a,ta,r1,t,false,true,true,false)<>'denied' THEN RAISE EXCEPTION 'T09'; END IF;
 IF mmh_cs_v013_fixture.reserve(b,ta,r1,t,true,true,true,false)<>'denied' THEN RAISE EXCEPTION 'T10'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta,r1,t,true,false,true,false)<>'unverified' THEN RAISE EXCEPTION 'T11'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta,r1,t,true,true,false,false)<>'unverified' THEN RAISE EXCEPTION 'T12'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta,r1,t,true,true,true,NULL)<>'unverified' THEN RAISE EXCEPTION 'T13'; END IF;
 IF mmh_cs_v013_fixture.takeover(ta,b,true)<>'denied' THEN RAISE EXCEPTION 'T14'; END IF;
 PERFORM mmh_cs_v013_fixture.takeover(ta,a,true);
 IF mmh_cs_v013_fixture.reserve(a,ta,r1,t,true,true,true,false)<>'human_assigned' THEN RAISE EXCEPTION 'T15'; END IF;
 PERFORM mmh_cs_v013_fixture.takeover(ta,a,false);
 IF EXISTS(SELECT 1 FROM mmh_cs_v013_fixture.counter) THEN RAISE EXCEPTION 'T16'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta,r1,t,true,true,true,false)<>'reserved' THEN RAISE EXCEPTION 'T17'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta,r1,t,true,true,true,false)<>'duplicate' THEN RAISE EXCEPTION 'T18'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta2,r1,t,true,true,true,false)<>'request_conflict' THEN RAISE EXCEPTION 'T19'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta,r2,t,true,true,true,false)<>'busy' THEN RAISE EXCEPTION 'T20'; END IF;
 IF mmh_cs_v013_fixture.reserve(b,tb,r1,t,true,true,true,false)<>'reserved' THEN RAISE EXCEPTION 'T21'; END IF;
 IF mmh_cs_v013_fixture.reserve(c,tc,r1,t,true,true,true,false)<>'busy' THEN RAISE EXCEPTION 'T22'; END IF;
 IF (SELECT used FROM mmh_cs_v013_fixture.counter WHERE bucket='d:2026-12-10')<>2 THEN RAISE EXCEPTION 'T23'; END IF;
 PERFORM mmh_cs_v013_fixture.takeover(ta,a,true); PERFORM mmh_cs_v013_fixture.takeover(ta,a,false);
 IF mmh_cs_v013_fixture.finish(a,r1,'success')<>'suppressed' THEN RAISE EXCEPTION 'T24'; END IF;
 IF mmh_cs_v013_fixture.finish(a,r1,'success')<>'already_final' THEN RAISE EXCEPTION 'T25'; END IF;
 IF mmh_cs_v013_fixture.finish(c,r1,'success')<>'unknown_ticket' THEN RAISE EXCEPTION 'T26'; END IF;
 IF mmh_cs_v013_fixture.finish(b,r1,'failure')<>'suppressed' THEN RAISE EXCEPTION 'T27'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta,r2,t,true,true,true,false)<>'reserved' THEN RAISE EXCEPTION 'T28'; END IF;
 IF mmh_cs_v013_fixture.finish(a,r2,'success')<>'mock_complete' THEN RAISE EXCEPTION 'T29'; END IF;
 IF mmh_cs_v013_fixture.reserve(c,tc,r2,t,true,true,true,false)<>'daily_limit' THEN RAISE EXCEPTION 'T30'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta,r3,t+interval '1 day',true,true,true,false)<>'reserved' THEN RAISE EXCEPTION 'T31'; END IF;
 IF mmh_cs_v013_fixture.reserve(b,tb,r2,t+interval '1 day',true,true,true,false)<>'monthly_limit' THEN RAISE EXCEPTION 'T32'; END IF;
 SELECT epoch INTO e FROM mmh_cs_v013_fixture.settings WHERE id=1;
 PERFORM mmh_cs_v013_fixture.configure(e,false,true,3,4,2,2);
 SELECT epoch INTO e FROM mmh_cs_v013_fixture.settings WHERE id=1;
 PERFORM mmh_cs_v013_fixture.configure(e,true,true,3,4,2,2);
 IF mmh_cs_v013_fixture.finish(a,r3,'success')<>'suppressed' THEN RAISE EXCEPTION 'T33'; END IF;
 t:='2027-01-01 00:00:00+00';
 IF mmh_cs_v013_fixture.reserve(a,ta,r4,t,true,true,true,false)<>'reserved' THEN RAISE EXCEPTION 'T34'; END IF;
 PERFORM mmh_cs_v013_fixture.finish(a,r4,'failure');
 IF mmh_cs_v013_fixture.reserve(a,ta,r5,t,true,true,true,false)<>'reserved' THEN RAISE EXCEPTION 'T35'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta2,r1,t,true,true,true,false)<>'request_conflict' THEN RAISE EXCEPTION 'T36'; END IF;
 IF mmh_cs_v013_fixture.reserve(a,ta2,'20000000-0000-4000-8000-000000000006',t,true,true,true,false)<>'member_limit' THEN RAISE EXCEPTION 'T37'; END IF;
 IF mmh_cs_v013_fixture.reserve(b,tb,r3,t,true,true,true,false)<>'reserved' THEN RAISE EXCEPTION 'T38'; END IF;
 IF mmh_cs_v013_fixture.finish(a,r5,'unknown')<>'unknown' THEN RAISE EXCEPTION 'T39'; END IF;
 IF mmh_cs_v013_fixture.finish(b,r3,'success')<>'suppressed' THEN RAISE EXCEPTION 'T40'; END IF;
 IF mmh_cs_v013_fixture.reserve(c,tc,r3,t,true,true,true,false)<>'service_unavailable' THEN RAISE EXCEPTION 'T41'; END IF;
 SELECT epoch INTO e FROM mmh_cs_v013_fixture.settings WHERE id=1;
 IF mmh_cs_v013_fixture.configure(e,true,true,3,4,2,2)<>'unresolved' THEN RAISE EXCEPTION 'T42'; END IF;
 IF (SELECT used FROM mmh_cs_v013_fixture.counter WHERE bucket='m:2027-01')<>3 THEN RAISE EXCEPTION 'T43'; END IF;
 SELECT count(*) INTO n FROM pg_class cl JOIN pg_namespace ns ON ns.oid=cl.relnamespace WHERE ns.nspname='mmh_cs_v013_fixture' AND cl.relkind='r' AND cl.relrowsecurity;
 IF n<>4 THEN RAISE EXCEPTION 'T44'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='mmh_cs_v013_fixture' AND p.prosecdef) THEN RAISE EXCEPTION 'T45'; END IF;
 RAISE NOTICE '45 checks passed only if this block actually executes';
END $test$;
ROLLBACK;
SELECT to_regnamespace('mmh_cs_v013_fixture') IS NULL AS fixture_schema_removed;
