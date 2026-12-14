-- R6 closed staff-side extension for the R4 private store.
-- No credentials, no grants, no auth.users reference; future staff gateway must authenticate each operation.
-- All functions remain owner-only until the dedicated gateway role is reviewed.
create function mmh_guest_support_r4.staff_guest_list(p_limit integer default 50,p_before timestamptz default null)
returns table(guest_id uuid,kind text,email text,name text,closed boolean,last_message_at timestamptz)
language sql stable security invoker set search_path=pg_catalog as $$
 select g.id,'Guest'::text,g.email,g.name,g.closed,max(m.created_at)
 from mmh_guest_support_r4.guests g join mmh_guest_support_r4.messages m on m.guest_id=g.id
 where m.created_at>statement_timestamp()-interval '72 hours'
 group by g.id
 having p_before is null or max(m.created_at)<p_before
 order by max(m.created_at) desc,g.id
 limit greatest(1,least(coalesce(p_limit,50),100))
$$;
create function mmh_guest_support_r4.staff_guest_thread(p_guest uuid)
returns table(message_id uuid,side text,body text,created_at timestamptz,photo_ids uuid[])
language sql stable security invoker set search_path=pg_catalog as $$
 select m.id,m.side,m.body,m.created_at,
 coalesce((select array_agg(p.id order by p.slot) from mmh_guest_support_r4.photos p where p.guest_id=m.guest_id and p.message_id=m.id),'{}'::uuid[])
 from mmh_guest_support_r4.messages m
 where m.guest_id=p_guest and m.created_at>statement_timestamp()-interval '72 hours'
 order by m.created_at desc,m.id limit 200
$$;
create function mmh_guest_support_r4.staff_guest_photo(p_guest uuid,p_photo uuid)
returns table(mime text,data bytea) language sql stable security invoker set search_path=pg_catalog as $$
 select p.mime,p.data from mmh_guest_support_r4.photos p
 join mmh_guest_support_r4.messages m on (m.guest_id,m.id)=(p.guest_id,p.message_id)
 where p.guest_id=p_guest and p.id=p_photo and m.created_at>statement_timestamp()-interval '72 hours'
$$;
create function mmh_guest_support_r4.staff_guest_reply(p_guest uuid,p_request text,p_fingerprint text,p_body text,p_mimes text[],p_data bytea[])
returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare m uuid; oldfp text; oldside text; n int; i int;
begin
 perform 1 from mmh_guest_support_r4.guests where id=p_guest for update;
 if not found then raise exception 'not_found';end if;
 if p_request is null or p_request !~ '^staff-[a-zA-Z0-9_-]{16,74}$' or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' or p_body is null or length(p_body)>4000 then raise exception 'invalid_request';end if;
 n:=cardinality(p_data);
 if n is null or cardinality(p_mimes) is distinct from n or n>3 or (n>0 and (array_ndims(p_data)<>1 or array_ndims(p_mimes)<>1 or array_lower(p_data,1)<>1 or array_lower(p_mimes,1)<>1)) or (n=0 and btrim(p_body)='') then raise exception 'invalid_message';end if;
 select id,fingerprint,side into m,oldfp,oldside from mmh_guest_support_r4.messages where guest_id=p_guest and request_id=p_request;
 if found then if oldfp is distinct from p_fingerprint or oldside is distinct from 'staff' then raise exception 'request_conflict';end if;return m;end if;
 if not exists(select 1 from mmh_guest_support_r4.messages where guest_id=p_guest and side='guest' and created_at>statement_timestamp()-interval '72 hours') then raise exception 'not_found';end if;
 insert into mmh_guest_support_r4.messages(guest_id,side,body,request_id,fingerprint) values(p_guest,'staff',p_body,p_request,p_fingerprint) returning id into m;
 for i in 1..n loop insert into mmh_guest_support_r4.photos(guest_id,message_id,slot,mime,data) values(p_guest,m,i,p_mimes[i],p_data[i]);end loop;
 return m;
end $$;
create function mmh_guest_support_r4.staff_guest_close(p_guest uuid)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
begin
 update mmh_guest_support_r4.guests set closed=true where id=p_guest;
 return found;
end $$;
-- Separate guest/staff idempotency namespaces. The guest bridge also checks this at ingress.
alter table mmh_guest_support_r4.messages add constraint guest_staff_request_namespace check((side='staff' and request_id like 'staff-%') or (side='guest' and request_id not like 'staff-%'));
revoke all on all functions in schema mmh_guest_support_r4 from public, anon, authenticated, service_role;
