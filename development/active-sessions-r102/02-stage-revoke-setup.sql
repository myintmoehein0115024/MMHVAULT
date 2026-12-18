-- QA ONLY. Existing Auth-Staging. NEVER production. See README.md.
begin;
create function mmh_r102_qa.revoke_target(p_target uuid) returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
 if auth.uid() is distinct from '10200000-0000-4000-8000-0000000000a1'::uuid or not mmh_r102_qa.session_present() or not coalesce(mmh_m004_r3_security.session_access_ok(),false) then raise exception using errcode='42501',message='fixture only';end if;
 if p_target::text=auth.jwt()->>'session_id' then return false;end if;
 delete from auth.sessions where id=p_target and user_id='10200000-0000-4000-8000-0000000000a1'::uuid and id::text<>auth.jwt()->>'session_id';return found;
end $$;
revoke all on function mmh_r102_qa.revoke_target(uuid) from public,anon,authenticated;
grant execute on function mmh_r102_qa.revoke_target(uuid) to authenticated;
create function public.mmh_r102_qa_revoke(p_target uuid) returns boolean language sql volatile security invoker set search_path='' as $$ select mmh_r102_qa.revoke_target(p_target) $$;
revoke all on function public.mmh_r102_qa_revoke(uuid) from public,anon,authenticated;
grant execute on function public.mmh_r102_qa_revoke(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
