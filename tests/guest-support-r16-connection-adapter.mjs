// R16: staging-only PostgreSQL connection candidate. No network on import.
// No deployment or role activation. Inject a pinned node-postgres Client later.
const PROJECT='ldivswlhtgmznzwhzsoi',ROLE='mmh_guest_connect_r14';
const HOST=/^aws-[0-9]+-ap-northeast-2\.pooler\.supabase\.com$/;
const PROBE_SQL="select current_user::text as role, session_user::text as session_role, current_database()::text as database, (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='mmh_guest_support_r4' and has_function_privilege(current_user,p.oid,'EXECUTE')) as allowed_functions, (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='mmh_guest_support_r4' and c.relkind='r' and (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) as direct_tables, (select count(*)::int from pg_roles where rolname=current_user and (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolinherit)) as elevated, coalesce((select ssl from pg_stat_ssl where pid=pg_backend_pid()),false) as backend_tls";
function bad(){return Error('staging_connection_configuration_invalid')}
export function connectionOptions(env){
 const host=env('GUEST_STAGING_POOLER_HOST'),password=env('GUEST_STAGING_DB_PASSWORD'),ca=env('GUEST_STAGING_DB_CA');
 if(typeof host!=='string'||!HOST.test(host)||typeof password!=='string'||password.length<24||password.length>512||typeof ca!=='string'||ca.length>20000||!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(ca))throw bad();
 // Host copied from dashboard; no generic connection URL, no admin username, no TLS downgrade.
 return {host,port:5432,database:'postgres',user:ROLE+'.'+PROJECT,password,ssl:{ca,rejectUnauthorized:true,servername:host},connectionTimeoutMillis:5000,query_timeout:5000,statement_timeout:5000,application_name:'mmh_guest_staging_r16'};
}
export async function probeStaging({Client,env}){
 let client;
 try{
 if(typeof Client!=='function'||typeof env!=='function')return {ok:false,reason:'configuration'};
 const options=connectionOptions(env);
 client=new Client(options);await client.connect();
 const r=await client.query(PROBE_SQL,[]);
 const row=r?.rows?.[0];
 if(r?.rows?.length!==1||row.role!==ROLE||row.session_role!==ROLE||row.database!=='postgres'||row.allowed_functions!==9||row.direct_tables!==0||row.elevated!==0)return {ok:false,reason:'role_boundary'};
 if(row.backend_tls!==true)return {ok:false,reason:'backend_tls'};
 return {ok:true,reason:'staging_connection_verified'};
 }catch{return {ok:false,reason:'connection_unavailable'}}
 finally{if(client)try{await client.end()}catch{}}
}
// No exposed route. Real dependency lock, credentials, provider TLS and network test remain required.
export async function runConnectionTests(){
 let checks=0;const ck=(a,b)=>{if(a!==b)throw Error('expected '+b+' got '+a);checks++};
 const values={GUEST_STAGING_POOLER_HOST:'aws-1-ap-northeast-2.pooler.supabase.com',GUEST_STAGING_DB_PASSWORD:'fixture-only-not-real-credential',GUEST_STAGING_DB_CA:'-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----'};
 const env=k=>values[k];let options,closed=0,queries=0,failConnect=false;
 let row={role:ROLE,session_role:ROLE,database:'postgres',allowed_functions:9,direct_tables:0,elevated:0,backend_tls:true};
 class MockClient{constructor(o){options=o}async connect(){if(failConnect)throw Error('secret fixture error')}async query(sql,args){queries++;ck(sql,PROBE_SQL);ck(args.length,0);return {rows:[row]}}async end(){closed++}}
 const probe=()=>probeStaging({Client:MockClient,env});
 ck((await probe()).ok,true);ck(options.user,ROLE+'.'+PROJECT);ck(options.port,5432);ck(options.ssl.rejectUnauthorized,true);ck(options.ssl.servername,values.GUEST_STAGING_POOLER_HOST);ck(closed,1);
 row={...row,role:'postgres'};ck((await probe()).reason,'role_boundary');row={...row,role:ROLE,session_role:'postgres'};ck((await probe()).reason,'role_boundary');
 row={...row,session_role:ROLE,direct_tables:1};ck((await probe()).reason,'role_boundary');row={...row,direct_tables:0,allowed_functions:10};ck((await probe()).reason,'role_boundary');row={...row,allowed_functions:9,elevated:1};ck((await probe()).reason,'role_boundary');
 row={...row,elevated:0,backend_tls:false};ck((await probe()).reason,'backend_tls');
 failConnect=true;const rejected=await probe();ck(rejected.reason,'connection_unavailable');ck(JSON.stringify(rejected).includes('secret'),false);ck(closed,8);
 const count=queries;values.GUEST_STAGING_POOLER_HOST='db.production.invalid';ck((await probe()).ok,false);ck(queries,count);
 values.GUEST_STAGING_POOLER_HOST='aws-1-ap-northeast-2.pooler.supabase.com';values.GUEST_STAGING_DB_CA='';ck((await probe()).ok,false);
 return checks;
}
