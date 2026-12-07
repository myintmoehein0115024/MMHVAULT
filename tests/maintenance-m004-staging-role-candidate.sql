-- REVIEW ONLY; NOT A MIGRATION. DO NOT EXECUTE against production.
-- Requires separately approved rollback-only role fixture first.
-- These are proposed NOLOGIN roles, not credentials; no authentication setup.
-- Requires the corrected candidate tables from fb5dbda in the same transaction.
-- The runtime needs no business/auth schema grants. A separate private verifier
-- owner would need column-level access to approved staging session metadata;
-- that grant is intentionally NOT supplied here and the verifier stays absent.
BEGIN;
DO $guard$
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('m004_staging_candidate') IS NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='m004_staging_runtime')
 THEN RAISE EXCEPTION 'Unexpected review environment'; END IF;
END $guard$;
CREATE ROLE m004_staging_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA m004_staging_candidate TO m004_staging_runtime;
GRANT SELECT ON m004_staging_candidate.gate TO m004_staging_runtime;
GRANT UPDATE(admissions,mutations) ON m004_staging_candidate.gate TO m004_staging_runtime;
GRANT SELECT(user_id,workspace,allowed,revision,config,graph) ON m004_staging_candidate.workspaces TO m004_staging_runtime;
GRANT UPDATE(config,revision) ON m004_staging_candidate.workspaces TO m004_staging_runtime;
GRANT SELECT(workspace,operation_id,request,result),INSERT(workspace,operation_id,request,result) ON m004_staging_candidate.receipts TO m004_staging_runtime;
-- RLS trusts only this private server role for synthetic objects.
-- It is NOT per-user DB isolation; server dispatch derives workspace.
-- No memberships, role activation, passwords, or executable endpoints.
CREATE POLICY m004_gate_select ON m004_staging_candidate.gate FOR SELECT TO m004_staging_runtime USING (true);
CREATE POLICY m004_gate_update ON m004_staging_candidate.gate FOR UPDATE TO m004_staging_runtime USING (true) WITH CHECK (true);
CREATE POLICY m004_workspace_select ON m004_staging_candidate.workspaces FOR SELECT TO m004_staging_runtime USING (allowed);
CREATE POLICY m004_workspace_update ON m004_staging_candidate.workspaces FOR UPDATE TO m004_staging_runtime USING (allowed) WITH CHECK (allowed);
CREATE POLICY m004_receipt_select ON m004_staging_candidate.receipts FOR SELECT TO m004_staging_runtime USING (EXISTS(SELECT 1 FROM m004_staging_candidate.workspaces w WHERE w.workspace=receipts.workspace AND w.allowed));
CREATE POLICY m004_receipt_insert ON m004_staging_candidate.receipts FOR INSERT TO m004_staging_runtime WITH CHECK (EXISTS(SELECT 1 FROM m004_staging_candidate.workspaces w WHERE w.workspace=receipts.workspace AND w.allowed));
-- Runtime privilege review must detect effective access inherited through
-- PUBLIC, role memberships, existing callable functions and other schemas.
-- Do not modify any existing grants to force a pass.
-- Check non-allowlisted access, denied columns, no direct auth reads, no
-- broad privileges, expiry, rollback and cleanup before considering login.
ROLLBACK;
