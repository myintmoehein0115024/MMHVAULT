// Staging candidate only. No listener, environment reads, or credentials.
// Factories are fixed by the candidate assembly; test doubles are used only in QA.
import {createStagingAdminConnection,createStagingCredentialConnection} from './staging-connections.mjs';
import {createAdminRoster} from './admin-roster.mjs';
import {createAdminAccountBoundary} from './admin-account-boundary.mjs';
import {createAdminRosterBoundary} from './admin-roster-boundary.mjs';
import {createAdminMfaBoundary} from './admin-mfa-boundary.mjs';
const projectRef='ldivswlhtgmznzwhzsoi';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const shape=(x,k)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k;
const password=x=>typeof x==='string'&&x.length>=32&&x.length<=128&&!/[\x00-\x1f\x7f]/.test(x);
const originOk=x=>typeof x==='string'&&/^https:\/\/[a-z0-9-]+-staging\.netlify\.app$/.test(x);
const scopeOk=x=>shape(x,'adminId,origin,start,until')&&uuid(x.adminId)&&originOk(x.origin)&&Number.isSafeInteger(x.start)&&x.start>=0&&Number.isSafeInteger(x.until)&&x.until>x.start&&x.until-x.start<=300000;
const fail=()=>new Response('{"ok":false,"error":"admin_service_unavailable"}',{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'}});
export function createAdminRuntime({enabled=false,approvedRuntime=false,approvedAdmin=false,reviewedIsolation=false,approvedMfa=false,approvedEnrollment=false,approvedAuthorityEndpoint=false,approvedScope,readSecret,Client,createClient,createVerifier,createAuthority,createService,clock=Date.now,connectionMode='direct',approvedSessionPooler=false}={}){
 const ready=(connectionMode==='direct'||(connectionMode==='session_pooler'&&approvedSessionPooler===true))&&[enabled,approvedRuntime,approvedAdmin,reviewedIsolation,approvedMfa,approvedAuthorityEndpoint].every(v=>v===true)&&scopeOk(approvedScope)&&[readSecret,Client,createClient,createVerifier,createAuthority,createService,clock].every(v=>typeof v==='function');
 const scope=ready?Object.freeze({...approvedScope}):null;
 const active=()=>{if(!scope)return false;const t=clock();return Number.isSafeInteger(t)&&t>=scope.start&&t<scope.until};
 return async function handle(req){
  let c,key,finished=false;
  const guard=()=>{if(finished||!active())throw Error('closed')};
  try{
   if(!active()||!(req instanceof Request)||req.method!=='POST'||req.headers.get('Origin')!==scope.origin||req.headers.has('Content-Encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('Content-Type')||'')||!req.body||req.bodyUsed)return fail();
   const roster=req.url===scope.origin+'/staff/admin/roster';
   const mfa=req.url===scope.origin+'/staff/admin/mfa';
   if(mfa&&approvedEnrollment!==true)return fail();
   if(!roster&&!mfa&&req.url!==scope.origin+'/staff/admin/account')return fail();
   const token=req.headers.get('Authorization')||'';if(token.length>8199||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return fail();
   const raw=readSecret();if(typeof raw!=='string'||raw.length>24000||!active())return fail();
   c=JSON.parse(raw);
   if(!shape(c,'adminId,adminPassword,ca,credentialPassword,mfaKey,mfaKeyVersion,origin,projectRef,publishableKey,start,until')||c.projectRef!==projectRef||c.origin!==scope.origin||c.adminId!==scope.adminId||c.start!==scope.start||c.until!==scope.until)return fail();
   if(!password(c.adminPassword)||!password(c.credentialPassword)||c.adminPassword===c.credentialPassword||typeof c.mfaKey!=='string'||!/^[a-f0-9]{64}$/.test(c.mfaKey)||[c.adminPassword,c.credentialPassword].includes(c.mfaKey)||!Number.isSafeInteger(c.mfaKeyVersion)||c.mfaKeyVersion<1||c.mfaKeyVersion>=2147483647||typeof c.publishableKey!=='string'||!/^sb_publishable_[A-Za-z0-9_-]{20,100}$/.test(c.publishableKey))return fail();
   if(typeof c.ca!=='string'||c.ca.length>16000||!c.ca.startsWith('-----BEGIN CERTIFICATE-----')||!c.ca.trimEnd().endsWith('-----END CERTIFICATE-----')||/PRIVATE KEY/.test(c.ca))return fail();
   key=Buffer.from(c.mfaKey,'hex');
   const shared={enabled:true,approvedAdmin:true,reviewedIsolation:true,createClient,publishableKey:c.publishableKey};
   const checkLiveAuthority=createAuthority({...shared,approvedAuthorityEndpoint:true});
   const verifier=createVerifier({...shared,checkLiveAuthority,clock});
   const verifyAdmin=async context=>{guard();const p=await verifier(context);guard();return p?.verified===true&&p.active===true&&p.aal===2&&p.id===scope.adminId?p:{verified:false}};
   const base=()=>({projectRef,ca:c.ca,start:scope.start,until:scope.until});
   const readAdminConfig=()=>{guard();return {...base(),passwords:{admin:c.adminPassword}}};
   const readCredentialConfig=()=>{guard();return {...base(),passwords:{credential:c.credentialPassword}}};
   const options={enabled:true,approvedRuntime:true,Client,clock,connectionMode,approvedSessionPooler};
   let boundary;
   if(roster){
    const {connectAdmin}=createStagingAdminConnection({...options,readConfig:readAdminConfig});
    const list=createAdminRoster({enabled:true,approvedAdmin:true,reviewedIsolation:true,verifyAdmin,connect:connectAdmin});
    boundary=createAdminRosterBoundary({enabled:true,approvedRuntime:true,approvedAdmin:true,reviewedIsolation:true,origin:scope.origin,list});
   }else{
    const {connectCredential}=createStagingCredentialConnection({...options,readConfig:readCredentialConfig});
    const readMfaKey=async v=>{guard();if(v!==c.mfaKeyVersion)throw Error('closed');return Buffer.from(key)};
    const service=createService({...options,approvedAdmin:true,reviewedIsolation:true,approvedMfa:true,readAdminConfig,connectCredential,verifyAdmin,readMfaKey,keyVersion:c.mfaKeyVersion});
    boundary=mfa?createAdminMfaBoundary({enabled:true,approvedEnrollment:true,approvedRuntime:true,approvedAdmin:true,reviewedIsolation:true,origin:scope.origin,execute:service.mfa,verifyAdmin}):createAdminAccountBoundary({enabled:true,approvedRuntime:true,approvedAdmin:true,reviewedIsolation:true,origin:scope.origin,execute:service.account});
   }
   guard();const result=await boundary(req);guard();return result;
  }catch{return fail()}
  finally{finished=true;key?.fill(0);if(c&&typeof c==='object'&&!Array.isArray(c))for(const k of ['adminPassword','credentialPassword','mfaKey','publishableKey'])if(Object.hasOwn(c,k))c[k]=''}
 };
}
