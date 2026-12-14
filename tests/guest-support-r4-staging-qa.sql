-- Auth-Staging fixture checks; run after schema inside a single transaction, then ROLLBACK.
do $qa$
declare a uuid;b uuid;m uuid;p uuid;again uuid;r text; obj record; i int;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
 if has_schema_privilege(r,'mmh_guest_support_r4','USAGE') or has_schema_privilege(r,'mmh_guest_support_r4','CREATE') then raise exception 'schema exposed %',r;end if;
 for obj in select c.oid,c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='mmh_guest_support_r4' and c.relkind='r' loop
 if not obj.relrowsecurity or has_table_privilege(r,obj.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then raise exception 'table exposed % %',r,obj.relname;end if;
 end loop;
 for obj in select p.oid,p.proname,p.prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='mmh_guest_support_r4' loop
 if obj.prosecdef or has_function_privilege(r,obj.oid,'EXECUTE') then raise exception 'function exposed % %',r,obj.proname;end if;
 end loop;
 end loop;
 if not mmh_guest_support_r4.claim_challenge(repeat('a',64)) or mmh_guest_support_r4.claim_challenge(repeat('a',64)) then raise exception 'challenge replay';end if;
 a:=mmh_guest_support_r4.start_guest(repeat('1',64),'fixture-a@example.invalid','A');
 b:=mmh_guest_support_r4.start_guest(repeat('2',64),'fixture-b@example.invalid','B');
 if a=b or mmh_guest_support_r4.resume_guest(repeat('1',64)) is distinct from a then raise exception 'resume failed';end if;
 if mmh_guest_support_r4.active_guest(repeat('3',64)) is not null then raise exception 'unknown token accepted';end if;
 for i in 1..5 loop if not mmh_guest_support_r4.take_rate('verify',repeat('4',64)) then raise exception 'premature rate limit';end if;end loop;
 if mmh_guest_support_r4.take_rate('verify',repeat('4',64)) then raise exception 'rate limit bypass';end if;
 m:=mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0001',repeat('5',64),'Hello 😊',array['image/png'],array[decode('89504e470d0a1a0a','hex')]);
 again:=mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0001',repeat('5',64),'Hello 😊',array['image/png'],array[decode('89504e470d0a1a0a','hex')]);
 if m is distinct from again or (select count(*) from mmh_guest_support_r4.messages where guest_id=a)<>1 then raise exception 'idempotency';end if;
 begin perform mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0001',repeat('6',64),'different','{}','{}');raise exception 'conflict accepted';
 exception when raise_exception then if sqlerrm<>'request_conflict' then raise;end if;end;
 select id into p from mmh_guest_support_r4.photos where message_id=m;
 if (select count(*) from mmh_guest_support_r4.history(repeat('1',64)))<>1 or (select count(*) from mmh_guest_support_r4.history(repeat('2',64)))<>0 then raise exception 'history isolation';end if;
 if (select count(*) from mmh_guest_support_r4.read_photo(repeat('1',64),p))<>1 or (select count(*) from mmh_guest_support_r4.read_photo(repeat('2',64),p))<>0 then raise exception 'photo isolation';end if;
 begin insert into mmh_guest_support_r4.photos(guest_id,message_id,slot,mime,data) values(b,m,2,'image/png',decode('01','hex'));raise exception 'cross guest photo accepted';exception when foreign_key_violation then null;end;
 begin perform mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0002',repeat('7',64),'atomic',array['image/png','image/svg+xml'],array[decode('01','hex'),decode('02','hex')]);raise exception 'invalid photo accepted';exception when check_violation then null;end;
 if (select count(*) from mmh_guest_support_r4.messages where guest_id=a)<>1 or (select count(*) from mmh_guest_support_r4.photos where guest_id=a)<>1 then raise exception 'partial upload';end if;
 begin perform mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0003',repeat('7',64),'oversize',array['image/png'],array[decode(repeat('01',3145729),'hex')]);raise exception 'oversize accepted';exception when check_violation then null;end;
 begin perform mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0004',repeat('7',64),'too many',array['image/png','image/png','image/png','image/png'],array[decode('01','hex'),decode('01','hex'),decode('01','hex'),decode('01','hex')]);raise exception 'too many accepted';exception when raise_exception then if sqlerrm<>'invalid_message' then raise;end if;end;
 update mmh_guest_support_r4.guests set closed=true where id=a;
 perform mmh_guest_support_r4.send_guest(repeat('1',64),'fixture-request-0005',repeat('8',64),'again','{}','{}');
 if (select closed from mmh_guest_support_r4.guests where id=a) then raise exception 'reopen failed';end if;
 update mmh_guest_support_r4.messages set created_at=statement_timestamp()-interval '25 hours' where guest_id=a;
 if exists(select 1 from mmh_guest_support_r4.history(repeat('1',64))) or exists(select 1 from mmh_guest_support_r4.read_photo(repeat('1',64),p)) then raise exception '24h rule';end if;
 update mmh_guest_support_r4.messages set created_at=statement_timestamp()-interval '73 hours' where guest_id=a;
 perform mmh_guest_support_r4.purge();
 if exists(select 1 from mmh_guest_support_r4.photos where guest_id=a) or exists(select 1 from mmh_guest_support_r4.messages where guest_id=a) then raise exception '72h purge';end if;
 if mmh_guest_support_r4.resume_guest(repeat('1',64)) is distinct from a then raise exception 'device memory lost';end if;
 perform mmh_guest_support_r4.revoke_guest(repeat('2',64));
 if mmh_guest_support_r4.resume_guest(repeat('2',64)) is not null then raise exception 'revocation failed';end if;
 update mmh_guest_support_r4.sessions set expires_at=statement_timestamp()-interval '1 second' where guest_id=a;
 if mmh_guest_support_r4.active_guest(repeat('1',64)) is not null then raise exception 'expiry failed';end if;
 perform mmh_guest_support_r4.purge();
 if exists(select 1 from mmh_guest_support_r4.guests) or exists(select 1 from mmh_guest_support_r4.sessions) then raise exception 'lifecycle failed';end if;
end $qa$;
