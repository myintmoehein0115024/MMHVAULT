/* Isolated preview composition. No SDK, DOM, production import or credentials.
 * Real browser and network acceptance still required. */
import {readNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {createM004RpcReadPort} from './mmhvault-nested-staging-rpc-read-m004.mjs';
import {createM004RpcSavePort} from './mmhvault-nested-staging-rpc-save-m004.mjs';
import {createM004DurableRecovery} from './mmhvault-nested-durable-recovery-m004.mjs';
import {createM004RecoveryStore} from './mmhvault-nested-recovery-store-m004.mjs';
export function createM004IntegratedPreview({enabled=false,expectedProject,runtimeProject,runId,scope,rpc,indexedDB}={}){
 const off=()=>({status:"closed"});
 if(!enabled)return Object.freeze({enabled:false,refresh:async()=>off(),save:async()=>off(),recover:async()=>off(),view:()=>null,reset(){},dispose(){}});
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 if(typeof expectedProject!=="string"||!/^[a-z0-9]{20}$/.test(expectedProject)||runtimeProject!==expectedProject||!uuid(runId)||typeof scope!=="function"||typeof rpc!=="function")throw Error("Isolated staging configuration required");
 const read=createM004RpcReadPort({enabled:true,expectedProject,runtimeProject,scope,rpc});
 const write=createM004RpcSavePort({enabled:true,expectedProject,runtimeProject,scope,rpc});
 const store=createM004RecoveryStore({enabled:true,indexedDB});
 const journal=createM004DurableRecovery({enabled:true,project:expectedProject,runId,scope,read,write,store});
 const clone=x=>JSON.parse(JSON.stringify(x));
 let key=null,epoch=0,busy=false,disposed=false,cfg=null,pending=null;
 const identity=()=>{if(disposed)return null;const s=scope();return s?.project===expectedProject&&s?.isolatedPreview===true&&s?.aal==="aal2"&&uuid(s.userId)&&uuid(s.sessionId)?{key:s.userId+":"+s.sessionId,owner:"synthetic-"+s.userId}:null};
 function clear(){epoch++;cfg=null;pending=null;journal.reset()}
 function current(){const s=identity();if((s?.key??null)!==key){clear();key=s?.key??null}return s}
 function same(s,e){return current()?.key===s.key&&epoch===e}
 async function run(fn){const s=current(),e=epoch;if(!s)return {status:"forbidden"};if(busy)return {status:"busy"};busy=true;try{return await fn(s,e)}catch{if(!same(s,e))return {status:"session-changed"};cfg=null;return {status:"unavailable"}}finally{busy=false}}
 function applyJournal(x){pending=x?.pending?.operationId??null}
 return Object.freeze({
  enabled:true,
  view:()=>{const s=current();return s?{config:cfg?clone(cfg):null,pending,busy}:null},
  reset:()=>{clear();key=null},
  dispose:()=>{disposed=true;clear();key=null;store.close()},
  refresh:()=>run(async(s,e)=>{
   cfg=null;
   const before=await journal.pending();if(!same(s,e))return {status:"session-changed"};
   if(!["ok","receipt-required"].includes(before.status))return {status:before.status};
   applyJournal(before);if(pending)return {status:"receipt-required",operationId:pending};
   const r=await read.snapshot();if(!same(s,e))return {status:"session-changed"};
   if(r.status!=="ok")return {status:r.status};
   const after=await journal.pending();if(!same(s,e))return {status:"session-changed"};
   if(!["ok","receipt-required"].includes(after.status))return {status:after.status};
   applyJournal(after);if(pending)return {status:"receipt-required",operationId:pending};
   let next;try{next=readNestedConfig({...r.config,revision:Number(r.config.revision)},s.owner)}catch{return {status:"unverified"}}
   if(next.links.length!==0||next.revision<Number(after.floor)||next.revision<Number(before.floor))return {status:"stale-snapshot"};
   cfg=next;return {status:"ok",revision:next.revision};
  }),
  save:({operationId,ids,action}={})=>run(async(s,e)=>{
   if(!cfg)return {status:pending?"receipt-required":"refresh-required",...(pending?{operationId:pending}:{})};
   if(!uuid(operationId))return {status:"invalid"};
   const expectedRevision=String(cfg.revision);
   const r=await journal.save({operationId,expectedRevision,ids,action});if(!same(s,e))return {status:"session-changed"};
   // A save may have succeeded even if the local journal cannot be read.
   cfg=null;
   const x=await journal.pending();if(!same(s,e))return {status:"session-changed"};
   if(["ok","receipt-required"].includes(x.status))applyJournal(x);
   else return {status:x.status};
   return r;
  }),
  recover:()=>run(async(s,e)=>{
   cfg=null;
   const r=await journal.recover();if(!same(s,e))return {status:"session-changed"};
   const x=await journal.pending();if(!same(s,e))return {status:"session-changed"};
   if(!["ok","receipt-required"].includes(x.status))return {status:x.status};
   applyJournal(x);return r;
  })
 });
}
