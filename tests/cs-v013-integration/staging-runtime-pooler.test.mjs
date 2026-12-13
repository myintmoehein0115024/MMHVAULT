// Offline wiring test. Actual candidate connection factories; fake database and application boundaries.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
let passed=0,reads=0,opened=[],closed=0,now=1000;
const ck=(a,b)=>{assert.deepEqual(a,b);passed++};
class Client{constructor(c){opened.push(c)}on(){}async connect(){}async end(){closed++}async query(){return {rows:[{role:'cs_v013_replay_worker',login:'cs_v013_replay_worker',restricted:true,isolated:true,tls:true}]}}}
const use=async connect=>{const c=await connect();await c.close()};
const runStaff=async o=>{for(const k of ['connectSession','connectCredential','connectChat','connectRate'])await use(o[k])};
const mocks={
 'gateway-integrated-handler.mjs':{createIntegratedGateway:o=>async()=>{if(!o.enabled)return new Response('',{status:503});await use(o.connectReplay);await runStaff(o.service);return new Response('',{status:200})}},
 'fixture-staff-runtime.mjs':{createFixtureStaffRuntime:o=>o??{}},
 'pg-staff-totp-store.mjs':{createPgStaffTotpStore:()=>({})},
 'staff-totp-verifier.mjs':{createStaffTotpVerifier:()=>async()=>false},
 'admin-roster.mjs':{createAdminRoster:o=>async()=>{await use(o.connect);return {ok:true}}},
 'admin-roster-boundary.mjs':{createAdminRosterBoundary:o=>async()=>{await o.list();return new Response('',{status:200})}},
 'admin-account-boundary.mjs':{createAdminAccountBoundary:o=>async()=>{await o.execute();return new Response('',{status:200})}},
 'admin-mfa-boundary.mjs':{createAdminMfaBoundary:()=>async()=>new Response('',{status:503})},
 'pg-staff-admin-store.mjs':{createPgStaffAdminStore:o=>({connect:o.connect})},
 'unified-pg-credential-store.mjs':{createUnifiedPgCredentialStore:o=>({connect:o.connect})},
 'credential-worker.mjs':{createCredentialWorker:o=>o.store},
 'staff-admin-actions.mjs':{createStaffAdminActions:o=>async()=>{await use(o.store.connect);await use(o.credentialWorker.connect);return {ok:true}}},
 'staff-mfa-enrollment.mjs':{createStaffMfaEnrollment:()=>async()=>({ok:false})},
 'node:crypto':{randomUUID:()=>{throw Error('not needed')}}
};
const context=vm.createContext({Request,Response,Headers,Buffer,JSON,Object,Date,Set,Number,Array,Error});
const modules=new Map();
async function load(name){if(modules.has(name))return modules.get(name);let mod;if(Object.hasOwn(mocks,name)){const exports=mocks[name];mod=new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v] of Object.entries(exports))this.setExport(k,v)},{context});}else{mod=new vm.SourceTextModule(await readFile(new URL('./'+name,import.meta.url),'utf8'),{context,identifier:name});}modules.set(name,mod);return mod}
async function get(name,exp){const mod=await load(name);if(mod.status==='unlinked')await mod.link(s=>load(s.startsWith('./')?s.slice(2):s));if(mod.status==='linked')await mod.evaluate();return mod.namespace[exp]}
const edge=await get('staging-runtime-config.mjs','createStagingEdgeRuntime');
const signed=await get('staging-signed-http-handler.mjs','createStagingSignedHttpHandler');
const admin=await get('admin-runtime.mjs','createAdminRuntime');
const adminService=await get('staging-admin-service.mjs','createStagingAdminService');
const projectRef='ldivswlhtgmznzwhzsoi',staffOrigin='https://mmhvault-customer-service.netlify.app',adminOrigin='https://fixture-staging.netlify.app';
const window={start:1000,until:2000},scope={...window,deployId:'a'.repeat(24)},adminScope={...window,origin:adminOrigin,adminId:'11111111-1111-4111-8111-111111111111'};
const ca='-----BEGIN CERTIFICATE-----\nSYNTHETIC FIXTURE\n-----END CERTIFICATE-----';
const staffConfig={...scope,projectRef,origin:staffOrigin,ca,gatewayKey:'11'.repeat(32),cursorKey:'22'.repeat(32),rateKey:'33'.repeat(32),mfaKey:'44'.repeat(32),mfaKeyVersion:1,passwords:{session:'a'.repeat(32),credential:'b'.repeat(32),chat:'c'.repeat(32),rate:'d'.repeat(32)},replayPassword:'e'.repeat(32)};
const adminConfig={...adminScope,projectRef,ca,adminPassword:'f'.repeat(32),credentialPassword:'b'.repeat(32),mfaKey:'44'.repeat(32),mfaKeyVersion:1,publishableKey:'sb_publishable_'+'x'.repeat(24)};
const common={enabled:true,approvedRuntime:true,reviewedIsolation:true,approvedMfa:true,Client,clock:()=>now};
const staffOptions={...common,approvedGateway:true,approvedJwtGateway:true,approvedScope:scope,readSecret:()=>{reads++;return JSON.stringify(staffConfig)},createSignedHandler:signed,createPrivateIngress:o=>o.handleSigned,readProof:async()=>null};
const adminOptions={...common,approvedAdmin:true,approvedAuthorityEndpoint:true,approvedScope:adminScope,readSecret:()=>{reads++;return JSON.stringify(adminConfig)},createClient:()=>{throw Error('offline')},createAuthority:()=>async()=>({verified:false}),createVerifier:()=>async()=>({verified:false}),createService:adminService};
const req=(url,origin)=>new Request(url,{method:'POST',body:'{}',headers:{Origin:origin,'Content-Type':'application/json',Authorization:'Bearer fixture.claim.signature','X-MMH-Gateway-Proof':'{}'}});
const routes=[{make:edge,opts:staffOptions,url:'https://'+projectRef+'.supabase.co/functions/v1/mmh-cs-v013-staff-qa',origin:staffOrigin,kinds:['replay','session','credential','chat','rate']},{make:admin,opts:adminOptions,url:adminOrigin+'/staff/admin/roster',origin:adminOrigin,kinds:['admin']},{make:admin,opts:adminOptions,url:adminOrigin+'/staff/admin/account',origin:adminOrigin,kinds:['admin','credential']}];
for(const r of routes){
 for(const [mode,approval] of [['direct',false],['session_pooler',true]]){
  const start=opened.length,prior=reads;
  const out=await r.make({...r.opts,connectionMode:mode,approvedSessionPooler:approval})(req(r.url,r.origin));
  ck(out.status,200);ck(reads,prior+1);ck(opened.length,start+r.kinds.length);ck(closed,opened.length);
  for(const [i,k] of r.kinds.entries()){
   const c=opened[start+i],role='cs_v013_'+k+'_worker',host=mode==='direct'?'db.'+projectRef+'.supabase.co':'aws-0-ap-northeast-2.pooler.supabase.com';
   ck(c.host,host);ck(c.user,mode==='direct'?role:role+'.'+projectRef);ck(c.port,5432);ck(c.ssl.servername,host);ck(c.ssl.rejectUnauthorized,true);ck(c.ssl.minVersion,'TLSv1.2');
  }
 }
 for(const o of [{connectionMode:'session_pooler'},{connectionMode:'session_pooler',approvedSessionPooler:1},{connectionMode:'auto',approvedSessionPooler:true},{connectionMode:'transaction_pooler',approvedSessionPooler:true},{enabled:false,connectionMode:'session_pooler',approvedSessionPooler:true}]){
  const prior=[reads,opened.length,closed];const q=req(r.url,r.origin);ck((await r.make({...r.opts,...o})(q)).status,503);ck(q.bodyUsed,false);ck([reads,opened.length,closed],prior);
 }
}
console.log(JSON.stringify({passed,opened:opened.length,closed,node:process.version,driver:'mock',applicationBoundaries:'mock',network:false}));
