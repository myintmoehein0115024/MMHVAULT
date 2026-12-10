-- M004 V2 unified closed storage contract candidate, NOT a migration.
-- No real owner/ledger access, no grant/policy, no admission creation endpoint.
-- Prepared only; execute only after separately approved isolated review.
BEGIN;
SET LOCAL statement_timeout='5s';
CREATE SCHEMA m004_admission_window_qa;
REVOKE ALL ON SCHEMA m004_admission_window_qa FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE m004_admission_window_qa.owner_gate(
 owner uuid PRIMARY KEY, issued_seq bigint NOT NULL DEFAULT 0 CHECK(issued_seq>=0),
 admission_seq bigint NOT NULL DEFAULT 0 CHECK(admission_seq>=0),
 CHECK(owner<>'00000000-0000-0000-0000-000000000000')
);
-- Closed producer fixture below, no actual authenticated producer.
-- No caller-created owner, arbitrary admission or raw payload storage.
CREATE TABLE m004_admission_window_qa.admissions(
 owner uuid NOT NULL REFERENCES m004_admission_window_qa.owner_gate(owner) ON DELETE CASCADE,
 admission_id uuid NOT NULL, admission_ordinal bigint NOT NULL CHECK(admission_ordinal>0), request_binding text NOT NULL CHECK(request_binding ~ '^[0-9a-f]{64}$'),
 expected_config_stamp text NOT NULL CHECK(length(expected_config_stamp) BETWEEN 1 AND 64),
 expected_nested_revision bigint NOT NULL CHECK(expected_nested_revision BETWEEN 0 AND 9007199254740991),
 intent jsonb NOT NULL CHECK((jsonb_typeof(intent)='object' AND intent ?& ARRAY['ids','canonical','path'] AND (intent-ARRAY['ids','canonical','path'])='{}'::jsonb AND octet_length(intent::text)<=32768) IS TRUE),
 expires_at timestamptz NOT NULL,
 used_seq bigint, used_operation uuid,
 PRIMARY KEY(owner,admission_id), UNIQUE(owner,admission_ordinal), UNIQUE(owner,admission_ordinal,admission_id), UNIQUE(owner,used_seq),
 CHECK((used_seq IS NULL AND used_operation IS NULL) OR (used_seq IS NOT NULL AND used_seq>0 AND used_operation IS NOT NULL))
);
CREATE TABLE m004_admission_window_qa.operations(
 owner uuid NOT NULL REFERENCES m004_admission_window_qa.owner_gate(owner) ON DELETE CASCADE,
 issued_seq bigint NOT NULL CHECK(issued_seq>0), operation_id uuid NOT NULL, admission_id uuid NOT NULL,
 admission_ordinal bigint NOT NULL CHECK(admission_ordinal>0),
 request_binding text NOT NULL CHECK(request_binding ~ '^[0-9a-f]{64}$'),
 expected_config_stamp text NOT NULL CHECK(length(expected_config_stamp) BETWEEN 1 AND 64),
 expected_nested_revision bigint NOT NULL CHECK(expected_nested_revision BETWEEN 0 AND 9007199254740991),
 intent jsonb NOT NULL CHECK((jsonb_typeof(intent)='object' AND intent ?& ARRAY['ids','canonical','path'] AND (intent-ARRAY['ids','canonical','path'])='{}'::jsonb AND jsonb_typeof(intent->'ids')='object' AND jsonb_typeof(intent->'canonical')='object' AND jsonb_typeof(intent->'path')='array' AND jsonb_array_length(intent->'path')<=64 AND octet_length(intent::text)<=32768) IS TRUE),
 expires_at timestamptz NOT NULL, state text NOT NULL, revision bigint NOT NULL,
 record_id bigint CHECK(record_id>0), finished_at timestamptz,
 PRIMARY KEY(owner,issued_seq), UNIQUE(owner,operation_id), UNIQUE(owner,admission_id), UNIQUE(record_id),
 FOREIGN KEY(owner,admission_ordinal,admission_id) REFERENCES m004_admission_window_qa.admissions(owner,admission_ordinal,admission_id) ON DELETE NO ACTION,
 CHECK((state='issued' AND revision=1 AND record_id IS NULL AND finished_at IS NULL)
 OR (state='claiming' AND revision=2 AND record_id IS NULL AND finished_at IS NULL)
 OR (state='ledger-confirmed' AND revision=3 AND record_id IS NOT NULL AND finished_at IS NULL)
 OR (state='association-confirmed' AND revision=4 AND record_id IS NOT NULL AND finished_at IS NOT NULL))
);
ALTER TABLE m004_admission_window_qa.owner_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_admission_window_qa.owner_gate FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_admission_window_qa.admissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_admission_window_qa.admissions FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_admission_window_qa.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_admission_window_qa.operations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_admission_window_qa FROM PUBLIC,anon,authenticated,service_role;
-- Existing admission only; exact replay returns the same key if still present.
-- Missing/retired admission or operation never recreated. Capacity 4 is a
-- fixture value only. Actual capacity, admission expiry issuance/cleanup,
-- deletion/tombstone policy, owner lifecycle and driver remain gated.
CREATE FUNCTION m004_admission_window_qa.issue(
 p_owner uuid,p_ordinal bigint,p_admission uuid,p_binding text,p_stamp text,p_revision bigint,p_intent jsonb
) RETURNS TABLE(issued_seq text,operation_id uuid)
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE a m004_admission_window_qa.admissions%ROWTYPE; s bigint; o uuid;
BEGIN
 SELECT g.issued_seq INTO s FROM m004_admission_window_qa.owner_gate g WHERE g.owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 SELECT * INTO a FROM m004_admission_window_qa.admissions x WHERE x.owner=p_owner AND x.admission_ordinal=p_ordinal AND x.admission_id=p_admission FOR UPDATE;
 IF NOT FOUND OR a.request_binding IS DISTINCT FROM p_binding OR a.expected_config_stamp IS DISTINCT FROM p_stamp
 OR a.expected_nested_revision IS DISTINCT FROM p_revision OR a.intent IS DISTINCT FROM p_intent THEN RAISE EXCEPTION 'Admission unavailable'; END IF;
 IF a.used_seq IS NOT NULL THEN
  RETURN QUERY SELECT r.issued_seq::text,r.operation_id FROM m004_admission_window_qa.operations r
  WHERE r.owner=p_owner AND r.issued_seq=a.used_seq AND r.operation_id=a.used_operation AND r.admission_ordinal=p_ordinal AND r.admission_id=p_admission AND r.request_binding=p_binding
  AND r.expected_config_stamp=a.expected_config_stamp AND r.expected_nested_revision=a.expected_nested_revision AND r.intent=a.intent;
  IF NOT FOUND THEN RAISE EXCEPTION 'Issued operation unavailable'; END IF;
  RETURN;
 END IF;
 IF a.expires_at<=clock_timestamp() OR s=9223372036854775807 THEN RAISE EXCEPTION 'Admission expired or capacity'; END IF;
 IF (SELECT count(*) FROM m004_admission_window_qa.operations r WHERE r.owner=p_owner)>=4 THEN RAISE EXCEPTION 'Fixture capacity'; END IF;
 s:=s+1;o:=pg_catalog.gen_random_uuid();
 UPDATE m004_admission_window_qa.owner_gate g SET issued_seq=s WHERE g.owner=p_owner;
 INSERT INTO m004_admission_window_qa.operations(owner,issued_seq,operation_id,admission_id,admission_ordinal,request_binding,expected_config_stamp,expected_nested_revision,intent,expires_at,state,revision)
 VALUES(p_owner,s,o,p_admission,p_ordinal,p_binding,p_stamp,p_revision,p_intent,a.expires_at,'issued',1);
 UPDATE m004_admission_window_qa.admissions x SET used_seq=s,used_operation=o WHERE x.owner=p_owner AND x.admission_ordinal=p_ordinal AND x.admission_id=p_admission AND x.used_seq IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Admission consumed'; END IF;
 RETURN QUERY SELECT s::text,o;
END $fn$;
CREATE FUNCTION m004_admission_window_qa.claim(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM 1 FROM m004_admission_window_qa.owner_gate WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE m004_admission_window_qa.operations SET state='claiming',revision=2
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding
 AND state='issued' AND revision=1 AND expires_at>clock_timestamp();
 RETURN FOUND;
END $fn$;
-- Trusted adapter must already hold config/gate/receipt locks and commit in
-- the SAME transaction as original native INSERT. Function alone is not proof.
CREATE FUNCTION m004_admission_window_qa.record_ledger(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text,p_id text)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE v bigint;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,18}$' THEN RAISE EXCEPTION 'Exact ID required'; END IF;
 v:=p_id::bigint;
 PERFORM 1 FROM m004_admission_window_qa.owner_gate WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 UPDATE m004_admission_window_qa.operations SET state='ledger-confirmed',revision=3,record_id=v
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding AND state='claiming' AND revision=2 AND record_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim mismatch'; END IF;
 RETURN v::text;
END $fn$;
CREATE FUNCTION m004_admission_window_qa.confirm_association(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text,p_id text)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,18}$' THEN RAISE EXCEPTION 'Exact ID required'; END IF;
 PERFORM 1 FROM m004_admission_window_qa.owner_gate WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 UPDATE m004_admission_window_qa.operations SET state='association-confirmed',revision=4,finished_at=clock_timestamp()
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding
 AND record_id=p_id::bigint AND state='ledger-confirmed' AND revision=3;
 IF NOT FOUND THEN RAISE EXCEPTION 'Association mismatch'; END IF;
 RETURN true;
END $fn$;
CREATE FUNCTION m004_admission_window_qa.read_pending(p_owner uuid,p_after bigint DEFAULT NULL,p_limit integer DEFAULT 20)
 RETURNS TABLE(owner text,issued_seq text,operation_id uuid,state text,revision text,record_id text,intent jsonb,expected_config_stamp text,expected_nested_revision text)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT r.owner::text,r.issued_seq::text,r.operation_id,r.state,r.revision::text,r.record_id::text,r.intent,r.expected_config_stamp,r.expected_nested_revision::text
 FROM m004_admission_window_qa.operations r
 WHERE r.owner=p_owner AND r.state IN ('issued','claiming','ledger-confirmed') AND (p_after IS NULL OR r.issued_seq>p_after)
 ORDER BY r.issued_seq LIMIT greatest(1,least(coalesce(p_limit,20),50))
$fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_admission_window_qa FROM PUBLIC,anon,authenticated,service_role;
-- No live retirement or real account deletion.
-- Old reserve-on-missing API is intentionally absent. No public grant.

-- Different protocol version; not compatible with the prior UUID-only adapters.
-- Expected high-water mark is a trusted one-time CAS, not a user authorization.
-- No caller-selected admission UUID or ordinal. Do not refresh expected mark
-- or retry producer after a lost reply. Reconciliation is read-only.
CREATE FUNCTION m004_admission_window_qa.produce(p_owner uuid,p_expected bigint,p_binding text,p_stamp text,p_revision bigint,p_intent jsonb)
 RETURNS TABLE(admission_ordinal text,admission_id uuid)
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE v bigint; u uuid;
BEGIN
 SELECT g.admission_seq INTO v FROM m004_admission_window_qa.owner_gate g WHERE g.owner=p_owner FOR UPDATE;
 IF NOT FOUND OR v IS DISTINCT FROM p_expected OR v=9223372036854775807 THEN RAISE EXCEPTION 'Admission source unavailable'; END IF;
 IF (SELECT count(*) FROM m004_admission_window_qa.admissions a WHERE a.owner=p_owner)>=5 THEN RAISE EXCEPTION 'Admission fixture capacity';END IF;
 v:=v+1;u:=pg_catalog.gen_random_uuid();
 UPDATE m004_admission_window_qa.owner_gate SET admission_seq=v WHERE owner=p_owner;
 INSERT INTO m004_admission_window_qa.admissions(owner,admission_id,admission_ordinal,request_binding,expected_config_stamp,expected_nested_revision,intent,expires_at)
 VALUES(p_owner,u,v,p_binding,p_stamp,p_revision,p_intent,clock_timestamp()+interval '10 minutes');
 RETURN QUERY SELECT v::text,u;
END $fn$;

-- One statement, original snapshot only, no current config. This is internal
-- data for a trusted read adapter, not a public RPC or current-session proof.
CREATE FUNCTION m004_admission_window_qa.read_original(p_owner uuid,p_ordinal bigint,p_admission uuid)
 RETURNS TABLE(owner text,admission_ordinal text,admission_id uuid,issued_seq text,operation_id uuid,state text,revision text)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT a.owner::text,a.admission_ordinal::text,a.admission_id,r.issued_seq::text,r.operation_id,r.state,r.revision::text
 FROM m004_admission_window_qa.admissions a JOIN m004_admission_window_qa.operations r
 ON r.owner=a.owner AND r.admission_ordinal=a.admission_ordinal AND r.admission_id=a.admission_id
 AND r.issued_seq=a.used_seq AND r.operation_id=a.used_operation AND r.request_binding=a.request_binding
 AND r.expected_config_stamp=a.expected_config_stamp AND r.expected_nested_revision=a.expected_nested_revision AND r.intent=a.intent
 WHERE a.owner=p_owner AND a.admission_ordinal=p_ordinal AND a.admission_id=p_admission
$fn$;

-- All fixture mutation paths take owner gate first. At most two admissions per
-- call, retain all unknown/unfinished/corrupt states. Never reset either mark.
-- 90 days and batch 2, cap 5/4 are exercise values only.
CREATE FUNCTION m004_admission_window_qa.retire_window(p_owner uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE a m004_admission_window_qa.admissions%ROWTYPE; r m004_admission_window_qa.operations%ROWTYPE; n integer:=0; cutoff timestamptz; now_at timestamptz;
BEGIN
 PERFORM 1 FROM m004_admission_window_qa.owner_gate WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN 0;END IF;
 now_at:=clock_timestamp();cutoff:=now_at-interval '90 days';
 FOR a IN SELECT x.* FROM m004_admission_window_qa.admissions x WHERE x.owner=p_owner ORDER BY x.admission_ordinal FOR UPDATE LOOP
  EXIT WHEN n>=2;
  SELECT * INTO r FROM m004_admission_window_qa.operations x WHERE x.owner=p_owner AND x.admission_id=a.admission_id FOR UPDATE;
  IF NOT FOUND THEN
   IF a.used_seq IS NOT NULL OR a.used_operation IS NOT NULL OR a.expires_at>now_at THEN CONTINUE;END IF;
  ELSE
   IF a.used_seq IS DISTINCT FROM r.issued_seq OR a.used_operation IS DISTINCT FROM r.operation_id
    OR a.admission_ordinal IS DISTINCT FROM r.admission_ordinal OR a.request_binding IS DISTINCT FROM r.request_binding
    OR a.expected_config_stamp IS DISTINCT FROM r.expected_config_stamp OR a.expected_nested_revision IS DISTINCT FROM r.expected_nested_revision
    OR a.intent IS DISTINCT FROM r.intent OR r.state<>'association-confirmed' OR r.revision<>4
    OR r.finished_at IS NULL OR r.finished_at>cutoff THEN CONTINUE;END IF;
   DELETE FROM m004_admission_window_qa.operations WHERE owner=p_owner AND issued_seq=r.issued_seq;
   IF NOT FOUND THEN RAISE EXCEPTION 'Retirement operation conflict';END IF;
  END IF;
  DELETE FROM m004_admission_window_qa.admissions WHERE owner=p_owner AND admission_ordinal=a.admission_ordinal AND admission_id=a.admission_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Retirement admission conflict';END IF;
  n:=n+1;
 END LOOP;
 RETURN n;
END $fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_admission_window_qa FROM PUBLIC,anon,authenticated,service_role;

DO $test$
DECLARE
 a constant uuid:='00000000-0000-4000-8000-000000000101';b constant uuid:='00000000-0000-4000-8000-000000000102';
 missing constant uuid:='00000000-0000-4000-8000-000000000103';
 h constant text:=repeat('a',64);
 i constant jsonb:='{"ids":{"type":"expense","transaction":"expense-tx","category":"dining"},"canonical":{"type":"Expense","group":"Expense","category":"Dining"},"path":[{"id":"breakfast","name":"Breakfast"}]}';
 base constant bigint:=9007199254740992;
 ad bigint[]:=ARRAY[]::bigint[]; au uuid[]:=ARRAY[]::uuid[]; os bigint[]:=ARRAY[]::bigint[]; ou uuid[]:=ARRAY[]::uuid[];
 x bigint; u uuid; s bigint; o uuid; bx bigint; bu uuid; k integer; n integer; blocked boolean;
BEGIN
 INSERT INTO m004_admission_window_qa.owner_gate(owner,issued_seq,admission_seq) VALUES(a,base,base),(b,0,0);
 -- W01 server-issued monotonic exact admission and separate owner.
 SELECT admission_ordinal::bigint,admission_id INTO bx,bu FROM m004_admission_window_qa.produce(b,0,h,'original',0,i);
 IF bx IS DISTINCT FROM 1::bigint OR bu IS NULL THEN RAISE EXCEPTION 'W01 other owner';END IF;
 FOR k IN 1..5 LOOP
  SELECT admission_ordinal::bigint,admission_id INTO x,u FROM m004_admission_window_qa.produce(a,base+k-1,h,'original',0,i);
  IF x IS DISTINCT FROM base+k OR u IS NULL OR u=ANY(au) THEN RAISE EXCEPTION 'W01 exact producer';END IF;
  ad:=array_append(ad,x);au:=array_append(au,u);
 END LOOP;
 -- W02 old producer CAS is refused, including after unknown response.
 blocked:=false;
 BEGIN PERFORM m004_admission_window_qa.produce(a,base,h,'original',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission source unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'W02 stale producer';END IF;
 -- W03 bounded admission window.
 blocked:=false;
 BEGIN PERFORM m004_admission_window_qa.produce(a,base+5,h,'original',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission fixture capacity' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked OR (SELECT admission_seq FROM m004_admission_window_qa.owner_gate WHERE owner=a)<>base+5 THEN RAISE EXCEPTION 'W03 capacity';END IF;
 -- W04 consume exact ordinal/UUID only; no cross-owner or wrong ordinal match.
 blocked:=false;
 BEGIN PERFORM m004_admission_window_qa.issue(a,ad[2],au[1],h,'original',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'W04 wrong ordinal';END IF;
 blocked:=false;
 BEGIN PERFORM m004_admission_window_qa.issue(b,ad[1],au[1],h,'original',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'W04 wrong owner';END IF;
 FOR k IN 1..3 LOOP
  SELECT issued_seq::bigint,operation_id INTO s,o FROM m004_admission_window_qa.issue(a,ad[k],au[k],h,'original',0,i);
  IF s IS DISTINCT FROM base+k OR o IS NULL THEN RAISE EXCEPTION 'setup issue';END IF;
  os:=array_append(os,s);ou:=array_append(ou,o);
  IF NOT m004_admission_window_qa.claim(a,s,o,h) THEN RAISE EXCEPTION 'setup claim';END IF;
  IF k<=2 THEN
   PERFORM m004_admission_window_qa.record_ledger(a,s,o,h,(base+10+k)::text);
   PERFORM m004_admission_window_qa.confirm_association(a,s,o,h,(base+10+k)::text);
  END IF;
 END LOOP;
 -- W05 original snapshot reconciliation independent of current configuration.
 IF NOT EXISTS(SELECT 1 FROM m004_admission_window_qa.read_original(a,ad[1],au[1]) WHERE owner=a::text AND issued_seq=os[1]::text AND operation_id=ou[1] AND state='association-confirmed')
 OR EXISTS(SELECT 1 FROM m004_admission_window_qa.read_original(b,ad[1],au[1]))
 OR EXISTS(SELECT 1 FROM m004_admission_window_qa.read_original(a,ad[4],au[4]))
 THEN RAISE EXCEPTION 'W05 original read';END IF;
 -- W06 protect inconsistent source and recent terminal; expire unused fourth.
 UPDATE m004_admission_window_qa.operations SET finished_at=clock_timestamp()-interval '100 days' WHERE owner=a AND issued_seq=os[1];
 UPDATE m004_admission_window_qa.admissions SET request_binding=repeat('b',64) WHERE owner=a AND admission_ordinal=ad[1];
 UPDATE m004_admission_window_qa.admissions SET expires_at=clock_timestamp()-interval '1 second' WHERE owner=a AND admission_ordinal=ad[4];
 IF EXISTS(SELECT 1 FROM m004_admission_window_qa.read_original(a,ad[1],au[1])) THEN RAISE EXCEPTION 'W06 mismatch read';END IF;
 -- W07 injected retirement failure restores both tables.
 blocked:=false;
 BEGIN
  n:=m004_admission_window_qa.retire_window(a);IF n<>1 THEN RAISE EXCEPTION 'W07 expected expired unused only';END IF;
  RAISE EXCEPTION 'fixture rollback';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'fixture rollback' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked OR (SELECT count(*) FROM m004_admission_window_qa.admissions WHERE owner=a)<>5 OR (SELECT count(*) FROM m004_admission_window_qa.operations WHERE owner=a)<>3 THEN RAISE EXCEPTION 'W07 rollback';END IF;
 -- W08 matching aged terminal and expired unused retire atomically in bounded batch.
 UPDATE m004_admission_window_qa.admissions SET request_binding=h WHERE owner=a AND admission_ordinal=ad[1];
 n:=m004_admission_window_qa.retire_window(a);
 IF n<>2 OR EXISTS(SELECT 1 FROM m004_admission_window_qa.admissions WHERE owner=a AND admission_ordinal IN(ad[1],ad[4]))
 OR EXISTS(SELECT 1 FROM m004_admission_window_qa.operations WHERE owner=a AND issued_seq=os[1])
 OR (SELECT count(*) FROM m004_admission_window_qa.admissions WHERE owner=a)<>3
 OR (SELECT count(*) FROM m004_admission_window_qa.operations WHERE owner=a)<>2
 THEN RAISE EXCEPTION 'W08 joint retirement';END IF;
 -- W09 retired keys cannot issue, claim, read or recreate producer.
 IF m004_admission_window_qa.claim(a,os[1],ou[1],h) OR EXISTS(SELECT 1 FROM m004_admission_window_qa.read_original(a,ad[1],au[1])) THEN RAISE EXCEPTION 'W09 retired operation';END IF;
 FOR k IN 1..4 LOOP
  IF k NOT IN(1,4) THEN CONTINUE;END IF;
  blocked:=false;
  BEGIN PERFORM m004_admission_window_qa.issue(a,ad[k],au[k],h,'original',0,i);
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission unavailable' THEN RAISE;END IF;blocked:=true;END;
  IF NOT blocked THEN RAISE EXCEPTION 'W09 retired admission';END IF;
 END LOOP;
 blocked:=false;
 BEGIN PERFORM m004_admission_window_qa.produce(a,base,h,'original',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission source unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'W09 retired producer';END IF;
 -- W10 marks advance, never recycle, and other owner remains untouched.
 SELECT admission_ordinal::bigint,admission_id INTO x,u FROM m004_admission_window_qa.produce(a,base+5,h,'new',1,i);
 IF x IS DISTINCT FROM base+6 OR u IS NULL OR u=ANY(au) THEN RAISE EXCEPTION 'W10 new admission';END IF;
 SELECT issued_seq::bigint,operation_id INTO s,o FROM m004_admission_window_qa.issue(a,x,u,h,'new',1,i);
 IF s IS DISTINCT FROM base+4 OR o IS NULL OR o=ANY(ou) THEN RAISE EXCEPTION 'W10 new operation';END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_admission_window_qa.admissions WHERE owner=b AND admission_ordinal=bx AND admission_id=bu) THEN RAISE EXCEPTION 'W10 other owner';END IF;
 -- W11 preserve recent terminal, unknown claim and live admissions.
 n:=m004_admission_window_qa.retire_window(a);
 IF n<>0 OR NOT EXISTS(SELECT 1 FROM m004_admission_window_qa.operations WHERE owner=a AND issued_seq=os[2] AND state='association-confirmed')
 OR NOT EXISTS(SELECT 1 FROM m004_admission_window_qa.operations WHERE owner=a AND issued_seq=os[3] AND state='claiming')
 OR NOT EXISTS(SELECT 1 FROM m004_admission_window_qa.admissions WHERE owner=a AND admission_ordinal=ad[5] AND used_seq IS NULL)
 OR NOT EXISTS(SELECT 1 FROM m004_admission_window_qa.operations WHERE owner=a AND issued_seq=s AND state='issued')
 THEN RAISE EXCEPTION 'W11 protected states';END IF;
 -- W12 consumed admission with missing operation is ambiguous, never compact.
 DELETE FROM m004_admission_window_qa.operations WHERE owner=a AND issued_seq=os[2];
 UPDATE m004_admission_window_qa.admissions SET expires_at=clock_timestamp()-interval '100 days' WHERE owner=a AND admission_ordinal=ad[2];
 n:=m004_admission_window_qa.retire_window(a);
 IF n<>0 OR NOT EXISTS(SELECT 1 FROM m004_admission_window_qa.admissions WHERE owner=a AND admission_ordinal=ad[2] AND used_seq=os[2])
 THEN RAISE EXCEPTION 'W12 ambiguous';END IF;
 -- W13 closure and no definer.
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='m004_admission_window_qa' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE')))
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='m004_admission_window_qa' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))
 THEN RAISE EXCEPTION 'W13 ACL';END IF;
END $test$;
SELECT 'M004 admission window: 13 assertion groups completed' AS result;
ROLLBACK;
