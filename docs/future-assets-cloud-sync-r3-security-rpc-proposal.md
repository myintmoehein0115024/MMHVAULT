# Future Assets Cloud Sync R3 — production metadata review and RPC candidate (NOT FOR EXECUTION)

Base: R2 commit 3dbdaf3486112e39d82826c4b66cd8517b292ac2. Scope: production catalog SELECT only; no financial rows, member identities, session records or production writes accessed.

## Verified production metadata
- Main app's configured production project matched the connected production project.
- Forecast table is absent.
- Existing personal configuration, budget and transaction authenticated policies include restrictive N10 MFA protection. Existing N10 guard permits authenticated users without verified factors, and requires AAL2 if a verified factor exists. Its schema usage and execute grants to authenticated already exist.
- Public schema usage is granted to authenticated. Production default ACLs include broad anon/authenticated grants on new public tables and functions; explicit revocation on new objects is mandatory.
- No account lifecycle export/delete RPC was identified by the catalog name scan; this does not prove there is no lifecycle implementation. Existing app backup export enumeration does not include the proposed forecast table. Add forecast export/restore integration or disclose separate backup scope before release. FK cascade only covers actual auth-user deletion, not other account reset or deletion flows.

## Design
R1 table + restrictive existing N10 guard; never modify the guard. Two SECURITY INVOKER RPCs use explicit expected owner, N10 verification, owner RLS and revision CAS. Responses distinguish denied (42501), truly empty, found, conflict and saved; client rejects mismatched owner or revision receipts. No elevated privileges or service-role client credentials. Direct table grants remain needed for invoker RPCs; they are owner/MFA limited but a caller can directly update its own row without CAS, so CAS guarantees apply to the APP RPC path, not arbitrary direct table clients. If universal CAS is required, redesign separately.

## Candidate SQL for later approved isolated test only
Not executed. Do not deploy to production. The prior R2 18 checks apply to R1 DDL, not this revised RPC and MFA design.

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
-- Mandatory production-equivalent guard; do not redefine the existing N10 function.
create policy forecast_n10_required on public.mmh_future_forecast_plans_r1
  as restrictive for all to authenticated
  using ((select mmh_n10_security.mfa_access_ok()))
  with check ((select mmh_n10_security.mfa_access_ok()));

create function public.mmh_future_forecast_read_r3(p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $fn$
declare v_row jsonb;
begin
  if auth.uid() is null or p_owner is distinct from auth.uid()
     or coalesce(auth.jwt()->>'is_anonymous','false') = 'true'
     or mmh_n10_security.mfa_access_ok() is not true then
    raise exception using errcode='42501', message='Forecast account verification required';
  end if;
  select jsonb_build_object('revision',f.revision,'plan',f.plan) into v_row
    from public.mmh_future_forecast_plans_r1 f where f.user_id=p_owner;
  return jsonb_build_object('owner',p_owner,'status',case when found then 'found' else 'empty' end,'row',v_row);
end
$fn$;

create function public.mmh_future_forecast_save_r3(p_owner uuid,p_expected_revision uuid,p_revision uuid,p_plan jsonb)
returns jsonb language plpgsql volatile security invoker set search_path = ''
as $fn$
declare v_row jsonb;
begin
  if auth.uid() is null or p_owner is distinct from auth.uid()
     or coalesce(auth.jwt()->>'is_anonymous','false') = 'true'
     or mmh_n10_security.mfa_access_ok() is not true then
    raise exception using errcode='42501', message='Forecast account verification required';
  end if;
  if p_revision is null or p_revision is not distinct from p_expected_revision
     or p_plan is null then
    raise exception using errcode='22023', message='Invalid forecast request';
  end if;
  if p_expected_revision is null then
    insert into public.mmh_future_forecast_plans_r1 as f(user_id,revision,plan)
      values(p_owner,p_revision,p_plan)
      on conflict(user_id) do nothing
      returning jsonb_build_object('revision',f.revision,'plan',f.plan) into v_row;
  else
    update public.mmh_future_forecast_plans_r1 f set revision=p_revision,plan=p_plan
      where f.user_id=p_owner and f.revision=p_expected_revision
      returning jsonb_build_object('revision',f.revision,'plan',f.plan) into v_row;
  end if;
  if v_row is null then
    return jsonb_build_object('owner',p_owner,'status','conflict','row',null);
  end if;
  return jsonb_build_object('owner',p_owner,'status','saved','row',v_row);
end
$fn$;
revoke all on function public.mmh_future_forecast_read_r3(uuid) from public, anon, authenticated, service_role;
revoke all on function public.mmh_future_forecast_save_r3(uuid,uuid,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mmh_future_forecast_read_r3(uuid) to authenticated;
grant execute on function public.mmh_future_forecast_save_r3(uuid,uuid,uuid,jsonb) to authenticated;
commit;
```

## Release gates
Actual isolated N10 fixture verification (unenrolled AAL1 accepted; enrolled AAL1 denied; AAL2 accepted), anonymous and wrong-owner denied, no-row vs denied distinction, grant readback, concurrent insert/update, actual REST auth/receipt and rollback. Verify current API exposure, account deletion/export scope and APP script cache revision. Physical iPhone PWA and real multi-device tests remain pending. No production changes, resources or deployment in R3.

## R3 client readback and simulated verification
JavaScript parsed successfully. 14/14 in-memory mocked RPC checks passed: denied is not empty; explicit empty legacy migration; confirmed save and backup; second device load and currency; matching revision save; stale conflict preserves newer cloud data; discard loads latest; wrong owner read rejected; malformed empty rejected; independent account empty; anonymous auth blocked; wrong revision save not confirmed; network failure keeps dirty state; account switch resets local session state. No actual RPC SQL, REST session, or production data operation was performed. The prior staging test was R1 only.
