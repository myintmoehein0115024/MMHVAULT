// V0126 review-only integration of V098 and V0124. No live host or endpoint configured.
import {projectPublicationHistory} from './publication-history-view-v0124.mjs';
// V098 review-only native Admin connection; no live endpoints, credentials or storage configured.
// Host must supply real verified session, stable actor-bound journal and scoped server transports.
export async function createNativeNoticeConnection({enabled=false,scope,readVerifiedSession,isHostCurrent,subscribeInvalidation,createDurablePublicationClient,policy,journal,transport,readDirectoryFromServer,readHistoryFromServer,newId,now,makeAbortController=()=>new AbortController(),schedule=(fn,ms)=>setTimeout(fn,ms),unschedule=id=>clearTimeout(id)}={}){
 const closed=Object.freeze({enabled:false});
 if(enabled!==true)return closed;
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const exact=(x,ks)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
 const goodTime=x=>Number.isSafeInteger(x)&&x>=0;
 if(!exact(scope,['mode','actorId','expires'])||scope.mode!=='isolated-staging-review'||!uuid(scope.actorId)||!goodTime(scope.expires)||![readVerifiedSession,isHostCurrent,subscribeInvalidation,createDurablePublicationClient,policy?.normalize,journal?.runExclusive,transport,readDirectoryFromServer,readHistoryFromServer,newId,now,makeAbortController,schedule,unschedule].every(f=>typeof f==='function'))throw Error('Trusted staging host dependencies required');
 const actorId=scope.actorId,expires=scope.expires,fail=()=>Error('Notification connection unavailable');
 if(!goodTime(now())||expires<=now()||expires-now()>48*3600)return closed;
 let locked=false,epoch=0,identity=null,client=null,unsubscribe=null,readBusy=false,readAbort=null;
 function isCurrent(){try{return !locked&&goodTime(now())&&now()<expires&&isHostCurrent(actorId)===true}catch{return false}}
 function lock(){if(locked)return;locked=true;epoch++;readAbort?.abort();client?.lock();try{unsubscribe?.()}catch{}}
 const active=t=>{if(t!==epoch||!isCurrent()){lock();throw fail()}};
 async function readSession(){
  const t=epoch;active(t);
  let s;try{s=await readVerifiedSession()}catch{lock();throw fail()}
  active(t);
  if(!exact(s,['actorId','sessionId','accessToken'])||s.actorId!==actorId||!uuid(s.sessionId)||typeof s.accessToken!=='string'||s.accessToken.length>8185||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s.accessToken)||(identity!==null&&s.sessionId!==identity)){lock();throw fail()}
  identity=s.sessionId;return Object.freeze({...s})
 }
 try{const unsub=subscribeInvalidation(lock);if(typeof unsub!=='function'){lock();return closed}unsubscribe=unsub;if(locked){unsubscribe();return closed}await readSession();client=createDurablePublicationClient({actorId,readSession,transport,journal});if(![client?.request,client?.lock,client?.state].every(f=>typeof f==='function'))throw fail();active(epoch)}catch{lock();return closed}
 async function read(kind,input){
  if(readBusy||!isCurrent())throw fail();
  readBusy=true;const t=epoch;let ctrl,timer;
  try{ctrl=makeAbortController();readAbort=ctrl;
   const work=async()=>{const s=await readSession();active(t);
    const result=await (kind==='directory'?readDirectoryFromServer:readHistoryFromServer)(Object.freeze({...input}),s,ctrl.signal);
    if(ctrl.signal.aborted)throw fail();active(t);await readSession();active(t);if(ctrl.signal.aborted)throw fail();return result};
   return await Promise.race([work(),new Promise((_,reject)=>{timer=schedule(()=>{ctrl.abort();reject(fail())},10000)})])
  }finally{if(timer!==undefined)unschedule(timer);readBusy=false;if(readAbort===ctrl)readAbort=null}
 }
 async function readDirectory(){
  const d=await read('directory',{limit:100});
  if(!exact(d,['complete','rows'])||d.complete!==true||!Array.isArray(d.rows)||d.rows.length<1||d.rows.length>100||d.rows.some(x=>!exact(x,['id','label'])||!uuid(x.id)||typeof x.label!=='string'||!x.label.trim()||[...x.label].length>80)||new Set(d.rows.map(x=>x.id)).size!==d.rows.length)throw fail();
  return d.rows.map(x=>({...x}))
 }
 async function readHistory(input){
  if(!exact(input,['limit'])||!Number.isInteger(input.limit)||input.limit<1||input.limit>20)throw fail();
  const t=epoch;
  const h=projectPublicationHistory(await read('history',input),input.limit);
  active(t);
  if(h.state==='unavailable')throw fail();
  return {state:'available',records:h.records,more:h.more};
 }
 // Informational only: neither absence nor terminal history authorizes retry or acknowledgement.
 async function inspectHistory(input){
  if(!exact(input,['publicationId'])||!uuid(input.publicationId))throw fail();
  const id=input.publicationId,t=epoch;
  try{
   const page=await readHistory({limit:20});active(t);
   const record=page.records.find(x=>x.publicationId===id);
   return record?{state:'terminal_record',record:{...record},more:page.more,mayRetry:false,mayAcknowledge:false}
     :{state:'not_in_page',more:page.more,mayRetry:false,mayAcknowledge:false};
  }catch{return {state:'unavailable',mayRetry:false,mayAcknowledge:false}}
 }
 return Object.freeze({enabled:true,client:Object.freeze({async request(q){if(!isCurrent()){lock();throw fail()}const t=epoch;await readSession();const result=await client.request(q);active(t);await readSession();active(t);return result},state:()=>client.state(),lock}),readDirectory,readHistory,inspectHistory,isCurrent,now,newId(){if(!isCurrent())throw fail();const id=newId();if(!uuid(id))throw fail();return id},normalize(draft){if(!isCurrent())throw fail();return policy.normalize(draft)},dispose:lock})
}
