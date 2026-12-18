-- QA ONLY. Existing Auth-Staging. NEVER production. See README.md.
begin;
create schema mmh_r102_http_tmp;
revoke all on schema mmh_r102_http_tmp from public,anon,authenticated,service_role;
create extension http with schema mmh_r102_http_tmp;
select mmh_r102_http_tmp.http_set_curlopt('CURLOPT_TIMEOUT_MS','8000');
create temp table r102_results(seq bigserial,check_name text,http_status integer,passed boolean,detail text) on commit drop;
create function mmh_r102_http_tmp.req(method text,path text,token text,body text default null,mime text default 'application/json',upsert boolean default false)
returns table(status integer,payload jsonb,raw text,cache_status text,cache_age text,cache_control text) language plpgsql volatile security invoker set search_path='' as $$
declare h mmh_r102_http_tmp.http_header[];r mmh_r102_http_tmp.http_response;
begin
 if split_part(path,'?',1) not in ('/auth/v1/token','/rest/v1/rpc/mmh_r102_qa_revoke','/storage/v1/object/mmh-n10-qa-private/10200000-0000-4000-8000-0000000000a1/r102-fixture.txt','/storage/v1/object/mmh-n10-qa-private/10200000-0000-4000-8000-0000000000a1/r102-blocked.txt','/storage/v1/object/authenticated/mmh-n10-qa-private/10200000-0000-4000-8000-0000000000a1/r102-fixture.txt','/storage/v1/object/sign/mmh-n10-qa-private/10200000-0000-4000-8000-0000000000a1/r102-fixture.txt','/storage/v1/object/sign/mmh-n10-qa-private','/storage/v1/object/upload/sign/mmh-n10-qa-private/10200000-0000-4000-8000-0000000000a1/r102-blocked.txt','/storage/v1/object/list/mmh-n10-qa-private','/storage/v1/object/mmh-n10-qa-private') then raise exception 'unexpected QA path';end if;
 h:=array[mmh_r102_http_tmp.http_header('apikey','<STAGING_PUBLISHABLE_KEY>'),mmh_r102_http_tmp.http_header('User-Agent','MMHVAULT-R102-synthetic-QA'),mmh_r102_http_tmp.http_header('Cache-Control','no-cache, no-store')];
 if token is not null then h:=array_append(h,mmh_r102_http_tmp.http_header('Authorization','Bearer '||token));end if;
 if upsert then h:=array_append(h,mmh_r102_http_tmp.http_header('x-upsert','true'));end if;
 r:=mmh_r102_http_tmp.http((method::mmh_r102_http_tmp.http_method,'https://ldivswlhtgmznzwhzsoi.supabase.co'||path,h,mime,body)::mmh_r102_http_tmp.http_request);
 status:=r.status;raw:=r.content;select value into cache_status from unnest(r.headers) where lower(field) in ('cf-cache-status','x-cache') limit 1;select value into cache_age from unnest(r.headers) where lower(field)='age' limit 1;select value into cache_control from unnest(r.headers) where lower(field)='cache-control' limit 1;begin payload:=r.content::jsonb;exception when others then payload:=null;end;return next;
end $$;
create function mmh_r102_http_tmp.claims(token text) returns jsonb language sql immutable security invoker set search_path='' as $$ select pg_catalog.convert_from(pg_catalog.decode(pg_catalog.rpad(pg_catalog.translate(pg_catalog.split_part(token,'.',2),'-_','+/'),((pg_catalog.length(pg_catalog.split_part(token,'.',2))+3)/4)*4,'='),'base64'),'UTF8')::jsonb $$;
do $qa$
declare a record;r record;t1 text;t2 text;s2 uuid;step text:='login';err text;bust text:=encode(extensions.gen_random_bytes(6),'hex');
begin
 select email,password into strict a from mmh_r102_qa.credentials where owner_id='10200000-0000-4000-8000-0000000000a1';
 select * into r from mmh_r102_http_tmp.req('POST','/auth/v1/token?grant_type=password',null,jsonb_build_object('email',a.email,'password',a.password)::text);t1:=r.payload->>'access_token';
 select * into r from mmh_r102_http_tmp.req('POST','/auth/v1/token?grant_type=password',null,jsonb_build_object('email',a.email,'password',a.password)::text);t2:=r.payload->>'access_token';s2:=(mmh_r102_http_tmp.claims(t2)->>'session_id')::uuid;
 if t1 is null or t2 is null or s2 is null then raise exception 'login prerequisite';end if;
 step:='active target new cache key';
 select * into r from mmh_r102_http_tmp.req('GET','/storage/v1/object/authenticated/mmh-n10-qa-private/10200000-0000-4000-8000-0000000000a1/r102-fixture.txt?r102qa='||bust,t2);
 insert into pg_temp.r102_results(check_name,http_status,passed,detail) values(step,r.status,r.status=200 and r.raw='MMH R102 synthetic replacement',concat_ws(';',r.cache_status,r.cache_age,r.cache_control));
 step:='revoke target';
 select * into r from mmh_r102_http_tmp.req('POST','/rest/v1/rpc/mmh_r102_qa_revoke',t1,jsonb_build_object('p_target',s2)::text);
 insert into pg_temp.r102_results(check_name,http_status,passed) values(step,r.status,r.status=200 and r.payload='true'::jsonb);
 step:='revoked target unchanged cache key';
 select * into r from mmh_r102_http_tmp.req('GET','/storage/v1/object/authenticated/mmh-n10-qa-private/10200000-0000-4000-8000-0000000000a1/r102-fixture.txt?r102qa='||bust,t2);
 insert into pg_temp.r102_results(check_name,http_status,passed,detail) values(step,r.status,r.status in (400,401,403,404),concat_ws(';',r.cache_status,r.cache_age,r.cache_control));
 step:='revoked target unique cache key';
 select * into r from mmh_r102_http_tmp.req('GET','/storage/v1/object/authenticated/mmh-n10-qa-private/10200000-0000-4000-8000-0000000000a1/r102-fixture.txt?r102qa='||bust||'fresh',t2);
 insert into pg_temp.r102_results(check_name,http_status,passed,detail) values(step,r.status,r.status in (400,401,403,404),concat_ws(';',r.cache_status,r.cache_age,r.cache_control));
 step:='active caller unique cache key';
 select * into r from mmh_r102_http_tmp.req('GET','/storage/v1/object/authenticated/mmh-n10-qa-private/10200000-0000-4000-8000-0000000000a1/r102-fixture.txt?r102qa='||bust||'caller',t1);
 insert into pg_temp.r102_results(check_name,http_status,passed,detail) values(step,r.status,r.status=200 and r.raw='MMH R102 synthetic replacement',concat_ws(';',r.cache_status,r.cache_age,r.cache_control));
 step:='cleanup exact fixture object via Storage API';
 select * into r from mmh_r102_http_tmp.req('DELETE','/storage/v1/object/mmh-n10-qa-private',t1,'{"prefixes":["10200000-0000-4000-8000-0000000000a1/r102-fixture.txt","10200000-0000-4000-8000-0000000000a1/r102-blocked.txt"]}');
 insert into pg_temp.r102_results(check_name,http_status,passed) values(step,r.status,r.status between 200 and 299);
 exception when others then get stacked diagnostics err=returned_sqlstate;insert into pg_temp.r102_results(check_name,passed,detail) values(step,false,err);
 end $qa$;
 select check_name,http_status,passed,detail from r102_results order by seq;
 rollback;
