-- R101 QA ONLY. Existing isolated Auth-Staging; NEVER PRODUCTION. See README.md.
begin;
create schema mmh_r101_http_tmp;
revoke all on schema mmh_r101_http_tmp from public,anon,authenticated,service_role;
create extension http with schema mmh_r101_http_tmp;
select mmh_r101_http_tmp.http_set_curlopt('CURLOPT_TIMEOUT_MS','8000');
create temp table r101_results(seq bigserial,check_name text,http_status integer,passed boolean,detail text) on commit drop;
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
declare
 c1 record;c2 record;r record; t1 text;t2 text;t3 text;rt1 text;rt2 text;rt3 text;s1 uuid;s2 uuid;s3 uuid;p jsonb; ok boolean; step text:='setup'; errcode_safe text;
begin
 select email,password into strict c1 from mmh_r101_qa_fixture.credentials where owner_id='10100000-0000-4000-8000-0000000000a1';
 select email,password into strict c2 from mmh_r101_qa_fixture.credentials where owner_id='10100000-0000-4000-8000-0000000000b1';
 step:='login caller';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/auth/v1/token?grant_type=password',null,jsonb_build_object('email',c1.email,'password',c1.password),'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/131.0 R101 QA Caller');
 ok:=r.status=200 and r.payload->>'access_token' is not null and r.payload->'user'->>'id'='10100000-0000-4000-8000-0000000000a1';
 insert into pg_temp.r101_results(check_name,http_status,passed,detail) values(step,r.status,ok,case when not ok then coalesce(r.payload->>'error_code',r.payload->>'code','no_expected_token') else null end);
 if not coalesce(ok,false) then return;end if;
 t1:=r.payload->>'access_token';rt1:=r.payload->>'refresh_token';p:=mmh_r101_http_tmp.qa_claims(t1);s1:=(p->>'session_id')::uuid;
 step:='login target';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/auth/v1/token?grant_type=password',null,jsonb_build_object('email',c1.email,'password',c1.password),'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1 R101 QA Target');
 ok:=r.status=200 and r.payload->>'access_token' is not null and r.payload->'user'->>'id'='10100000-0000-4000-8000-0000000000a1';
 insert into pg_temp.r101_results(check_name,http_status,passed,detail) values(step,r.status,ok,case when not ok then coalesce(r.payload->>'error_code',r.payload->>'code','no_expected_token') else null end);
 if not coalesce(ok,false) then return;end if;
 t2:=r.payload->>'access_token';rt2:=r.payload->>'refresh_token';p:=mmh_r101_http_tmp.qa_claims(t2);s2:=(p->>'session_id')::uuid;
 step:='login foreign';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/auth/v1/token?grant_type=password',null,jsonb_build_object('email',c2.email,'password',c2.password),'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 R101 QA Foreign');
 ok:=r.status=200 and r.payload->>'access_token' is not null and r.payload->'user'->>'id'='10100000-0000-4000-8000-0000000000b1';
 insert into pg_temp.r101_results(check_name,http_status,passed,detail) values(step,r.status,ok,case when not ok then coalesce(r.payload->>'error_code',r.payload->>'code','no_expected_token') else null end);
 if not coalesce(ok,false) then return;end if;
 t3:=r.payload->>'access_token';rt3:=r.payload->>'refresh_token';p:=mmh_r101_http_tmp.qa_claims(t3);s3:=(p->>'session_id')::uuid;
 step:='session IDs unique';
 ok:=s1<>s2 and s1<>s3 and s2<>s3;
 insert into pg_temp.r101_results(check_name,passed) values(step,ok);
 if not coalesce(ok,false) then return;end if;
 step:='caller sees only own two sessions';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/rest/v1/rpc/mmh_r101_qa_list',t1,'{}');
 ok:=r.status=200 and jsonb_typeof(r.payload)='array' and jsonb_array_length(r.payload)=2 and
  exists(select 1 from jsonb_array_elements(r.payload) x where x->>'session_id'=s1::text and x->>'current_device'='true') and
  exists(select 1 from jsonb_array_elements(r.payload) x where x->>'session_id'=s2::text and x->>'current_device'='false');
 insert into pg_temp.r101_results(check_name,http_status,passed,detail) values(step,r.status,ok,case when r.status<>200 then r.payload->>'code' else null end);
 if not coalesce(ok,false) then return;end if;
 step:='target reads own fixture before revoke';
 select * into r from mmh_r101_http_tmp.qa_request('GET','/rest/v1/transactions?id=eq.-10100000000001&select=id,category',t2,null);
 ok:=r.status=200 and jsonb_typeof(r.payload)='array' and jsonb_array_length(r.payload)=1 and r.payload->0->>'category'='R101 HTTPS synthetic A';
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,ok);
 if not coalesce(ok,false) then return;end if;
 step:='self revoke blocked';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/rest/v1/rpc/mmh_r101_qa_revoke',t1,jsonb_build_object('p_target',s1));
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,r.status=200 and r.payload='false'::jsonb);
 step:='foreign revoke blocked';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/rest/v1/rpc/mmh_r101_qa_revoke',t1,jsonb_build_object('p_target',s3));
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,r.status=200 and r.payload='false'::jsonb);
 step:='target revoke succeeds';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/rest/v1/rpc/mmh_r101_qa_revoke',t1,jsonb_build_object('p_target',s2));
 ok:=r.status=200 and r.payload='true'::jsonb;
 insert into pg_temp.r101_results(check_name,http_status,passed,detail) values(step,r.status,ok,case when r.status<>200 then r.payload->>'code' else null end);
 if not coalesce(ok,false) then return;end if;
 step:='target absent from real inventory';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/rest/v1/rpc/mmh_r101_qa_list',t1,'{}');
 ok:=r.status=200 and jsonb_typeof(r.payload)='array' and jsonb_array_length(r.payload)=1 and r.payload->0->>'session_id'=s1::text;
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,ok);
 step:='old JWT exact health rejection';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/rest/v1/rpc/mmh_r101_qa_alive',t2,'{}');
 insert into pg_temp.r101_results(check_name,http_status,passed,detail) values(step,r.status,r.status=401 and r.payload->>'code'='PT401' and r.payload->>'message'='MMH_SESSION_REVOKED',r.payload->>'code');
 step:='old JWT transaction read denied';
 select * into r from mmh_r101_http_tmp.qa_request('GET','/rest/v1/transactions?id=eq.-10100000000001&select=id,category',t2,null);
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,(r.status=200 and r.payload='[]'::jsonb) or r.status in (401,403));
 step:='old JWT transaction update denied';
 select * into r from mmh_r101_http_tmp.qa_request('PATCH','/rest/v1/transactions?id=eq.-10100000000001',t2,'{"category":"MUST_NOT_CHANGE"}');
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,(r.status=200 and r.payload='[]'::jsonb) or r.status in (401,403));
 step:='old JWT transaction delete denied';
 select * into r from mmh_r101_http_tmp.qa_request('DELETE','/rest/v1/transactions?id=eq.-10100000000001',t2,null);
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,(r.status=200 and r.payload='[]'::jsonb) or r.status in (401,403));
 step:='old JWT transaction insert denied';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/rest/v1/transactions',t2,jsonb_build_object('id',-10100000000003::bigint,'user_id','10100000-0000-4000-8000-0000000000a1','tx_date',current_date,'type','Expense','category','MUST_NOT_CREATE'));
 insert into pg_temp.r101_results(check_name,http_status,passed,detail) values(step,r.status,r.status in (401,403) and r.payload->>'code'='42501',r.payload->>'code');
 step:='same owner caller retains real data';
 select * into r from mmh_r101_http_tmp.qa_request('GET','/rest/v1/transactions?id=eq.-10100000000001&select=id,category',t1,null);
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,r.status=200 and jsonb_typeof(r.payload)='array' and jsonb_array_length(r.payload)=1 and r.payload->0->>'category'='R101 HTTPS synthetic A');
 step:='foreign account remains authorized';
 select * into r from mmh_r101_http_tmp.qa_request('GET','/rest/v1/transactions?id=eq.-10100000000002&select=id,category',t3,null);
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,r.status=200 and jsonb_typeof(r.payload)='array' and jsonb_array_length(r.payload)=1 and r.payload->0->>'category'='R101 HTTPS synthetic B');
 step:='revoked refresh token rejected';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/auth/v1/token?grant_type=refresh_token',null,jsonb_build_object('refresh_token',rt2));
 insert into pg_temp.r101_results(check_name,http_status,passed,detail) values(step,r.status,r.status in (400,401,403) and r.payload->>'access_token' is null,coalesce(r.payload->>'error_code',r.payload->>'code'));
 step:='caller refresh remains valid';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/auth/v1/token?grant_type=refresh_token',null,jsonb_build_object('refresh_token',rt1));
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,r.status=200 and r.payload->>'access_token' is not null);
 step:='foreign refresh remains valid';
 select * into r from mmh_r101_http_tmp.qa_request('POST','/auth/v1/token?grant_type=refresh_token',null,jsonb_build_object('refresh_token',rt3));
 insert into pg_temp.r101_results(check_name,http_status,passed) values(step,r.status,r.status=200 and r.payload->>'access_token' is not null);
 exception when others then
 insert into pg_temp.r101_results(check_name,passed,detail) values('unexpected at '||step,false,sqlstate);
end
$qa$;
select check_name,http_status,passed,detail from pg_temp.r101_results order by seq;
rollback;
