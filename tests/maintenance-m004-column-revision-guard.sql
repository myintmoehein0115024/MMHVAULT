-- Rollback-only fixture. Never execute against real personal_configuration.
-- One temp table and one invoker trigger function; no new grants or auth calls.
BEGIN;
SET LOCAL statement_timeout='5s';
CREATE TEMP TABLE m004_column_guard_fixture(
 user_id uuid PRIMARY KEY,
 config jsonb NOT NULL DEFAULT '{}'::jsonb,
 updated_at timestamptz NOT NULL,
 subcategories_m004 jsonb,
 CHECK (subcategories_m004 IS NULL OR ((
  jsonb_typeof(subcategories_m004)='object'
  AND subcategories_m004->>'owner'=user_id::text
  AND subcategories_m004->'version'='1'::jsonb
  AND jsonb_typeof(subcategories_m004->'revision')='number'
  AND subcategories_m004->>'revision' ~ '^[1-9][0-9]{0,14}$'
  AND jsonb_typeof(subcategories_m004->'roots')='array'
  AND jsonb_typeof(subcategories_m004->'links')='array'
  AND octet_length(subcategories_m004::text)<=5000000
 ) IS TRUE))
) ON COMMIT DROP;
CREATE FUNCTION pg_temp.m004_column_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $guard$
DECLARE v jsonb; previous jsonb;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.subcategories_m004 IS NOT DISTINCT FROM OLD.subcategories_m004 THEN RETURN NEW; END IF;
  previous:=OLD.subcategories_m004;
 END IF;
 v:=NEW.subcategories_m004;
 IF v IS NULL THEN
  IF previous IS NOT NULL THEN RAISE EXCEPTION 'M004 reset refused' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (jsonb_typeof(v)='object' AND v->>'owner'=NEW.user_id::text
  AND v->'version'='1'::jsonb AND jsonb_typeof(v->'revision')='number'
  AND v->>'revision' ~ '^[1-9][0-9]{0,14}$'
  AND jsonb_typeof(v->'roots')='array' AND jsonb_typeof(v->'links')='array'
  AND octet_length(v::text)<=5000000) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'M004 shape refused' USING ERRCODE='23514';
 END IF;
 IF previous IS NULL THEN
  IF v->>'revision'<>'1' THEN RAISE EXCEPTION 'M004 initial revision refused' USING ERRCODE='23514'; END IF;
 ELSE
  IF (v->>'revision')::bigint<>(previous->>'revision')::bigint+1
    OR NEW.updated_at<=OLD.updated_at THEN
   RAISE EXCEPTION 'M004 stale revision or timestamp' USING ERRCODE='23514';
  END IF;
  -- Preserve exact historical link objects. Containment is not full graph validation.
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(previous->'links') AS p(item)
   WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v->'links') AS q(item) WHERE q.item=p.item)) THEN
   RAISE EXCEPTION 'M004 historical link removed or changed' USING ERRCODE='23514';
  END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.updated_at<=OLD.updated_at THEN
  RAISE EXCEPTION 'M004 timestamp did not advance' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION pg_temp.m004_column_guard() FROM PUBLIC;
CREATE TRIGGER m004_column_guard BEFORE INSERT OR UPDATE OF subcategories_m004
ON m004_column_guard_fixture FOR EACH ROW EXECUTE FUNCTION pg_temp.m004_column_guard();
DO $test$
DECLARE a constant uuid:='11111111-1111-4111-8111-111111111111'; b constant uuid:='22222222-2222-4222-8222-222222222222';
 t constant timestamptz:='2026-01-01 00:00:00+00';
 s1 jsonb; s2 jsonb; s3 jsonb; n integer;
BEGIN
 s1:=jsonb_build_object('owner',a::text,'version',1,'revision',1,'roots','[]'::jsonb,'links','[]'::jsonb);
 s2:=jsonb_set(jsonb_set(s1,'{revision}','2'::jsonb),'{links}','[{"recordId":"fixture-1","path":[{"id":"child-1","name":"Breakfast"}]}]'::jsonb);
 s3:=jsonb_set(s2,'{revision}','3'::jsonb);
 -- 1 legacy insert
 INSERT INTO m004_column_guard_fixture(user_id,config,updated_at) VALUES(a,'{"accounts":["Cash"]}',t),(b,'{}',t);
 IF NOT EXISTS(SELECT 1 FROM m004_column_guard_fixture WHERE user_id=a AND subcategories_m004 IS NULL) THEN RAISE EXCEPTION 'legacy insert'; END IF;
 -- 2 initial revision cannot jump
 BEGIN UPDATE m004_column_guard_fixture SET subcategories_m004=s2,updated_at=t+interval '1 sec' WHERE user_id=a; RAISE EXCEPTION 'initial jump'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- 3 first write
 UPDATE m004_column_guard_fixture SET subcategories_m004=s1,updated_at=t+interval '1 sec' WHERE user_id=a;
 IF NOT EXISTS(SELECT 1 FROM m004_column_guard_fixture WHERE user_id=a AND subcategories_m004=s1) THEN RAISE EXCEPTION 'first write'; END IF;
 -- 4 old whole-config update preserves extension
 UPDATE m004_column_guard_fixture SET config='{"accounts":["Cash","Bank"]}',updated_at=t+interval '2 sec' WHERE user_id=a;
 IF NOT EXISTS(SELECT 1 FROM m004_column_guard_fixture WHERE user_id=a AND subcategories_m004=s1) THEN RAISE EXCEPTION 'legacy overwrite'; END IF;
 -- 5 timestamp must advance
 BEGIN UPDATE m004_column_guard_fixture SET subcategories_m004=s2 WHERE user_id=a; RAISE EXCEPTION 'same timestamp'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- 6 new historical path
 UPDATE m004_column_guard_fixture SET subcategories_m004=s2,updated_at=t+interval '3 sec' WHERE user_id=a;
 IF NOT EXISTS(SELECT 1 FROM m004_column_guard_fixture WHERE user_id=a AND subcategories_m004=s2) THEN RAISE EXCEPTION 'path save'; END IF;
 -- 7 previous revision cannot overwrite
 BEGIN UPDATE m004_column_guard_fixture SET subcategories_m004=s1,updated_at=t+interval '4 sec' WHERE user_id=a; RAISE EXCEPTION 'stale revision'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- 8 explicit NULL cannot wipe extension
 BEGIN UPDATE m004_column_guard_fixture SET subcategories_m004=NULL WHERE user_id=a; RAISE EXCEPTION 'reset'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- 9 path removal denied
 BEGIN UPDATE m004_column_guard_fixture SET subcategories_m004=jsonb_set(s3,'{links}','[]'),updated_at=t+interval '4 sec' WHERE user_id=a; RAISE EXCEPTION 'removed history'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- 10 path rebinding denied
 BEGIN UPDATE m004_column_guard_fixture SET subcategories_m004=jsonb_set(s3,'{links,0,path,0,name}','"Dinner"'),updated_at=t+interval '4 sec' WHERE user_id=a; RAISE EXCEPTION 'changed history'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- 11 different owner rejected
 BEGIN UPDATE m004_column_guard_fixture SET subcategories_m004=s1,updated_at=t+interval '1 sec' WHERE user_id=b; RAISE EXCEPTION 'foreign owner'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- 12 correct next revision preserving history
 UPDATE m004_column_guard_fixture SET subcategories_m004=s3,updated_at=t+interval '4 sec' WHERE user_id=a AND updated_at=t+interval '3 sec';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 OR NOT EXISTS(SELECT 1 FROM m004_column_guard_fixture WHERE user_id=a AND subcategories_m004=s3 AND config='{"accounts":["Cash","Bank"]}') THEN RAISE EXCEPTION 'final mismatch'; END IF;
 -- 13 other fixture untouched
 IF NOT EXISTS(SELECT 1 FROM m004_column_guard_fixture WHERE user_id=b AND subcategories_m004 IS NULL AND updated_at=t) THEN RAISE EXCEPTION 'other owner changed'; END IF;
END $test$;
SELECT 'thirteen synthetic revision guard assertions passed' AS result;
ROLLBACK;
