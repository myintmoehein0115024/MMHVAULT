-- Review fixture only. NOT a migration; never run against the real configuration table.
-- One temporary table; synthetic identifiers; no real Auth calls or grants.
BEGIN;
SET LOCAL statement_timeout='5s';
CREATE TEMP TABLE m004_config_compat_fixture(
 user_id uuid PRIMARY KEY,
 config jsonb NOT NULL,
 updated_at timestamptz NOT NULL,
 subcategories_m004 jsonb,
 CHECK(subcategories_m004 IS NULL OR (
   jsonb_typeof(subcategories_m004)='object'
   AND subcategories_m004 ?& ARRAY['owner','version','revision','roots','links']
   AND subcategories_m004->>'owner'=user_id::text
   AND subcategories_m004->'version'='1'::jsonb
   AND jsonb_typeof(subcategories_m004->'revision')='number'
   AND jsonb_typeof(subcategories_m004->'roots')='array'
   AND jsonb_typeof(subcategories_m004->'links')='array'
 ) IS TRUE)
) ON COMMIT DROP;
DO $fixture$
DECLARE
 a constant uuid:='11111111-1111-4111-8111-111111111111';
 b constant uuid:='22222222-2222-4222-8222-222222222222';
 t0 constant timestamptz:='2026-01-01 00:00:00+00';
 t1 constant timestamptz:='2026-01-01 00:00:01+00';
 t2 constant timestamptz:='2026-01-01 00:00:02+00';
 t3 constant timestamptz:='2026-01-01 00:00:03+00';
 original constant jsonb:='{"accounts":["Cash"],"categories":{"Expense":["Dining"]}}';
 old_edit constant jsonb:='{"accounts":["Cash","Bank"],"categories":{"Expense":["Dining"]}}';
 s1 jsonb; s2 jsonb; n integer;
BEGIN
 s1:=jsonb_build_object('owner',a::text,'version',1,'revision',1,'roots',jsonb_build_array(jsonb_build_object('fixture','Breakfast')),'links','[]'::jsonb);
 s2:=jsonb_set(s1,'{revision}','2'::jsonb);
 -- 1. Old client INSERT omits the new column.
 INSERT INTO m004_config_compat_fixture(user_id,config,updated_at) VALUES(a,original,t0),(b,original,t0);
 IF (SELECT count(*) FROM m004_config_compat_fixture WHERE subcategories_m004 IS NULL)<>2 THEN RAISE EXCEPTION 'legacy insert'; END IF;
 -- 2. New client saves only the new column, using existing row timestamp CAS.
 UPDATE m004_config_compat_fixture SET subcategories_m004=s1,updated_at=t1 WHERE user_id=a AND updated_at=t0 AND subcategories_m004 IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'first save'; END IF;
 -- 3. Original config remains intact.
 IF NOT EXISTS(SELECT 1 FROM m004_config_compat_fixture WHERE user_id=a AND config=original AND subcategories_m004=s1) THEN RAISE EXCEPTION 'base preservation'; END IF;
 -- 4. A legacy whole-config update leaves the separate column intact.
 UPDATE m004_config_compat_fixture SET config=old_edit,updated_at=t2 WHERE user_id=a AND updated_at=t1;
 IF NOT EXISTS(SELECT 1 FROM m004_config_compat_fixture WHERE user_id=a AND config=old_edit AND subcategories_m004=s1) THEN RAISE EXCEPTION 'legacy overwrite'; END IF;
 -- 5. Stale shared timestamp must block new write.
 UPDATE m004_config_compat_fixture SET subcategories_m004=s2,updated_at=t3 WHERE user_id=a AND updated_at=t1 AND subcategories_m004->>'revision'='1';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'stale stamp'; END IF;
 -- 6. Stale nested version must block new write.
 UPDATE m004_config_compat_fixture SET subcategories_m004=s2,updated_at=t3 WHERE user_id=a AND updated_at=t2 AND subcategories_m004->>'revision'='0';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'stale revision'; END IF;
 -- 7. Correct combined CAS.
 UPDATE m004_config_compat_fixture SET subcategories_m004=s2,updated_at=t3 WHERE user_id=a AND updated_at=t2 AND subcategories_m004->>'revision'='1';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'valid CAS'; END IF;
 -- 8. Owner mismatch constraint; not a real RLS assertion.
 BEGIN
  UPDATE m004_config_compat_fixture SET subcategories_m004=s2 WHERE user_id=b;
  RAISE EXCEPTION 'foreign payload accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 -- 9. Legacy metadata-only write does not affect either payload.
 UPDATE m004_config_compat_fixture SET updated_at=t3+interval '1 second' WHERE user_id=a;
 IF NOT EXISTS(SELECT 1 FROM m004_config_compat_fixture WHERE user_id=a AND config=old_edit AND subcategories_m004=s2) THEN RAISE EXCEPTION 'readback mismatch'; END IF;
 -- 10. Other fixture owner is unchanged.
 IF NOT EXISTS(SELECT 1 FROM m004_config_compat_fixture WHERE user_id=b AND config=original AND subcategories_m004 IS NULL AND updated_at=t0) THEN RAISE EXCEPTION 'other row changed'; END IF;
 -- 11. JSON null owner must not pass SQL three-valued CHECK logic.
 BEGIN
  UPDATE m004_config_compat_fixture SET subcategories_m004=jsonb_set(s2,'{owner}','null'::jsonb) WHERE user_id=a;
  RAISE EXCEPTION 'null owner accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $fixture$;
SELECT 'eleven synthetic column compatibility assertions passed' AS result;
ROLLBACK;
