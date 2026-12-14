-- R6 staging-only fixture, execute after the R4 schema and R6 extension in a rolled-back transaction.
do $qa$
declare a uuid;b uuid;m uuid;p uuid;reply uuid;again uuid;r text;obj record;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
 for obj in select p.oid,p.proname,p.prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='mmh_guest_support_r4' and p.proname like 'staff_guest_%' loop
 if obj.prosecdef or has_function_privilege(r,obj.oid,'EXECUTE') then raise exception 'staff function exposed % %',r,obj.proname;end if;
 end loop;
 end loop;
 a:=mmh_guest_support_r4.start_guest(repeat('1',64),'fixture-a@example.invalid','A');
 b:=mmh_guest_support_r4.start_guest(repeat('2',64),'fixture-b@example.invalid','B');
 m:=mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0001',repeat('3',64),'Hello 😊',array['image/png'],array[decode('89504e470d0a1a0a','hex')]);
 if (select count(*) from mmh_guest_support_r4.staff_guest_list())<>1 or not exists(select 1 from mmh_guest_support_r4.staff_guest_list() where guest_id=a and kind='Guest') then raise exception 'guest list';end if;
 if (select count(*) from mmh_guest_support_r4.staff_guest_thread(a))<>1 or exists(select 1 from mmh_guest_support_r4.staff_guest_thread(b)) then raise exception 'thread';end if;
 select id into p from mmh_guest_support_r4.photos where message_id=m;
 if not exists(select 1 from mmh_guest_support_r4.staff_guest_photo(a,p)) or exists(select 1 from mmh_guest_support_r4.staff_guest_photo(b,p)) then raise exception 'staff image ownership';end if;
 begin perform mmh_guest_support_r4.staff_guest_reply(b,'staff-fixture-request-0001',repeat('4',64),'No prior conversation','{}','{}');raise exception 'unexpected reply';exception when raise_exception then if sqlerrm<>'not_found' then raise;end if;end;
 reply:=mmh_guest_support_r4.staff_guest_reply(a,'staff-fixture-request-0001',repeat('5',64),'Reply 👍',array['image/jpeg'],array[decode('ffd8ff0102ffd9','hex')]);
 again:=mmh_guest_support_r4.staff_guest_reply(a,'staff-fixture-request-0001',repeat('5',64),'Reply 👍',array['image/jpeg'],array[decode('ffd8ff0102ffd9','hex')]);
 if reply is distinct from again or not exists(select 1 from mmh_guest_support_r4.history(repeat('1',64)) where side='staff' and body='Reply 👍') then raise exception 'staff reply sync';end if;
 if exists(select 1 from mmh_guest_support_r4.history(repeat('2',64))) then raise exception 'guest reply isolation';end if;
 select id into p from mmh_guest_support_r4.photos where message_id=reply;
 if not exists(select 1 from mmh_guest_support_r4.read_photo(repeat('1',64),p)) or exists(select 1 from mmh_guest_support_r4.read_photo(repeat('2',64),p)) then raise exception 'staff reply image isolation';end if;
 begin perform mmh_guest_support_r4.send_guest(repeat('1',64),'staff-fixture-request-0002',repeat('6',64),'spoof','{}','{}');raise exception 'guest namespace accepted';exception when check_violation then null;end;
 begin perform mmh_guest_support_r4.staff_guest_reply(a,'staff-fixture-request-0001',repeat('6',64),'different','{}','{}');raise exception 'conflict accepted';exception when raise_exception then if sqlerrm<>'request_conflict' then raise;end if;end;
 if not mmh_guest_support_r4.staff_guest_close(a) then raise exception 'close update';end if;
 if not exists(select 1 from mmh_guest_support_r4.staff_guest_list() where guest_id=a and closed) then raise exception 'close readback';end if;
 perform mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0002',repeat('7',64),'again','{}','{}');
 if exists(select 1 from mmh_guest_support_r4.staff_guest_list() where guest_id=a and closed) then raise exception 'reopen';end if;
 update mmh_guest_support_r4.messages set created_at=statement_timestamp()-interval '25 hours' where guest_id=a;
 if exists(select 1 from mmh_guest_support_r4.history(repeat('1',64))) or (select count(*) from mmh_guest_support_r4.staff_guest_thread(a))<>3 then raise exception '24h versus 72h';end if;
 update mmh_guest_support_r4.messages set created_at=statement_timestamp()-interval '73 hours' where guest_id=a;
 if exists(select 1 from mmh_guest_support_r4.staff_guest_list()) or exists(select 1 from mmh_guest_support_r4.staff_guest_thread(a)) or exists(select 1 from mmh_guest_support_r4.staff_guest_photo(a,p)) then raise exception 'staff retention';end if;
 perform mmh_guest_support_r4.purge();
 if exists(select 1 from mmh_guest_support_r4.photos) or exists(select 1 from mmh_guest_support_r4.messages) then raise exception 'purge';end if;
end $qa$;
