/* Review-only controller; inject existing readNestedConfig validator and guarded ports. No SDK, storage, DOM, or production activation. Pending operation is memory-only; reload recovery requires separate implementation. */
export function createM004RpcPreviewController({enabled=false,read,write,scope,validateConfig}={}){
 const off=()=>({status:"closed"});
 if(!enabled)return Object.freeze({enabled:false,refresh:async()=>off(),save:async()=>off(),recover:async()=>off(),view:()=>null,reset:()=>{}});
 if(!read?.enabled||!write?.enabled||typeof scope!=="function"||typeof validateConfig!=="function")throw Error("Isolated preview dependencies required");
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const clone=x=>JSON.parse(JSON.stringify(x));
 let key=null,epoch=0,cfg=null,pending=null,floor=0,busy=false;
 function identity(){
  const s=scope();
  return s?.isolatedPreview===true&&s?.aal==="aal2"&&uuid(s.userId)&&uuid(s.sessionId)&&typeof s.project==="string"&&/^[a-z0-9]{20}$/.test(s.project)?{key:s.project+":"+s.userId+":"+s.sessionId,owner:"synthetic-"+s.userId}:null;
 }
 function clear(){epoch++;cfg=null;pending=null;floor=0;read.reset();write.reset()}
 function current(){const s=identity();if((s?.key??null)!==key){clear();key=s?.key??null}return s}
 function unchanged(s,e){return current()?.key===s.key&&epoch===e}
 function decode(c,owner){
  if(!c||typeof c.revision!=="string"||!/^(0|[1-9]\d{0,15})$/.test(c.revision)||!Number.isSafeInteger(Number(c.revision))||c.owner!==owner||!Array.isArray(c.links)||c.links.length!==0)throw Error("Bad snapshot");
  const next=validateConfig({...clone(c),revision:Number(c.revision)},owner);
  if(next.owner!==owner||next.revision!==Number(c.revision)||!Array.isArray(next.links)||next.links.length!==0)throw Error("Bad config");
  return clone(next);
 }
 function commitReceipt(r,p){return r?.status==="committed"&&r.operationId===p.operationId&&r.revision===String(p.expected+1)}
 function complete(p){floor=Math.max(floor,p.expected+1);cfg=null;pending=null}
 return Object.freeze({
  enabled:true,
  reset:()=>{clear();key=null},
  view:()=>{const s=current();return s?{config:cfg?clone(cfg):null,pending:pending?{operationId:pending.operationId}:null,busy}:null},
  refresh:async()=>{
   const s=current(),e=epoch;if(!s)return {status:"forbidden"};if(busy)return {status:"busy"};busy=true;
   try{
    const r=await read.snapshot();if(!unchanged(s,e))return {status:"session-changed"};
    if(r.status!=="ok"){cfg=null;return {status:r.status}}
    let c;try{c=decode(r.config,s.owner)}catch{cfg=null;return {status:"unverified"}}
    if(c.revision<floor){cfg=null;return {status:"stale-snapshot"}}
    cfg=c;floor=Math.max(floor,c.revision);return {status:"ok",revision:c.revision};
   }catch{if(!unchanged(s,e))return {status:"session-changed"};cfg=null;return {status:"unavailable"}}
   finally{busy=false}
  },
  save:async({operationId,ids,action}={})=>{
   const s=current(),e=epoch;if(!s)return {status:"forbidden"};if(busy)return {status:"busy"};if(pending)return {status:"receipt-required",operationId:pending.operationId};if(!cfg)return {status:"refresh-required"};if(!uuid(operationId))return {status:"invalid"};
   const p={operationId,expected:cfg.revision};busy=true;
   try{
    const r=await write.save({operationId,expectedRevision:String(p.expected),ids,action});
    if(!unchanged(s,e))return {status:"session-changed"};
    if(r.status==="ok"&&commitReceipt(r.receipt,p)){complete(p);return {status:"committed",revision:floor}}
    if(r.status==="unknown"||r.status==="ok"){pending=p;cfg=null;return {status:"receipt-required",operationId}}
    if(r.status==="revision-conflict"||r.status==="operation-conflict"){cfg=null;return {status:r.status}}
    if(r.status==="forbidden"||r.status==="closed"){cfg=null}
    return {status:r.status};
   }catch{if(!unchanged(s,e))return {status:"session-changed"};pending=p;cfg=null;return {status:"receipt-required",operationId}}
   finally{busy=false}
  },
  recover:async()=>{
   const s=current(),e=epoch;if(!s)return {status:"forbidden"};if(busy)return {status:"busy"};if(!pending)return {status:"no-pending"};const p=pending;busy=true;
   try{const r=await read.receipt(p.operationId);if(!unchanged(s,e))return {status:"session-changed"};if(r.status==="ok"&&commitReceipt(r.receipt,p)){complete(p);return {status:"committed",revision:floor}}return {status:"receipt-unconfirmed",operationId:p.operationId}}
   catch{return unchanged(s,e)?{status:"receipt-unconfirmed",operationId:p.operationId}:{status:"session-changed"}}
   finally{busy=false}
  }
 });
}
