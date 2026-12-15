// R11: offline-prepared, opt-in native Auth REST QA; no deployment required.
// Node 18+ built-ins only. Run with --self-test for offline checks.
// No admin/service-role credential is accepted. Never put fixture credentials in Git.
import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
const BASE='https://ldivswlhtgmznzwhzsoi.supabase.co/auth/v1';
const SLOT_A='MMHVAULT Authenticator Slot A', SLOT_B='MMHVAULT Authenticator Slot B';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const requireOk=(v,code)=>{if(!v)throw Error(code);};
const claims=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url').toString('utf8'));
function safeKey(k){
 if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(k))return true;
 try{const c=claims(k);return c.role==='anon'&&c.ref==='ldivswlhtgmznzwhzsoi';}catch{return false}
}
function gate(e,now=Date.now()){
 const run=e.MMH_R11_RUN_ID||'', until=Date.parse(e.MMH_R11_APPROVED_UNTIL||'');
 requireOk(e.MMH_R11_APPROVED==='STAGING_SYNTHETIC_ONLY'&&/^[a-z0-9]{12,32}$/.test(run),'approval_missing');
 requireOk(Number.isFinite(until)&&until>now&&until-now<=20*60*1000,'approval_window_invalid');
 requireOk(safeKey(e.MMH_R11_PUBLIC_KEY||''),'public_key_required');
 const fixtures=['a','b'].map(label=>{
  const p='MMH_R11_'+label.toUpperCase()+'_';
  const id=e[p+'UID'],password=e[p+'PASSWORD'],email='mmh-mfa-r11-'+run+'-'+label+'@example.com';
  requireOk(UUID.test(id||'')&&typeof password==='string'&&password.length>=16,'fixture_invalid');
  return {label,id,email,password,run};
 });
 requireOk(fixtures[0].id!==fixtures[1].id&&fixtures[0].password!==fixtures[1].password,'fixtures_not_distinct');
 return {until,fixtures,key:e.MMH_R11_PUBLIC_KEY};
}
function checkIdentity(user,t,f,aal){
 const c=claims(t);
 requireOk(c.iss===BASE&&c.sub===f.id&&c.role==='authenticated'&&UUID.test(c.session_id||'')&&c.aal===aal&&c.exp>Date.now()/1000,'session_assertion_failed');
 requireOk(user.id===f.id&&user.email===f.email&&user.email_confirmed_at&&!user.is_anonymous&&user.app_metadata?.mmh_r11_run===f.run&&user.app_metadata?.mmh_r11_fixture===f.label,'fixture_assertion_failed');
 // Only Auth-verified identity + server-controlled metadata, never user_metadata.
 requireOk(Array.isArray(user.factors),'factor_inventory_unavailable');
 return {sid:c.session_id,factors:user.factors};
}
function codeFor(secret,now=Date.now()){
 let bits=0,value=0;const bytes=[];
 for(const ch of secret.toUpperCase().replace(/=+$/,'')){
  const n='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch);
  requireOk(n>=0,'invalid_totp_secret');value=(value<<5)|n;bits+=5;
  if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}
 }
 requireOk(bytes.length>=16,'invalid_totp_secret');
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)));
 const mac=createHmac('sha1',Buffer.from(bytes)).update(counter).digest();const p=mac[mac.length-1]&15;
 return String((mac.readUInt32BE(p)&0x7fffffff)%1000000).padStart(6,'0');
}
// Match the documented Auth error code, not an arbitrary failed HTTP request.
function expectedDenial(r,code){
 return r?.ok===false&&[400,401,403,409,422].includes(r.status)&&(r.data?.error_code===code||r.data?.code===code);
}
const event=(test,status)=>console.log(JSON.stringify({test,status})); // no raw bodies, passwords, JWTs, secrets or IDs.
function client(cfg,transport=fetch){
 let count=0;
 return async function request(method,path,token,body){
  requireOk(Date.now()<cfg.until,'window_expired');
  requireOk(++count<=60,'request_budget_exhausted');
  requireOk(/^\/(?:health|user|token\?grant_type=password|logout\?scope=local|factors(?:\/[0-9a-f-]{36}(?:\/(?:challenge|verify))?)?)$/.test(path),'route_denied');
  const r=await transport(BASE+path,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),
    headers:{apikey:cfg.key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await r.json().catch(()=>null);
  return {ok:r.ok,status:r.status,data};
 };
}
async function run(cfg,request=client(cfg)){
 const [a,b]=cfg.fixtures;const sessions=[];let failed=false;
 const info=async(s,aal)=>{const r=await request('GET','/user',s.token);requireOk(r.ok&&r.data,'user_read_failed');return checkIdentity(r.data,s.token,s.fixture,aal);};
 const login=async(f)=>{
  const r=await request('POST','/token?grant_type=password',null,{email:f.email,password:f.password});
  requireOk(r.ok&&typeof r.data?.access_token==='string','login_failed');
  const s={fixture:f,token:r.data.access_token,aal:'aal1'};
  // Never log out an unconfirmed identity during cleanup.
  await info(s,'aal1');sessions.push(s);return s;
 };
 const enroll=(s,name)=>request('POST','/factors',s.token,{factor_type:'totp',friendly_name:name});
 const verify=async(s,f)=>{
  requireOk(UUID.test(f.id||'')&&typeof f.totp?.secret==='string','enrollment_response_invalid');
  const c=await request('POST','/factors/'+f.id+'/challenge',s.token);
  requireOk(c.ok&&UUID.test(c.data?.id||''),'challenge_failed');
  const v=await request('POST','/factors/'+f.id+'/verify',s.token,{challenge_id:c.data.id,code:codeFor(f.totp.secret)});
  requireOk(v.ok&&typeof v.data?.access_token==='string','verify_failed');
  const candidate={...s,token:v.data.access_token,aal:'aal2'};
  const i=await info(candidate,'aal2');
  s.token=candidate.token;s.aal=candidate.aal;
  requireOk(i.factors.some(x=>x.id===f.id&&x.status==='verified'),'factor_verify_readback_failed');
 };
 try{
  const s1=await login(a),s2=await login(a),other=await login(b);
  const [i1,i2,ib]=await Promise.all([info(s1,'aal1'),info(s2,'aal1'),info(other,'aal1')]);
  requireOk(i1.sid!==i2.sid&&[i1,i2,ib].every(i=>i.factors.length===0),'fixture_not_fresh');
  event('two independent sessions and clean fixtures','pass');
  const race=await Promise.allSettled([enroll(s1,SLOT_A),enroll(s2,SLOT_A)]);
  requireOk(race.every(x=>x.status==='fulfilled'),'race_transport_ambiguous');
  const rr=race.map(x=>x.value),win=rr.findIndex(x=>x.ok);
  requireOk(rr.filter(x=>x.ok).length===1&&expectedDenial(rr[1-win],'mfa_factor_name_conflict'),'same_slot_race_not_exclusive');
  const primary=rr[win].data,owner=win===0?s1:s2;
  requireOk(UUID.test(primary?.id||''),'enrollment_response_invalid');
  const pending=await info(owner,'aal1');
  requireOk(pending.factors.length===1&&pending.factors[0].id===primary.id&&pending.factors[0].status==='unverified','race_inventory_mismatch');
  event('same-name native enroll race','pass');
  await verify(owner,primary);
  event('primary verification AAL2','pass');
  // Fresh AAL1 session, because enrollment may revoke the earlier session.
  const low=await login(a);
  const before=await info(owner,'aal2');
  requireOk(before.factors.length===1&&before.factors[0].id===primary.id&&before.factors[0].status==='verified','unexpected_inventory');
  const lowRemove=await request('DELETE','/factors/'+primary.id,low.token);
  requireOk(expectedDenial(lowRemove,'insufficient_aal'),'aal1_verified_removal_not_denied');
  const cross=await request('GET','/user',other.token);
  requireOk(cross.ok&&checkIdentity(cross.data,other.token,b,'aal1').factors.length===0,'fixture_isolation_failed');
  requireOk((await info(owner,'aal2')).factors.some(x=>x.id===primary.id&&x.status==='verified'),'primary_missing');
  event('AAL1 removal denied and own inventory isolated','pass');
  const add=await enroll(owner,SLOT_B);
  requireOk(add.ok&&add.data?.id!==primary.id,'backup_enroll_failed');
  await verify(owner,add.data);
  const both=await info(owner,'aal2');
  requireOk(both.factors.length===2&&[primary.id,add.data.id].every(id=>both.factors.some(x=>x.id===id&&x.status==='verified')),'backup_readback_failed');
  event('backup enrollment and verification','pass');
  const removed=await request('DELETE','/factors/'+add.data.id,owner.token);
  requireOk(removed.ok,'backup_remove_failed');
  const remaining=await info(owner,'aal2');
  requireOk(remaining.factors.length===1&&remaining.factors[0].id===primary.id&&remaining.factors[0].status==='verified','backup_remove_readback_failed');
  event('backup removal preserves primary','pass');
  event('native expiry and concurrent distinct-factor mutation','not-tested');
 }catch(e){failed=true;event('suite','blocked');}
 finally{
  // Do not guess ownership of ambiguous factors or remove a last verified factor.
  // Only local session logout here; owner must remove the two preapproved
  // synthetic users via admin UI and independently verify zero fixture remnants.
  let logoutOk=true;
  for(const s of sessions){
   try{const r=await request('POST','/logout?scope=local',s.token);if(!r.ok)logoutOk=false;}catch{logoutOk=false;}
   s.token='';
  }
  event('local session logout',logoutOk?'pass':'requires-admin-cleanup');
  event('fixture account deletion and independent readback','required-not-performed');
 }
 return failed?2:3; // never returns all-clear until external cleanup is verified.
}
function selfTest(){
 const fake={MMH_R11_APPROVED:'STAGING_SYNTHETIC_ONLY',MMH_R11_RUN_ID:'testfixture0123',MMH_R11_APPROVED_UNTIL:new Date(Date.now()+600000).toISOString(),MMH_R11_PUBLIC_KEY:'sb_publishable_fake',MMH_R11_A_UID:'11111111-1111-4111-8111-111111111111',MMH_R11_B_UID:'22222222-2222-4222-8222-222222222222',MMH_R11_A_PASSWORD:'synthetic-only-password-a',MMH_R11_B_PASSWORD:'synthetic-only-password-b'};
 assert.equal(gate(fake).fixtures.length,2);
 assert.throws(()=>gate({...fake,MMH_R11_APPROVED:''}));
 assert.throws(()=>gate({...fake,MMH_R11_APPROVED_UNTIL:new Date(Date.now()-1).toISOString()}));
 assert.throws(()=>gate({...fake,MMH_R11_APPROVED_UNTIL:new Date(Date.now()+3600000).toISOString()}));
 assert.throws(()=>gate({...fake,MMH_R11_PUBLIC_KEY:'sb_secret_fake'}));
 assert.throws(()=>gate({...fake,MMH_R11_B_UID:fake.MMH_R11_A_UID}));
 assert.throws(()=>gate({...fake,MMH_R11_B_PASSWORD:fake.MMH_R11_A_PASSWORD}));
 assert.equal(codeFor('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',59000),'287082');
 assert.equal(expectedDenial({ok:false,status:422,data:{error_code:'mfa_factor_name_conflict'}},'mfa_factor_name_conflict'),true);
 assert.equal(expectedDenial({ok:false,status:403,data:{code:'insufficient_aal'}},'insufficient_aal'),true);
 assert.equal(expectedDenial({ok:false,status:401,data:{code:'session_not_found'}},'insufficient_aal'),false);
 assert.equal(expectedDenial({ok:false,status:404,data:{code:'mfa_factor_not_found'}},'insufficient_aal'),false);
 assert.equal(expectedDenial({ok:false,status:429,data:{code:'insufficient_aal'}},'insufficient_aal'),false);
 assert.equal(expectedDenial({ok:true,status:200,data:{code:'insufficient_aal'}},'insufficient_aal'),false);
 console.log('14 offline assertions passed; no network requests');
}
const mode=process.argv[2]||'--self-test';
if(mode==='--self-test')selfTest();
else if(mode==='--run'){
 try{process.exitCode=await run(gate(process.env));}catch{event('approval or configuration','blocked');process.exitCode=2;}
}else if(mode==='--preflight'){
 // Network only, no login, credentials or mutations.
 try{const r=await fetch(BASE+'/health',{redirect:'error',signal:AbortSignal.timeout(10000)});event('gateway',String(r.status));}catch{event('gateway','unreachable');process.exitCode=2;}
}else{event('mode','denied');process.exitCode=2;}
