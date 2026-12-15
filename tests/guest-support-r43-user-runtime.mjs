// R43 guest-only runtime candidate. No staff runtime dependency, no deployment entry.
// The caller must separately supply approved dedicated TLS connection and reviewed image decoder.
// Never configure a privileged connection, real credentials in source, or a browser activation flag.
import {createDatabaseGuestCore} from './guest-support-r5-db-bridge.mjs';
import {createGuestTransport,createTurnstileVerifier} from './guest-support-r3-transport.mjs';
import {createNetlifyGuestHandler} from './guest-support-r10-netlify-adapter.mjs';
import {createHash,createHmac,randomBytes} from 'node:crypto';
const PAGE='https://mmhvault.com',API='https://support.mmhvault.com';
const ROLE='mmh_guest_connect_r14';
const expected=['active_guest(text)','claim_challenge(text)','history(text)','read_photo(text, uuid)','resume_guest(text)','revoke_guest(text)','send_guest(text, text, text, text, text[], bytea[])','start_guest(text, text, text)','take_rate(text, text)'].sort();
const guard="select current_user::text as role,session_user::text as login,current_database()::text as database,not(rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit) as restricted,not exists(select 1 from pg_auth_members where member=r.oid) as no_membership,exists(select 1 from pg_stat_ssl where pid=pg_backend_pid() and ssl) as tls,(select array_agg(p.proname||'('||oidvectortypes(p.proargtypes)||')' order by p.proname,oidvectortypes(p.proargtypes)) from pg_proc p where p.pronamespace='mmh_guest_support_r4'::regnamespace and has_function_privilege(current_user,p.oid,'EXECUTE')) as signatures,(select count(*)::int from pg_class c where c.relnamespace='mmh_guest_support_r4'::regnamespace and c.relkind='r' and (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) as direct_tables from pg_roles r where rolname=current_user";
const digest=x=>createHash('sha256').update(x).digest('hex');
const bytes=x=>x instanceof Uint8Array?Buffer.from(x):Array.isArray(x)?x.map(bytes):x;
const closed=()=>new Response(JSON.stringify({ok:false,error:'guest_support_unavailable'}),{status:503,headers:{'Cache-Control':'no-store, private','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createGuestOnlyRuntime({enabled=false,reviewedIsolation=false,approvedRuntime=false,connectGuest,normalizePhoto,turnstileSecret,rateKey,fetcher=globalThis.fetch,clock=Date.now}={}){
 const ready=enabled===true&&reviewedIsolation===true&&approvedRuntime===true&&[connectGuest,normalizePhoto,fetcher,clock].every(x=>typeof x==='function')&&typeof turnstileSecret==='string'&&turnstileSecret.length>0&&Buffer.isBuffer(rateKey)&&rateKey.length===32;
 if(!ready)return closed;
 const query=async(sql,args=[])=>{
 let c,healthy=false;
 try{
 c=await connectGuest();if(typeof c?.query!=='function'||typeof c.close!=='function')throw Error('connect');
 const r=await c.query(guard,[]),g=r.rows?.length===1?r.rows[0]:null;
 if(g?.role!==ROLE||g.login!==ROLE||g.database!=='postgres'||g.restricted!==true||g.no_membership!==true||g.tls!==true||g.direct_tables!==0||!Array.isArray(g.signatures)||JSON.stringify([...g.signatures].sort())!==JSON.stringify(expected))throw Error('role_boundary');
 const result=await c.query(sql,args.map(bytes));healthy=true;return result;
 }finally{if(c)await c.close({discard:!healthy})}
 };
 let core;
 const verify=createTurnstileVerifier({secret:turnstileSecret,hostname:'mmhvault.com',request:fetcher,claimChallenge:t=>core.claimChallenge(t)});
 const normalize=async f=>{const p=await normalizePhoto(f);if(!p||!['image/jpeg','image/png','image/webp'].includes(p.type)||!(p.bytes instanceof Uint8Array)||!p.bytes.length||p.bytes.length>3145728)throw Object.assign(Error('invalid_image'),{code:'invalid_image'});return p};
 core=createDatabaseGuestCore({query,crypto:{random:()=>randomBytes(32).toString('hex'),digest},verifyCaptcha:verify,now:clock});
 const transport=createGuestTransport({core,origin:PAGE,normalizePhoto:normalize,enabled:true});
 const key=Buffer.from(rateKey);
 return createNetlifyGuestHandler({siteDomain:'mmhvault.com',pageOrigin:PAGE,apiOrigin:API,transport,rateHash:ip=>createHmac('sha256',key).update(ip).digest('hex'),enabled:true});
}
