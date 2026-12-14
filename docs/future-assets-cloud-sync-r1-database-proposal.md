# Future Assets Cloud Sync R1 — isolated database proposal (NOT APPROVED FOR EXECUTION)

Status: development only. This file is documentation, not an automatic migration. Do not run against production or release the client until a separate approved security review, staging test and production activation exist.

## Proposed storage

One owner-scoped forecast document per account, independent of transactions, balances, investments, budgets, and official exchange rates. Client reads by authenticated owner, creates only if absent, and replaces only with the expected previous revision. The revision is an opaque UUID; no device clock ordering. No service role key in browser, no realtime subscription, scheduled job or additional paid resource.

Candidate SQL for disposable test environments only (existing account-access/MFA policies, account deletion and data export requirements must be reviewed before production adaptation):

```sql
begin;
create table public.mmh_future_forecast_plans_r1 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null,
  plan jsonb not null,
  constraint mmh_future_forecast_plan_shape check (
    jsonb_typeof(plan) = 'object'
    and plan ? 'version'
    and plan->'version' = '3'::jsonb
    and octet_length(plan::text) <= 8388608
  )
);
alter table public.mmh_future_forecast_plans_r1 enable row level security;
revoke all on table public.mmh_future_forecast_plans_r1 from public, anon, authenticated;
grant select (user_id, revision, plan), insert (user_id, revision, plan),
  update (revision, plan) on table public.mmh_future_forecast_plans_r1 to authenticated;
create policy forecast_read_own on public.mmh_future_forecast_plans_r1
  for select to authenticated using (
    (select auth.uid()) = user_id
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  );
create policy forecast_insert_own on public.mmh_future_forecast_plans_r1
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  );
create policy forecast_update_own on public.mmh_future_forecast_plans_r1
  for update to authenticated using (
    (select auth.uid()) = user_id
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  ) with check (
    (select auth.uid()) = user_id
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  );
commit;
```

## Required before any production activation

- Verify actual existing account-level access rules, MFA compatibility, suspended accounts, deletion/export lifecycle, grants, exposed schemas and free quota. Adapt only the new table's rules; never weaken existing financial protection. Do not execute this draft on production.
- Isolated test with two distinct accounts and two independent sessions of account A. Check anon/anonymous-auth rejection, cross-owner select/insert/update rejection, immutable owner, compare-and-swap stale update and concurrent first insert, error/timeout behavior, reload/visibility/focus and logout/login in-flight results.
- Existing local plans: first device must explicitly save. If the account already has a different cloud plan, preserve local state and require explicit replacement confirmation or load the cloud version; retain a local pre-cloud backup when possible.
- A save is successful only after the returned row confirms the expected new revision. Network failure does not claim success. The cloud read occurs on Future Assets entry/resume/focus (5-second throttle); no always-on push or paid service. Unsaved local edits are not replaced by background reads.
- Before release, review app.html script cache version and service worker behavior against the latest main; publish only after separate approval. Actual browser/iPhone PWA, real auth and database integration are not yet verified.

No production SQL, production data read/write, deployment or paid resource is authorized by this draft.
