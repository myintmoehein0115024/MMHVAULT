/* Candidate only: same-browser durable operation journal, isolated staging. Atomic store and verified ports required. Never stores financial data, names, commands, JWT or credentials. No automatic retry, no production import. */
export function createM004DurableRecovery({enabled=false,project,runId,scope,read,write,store}={}){
 const off=()=>({status:"closed"});
 if(!enabled)return Object.freeze({enabled:false,pending:async()=>off(),save:async()=>off(),recover:async()=>off(),reset:()=>{}});
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const rev=x=>typeof x==="string"&&/^(0|[1-9]\d{0,15})$/.test(x)&&Number.isSafeInteger(Number(x));
 const keys=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.prototype.hasOwnProperty.call(x,y));
 if(!/^[a-z0-9]{20}$/.test(project||"")||!uuid(runId)||typeof scope!=="function"||!read?.enabled||!write?.enabled||typeof store?.atomic!=="function")throw Error("Isolated journal dependencies required");
 let epoch=0,busy=false;
 const identity=()=>{const s=scope();return s?.project===project&&s?.isolatedPreview===true&&s?.aal==="aal2"&&uuid(s.userId)&&uuid(s.sessionId)?{key:"m004:"+project+":"+runId+":"+s.userId,session:s.sessionId}:null};
 const same=(a,e)=>{const b=identity();return e===epoch&&b?.key===a.key&&b.session===a.session};
 const empty=()=>({version:1,floor:"0",pending:null});
 const validPending=p=>keys(p,["operationId","expectedRevision"])&&uuid(p.operationId)&&rev(p.expectedRevision)&&Number(p.expectedRevision)<Number.MAX_SAFE_INTEGER;
 const state=(raw)=>{const s=raw===undefined?empty():raw;if(!keys(s,["version","floor","pending"])||s.version!==1||!rev(s.floor)||!(s.pending===null||validPending(s.pending)))throw Error("Corrupt recovery journal");return s};
 const equal=(a,b)=>a&&b&&a.operationId===b.operationId&&a.expectedRevision===b.expectedRevision;
 const receipt=(r,p)=>r?.status==="committed"&&r.operationId===p.operationId&&r.revision===String(Number(p.expectedRevision)+1);
 // atomic must serialize per key and resolve only after durable commit.
 const transact=(s,fn)=>store.atomic(s.key,raw=>fn(state(raw)));
 async function run(fn){const s=identity(),e=epoch;if(!s)return {status:"forbidden"};if(busy)return {status:"busy"};busy=true;try{return await fn(s,e)}catch{return same(s,e)?{status:"journal-unavailable"}:{status:"session-changed"}}finally{busy=false}}
 const inspect=(s)=>transact(s,x=>({value:x,result:x}));
 async function settle(s,p,confirmed){
  return transact(s,x=>{
   if(!equal(x.pending,p))return {value:x,result:false};
   const floor=confirmed?String(Math.max(Number(x.floor),Number(p.expectedRevision)+1)):x.floor;
   return {value:{version:1,floor,pending:null},result:true};
  });
 }
 return Object.freeze({
  enabled:true,
  reset:()=>{epoch++;read.reset();write.reset()},
  pending:()=>run(async(s,e)=>{const x=await inspect(s);return same(s,e)?{status:x.pending?"receipt-required":"ok",pending:x.pending,floor:x.floor}:{status:"session-changed"}}),
  save:b=>run(async(s,e)=>{
   if(!validPending({operationId:b?.operationId,expectedRevision:b?.expectedRevision}))return {status:"invalid"};
   const p={operationId:b.operationId,expectedRevision:b.expectedRevision};
   const reserve=await transact(s,x=>{
    if(x.pending)return {value:x,result:{status:"receipt-required",operationId:x.pending.operationId}};
    if(Number(p.expectedRevision)<Number(x.floor))return {value:x,result:{status:"stale-snapshot"}};
    return {value:{...x,pending:p},result:{status:"reserved"}};
   });
   if(!same(s,e))return {status:"session-changed"};
   if(reserve.status!=="reserved")return reserve;
   let r;try{r=await write.save(b)}catch{return same(s,e)?{status:"receipt-required",operationId:p.operationId}:{status:"session-changed"}}
   if(!same(s,e))return {status:"session-changed"};
   if(r?.status==="ok"&&receipt(r.receipt,p)){
    if(!await settle(s,p,true))return {status:"journal-conflict"};
    return same(s,e)?{status:"committed",revision:r.receipt.revision}:{status:"session-changed"};
   }
   // Only explicit non-commit statuses are safe to clear; unknown and
   // malformed response retain the operation, with no automatic resend.
   if(["invalid","closed","forbidden","limited","mutation-limit","revision-conflict","operation-conflict"].includes(r?.status)){
    if(!await settle(s,p,false))return {status:"journal-conflict"};
    return same(s,e)?{status:r.status,...(r.status==="revision-conflict"&&rev(r.revision)?{revision:r.revision}:{})}:{status:"session-changed"};
   }
   return {status:"receipt-required",operationId:p.operationId};
  }),
  recover:()=>run(async(s,e)=>{
   const x=await inspect(s);if(!same(s,e))return {status:"session-changed"};
   if(!x.pending)return {status:"no-pending",floor:x.floor};
   const p=x.pending;let r;
   try{r=await read.receipt(p.operationId)}catch{return same(s,e)?{status:"receipt-unconfirmed",operationId:p.operationId}:{status:"session-changed"}}
   if(!same(s,e))return {status:"session-changed"};
   if(r?.status!=="ok"||!receipt(r.receipt,p))return {status:"receipt-unconfirmed",operationId:p.operationId};
   if(!await settle(s,p,true))return {status:"journal-conflict"};
   return same(s,e)?{status:"committed",revision:r.receipt.revision}:{status:"session-changed"};
  })
 });
}
