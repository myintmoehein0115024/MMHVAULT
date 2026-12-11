-- CANDIDATE ONLY. Execute only with explicit approval in MMHVAULT-Auth-Staging.
-- No live login or password. Never run in production.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $preflight$
BEGIN
 IF to_regnamespace('cs_v013_tls_fixture') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='cs_v013_tls_read_qa') THEN
  RAISE EXCEPTION 'QA_RESOURCE_COLLISION';
 END IF;
END $preflight$;
CREATE ROLE cs_v013_tls_read_qa NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1;
ALTER ROLE cs_v013_tls_read_qa SET default_transaction_read_only TO on;
ALTER ROLE cs_v013_tls_read_qa SET search_path TO pg_catalog;
CREATE SCHEMA cs_v013_tls_fixture;
REVOKE ALL ON SCHEMA cs_v013_tls_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v013_tls_fixture.probe(id integer PRIMARY KEY CHECK(id=1),marker text NOT NULL CHECK(marker='mmh-cs-v013-public-fixture'));
INSERT INTO cs_v013_tls_fixture.probe VALUES(1,'mmh-cs-v013-public-fixture');
ALTER TABLE cs_v013_tls_fixture.probe ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_tls_fixture.probe FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE cs_v013_tls_fixture.probe FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA cs_v013_tls_fixture TO cs_v013_tls_read_qa;
GRANT SELECT ON TABLE cs_v013_tls_fixture.probe TO cs_v013_tls_read_qa;
CREATE POLICY tls_probe_select ON cs_v013_tls_fixture.probe FOR SELECT TO cs_v013_tls_read_qa USING (id=1);
DO $acl$
DECLARE r text:='cs_v013_tls_read_qa';
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r AND NOT rolcanlogin AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls AND NOT rolinherit AND rolconnlimit=1) THEN RAISE EXCEPTION 'QA_ROLE_ATTRIBUTES'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles p WHERE p.rolname<>r AND pg_has_role(r,p.oid,'MEMBER')) THEN RAISE EXCEPTION 'QA_ROLE_MEMBERSHIP'; END IF;
 IF NOT has_schema_privilege(r,'cs_v013_tls_fixture','USAGE') OR has_schema_privilege(r,'cs_v013_tls_fixture','CREATE') OR NOT has_table_privilege(r,'cs_v013_tls_fixture.probe','SELECT') OR has_table_privilege(r,'cs_v013_tls_fixture.probe','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN RAISE EXCEPTION 'QA_FIXTURE_ACL'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname NOT LIKE 'pg_%' AND ns.nspname NOT IN ('information_schema','cs_v013_tls_fixture') AND c.relkind IN ('r','p','v','m','f') AND has_schema_privilege(r,ns.oid,'USAGE') AND (has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'QA_CROSS_SCHEMA_RELATION'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname NOT LIKE 'pg_%' AND ns.nspname NOT IN ('information_schema','cs_v013_tls_fixture') AND has_schema_privilege(r,ns.oid,'USAGE') AND has_function_privilege(r,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'QA_CROSS_SCHEMA_FUNCTION'; END IF;
 IF EXISTS(SELECT 1 FROM pg_namespace ns WHERE ns.nspname NOT LIKE 'pg_%' AND ns.nspname NOT IN ('information_schema','cs_v013_tls_fixture') AND has_schema_privilege(r,ns.oid,'CREATE')) THEN RAISE EXCEPTION 'QA_CROSS_SCHEMA_CREATE'; END IF;
END $acl$;
COMMIT;
