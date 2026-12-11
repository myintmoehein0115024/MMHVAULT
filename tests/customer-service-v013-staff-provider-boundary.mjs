// V0.13 disabled server-side provider integration contract. No SDK, network, actual credentials or database.
// A real adapter must prove isolated staff realm, provider identity and independent session checks.
// All calls here are server-only. The fixture does not establish actual authentication.
function createStaffProviderBoundary({enabled=false,reviewedIsolation=false,approvedProvider=false,resolveAccount,verifyPassword,verifyMfa,issuePending,consumePending,issueSession,checkLive,dropProof,clock=()=>Date.now()}={}){
 const required=[resolveAccount,verifyPassword,verifyMfa,issuePending,consumePending,issueSession,checkLive,dropProof];
 const ready=enabled===true&&reviewedIsolation===true&&approvedProvider===true&&required.every(x=>typeof x==="function");
 const validAccount=x=>typeof x==="string"&&/^[a-z0-9][a-z0-9_-]{1,31}$/.test(x);
 const validRef=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{32,128}$/.test(x);
 const validId=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const validIp=x=>typeof x==="string"&&x.length>0&&x.length<=128;
 const validMap=m=>m?.realm==="staff"&&m.enabled===true&&m.resetPending===false&&m.isolated===true&&validId(m.staffId)&&validId(m.providerUserId)&&Number.isSafeInteger(m.epoch)&&m.epoch>0&&Number.isSafeInteger(m.credentialVersion)&&m.credentialVersion>0;
 const same=(m,n)=>validMap(m)&&validMap(n)&&m.staffId===n.staffId&&m.providerUserId===n.providerUserId&&m.epoch===n.epoch&&m.credentialVersion===n.credentialVersion;
 const bound=(m,p,aal)=>p?.verified===true&&p.realm==="staff"&&p.providerUserId===m.providerUserId&&validId(p.providerSessionId)&&p.aal===aal&&Number.isFinite(p.expiresAt)&&p.expiresAt>clock()&&validRef(p.proofRef);
 const denied=()=>({ok:false,error:"access_denied"}),closed=()=>({ok:false,error:"service_unavailable"});
 const clean=async ref=>{if(validRef(ref))try{await dropProof(ref)}catch{/* Provider proof expiry and store revocation must independently enforce denial. */}};
 async function begin({account,password,ipKey}={}){
  if(!ready)return closed();
  if(!validAccount(account)||typeof password!=="string"||!password||password.length>256||!validIp(ipKey))return denied();
  let proof=null,keep=false;
  try{
   const m=await resolveAccount({account,ipKey});if(!validMap(m))return denied();
   // Never use browser-supplied email/phone or provider identity. Provider resolves stored identity.
   proof=await verifyPassword({providerUserId:m.providerUserId,password,ipKey});password="";
   if(!bound(m,proof,1))return denied();
   const fresh=await resolveAccount({account,ipKey});if(!same(m,fresh))return denied();
   const expiresAt=Math.min(clock()+120000,proof.expiresAt);if(expiresAt<=clock())return denied();
   // Atomic trusted store verifies mapping/epoch again and binds proof to this pending admission.
   const p=await issuePending({staffId:m.staffId,providerUserId:m.providerUserId,providerSessionId:proof.providerSessionId,epoch:m.epoch,credentialVersion:m.credentialVersion,proofRef:proof.proofRef,ipKey,expiresAt});
   if(p?.ok!==true||!validRef(p.pending)||p.pending===proof.proofRef)return denied();
   keep=true;return {ok:true,stage:"mfa_required",pending:p.pending};
  }catch{return closed()}finally{password="";if(!keep)await clean(proof?.proofRef)}
 }
 async function finish({pending,code,ipKey}={}){
  if(!ready)return closed();
  if(!validRef(pending)||typeof code!=="string"||!/^\d{6}$/.test(code)||!validIp(ipKey))return denied();
  let p=null,v=null;
  try{
   // Atomic consume-once; adapter denies expired/revoked/policy-invalid admissions.
   p=await consumePending({pending,ipKey});
   if(p?.ok!==true||!validMap(p.mapping)||!validRef(p.proofRef)||!validId(p.providerSessionId)||!Number.isFinite(p.expiresAt)||p.expiresAt<=clock())return denied();
   const m=p.mapping;v=await verifyMfa({proofRef:p.proofRef,providerUserId:m.providerUserId,providerSessionId:p.providerSessionId,code,ipKey});code="";
   if(!bound(m,v,2)||v.providerSessionId!==p.providerSessionId||v.proofRef===pending)return denied();
   const fresh=await checkLive({staffId:m.staffId,providerUserId:m.providerUserId,providerSessionId:v.providerSessionId,ipKey});
   if(!same(m,fresh)||fresh.providerSessionId!==v.providerSessionId||fresh.aal!==2||fresh.providerActive!==true||p.expiresAt<=clock())return denied();
   const expiresAt=Math.min(clock()+1800000,v.expiresAt);if(expiresAt<=clock())return denied();
   // This atomic adapter must recheck provider/session/epoch/assignment policy, persist only a digest,
   // and issue a fresh opaque portal session, never a provider token or pending reference.
   const s=await issueSession({staffId:m.staffId,providerUserId:m.providerUserId,providerSessionId:v.providerSessionId,epoch:m.epoch,credentialVersion:m.credentialVersion,ipKey,expiresAt});
   if(s?.ok!==true||!validRef(s.staffSession)||[pending,p.proofRef,v.proofRef].includes(s.staffSession))return denied();
   return {ok:true,aal:2,staffSession:s.staffSession};
  }catch{return closed()}finally{code="";await clean(p?.proofRef);if(v?.proofRef!==p?.proofRef)await clean(v?.proofRef)}
 }
 return Object.freeze({begin,finish});
}
async function regressionProviderBoundary(){
 const tests=[],check=(n,v)=>{if(!v)throw Error("FAIL "+n);tests.push(n)};
 const staffId="10000000-0000-4000-8000-000000000001",providerUserId="10000000-0000-4000-8000-000000000002",providerSessionId="10000000-0000-4000-8000-000000000003",other="10000000-0000-4000-8000-000000000004";
 const ref=x=>"fixture_"+x.padEnd(40,"0"),proof1=ref("proof1"),proof2=ref("proof2"),pending=ref("pending"),session=ref("session");
 let m={realm:"staff",enabled:true,resetPending:false,isolated:true,staffId,providerUserId,epoch:1,credentialVersion:1},now=1000,passwordCalls=0,mfaCalls=0,issueCalls=0,stored=null,drop=[],passwordPatch={},mfaPatch={},livePatch={},pendingPatch={},sessionPatch={},race=false;
 const config={enabled:true,reviewedIsolation:true,approvedProvider:true,clock:()=>now,resolveAccount:async x=>x.account==="demo-agent"?{...m}:null,verifyPassword:async x=>{passwordCalls++;if(x.password!=="fixture-only")return null;const v={verified:true,realm:"staff",providerUserId,providerSessionId,aal:1,expiresAt:now+300000,proofRef:proof1,secret:"private",...passwordPatch};if(race)m={...m,epoch:m.epoch+1};return v},issuePending:async x=>{stored={...x};return {ok:true,pending,...pendingPatch}},consumePending:async x=>{if(x.pending!==pending||!stored)return null;const p=stored;stored=null;return {ok:true,mapping:{...m,epoch:p.epoch,credentialVersion:p.credentialVersion},proofRef:p.proofRef,providerSessionId:p.providerSessionId,expiresAt:p.expiresAt}},verifyMfa:async x=>{mfaCalls++;return x.code==="123456"?{verified:true,realm:"staff",providerUserId,providerSessionId,aal:2,expiresAt:now+3600000,proofRef:proof2,secret:"private",...mfaPatch}:null},checkLive:async()=>({...m,providerSessionId,aal:2,providerActive:true,...livePatch}),issueSession:async()=>{issueCalls++;return {ok:true,staffSession:session,...sessionPatch}},dropProof:async x=>{drop.push(x)}};
 const service=createStaffProviderBoundary(config),input={account:"demo-agent",password:"fixture-only",ipKey:"fixture-ip"},finish={pending,code:"123456",ipKey:"fixture-ip"},ok=x=>x.ok===true;
 check("default closed",(await createStaffProviderBoundary().begin(input)).error==="service_unavailable");
 check("isolation required",(await createStaffProviderBoundary({...config,reviewedIsolation:false}).begin(input)).error==="service_unavailable");
 check("provider approval required",(await createStaffProviderBoundary({...config,approvedProvider:false}).begin(input)).error==="service_unavailable");
 check("missing adapter closed",(await createStaffProviderBoundary({...config,consumePending:null}).begin(input)).error==="service_unavailable");
 check("unknown account denied before provider",!ok(await service.begin({...input,account:"unknown"}))&&passwordCalls===0);
 m.isolated=false;check("shared realm blocked before provider",!ok(await service.begin(input))&&passwordCalls===0);m.isolated=true;
 m.enabled=false;check("disabled blocked",!ok(await service.begin(input))&&passwordCalls===0);m.enabled=true;
 m.resetPending=true;check("reset pending blocked",!ok(await service.begin(input))&&passwordCalls===0);m.resetPending=false;
 check("password failure generic",!ok(await service.begin({...input,password:"wrong"})));
 passwordPatch={providerUserId:other};check("wrong provider identity denied",!ok(await service.begin(input))&&drop.includes(proof1));passwordPatch={};
 passwordPatch={aal:2};check("premature MFA claim denied",!ok(await service.begin(input)));passwordPatch={};
 passwordPatch={expiresAt:now};check("expired proof denied",!ok(await service.begin(input)));passwordPatch={};
 race=true;check("epoch change after password denied",!ok(await service.begin(input)));race=false;
 const begin=await service.begin(input);check("pending only",ok(begin)&&begin.stage==="mfa_required"&&begin.pending===pending&&!JSON.stringify(begin).includes("private")&&!JSON.stringify(begin).includes(proof1));
 check("pending bounded",stored.expiresAt===now+120000);
 check("MFA wrong code denied",!ok(await service.finish({...finish,code:"000000"})));
 check("consumed admission replay denied",!ok(await service.finish(finish)));
 await service.begin(input);now+=120001;check("expired pending blocked",!ok(await service.finish(finish)));now+=1;
 await service.begin(input);mfaPatch={providerSessionId:other};check("changed provider session blocked",!ok(await service.finish(finish)));mfaPatch={};
 await service.begin(input);mfaPatch={aal:1};check("low assurance blocked",!ok(await service.finish(finish)));mfaPatch={};
 await service.begin(input);livePatch={providerActive:false};check("revoked provider session blocked",!ok(await service.finish(finish)));livePatch={};
 await service.begin(input);m={...m,epoch:m.epoch+1};check("epoch revocation before MFA blocked",!ok(await service.finish(finish)));
 await service.begin(input);livePatch={realm:"member"};check("member realm blocked",!ok(await service.finish(finish)));livePatch={};
 check("no successful sessions yet",issueCalls===0);
 await service.begin(input);const done=await service.finish(finish);check("valid MFA yields opaque session",ok(done)&&done.aal===2&&done.staffSession===session&&!JSON.stringify(done).includes(proof2)&&!JSON.stringify(done).includes("private"));
 check("both proof references cleaned",drop.includes(proof1)&&drop.includes(proof2));
 await service.begin(input);sessionPatch={staffSession:pending};check("pending reused as session denied",!ok(await service.finish(finish)));sessionPatch={};
 pendingPatch={pending:proof1};check("provider proof cannot be browser cookie",!ok(await service.begin(input)));pendingPatch={};
 check("no secret fields in response",Object.keys(done).sort().join(",")==="aal,ok,staffSession");
 return {passed:tests.length,tests};
}
export {createStaffProviderBoundary,regressionProviderBoundary};
