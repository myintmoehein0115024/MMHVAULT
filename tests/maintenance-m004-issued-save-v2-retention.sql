-- M004 V2 unified closed storage contract candidate, NOT a migration.
-- No real owner/ledger access, no grant/policy, no admission creation endpoint.
-- Prepared only; execute only after separately approved isolated review.
BEGIN;
SET LOCAL statement_timeout='5s';
CREATE SCHEMA m004_v2_retention_qa;
REVOKE ALL ON SCHEMA m004_v2_retention_qa FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE m004_v2_retention_qa.owner_gate(
 owner uuid PRIMARY KEY, issued_seq bigint NOT NULL DEFAULT 0 CHECK(issued_seq>=0),
 CHECK(owner<>'00000000-0000-0000-0000-000000000000')
);
-- Admission producer intentionally absent; must be a separately reviewed
-- one-use fresh intent, with server-owned keyed request/config/path binding.
-- No caller-created owner, arbitrary admission or raw payload storage.
CREATE TABLE m004_v2_retention_qa.admissions(
 owner uuid NOT NULL REFERENCES m004_v2_retention_qa.owner_gate(owner) ON DELETE CASCADE,
 admission_id uuid NOT NULL, request_binding text NOT NULL CHECK(request_binding ~ '^[0-9a-f]{64}$'),
 expected_config_stamp text NOT NULL CHECK(length(expected_config_stamp) BETWEEN 1 AND 64),
 expected_nested_revision bigint NOT NULL CHECK(expected_nested_revision BETWEEN 0 AND 9007199254740991),
 intent jsonb NOT NULL CHECK((jsonb_typeof(intent)='object' AND intent ?& ARRAY['ids','canonical','path'] AND (intent-ARRAY['ids','canonical','path'])='{}'::jsonb AND octet_length(intent::text)<=32768) IS TRUE),
 expires_at timestamptz NOT NULL,
 used_seq bigint, used_operation uuid,
 PRIMARY KEY(owner,admission_id), UNIQUE(owner,used_seq),
 CHECK((used_seq IS NULL AND used_operation IS NULL) OR (used_seq IS NOT NULL AND used_seq>0 AND used_operation IS NOT NULL))
);
CREATE TABLE m004_v2_retention_qa.operations(
 owner uuid NOT NULL REFERENCES m004_v2_retention_qa.owner_gate(owner) ON DELETE CASCADE,
 issued_seq bigint NOT NULL CHECK(issued_seq>0), operation_id uuid NOT NULL, admission_id uuid NOT NULL,
 request_binding text NOT NULL CHECK(request_binding ~ '^[0-9a-f]{64}$'),
 expected_config_stamp text NOT NULL CHECK(length(expected_config_stamp) BETWEEN 1 AND 64),
 expected_nested_revision bigint NOT NULL CHECK(expected_nested_revision BETWEEN 0 AND 9007199254740991),
 intent jsonb NOT NULL CHECK((jsonb_typeof(intent)='object' AND intent ?& ARRAY['ids','canonical','path'] AND (intent-ARRAY['ids','canonical','path'])='{}'::jsonb AND jsonb_typeof(intent->'ids')='object' AND jsonb_typeof(intent->'canonical')='object' AND jsonb_typeof(intent->'path')='array' AND jsonb_array_length(intent->'path')<=64 AND octet_length(intent::text)<=32768) IS TRUE),
 expires_at timestamptz NOT NULL, state text NOT NULL, revision bigint NOT NULL,
 record_id bigint CHECK(record_id>0), finished_at timestamptz,
 PRIMARY KEY(owner,issued_seq), UNIQUE(owner,operation_id), UNIQUE(owner,admission_id), UNIQUE(record_id),
 CHECK((state='issued' AND revision=1 AND record_id IS NULL AND finished_at IS NULL)
 OR (state='claiming' AND revision=2 AND record_id IS NULL AND finished_at IS NULL)
 OR (state='ledger-confirmed' AND revision=3 AND record_id IS NOT NULL AND finished_at IS NULL)
 OR (state='association-confirmed' AND revision=4 AND record_id IS NOT NULL AND finished_at IS NOT NULL))
);
ALTER TABLE m004_v2_retention_qa.owner_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_v2_retention_qa.owner_gate FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_v2_retention_qa.admissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_v2_retention_qa.admissions FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_v2_retention_qa.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_v2_retention_qa.operations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_v2_retention_qa FROM PUBLIC,anon,authenticated,service_role;
-- Existing admission only; exact replay returns the same key if still present.
-- Missing/retired admission or operation never recreated. Capacity 4 is a
-- fixture value only. Actual capacity, admission expiry issuance/cleanup,
-- deletion/tombstone policy, owner lifecycle and driver remain gated.
CREATE FUNCTION m004_v2_retention_qa.issue(
 p_owner uuid,p_admission uuid,p_binding text,p_stamp text,p_revision bigint,p_intent jsonb
) RETURNS TABLE(issued_seq text,operation_id uuid)
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE a m004_v2_retention_qa.admissions%ROWTYPE; s bigint; o uuid;
BEGIN
 SELECT g.issued_seq INTO s FROM m004_v2_retention_qa.owner_gate g WHERE g.owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 SELECT * INTO a FROM m004_v2_retention_qa.admissions x WHERE x.owner=p_owner AND x.admission_id=p_admission FOR UPDATE;
 IF NOT FOUND OR a.request_binding IS DISTINCT FROM p_binding OR a.expected_config_stamp IS DISTINCT FROM p_stamp
 OR a.expected_nested_revision IS DISTINCT FROM p_revision OR a.intent IS DISTINCT FROM p_intent THEN RAISE EXCEPTION 'Admission unavailable'; END IF;
 IF a.used_seq IS NOT NULL THEN
  RETURN QUERY SELECT r.issued_seq::text,r.operation_id FROM m004_v2_retention_qa.operations r
  WHERE r.owner=p_owner AND r.issued_seq=a.used_seq AND r.operation_id=a.used_operation AND r.admission_id=p_admission AND r.request_binding=p_binding;
  IF NOT FOUND THEN RAISE EXCEPTION 'Issued operation unavailable'; END IF;
  RETURN;
 END IF;
 IF a.expires_at<=clock_timestamp() OR s=9223372036854775807 THEN RAISE EXCEPTION 'Admission expired or capacity'; END IF;
 IF (SELECT count(*) FROM m004_v2_retention_qa.operations r WHERE r.owner=p_owner)>=4 THEN RAISE EXCEPTION 'Fixture capacity'; END IF;
 s:=s+1;o:=pg_catalog.gen_random_uuid();
 UPDATE m004_v2_retention_qa.owner_gate g SET issued_seq=s WHERE g.owner=p_owner;
 INSERT INTO m004_v2_retention_qa.operations(owner,issued_seq,operation_id,admission_id,request_binding,expected_config_stamp,expected_nested_revision,intent,expires_at,state,revision)
 VALUES(p_owner,s,o,p_admission,p_binding,p_stamp,p_revision,p_intent,a.expires_at,'issued',1);
 UPDATE m004_v2_retention_qa.admissions x SET used_seq=s,used_operation=o WHERE x.owner=p_owner AND x.admission_id=p_admission AND x.used_seq IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Admission consumed'; END IF;
 RETURN QUERY SELECT s::text,o;
END $fn$;
CREATE FUNCTION m004_v2_retention_qa.claim(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM 1 FROM m004_v2_retention_qa.owner_gate WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE m004_v2_retention_qa.operations SET state='claiming',revision=2
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding
 AND state='issued' AND revision=1 AND expires_at>clock_timestamp();
 RETURN FOUND;
END $fn$;
-- Trusted adapter must already hold config/gate/receipt locks and commit in
-- the SAME transaction as original native INSERT. Function alone is not proof.
CREATE FUNCTION m004_v2_retention_qa.record_ledger(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text,p_id text)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE v bigint;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,18}$' THEN RAISE EXCEPTION 'Exact ID required'; END IF;
 v:=p_id::bigint;
 UPDATE m004_v2_retention_qa.operations SET state='ledger-confirmed',revision=3,record_id=v
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding AND state='claiming' AND revision=2 AND record_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim mismatch'; END IF;
 RETURN v::text;
END $fn$;
CREATE FUNCTION m004_v2_retention_qa.confirm_association(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text,p_id text)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,18}$' THEN RAISE EXCEPTION 'Exact ID required'; END IF;
 UPDATE m004_v2_retention_qa.operations SET state='association-confirmed',revision=4,finished_at=clock_timestamp()
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding
 AND record_id=p_id::bigint AND state='ledger-confirmed' AND revision=3;
 IF NOT FOUND THEN RAISE EXCEPTION 'Association mismatch'; END IF;
 RETURN true;
END $fn$;
CREATE FUNCTION m004_v2_retention_qa.read_pending(p_owner uuid,p_after bigint DEFAULT NULL,p_limit integer DEFAULT 20)
 RETURNS TABLE(owner text,issued_seq text,operation_id uuid,state text,revision text,record_id text,intent jsonb,expected_config_stamp text,expected_nested_revision text)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT r.owner::text,r.issued_seq::text,r.operation_id,r.state,r.revision::text,r.record_id::text,r.intent,r.expected_config_stamp,r.expected_nested_revision::text
 FROM m004_v2_retention_qa.operations r
 WHERE r.owner=p_owner AND r.state IN ('issued','claiming','ledger-confirmed') AND (p_after IS NULL OR r.issued_seq>p_after)
 ORDER BY r.issued_seq LIMIT greatest(1,least(coalesce(p_limit,20),50))
$fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_v2_retention_qa FROM PUBLIC,anon,authenticated,service_role;
-- No terminal purge or real account deletion in this integrated contract yet.
-- Old reserve-on-missing API is intentionally absent. No public grant.

-- Closed integrated V2 lifecycle candidate, no runtime authorization.
-- Fixed 90 days and batch 2 are test parameters, not production policy.
-- Retain consumed admission tombstones; no automatic cleanup or ledger access.
CREATE FUNCTION m004_v2_retention_qa.prune_terminal(p_owner uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE removed integer; cutoff timestamptz;
BEGIN
 PERFORM 1 FROM m004_v2_retention_qa.owner_gate WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN 0; END IF;
 cutoff:=clock_timestamp()-interval '90 days';
 WITH candidates AS (
  SELECT r.owner,r.issued_seq
  FROM m004_v2_retention_qa.operations r
  JOIN m004_v2_retention_qa.admissions a
    ON a.owner=r.owner AND a.admission_id=r.admission_id
   AND a.used_seq=r.issued_seq AND a.used_operation=r.operation_id
   AND a.request_binding=r.request_binding
   AND a.expected_config_stamp=r.expected_config_stamp
   AND a.expected_nested_revision=r.expected_nested_revision
   AND a.intent=r.intent
  WHERE r.owner=p_owner AND r.state='association-confirmed'
    AND r.revision=4 AND r.finished_at<=cutoff
  ORDER BY r.finished_at,r.issued_seq LIMIT 2
  FOR UPDATE OF r,a
 )
 DELETE FROM m004_v2_retention_qa.operations r USING candidates c
 WHERE r.owner=c.owner AND r.issued_seq=c.issued_seq;
 GET DIAGNOSTICS removed=ROW_COUNT;
 RETURN removed;
END $fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_v2_retention_qa FROM PUBLIC,anon,authenticated,service_role;

-- Financial history and config sentinel only. No real APP table or Auth FK.
CREATE TABLE m004_v2_retention_qa.history_fixture(
 owner uuid PRIMARY KEY REFERENCES m004_v2_retention_qa.owner_gate(owner) ON DELETE CASCADE,
 ledger jsonb NOT NULL, config jsonb NOT NULL
);
ALTER TABLE m004_v2_retention_qa.history_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_v2_retention_qa.history_fixture FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_v2_retention_qa FROM PUBLIC,anon,authenticated,service_role;
DO $test$
DECLARE
 a constant uuid:='00000000-0000-4000-8000-000000000101';
 b constant uuid:='00000000-0000-4000-8000-000000000102';
 missing constant uuid:='00000000-0000-4000-8000-000000000103';
 ids constant uuid[]:=ARRAY['00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000204','00000000-0000-4000-8000-000000000205']::uuid[];
 h constant text:=repeat('a',64);
 i constant jsonb:='{"ids":{"type":"expense","transaction":"expense-tx","category":"dining"},"canonical":{"type":"Expense","group":"Expense","category":"Dining"},"path":[{"id":"breakfast","name":"Breakfast"}]}';
 history constant jsonb:='{"9007199254740995":"123.456789012345678"}';
 conf constant jsonb:='{"m003":{"keep":true},"path":["Dining","Breakfast"]}';
 seqs bigint[]:=ARRAY[]::bigint[]; ops uuid[]:=ARRAY[]::uuid[];
 s bigint; o uuid; bs bigint; bo uuid; k integer; removed integer; blocked boolean;
BEGIN
 INSERT INTO m004_v2_retention_qa.owner_gate(owner,issued_seq) VALUES(a,9007199254740992),(b,0);
 INSERT INTO m004_v2_retention_qa.history_fixture VALUES(a,history,conf),(b,history,conf);
 INSERT INTO m004_v2_retention_qa.admissions(owner,admission_id,request_binding,expected_config_stamp,expected_nested_revision,intent,expires_at)
 SELECT a,x,h,'fixture',0,i,clock_timestamp()+interval '10 minutes' FROM unnest(ids) x;
 INSERT INTO m004_v2_retention_qa.admissions(owner,admission_id,request_binding,expected_config_stamp,expected_nested_revision,intent,expires_at)
 VALUES(b,ids[1],h,'fixture',0,i,clock_timestamp()+interval '10 minutes');
 -- Synthetic states produced through the actual V2 storage functions, not a native ledger integration.
 FOR k IN 1..4 LOOP
  SELECT issued_seq::bigint,operation_id INTO s,o FROM m004_v2_retention_qa.issue(a,ids[k],h,'fixture',0,i);
  seqs:=array_append(seqs,s);ops:=array_append(ops,o);
  IF NOT m004_v2_retention_qa.claim(a,s,o,h) THEN RAISE EXCEPTION 'setup claim';END IF;
  IF k<=3 THEN
   PERFORM m004_v2_retention_qa.record_ledger(a,s,o,h,(9007199254740994+k)::text);
   IF NOT m004_v2_retention_qa.confirm_association(a,s,o,h,(9007199254740994+k)::text) THEN RAISE EXCEPTION 'setup association';END IF;
  END IF;
 END LOOP;
 SELECT issued_seq::bigint,operation_id INTO bs,bo FROM m004_v2_retention_qa.issue(b,ids[1],h,'fixture',0,i);
 PERFORM m004_v2_retention_qa.claim(b,bs,bo,h);
 PERFORM m004_v2_retention_qa.record_ledger(b,bs,bo,h,'100');
 PERFORM m004_v2_retention_qa.confirm_association(b,bs,bo,h,'100');
 UPDATE m004_v2_retention_qa.operations SET finished_at=clock_timestamp()-interval '100 days' WHERE owner=a AND issued_seq=seqs[1];
 UPDATE m004_v2_retention_qa.operations SET finished_at=clock_timestamp()-interval '95 days' WHERE owner=a AND issued_seq=seqs[2];
 UPDATE m004_v2_retention_qa.operations SET finished_at=clock_timestamp()-interval '100 days' WHERE owner=b;
 -- R01 absent owner cannot prune or reserve.
 IF m004_v2_retention_qa.prune_terminal(missing)<>0 THEN RAISE EXCEPTION 'R01 missing owner';END IF;
 -- R02 capacity is enforced before retirement.
 blocked:=false;
 BEGIN PERFORM m004_v2_retention_qa.issue(a,ids[5],h,'fixture',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Fixture capacity' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'R02 capacity';END IF;
 -- R03 inconsistent consumed admission protects receipt, even if aged.
 UPDATE m004_v2_retention_qa.admissions SET request_binding=repeat('b',64) WHERE owner=a AND admission_id=ids[2];
 -- R04 transactional failure rolls back retirement.
 blocked:=false;
 BEGIN
  IF m004_v2_retention_qa.prune_terminal(a)<>1 THEN RAISE EXCEPTION 'R04 expected one';END IF;
  RAISE EXCEPTION 'fixture retirement rollback';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'fixture retirement rollback' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked OR (SELECT count(*) FROM m004_v2_retention_qa.operations WHERE owner=a)<>4 THEN RAISE EXCEPTION 'R04 rollback';END IF;
 -- R05 restore synthetic mismatch, age third terminal to test batch cap.
 UPDATE m004_v2_retention_qa.admissions SET request_binding=h WHERE owner=a AND admission_id=ids[2];
 UPDATE m004_v2_retention_qa.operations SET finished_at=clock_timestamp()-interval '91 days' WHERE owner=a AND issued_seq=seqs[3];
 removed:=m004_v2_retention_qa.prune_terminal(a);
 IF removed<>2 OR EXISTS(SELECT 1 FROM m004_v2_retention_qa.operations WHERE owner=a AND issued_seq=ANY(seqs[1:2]))
 OR NOT EXISTS(SELECT 1 FROM m004_v2_retention_qa.operations WHERE owner=a AND issued_seq=seqs[3] AND state='association-confirmed')
 THEN RAISE EXCEPTION 'R05 ordered batch';END IF;
 -- R06 unknown claim and other owner unaffected.
 IF NOT EXISTS(SELECT 1 FROM m004_v2_retention_qa.operations WHERE owner=a AND issued_seq=seqs[4] AND state='claiming')
 OR NOT EXISTS(SELECT 1 FROM m004_v2_retention_qa.operations WHERE owner=b AND operation_id=bo)
 THEN RAISE EXCEPTION 'R06 isolation';END IF;
 -- R07 original ledger/config sentinels and admission tombstones retained.
 IF (SELECT count(*) FROM m004_v2_retention_qa.history_fixture WHERE ledger=history AND config=conf)<>2
 OR (SELECT count(*) FROM m004_v2_retention_qa.admissions WHERE owner=a AND used_seq IS NOT NULL)<>4
 THEN RAISE EXCEPTION 'R07 preserve history';END IF;
 -- R08 retired issue/claim cannot recreate a receipt.
 IF m004_v2_retention_qa.claim(a,seqs[1],ops[1],h) THEN RAISE EXCEPTION 'R08 retired claim';END IF;
 blocked:=false;
 BEGIN PERFORM m004_v2_retention_qa.issue(a,ids[1],h,'fixture',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Issued operation unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'R08 retired issue';END IF;
 -- R09 new admission uses monotonically increasing exact key.
 SELECT issued_seq::bigint,operation_id INTO s,o FROM m004_v2_retention_qa.issue(a,ids[5],h,'fixture',0,i);
 IF s IS DISTINCT FROM seqs[4]+1 OR o IS NULL OR o=ANY(ops) THEN RAISE EXCEPTION 'R09 new key';END IF;
 -- R10 recent terminal stays protected; complete this synthetic issued operation.
 IF NOT m004_v2_retention_qa.claim(a,s,o,h) THEN RAISE EXCEPTION 'R10 claim';END IF;
 PERFORM m004_v2_retention_qa.record_ledger(a,s,o,h,'9007199254740999');
 PERFORM m004_v2_retention_qa.confirm_association(a,s,o,h,'9007199254740999');
 removed:=m004_v2_retention_qa.prune_terminal(a);
 IF removed<>1 THEN RAISE EXCEPTION 'R10 remaining aged terminal';END IF;
 removed:=m004_v2_retention_qa.prune_terminal(a);
 IF removed<>0 THEN RAISE EXCEPTION 'R10 recent and exhausted';END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_v2_retention_qa.operations WHERE owner=a AND issued_seq=s AND state='association-confirmed')
 OR NOT EXISTS(SELECT 1 FROM m004_v2_retention_qa.read_pending(a) WHERE owner=a::text AND issued_seq=seqs[4]::text AND state='claiming')
 THEN RAISE EXCEPTION 'R10 protected states';END IF;
 -- R11 all objects remain closed; no runtime grants.
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='m004_v2_retention_qa' AND c.relkind='r' AND
 (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE')))
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='m004_v2_retention_qa' AND
 (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))
 THEN RAISE EXCEPTION 'R11 closed ACL';END IF;
END $test$;
SELECT 'M004 V2 terminal retirement: 11 assertion groups completed' AS result;
ROLLBACK;
