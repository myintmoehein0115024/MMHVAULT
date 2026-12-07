-- REVIEW ONLY: not a migration, not approved for deployment.
-- Runs as a rollback-only structure check if separately approved in Auth-Staging.
-- No grants or real identity inserts. No changes to existing auth/business tables.
BEGIN;
CREATE SCHEMA m004_staging_candidate;
REVOKE ALL ON SCHEMA m004_staging_candidate FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE m004_staging_candidate.gate (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 generation uuid NOT NULL,
 enabled boolean NOT NULL DEFAULT false,
 expires_at timestamptz NOT NULL,
 admissions integer NOT NULL DEFAULT 0 CHECK(admissions BETWEEN 0 AND 40),
 mutations integer NOT NULL DEFAULT 0 CHECK(mutations BETWEEN 0 AND 8),
 CHECK(mutations<=admissions)
);
CREATE TABLE m004_staging_candidate.workspaces (
 user_id uuid PRIMARY KEY,
 workspace text NOT NULL UNIQUE CHECK(workspace ~ '^synthetic-[A-Za-z0-9_-]{1,110}$'),
 allowed boolean NOT NULL DEFAULT false,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision BETWEEN 0 AND 9007199254740991),
 config jsonb NOT NULL,
 graph jsonb NOT NULL,
 CHECK((jsonb_typeof(config)='object' AND jsonb_typeof(config->'owner')='string' AND jsonb_typeof(config->'revision')='number' AND config->>'owner'=workspace AND config->>'revision'=revision::text) IS TRUE),
 CHECK((jsonb_typeof(graph)='object' AND jsonb_typeof(graph->'ownerId')='string' AND graph->>'ownerId'=workspace) IS TRUE),
 CHECK(octet_length(config::text)<=5000000 AND octet_length(graph::text)<=5000000)
);
CREATE TABLE m004_staging_candidate.receipts (
 workspace text NOT NULL REFERENCES m004_staging_candidate.workspaces(workspace) ON DELETE CASCADE,
 operation_id uuid NOT NULL,
 request text NOT NULL CHECK(octet_length(request)<=100000),
 result jsonb NOT NULL CHECK((jsonb_typeof(result)='object' AND jsonb_typeof(result->'operationId')='string' AND result->>'operationId'=operation_id::text AND jsonb_typeof(result->'status')='string' AND result->>'status'='committed' AND jsonb_typeof(result->'revision')='string' AND result->>'revision' ~ '^(0|[1-9][0-9]{0,15})$' AND (length(result->>'revision')<16 OR (result->>'revision') COLLATE "C" <= '9007199254740991')) IS TRUE),
 PRIMARY KEY(workspace,operation_id)
);
ALTER TABLE m004_staging_candidate.gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_staging_candidate.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_staging_candidate.receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_staging_candidate FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO m004_staging_candidate.gate(generation,expires_at) VALUES('00000000-0000-4000-8000-000000000001',clock_timestamp());
-- No policies or runtime role grants: all application roles remain denied.
-- Any future private service role/connection and session verifier require review.
ROLLBACK;
