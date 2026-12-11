-- Read-only metadata checks, never read auth.users/auth.sessions rows.
SELECT current_user AS executor,
 (SELECT rolcreaterole OR rolsuper FROM pg_roles WHERE rolname=current_user) AS can_create_role,
 to_regnamespace('cs_v012_trial') IS NULL AS schema_absent,
 NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('cs_v012_trial_owner','cs_v012_trial_runner')) AS roles_absent,
 has_schema_privilege(current_user,'auth','USAGE WITH GRANT OPTION') AS can_grant_auth_usage,
 has_column_privilege(current_user,'auth.sessions','id','SELECT WITH GRANT OPTION') AS can_grant_session_id,
 has_column_privilege(current_user,'auth.sessions','user_id','SELECT WITH GRANT OPTION') AS can_grant_session_user_id,
 (SELECT count(*)=2 FROM information_schema.columns WHERE table_schema='auth' AND table_name='sessions' AND column_name IN('id','user_id') AND udt_name='uuid') AS expected_session_columns,
 to_regprocedure('pg_catalog.sha256(bytea)') IS NOT NULL AS sha256_available,
 to_regprocedure('pg_catalog.gen_random_uuid()') IS NOT NULL AS uuid_available,
 to_regprocedure('pg_catalog.pg_advisory_xact_lock(bigint)') IS NOT NULL AS advisory_lock_available;
-- Stop on any missing capability. Do not grant broader permissions or change existing auth roles.
