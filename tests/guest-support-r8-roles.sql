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
