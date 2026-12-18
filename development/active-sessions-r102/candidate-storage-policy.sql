-- R102 PROPOSAL ONLY. Not applied to production or staging.
-- This file deliberately rolls back. Requires the reviewed live-session helper from R100.
-- Never install ahead of client migration, cache purge, old-link invalidation and explicit approval.
begin;
create function public.mmh_r102_can_read_private_file(p_bucket text,p_path text)
returns boolean language sql stable security invoker set search_path=''
as $fn$
 select coalesce(
    auth.uid() is not null
    and auth.jwt()->>'role'='authenticated'
    and mmh_r100_session_gate.session_present()
    and mmh_m004_r3_security.session_access_ok()
    and mmh_n10_security.mfa_access_ok()
    and p_bucket in ('receipts','mmh-feedback','mmh-business-assets')
    and p_path is not null
    and pg_catalog.length(p_path) between 3 and 512
    and pg_catalog.array_length(pg_catalog.string_to_array(p_path,'/'),1)>=2
    and not exists(select 1 from pg_catalog.unnest(pg_catalog.string_to_array(p_path,'/')) part where part in ('','.','..'))
    and ((storage.foldername(p_path))[1]=auth.uid()::text
         or (p_bucket='mmh-feedback' and mmh_admin.is_admin())),false)
$fn$;
revoke all on function public.mmh_r102_can_read_private_file(text,text) from public,anon,authenticated,service_role;
grant execute on function public.mmh_r102_can_read_private_file(text,text) to authenticated;

-- Additive RESTRICTIVE policy; it cannot grant access by itself. Keep original ownership/MFA policies.
-- Direct authenticated downloads and all signed URL operations deliberately excluded. Only server proxy reads bytes.
-- This does not flush previously cached URLs or revoke previously issued signatures.
create policy mmh_r102_private_file_operation_guard on storage.objects as restrictive for all to authenticated
using (case when bucket_id in ('receipts','mmh-feedback','mmh-business-assets')
 then (select mmh_r100_session_gate.session_present())
 and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update','storage.object.list','storage.object.list_v2','storage.object.delete_many'])
 else true end)
with check (case when bucket_id in ('receipts','mmh-feedback','mmh-business-assets')
 then (select mmh_r100_session_gate.session_present())
 and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update','storage.object.list','storage.object.list_v2','storage.object.delete_many'])
 else true end);

-- Do NOT alter realtime publication until replacement foreground polling is verified and approved.
-- Candidate cutover (deliberately left commented out):
-- alter publication supabase_realtime drop table public.transactions, public.investments, public.exchange_rates;
rollback;
