/* Review-only read port. No configured SDK, network call on import, storage, or production integration. Scope checks are UI guard only; RPC must verify identity on server. */
export function createM004RpcReadPort({enabled=false,expectedProject,runtimeProject,rpc,scope}={}){
 const closed=()=>({status:"closed"});
 if(!enabled)return Object.freeze({enabled:false,snapshot:async()=>closed(),receipt:async()=>closed(),receipts:async()=>closed(),reset:()=>{}});
 if(typeof expectedProject!=="string"||!/^[a-z0-9]{20}$/.test(expectedProject)||runtimeProject!==expectedProject||typeof rpc!=="function"||typeof scope!=="function")throw Error("Staging RPC configuration required");
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const rev=x=>typeof x==="string"&&/^(0|[1-9]\d{0,15})$/.test(x)&&Number.isSafeInteger(Number(x));
 const receipt=x=>x&&uuid(x.operationId)&&rev(x.revision)&&x.status==="committed";
 let epoch=0;const reset=()=>{epoch++};
 const identity=()=>{const s=scope();return s?.project===expectedProject&&s?.aal==="aal2"&&s?.isolatedPreview===true&&uuid(s.userId)&&uuid(s.sessionId)?{userId:s.userId,sessionId:s.sessionId}:null};
 async function request(kind,op=null,after=null,limit=null){
  const s=identity(),e=epoch;if(!s)return {status:"forbidden"};
  try{
   const r=await rpc("mmh_m004_preview_read_v1",{p_kind:kind,p_operation:op,p_after:after,p_limit:limit});
   const current=identity();
   if(e!==epoch||!current||current.userId!==s.userId||current.sessionId!==s.sessionId)return {status:"session-changed"};
   if(r?.error||!r?.data||typeof r.data!=="object"||Array.isArray(r.data))return {status:"unavailable"};
   const x=r.data;
   if(["forbidden","closed","limited","not-found"].includes(x.status))return {status:x.status};
   if(x.status!=="ok"||x.subject!==s.userId||x.session!==s.sessionId)return {status:"unverified"};
   if(kind==="snapshot"){
    const c=x.config;
    if(!c||c.version!==1||c.owner!=="synthetic-"+s.userId||!rev(c.revision)||!Array.isArray(c.roots)||!Array.isArray(c.links)||c.links.length!==0)return {status:"unverified"};
    return {status:"ok",config:c};
   }
   if(kind==="receipt")return receipt(x.receipt)&&x.receipt.operationId===op?{status:"ok",receipt:x.receipt}:{status:"unverified"};
   if(!Array.isArray(x.receipts)||x.receipts.length>limit||!x.receipts.every(receipt)||new Set(x.receipts.map(y=>y.operationId)).size!==x.receipts.length||x.receipts.some((y,i)=>y.operationId<=(i?x.receipts[i-1].operationId:after||"")))return {status:"unverified"};
   return {status:"ok",receipts:x.receipts};
  }catch{return {status:"unavailable"}}
 }
 return Object.freeze({enabled:true,snapshot:()=>request("snapshot"),receipt:op=>uuid(op)?request("receipt",op):Promise.resolve({status:"invalid"}),receipts:(after=null,limit=8)=>(after===null||uuid(after))&&Number.isInteger(limit)&&limit>=1&&limit<=8?request("receipts",null,after,limit):Promise.resolve({status:"invalid"}),reset});
}
