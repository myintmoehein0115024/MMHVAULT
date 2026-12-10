-- M004 third synthetic slot: REVIEW ONLY. Not executed. Auth-Staging only.
-- No account records, credentials, factor contents, tokens or financial rows.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '5s';
SELECT n.nspname AS schema_name, c.relname AS relation_name,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE (n.nspname='public' AND c.relname IN
 ('mmh_v2_qa_identities','mmh_v2_qa_session_probe','mmh_v2_qa_finance_ledger','mmh_v2_qa_member_directory'))
 OR (n.nspname='mmh_v2_qa_security' AND c.relname='service_roles')
ORDER BY 1,2;
SELECT n.nspname AS schema_name,c.relname AS relation_name,k.conname AS constraint_name,
       k.contype AS constraint_type,
       position('qa_v2_alpha' in pg_catalog.pg_get_constraintdef(k.oid))>0 AS alpha_literal,
       position('qa_v2_beta' in pg_catalog.pg_get_constraintdef(k.oid))>0 AS beta_literal,
       position('qa_v2_m004' in pg_catalog.pg_get_constraintdef(k.oid))>0 AS m004_literal
FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class c ON c.oid=k.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE (n.nspname='public' AND c.relname IN
 ('mmh_v2_qa_identities','mmh_v2_qa_session_probe','mmh_v2_qa_finance_ledger','mmh_v2_qa_member_directory'))
 OR (n.nspname='mmh_v2_qa_security' AND c.relname='service_roles')
ORDER BY 1,2,3;
SELECT schemaname,tablename,policyname,cmd,
       position('qa_v2_alpha' in coalesce(qual,'')||coalesce(with_check,''))>0 AS alpha_literal,
       position('qa_v2_beta' in coalesce(qual,'')||coalesce(with_check,''))>0 AS beta_literal,
       position('qa_v2_m004' in coalesce(qual,'')||coalesce(with_check,''))>0 AS m004_literal,
       position('session_allowed' in coalesce(qual,'')||coalesce(with_check,''))>0 AS session_guard_reference
FROM pg_catalog.pg_policies
WHERE schemaname='public' AND (tablename LIKE 'mmh_v2_qa_%' OR
 position('is_new_qa_identity' in coalesce(qual,'')||coalesce(with_check,''))>0)
ORDER BY 1,2,3;
SELECT n.nspname AS schema_name,p.proname AS function_name,p.prosecdef AS security_definer,
       position('qa_v2_alpha' in p.prosrc)>0 AS alpha_literal,
       position('qa_v2_beta' in p.prosrc)>0 AS beta_literal,
       position('qa_v2_m004' in p.prosrc)>0 AS m004_literal
FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='mmh_v2_qa_security' AND p.proname IN
 ('session_allowed','is_new_qa_identity','service_member','service_admin')
ORDER BY 1,2;
ROLLBACK;
