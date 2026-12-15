-- R94 closed concurrency candidate, staging only. No runtime activation or admin grants.
-- Activation must also take the identical transaction advisory lock before touching the gate.
-- Serialize guest operations, admin target selection through the outer RPC transaction,
-- and expiry. Recheck wall clock after lock acquisition; in-flight work admitted before
-- expiry can finish, but no request admitted after expiry may start.
begin;
do $qa$ begin
if exists(select 1 from mmh_guest_r91_qa.gate) or pg_has_role(current_user,'mmh_guest_r91_qa_owner','SET') or not exists(select 1 from pg_auth_members where roleid='mmh_guest_r91_qa_owner'::regrole and member='postgres'::regrole and grantor='supabase_admin'::regrole and admin_option and not set_option and not inherit_option) then raise exception 'R94 closed baseline required';end if;
end $qa$;
grant mmh_guest_r91_qa_owner to postgres with inherit false,set true granted by postgres;
grant create on schema mmh_guest_r91_qa to mmh_guest_r91_qa_owner;
set local role mmh_guest_r91_qa_owner;
create or replace function mmh_guest_r91_qa.guest_op(p_action text,p_invite text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare g mmh_guest_r91_qa.gate%rowtype; h text; now_at timestamptz;
begin
 if p_invite is null or p_invite !~ '^[0-9a-f]{64}$' or
 p_action is null or p_action not in ('start','send','history','finish') then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended('mmh_guest_r91_qa:singleton',0));
 select * into g from mmh_guest_r91_qa.gate where singleton
 and invite_digest=encode(sha256(convert_to(p_invite,'UTF8')),'hex') for update;
 now_at:=clock_timestamp();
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
create or replace function mmh_guest_r91_qa.admin_target(p_invite text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare target uuid; now_at timestamptz;
begin
 if p_invite is null or p_invite !~ '^[0-9a-f]{64}$' or auth.uid() is null or
 auth.jwt()->>'role' is distinct from 'authenticated' or auth.jwt()->>'aal' is distinct from 'aal2'
 or auth.jwt()->>'is_anonymous' is distinct from 'false' then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended('mmh_guest_r91_qa:singleton',0));
 now_at:=clock_timestamp();
 select guest_id into target from mmh_guest_r91_qa.gate where singleton and not finished
 and test_admin=auth.uid() and expires_at>now_at and expires_at<=now_at+interval '15 minutes'
 and invite_digest=encode(sha256(convert_to(p_invite,'UTF8')),'hex');
 if target is null then raise insufficient_privilege;end if;
 return target;
end $fn$;
revoke all on function mmh_guest_r91_qa.guest_op(text,text),mmh_guest_r91_qa.admin_target(text) from public,anon,authenticated,service_role;
reset role;
revoke create on schema mmh_guest_r91_qa from mmh_guest_r91_qa_owner;
revoke mmh_guest_r91_qa_owner from postgres granted by postgres;
do $qa$ begin
if has_schema_privilege('mmh_guest_r91_qa_owner','mmh_guest_r91_qa','CREATE') or pg_has_role(current_user,'mmh_guest_r91_qa_owner','SET') or (select count(*) from pg_auth_members where roleid='mmh_guest_r91_qa_owner'::regrole)<>1 or exists(select 1 from pg_proc p where p.oid in ('mmh_guest_r91_qa.guest_op(text,text)'::regprocedure,'mmh_guest_r91_qa.admin_target(text)'::regprocedure,'public.mmh_guest_r91_guest_qa(text,text)'::regprocedure,'public.mmh_guest_r91_admin_qa(text,text)'::regprocedure) and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE'))) then raise exception 'R94 closure check failed';end if;end $qa$;
commit;
