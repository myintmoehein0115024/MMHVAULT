/* Review-only client port. No actual SDK, listener, or native APP activation. Unknown outcomes require explicit receipt lookup, never automatic retry. */
export function createM004RpcSavePort({enabled=false,expectedProject,runtimeProject,rpc,scope}={}){
 const closed=()=>({status:"closed"});
 if(!enabled)return Object.freeze({enabled:false,save:async()=>closed(),reset:()=>{}});
 if(typeof expectedProject!=="string"||!/^[a-z0-9]{20}$/.test(expectedProject)||runtimeProject!==expectedProject||typeof rpc!=="function"||typeof scope!=="function")throw Error("Staging RPC configuration required");
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
 const textId=x=>typeof x==="string"&&x.length>0&&x.length<=180&&x.trim()===x&&!/[\u0000-\u001f\u007f]/.test(x);
 const name=x=>textId(x)&&x.length<=100;
 const keys=(x,k)=>!!x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.prototype.hasOwnProperty.call(x,y));
 const rev=x=>typeof x==="string"&&/^(0|[1-9]\d{0,15})$/.test(x)&&Number.isSafeInteger(Number(x));
 const action=a=>{
  if(!a)return false;
  switch(a.kind){
   case "add":return keys(a,["kind","id","parent","name"])&&id(a.id)&&(a.parent===null||id(a.parent))&&name(a.name);
   case "rename":return keys(a,["kind","id","name"])&&id(a.id)&&name(a.name);
   case "archive":case "restore":return keys(a,["kind","id"])&&id(a.id);
   case "reorder":return keys(a,["kind","parent","ids"])&&(a.parent===null||id(a.parent))&&Array.isArray(a.ids)&&a.ids.length<=2000&&a.ids.every(id)&&new Set(a.ids).size===a.ids.length;
   default:return false;
  }
 };
 let epoch=0,busy=false;
 const identity=()=>{const s=scope();return s?.project===expectedProject&&s?.aal==="aal2"&&s?.isolatedPreview===true&&uuid(s.userId)&&uuid(s.sessionId)?{userId:s.userId,sessionId:s.sessionId}:null};
 return Object.freeze({enabled:true,reset:()=>{epoch++},save:async b=>{
  const s=identity(),e=epoch;
  if(!s)return {status:"forbidden"};
  if(busy)return {status:"busy"};
  if(!keys(b,["operationId","expectedRevision","ids","action"])||!uuid(b.operationId)||!rev(b.expectedRevision)||Number(b.expectedRevision)>=Number.MAX_SAFE_INTEGER||!keys(b.ids,["type","transaction","category"])||!Object.values(b.ids).every(textId)||!action(b.action))return {status:"invalid"};
  const payload=JSON.parse(JSON.stringify({p_operation:b.operationId,p_revision:b.expectedRevision,p_ids:b.ids,p_action:b.action}));
  const unknown=()=>({status:"unknown",operationId:payload.p_operation});
  busy=true;
  try{
   const r=await rpc("mmh_m004_preview_save_v1",payload);
   const next=identity();
   if(e!==epoch||!next||next.userId!==s.userId||next.sessionId!==s.sessionId)return {status:"session-changed"};
   const x=r?.data;
   if(r?.error||!x||typeof x!=="object"||Array.isArray(x))return unknown();
   if(["closed","forbidden","invalid","limited","mutation-limit","operation-conflict"].includes(x.status))return {status:x.status};
   if(x.status==="revision-conflict"&&rev(x.revision))return {status:x.status,revision:x.revision};
   if(x.status!=="ok"||x.subject!==s.userId||x.session!==s.sessionId||x.receipt?.status!=="committed"||x.receipt.operationId!==payload.p_operation||x.receipt.revision!==String(Number(payload.p_revision)+1))return unknown();
   return {status:"ok",receipt:{operationId:payload.p_operation,revision:x.receipt.revision,status:"committed"}};
  }catch{const next=identity();return e!==epoch||!next||next.userId!==s.userId||next.sessionId!==s.sessionId?{status:"session-changed"}:unknown()}
  finally{busy=false}
 }});
}
