// R17: fixed staging target; read-only metadata; no DB access until explicitly time-enabled.
import pg from 'pg';
import {X509Certificate} from 'node:crypto';
const CA="-----BEGIN CERTIFICATE-----\nMIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL\nBQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l\ndyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh\nc2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow\nazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD\nYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug\nUm9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW\nQyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q\nDmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2\nGtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi\ncvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4\nO4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt\nNaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX\nuXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt\naUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU\ntVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b\nVW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6\njB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx\nCea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2\nCMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P\no/bKiIz+Fq8=\n-----END CERTIFICATE-----\n";
const FP='80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA';
const HOST='aws-0-ap-northeast-2.pooler.supabase.com';
const PROJECT='ldivswlhtgmznzwhzsoi',ROLE='mmh_guest_connect_r14';
const EXPECTED_FUNCTIONS=['active_guest(text)','claim_challenge(text)','history(text)','read_photo(text, uuid)','resume_guest(text)','revoke_guest(text)','send_guest(text, text, text, text, text[], bytea[])','start_guest(text, text, text)','take_rate(text, text)'].sort();
const PROBE_SQL="select current_user::text as role, session_user::text as session_role, current_database()::text as database, (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='mmh_guest_support_r4' and has_function_privilege(current_user,p.oid,'EXECUTE')) as allowed_functions, (select array_agg(p.proname||'('||oidvectortypes(p.proargtypes)||')' order by p.proname,oidvectortypes(p.proargtypes)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='mmh_guest_support_r4' and has_function_privilege(current_user,p.oid,'EXECUTE')) as function_signatures, (select count(*)::int from pg_auth_members where member=(select oid from pg_roles where rolname=current_user)) as memberships, (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='mmh_guest_support_r4' and c.relkind='r' and (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) as direct_tables, (select count(*)::int from pg_roles where rolname=current_user and (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit)) as elevated, coalesce((select ssl from pg_stat_ssl where pid=pg_backend_pid()),false) as backend_tls";
function bad(){return Error('staging_connection_configuration_invalid')}
export function connectionOptions(env){
 const host=HOST,password=env('GUEST_STAGING_DB_PASSWORD'),ca=CA;
 if(typeof host!=='string'||host!==HOST||typeof password!=='string'||password.length<24||password.length>512||typeof ca!=='string'||ca.length>20000||!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(ca))throw bad();
 // Host copied from dashboard; no generic connection URL, no admin username, no TLS downgrade.
 return {host,port:5432,database:'postgres',user:ROLE+'.'+PROJECT,password,ssl:{ca,rejectUnauthorized:true,servername:host},connectionTimeoutMillis:5000,query_timeout:5000,statement_timeout:5000,application_name:'mmh_guest_staging_r17'};
}
export async function probeStaging({Client,env}){
 let client,result={ok:false,reason:'connection_unavailable'};
 try{
 if(typeof Client!=='function'||typeof env!=='function')return {ok:false,reason:'configuration'};
 const options=connectionOptions(env);
 client=new Client(options);await client.connect();
 const r=await client.query(PROBE_SQL,[]);
 const row=r?.rows?.[0];
 const exact=Array.isArray(row?.function_signatures)&&row.function_signatures.every(x=>typeof x==='string')&&JSON.stringify([...row.function_signatures].sort())===JSON.stringify(EXPECTED_FUNCTIONS);
 if(r?.rows?.length!==1||row.role!==ROLE||row.session_role!==ROLE||row.database!=='postgres'||row.allowed_functions!==9||!exact||row.direct_tables!==0||row.memberships!==0||row.elevated!==0)result={ok:false,reason:'role_boundary'};
 else if(row.backend_tls!==true)result={ok:false,reason:'backend_tls'};
 else result={ok:true,reason:'staging_connection_verified'};
 }catch{result={ok:false,reason:'connection_unavailable'}}
 finally{if(client)try{await client.end()}catch{result={ok:false,reason:'connection_unavailable'}}}
 return result;
}

export function validWindow(env,now=Date.now()){
 const until=env('GUEST_STAGING_DB_QA_UNTIL');
 if(typeof until!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(until))return false;
 const t=Date.parse(until);return Number.isFinite(t)&&t>now&&t-now<=15*60*1000;
}
export async function probeAuth({env=k=>globalThis.Netlify?.env?.get(k),Client=pg.Client,now=Date.now(),checkCa=()=>{const c=new X509Certificate(CA);return c.ca&&c.fingerprint256===FP&&Date.now()>=Date.parse(c.validFrom)&&Date.now()<Date.parse(c.validTo)&&c.verify(c.publicKey)}}={}){
 try{if(!validWindow(env,now))return {ok:false,reason:'qa_closed'};if(checkCa()!==true)return {ok:false,reason:'ca_invalid'};return await probeStaging({Client,env})}catch{return {ok:false,reason:'connection_unavailable'}}
}
