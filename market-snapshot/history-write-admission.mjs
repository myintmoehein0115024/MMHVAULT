// Disabled-by-default durable history mutation admission; no resource creation or deployment.
import {planHistoryWriteBudget} from './history-write-budget.mjs';
const DAY=86400000,KEY='crypto-history-write-budget-v1';
const int=n=>Number.isSafeInteger(n)&&n>=0;
export function createBudgetedHistoryStore({historyStore,ledger,policy={},clock=Date.now}={}){
 const plan=planHistoryWriteBudget(policy);
 const enabled=!!plan&&policy.costBoundsVerified===true&&policy.dedicatedLedgerVerified===true&&typeof ledger?.transaction==='function'&&typeof historyStore?.append==='function'&&typeof historyStore?.pruneExpired==='function';
 // Configuration changes within a UTC day are rejected rather than resetting counters.
 const fingerprint=enabled?JSON.stringify([policy.dailyRowsRead,policy.dailyRowsWritten,policy.appendRowsRead,policy.appendRowsWritten,policy.cleanupRowsRead,policy.cleanupRowsWritten,plan.maxAppends,plan.cleanupRuns]):null;
 let queue=Promise.resolve(),pending=0;
 async function execute(kind,snapshot){
  try{
   const now=clock();if(!int(now))return false;
   const day=Math.floor(now/DAY);
   const admitted=await ledger.transaction(async tx=>{
    const s=await tx.get(KEY);
    if(!s||s.version!==1||!int(s.day)||!int(s.lastAt)||Math.floor(s.lastAt/DAY)!==s.day||s.lastAt>now||typeof s.fingerprint!=='string'||!int(s.appends)||!int(s.cleanups))return false;
    if(s.day===day&&s.fingerprint!==fingerprint)return false;
    const appends=s.day===day?s.appends:0,cleanups=s.day===day?s.cleanups:0;
    if(appends>plan.maxAppends||cleanups>plan.cleanupRuns||(kind==='append'?appends>=plan.maxAppends:cleanups>=plan.cleanupRuns))return false;
    await tx.put(KEY,{version:1,day,lastAt:now,fingerprint,appends:appends+(kind==='append'?1:0),cleanups:cleanups+(kind==='cleanup'?1:0)});
    return true;
   });
   if(admitted!==true)return false;
   // Never refund an uncertain or failed mutation. Refuse to start after a date boundary.
   const after=clock();if(!int(after)||after<now||Math.floor(after/DAY)!==day)return false;
   return (kind==='append'?await historyStore.append(snapshot):await historyStore.pruneExpired())===true;
  }catch{return false}
 }
 async function enqueue(kind,snapshot){
  if(!enabled||pending>=64)return false;
  pending++;
  const task=queue.then(()=>execute(kind,snapshot));queue=task.catch(()=>false);
  try{return await task}finally{pending--}
 }
 return Object.freeze({
  append(snapshot){return enqueue('append',snapshot)},
  pruneExpired(){return enqueue('cleanup')},
  async readSnapshots(args){return typeof historyStore?.readSnapshots==='function'?historyStore.readSnapshots(args):null}
 });
}
