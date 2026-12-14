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
