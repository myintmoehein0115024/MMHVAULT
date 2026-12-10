-- STAGING ONLY. Separate explicit cleanup approval required.
-- Only remove the still-closed, unused staging candidate. No CASCADE.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='5s';
LOCK TABLE public.personal_configuration IN ACCESS EXCLUSIVE MODE;
DO $check$
DECLARE t oid:='public.personal_configuration'::regclass;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=t AND attname='subcategories_m004' AND atttypid='jsonb'::regtype AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped)
 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid=t AND conname='m004_staging_column_closed' AND contype='c' AND pg_catalog.pg_get_constraintdef(oid)='CHECK ((subcategories_m004 IS NULL)) NOT VALID')
 OR EXISTS(SELECT 1 FROM public.personal_configuration WHERE subcategories_m004 IS NOT NULL)
 THEN RAISE EXCEPTION 'M004 cleanup refused: candidate differs or data exists'; END IF;
END $check$;
ALTER TABLE public.personal_configuration DROP CONSTRAINT m004_staging_column_closed, DROP COLUMN subcategories_m004 RESTRICT;
SELECT 'M004 unused closed staging column removed' AS result;
COMMIT;
