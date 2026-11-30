// Isolated read-admission ledger; no network, initialization or deployment.
// Reserved history cost must be a verified upper bound, not a measured SQL counter.
const DAY_MS=86400000;
const KEY='crypto-read-budget-v1';
const MAX_PENDING=64;
export function createReadAdmission({store,policy={},clock=Date.now}={}){
 const {verified,dailyReadLimit,dailyHistoryRows,maxHistoryRowsPerRead}=policy;
 const int=v=>Number.isSafeInteger(v)&&v>=0;
 const enabled=verified===true&&int(dailyReadLimit)&&dailyReadLimit>0&&int(dailyHistoryRows)&&int(maxHistoryRowsPerRead)&&maxHistoryRowsPerRead<=dailyHistoryRows&&(dailyHistoryRows===0)===(maxHistoryRowsPerRead===0)&&typeof store?.transaction==='function';
 // Instance-local denial cache only; successful admissions always reserve durably.
 // Policy is immutable per instance. Never cache storage failures as exhaustion.
 let exhaustedDay=-1,blockLatest=false,blockHistory=false,queue=Promise.resolve(),pending=0;
 async function reserve(kind){
  try{
   const now=clock();if(!int(now))return false;
   const day=Math.floor(now/DAY_MS);
   if(day===exhaustedDay&&(kind==='latest'?blockLatest:blockHistory))return false;
   const result=await store.transaction(async tx=>{
    const s=await tx.get(KEY);
    if(!s||s.version!==1||!int(s.day)||!int(s.lastAt)||Math.floor(s.lastAt/DAY_MS)!==s.day||s.lastAt>now||!int(s.reads)||!int(s.historyRows))return null;
    let reads=s.day===day?s.reads:0,rows=s.day===day?s.historyRows:0;
    const cost=kind==='history'?maxHistoryRowsPerRead:0;
    const allowed=reads<dailyReadLimit&&rows<=dailyHistoryRows-cost;
    if(allowed){reads++;rows+=cost;await tx.put(KEY,{version:1,day,lastAt:now,reads,historyRows:rows});}
    const latest=reads>=dailyReadLimit||rows>dailyHistoryRows;
    return {allowed,latest,history:latest||maxHistoryRowsPerRead===0||rows>dailyHistoryRows-maxHistoryRowsPerRead};
   });
   if(!result)return false;
   // Only update after the transaction has completed successfully.
   if(day>=exhaustedDay){
    if(day!==exhaustedDay){exhaustedDay=day;blockLatest=false;blockHistory=false;}
    blockLatest=blockLatest||result.latest===true;
    blockHistory=blockHistory||result.history===true;
   }
   return result.allowed===true;
  }catch{return false}
 }
 return async function admit(kind){
  if(!enabled||(kind!=='latest'&&kind!=='history')||(kind==='history'&&maxHistoryRowsPerRead===0)||pending>=MAX_PENDING)return false;
  pending++;
  const task=queue.then(()=>reserve(kind));
  queue=task.catch(()=>false);
  try{return await task}finally{pending--}
 };
}
