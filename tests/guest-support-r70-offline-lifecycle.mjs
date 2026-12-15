// R70: offline lifecycle wrapper for R68. No runtime integration, driver, credentials, DDL or real cleanup.
// Injected inspect/execute/supervisor are mock capabilities, not proof of a real privilege boundary.
// Real independent supervision must survive process exit; this fixture does not provide it.
const SCOPE=Object.freeze({"project":"ldivswlhtgmznzwhzsoi","role":"mmh_guest_fixture_r68","fixtureOnly":true});
const STEPS=Object.freeze(["disableCandidate","revokeExactGrants","terminateCandidateSessions","verifySessionsGone","removeExactFixtures","removeCandidateAndSecrets"]);
const FLAGS=Object.freeze(["endpointVerified","tlsVerified","exactFunctions","noDirectRelations","noOutsideFunctions","noTemp","noSchemaCreate","noDatabaseCreate","noSequenceGrants","noOwnership","noGrantOptions","noMemberships","fixedSearchPath","noUnexpectedCrossDatabaseConnect","publicInventoryCurrent","independentCleanupReady"]);
export function createLifecycle({fixtureOnly=false,project,now,arm,inspect,execute,supervisor,durationMs,operationMs=5000,cleanupMs=5000}={}){
 if(fixtureOnly!==true||project!==SCOPE.project||![now,arm,inspect,execute].every(x=>typeof x==="function")||!supervisor||!STEPS.every(k=>typeof supervisor[k]==="function")||typeof supervisor.readback!=="function"||!Number.isSafeInteger(durationMs)||durationMs<1||durationMs>3600000||!Number.isSafeInteger(operationMs)||operationMs<1||operationMs>5000||!Number.isSafeInteger(cleanupMs)||cleanupMs<1||cleanupMs>5000)throw Error("fixture_closed");
 const start=now(),deadline=start+durationMs;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(deadline))throw Error("invalid_clock");
 let last=start,state="ready",pending=null,cleanupPromise=null,finalReport=null;
 function remaining(){const n=now();if(!Number.isSafeInteger(n)||n<last)throw Error("clock_invalid");last=n;if(n>=deadline)throw Error("deadline");return deadline-n}
 function bounded(fn,ms,token){
  let cancelTimer;
  const timeout=new Promise((_,reject)=>{cancelTimer=arm(ms,()=>{token.cancelled=true;reject(Error("timeout"))})});
  const work=Promise.resolve().then(()=>{if(token.cancelled)throw Error("cancelled");return fn(token)});
  return Promise.race([work,timeout]).finally(()=>{if(typeof cancelTimer==="function")cancelTimer()});
 }
 async function finish(reason="finished"){
  if(cleanupPromise)return cleanupPromise;
  state="closed";if(pending)pending.cancelled=true;
  cleanupPromise=(async()=>{
   const errors=[];
   // Independent capability, never reuse the guest connection. Stop deletion if session absence is unverified.
   for(const key of STEPS){
    if(["removeExactFixtures","removeCandidateAndSecrets"].includes(key)&&errors.length)break;
    try{const result=await bounded(t=>supervisor[key](SCOPE,t),cleanupMs,{cancelled:false});if(result!==true)throw Error("unconfirmed")}
    catch{errors.push(key)}
   }
   try{const r=await bounded(t=>supervisor.readback(SCOPE,t),cleanupMs,{cancelled:false});if(!r||r.candidateAbsent!==true||r.backendSessions!==0||r.poolerSessions!==0||r.fixturesAbsent!==true||r.secretsAbsent!==true||r.originalAclUnchanged!==true||r.existingRolesNoLogin!==true)throw Error("unconfirmed")}
   catch{errors.push("readback")}
   finalReport=Object.freeze({ok:errors.length===0,reason,errors:Object.freeze(errors.slice())});return finalReport;
  })();
  return cleanupPromise;
 }
 async function run(sql,args=[]){
  if(state!=="ready")throw Error("fixture_closed");
  if(pending)throw Error("busy");
  const token={cancelled:false};pending=token;
  try{
   const budget=Math.min(operationMs,remaining());
   const report=await bounded(t=>inspect(SCOPE,t),budget,token);
   if(token.cancelled||state!=="ready")throw Error("cancelled");
   if(!report||!FLAGS.every(k=>report[k]===true)||!Number.isSafeInteger(report.roleExpiresAt)||report.roleExpiresAt>deadline||report.roleExpiresAt<=now())throw Error("preflight_denied");
   const left=Math.min(operationMs,remaining(),report.roleExpiresAt-now());
   if(left<=0)throw Error("deadline");
   // execute is the injected R68 restricted query, not a general SQL driver.
   const result=await bounded(t=>execute(sql,args,t),left,token);
   if(token.cancelled||state!=="ready")throw Error("cancelled");
   remaining();if(now()>=report.roleExpiresAt)throw Error("deadline");
   return result;
  }catch(e){token.cancelled=true;await finish(e?.message==="preflight_denied"?"preflight_denied":"operation_failed");throw Error(e?.message==="preflight_denied"?"preflight_denied":"operation_failed")}
  finally{if(pending===token)pending=null}
 }
 return Object.freeze({run,finish,deadline,status:()=>({state,cleanup:finalReport})});
}
export async function runLifecycleFixtures(){
 let checks=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);checks++};
 const deny=async(fn,code)=>{let got;try{await fn()}catch(e){got=e.message}ck(got===code,"expected "+code+" got "+got)};
 function rig(){
  let time=1000,seq=0,alarms=new Map(),calls=[],exec=0,active=0,resolveWork,meta=Object.fromEntries(FLAGS.map(k=>[k,true])),badStep="",badRead="",hang=false,fail=false;
  const good={candidateAbsent:true,backendSessions:0,poolerSessions:0,fixturesAbsent:true,secretsAbsent:true,originalAclUnchanged:true,existingRolesNoLogin:true};
  const arm=(ms,cb)=>{const k=++seq;alarms.set(k,{at:time+ms,cb});return()=>alarms.delete(k)};
  const tick=n=>{time+=n;for(const [id,a] of [...alarms])if(a.at<=time){alarms.delete(id);a.cb()}};
  const supervisor=Object.fromEntries(STEPS.map(k=>[k,async(s)=>{ck(s===SCOPE,"cleanup scope");calls.push(k);if(k==="terminateCandidateSessions"&&badStep!==k)active=0;return k!==badStep}]));
  supervisor.readback=async(s)=>{ck(s===SCOPE,"readback scope");calls.push("readback");return {...good,backendSessions:active,...(badRead?{[badRead]:badRead==="poolerSessions"?1:false}:{})}};
  const cfg={fixtureOnly:true,project:SCOPE.project,now:()=>time,arm,inspect:async()=>({...meta,roleExpiresAt:2000}),execute:async(sql,args,t)=>{exec++;if(fail)throw Error("fixture_failure");if(hang){active++;return new Promise(resolve=>{resolveWork=()=>{resolve({late:true,cancelled:t.cancelled})}})}return {rows:[{ok:true}]}},supervisor,durationMs:1000,operationMs:100,cleanupMs:100};
  return {cfg,tick,calls,get exec(){return exec},get active(){return active},get alarms(){return alarms.size},setMeta:p=>{meta={...meta,...p}},setBadStep:k=>{badStep=k},setBadRead:k=>{badRead=k},hang:()=>{hang=true},fail:()=>{fail=true},late:()=>resolveWork?.()};
 }
 const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};
 const q=rig();try{createLifecycle({...q.cfg,fixtureOnly:false});throw Error("unexpected")}catch(e){ck(e.message==="fixture_closed","default closed")}
 try{createLifecycle({...q.cfg,project:"production"});throw Error("unexpected")}catch(e){ck(e.message==="fixture_closed","production blocked")}
 try{createLifecycle({...q.cfg,durationMs:3600001});throw Error("unexpected")}catch(e){ck(e.message==="fixture_closed","max lifetime")}
 const life=createLifecycle(q.cfg);ck(life.deadline===2000,"absolute deadline");
 ck((await life.run("fixture",[])).rows[0].ok,"normal execution");q.tick(900);ck((await life.run("fixture",[])).rows[0].ok,"reconnect before fixed deadline");ck(life.deadline===2000,"no extension");q.tick(100);
 await deny(()=>life.run("fixture",[]),"operation_failed");ck(q.exec===2,"no expired operation");ck(life.status().cleanup.ok,"expired cleanup confirmed");ck(q.calls.join(",")===[...STEPS,"readback"].join(","),"ordered cleanup");await life.finish();ck(q.calls.length===7,"idempotent cleanup");
 for(const k of FLAGS){const r=rig();r.setMeta({[k]:false});const l=createLifecycle(r.cfg);await deny(()=>l.run("fixture",[]),"preflight_denied");ck(r.exec===0,"privilege denied "+k)}
 const r=rig();r.cfg.inspect=async()=>({...Object.fromEntries(FLAGS.map(k=>[k,true])),roleExpiresAt:2001});const l=createLifecycle(r.cfg);await deny(()=>l.run("fixture",[]),"preflight_denied");ck(r.exec===0,"extended role rejected");
 const h=rig();h.hang();const hl=createLifecycle(h.cfg);const run=hl.run("fixture",[]);const observed=run.catch(e=>e.message);await flush();ck(h.active===1,"pending operation");h.tick(100);ck(await observed==="operation_failed","timeout");ck(h.active===0&&hl.status().cleanup.ok,"independent terminate");h.late();await flush();ck(hl.status().state==="closed","late completion closed");ck(h.alarms===0,"timers released");
 const f=rig();f.fail();const fl=createLifecycle(f.cfg);await deny(()=>fl.run("fixture",[]),"operation_failed");ck(fl.status().cleanup.ok,"exception cleanup");
 const b=rig();b.setBadStep("terminateCandidateSessions");const bl=createLifecycle(b.cfg);const br=await bl.finish();ck(!br.ok&&br.errors.includes("terminateCandidateSessions"),"termination failure blocks");ck(!b.calls.includes("removeExactFixtures"),"no deletion on failed termination");
 const p=rig();p.setBadRead("poolerSessions");const pl=createLifecycle(p.cfg);ck(!(await pl.finish()).ok,"pooler readback blocks");
 const m=rig();const ml=createLifecycle(m.cfg);m.tick(-1);await deny(()=>ml.run("fixture",[]),"operation_failed");ck(m.exec===0,"clock rollback blocks");
 const a=rig();a.hang();const al=createLifecycle(a.cfg);const inFlight=al.run("fixture",[]).catch(e=>e.message);await flush();await deny(()=>al.run("fixture",[]),"busy");await al.finish();a.late();ck(await inFlight==="operation_failed","manual close rejects late result");
 return {checks,fixtureOnly:true,actualDatabase:false,actualPooler:false,actualMfa:false,network:false};
}
