-- QA ONLY. Existing Auth-Staging. NEVER production. See README.md.
begin;
create schema mmh_r102_qa;
revoke all on schema mmh_r102_qa from public,anon,authenticated,service_role;
create table mmh_r102_qa.credentials(owner_id uuid primary key,email text not null,password text not null);
alter table mmh_r102_qa.credentials enable row level security;
revoke all on mmh_r102_qa.credentials from public,anon,authenticated,service_role;
insert into mmh_r102_qa.credentials values
('10200000-0000-4000-8000-0000000000a1','r102-qa-a@example.invalid','R102!'||encode(extensions.gen_random_bytes(24),'hex')),
('10200000-0000-4000-8000-0000000000b1','r102-qa-b@example.invalid','R102!'||encode(extensions.gen_random_bytes(24),'hex'));
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change,reauthentication_token,email_change_token_current)
select '00000000-0000-0000-0000-000000000000',owner_id,'authenticated','authenticated',email,extensions.crypt(password,extensions.gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}'::jsonb,'{"qa_fixture":"R102"}'::jsonb,now(),now(),'','','','','','' from mmh_r102_qa.credentials;
insert into auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
select owner_id::text,owner_id,jsonb_build_object('sub',owner_id::text,'email',email,'email_verified',true),'email',now(),now() from mmh_r102_qa.credentials;
grant usage on schema mmh_r102_qa to authenticated;
create function mmh_r102_qa.session_present() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(auth.uid() in ('10200000-0000-4000-8000-0000000000a1'::uuid,'10200000-0000-4000-8000-0000000000b1'::uuid),false)
 and exists(select 1 from auth.sessions s where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id' and (s.not_after is null or s.not_after>pg_catalog.statement_timestamp()))
$$;
revoke all on function mmh_r102_qa.session_present() from public,anon,authenticated;
grant execute on function mmh_r102_qa.session_present() to authenticated;
create policy mmh_r102_fixture_session_operations on storage.objects as restrictive for all to authenticated
using (case when bucket_id='mmh-n10-qa-private' and (select auth.uid() in ('10200000-0000-4000-8000-0000000000a1'::uuid,'10200000-0000-4000-8000-0000000000b1'::uuid)) then
(select mmh_r102_qa.session_present()) and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update','storage.object.get_authenticated','storage.render.image_authenticated','object.get_authenticated_info','storage.object.list','storage.object.list_v2','storage.object.delete_many']) else true end)
with check (case when bucket_id='mmh-n10-qa-private' and (select auth.uid() in ('10200000-0000-4000-8000-0000000000a1'::uuid,'10200000-0000-4000-8000-0000000000b1'::uuid)) then
(select mmh_r102_qa.session_present()) and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update','storage.object.get_authenticated','storage.render.image_authenticated','object.get_authenticated_info','storage.object.list','storage.object.list_v2','storage.object.delete_many']) else true end);
commit;
