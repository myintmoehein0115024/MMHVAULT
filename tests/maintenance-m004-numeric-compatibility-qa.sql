-- M004 review-only SQL fixture; do not execute on production.
-- Requires explicit Auth-Staging approval. No live tables, auth or storage rows.
-- This tests numeric typmod and trigger rollback semantics, NOT the existing
-- production balance function implementation or simultaneous-writer safety.
DO $qa$
DECLARE checks text[]:='{}'; passed boolean:=false; v numeric; v_id bigint; v_count int;
BEGIN
 IF to_regnamespace('m004_numeric_qa') IS NOT NULL THEN RAISE EXCEPTION 'QA schema collision'; END IF;
 IF current_setting('server_version_num')::int/10000<>17 OR current_user<>'postgres' THEN RAISE EXCEPTION 'unexpected fixture environment'; END IF;
 PERFORM set_config('lock_timeout','2s',true);
 BEGIN
  CREATE SCHEMA m004_numeric_qa;
  REVOKE ALL ON SCHEMA m004_numeric_qa FROM PUBLIC,anon,authenticated,service_role;
  CREATE TABLE m004_numeric_qa.ledger(id bigint GENERATED ALWAYS AS IDENTITY (START WITH 9007199254740993) PRIMARY KEY,owner_id uuid NOT NULL,amount numeric(20,6) NOT NULL CHECK(amount>0));
  CREATE TABLE m004_numeric_qa.balance_fixture(owner_id uuid PRIMARY KEY,available numeric NOT NULL);
  CREATE TABLE m004_numeric_qa.links(tx_id bigint PRIMARY KEY REFERENCES m004_numeric_qa.ledger(id),owner_id uuid NOT NULL);
  REVOKE ALL ON ALL TABLES IN SCHEMA m004_numeric_qa FROM PUBLIC,anon,authenticated,service_role;
  REVOKE ALL ON ALL SEQUENCES IN SCHEMA m004_numeric_qa FROM PUBLIC,anon,authenticated,service_role;
  ALTER TABLE m004_numeric_qa.ledger ENABLE ROW LEVEL SECURITY;
  ALTER TABLE m004_numeric_qa.balance_fixture ENABLE ROW LEVEL SECURITY;
  ALTER TABLE m004_numeric_qa.links ENABLE ROW LEVEL SECURITY;
  CREATE FUNCTION m004_numeric_qa.fixture_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
  DECLARE funds numeric;
  BEGIN
   SELECT available INTO funds FROM m004_numeric_qa.balance_fixture WHERE owner_id=NEW.owner_id;
   IF NOT FOUND OR funds<NEW.amount THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='synthetic insufficient balance'; END IF;
   RETURN NEW;
  END $guard$;
  REVOKE ALL ON FUNCTION m004_numeric_qa.fixture_guard() FROM PUBLIC,anon,authenticated,service_role;
  CREATE TRIGGER fixture_guard BEFORE INSERT OR UPDATE ON m004_numeric_qa.ledger FOR EACH ROW EXECUTE FUNCTION m004_numeric_qa.fixture_guard();
  INSERT INTO m004_numeric_qa.balance_fixture VALUES('00000000-0000-4000-8000-0000000000a1',1000000000000000),('00000000-0000-4000-8000-0000000000b1',10.249999999999999999);
  INSERT INTO m004_numeric_qa.ledger(owner_id,amount) VALUES('00000000-0000-4000-8000-0000000000a1',99999999999999.999999) RETURNING id,amount INTO v_id,v;
  IF v::text<>'99999999999999.999999' OR v_id::text<>'9007199254740993' THEN RAISE EXCEPTION 'exact max readback'; END IF;
  checks:=array_append(checks,'maximum numeric(20,6), bigint text');
  IF jsonb_typeof(jsonb_build_object('id',v_id::text,'amount',v::text)->'amount')<>'string' THEN RAISE EXCEPTION 'nontext amount'; END IF;
  checks:=array_append(checks,'decimal text transport');
  INSERT INTO m004_numeric_qa.ledger(owner_id,amount) VALUES('00000000-0000-4000-8000-0000000000a1',0.000001) RETURNING amount INTO v;
  IF v::text<>'0.000001' THEN RAISE EXCEPTION 'minimum positive'; END IF;
  checks:=array_append(checks,'minimum positive amount');
  BEGIN INSERT INTO m004_numeric_qa.ledger(owner_id,amount) VALUES('00000000-0000-4000-8000-0000000000a1',100000000000000); RAISE EXCEPTION 'overflow accepted'; EXCEPTION WHEN numeric_value_out_of_range THEN NULL; END;
  checks:=array_append(checks,'column overflow rejection');
  IF (1.0000005::numeric(20,6))::text<>'1.000001' OR (1.0000004::numeric(20,6))::text<>'1.000000' THEN RAISE EXCEPTION 'native rounding behavior'; END IF;
  checks:=array_append(checks,'PostgreSQL rounding differs from strict candidate input rejection');
  BEGIN INSERT INTO m004_numeric_qa.ledger(owner_id,amount) VALUES('00000000-0000-4000-8000-0000000000b1',10.25); RAISE EXCEPTION 'insufficient balance allowed'; EXCEPTION WHEN check_violation THEN NULL; END;
  checks:=array_append(checks,'high precision balance not rounded up');
  SELECT count(*) INTO v_count FROM m004_numeric_qa.ledger;
  BEGIN
   INSERT INTO m004_numeric_qa.ledger(owner_id,amount) VALUES('00000000-0000-4000-8000-0000000000a1',1.25) RETURNING id INTO v_id;
   INSERT INTO m004_numeric_qa.links VALUES(v_id,'00000000-0000-4000-8000-0000000000a1');
   INSERT INTO m004_numeric_qa.ledger(owner_id,amount) VALUES('00000000-0000-4000-8000-0000000000b1',10.25);
   RAISE EXCEPTION 'guard did not reject';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT count(*) FROM m004_numeric_qa.ledger)<>v_count OR EXISTS(SELECT 1 FROM m004_numeric_qa.links) THEN RAISE EXCEPTION 'partial write'; END IF;
  checks:=array_append(checks,'fixture guard failure rolls back transaction and link');
  passed:=true;
  RAISE EXCEPTION USING ERRCODE='ZX999',MESSAGE='intentional rollback';
 EXCEPTION WHEN SQLSTATE 'ZX999' THEN IF NOT passed THEN RAISE; END IF;
 END;
 IF to_regnamespace('m004_numeric_qa') IS NOT NULL THEN RAISE EXCEPTION 'cleanup failed'; END IF;
 PERFORM set_config('m004numeric.results',jsonb_build_object('passed',cardinality(checks),'checks',checks,'schema_removed',true)::text,true);
END $qa$;
SELECT current_setting('m004numeric.results')::jsonb AS result;
