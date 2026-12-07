/* Review-only Fetch-compatible staging HTTP adapter. No listener or deployment. */
export function createM004HttpHandler({enabled=false,expectedProject,previewOrigin,dispatch,decode}={}){
 const reply=(status,body,origin=false)=>({status,body,headers:{"cache-control":"no-store","content-type":"application/json; charset=utf-8","x-content-type-options":"nosniff",...(origin?{"access-control-allow-origin":previewOrigin,vary:"Origin"}:{})}});
 if(!enabled)return async()=>reply(503,{error:"closed"});
 if(typeof expectedProject!=="string"||!/^[a-z0-9]{20}$/.test(expectedProject)||typeof previewOrigin!=="string"||!/^https:\/\/[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(previewOrigin)||typeof dispatch!=="function")throw Error("Pinned staging HTTP configuration required");
 const base="https://"+expectedProject+".supabase.co/functions/v1/mmhvault-m004-staging";
 const uuid="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
 const receipt=new RegExp("^/receipt\\?operationId=("+uuid+")$");
 const receipts=new RegExp("^/receipts\\?after=("+uuid+"|)&limit=([1-8])$");
 const decodeBytes=decode||((bytes)=>new TextDecoder("utf-8",{fatal:true}).decode(bytes));
 const maxBytes=100000;
 async function readBody(req){
  const declared=req.headers.get("content-length");
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>maxBytes))return {status:413};
  if(!req.body||typeof req.body.getReader!=="function")return {status:400};
  const reader=req.body.getReader();let total=0;const chunks=[];
  try{
   while(true){
    const x=await reader.read();if(x.done)break;
    if(!(x.value instanceof Uint8Array))return {status:400};
    total+=x.value.byteLength;
    if(total>maxBytes){try{await reader.cancel()}catch{}return {status:413}}
    chunks.push(x.value);
   }
   const bytes=new Uint8Array(total);let pos=0;for(const x of chunks){bytes.set(x,pos);pos+=x.byteLength}
   const value=JSON.parse(decodeBytes(bytes));
   if(!value||typeof value!=="object"||Array.isArray(value))return {status:400};
   return {status:200,value};
  }catch{return {status:400}}finally{try{reader.releaseLock()}catch{}}
 }
 return async function handle(req){
  let allowed=false;
  try{
   if(req?.headers?.get("origin")!==previewOrigin)return reply(403,{error:"origin-denied"});
   allowed=true;
   if(typeof req.url!=="string"||!req.url.startsWith(base+"/"))return reply(404,{error:"not-found"},allowed);
   const suffix=req.url.slice(base.length);let route,body,method;
   if(suffix==="/snapshot"){route="snapshot";method="GET"}
   else if(suffix==="/manage"){route="manage";method="POST"}
   else {
    const a=receipt.exec(suffix),b=receipts.exec(suffix);
    if(a){route="receipt";method="GET";body={operationId:a[1]}}
    else if(b){route="receipts";method="GET";body={after:b[1]||null,limit:Number(b[2])}}
    else return reply(404,{error:"not-found"},allowed);
   }
   if(req.method==="OPTIONS"){
    const headers=(req.headers.get("access-control-request-headers")||"").toLowerCase().split(",").map(s=>s.trim()).filter(Boolean);
    if(req.headers.get("access-control-request-method")!==method||headers.some(x=>!["authorization","apikey","content-type"].includes(x)))return reply(403,{error:"preflight-denied"},allowed);
    const result=reply(204,null,allowed);result.headers["access-control-allow-methods"]=method;result.headers["access-control-allow-headers"]="authorization, apikey, content-type";return result;
   }
   if(req.method!==method)return reply(405,{error:"method-not-allowed"},allowed);
   const header=req.headers.get("authorization");
   if(typeof header!=="string"||header.length>16391||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(header))return reply(401,{error:"unauthorized"},allowed);
   if(method==="POST"){
    if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("content-type")||""))return reply(415,{error:"json-required"},allowed);
    const parsed=await readBody(req);if(parsed.status!==200)return reply(parsed.status,{error:"invalid-body"},allowed);body=parsed.value;
   }else if(req.body!==null&&req.body!==undefined)return reply(400,{error:"unexpected-body"},allowed);
   const result=await dispatch({method,route,body,token:header.slice(7)});
   if(!result||!Number.isInteger(result.status)||result.status<200||result.status>599)return reply(503,{error:"unavailable"},allowed);
   return reply(result.status,result.body,allowed);
  }catch{return reply(503,{error:"unavailable"},allowed)}
 };
}
export function asM004FetchHandler(handle){return async request=>{const r=await handle(request);return new Response(r.status===204?null:JSON.stringify(r.body),{status:r.status,headers:r.headers})}}
