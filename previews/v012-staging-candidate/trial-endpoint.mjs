function createTrialEndpoint({enabled=false,origin,auth,bindings=[],execute,now=()=>Date.now()/1000}={}){
 const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 const shapes={me:[],list:[],agents:[],audit:[],detail:["id"],create:["body","key","topic"],send:["body","id","key","rev"],note:["body","id","key","rev"],assign:["id","key","rev","target"],take:["id","key","rev"],resolve:["id","key","rev"],close:["id","key","rev"],seen:["id","key","seq"],presence:["key","state","target"]};
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const map=new Map();let valid=true;
 for(const b of bindings){if(!uuid(b?.userId)||!uuid(b?.sessionId)||!Number.isSafeInteger(b?.epoch)||b.epoch<1||map.has(b.sessionId)){valid=false;break}map.set(b.sessionId,Object.freeze({userId:b.userId,epoch:b.epoch}))}
 const response=(status,body)=>({status,body,headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
 const reject=(status,code)=>response(status,{ok:false,code});
 const query="SELECT cs_v012_trial.dispatch($1::uuid,$2::uuid,$3::bigint,$4::bigint,$5::text,$6::jsonb) AS result";
 return async req=>{
  if(!enabled||!valid||map.size<1||map.size>4||typeof execute!=="function"||typeof auth?.getClaims!=="function"||typeof auth?.getUser!=="function"||typeof origin!=="string"||!/^https:\/\/[^/?#]+$/.test(origin))return reject(503,"disabled");
  if(req?.method!=="POST"||req.origin!==origin)return reject(403,"denied");
  const route=typeof req.path==="string"&&req.path.startsWith("/api/customer-service/")?req.path.slice("/api/customer-service/".length):null;
  if(!route||!own(shapes,route)||req.contentType!=="application/json")return reject(400,"invalid");
  if(typeof req.authorization!=="string"||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(req.authorization))return reject(401,"denied");
  if(typeof req.body!=="string"||req.body.length>12000)return reject(400,"invalid");
  let p;try{if(encodeURIComponent(req.body).replace(/%[0-9A-F]{2}/gi,"x").length>12000)return reject(400,"invalid");p=JSON.parse(req.body)}catch{return reject(400,"invalid")}
  if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).sort().join(",")!==shapes[route].join(","))return reject(400,"invalid");
  for(const k of shapes[route]){
   const v=p[k];if(k==="rev"||k==="seq"){if(!Number.isSafeInteger(v)||v<(k==="rev"?1:0))return reject(400,"invalid")}
   else if(typeof v!=="string"||!v.trim()||v.includes("\0")||v.length>(k==="body"?1500:k==="topic"?80:128))return reject(400,"invalid");
  }
  if(own(p,"key")&&!/^req-[a-f0-9]{32}$/.test(p.key)||own(p,"id")&&!uuid(p.id)||own(p,"target")&&!uuid(p.target)||own(p,"state")&&!["online","busy","offline"].includes(p.state))return reject(400,"invalid");
  try{
   const token=req.authorization.slice(7),verified=await auth.getClaims(token),c=verified?.data?.claims;
   if(verified?.error||!uuid(c?.sub)||!uuid(c?.session_id)||c.aal!=="aal2"||c.role!=="authenticated"||c.is_anonymous===true||!Number.isSafeInteger(c.exp)||c.exp<=now())return reject(401,"denied");
   const binding=map.get(c.session_id);if(!binding||binding.userId!==c.sub)return reject(401,"denied");
   const u=await auth.getUser(token);
   if(u?.error||u?.data?.user?.id!==c.sub||u?.data?.user?.is_anonymous===true||c.exp<=now())return reject(401,"denied");
   // Trusted server connection must use the trial runner, never a broad admin credential.
   // DB dispatch checks the live auth.sessions row, private identity, role and quota.
   const rows=await execute(query,[c.sub,c.session_id,binding.epoch,c.exp,route,JSON.stringify(p)]);
   const out=rows?.[0]?.result;if(!out||typeof out!=="object")return reject(503,"unavailable");
   if(["saved","ok"].includes(out.status)){const {status,...data}=out;return response(200,{ok:true,data})}
   const statusMap={denied:403,"not-found":404,invalid:400,"revision-conflict":409,"receipt-conflict":409,closed:409,offline:409,"conversation-full":409,"conversation-limit":409,limited:429,disabled:503,unavailable:503};
   return own(statusMap,out.status)?reject(statusMap[out.status],out.status):reject(503,"unavailable");
  }catch{return reject(503,"unavailable")}
 };
}
async function regression(E){
 const pass=[],check=(n,v)=>{if(!v)throw Error(n);pass.push(n)};
 const uid="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333",origin="https://trial.invalid",base={method:"POST",origin,path:"/api/customer-service/me",contentType:"application/json",authorization:"Bearer "+"a".repeat(40),body:"{}"};
 let claims={sub:uid,session_id:sid,aal:"aal2",role:"authenticated",exp:2000,user_metadata:{role:"lead"}},user=uid,requests=[],out={status:"ok",identity:uid,role:"member"},err=false;
 const config={enabled:true,origin,now:()=>1000,bindings:[{userId:uid,sessionId:sid,epoch:1}],auth:{getClaims:async()=>({data:{claims}}),getUser:async()=>({data:{user:{id:user}}})},execute:async(q,p)=>{requests.push({q,p});if(err)throw Error("private database error");return [{result:out}]}};
 const e=E(config),call=(route,body={})=>e({...base,path:"/api/customer-service/"+route,body:JSON.stringify(body)});
 check("default off",(await E()(base)).status===503);check("wrong origin",(await e({...base,origin:"https://other.invalid"})).status===403);check("wrong method",(await e({...base,method:"GET"})).status===403);check("unknown route",(await call("private_write")).status===400);check("client actor rejected",(await call("me",{actor:uid})).status===400);check("no bearer",(await e({...base,authorization:""})).status===401);check("no dispatch for malformed",requests.length===0);
 check("trusted user and session bind",(await e(base)).body.data.role==="member"&&requests[0].p[0]===uid&&requests[0].p[1]===sid&&requests[0].p[2]===1&&requests[0].q.includes("$6::jsonb"));
 check("metadata role ignored",!JSON.stringify(requests[0]).includes("lead"));
 claims={...claims,session_id:other};check("unapproved session denied",(await e(base)).status===401);claims={...claims,session_id:sid,aal:"aal1"};check("low AAL denied",(await e(base)).status===401);claims={...claims,aal:"aal2",exp:999};check("expired JWT denied",(await e(base)).status===401);claims={...claims,exp:2000};user=other;check("getUser mismatch",(await e(base)).status===401);user=uid;
 out={status:"denied"};check("DB revoked or role denied",(await call("audit")).status===403);out={status:"limited"};check("database limit",(await e(base)).status===429);out={status:"disabled"};check("database closed",(await e(base)).status===503);
 out={status:"saved",state:"online"};check("presence request contract",(await call("presence",{key:"req-"+"1".repeat(32),state:"online",target:uid})).body.data.state==="online");
 check("bad target",(await call("presence",{key:"req-"+"1".repeat(32),state:"online",target:"agent"})).status===400);
 check("strict revision",(await call("send",{key:"req-"+"1".repeat(32),id:uid,rev:"1",body:"demo"})).status===400);
 check("byte bound",(await e({...base,body:"中".repeat(5000)})).status===400);err=true;const failure=await e(base);check("error sanitized",failure.status===503&&!JSON.stringify(failure).includes("private database error"));err=false;
 check("duplicate binding closes",(await E({...config,bindings:[config.bindings[0],config.bindings[0]]})(base)).status===503);
 return pass;
}
export {createTrialEndpoint,regression};
