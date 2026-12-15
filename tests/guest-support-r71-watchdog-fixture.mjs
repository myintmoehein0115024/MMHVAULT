// R71 offline supervision model. No real process, durable store, scheduler, DB, DDL or runtime activation.
// store.cas must eventually be backed by an independently available atomic persistent ledger.
// finish must be implemented by an independent operator using the R70 ordered teardown contract; never a worker callback.
// A fenced but unverified record after supervisor failure stays blocked for manual reconciliation.
const SCOPE=Object.freeze({"project":"ldivswlhtgmznzwhzsoi","role":"mmh_guest_fixture_r68","fixtureOnly":true});
export function createWatchdog({fixtureOnly=false,project,store,now,finish,readback}={}){
 if(fixtureOnly!==true||project!==SCOPE.project||![store?.read,store?.cas,now,finish,readback].every(x=>typeof x==="function"))throw Error("fixture_closed");
 const valid=x=>x&&x.project===SCOPE.project&&x.role===SCOPE.role&&x.fixtureOnly===true&&typeof x.runId==="string"&&/^[a-z0-9-]{8,64}$/.test(x.runId)&&Number.isSafeInteger(x.version)&&Number.isSafeInteger(x.deadline)&&Number.isSafeInteger(x.startedAt)&&x.deadline>x.startedAt&&x.deadline-x.startedAt<=3600000&&Number.isSafeInteger(x.heartbeatAt)&&x.heartbeatAt>=x.startedAt&&x.heartbeatAt<x.deadline&&Number.isSafeInteger(x.heartbeatMs)&&x.heartbeatMs>=1&&x.heartbeatMs<=30000&&["open","fenced","verified","blocked"].includes(x.state);
 function inspect(){const r=store.read();if(!valid(r))throw Error("ledger_invalid");return r}
 function reason(r,t){if(!Number.isSafeInteger(t)||t<r.heartbeatAt)return "clock_invalid";if(t>=r.deadline)return "deadline";if(t-r.heartbeatAt>=r.heartbeatMs)return "heartbeat_expired";return null}
 function put(r,patch){return store.cas(r.version,{...r,...patch,version:r.version+1})===true}
 function permit(runId){const r=inspect();return r.runId===runId&&r.state==="open"&&!reason(r,now())}
 function heartbeat(runId){const r=inspect(),t=now();if(r.runId!==runId||r.state!=="open"||reason(r,t))return false;return put(r,{heartbeatAt:t})}
 async function poll(){
  let r=inspect();if(r.state!=="open")return {state:r.state,reason:r.reason||null};
  const why=reason(r,now());if(!why)return {state:"open"};
  if(!put(r,{state:"fenced",reason:why}))return {state:"contended"};
  r=inspect();if(r.state!=="fenced"||r.reason!==why)throw Error("ledger_invalid");
  const identity=Object.freeze({...SCOPE,runId:r.runId,deadline:r.deadline});
  let ok=false;
  try{
   const a=await finish(identity);
   if(a?.ok===true){
    const b=await readback(identity);
    ok=b?.runId===r.runId&&b.candidateAbsent===true&&b.backendSessions===0&&b.poolerSessions===0&&b.fixturesAbsent===true&&b.secretsAbsent===true&&b.originalAclUnchanged===true&&b.existingRolesNoLogin===true;
   }
  }catch{}
  if(!put(r,{state:ok?"verified":"blocked"}))return {state:"contended"};
  return {state:ok?"verified":"blocked",reason:why};
 }
 return Object.freeze({permit,heartbeat,poll});
}
export function reviewPublic({inventoryCurrent,publicTemp,effectiveTemp,otherUnexpectedGrants}={}){
 // The fixture never authorizes shared ACL changes or residual privilege waivers.
 if(inventoryCurrent!==true||publicTemp!==false||effectiveTemp!==false||otherUnexpectedGrants!==false)return Object.freeze({ok:false,reason:"public_isolation_unfulfilled"});
 return Object.freeze({ok:true,reason:"fixture_gate_only"});
}
export async function runWatchdogFixtures(){
 let checks=0;const ck=(v,m)=>{if(!v)throw Error(m);checks++};
 function rig(){
  let time=1000,rec={...SCOPE,runId:"fixture-0001",version:0,state:"open",startedAt:1000,deadline:2000,heartbeatAt:1000,heartbeatMs:250},calls=0,reads=0,bad=false,pool=0,throwing=false;
  const store={read:()=>({...rec}),cas:(version,next)=>{if(version!==rec.version)return false;rec={...next};return true}};
  const cfg={fixtureOnly:true,project:SCOPE.project,store,now:()=>time,finish:async id=>{ck(id.runId==="fixture-0001"&&id.deadline===2000&&id.project===SCOPE.project,"exact scope");calls++;if(throwing)throw Error("mock failure");return {ok:!bad}},readback:async id=>{reads++;return {runId:id.runId,candidateAbsent:true,backendSessions:0,poolerSessions:pool,fixturesAbsent:true,secretsAbsent:true,originalAclUnchanged:true,existingRolesNoLogin:true}}};
  return {cfg,tick:n=>time+=n,patch:p=>rec={...rec,...p},get rec(){return rec},get calls(){return calls},get reads(){return reads},bad:()=>bad=true,pool:()=>pool=1,throwing:()=>throwing=true};
 }
 const q=rig();let w=createWatchdog(q.cfg);ck(w.permit("fixture-0001"),"initial permit");ck(!w.permit("other"),"wrong run");ck((await w.poll()).state==="open","healthy poll");q.tick(200);ck(w.heartbeat("fixture-0001"),"heartbeat");ck(q.rec.deadline===2000,"fixed deadline");q.tick(250);ck(!w.permit("fixture-0001"),"expired heartbeat");ck(!w.heartbeat("fixture-0001"),"no resurrection");w=createWatchdog(q.cfg);ck((await w.poll()).state==="verified","replacement supervisor observes abandoned worker");ck(q.calls===1&&q.reads===1,"independent teardown");ck(!w.permit("fixture-0001"),"permanent fence");await w.poll();ck(q.calls===1,"no duplicate teardown");
 const idle=rig();idle.patch({heartbeatMs:2000});idle.tick(1000);const i=createWatchdog(idle.cfg);ck(!i.permit("fixture-0001"),"idle deadline");ck((await i.poll()).reason==="deadline"&&idle.rec.state==="verified","idle expiry independent of request");
 const c=rig();c.tick(-1);ck((await createWatchdog(c.cfg).poll()).reason==="clock_invalid","clock rollback");
 const f=rig();f.bad();f.tick(250);ck((await createWatchdog(f.cfg).poll()).state==="blocked","cleanup failure");ck(f.reads===0,"no false verification");ck(!createWatchdog(f.cfg).permit("fixture-0001"),"failed cleanup stays closed");
 const p=rig();p.pool();p.tick(250);ck((await createWatchdog(p.cfg).poll()).state==="blocked","pooler residual blocks");
 const x=rig();x.throwing();x.tick(250);ck((await createWatchdog(x.cfg).poll()).state==="blocked","exception blocks");
 const z=rig();z.patch({state:"fenced",reason:"heartbeat_expired"});ck((await createWatchdog(z.cfg).poll()).state==="fenced","interrupted supervisor requires manual reconciliation");ck(z.calls===0&&!createWatchdog(z.cfg).permit("fixture-0001"),"no duplicate unknown cleanup");
 const k=rig();k.tick(250);const pair=await Promise.all([createWatchdog(k.cfg).poll(),createWatchdog(k.cfg).poll()]);ck(k.calls===1&&pair.some(r=>r.state==="verified"),"concurrent supervisor claims once");
 const invalid=rig();invalid.patch({deadline:99999999});try{createWatchdog(invalid.cfg).permit("fixture-0001");throw Error("unexpected")}catch(e){ck(e.message==="ledger_invalid","invalid ledger blocks")}
 for(const patch of [{fixtureOnly:false},{project:"production"}]){try{createWatchdog({...q.cfg,...patch});throw Error("unexpected")}catch(e){ck(e.message==="fixture_closed","closed scope")}}
 const good={inventoryCurrent:true,publicTemp:false,effectiveTemp:false,otherUnexpectedGrants:false};ck(reviewPublic(good).ok,"synthetic strict isolation");for(const patch of [{inventoryCurrent:false},{publicTemp:true},{effectiveTemp:true},{otherUnexpectedGrants:true}])ck(!reviewPublic({...good,...patch}).ok,"residual privilege blocks");ck(!reviewPublic().ok,"missing evidence blocks");
 return {checks,fixtureOnly:true,actualProcessExit:false,actualDurableStore:false,actualDatabase:false,actualScheduler:false,network:false};
}
