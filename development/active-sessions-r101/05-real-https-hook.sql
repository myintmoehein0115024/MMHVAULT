-- R101 QA ONLY. Existing isolated Auth-Staging; NEVER PRODUCTION. See README.md.
begin;
create schema mmh_r101_http_tmp;
revoke all on schema mmh_r101_http_tmp from public,anon,authenticated,service_role;
create extension http with schema mmh_r101_http_tmp;
select mmh_r101_http_tmp.http_set_curlopt('CURLOPT_TIMEOUT_MS','8000');
create temp table r101_hook_results(seq bigserial,check_name text,http_status integer,passed boolean,detail text) on commit drop;
create function mmh_r101_http_tmp.qa_request(method text,path text,token text,body jsonb,agent text default 'MMHVAULT R101 synthetic HTTPS QA')
returns table(status integer,payload jsonb) language plpgsql volatile security invoker set search_path=''
as $fn$
declare headers mmh_r101_http_tmp.http_header[]; response mmh_r101_http_tmp.http_response;
begin
 if path not in ('/auth/v1/token?grant_type=password','/auth/v1/token?grant_type=refresh_token','/auth/v1/user','/rest/v1/rpc/mmh_r101_qa_list','/rest/v1/rpc/mmh_r101_qa_revoke','/rest/v1/rpc/mmh_r101_qa_alive','/rest/v1/transactions?id=eq.-10100000000001&select=id,category','/rest/v1/transactions?id=eq.-10100000000002&select=id,category','/rest/v1/transactions?id=eq.-10100000000001','/rest/v1/transactions') then raise exception 'unexpected QA path';end if;
 headers:=array[mmh_r101_http_tmp.http_header('apikey','<STAGING_PUBLISHABLE_KEY>'),mmh_r101_http_tmp.http_header('User-Agent',agent),mmh_r101_http_tmp.http_header('Prefer','return=representation')];
 if token is not null then headers:=array_append(headers,mmh_r101_http_tmp.http_header('Authorization','Bearer '||token));end if;
 response:=mmh_r101_http_tmp.http((method::mmh_r101_http_tmp.http_method,'https://ldivswlhtgmznzwhzsoi.supabase.co'||path,headers,'application/json',case when body is null then null else body::text end)::mmh_r101_http_tmp.http_request);
 status:=response.status;
 begin payload:=response.content::jsonb;exception when others then payload:=null;end;
 return next;
end
$fn$;
create function mmh_r101_http_tmp.qa_claims(token text)
returns jsonb language sql immutable security invoker set search_path=''
as $fn$ select pg_catalog.convert_from(pg_catalog.decode(pg_catalog.rpad(pg_catalog.translate(pg_catalog.split_part(token,'.',2),'-_','+/'),((pg_catalog.length(pg_catalog.split_part(token,'.',2))+3)/4)*4,'='),'base64'),'UTF8')::jsonb $fn$;

do $qa$
declare c record;r record;caller text;target text;sid uuid;step text:='setup';ok boolean;
begin
 select email,password into strict c from mmh_r101_qa_fixture.credentials where owner_id='10100000-0000-4000-8000-0000000000b1';
 step:='hook caller login';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/auth/v1/token?grant_type=password',null,jsonb_build_object('email',c.email,'password',c.password),'R101 hook caller');
 ok:=r.status=200 and r.payload->>'access_token' is not null and r.payload->'user'->>'id'='10100000-0000-4000-8000-0000000000b1';insert into pg_temp.r101_hook_results(check_name,http_status,passed) values(step,r.status,ok);if not coalesce(ok,false) then return;end if;
 caller:=r.payload->>'access_token';
 step:='hook target login';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/auth/v1/token?grant_type=password',null,jsonb_build_object('email',c.email,'password',c.password),'R101 hook target');
 ok:=r.status=200 and r.payload->>'access_token' is not null and r.payload->'user'->>'id'='10100000-0000-4000-8000-0000000000b1';insert into pg_temp.r101_hook_results(check_name,http_status,passed) values(step,r.status,ok);if not coalesce(ok,false) then return;end if;
 target:=r.payload->>'access_token';sid:=(mmh_r101_http_tmp.qa_claims(target)->>'session_id')::uuid;
 step:='hook active target reads actual fixture';
 select * into r from mmh_r101_http_tmp.qa_request('GET','/rest/v1/transactions?id=eq.-10100000000002&select=id,category',target,null);
 ok:=r.status=200 and jsonb_typeof(r.payload)='array' and jsonb_array_length(r.payload)=1;insert into pg_temp.r101_hook_results(check_name,http_status,passed,detail) values(step,r.status,ok,case when not coalesce(ok,false) then r.payload->>'code' end);if not coalesce(ok,false) then return;end if;
 step:='hook revoke target';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/rest/v1/rpc/mmh_r101_qa_revoke',caller,jsonb_build_object('p_target',sid));
 ok:=r.status=200 and r.payload='true'::jsonb;insert into pg_temp.r101_hook_results(check_name,http_status,passed) values(step,r.status,ok);if not coalesce(ok,false) then return;end if;
 step:='pre-request blocks revoked real JWT before REST row access';
 select * into r from mmh_r101_http_tmp.qa_request('GET','/rest/v1/transactions?id=eq.-10100000000002&select=id,category',target,null);
 insert into pg_temp.r101_hook_results(check_name,http_status,passed,detail) values(step,r.status,r.status=401 and r.payload->>'code'='PT401' and r.payload->>'message'='MMH_SESSION_REVOKED',r.payload->>'code');
 step:='pre-request blocks revoked JWT before list RPC';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/rest/v1/rpc/mmh_r101_qa_list',target,'{}');
 insert into pg_temp.r101_hook_results(check_name,http_status,passed,detail) values(step,r.status,r.status=401 and r.payload->>'code'='PT401',r.payload->>'code');
 step:='current active session retains REST';
 select * into r from mmh_r101_http_tmp.qa_request('GET','/rest/v1/transactions?id=eq.-10100000000002&select=id,category',caller,null);
 insert into pg_temp.r101_hook_results(check_name,http_status,passed) values(step,r.status,r.status=200 and jsonb_typeof(r.payload)='array' and jsonb_array_length(r.payload)=1);
 step:='anon cannot read fixture and no false revocation error';
 select * into r from mmh_r101_http_tmp.qa_request('GET','/rest/v1/transactions?id=eq.-10100000000002&select=id,category',null,null);
 insert into pg_temp.r101_hook_results(check_name,http_status,passed,detail) values(step,r.status,((r.status=200 and r.payload='[]'::jsonb) or r.status in (401,403)) and coalesce(r.payload->>'code','')<>'PT401',r.payload->>'code');
 exception when others then insert into pg_temp.r101_hook_results(check_name,passed,detail) values('unexpected at '||step,false,sqlstate);
end
$qa$;
select check_name,http_status,passed,detail from pg_temp.r101_hook_results order by seq;
rollback;
