// Server-only login composition for the unified staff fixture.
// Real runtime adapters, MFA factor enrollment and trusted ingress/rate limits remain required.
const opaque=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&'AEIMQUYcgkosw048'.includes(x[42]);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const validIp=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const staffOk=x=>x?.enabled===true&&x.resetPending===false&&uuid(x.id)&&Number.isInteger(x.epoch)&&x.epoch>0&&Number.isInteger(x.revision)&&x.revision>0;
function createUnifiedStaffAuth({enabled=false,fixtureOnly=false,reviewedIsolation=false,approvedMfa=false,store,credentialWorker,verifyMfa,randomToken,randomUuid,rateLimit}={}){
 const ready=enabled===true&&fixtureOnly===true&&reviewedIsolation===true&&approvedMfa===true&&['resolveAccount','issuePending','claimPending','finishPending','sessionOk','revokeTokens'].every(k=>typeof store?.[k]==='function')&&[credentialWorker,verifyMfa,randomToken,randomUuid,rateLimit].every(x=>typeof x==='function');
 const deny=()=>({ok:false,error:'access_denied'}),closed=()=>({ok:false,error:'service_unavailable'});
 async function reserve(x){if(!ready||!validIp(x?.ipKey))return false;try{return await rateLimit(x)===true}catch{return false}}
 async function beginPassword({account,password,ipKey,priorPending,priorSession}={}){
  if(!ready)return closed();
  if(typeof account!=='string'||!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(account)||typeof password!=='string'||!password||password.length>256||!validIp(ipKey))return deny();
  try{
   const a=await store.resolveAccount({account,ipKey});if(!staffOk(a))return deny();
   const u=randomUuid();if(!uuid(u))return closed();const permit='permit-'+u;
   const p=await credentialWorker({operation:'verify',subject:a.id,actor:a.id,epoch:a.epoch,revision:a.revision,permit,password});password='';
   if(p?.ok!==true||p.stage!=='password_verified_only')return deny();
   // Revoke preexisting browser credentials before issuing a new admission.
   if((opaque(priorPending)||opaque(priorSession))&&await store.revokeTokens({pending:opaque(priorPending)?priorPending:null,session:opaque(priorSession)?priorSession:null})!==true)return closed();
   const pending=randomToken();if(!opaque(pending)||pending===priorPending||pending===priorSession)return closed();
   // Store must atomically consume the completed verify permit and check current state/IP.
   if(await store.issuePending({staffId:a.id,permit,ipKey,pending})!==true)return deny();
   return {ok:true,stage:'mfa_required',pending};
  }catch{return closed()}finally{password=''}
 }
 async function completeMfa({pending,code,ipKey}={}){
  if(!ready)return closed();
  if(!opaque(pending)||typeof code!=='string'||!/^\d{6}$/.test(code)||!validIp(ipKey))return deny();
  try{
   const claim=randomUuid();if(!uuid(claim))return closed();
   // Claim must independently commit before the actual verifier runs.
   const a=await store.claimPending({pending,ipKey,claim});if(!uuid(a?.staffId)||a.claim!==claim)return deny();
   let verified=false;
   try{
    // Only a server-owned, enrolled staff factor may validate; never use a browser claim.
    const v=await verifyMfa({staffId:a.staffId,claim,code,ipKey});
    verified=v?.verified===true&&v.staffId===a.staffId&&v.claim===claim&&v.aal===2;
   }catch{}finally{code=''}
   const session=verified?randomToken():null;
   const valid=verified&&opaque(session)&&session!==pending;
   const done=await store.finishPending({pending,ipKey,claim,verified:valid,session:valid?session:null});
   if(!valid||done!==true)return deny();
   return {ok:true,aal:2,staffSession:session};
  }catch{return closed()}finally{code=''}
 }
 async function checkSession({session,ipKey}={}){
  if(!ready||!opaque(session)||!validIp(ipKey))return deny();
  try{return await store.sessionOk({session,ipKey})===true?{ok:true,aal:2,realm:'staff'}:deny()}catch{return closed()}
 }
 async function revokeSession({pending,session}={}){
  if(!ready)return false;
  try{return await store.revokeTokens({pending:opaque(pending)?pending:null,session:opaque(session)?session:null})===true}catch{return false}
 }
 return Object.freeze({reserve,beginPassword,completeMfa,checkSession,revokeSession});
}
async function regressionUnifiedAuth(){
 const checks=[],check=(n,v)=>{if(!v)throw Error(n);checks.push(n)};
 const staffId='00000000-0000-4000-8000-000000000001',claim='00000000-0000-4000-8000-000000000002',pending='A'.repeat(43),session='E'.repeat(43),old='I'.repeat(43),ipKey='192.0.2.10';
 let mode='ok',state='none',live=false,verifications=0,workerCalls=0,seq=0,revocations=0,finishCalls=0;
 const store={resolveAccount:async()=>({id:staffId,epoch:1,revision:1,enabled:mode!=='disabled',resetPending:false}),
 issuePending:async()=>{if(mode==='stale')return false;state='pending';return true},
 claimPending:async x=>{if(state!=='pending'||x.pending!==pending)return null;state='claimed';return {staffId,claim:x.claim}},
 finishPending:async x=>{finishCalls++;if(state!=='claimed')return false;state='finished';live=x.verified&&mode!=='revoked';return live},
 sessionOk:async()=>live,revokeTokens:async()=>{revocations++;live=false;return true}};
 const make=(o={})=>createUnifiedStaffAuth({enabled:true,fixtureOnly:true,reviewedIsolation:true,approvedMfa:true,store,credentialWorker:async()=>{workerCalls++;return {ok:true,stage:mode==='wrongStage'?'credential_saved_disabled':'password_verified_only'}},verifyMfa:async()=>{verifications++;if(mode==='mfaError')throw Error('unavailable');return {verified:mode!=='badMfa',staffId:mode==='wrongIdentity'?claim:staffId,claim,aal:2}},randomToken:()=>seq++%2===0?pending:session,randomUuid:()=>claim,rateLimit:async()=>true,...o});
 const login={account:'demo-agent',password:'fixture-only',ipKey,priorSession:old},mfa={pending,code:'123456',ipKey};
 check('default closed',!(await createUnifiedStaffAuth().beginPassword(login)).ok&&workerCalls===0);
 check('provider approval required',!(await make({approvedMfa:false}).beginPassword(login)).ok);
 const a=make();mode='disabled';check('disabled before KDF',!(await a.beginPassword(login)).ok&&workerCalls===0);
 mode='wrongStage';check('derive result not login',!(await a.beginPassword(login)).ok&&state==='none');
 mode='stale';check('stale permit denied',!(await a.beginPassword(login)).ok&&state==='none');seq=0;mode='ok';
 const p=await a.beginPassword(login);check('password only pending',p.ok&&p.pending===pending&&!p.staffSession&&!live);
 check('old browser token revoked',revocations===2);
 check('MFA admission cannot be used as session',!(await a.checkSession({session:pending,ipKey})).ok);
 const m=await a.completeMfa(mfa);check('verified MFA yields session',m.ok&&m.staffSession===session&&live);
 check('pending replay no verifier',!(await a.completeMfa(mfa)).ok&&verifications===1);
 check('status', (await a.checkSession({session,ipKey})).realm==='staff');
 check('logout',await a.revokeSession({session})&&!(await a.checkSession({session,ipKey})).ok);
 for(const v of ['badMfa','wrongIdentity','mfaError','revoked']){mode='ok';seq=0;await a.beginPassword(login);mode=v;const before=finishCalls;check(v,!(await a.completeMfa(mfa)).ok&&finishCalls===before+1&&!live);mode='ok'}
 check('rate limit fail closed',!await make({rateLimit:async()=>false}).reserve({ipKey}));
 return {passed:checks.length,checks};
}
export {createUnifiedStaffAuth,regressionUnifiedAuth};
