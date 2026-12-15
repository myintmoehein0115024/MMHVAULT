-- R91 candidate ONLY. Do not apply to production.
-- Install closed. No invitation, admin identity, client grant, or scheduled job is created.
-- A later approved staging activation must verify project ref ldivswlhtgmznzwhzsoi,
-- provision a dedicated synthetic MFA admin, confirm guest fixture tables are empty,
-- register exact-guest cleanup and a <=15 minute hard expiry BEFORE granting any client access.
-- Never enable this QA capability for normal guests; it is not a replacement for CAPTCHA.
begin;
create role mmh_guest_r91_qa_owner nologin noinherit nocreatedb nocreaterole nobypassrls;
create schema mmh_guest_r91_qa;
revoke all on schema mmh_guest_r91_qa from public,anon,authenticated,service_role;
create table mmh_guest_r91_qa.gate(
 singleton boolean primary key default true check(singleton),
 invite_digest text not null check(invite_digest ~ '^[0-9a-f]{64}$'),
 test_admin uuid not null,
 expires_at timestamptz not null,
 calls integer not null default 0 check(calls between 0 and 16),
 guest_id uuid,
 finished boolean not null default false
);
alter table mmh_guest_r91_qa.gate enable row level security;
revoke all on table mmh_guest_r91_qa.gate from public,anon,authenticated,service_role;
grant usage,create on schema mmh_guest_r91_qa to mmh_guest_r91_qa_owner;
grant select,update(calls,guest_id,finished) on mmh_guest_r91_qa.gate to mmh_guest_r91_qa_owner;
create policy qa_read on mmh_guest_r91_qa.gate for select to mmh_guest_r91_qa_owner using(singleton);
create policy qa_update on mmh_guest_r91_qa.gate for update to mmh_guest_r91_qa_owner using(singleton) with check(singleton);
grant usage on schema mmh_guest_support_r4 to mmh_guest_r91_qa_owner;
grant execute on function mmh_guest_support_r4.start_guest(text,text,text),
 mmh_guest_support_r4.active_guest(text),mmh_guest_support_r4.send_guest(text,text,text,text,text[],bytea[]),
 mmh_guest_support_r4.history(text),mmh_guest_support_r4.revoke_guest(text)
 to mmh_guest_r91_qa_owner;
grant usage on schema auth to mmh_guest_r91_qa_owner;
grant execute on function auth.uid(),auth.jwt() to mmh_guest_r91_qa_owner;

create function mmh_guest_r91_qa.guest_op(p_action text,p_invite text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare g mmh_guest_r91_qa.gate%rowtype; h text; now_at timestamptz;
begin
 if p_invite is null or p_invite !~ '^[0-9a-f]{64}$' or
 p_action is null or p_action not in ('start','send','history','finish') then raise insufficient_privilege;end if;
 now_at:=clock_timestamp();
 select * into g from mmh_guest_r91_qa.gate where singleton
 and invite_digest=encode(sha256(convert_to(p_invite,'UTF8')),'hex') for update;
 if not found or g.finished or g.calls>=16 or g.expires_at<=now_at or
 g.expires_at>now_at+interval '15 minutes' then raise insufficient_privilege;end if;
 h:=encode(sha256(convert_to('mmh-r91-session:'||p_invite,'UTF8')),'hex');
 update mmh_guest_r91_qa.gate set calls=calls+1 where singleton;
 if p_action='start' then
  if g.guest_id is null then
   g.guest_id:=mmh_guest_support_r4.start_guest(h,'r91-guest@example.invalid','R91 synthetic guest');
   update mmh_guest_r91_qa.gate set guest_id=g.guest_id where singleton;
  elsif mmh_guest_support_r4.active_guest(h) is distinct from g.guest_id then raise insufficient_privilege;
  end if;
  return jsonb_build_object('ok',true,'started',true);
 end if;
 if g.guest_id is null or mmh_guest_support_r4.active_guest(h) is distinct from g.guest_id then raise insufficient_privilege;end if;
 if p_action='send' then
  perform mmh_guest_support_r4.send_guest(h,'r91-synthetic-guest-message',encode(sha256(convert_to('R91 guest message','UTF8')),'hex'),'R91 guest message',array[]::text[],array[]::bytea[]);
  return jsonb_build_object('ok',true,'sent',true);
 elsif p_action='history' then
  return (select jsonb_build_object('ok',true,'guest_seen',coalesce(bool_or(side='guest' and body='R91 guest message'),false),'staff_seen',coalesce(bool_or(side='staff' and body='R91 staff reply'),false)) from mmh_guest_support_r4.history(h));
 else
  perform mmh_guest_support_r4.revoke_guest(h);
  update mmh_guest_r91_qa.gate set finished=true where singleton;
  return jsonb_build_object('ok',true,'finished',true);
 end if;
end $fn$;

-- Resolve only the explicitly allowlisted synthetic guest. Actual R49 admin RPCs still
-- enforce R50 admin identity, confirmed account, non-anonymous session, AAL2 and expiry.
create function mmh_guest_r91_qa.admin_target(p_invite text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare target uuid; now_at timestamptz:=clock_timestamp();
begin
 if p_invite is null or p_invite !~ '^[0-9a-f]{64}$' or auth.uid() is null or
 auth.jwt()->>'role' is distinct from 'authenticated' or auth.jwt()->>'aal' is distinct from 'aal2'
 or auth.jwt()->>'is_anonymous' is distinct from 'false' then raise insufficient_privilege;end if;
 select guest_id into target from mmh_guest_r91_qa.gate where singleton and not finished
 and test_admin=auth.uid() and expires_at>now_at and expires_at<=now_at+interval '15 minutes'
 and invite_digest=encode(sha256(convert_to(p_invite,'UTF8')),'hex');
 if target is null then raise insufficient_privilege;end if;
 return target;
end $fn$;
grant mmh_guest_r91_qa_owner to postgres with set true;
alter function mmh_guest_r91_qa.guest_op(text,text) owner to mmh_guest_r91_qa_owner;
alter function mmh_guest_r91_qa.admin_target(text) owner to mmh_guest_r91_qa_owner;
revoke create on schema mmh_guest_r91_qa from mmh_guest_r91_qa_owner;
revoke mmh_guest_r91_qa_owner from postgres;
revoke all on all functions in schema mmh_guest_r91_qa from public,anon,authenticated,service_role;
create function public.mmh_guest_r91_guest_qa(p_action text,p_invite text)
returns jsonb language sql security invoker set search_path='' as $fn$
 select mmh_guest_r91_qa.guest_op(p_action,p_invite)
$fn$;
create function public.mmh_guest_r91_admin_qa(p_action text,p_invite text)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare g uuid; result jsonb;
begin
 if p_action is null or p_action not in ('history','reply') then raise insufficient_privilege;end if;
 g:=mmh_guest_r91_qa.admin_target(p_invite);
 if p_action='reply' then
  result:=public.mmh_admin_guest_reply_r49(g,'91000000-0000-4000-8000-000000000001','R91 staff reply');
  return pg_catalog.jsonb_build_object('ok',result->>'ok'='true','replied',result->>'ok'='true');
 end if;
 result:=public.mmh_admin_guest_history_r49(g);
 return pg_catalog.jsonb_build_object('ok',result->>'ok'='true',
 'guest_seen',exists(select 1 from pg_catalog.jsonb_array_elements(result->'messages') m where m->>'side'='guest' and m->>'text'='R91 guest message'),
 'staff_seen',exists(select 1 from pg_catalog.jsonb_array_elements(result->'messages') m where m->>'side'='staff' and m->>'text'='R91 staff reply'));
end $fn$;
revoke all on function public.mmh_guest_r91_guest_qa(text,text),public.mmh_guest_r91_admin_qa(text,text)
 from public,anon,authenticated,service_role;
-- Default closed: no GRANT to client roles. No mutation of existing R49/R50 or Cron.
do $qa$ begin
 if exists(select 1 from mmh_guest_r91_qa.gate) or
 exists(select 1 from pg_catalog.pg_roles where rolname='mmh_guest_r91_qa_owner' and
 (rolcanlogin or rolinherit or rolbypassrls or rolsuper or rolcreaterole or rolcreatedb)) or
 exists(select 1 from pg_catalog.pg_proc p where p.oid in
 ('public.mmh_guest_r91_guest_qa(text,text)'::regprocedure,'public.mmh_guest_r91_admin_qa(text,text)'::regprocedure)
 and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE'))) then
 raise exception 'R91 closed installation failed';end if;
end $qa$;
commit;
