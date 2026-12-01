-- STAGING ONLY, TEMPLATE; NOT EXECUTED. Requires exact-run deployment/DB authorization.
-- A private persistent gate is needed during the bounded invocation so concurrent
-- Edge isolates and sequential replays cannot create a second user.
-- Never enable a Data API schema or grant anon/authenticated access.
begin;
create schema mmh_market_identity_qa_v2104;
revoke all on schema mmh_market_identity_qa_v2104 from public, anon, authenticated;
create table mmh_market_identity_qa_v2104.run_gate (
 run_id text primary key check (run_id ~ '^mmh-market-qa-[a-f0-9]{32}$'),
 expires_at timestamptz not null,
 consumed_at timestamptz,
 temporary_user_id uuid,
 result_summary jsonb check (result_summary is null or jsonb_typeof(result_summary)='object')
);
alter table mmh_market_identity_qa_v2104.run_gate enable row level security;
revoke all on table mmh_market_identity_qa_v2104.run_gate from public, anon, authenticated;
-- Insert exactly one approved run_id and expiry via bound server parameters.
-- No reusable capability or token belongs here. Commit only after scoped approval.
rollback;
-- After the invocation, first replace the test Edge function with closed code.
-- Verify exact temporary account, session, identity and refresh-token absence.
-- Then drop only this dedicated gate table/schema with separate scope verification.
