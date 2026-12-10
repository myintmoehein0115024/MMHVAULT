-- STAGING ONLY. Persistent schema candidate; DO NOT execute without explicit approval.
-- No data writes, no grants, no trigger or function installation, no feature activation.
-- Operator must independently verify exact Auth-Staging project and free plan.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='5s';
LOCK TABLE public.personal_configuration IN ACCESS EXCLUSIVE MODE;
DO $preflight$
DECLARE t oid:='public.personal_configuration'::regclass;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid=t AND relrowsecurity AND NOT relforcerowsecurity AND relkind='r')
 OR (SELECT count(*) FROM pg_catalog.pg_attribute WHERE attrelid=t AND attnum>0 AND NOT attisdropped)<>5
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=t AND attname='subcategories_m004' AND NOT attisdropped)
 OR (SELECT count(*) FROM pg_catalog.pg_attribute WHERE attrelid=t AND attnum>0 AND NOT attisdropped AND attnotnull AND
 ((attname='user_id' AND atttypid='uuid'::regtype) OR (attname='config' AND atttypid='jsonb'::regtype) OR
 (attname IN ('language','timezone') AND atttypid='text'::regtype) OR (attname='updated_at' AND atttypid='timestamptz'::regtype)))<>5
 OR (SELECT count(*) FROM pg_catalog.pg_policy WHERE polrelid=t)<>5
 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid=t AND polname='mmh_v2_qa_legacy_isolation' AND NOT polpermissive)
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid=t AND NOT tgisinternal)
 OR pg_catalog.has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE')
 OR NOT (pg_catalog.has_table_privilege('authenticated',t,'SELECT') AND pg_catalog.has_table_privilege('authenticated',t,'INSERT') AND pg_catalog.has_table_privilege('authenticated',t,'UPDATE') AND pg_catalog.has_table_privilege('authenticated',t,'DELETE'))
 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid=t AND contype='p' AND convalidated AND pg_catalog.pg_get_constraintdef(oid)='PRIMARY KEY (user_id)')
 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid=t AND contype='f' AND convalidated AND confdeltype='c' AND confrelid='auth.users'::regclass AND pg_catalog.pg_get_constraintdef(oid)='FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE')
 THEN RAISE EXCEPTION 'M004 staging preflight differs; stop'; END IF;
END $preflight$;
ALTER TABLE public.personal_configuration
 ADD COLUMN subcategories_m004 jsonb,
 ADD CONSTRAINT m004_staging_column_closed CHECK (subcategories_m004 IS NULL) NOT VALID;
DO $verify$
DECLARE t oid:='public.personal_configuration'::regclass;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=t AND attname='subcategories_m004' AND atttypid='jsonb'::regtype AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped)
 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid=t AND conname='m004_staging_column_closed' AND contype='c' AND pg_catalog.pg_get_constraintdef(oid)='CHECK ((subcategories_m004 IS NULL)) NOT VALID')
 OR (SELECT count(*) FROM pg_catalog.pg_policy WHERE polrelid=t)<>5
 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid=t AND relrowsecurity)
 OR pg_catalog.has_column_privilege('anon',t,'subcategories_m004','SELECT')
 OR pg_catalog.has_column_privilege('anon',t,'subcategories_m004','UPDATE')
 OR NOT pg_catalog.has_column_privilege('authenticated',t,'subcategories_m004','SELECT')
 OR NOT pg_catalog.has_column_privilege('authenticated',t,'subcategories_m004','UPDATE')
 THEN RAISE EXCEPTION 'M004 closed column verification failed'; END IF;
END $verify$;
SELECT 'M004 staging column installed with closed write gate' AS result;
COMMIT;
