-- REVIEW ONLY: isolated, rollback-only candidate for CLOSED receipt storage.
-- Not a migration, not a registration endpoint. Separate approval required.
-- No existing business objects, Auth rows, secrets, shared role changes,
-- role grants, service keys, or native Auth calls.
BEGIN;
SET LOCAL statement_timeout = '5s';
CREATE SCHEMA m004_receipt_closed_fixture;
REVOKE ALL ON SCHEMA m004_receipt_closed_fixture FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE m004_receipt_closed_fixture.receipts (
 slot text PRIMARY KEY CHECK(slot='qa_v2_m004'),
 operation_id uuid NOT NULL UNIQUE CHECK(operation_id<>'00000000-0000-0000-0000-000000000000'),
 admission_id uuid NOT NULL UNIQUE CHECK(admission_id<>'00000000-0000-0000-0000-000000000000'),
 reserved_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>reserved_at AND expires_at<=reserved_at+interval '30 minutes'),
 revision integer NOT NULL,
 state text NOT NULL,
 owner_id uuid CHECK(owner_id<>'00000000-0000-0000-0000-000000000000'),
 CHECK((state='reserved' AND revision=1 AND owner_id IS NULL)
 OR (state IN ('claiming','expired') AND revision=2 AND owner_id IS NULL)
 OR (state='reconcile' AND revision=3)
 OR (state='created' AND revision IN (3,4) AND owner_id IS NOT NULL)
 OR (state='active' AND revision IN (4,5) AND owner_id IS NOT NULL))
);
ALTER TABLE m004_receipt_closed_fixture.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_receipt_closed_fixture.receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE m004_receipt_closed_fixture.receipts FROM PUBLIC, anon, authenticated, service_role;
-- Deliberately no RLS policies and no runtime role. No accessible endpoint.
-- The test checks catalog/ACL conditions; no actual user impersonation.
DO $review$
DECLARE role_name text; rls boolean; forced boolean;
BEGIN
 SELECT c.relrowsecurity,c.relforcerowsecurity INTO rls,forced
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='m004_receipt_closed_fixture' AND c.relname='receipts';
 IF rls IS DISTINCT FROM true OR forced IS DISTINCT FROM true THEN RAISE EXCEPTION 'RLS flags missing'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='m004_receipt_closed_fixture') THEN RAISE EXCEPTION 'unexpected policies'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF pg_catalog.has_schema_privilege(role_name,'m004_receipt_closed_fixture','USAGE')
  OR pg_catalog.has_schema_privilege(role_name,'m004_receipt_closed_fixture','CREATE')
  OR pg_catalog.has_table_privilege(role_name,'m004_receipt_closed_fixture.receipts','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'unexpected effective privilege: %',role_name;
  END IF;
 END LOOP;
END $review$;
SELECT 'closed receipt catalog and ACL fixture passed' AS result;
ROLLBACK;
