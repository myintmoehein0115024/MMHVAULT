-- R95 candidate: Auth-Staging only. No active invitation or client grants.
begin;
do $check$ begin
 if exists(select 1 from mmh_guest_r91_qa.gate) or exists(select 1 from pg_roles where rolname='mmh_guest_r95_staff_qa_owner') then raise exception 'R95 closed baseline required'; end if;
end $check$;
create role mmh_guest_r95_staff_qa_owner nologin noinherit nocreatedb nocreaterole nobypassrls;
grant usage,create on schema mmh_guest_r91_qa to mmh_guest_r95_staff_qa_owner;
grant usage on schema mmh_guest_support_r4 to mmh_guest_r95_staff_qa_owner;
grant execute on function mmh_guest_support_r4.staff_guest_thread(uuid),mmh_guest_support_r4.staff_guest_reply(uuid,text,text,text,text[],bytea[]) to mmh_guest_r95_staff_qa_owner;
-- Same private live-session validation pattern as R50, but only for the exact
-- synthetic email and the single invitation-scoped account and guest.
-- Privileged auth reads stay inside this fixed, non-exposed predicate.
create function mmh_guest_r91_qa.r95_staff_target(p_invite text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare g mmh_guest_r91_qa.gate%rowtype; t timestamptz;
begin
 if p_invite is null or p_invite !~ '^[0-9a-f]{64}$' or auth.uid() is null
 or auth.jwt()->>'role' is distinct from 'authenticated'
 or auth.jwt()->>'is_anonymous' is distinct from 'false'
 or auth.jwt()->>'aal' is distinct from 'aal2' then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended('mmh_guest_r91_qa:singleton',0));
 t:=clock_timestamp();
 select * into g from mmh_guest_r91_qa.gate where singleton and test_admin=auth.uid()
 and invite_digest=encode(sha256(convert_to(p_invite,'UTF8')),'hex') for update;
 if not found or g.finished or g.calls>=16 or g.guest_id is null or g.expires_at<=t or g.expires_at>t+interval '15 minutes' then raise insufficient_privilege;end if;
 if not (case when auth.jwt()->>'exp' ~ '^[0-9]{1,12}$' then (auth.jwt()->>'exp')::numeric>extract(epoch from t) else false end) then raise insufficient_privilege;end if;
 if not exists(select 1 from auth.users u join auth.sessions s on s.user_id=u.id
 join auth.mfa_factors f on f.user_id=u.id and f.id=s.factor_id
 where u.id=g.test_admin and u.id=auth.uid() and u.email='r91-admin@example.invalid'
 and not u.is_anonymous and u.deleted_at is null and u.email_confirmed_at is not null
 and (u.banned_until is null or u.banned_until<=t)
 and s.id::text=auth.jwt()->>'session_id' and s.aal::text='aal2'
 and (s.not_after is null or s.not_after>t)
 and f.factor_type::text='totp' and f.status::text='verified') then raise insufficient_privilege;end if;
 if not exists(select 1 from mmh_guest_support_r4.guests where id=g.guest_id and email='r91-guest@example.invalid' and name='R91 synthetic guest') then raise insufficient_privilege;end if;
 update mmh_guest_r91_qa.gate set calls=calls+1 where singleton;
 return g.guest_id;
end $fn$;
revoke all on function mmh_guest_r91_qa.r95_staff_target(text) from public,anon,authenticated,service_role;
grant execute on function mmh_guest_r91_qa.r95_staff_target(text) to mmh_guest_r95_staff_qa_owner;
grant mmh_guest_r95_staff_qa_owner to postgres with inherit false,set true granted by postgres;
set local role mmh_guest_r95_staff_qa_owner;
create function mmh_guest_r91_qa.r95_staff_op(p_action text,p_invite text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare g uuid; m uuid;
begin
 if p_action is null or p_action not in ('history','reply') then raise insufficient_privilege;end if;
 g:=mmh_guest_r91_qa.r95_staff_target(p_invite);
 if p_action='reply' then
 m:=mmh_guest_support_r4.staff_guest_reply(g,'staff-r95-fixed-synthetic-reply',encode(sha256(convert_to('R91 staff reply','UTF8')),'hex'),'R91 staff reply',array[]::text[],array[]::bytea[]);
 return jsonb_build_object('ok',m is not null,'replied',m is not null);
 end if;
 return (select jsonb_build_object('ok',true,'guest_seen',coalesce(bool_or(side='guest' and body='R91 guest message'),false),'staff_seen',coalesce(bool_or(side='staff' and body='R91 staff reply'),false)) from mmh_guest_support_r4.staff_guest_thread(g));
end $fn$;
revoke all on function mmh_guest_r91_qa.r95_staff_op(text,text) from public,anon,authenticated,service_role;
reset role;
revoke create on schema mmh_guest_r91_qa from mmh_guest_r95_staff_qa_owner;
revoke mmh_guest_r95_staff_qa_owner from postgres granted by postgres;
-- QA-only public wrapper: existing R49/R50 functions unchanged.
create or replace function public.mmh_guest_r91_admin_qa(p_action text,p_invite text)
returns jsonb language sql security invoker set search_path='' as $fn$
 select mmh_guest_r91_qa.r95_staff_op(p_action,p_invite)
$fn$;
revoke all on function public.mmh_guest_r91_admin_qa(text,text) from public,anon,authenticated,service_role;
do $check$ begin
 if exists(select 1 from mmh_guest_r91_qa.gate) or pg_has_role(current_user,'mmh_guest_r95_staff_qa_owner','SET') or has_schema_privilege('mmh_guest_r95_staff_qa_owner','mmh_guest_r91_qa','CREATE')
 or exists(select 1 from pg_roles where rolname='mmh_guest_r95_staff_qa_owner' and (rolcanlogin or rolsuper or rolinherit or rolbypassrls or rolcreatedb or rolcreaterole))
 or (select count(*) from pg_proc p where p.pronamespace='mmh_guest_support_r4'::regnamespace and has_function_privilege('mmh_guest_r95_staff_qa_owner',p.oid,'EXECUTE'))<>2
 or exists(select 1 from pg_proc p where p.pronamespace='mmh_guest_r91_qa'::regnamespace and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE')))
 or has_function_privilege('authenticated','public.mmh_guest_r91_admin_qa(text,text)','EXECUTE') then raise exception 'R95 closed ACL failure';end if;
end $check$;
commit;
