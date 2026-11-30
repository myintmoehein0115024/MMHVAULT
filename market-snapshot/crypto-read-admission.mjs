// Isolated read-admission ledger; no network, initialization or deployment.
// Reserved history cost must be a verified upper bound, not a measured SQL counter.
const DAY_MS=86400000;
const KEY='crypto-read-budget-v1';
export function createReadAdmission({store,policy={},clock=Date.now}={}){
 const {verified,dailyReadLimit,dailyHistoryRows,maxHistoryRowsPerRead}=policy;
 const int=v=>Number.isSafeInteger(v)&&v>=0;
 const enabled=verified===true&&int(dailyReadLimit)&&dailyReadLimit>0&&int(dailyHistoryRows)&&int(maxHistoryRowsPerRead)&&maxHistoryRowsPerRead<=dailyHistoryRows&&(dailyHistoryRows===0)===(maxHistoryRowsPerRead===0)&&typeof store?.transaction==='function';
 return async function admit(kind){
  if(!enabled||(kind!=='latest'&&kind!=='history')||(kind==='history'&&maxHistoryRowsPerRead===0))return false;
  try{
   const now=clock();if(!int(now))return false;
   const day=Math.floor(now/DAY_MS);
   return await store.transaction(async tx=>{
    const s=await tx.get(KEY);
    if(!s||s.version!==1||!int(s.day)||!int(s.lastAt)||Math.floor(s.lastAt/DAY_MS)!==s.day||s.lastAt>now||!int(s.reads)||!int(s.historyRows))return false;
    const reads=s.day===day?s.reads:0,rows=s.day===day?s.historyRows:0,cost=kind==='history'?maxHistoryRowsPerRead:0;
    if(reads>=dailyReadLimit||rows>dailyHistoryRows-cost)return false;
    await tx.put(KEY,{version:1,day,lastAt:now,reads:reads+1,historyRows:rows+cost});
    return true;
   })===true;
  }catch{return false}
 };
}
