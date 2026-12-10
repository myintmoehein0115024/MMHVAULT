-- V0.7.8 rollback-only synthetic upload quota and recovery acceptance.
-- Do not deploy. Run once only after explicit approval in Auth-Staging.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA cs_v078_fixture;
REVOKE ALL ON SCHEMA cs_v078_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v078_fixture.member(id text PRIMARY KEY,epoch integer NOT NULL CHECK(epoch>0),active boolean NOT NULL);
CREATE TABLE cs_v078_fixture.thread(id text PRIMARY KEY,member_id text NOT NULL REFERENCES cs_v078_fixture.member(id),rev integer NOT NULL CHECK(rev>0),active boolean NOT NULL);
CREATE TABLE cs_v078_fixture.quota(period text NOT NULL,subject text NOT NULL,used integer NOT NULL CHECK(used>=0),cap integer NOT NULL CHECK(cap>0 AND used<=cap),PRIMARY KEY(period,subject));
CREATE TABLE cs_v078_fixture.task(id text PRIMARY KEY,member_id text NOT NULL REFERENCES cs_v078_fixture.member(id),thread_id text NOT NULL REFERENCES cs_v078_fixture.thread(id),epoch integer NOT NULL,rev integer NOT NULL,period text NOT NULL,bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 100),deadline integer NOT NULL,fence integer NOT NULL CHECK(fence>0),state text NOT NULL CHECK(state IN ('reserved','dispatched','recovering','committed','aborted')));
CREATE UNIQUE INDEX one_pending ON cs_v078_fixture.task(thread_id) WHERE state IN ('reserved','dispatched','recovering');
CREATE TABLE cs_v078_fixture.receipt(task_id text PRIMARY KEY REFERENCES cs_v078_fixture.task(id),digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),rev integer NOT NULL);
-- Test evidence only, never accept these flags from a production client.
CREATE TABLE cs_v078_fixture.evidence(task_id text PRIMARY KEY REFERENCES cs_v078_fixture.task(id),fence integer NOT NULL,seq integer NOT NULL CHECK(seq>0),stopped boolean NOT NULL,absent boolean NOT NULL);
ALTER TABLE cs_v078_fixture.member ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v078_fixture.thread ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v078_fixture.quota ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v078_fixture.task ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v078_fixture.receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v078_fixture.evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v078_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v078_fixture.reserve(p_member text,p_epoch integer,p_thread text,p_rev integer,p_id text,p_period text,p_bytes integer,p_now integer) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v078_fixture.member%ROWTYPE; t cs_v078_fixture.thread%ROWTYPE; x cs_v078_fixture.task%ROWTYPE; g cs_v078_fixture.quota%ROWTYPE; q cs_v078_fixture.quota%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v078_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR NOT a.active OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v078_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR NOT t.active OR t.member_id<>a.id THEN RETURN 'denied'; END IF;
 IF p_id IS NULL OR p_id !~ '^[A-Za-z0-9_-]{1,64}$' OR p_period IS NULL OR p_period NOT IN ('2026-12','2027-01') OR p_bytes IS NULL OR p_bytes NOT BETWEEN 1 AND 100 OR p_now IS NULL OR p_now NOT BETWEEN 1 AND 1000000 OR p_rev IS NULL THEN RETURN 'invalid'; END IF;
 SELECT * INTO g FROM cs_v078_fixture.quota WHERE period=p_period AND subject='global' FOR UPDATE;
 IF NOT FOUND THEN RETURN 'quota'; END IF;
 SELECT * INTO q FROM cs_v078_fixture.quota WHERE period=p_period AND subject=a.id FOR UPDATE;
 IF NOT FOUND THEN RETURN 'quota'; END IF;
 SELECT * INTO x FROM cs_v078_fixture.task WHERE id=p_id FOR UPDATE;
 IF FOUND THEN
  RETURN CASE WHEN x.member_id=a.id AND x.thread_id=t.id AND x.epoch=p_epoch AND x.rev=p_rev AND x.period=p_period AND x.bytes=p_bytes THEN 'duplicate' ELSE 'conflict' END;
 END IF;
 IF t.rev<>p_rev THEN RETURN 'conflict'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v078_fixture.task WHERE thread_id=t.id AND state IN ('reserved','dispatched','recovering')) THEN RETURN 'busy'; END IF;
 IF g.used+p_bytes>g.cap OR q.used+p_bytes>q.cap THEN RETURN 'quota'; END IF;
 -- Insert before charge: a globally colliding ID across periods cannot double-charge.
 INSERT INTO cs_v078_fixture.task VALUES(p_id,a.id,t.id,p_epoch,p_rev,p_period,p_bytes,p_now+10,1,'reserved') ON CONFLICT(id) DO NOTHING;
 IF NOT FOUND THEN RETURN 'conflict'; END IF;
 UPDATE cs_v078_fixture.quota SET used=used+p_bytes WHERE period=p_period AND subject IN ('global',a.id);
 RETURN 'reserved';
END
$$;
CREATE FUNCTION cs_v078_fixture.dispatch(p_member text,p_epoch integer,p_thread text,p_id text,p_fence integer,p_now integer) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v078_fixture.member%ROWTYPE; t cs_v078_fixture.thread%ROWTYPE; x cs_v078_fixture.task%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v078_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR NOT a.active OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v078_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR NOT t.active OR t.member_id<>a.id THEN RETURN 'denied'; END IF;
 SELECT * INTO x FROM cs_v078_fixture.task WHERE id=p_id AND member_id=a.id AND thread_id=t.id FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF x.epoch IS DISTINCT FROM p_epoch OR x.rev<>t.rev OR x.fence IS DISTINCT FROM p_fence OR p_now IS NULL OR p_now<x.deadline-10 OR p_now>=x.deadline OR x.state<>'reserved' THEN RETURN 'denied'; END IF;
 UPDATE cs_v078_fixture.task SET state='dispatched' WHERE id=x.id;
 RETURN 'dispatched';
END
$$;
CREATE FUNCTION cs_v078_fixture.commit_image(p_member text,p_epoch integer,p_thread text,p_id text,p_fence integer,p_now integer,p_digest text) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v078_fixture.member%ROWTYPE; t cs_v078_fixture.thread%ROWTYPE; x cs_v078_fixture.task%ROWTYPE; r cs_v078_fixture.receipt%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v078_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR NOT a.active OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v078_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR NOT t.active OR t.member_id<>a.id THEN RETURN 'denied'; END IF;
 SELECT * INTO x FROM cs_v078_fixture.task WHERE id=p_id AND member_id=a.id AND thread_id=t.id FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF x.epoch IS DISTINCT FROM p_epoch OR x.fence IS DISTINCT FROM p_fence OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' THEN RETURN 'denied'; END IF;
 IF x.state='committed' THEN
  SELECT * INTO r FROM cs_v078_fixture.receipt WHERE task_id=x.id;
  RETURN CASE WHEN FOUND AND r.digest=p_digest THEN 'duplicate' ELSE 'conflict' END;
 END IF;
 IF x.state<>'dispatched' OR t.rev<>x.rev OR p_now IS NULL OR p_now<x.deadline-10 OR p_now>=x.deadline THEN RETURN 'denied'; END IF;
 INSERT INTO cs_v078_fixture.receipt VALUES(x.id,p_digest,t.rev+1);
 UPDATE cs_v078_fixture.thread SET rev=rev+1 WHERE id=t.id;
 UPDATE cs_v078_fixture.task SET state='committed' WHERE id=x.id;
 RETURN 'committed';
END
$$;
CREATE FUNCTION cs_v078_fixture.claim(p_member text,p_thread text,p_id text,p_now integer) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v078_fixture.member%ROWTYPE; t cs_v078_fixture.thread%ROWTYPE; x cs_v078_fixture.task%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v078_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v078_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR t.member_id<>a.id THEN RETURN 'denied'; END IF;
 SELECT * INTO x FROM cs_v078_fixture.task WHERE id=p_id AND member_id=a.id AND thread_id=t.id FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF x.state IN ('committed','aborted') THEN RETURN x.state; END IF;
 IF p_now IS NULL OR p_now NOT BETWEEN 1 AND 1000000 OR p_now<x.deadline THEN RETURN 'not_due'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v078_fixture.receipt WHERE task_id=x.id) THEN RETURN 'inconsistent'; END IF;
 IF x.state='recovering' THEN RETURN 'recovering'; END IF;
 UPDATE cs_v078_fixture.task SET state='recovering',fence=fence+1 WHERE id=x.id;
 RETURN 'claimed';
END
$$;
CREATE FUNCTION cs_v078_fixture.observe(p_member text,p_thread text,p_id text,p_fence integer,p_seq integer,p_stopped boolean,p_absent boolean) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v078_fixture.member%ROWTYPE; t cs_v078_fixture.thread%ROWTYPE; x cs_v078_fixture.task%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v078_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v078_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR t.member_id<>a.id THEN RETURN 'denied'; END IF;
 SELECT * INTO x FROM cs_v078_fixture.task WHERE id=p_id AND member_id=a.id AND thread_id=t.id FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF x.state<>'recovering' OR x.fence IS DISTINCT FROM p_fence OR p_seq IS NULL OR p_seq<1 OR p_stopped IS NULL OR p_absent IS NULL THEN RETURN 'denied'; END IF;
 INSERT INTO cs_v078_fixture.evidence AS e VALUES(x.id,p_fence,p_seq,p_stopped,p_absent)
 ON CONFLICT(task_id) DO UPDATE SET fence=excluded.fence,seq=excluded.seq,stopped=excluded.stopped,absent=excluded.absent WHERE e.fence=excluded.fence AND e.seq<excluded.seq;
 IF NOT FOUND THEN RETURN 'stale'; END IF;
 RETURN 'observed';
END
$$;
CREATE FUNCTION cs_v078_fixture.finish(p_member text,p_thread text,p_id text,p_fence integer,p_seq integer) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v078_fixture.member%ROWTYPE; t cs_v078_fixture.thread%ROWTYPE; x cs_v078_fixture.task%ROWTYPE; e cs_v078_fixture.evidence%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v078_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v078_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR t.member_id<>a.id THEN RETURN 'denied'; END IF;
 SELECT * INTO x FROM cs_v078_fixture.task WHERE id=p_id AND member_id=a.id AND thread_id=t.id FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF x.fence IS DISTINCT FROM p_fence THEN RETURN 'denied'; END IF;
 IF x.state='aborted' THEN RETURN 'aborted'; END IF;
 IF x.state<>'recovering' THEN RETURN 'denied'; END IF;
 IF EXISTS(SELECT 1 FROM cs_v078_fixture.receipt WHERE task_id=x.id) THEN RETURN 'inconsistent'; END IF;
 SELECT * INTO e FROM cs_v078_fixture.evidence WHERE task_id=x.id FOR UPDATE;
 IF NOT FOUND OR e.fence IS DISTINCT FROM p_fence OR e.seq IS DISTINCT FROM p_seq OR NOT e.stopped OR NOT e.absent THEN RETURN 'unverified'; END IF;
 UPDATE cs_v078_fixture.task SET state='aborted' WHERE id=x.id;
 RETURN 'aborted';
END
$$;
CREATE FUNCTION cs_v078_fixture.read_receipt(p_member text,p_epoch integer,p_thread text,p_id text) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE a cs_v078_fixture.member%ROWTYPE; t cs_v078_fixture.thread%ROWTYPE; x cs_v078_fixture.task%ROWTYPE;
BEGIN
 SELECT * INTO a FROM cs_v078_fixture.member WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR NOT a.active OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 SELECT * INTO t FROM cs_v078_fixture.thread WHERE id=p_thread FOR UPDATE;
 IF NOT FOUND OR NOT t.active OR t.member_id<>a.id THEN RETURN 'denied'; END IF;
 SELECT * INTO x FROM cs_v078_fixture.task WHERE id=p_id AND member_id=a.id AND thread_id=t.id FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF x.epoch IS DISTINCT FROM p_epoch THEN RETURN 'denied'; END IF;
 RETURN x.state;
END
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v078_fixture FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v078_fixture.member VALUES ('m1',1,true),('m2',1,true),('m3',1,true);
INSERT INTO cs_v078_fixture.thread VALUES ('t1','m1',1,true),('t2','m2',1,true),('t3','m3',1,true);
INSERT INTO cs_v078_fixture.quota SELECT p,s,0,CASE WHEN s='global' THEN 180 ELSE 100 END FROM unnest(ARRAY['2026-12','2027-01']) p CROSS JOIN unnest(ARRAY['global','m1','m2','m3']) s;
DO $test$
BEGIN
 IF (cs_v078_fixture.reserve('m2',1,'t1',1,'a','2026-12',60,1000) IS NOT DISTINCT FROM 'denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 1: cross owner'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',1,'../x','2026-12',60,1000) IS NOT DISTINCT FROM 'invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 2: malformed ID'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',2,'a','2026-12',60,1000) IS NOT DISTINCT FROM 'conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 3: stale revision'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',1,'a','2026-12',101,1000) IS NOT DISTINCT FROM 'invalid') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 4: size cap'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',1,'a','2026-12',60,1000) IS NOT DISTINCT FROM 'reserved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 5: first reserve'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',1,'a','2026-12',60,1000) IS NOT DISTINCT FROM 'duplicate') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 6: same operation'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',1,'a','2026-12',61,1000) IS NOT DISTINCT FROM 'conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 7: changed size'; END IF;
 IF ((SELECT used FROM cs_v078_fixture.quota WHERE period='2026-12' AND subject='global')=60) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 8: no duplicate charge'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',1,'b','2026-12',60,1000) IS NOT DISTINCT FROM 'busy') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 9: pending blocks other ID'; END IF;
 IF (cs_v078_fixture.dispatch('m1',1,'t1','a',2,1000) IS NOT DISTINCT FROM 'denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 10: wrong fence'; END IF;
 IF (cs_v078_fixture.dispatch('m1',1,'t1','a',1,1000) IS NOT DISTINCT FROM 'dispatched') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 11: dispatch'; END IF;
 IF (cs_v078_fixture.dispatch('m1',1,'t1','a',1,1000) IS NOT DISTINCT FROM 'denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 12: repeat dispatch'; END IF;
 IF (cs_v078_fixture.claim('m1','t1','a',1009) IS NOT DISTINCT FROM 'not_due') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 13: not expired'; END IF;
 IF (cs_v078_fixture.commit_image('m1',1,'t1','a',1,1010,repeat('a',64)) IS NOT DISTINCT FROM 'denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 14: expired commit'; END IF;
 IF (cs_v078_fixture.claim('m1','t1','a',1010) IS NOT DISTINCT FROM 'claimed') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 15: recover expired'; END IF;
 IF ((SELECT fence FROM cs_v078_fixture.task WHERE id='a')=2) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 16: fence increment'; END IF;
 IF (cs_v078_fixture.finish('m1','t1','a',2,1) IS NOT DISTINCT FROM 'unverified') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 17: missing evidence'; END IF;
 IF (cs_v078_fixture.observe('m1','t1','a',1,1,true,true) IS NOT DISTINCT FROM 'denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 18: old fence'; END IF;
 IF (cs_v078_fixture.observe('m1','t1','a',2,1,false,true) IS NOT DISTINCT FROM 'observed') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 19: absent but writer active'; END IF;
 IF (cs_v078_fixture.finish('m1','t1','a',2,1) IS NOT DISTINCT FROM 'unverified') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 20: absence alone insufficient'; END IF;
 IF (cs_v078_fixture.observe('m1','t1','a',2,2,true,false) IS NOT DISTINCT FROM 'observed') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 21: stopped but object exists'; END IF;
 IF (cs_v078_fixture.finish('m1','t1','a',2,2) IS NOT DISTINCT FROM 'unverified') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 22: stop alone insufficient'; END IF;
 IF (cs_v078_fixture.observe('m1','t1','a',2,1,true,true) IS NOT DISTINCT FROM 'stale') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 23: older observation blocked'; END IF;
 IF (cs_v078_fixture.observe('m1','t1','a',2,3,true,true) IS NOT DISTINCT FROM 'observed') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 24: both confirmed'; END IF;
 IF (cs_v078_fixture.finish('m1','t1','a',2,2) IS NOT DISTINCT FROM 'unverified') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 25: stale observation cannot finalize'; END IF;
 IF (cs_v078_fixture.finish('m1','t1','a',2,3) IS NOT DISTINCT FROM 'aborted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 26: finalize recovery'; END IF;
 IF (cs_v078_fixture.finish('m1','t1','a',2,3) IS NOT DISTINCT FROM 'aborted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 27: duplicate finalize'; END IF;
 IF (cs_v078_fixture.commit_image('m1',1,'t1','a',1,1000,repeat('a',64)) IS NOT DISTINCT FROM 'denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 28: late commit cannot resurrect'; END IF;
 IF (cs_v078_fixture.read_receipt('m1',1,'t1','a') IS NOT DISTINCT FROM 'aborted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 29: aborted receipt'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',1,'a','2026-12',60,1000) IS NOT DISTINCT FROM 'duplicate') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 30: terminal ID no resurrection'; END IF;
 IF ((SELECT used FROM cs_v078_fixture.quota WHERE period='2026-12' AND subject='m1')=60) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 31: terminal retained charge'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',1,'b','2026-12',40,1011) IS NOT DISTINCT FROM 'reserved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 32: new request after cleanup'; END IF;
 IF (cs_v078_fixture.dispatch('m1',1,'t1','b',1,1011) IS NOT DISTINCT FROM 'dispatched') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 33: new dispatch'; END IF;
 IF (cs_v078_fixture.commit_image('m1',1,'t1','b',1,1011,repeat('a',64)) IS NOT DISTINCT FROM 'committed') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 34: commit receipt atomically'; END IF;
 IF (cs_v078_fixture.commit_image('m1',1,'t1','b',1,1012,repeat('a',64)) IS NOT DISTINCT FROM 'duplicate') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 35: same digest idempotent'; END IF;
 IF (cs_v078_fixture.commit_image('m1',1,'t1','b',1,1012,repeat('b',64)) IS NOT DISTINCT FROM 'conflict') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 36: changed digest rejected'; END IF;
 IF (cs_v078_fixture.claim('m1','t1','b',1021) IS NOT DISTINCT FROM 'committed') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 37: committed preserved'; END IF;
 IF ((SELECT count(*) FROM cs_v078_fixture.receipt)=1 AND (SELECT rev FROM cs_v078_fixture.thread WHERE id='t1')=2) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 38: one message and revision'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',2,'c','2026-12',1,1022) IS NOT DISTINCT FROM 'quota') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 39: actor cap'; END IF;
 IF (cs_v078_fixture.reserve('m2',1,'t2',1,'d','2026-12',80,1022) IS NOT DISTINCT FROM 'reserved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 40: second owner'; END IF;
 IF (cs_v078_fixture.reserve('m3',1,'t3',1,'e','2026-12',1,1022) IS NOT DISTINCT FROM 'quota') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 41: global cap'; END IF;
 IF (cs_v078_fixture.reserve('m2',1,'t2',1,'f','2027-01',1,1022) IS NOT DISTINCT FROM 'busy') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 42: month cannot bypass unresolved'; END IF;
 IF (cs_v078_fixture.read_receipt('m2',1,'t2','b') IS NOT DISTINCT FROM 'denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 43: other member cannot read'; END IF;
 IF (cs_v078_fixture.reserve('m1',1,'t1',2,'g','2027-01',100,1022) IS NOT DISTINCT FROM 'reserved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 44: new month independent'; END IF;
 UPDATE cs_v078_fixture.member SET epoch=2 WHERE id='m2';
 IF (cs_v078_fixture.read_receipt('m2',1,'t2','d')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 45: old epoch denied'; END IF;
 IF (cs_v078_fixture.reserve('m2',2,'t2',1,'f','2027-01',1,1032)='busy') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 46: new epoch cannot bypass pending'; END IF;
 IF (cs_v078_fixture.claim('m2','t2','d',1032)='claimed') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 47: worker can claim revoked task'; END IF;
 IF (cs_v078_fixture.read_receipt('m2',2,'t2','d')='denied') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 48: old receipt hidden from new epoch'; END IF;
 IF (cs_v078_fixture.observe('m2','t2','d',2,1,true,true)='observed') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 49: worker evidence'; END IF;
 IF (cs_v078_fixture.finish('m2','t2','d',2,1)='aborted') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 50: worker finalization'; END IF;
 IF (cs_v078_fixture.reserve('m2',2,'t2',1,'f','2027-01',1,1033)='reserved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 51: new epoch recovery'; END IF;
 BEGIN
  IF cs_v078_fixture.reserve('m3',1,'t3',1,'rollback','2027-01',10,1034)<>'reserved' THEN RAISE EXCEPTION 'reservation failed'; END IF;
  IF cs_v078_fixture.dispatch('m3',1,'t3','rollback',1,1034)<>'dispatched' THEN RAISE EXCEPTION 'dispatch failed'; END IF;
  IF cs_v078_fixture.commit_image('m3',1,'t3','rollback',1,1034,repeat('c',64))<>'committed' THEN RAISE EXCEPTION 'commit failed'; END IF;
  RAISE SQLSTATE 'P0780' USING MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'P0780' THEN NULL; END;
 IF (NOT EXISTS(SELECT 1 FROM cs_v078_fixture.task WHERE id='rollback') AND NOT EXISTS(SELECT 1 FROM cs_v078_fixture.receipt WHERE task_id='rollback') AND (SELECT used FROM cs_v078_fixture.quota WHERE period='2027-01' AND subject='global')=101 AND (SELECT rev FROM cs_v078_fixture.thread WHERE id='t3')=1) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 52: subtransaction rollback task receipt quota revision'; END IF;
 IF ((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v078_fixture' AND c.relkind='r' AND c.relrowsecurity)=6) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 53: all six RLS flags'; END IF;
 IF ((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v078_fixture' AND NOT p.prosecdef)=7) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 54: all seven invoker functions'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE has_schema_privilege(r.role_name,'cs_v078_fixture','USAGE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 55: no client schema usage'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v078_fixture' AND has_function_privilege(r.role_name,p.oid,'EXECUTE'))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 56: no client function execute'; END IF;
 IF (NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname='cs_v078_fixture' AND c.relkind='r' AND (has_table_privilege(r.role_name,c.oid,'SELECT') OR has_table_privilege(r.role_name,c.oid,'INSERT') OR has_table_privilege(r.role_name,c.oid,'UPDATE') OR has_table_privilege(r.role_name,c.oid,'DELETE')))) IS DISTINCT FROM true THEN RAISE EXCEPTION 'V078 assertion 57: no client table access'; END IF;
END
$test$;
ROLLBACK;
SELECT to_regnamespace('cs_v078_fixture') IS NULL AS fixture_schema_removed;
