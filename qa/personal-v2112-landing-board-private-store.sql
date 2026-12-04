-- DRAFT ONLY: never auto-apply; Auth-Staging only after exact approval.
-- No existing schema changes, role creation, grants, auth changes or public exposure.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='8s';
CREATE SCHEMA mmh_landing_board_qa_v2112;
REVOKE ALL ON SCHEMA mmh_landing_board_qa_v2112 FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE mmh_landing_board_qa_v2112.cache (
  id smallint PRIMARY KEY CHECK(id=1),
  state jsonb NOT NULL CHECK (
    jsonb_typeof(state)='object' AND octet_length(state::text)<=16384
    AND state ?& ARRAY['version','seq','crypto','gold']
    AND state - ARRAY['version','seq','crypto','gold'] = '{}'::jsonb
    AND state->'version'='1'::jsonb
    AND jsonb_typeof(state->'seq')='number'
    AND jsonb_typeof(state->'crypto')='object'
    AND jsonb_typeof(state->'gold')='object'
  )
);
REVOKE ALL ON TABLE mmh_landing_board_qa_v2112.cache FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE mmh_landing_board_qa_v2112.cache ENABLE ROW LEVEL SECURITY;
INSERT INTO mmh_landing_board_qa_v2112.cache(id,state) VALUES(1,'{"version":1,"seq":0,"crypto":{"nextAt":0,"ticket":0,"quote":null},"gold":{"nextAt":0,"ticket":0,"quote":null}}'::jsonb);
-- Intentionally no policies or runtime role grants. Only empty initial state.
-- Explicit review/authorization of dedicated connection identity is a separate step.
COMMIT;
