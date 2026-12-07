/* Review-only staging dispatch. No network listener, database client, JWT verifier or production integration.
 * withGate is a trusted server dependency, not a browser callback. It must implement
 * active-session/allowlist/expiry checks, shared admission lock and transactional store.
 * No default adapter or credentials. The pure dispatch alone is not a security boundary.
 * Wire changeNestedConfig/readNestedConfig from existing model on server only. */
export function createM004StagingDispatch({enabled=false,project,verifySession,withGate,changeConfig,readConfig}={}){
 const reply=(status,body)=>({status,body,headers:{"cache-control":"no-store"}});
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const id=x=>typeof x==="string"&&x.length>0&&x.length<=180&&x.trim()===x&&!/[\u0000-\u001f\u007f]/.test(x);
 const keys=(x,k)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===[...k].sort().join(",");
 const rev=x=>typeof x==="string"&&/^(0|[1-9]\d{0,15})$/.test(x)&&Number.isSafeInteger(Number(x));
 const stable=x=>Array.isArray(x)?"["+x.map(stable).join(",")+"]":x&&typeof x==="object"?"{"+Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+stable(x[k])).join(",")+"}":JSON.stringify(x);
 const name=x=>id(x)&&x.length<=100;
 const node=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
 function validAction(a){
  if(!a)return false;
  switch(a.kind){
   case "add":return keys(a,["kind","id","parent","name"])&&node(a.id)&&(a.parent===null||node(a.parent))&&name(a.name);
   case "rename":return keys(a,["kind","id","name"])&&node(a.id)&&name(a.name);
   case "archive":case "restore":return keys(a,["kind","id"])&&node(a.id);
   case "reorder":return keys(a,["kind","parent","ids"])&&(a.parent===null||node(a.parent))&&Array.isArray(a.ids)&&a.ids.length<=2000&&a.ids.every(node)&&new Set(a.ids).size===a.ids.length;
   default:return false;
  }
 }
 const off=()=>reply(503,{error:"closed"});
 if(!enabled)return async()=>off();
 if(!id(project)||![verifySession,withGate,changeConfig,readConfig].every(f=>typeof f==="function"))throw Error("Missing server-only staging dependencies");
 return async function dispatch(req){
  try{
   if(!req||typeof req.token!=="string"||!req.token||req.token.length>16384)return reply(401,{error:"unauthorized"});
   const s=await verifySession(req.token);
   if(!s||s.project!==project||s.aal!=="aal2"||s.active!==true||!uuid(s.userId)||!uuid(s.sessionId))return reply(403,{error:"forbidden"});
   // Trusted server adapter MUST atomically recheck session, allowlist, expiry
   // and shared admission count; derive owner; commit or roll back all writes.
   return await withGate(s,async tx=>{
    if(!tx||typeof tx.owner!=="string"||!/^synthetic-[A-Za-z0-9_-]{1,110}$/.test(tx.owner))return reply(403,{error:"forbidden"});
    const owner=tx.owner,b=req.body;
    if(req.method==="GET"&&req.route==="snapshot"&&b===undefined){
     const cfg=readConfig(await tx.readConfig(),owner);
     if(!Number.isSafeInteger(cfg.revision)||cfg.revision<0||cfg.owner!==owner)return off();
     return reply(200,{...cfg,revision:String(cfg.revision)});
    }
    if(req.method==="GET"&&req.route==="receipt"&&keys(b,["operationId"])&&uuid(b.operationId)){
     const old=await tx.readReceipt(b.operationId);
     return old?reply(200,old.result):reply(404,{error:"not-found"});
    }
    if(req.method==="GET"&&req.route==="receipts"&&keys(b,["after","limit"])&&(b.after===null||uuid(b.after))&&Number.isInteger(b.limit)&&b.limit>=1&&b.limit<=8){
     const rows=await tx.listReceipts(b.after,b.limit);
     return reply(200,{receipts:rows.map(r=>r.result)});
    }
    if(req.method!=="POST"||req.route!=="manage")return reply(404,{error:"not-found"});
    if(!keys(b,["operationId","expectedRevision","ids","action"])||!uuid(b.operationId)||!rev(b.expectedRevision)||!keys(b.ids,["type","transaction","category"])||!Object.values(b.ids).every(id)||!validAction(b.action))return reply(400,{error:"invalid-command"});
    const request=stable(b),old=await tx.readReceipt(b.operationId);
    if(old)return old.request===request?reply(200,old.result):reply(409,{error:"operation-conflict"});
    const cfg=readConfig(await tx.readConfig(),owner);
    if(cfg.owner!==owner||!Number.isSafeInteger(cfg.revision)||cfg.revision<0)return off();
    if(String(cfg.revision)!==b.expectedRevision)return reply(409,{error:"revision-conflict",revision:String(cfg.revision)});
    if(cfg.revision>=Number.MAX_SAFE_INTEGER)return off();
    let next;
    try{next=changeConfig(cfg,owner,await tx.readGraph(),b.ids,b.action);next=readConfig(next,owner)}catch{return reply(422,{error:"invalid-category-change"})}
    if(next.owner!==owner||next.revision!==cfg.revision+1||stable(next.links)!==stable(cfg.links))return off();
    const result={operationId:b.operationId,revision:String(next.revision),status:"committed"};
    if(await tx.commitChange({expectedRevision:cfg.revision,config:next,operationId:b.operationId,request,result})!==true)return reply(429,{error:"mutation-limit"});
    return reply(200,result);
   });
  }catch{return reply(503,{error:"unavailable"})}
 };
}
