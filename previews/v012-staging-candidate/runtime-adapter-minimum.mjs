function createHttpAdapter({enabled=false,origin,deadline,endpoint,now=()=>Date.now()}={}){
 const prefixes=["/functions/v1/mmh-cs-v012-trial/","/mmh-cs-v012-trial/"],routes=new Set(["me","list","detail","agents","audit","create","send","note","assign","take","resolve","close","seen","presence"]);
 const base={"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"};
 const headers=o=>o===origin?{...base,"Access-Control-Allow-Origin":origin}:base;
 const out=(status,code,o)=>new Response(JSON.stringify({ok:false,code}),{status,headers:headers(o)});
 return async req=>{
  const o=req.headers.get("Origin");
  if(typeof origin!=="string"||!/^https:\/\/[^/?#]+$/.test(origin)||!enabled||!Number.isSafeInteger(deadline)||now()>=deadline||typeof endpoint!=="function")return out(503,"disabled",o);
  if(o!==origin)return out(403,"denied",o);
  const url=new URL(req.url),prefix=prefixes.find(p=>url.pathname.startsWith(p)),route=prefix?url.pathname.slice(prefix.length):"";
  if(url.search||!routes.has(route))return out(404,"not-found",o);
  if(req.method==="OPTIONS"){
   if(req.headers.get("Access-Control-Request-Method")!=="POST"||(req.headers.get("Access-Control-Request-Headers")||"").split(",").map(x=>x.trim().toLowerCase()).some(x=>x&&!["authorization","content-type","apikey"].includes(x)))return out(403,"denied",o);
   return new Response(null,{status:204,headers:{...headers(o),"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, content-type, apikey","Access-Control-Max-Age":"0"}});
  }
  if(req.method!=="POST"||req.headers.get("Content-Type")!=="application/json")return out(400,"invalid",o);
  const authorization=req.headers.get("Authorization");
  if(!authorization||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(authorization))return out(401,"denied",o);
  const length=req.headers.get("Content-Length");
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>12000))return out(413,"invalid",o);
  if(!req.body)return out(400,"invalid",o);
  let total=0;const chunks=[];const reader=req.body.getReader();
  try{
   for(;;){const x=await reader.read();if(x.done)break;total+=x.value.byteLength;if(total>12000){await reader.cancel();return out(413,"invalid",o)}chunks.push(x.value)}
   const bytes=new Uint8Array(total);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength}
   const body=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
   if(now()>=deadline)return out(503,"disabled",o);
   const r=await endpoint({method:"POST",origin:o,path:"/api/customer-service/"+route,contentType:"application/json",authorization,body});
   return new Response(JSON.stringify(r.body),{status:r.status,headers:headers(o)});
  }catch{return out(503,"unavailable",o)}
  finally{try{reader.releaseLock()}catch{}}
 };
}

function createRestrictedExecutor(pool){
 const query="SELECT cs_v012_trial.dispatch($1::uuid,$2::uuid,$3::bigint,$4::bigint,$5::text,$6::jsonb) AS result";
 return async(q,args)=>{
  if(q!==query||!Array.isArray(args)||args.length!==6)throw Error("invalid dispatch");
  return pool.begin(async tx=>{
   await tx.unsafe("SET LOCAL statement_timeout='8s'");
   await tx.unsafe("SET LOCAL lock_timeout='2s'");
   const initial=await tx.unsafe("SELECT session_user AS login,current_user AS role");
   if(initial[0]?.login!=="cs_v012_trial_connection"||initial[0]?.role!=="cs_v012_trial_connection")throw Error("unexpected login");
   await tx.unsafe("SET LOCAL ROLE cs_v012_trial_runner");
   const role=await tx.unsafe("SELECT current_user AS role");
   if(role[0]?.role!=="cs_v012_trial_runner")throw Error("unexpected runner");
   // Only this fixed statement is executable; data is passed as parameters.
   return tx.unsafe(query,args);
  });
 };
}

function validateConfig({enabled,projectUrl,origin,deadline,bindings,now=Date.now()}={}){
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 return enabled===true&&projectUrl==="https://ldivswlhtgmznzwhzsoi.supabase.co"&&typeof origin==="string"&&/^https:\/\/[^/?#]+$/.test(origin)&&Number.isSafeInteger(deadline)&&deadline>now&&deadline-now<=1800000&&Array.isArray(bindings)&&[3,4].includes(bindings.length)&&bindings.every(b=>b&&Object.keys(b).sort().join(",")==="epoch,sessionId,userId"&&uuid(b.userId)&&uuid(b.sessionId)&&b.epoch===1)&&new Set(bindings.map(b=>b.userId.toLowerCase())).size===bindings.length&&new Set(bindings.map(b=>b.sessionId.toLowerCase())).size===bindings.length;
}

async function regressionRuntime(H,X,V){
 const pass=[],check=(n,v)=>{if(!v)throw Error(n);pass.push(n)};
 const ids=Array.from({length:8},(_,i)=>String(i+1).repeat(8)+"-1111-4111-8111-111111111111"),binding=Array.from({length:4},(_,i)=>({userId:ids[i],sessionId:ids[i+4],epoch:1})),cfg={enabled:true,projectUrl:"https://ldivswlhtgmznzwhzsoi.supabase.co",origin:"https://preview.invalid",deadline:2000,bindings:binding,now:1000};
 check("four approved unique bindings",V(cfg));check("three approved unique bindings",V({...cfg,bindings:binding.slice(0,3)}));check("two rejected",!V({...cfg,bindings:binding.slice(0,2)}));check("five rejected",!V({...cfg,bindings:[...binding,{...binding[0],userId:"99999999-1111-4111-8111-111111111111",sessionId:"aaaaaaaa-1111-4111-8111-111111111111"}]}));check("disabled rejected",!V({...cfg,enabled:false}));check("other project rejected",!V({...cfg,projectUrl:"https://prod.invalid"}));check("duplicate member rejected",!V({...cfg,bindings:[binding[0],{...binding[1],userId:binding[0].userId},binding[2],binding[3]]}));check("expiry maximum",!V({...cfg,deadline:1801001}));check("expired rejected",!V({...cfg,deadline:1000}));check("wrong epoch rejected",!V({...cfg,bindings:[{...binding[0],epoch:2},...binding.slice(1)]}));check("role supplied rejected",!V({...cfg,bindings:[{...binding[0],role:"lead"},...binding.slice(1)]}));
 const calls=[],sql="SELECT cs_v012_trial.dispatch($1::uuid,$2::uuid,$3::bigint,$4::bigint,$5::text,$6::jsonb) AS result",args=[ids[0],ids[4],1,2000,"list","{}"];let login="cs_v012_trial_connection",runner="cs_v012_trial_runner";
 const exec=X({begin:async f=>f({unsafe:async(q,p)=>{calls.push([q,p]);if(q.startsWith("SELECT session_user"))return [{login,role:login}];if(q==="SELECT current_user AS role")return [{role:runner}];if(q===sql)return [{result:{status:"ok"}}];return []}})});
 check("single fixed parameterized dispatch",(await exec(sql,args))[0].result.status==="ok"&&calls.at(-1)[1]===args&&calls.some(x=>x[0]==="SET LOCAL ROLE cs_v012_trial_runner"));let denied=false;try{await exec("SELECT 1",[])}catch{denied=true}check("arbitrary SQL refused",denied);login="postgres";denied=false;try{await exec(sql,args)}catch{denied=true}check("broad login rejected",denied);login="cs_v012_trial_connection";runner="postgres";denied=false;try{await exec(sql,args)}catch{denied=true}check("incorrect role rejected",denied);
 return pass;
}
export {createHttpAdapter,createRestrictedExecutor,validateConfig,regressionRuntime};
