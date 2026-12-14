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
