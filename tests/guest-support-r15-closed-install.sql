-- R15 staging installation candidate. Do not run on production. Explicit approval required.
-- No login credentials and no data. Target project MMHVAULT-Auth-Staging only.
do $guard$ begin if exists(select 1 from pg_namespace where nspname='mmh_guest_support_r4') or exists(select 1 from pg_roles where rolname in ('mmh_guest_gateway_r8','mmh_guest_staff_r8','mmh_guest_maintenance_r8','mmh_guest_connect_r14','mmh_guest_staff_connect_r14','mmh_guest_cleanup_connect_r14')) then raise exception 'existing guest objects: stop, do not overwrite';end if;end $guard$;
-- R4 closed candidate, not a production migration. All calls require a future trusted server role.
-- Store normalized images atomically with messages, without public URLs or storage-bucket access.
create schema mmh_guest_support_r4;
revoke all on schema mmh_guest_support_r4 from public, anon, authenticated, service_role;
create table mmh_guest_support_r4.guests(
 id uuid primary key default gen_random_uuid(),
 email text not null check(length(email) between 3 and 254),
 name text not null default '' check(length(name)<=100),
 created_at timestamptz not null default now(),
 closed boolean not null default false
);
create table mmh_guest_support_r4.sessions(
 token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
 guest_id uuid not null references mmh_guest_support_r4.guests(id) on delete cascade,
 expires_at timestamptz not null,
 revoked boolean not null default false
);
create index on mmh_guest_support_r4.sessions(guest_id);
create table mmh_guest_support_r4.messages(
 id uuid primary key default gen_random_uuid(),
 guest_id uuid not null references mmh_guest_support_r4.guests(id) on delete cascade,
 side text not null check(side in ('guest','staff')),
 body text not null check(length(body)<=4000),
 request_id text not null check(request_id ~ '^[a-zA-Z0-9_-]{16,80}$'),
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(),
 unique(guest_id,request_id), unique(guest_id,id)
);
create index on mmh_guest_support_r4.messages(guest_id,created_at);
create table mmh_guest_support_r4.photos(
 id uuid primary key default gen_random_uuid(),
 guest_id uuid not null,
 message_id uuid not null,
 slot smallint not null check(slot between 1 and 3),
 mime text not null check(mime in ('image/jpeg','image/png','image/webp')),
 data bytea not null check(octet_length(data) between 1 and 3145728),
 foreign key(guest_id,message_id) references mmh_guest_support_r4.messages(guest_id,id) on delete cascade,
 unique(message_id,slot)
);
create table mmh_guest_support_r4.challenge_claims(
 challenge_hash text primary key check(challenge_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null
);
create table mmh_guest_support_r4.rate_events(
 scope text not null check(scope in ('verify','send')),
 rate_key text not null check(rate_key ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now()
);
create index on mmh_guest_support_r4.rate_events(scope,rate_key,created_at);
alter table mmh_guest_support_r4.guests enable row level security;
alter table mmh_guest_support_r4.sessions enable row level security;
alter table mmh_guest_support_r4.messages enable row level security;
alter table mmh_guest_support_r4.photos enable row level security;
alter table mmh_guest_support_r4.challenge_claims enable row level security;
alter table mmh_guest_support_r4.rate_events enable row level security;
-- No policies and no API role grants; only schema/table owner can execute this candidate.
revoke all on all tables in schema mmh_guest_support_r4 from public, anon, authenticated, service_role;

create function mmh_guest_support_r4.active_guest(p_hash text)
returns uuid language sql stable security invoker set search_path=pg_catalog as $$
 select guest_id from mmh_guest_support_r4.sessions
 where token_hash=p_hash and not revoked and expires_at>statement_timestamp()
$$;
create function mmh_guest_support_r4.claim_challenge(p_hash text)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
begin
 insert into mmh_guest_support_r4.challenge_claims values(p_hash,statement_timestamp()+interval '10 minutes')
 on conflict do nothing;
 return found;
end $$;
-- Trusted gateway calls only after successful server-side human verification and challenge claim.
create function mmh_guest_support_r4.start_guest(p_hash text,p_email text,p_name text)
returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare g uuid;
begin
 insert into mmh_guest_support_r4.guests(email,name) values(p_email,p_name) returning id into g;
 insert into mmh_guest_support_r4.sessions(token_hash,guest_id,expires_at)
 values(p_hash,g,statement_timestamp()+interval '180 days');
 return g;
end $$;
create function mmh_guest_support_r4.resume_guest(p_hash text)
returns uuid language sql volatile security invoker set search_path=pg_catalog as $$
 update mmh_guest_support_r4.sessions set expires_at=statement_timestamp()+interval '180 days'
 where token_hash=p_hash and not revoked and expires_at>statement_timestamp() returning guest_id
$$;
-- Lock a per-scope key in a transaction to prevent concurrent limit bypass.
create function mmh_guest_support_r4.take_rate(p_scope text,p_key text)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare lim integer; n bigint;
begin
 if p_key is null or p_key !~ '^[0-9a-f]{64}$' or p_scope is null or p_scope not in ('verify','send') then return false; end if;
 lim:=case when p_scope='verify' then 5 else 12 end;
 perform pg_advisory_xact_lock(hashtextextended('mmh-guest-r4:'||p_scope||':'||p_key,0));
 select count(*) into n from mmh_guest_support_r4.rate_events where scope=p_scope and rate_key=p_key and created_at>clock_timestamp()-interval '1 minute';
 if n>=lim then return false;end if;
 insert into mmh_guest_support_r4.rate_events(scope,rate_key,created_at) values(p_scope,p_key,clock_timestamp());
 return true;
end $$;
-- The trusted gateway validates and normalizes photo bytes before this call.
-- A single transaction inserts all images; no partial sends. No client-provided guest identity.
create function mmh_guest_support_r4.send_guest(p_hash text,p_request text,p_fingerprint text,p_body text,p_mimes text[],p_data bytea[])
returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare g uuid; m uuid; oldfp text; n integer; i integer;
begin
 g:=mmh_guest_support_r4.active_guest(p_hash);
 if g is null then raise exception 'verification_required';end if;
 perform 1 from mmh_guest_support_r4.guests where id=g for update;
 if mmh_guest_support_r4.active_guest(p_hash) is distinct from g then raise exception 'verification_required';end if;
 if p_request is null or p_request !~ '^[a-zA-Z0-9_-]{16,80}$' or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' or p_body is null or length(p_body)>4000 then raise exception 'invalid_request';end if;
 n:=cardinality(p_data);
 if n is null or cardinality(p_mimes) is distinct from n or n>3 or (n>0 and (array_ndims(p_data)<>1 or array_ndims(p_mimes)<>1 or array_lower(p_data,1)<>1 or array_lower(p_mimes,1)<>1)) or (n=0 and btrim(p_body)='') then raise exception 'invalid_message';end if;
 select id,fingerprint into m,oldfp from mmh_guest_support_r4.messages where guest_id=g and request_id=p_request;
 if found then
 if oldfp is distinct from p_fingerprint then raise exception 'request_conflict';end if;
 return m;
 end if;
 if not mmh_guest_support_r4.take_rate('send',p_hash) then raise exception 'rate_limited';end if;
 insert into mmh_guest_support_r4.messages(guest_id,side,body,request_id,fingerprint)
 values(g,'guest',p_body,p_request,p_fingerprint) returning id into m;
 for i in 1..n loop
 insert into mmh_guest_support_r4.photos(guest_id,message_id,slot,mime,data) values(g,m,i,p_mimes[i],p_data[i]);
 end loop;
 update mmh_guest_support_r4.guests set closed=false where id=g;
 return m;
end $$;
create function mmh_guest_support_r4.history(p_hash text)
returns table(message_id uuid,side text,body text,created_at timestamptz,photo_ids uuid[])
language sql stable security invoker set search_path=pg_catalog as $$
 select m.id,m.side,m.body,m.created_at,coalesce((select array_agg(p.id order by p.slot) from mmh_guest_support_r4.photos p where p.guest_id=m.guest_id and p.message_id=m.id),'{}'::uuid[])
 from mmh_guest_support_r4.messages m where m.guest_id=mmh_guest_support_r4.active_guest(p_hash) and m.created_at>statement_timestamp()-interval '24 hours'
 order by m.created_at desc,m.id limit 100
$$;
create function mmh_guest_support_r4.read_photo(p_hash text,p_id uuid)
returns table(mime text,data bytea) language sql stable security invoker set search_path=pg_catalog as $$
 select p.mime,p.data from mmh_guest_support_r4.photos p join mmh_guest_support_r4.messages m on m.guest_id=p.guest_id and m.id=p.message_id
 where p.id=p_id and p.guest_id=mmh_guest_support_r4.active_guest(p_hash) and m.created_at>statement_timestamp()-interval '24 hours'
$$;
create function mmh_guest_support_r4.revoke_guest(p_hash text)
returns void language plpgsql security invoker set search_path=pg_catalog as $$
declare g uuid;
begin
 g:=mmh_guest_support_r4.active_guest(p_hash);
 if g is null then return;end if;
 perform 1 from mmh_guest_support_r4.guests where id=g for update;
 update mmh_guest_support_r4.sessions set revoked=true where token_hash=p_hash;
end $$;
-- Owner-only maintenance; future scheduler requires separate authorization.
create function mmh_guest_support_r4.purge()
returns void language plpgsql security invoker set search_path=pg_catalog as $$
begin
 delete from mmh_guest_support_r4.messages where created_at<=statement_timestamp()-interval '72 hours';
 delete from mmh_guest_support_r4.challenge_claims where expires_at<=statement_timestamp();
 delete from mmh_guest_support_r4.rate_events where created_at<=statement_timestamp()-interval '1 minute';
 delete from mmh_guest_support_r4.sessions where revoked or expires_at<=statement_timestamp();
 delete from mmh_guest_support_r4.guests g where not exists(select 1 from mmh_guest_support_r4.sessions s where s.guest_id=g.id) and not exists(select 1 from mmh_guest_support_r4.messages m where m.guest_id=g.id);
end $$;
revoke all on all functions in schema mmh_guest_support_r4 from public, anon, authenticated, service_role;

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

-- R8 staging-only role proof. Apply only inside a rollback transaction.
-- These NOLOGIN roles are not deployable credentials. No production grants.
create role mmh_guest_gateway_r8 nologin noinherit nobypassrls nocreatedb nocreaterole;
create role mmh_guest_staff_r8 nologin noinherit nobypassrls nocreatedb nocreaterole;
create role mmh_guest_maintenance_r8 nologin noinherit nobypassrls nocreatedb nocreaterole;
grant usage on schema mmh_guest_support_r4 to mmh_guest_gateway_r8,mmh_guest_staff_r8,mmh_guest_maintenance_r8;
grant select,insert on mmh_guest_support_r4.guests to mmh_guest_gateway_r8;
grant update(closed) on mmh_guest_support_r4.guests to mmh_guest_gateway_r8;
grant select,insert on mmh_guest_support_r4.sessions to mmh_guest_gateway_r8;
grant update(expires_at,revoked) on mmh_guest_support_r4.sessions to mmh_guest_gateway_r8;
grant select,insert on mmh_guest_support_r4.messages,mmh_guest_support_r4.photos,mmh_guest_support_r4.rate_events to mmh_guest_gateway_r8;
grant insert on mmh_guest_support_r4.challenge_claims to mmh_guest_gateway_r8;
grant select,update(closed) on mmh_guest_support_r4.guests to mmh_guest_staff_r8;
grant select,insert on mmh_guest_support_r4.messages,mmh_guest_support_r4.photos to mmh_guest_staff_r8;
grant select,delete on mmh_guest_support_r4.guests,mmh_guest_support_r4.sessions,mmh_guest_support_r4.messages,mmh_guest_support_r4.challenge_claims,mmh_guest_support_r4.rate_events to mmh_guest_maintenance_r8;
-- RLS is deliberately limited to trusted server roles; these roles must not be
-- granted to anon/authenticated/service_role or used as client credentials.
do $r$
declare tab text;
begin
 foreach tab in array array['guests','sessions','messages','photos','rate_events','challenge_claims'] loop
 execute format('create policy gateway_boundary_r8 on mmh_guest_support_r4.%I to mmh_guest_gateway_r8 using (true) with check (true)',tab);
 end loop;
 foreach tab in array array['guests','messages','photos'] loop
 execute format('create policy staff_boundary_r8 on mmh_guest_support_r4.%I to mmh_guest_staff_r8 using (true) with check (true)',tab);
 end loop;
 foreach tab in array array['guests','sessions','messages','challenge_claims','rate_events'] loop
 execute format('create policy maintenance_boundary_r8 on mmh_guest_support_r4.%I to mmh_guest_maintenance_r8 using (true)',tab);
 end loop;
end $r$;
-- Grant exact function identities, never all functions in schema.
grant execute on function mmh_guest_support_r4.active_guest(text),mmh_guest_support_r4.claim_challenge(text),mmh_guest_support_r4.start_guest(text,text,text),mmh_guest_support_r4.resume_guest(text),mmh_guest_support_r4.take_rate(text,text),mmh_guest_support_r4.send_guest(text,text,text,text,text[],bytea[]),mmh_guest_support_r4.history(text),mmh_guest_support_r4.read_photo(text,uuid),mmh_guest_support_r4.revoke_guest(text) to mmh_guest_gateway_r8;
grant execute on function mmh_guest_support_r4.staff_guest_list(integer,timestamptz),mmh_guest_support_r4.staff_guest_thread(uuid),mmh_guest_support_r4.staff_guest_photo(uuid,uuid),mmh_guest_support_r4.staff_guest_reply(uuid,text,text,text,text[],bytea[]),mmh_guest_support_r4.staff_guest_close(uuid) to mmh_guest_staff_r8;
grant execute on function mmh_guest_support_r4.purge() to mmh_guest_maintenance_r8;

-- R14 staging candidate: function-only runtime privileges.
-- Install only after R4, R6 and R8. No LOGIN, password, public API grants or production changes.
-- The three SECURITY DEFINER owner roles are non-login, non-superuser, non-BYPASSRLS;
-- their R8 table permissions and RLS policies remain in force. No caller-controlled SQL.
create role mmh_guest_connect_r14 nologin noinherit nobypassrls nocreatedb nocreaterole;
create role mmh_guest_staff_connect_r14 nologin noinherit nobypassrls nocreatedb nocreaterole;
create role mmh_guest_cleanup_connect_r14 nologin noinherit nobypassrls nocreatedb nocreaterole;
grant usage on schema mmh_guest_support_r4 to mmh_guest_connect_r14,mmh_guest_staff_connect_r14,mmh_guest_cleanup_connect_r14;
-- Temporary owner-transfer prerequisites. Never give a runtime role these memberships.
grant mmh_guest_gateway_r8,mmh_guest_staff_r8,mmh_guest_maintenance_r8 to postgres with set true;
grant create on schema mmh_guest_support_r4 to mmh_guest_gateway_r8,mmh_guest_staff_r8,mmh_guest_maintenance_r8;
do $r14$
declare item record; owner_name text; caller_name text;
begin
 for item in select p.oid,p.proname,pg_get_function_identity_arguments(p.oid) args
 from pg_proc p where p.pronamespace='mmh_guest_support_r4'::regnamespace
 loop
 if item.proname like 'staff_guest_%' then
 owner_name:='mmh_guest_staff_r8'; caller_name:='mmh_guest_staff_connect_r14';
 elsif item.proname='purge' then
 owner_name:='mmh_guest_maintenance_r8'; caller_name:='mmh_guest_cleanup_connect_r14';
 elsif item.proname in ('active_guest','claim_challenge','start_guest','resume_guest','take_rate','send_guest','history','read_photo','revoke_guest') then
 owner_name:='mmh_guest_gateway_r8'; caller_name:='mmh_guest_connect_r14';
 else raise exception 'unexpected function %',item.proname;
 end if;
 execute format('alter function mmh_guest_support_r4.%I(%s) security definer',item.proname,item.args);
 execute format('alter function mmh_guest_support_r4.%I(%s) owner to %I',item.proname,item.args,owner_name);
 execute format('grant execute on function mmh_guest_support_r4.%I(%s) to %I',item.proname,item.args,caller_name);
 end loop;
end $r14$;
revoke create on schema mmh_guest_support_r4 from mmh_guest_gateway_r8,mmh_guest_staff_r8,mmh_guest_maintenance_r8;
-- No runtime role has membership in a function owner or direct table grants.
-- Runtime roles remain NOLOGIN; later credential provisioning is separate.

do $qa$ declare r record; begin
 for r in select oid,rolname,rolcanlogin,rolbypassrls,rolsuper,rolcreaterole,rolcreatedb from pg_roles where rolname in ('mmh_guest_connect_r14','mmh_guest_staff_connect_r14','mmh_guest_cleanup_connect_r14') loop
 if r.rolcanlogin or r.rolbypassrls or r.rolsuper or r.rolcreaterole or r.rolcreatedb then raise exception 'unsafe runtime role %',r.rolname;end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_%' and c.relkind in ('r','p','v','m','f') and has_schema_privilege(r.oid,n.oid,'USAGE') and (has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) then raise exception 'unexpected direct table permission %',r.rolname;end if;
 if exists(select 1 from pg_proc f join pg_namespace n on n.oid=f.pronamespace where n.nspname not in ('mmh_guest_support_r4','pg_catalog','information_schema') and n.nspname not like 'pg_%' and f.prosecdef and has_schema_privilege(r.oid,n.oid,'USAGE') and has_function_privilege(r.oid,f.oid,'EXECUTE')) then raise exception 'unexpected external definer permission %',r.rolname;end if;
 if exists(select 1 from pg_namespace n where n.nspname not like 'pg_%' and has_schema_privilege(r.oid,n.oid,'CREATE')) then raise exception 'unexpected schema creation permission %',r.rolname;end if;
 end loop;
 if (select count(*) from pg_roles where rolname in ('mmh_guest_connect_r14','mmh_guest_staff_connect_r14','mmh_guest_cleanup_connect_r14'))<>3 then raise exception 'missing runtime roles';end if;
end $qa$;
