-- Transaction-only tests. Run after R4/R6/R8/R14.
grant mmh_guest_connect_r14,mmh_guest_staff_connect_r14,mmh_guest_cleanup_connect_r14 to postgres with set true;
do $qa$
declare r text; t record; f record; want boolean;
begin
 foreach r in array array['mmh_guest_connect_r14','mmh_guest_staff_connect_r14','mmh_guest_cleanup_connect_r14','anon','authenticated','service_role'] loop
 for t in select oid,relname,relrowsecurity from pg_class where relnamespace='mmh_guest_support_r4'::regnamespace and relkind='r' loop
 if not t.relrowsecurity or has_table_privilege(r,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(r,t.oid,'SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'direct table privilege % %',r,t.relname;end if;
 end loop;
 for f in select p.oid,p.proname,p.prosecdef,p.proconfig,rol.rolcanlogin,rol.rolbypassrls,rol.rolsuper,rol.rolname from pg_proc p join pg_roles rol on rol.oid=p.proowner where p.pronamespace='mmh_guest_support_r4'::regnamespace loop
 if not f.prosecdef or not ('search_path=pg_catalog'=any(f.proconfig)) or f.rolcanlogin or f.rolbypassrls or f.rolsuper then raise exception 'unsafe owner %',f.proname;end if;
 want:=case when r='mmh_guest_connect_r14' then f.proname not like 'staff_guest_%' and f.proname<>'purge' when r='mmh_guest_staff_connect_r14' then f.proname like 'staff_guest_%' when r='mmh_guest_cleanup_connect_r14' then f.proname='purge' else false end;
 if has_function_privilege(r,f.oid,'EXECUTE') is distinct from want then raise exception 'wrong function grant % %',r,f.proname;end if;
 end loop;
 end loop;
 if exists(select 1 from pg_roles where rolname like 'mmh_guest_%r14' and (rolcanlogin or rolbypassrls or rolsuper or rolcreaterole or rolcreatedb)) then raise exception 'unsafe runtime role';end if;
 if exists(select 1 from pg_auth_members m join pg_roles r on r.oid=m.member where r.rolname in ('mmh_guest_connect_r14','mmh_guest_staff_connect_r14','mmh_guest_cleanup_connect_r14')) then raise exception 'runtime membership';end if;
end $qa$;
set local role mmh_guest_connect_r14;
do $qa$
declare a uuid;b uuid;m uuid;p uuid;
begin
 a:=mmh_guest_support_r4.start_guest(repeat('1',64),'fixture-a@example.invalid','A');
 b:=mmh_guest_support_r4.start_guest(repeat('2',64),'fixture-b@example.invalid','B');
 if a=b or mmh_guest_support_r4.resume_guest(repeat('1',64)) is distinct from a then raise exception 'resume';end if;
 m:=mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0001',repeat('3',64),'hello 😊',array['image/png'],array[decode('89504e470d0a1a0a','hex')]);
 select photo_ids[1] into p from mmh_guest_support_r4.history(repeat('1',64)) where message_id=m;
 if p is null or exists(select 1 from mmh_guest_support_r4.history(repeat('2',64))) or exists(select 1 from mmh_guest_support_r4.read_photo(repeat('2',64),p)) then raise exception 'isolation';end if;
 begin perform 1 from mmh_guest_support_r4.sessions;raise exception 'direct read allowed';exception when insufficient_privilege then null;end;
 begin perform mmh_guest_support_r4.staff_guest_list();raise exception 'staff route allowed';exception when insufficient_privilege then null;end;
end $qa$;
reset role;
set local role mmh_guest_staff_connect_r14;
do $qa$
declare g uuid; m uuid;
begin
 select guest_id into g from mmh_guest_support_r4.staff_guest_list();
 m:=mmh_guest_support_r4.staff_guest_reply(g,'staff-fixture-request-0001',repeat('4',64),'reply 👍','{}','{}');
 if m is null then raise exception 'reply';end if;
 begin perform 1 from mmh_guest_support_r4.sessions;raise exception 'credential read allowed';exception when insufficient_privilege then null;end;
 begin perform mmh_guest_support_r4.resume_guest(repeat('1',64));raise exception 'guest resume allowed';exception when insufficient_privilege then null;end;
end $qa$;
reset role;
set local role mmh_guest_connect_r14;
do $qa$
begin
 if not exists(select 1 from mmh_guest_support_r4.history(repeat('1',64)) where side='staff' and body='reply 👍') then raise exception 'reply not received';end if;
 perform mmh_guest_support_r4.revoke_guest(repeat('2',64));
 if mmh_guest_support_r4.active_guest(repeat('2',64)) is not null then raise exception 'revoke';end if;
end $qa$;
reset role;
update mmh_guest_support_r4.messages set created_at=statement_timestamp()-interval '73 hours';
update mmh_guest_support_r4.sessions set expires_at=statement_timestamp()-interval '1 day';
set local role mmh_guest_cleanup_connect_r14;
select mmh_guest_support_r4.purge();
reset role;
do $qa$ begin if exists(select 1 from mmh_guest_support_r4.messages) or exists(select 1 from mmh_guest_support_r4.photos) or exists(select 1 from mmh_guest_support_r4.guests) or exists(select 1 from mmh_guest_support_r4.sessions) then raise exception 'purge incomplete';end if;end $qa$;
