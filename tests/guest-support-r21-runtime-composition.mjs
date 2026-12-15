// R21 offline composition. Not an exported Netlify endpoint or scheduled job.
import {createDatabaseGuestCore} from './guest-support-r5-db-bridge.mjs';
import {createGuestTransport,createTurnstileVerifier} from './guest-support-r3-transport.mjs';
import {createNetlifyGuestHandler} from './guest-support-r10-netlify-adapter.mjs';
import {createGuestStaffDesk} from './guest-support-r19-staff-desk.mjs';
import {createHash,createHmac,randomBytes} from 'node:crypto';
const PAGE='https://mmhvault.com',API='https://support.mmhvault.com';
const deny=()=>({ok:false,code:'unavailable'});
const closed=()=>new Response(JSON.stringify({ok:false,error:'guest_support_unavailable'}),{status:503,headers:{'Cache-Control':'no-store','Content-Type':'application/json'}});
const roles={guest:['mmh_guest_connect_r14',9],cleanup:['mmh_guest_cleanup_connect_r14',1]};
const guard="select current_user::text as role,session_user::text as login,not(rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit) as restricted,not exists(select 1 from pg_auth_members where member=r.oid) as no_membership,exists(select 1 from pg_stat_ssl where pid=pg_backend_pid() and ssl) as tls,(select count(*)::int from pg_proc p where p.pronamespace='mmh_guest_support_r4'::regnamespace and has_function_privilege(current_user,p.oid,'EXECUTE')) as functions,(select count(*)::int from pg_class c where c.relnamespace='mmh_guest_support_r4'::regnamespace and c.relkind='r' and (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) as direct_tables from pg_roles r where rolname=current_user";
const digest=x=>createHash('sha256').update(x).digest('hex');
const crypto={random:()=>randomBytes(32).toString('hex'),digest};
const bytes=x=>x instanceof Uint8Array?Buffer.from(x):Array.isArray(x)?x.map(bytes):x;
export function createRestrictedQuery({connect,kind}){
 if(typeof connect!=='function'||!Object.hasOwn(roles,kind))throw Error('invalid_adapter');
 const [role,n]=roles[kind];
 // Each checkout must authenticate as exactly the dedicated role. Never SET ROLE.
 return async (sql,args=[])=>{
 let c,healthy=false;
 try{
 c=await connect();if(typeof c?.query!=='function'||typeof c.close!=='function')throw Error('connect');
 const r=await c.query(guard,[]),g=r.rows?.length===1?r.rows[0]:null;
 if(g?.role!==role||g.login!==role||g.restricted!==true||g.no_membership!==true||g.tls!==true||g.functions!==n||g.direct_tables!==0)throw Error('role_boundary');
 const result=await c.query(sql,args.map(bytes));healthy=true;return result;
 }finally{if(c)await c.close({discard:!healthy})}
 };
}
export function createGuestRuntime({enabled=false,reviewedIsolation=false,approvedRuntime=false,connectGuest,connectStaff,connectCleanup,withAuthorizedStaff,normalizePhoto,turnstileSecret,rateKey,fetcher=globalThis.fetch,cleanupEnabled=false,clock=Date.now}={}){
 const ready=enabled===true&&reviewedIsolation===true&&approvedRuntime===true&&[connectGuest,connectStaff,withAuthorizedStaff,normalizePhoto,fetcher,clock].every(x=>typeof x==='function')&&typeof turnstileSecret==='string'&&turnstileSecret.length>0&&Buffer.isBuffer(rateKey)&&rateKey.length===32;
 if(!ready)return Object.freeze({guest:closed,staff:async()=>deny(),cleanup:async()=>deny()});
 const query=createRestrictedQuery({connect:connectGuest,kind:'guest'});
 let core;const verify=createTurnstileVerifier({secret:turnstileSecret,hostname:'mmhvault.com',request:fetcher,claimChallenge:t=>core.claimChallenge(t)});
 const normalize=async f=>{const p=await normalizePhoto(f);if(!p||!['image/jpeg','image/png','image/webp'].includes(p.type)||!(p.bytes instanceof Uint8Array)||p.bytes.length<1||p.bytes.length>3145728)throw Object.assign(Error('invalid_image'),{code:'invalid_image'});return p};
 core=createDatabaseGuestCore({query,crypto,verifyCaptcha:verify,now:clock});
 const transport=createGuestTransport({core,origin:PAGE,normalizePhoto:normalize,enabled:true});
 const key=Buffer.from(rateKey);
 const guest=createNetlifyGuestHandler({siteDomain:'mmhvault.com',pageOrigin:PAGE,apiOrigin:API,transport,rateHash:ip=>createHmac('sha256',key).update(ip).digest('hex'),enabled:true});
 const staff=createGuestStaffDesk({enabled:true,reviewedIsolation:true,approvedStaffAuth:true,withAuthorizedStaff,connectGuestStaff:connectStaff,digest,normalizePhoto:normalize});
 // Maintenance is deliberately a separate, server-only capability. No HTTP route.
 // No schedule is installed here. The caller must arrange bounded, monitored execution.
 const cleanup=cleanupEnabled===true&&typeof connectCleanup==='function'?async()=>{try{await createRestrictedQuery({connect:connectCleanup,kind:'cleanup'})('select mmh_guest_support_r4.purge()',[]);return {ok:true}}catch{return deny()}}:async()=>deny();
 return Object.freeze({guest,staff,cleanup});
}
