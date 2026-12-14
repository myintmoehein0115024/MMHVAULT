# Future Assets Cloud Sync R6 — server-only CAS candidate (NOT FOR PRODUCTION)

R5-compatible endpoint names. No client table privileges; both private elevated implementations enforce owner, verified session, current account and N10 before any read or write. The private schema must remain outside the Data API exposed schemas. RLS enabled with no client policies; function owner privileges and all inherited roles must be independently reviewed before any activation. Hard delete cascades, soft-delete trigger purges plan and successful revision ledger. Revision UUID history prevents ABA and is deleted with membership; storage grows one small row per successful write, so review free quota before activation. No changes to financial-account deletion, ledger reset or downloaded backup files. The session check rejects missing/revoked/wrong-owner/explicitly expired sessions; it is not a replacement for all Auth configured inactivity or timebox rules. N10 remains unchanged. Concurrent auth changes may produce transaction errors, which must fail closed; no automatic write retry. Device caches on offline devices cannot be remotely erased; verify owner isolation and clearing on next authenticated contact; R5's denial behavior deliberately preserves drafts and is not proof of deleted-account cache purge. No actual REST login, MFA or browser evidence asserted here. Candidate must be reviewed against exact staging and production metadata before use; not an automatic migration.

```sql
-- R6 candidate, not a migration; do not execute against production.
-- Requires the pre-existing mmh_n10_security.mfa_access_ok() guard.
-- New objects only; no CREATE OR REPLACE on existing security objects.
create schema mmh_future_forecast_private_r6;
revoke all on schema mmh_future_forecast_private_r6 from public, anon, authenticated, service_role;
grant usage on schema mmh_future_forecast_private_r6 to authenticated;

create table public.mmh_future_forecast_plans_r1 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null,
  plan jsonb not null,
  constraint mmh_future_forecast_plan_shape check (
    jsonb_typeof(plan) = 'object' and plan ? 'version'
    and plan->'version' = '3'::jsonb and octet_length(plan::text) <= 8388608
  )
);
alter table public.mmh_future_forecast_plans_r1 enable row level security;
revoke all on table public.mmh_future_forecast_plans_r1 from public, anon, authenticated, service_role;

-- Prevent ABA: an old successful revision cannot be reused as a new revision.
create table mmh_future_forecast_private_r6.used_revisions (
  user_id uuid not null references auth.users(id) on delete cascade,
  revision uuid not null,
  primary key(user_id,revision)
);
alter table mmh_future_forecast_private_r6.used_revisions enable row level security;
revoke all on table mmh_future_forecast_private_r6.used_revisions from public, anon, authenticated, service_role;

-- Only the private RPC implementation owner may perform table operations.
-- Every operation checks the authenticated owner, current user and session,
-- and existing N10. Locks serialize against hard/soft deletion and sign-out.
create function mmh_future_forecast_private_r6.assert_access(p_owner uuid)
returns void language plpgsql volatile security invoker set search_path = ''
as $fn$
declare v_session uuid;
begin
  if auth.uid() is null or p_owner is distinct from auth.uid()
     or auth.jwt()->>'role' is distinct from 'authenticated'
     or auth.jwt()->>'is_anonymous' is distinct from 'false' then
    raise exception using errcode='42501',message='Forecast account verification required';
  end if;
  begin
    v_session := (auth.jwt()->>'session_id')::uuid;
  exception when invalid_text_representation then
    raise exception using errcode='42501',message='Forecast account verification required';
  end;
  perform 1 from auth.users u where u.id=p_owner
    and u.deleted_at is null and not u.is_anonymous
    and (u.banned_until is null or u.banned_until<=statement_timestamp())
    for share;
  if not found then
    raise exception using errcode='42501',message='Forecast account verification required';
  end if;
  perform 1 from auth.sessions s where s.id=v_session and s.user_id=p_owner
    and (s.not_after is null or s.not_after>statement_timestamp())
    for share;
  if not found or mmh_n10_security.mfa_access_ok() is not true then
    raise exception using errcode='42501',message='Forecast account verification required';
  end if;
end
$fn$;
revoke all on function mmh_future_forecast_private_r6.assert_access(uuid) from public, anon, authenticated, service_role;

create function mmh_future_forecast_private_r6.read_plan(p_owner uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $fn$
declare v_row jsonb;
begin
  perform mmh_future_forecast_private_r6.assert_access(p_owner);
  select jsonb_build_object('revision',f.revision,'plan',f.plan) into v_row
    from public.mmh_future_forecast_plans_r1 f where f.user_id=p_owner;
  return jsonb_build_object('owner',p_owner,'status',case when found then 'found' else 'empty' end,'row',v_row);
end
$fn$;

create function mmh_future_forecast_private_r6.save_plan(p_owner uuid,p_expected_revision uuid,p_revision uuid,p_plan jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $fn$
declare v_row jsonb;
begin
  perform mmh_future_forecast_private_r6.assert_access(p_owner);
  if p_revision is null or p_revision is not distinct from p_expected_revision
     or p_plan is null or jsonb_typeof(p_plan) is distinct from 'object'
     or p_plan->'version' is distinct from '3'::jsonb
     or octet_length(p_plan::text)>8388608 then
    raise exception using errcode='22023',message='Invalid forecast request';
  end if;
  if p_expected_revision is null then
    insert into public.mmh_future_forecast_plans_r1 as f(user_id,revision,plan)
      values(p_owner,p_revision,p_plan) on conflict(user_id) do nothing
      returning jsonb_build_object('revision',f.revision,'plan',f.plan) into v_row;
  else
    update public.mmh_future_forecast_plans_r1 f set revision=p_revision,plan=p_plan
      where f.user_id=p_owner and f.revision=p_expected_revision
      returning jsonb_build_object('revision',f.revision,'plan',f.plan) into v_row;
  end if;
  if v_row is null then
    return jsonb_build_object('owner',p_owner,'status','conflict','row',null);
  end if;
  -- A duplicate raises and rolls back the plan write in the same transaction.
  insert into mmh_future_forecast_private_r6.used_revisions(user_id,revision)
    values(p_owner,p_revision) on conflict do nothing;
  if not found then
    raise exception using errcode='22023',message='Forecast revision already used';
  end if;
  return jsonb_build_object('owner',p_owner,'status','saved','row',v_row);
end
$fn$;
revoke all on function mmh_future_forecast_private_r6.read_plan(uuid) from public, anon, authenticated, service_role;
revoke all on function mmh_future_forecast_private_r6.save_plan(uuid,uuid,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function mmh_future_forecast_private_r6.read_plan(uuid) to authenticated;
grant execute on function mmh_future_forecast_private_r6.save_plan(uuid,uuid,uuid,jsonb) to authenticated;

-- Preserve R5 client RPC names and payloads. Exposed functions are invokers.
create function public.mmh_future_forecast_read_r3(p_owner uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $fn$ select mmh_future_forecast_private_r6.read_plan(p_owner) $fn$;
create function public.mmh_future_forecast_save_r3(p_owner uuid,p_expected_revision uuid,p_revision uuid,p_plan jsonb)
returns jsonb language sql volatile security invoker set search_path = ''
as $fn$ select mmh_future_forecast_private_r6.save_plan(p_owner,p_expected_revision,p_revision,p_plan) $fn$;
revoke all on function public.mmh_future_forecast_read_r3(uuid) from public, anon, authenticated, service_role;
revoke all on function public.mmh_future_forecast_save_r3(uuid,uuid,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mmh_future_forecast_read_r3(uuid) to authenticated;
grant execute on function public.mmh_future_forecast_save_r3(uuid,uuid,uuid,jsonb) to authenticated;

-- Auth hard deletion cascades. Soft deletion explicitly removes forecast data.
create function mmh_future_forecast_private_r6.purge_soft_deleted()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    delete from public.mmh_future_forecast_plans_r1 where user_id=new.id;
    delete from mmh_future_forecast_private_r6.used_revisions where user_id=new.id;
  end if;
  return new;
end
$fn$;
revoke all on function mmh_future_forecast_private_r6.purge_soft_deleted() from public, anon, authenticated, service_role;
create trigger mmh_future_forecast_purge_soft_r6
  after update of deleted_at on auth.users for each row
  execute function mmh_future_forecast_private_r6.purge_soft_deleted();
```
