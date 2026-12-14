-- Run with R4, R6 and R8 role scripts inside a single staging transaction.
-- PostgreSQL 17 requires explicit SET permission for NOINHERIT role switching.
grant mmh_guest_gateway_r8,mmh_guest_staff_r8,mmh_guest_maintenance_r8 to postgres with set true;
do $qa$
declare r text; o record;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
 if has_schema_privilege(r,'mmh_guest_support_r4','USAGE') then raise exception 'public schema access';end if;
 for o in select oid from pg_proc where pronamespace='mmh_guest_support_r4'::regnamespace loop
 if has_function_privilege(r,o.oid,'EXECUTE') then raise exception 'public function access';end if;
 end loop;
 end loop;
 if exists(select 1 from pg_roles where rolname in ('mmh_guest_gateway_r8','mmh_guest_staff_r8','mmh_guest_maintenance_r8') and (rolcanlogin or rolbypassrls or rolsuper or rolcreaterole or rolcreatedb)) then raise exception 'excess role permissions';end if;
end $qa$;
set local role mmh_guest_gateway_r8;
do $qa$
declare a uuid;b uuid;m uuid;
begin
 if current_user<>'mmh_guest_gateway_r8' then raise exception 'role not applied';end if;
 if not mmh_guest_support_r4.take_rate('verify',repeat('a',64)) or not mmh_guest_support_r4.claim_challenge(repeat('b',64)) then raise exception 'admission';end if;
 a:=mmh_guest_support_r4.start_guest(repeat('1',64),'fixture-a@example.invalid','A');
 b:=mmh_guest_support_r4.start_guest(repeat('2',64),'fixture-b@example.invalid','B');
 m:=mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0001',repeat('3',64),'Hello 😊',array['image/png'],array[decode('89504e470d0a1a0a','hex')]);
 if a=b or not exists(select 1 from mmh_guest_support_r4.history(repeat('1',64))) or exists(select 1 from mmh_guest_support_r4.history(repeat('2',64))) then raise exception 'guest isolation';end if;
 if has_function_privilege(current_user,'mmh_guest_support_r4.staff_guest_list(integer,timestamptz)','EXECUTE') or has_function_privilege(current_user,'mmh_guest_support_r4.purge()','EXECUTE') then raise exception 'gateway excess function privileges';end if;
 if has_table_privilege(current_user,'mmh_guest_support_r4.messages','DELETE') then raise exception 'gateway delete';end if;
end $qa$;
reset role;
set local role mmh_guest_staff_r8;
do $qa$
declare g uuid; p uuid; r uuid;
begin
 if current_user<>'mmh_guest_staff_r8' then raise exception 'role not applied';end if;
 select guest_id into g from mmh_guest_support_r4.staff_guest_list() where kind='Guest';
 if g is null then raise exception 'staff list';end if;
 select photo_ids[1] into p from mmh_guest_support_r4.staff_guest_thread(g);
 if not exists(select 1 from mmh_guest_support_r4.staff_guest_photo(g,p)) then raise exception 'staff image';end if;
 r:=mmh_guest_support_r4.staff_guest_reply(g,'staff-fixture-request-0001',repeat('4',64),'Reply 👍',array['image/jpeg'],array[decode('ffd8ff0102ffd9','hex')]);
 if r is null then raise exception 'staff reply';end if;
 if not mmh_guest_support_r4.staff_guest_close(g) then raise exception 'staff close';end if;
 if has_table_privilege(current_user,'mmh_guest_support_r4.sessions','SELECT') or has_table_privilege(current_user,'mmh_guest_support_r4.challenge_claims','SELECT') or has_function_privilege(current_user,'mmh_guest_support_r4.start_guest(text,text,text)','EXECUTE') or has_function_privilege(current_user,'mmh_guest_support_r4.purge()','EXECUTE') then raise exception 'staff excess privileges';end if;
end $qa$;
reset role;
set local role mmh_guest_gateway_r8;
do $qa$
declare g uuid;
begin
 if not exists(select 1 from mmh_guest_support_r4.history(repeat('1',64)) where side='staff' and body='Reply 👍') or exists(select 1 from mmh_guest_support_r4.history(repeat('2',64))) then raise exception 'reply isolation';end if;
 g:=mmh_guest_support_r4.resume_guest(repeat('1',64));
 if g is null then raise exception 'resume';end if;
 perform mmh_guest_support_r4.revoke_guest(repeat('2',64));
 if mmh_guest_support_r4.active_guest(repeat('2',64)) is not null then raise exception 'revoke';end if;
end $qa$;
reset role;
update mmh_guest_support_r4.messages set created_at=statement_timestamp()-interval '73 hours';
update mmh_guest_support_r4.sessions set expires_at=statement_timestamp()-interval '1 day';
set local role mmh_guest_maintenance_r8;
do $qa$
begin
 if current_user<>'mmh_guest_maintenance_r8' then raise exception 'role not applied';end if;
 if has_function_privilege(current_user,'mmh_guest_support_r4.history(text)','EXECUTE') or has_function_privilege(current_user,'mmh_guest_support_r4.staff_guest_list(integer,timestamptz)','EXECUTE') then raise exception 'maintenance excess function privileges';end if;
 if has_table_privilege(current_user,'mmh_guest_support_r4.photos','SELECT') then raise exception 'maintenance photo read';end if;
 perform mmh_guest_support_r4.purge();
end $qa$;
reset role;
do $qa$
begin
 if exists(select 1 from mmh_guest_support_r4.messages) or exists(select 1 from mmh_guest_support_r4.photos) or exists(select 1 from mmh_guest_support_r4.sessions) or exists(select 1 from mmh_guest_support_r4.guests) then raise exception 'purge incomplete';end if;
end $qa$;
