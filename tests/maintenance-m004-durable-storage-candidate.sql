-- REVIEW ONLY: M004 durable storage shape for a subsequent isolated Auth-Staging test.
-- NOT a migration. No execution approved in the current development turn.
-- Synthetic owner registry and ledger are placeholders for future reviewed real
-- auth.users/transactions binding. Never execute this file on production.
BEGIN;
CREATE SCHEMA m004_durable_qa;
REVOKE ALL ON SCHEMA m004_durable_qa FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE m004_durable_qa.owner_fixture(
 owner_id uuid PRIMARY KEY
);
CREATE TABLE m004_durable_qa.legacy_config_fixture(
 owner_id uuid PRIMARY KEY REFERENCES m004_durable_qa.owner_fixture ON DELETE CASCADE,
 updated_at timestamptz NOT NULL,
 graph jsonb NOT NULL CHECK(jsonb_typeof(graph)='object')
);
CREATE TABLE m004_durable_qa.tree_state(
 owner_id uuid PRIMARY KEY REFERENCES m004_durable_qa.owner_fixture ON DELETE CASCADE,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 legacy_stamp timestamptz NOT NULL,
 tree jsonb NOT NULL CHECK(jsonb_typeof(tree)='object' AND octet_length(tree::text)<=5000000),
 root_protection jsonb NOT NULL CHECK(jsonb_typeof(root_protection)='object' AND octet_length(root_protection::text)<=5000000)
);
CREATE TABLE m004_durable_qa.ledger_fixture(
 id bigint GENERATED ALWAYS AS IDENTITY (START WITH 9007199254740993) PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES m004_durable_qa.owner_fixture ON DELETE CASCADE,
 category text NOT NULL,
 amount numeric(20,6) NOT NULL,
 UNIQUE(owner_id,id)
);
CREATE TABLE m004_durable_qa.operations(
 owner_id uuid NOT NULL REFERENCES m004_durable_qa.owner_fixture ON DELETE CASCADE,
 operation_id uuid NOT NULL,
 expected_revision bigint NOT NULL CHECK(expected_revision>=0),
 expected_legacy_stamp timestamptz NOT NULL,
 request jsonb NOT NULL CHECK(jsonb_typeof(request)='object' AND octet_length(request::text)<=32768),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','committed')),
 record_id bigint,
 result jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,operation_id),
 UNIQUE(owner_id,record_id),
 FOREIGN KEY(owner_id,record_id) REFERENCES m004_durable_qa.ledger_fixture(owner_id,id),
 CHECK((status='pending' AND record_id IS NULL AND result IS NULL) OR
       (status='committed' AND record_id IS NOT NULL AND result IS NOT NULL
        AND jsonb_typeof(result)='object' AND jsonb_typeof(result->'recordId')='string'
        AND result->>'recordId'=record_id::text))
);
CREATE UNIQUE INDEX m004_one_pending_per_owner ON m004_durable_qa.operations(owner_id) WHERE status='pending';
CREATE TABLE m004_durable_qa.historical_paths(
 owner_id uuid NOT NULL,
 record_id bigint NOT NULL,
 operation_id uuid NOT NULL,
 root_ids jsonb NOT NULL CHECK(jsonb_typeof(root_ids)='object'),
 canonical jsonb NOT NULL CHECK(jsonb_typeof(canonical)='object'),
 path jsonb NOT NULL CHECK(jsonb_typeof(path)='array' AND jsonb_array_length(path) BETWEEN 1 AND 64),
 PRIMARY KEY(owner_id,record_id),
 UNIQUE(owner_id,operation_id),
 FOREIGN KEY(owner_id,record_id) REFERENCES m004_durable_qa.ledger_fixture(owner_id,id),
 FOREIGN KEY(owner_id,operation_id) REFERENCES m004_durable_qa.operations(owner_id,operation_id)
);
-- Default closed. Explicit owner-scoped, MFA-checked read policies and narrow
-- command entry points must be designed and tested separately. No direct writes
-- or live API access. No application code may activate this shape yet.
ALTER TABLE m004_durable_qa.owner_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.legacy_config_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.tree_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.ledger_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.historical_paths ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_durable_qa FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA m004_durable_qa FROM PUBLIC,anon,authenticated,service_role;
-- Full test must add isolated owner fixtures and assertions inside this transaction.
-- Structure-only draft deliberately provides no RPC or grant.
ROLLBACK;
