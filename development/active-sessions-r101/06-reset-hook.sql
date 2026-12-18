-- R101 QA ONLY. Existing isolated Auth-Staging; NEVER PRODUCTION. See README.md.
begin;
do $cleanup$ begin
 if exists (select 1 from pg_db_role_setting s join pg_roles r on r.oid=s.setrole cross join lateral unnest(s.setconfig) c where r.rolname='authenticator' and s.setdatabase=0 and c='pgrst.db_pre_request=mmh_r101_qa_gate.qa_pre_request') then
  execute 'alter role authenticator reset pgrst.db_pre_request';
 end if;
end $cleanup$;
create or replace function mmh_r101_qa_gate.qa_pre_request() returns void language plpgsql security invoker set search_path='' as $$ begin return; end $$;
notify pgrst,'reload config';
commit;
select r.rolname, s.setdatabase,c from pg_db_role_setting s join pg_roles r on r.oid=s.setrole cross join lateral unnest(s.setconfig) c where r.rolname='authenticator' and split_part(c,'=',1)='pgrst.db_pre_request';
