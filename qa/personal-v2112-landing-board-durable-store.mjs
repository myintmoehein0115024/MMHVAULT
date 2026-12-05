// QA-only SQLite Durable Object adapter. No route, deployment, provider or scheduler.
// Supply only an isolated object's storage. Never call on the existing live cache.
const KEY="landing-board-v2112-synthetic-qa";
const exact=(o,keys)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const count=v=>Number.isSafeInteger(v)&&v>=0;
const blank=()=>({version:1,seq:0,crypto:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}});
function copy(raw){
 if(!exact(raw,["version","seq","crypto","gold"])||raw.version!==1||!count(raw.seq))throw Error("Invalid isolated board state");
 for(const kind of ["crypto","gold"]){
  const s=raw[kind];
  if(!exact(s,["nextAt","ticket","quote"])||!count(s.nextAt)||!count(s.ticket)||s.ticket>raw.seq||s.quote!==null&&(typeof s.quote!=="object"||Array.isArray(s.quote)))throw Error("Invalid isolated slot");
 }
 const data=JSON.stringify(raw);
 if(new TextEncoder().encode(data).length>16384)throw Error("Isolated state too large");
 return JSON.parse(data);
}
export function createDurableBoardQaStore({storage,syntheticOnly=false}={}){
 if(syntheticOnly!==true||typeof storage?.transactionSync!=="function"||typeof storage?.sync!=="function"||typeof storage?.kv?.get!=="function"||typeof storage?.kv?.put!=="function")throw Error("Isolated SQLite storage required");
 const read=()=>copy(storage.kv.get(KEY)??blank());
 return Object.freeze({
  read:async()=>read(),
  mutate:async fn=>{
   if(typeof fn!=="function")throw Error("Synchronous callback required");
   return storage.transactionSync(()=>{
    const result=fn(read());
    if(!exact(result,["state","value","write"])||typeof result.write!=="boolean")throw Error("Invalid mutation");
    if(result.write)storage.kv.put(KEY,copy(result.state));
    return result.value;
   });
  },
  flush:async()=>{await storage.sync()}
 });
}
