function createGateway({enabled=false,origin,verify,dispatch,charge}={}){
 const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
 const shapes=Object.freeze({me:[],list:[],agents:[],audit:[],detail:["id"],create:["body","key","topic"],send:["body","id","key","rev"],note:["body","id","key","rev"],assign:["id","key","rev","target"],take:["id","key","rev"],resolve:["id","key","rev"],close:["id","key","rev"],seen:["id","key","seq"]});
 const reads=new Set(["me","list","detail","agents","audit"]);
 const result=(status,code)=>({status,body:{ok:false,code},headers:{"Cache-Control":"no-store","Content-Type":"application/json","X-Content-Type-Options":"nosniff"}});
 const success=data=>({status:200,body:{ok:true,data},headers:{"Cache-Control":"no-store","Content-Type":"application/json","X-Content-Type-Options":"nosniff"}});
 return async function handle(req){
  if(!enabled||typeof verify!=="function"||typeof dispatch!=="function"||typeof charge!=="function"||typeof origin!=="string"||!origin.startsWith("https://"))return result(503,"disabled");
  if(req?.method!=="POST"||req.origin!==origin)return result(403,"denied");
  const route=req.route;
  if(typeof route!=="string"||!own(shapes,route))return result(400,"invalid");
  if(typeof req.authorization!=="string"||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(req.authorization))return result(401,"denied");
  if(typeof req.body!=="string"||req.body.length>12000)return result(400,"invalid");
  let p;try{p=JSON.parse(req.body)}catch{return result(400,"invalid")}
  if(!p||Array.isArray(p)||typeof p!=="object"||Object.keys(p).sort().join(",")!==shapes[route].join(","))return result(400,"invalid");
  for(const k of shapes[route]){
   const v=p[k];
   if(k==="rev"||k==="seq"){if(!Number.isSafeInteger(v)||v<(k==="rev"?1:0))return result(400,"invalid")}
   else if(typeof v!=="string"||!v.trim()||v.includes("\0")||v.length>(k==="body"?1500:k==="topic"?80:128))return result(400,"invalid");
  }
  if(own(p,"key")&&!/^req-[a-f0-9]{32}$/.test(p.key))return result(400,"invalid");
  if(own(p,"id")&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.id))return result(400,"invalid");
  try{
   // verify must validate the signed token AND current server-side actor/session mapping.
   // Never accept caller-supplied actor, role, session or assurance.
   const a=await verify(req.authorization.slice(7));
   if(!a||!["member","agent","lead"].includes(a.role)||a.aal!=="aal2"||typeof a.actor!=="string"||!a.actor||typeof a.session!=="string"||!a.session||!Number.isSafeInteger(a.epoch)||a.epoch<1)return result(401,"denied");
   if((a.role==="member"&&["agents","audit","assign","take","note","resolve","close"].includes(route))||(a.role!=="lead"&&["assign","close","audit"].includes(route))||(a.role!=="member"&&route==="create"))return result(403,"denied");
   if(!await charge(Object.freeze({actor:a.actor,epoch:a.epoch,session:a.session,bucket:reads.has(route)?"read":"write"})))return result(429,"limited");
   if(route==="me")return success({identity:a.actor,role:a.role});
   // dispatch MUST verify the live session and epoch again in the database transaction.
   const out=await dispatch(Object.freeze({actor:a.actor,session:a.session,epoch:a.epoch,role:a.role}),route,p);
   if(!out||typeof out!=="object")return result(503,"unavailable");
   if(out.status==="ok"||out.status==="saved"){const {status,...data}=out;return success(data)}
   const codes={"denied":403,"not-found":404,"invalid":400,"revision-conflict":409,"receipt-conflict":409,"closed":409,"offline":409,"conversation-full":409,"conversation-limit":409,"limited":429};
   return own(codes,out.status)?result(codes[out.status],out.status):result(503,"unavailable");
  }catch{return result(503,"unavailable")}
 };
}
function createSupabaseVerifier({auth,resolveLiveSession}={}){
 return async token=>{
  if(typeof auth?.getUser!=="function"||typeof auth?.getClaims!=="function"||typeof resolveLiveSession!=="function")return null;
  const verified=await auth.getClaims(token);const claims=verified?.data?.claims;
  if(verified?.error||!claims||claims.aal!=="aal2"||typeof claims.sub!=="string"||typeof claims.session_id!=="string"||typeof claims.exp!=="number"||claims.exp<=Date.now()/1000||claims.role!=="authenticated"||claims.is_anonymous===true)return null;
  const u=await auth.getUser(token);if(u?.error||u?.data?.user?.id!==claims.sub)return null;
  // Implementation deliberately injected: no broad auth-table or service-role access.
  // Must consult approved private staff/member allowlist and auth session existence/revocation.
  const a=await resolveLiveSession({userId:claims.sub,sessionId:claims.session_id});
  if(!a||a.active!==true||a.userId!==claims.sub||a.session!==claims.session_id)return null;
  return {actor:a.actor,session:a.session,role:a.role,epoch:a.epoch,aal:claims.aal};
 };
}
async function regression(G,V){
 let pass=[];const check=(n,v)=>{if(!v)throw Error(n);pass.push(n)},origin="https://staging.invalid",token="Bearer "+"x".repeat(40),base={method:"POST",origin,authorization:token,route:"list",body:"{}"};let calls=0,charges=0,actor={actor:"member-a",role:"member",session:"s1",epoch:1,aal:"aal2"},allow=true,fail=false;const gateway=G({enabled:true,origin,verify:async()=>actor,charge:async()=>{charges++;return allow},dispatch:async(a,route,p)=>{calls++;if(fail)throw Error("secret internal detail");return {status:"ok",cases:[],actor:a.actor}}});const send=(route,body)=>gateway({...base,route,body:JSON.stringify(body)});
 check("default disabled",(await G()(base)).status===503);check("origin rejected",(await gateway({...base,origin:"https://wrong.invalid"})).status===403);check("GET denied",(await gateway({...base,method:"GET"})).status===403);check("missing bearer",(await gateway({...base,authorization:""})).status===401);check("unknown route",(await send("private_write",{})).status===400);check("client role override",(await send("list",{role:"lead"})).status===400);check("no dispatch before validation",calls===0&&charges===0);
 check("member cannot audit",(await send("audit",{})).status===403);check("member cannot assign",(await send("assign",{id:"11111111-1111-1111-1111-111111111111",rev:1,key:"req-"+"a".repeat(32),target:"x"})).status===403);
 check("valid member list",(await send("list",{})).body.data.actor==="member-a"&&calls===1);check("me from verified actor",(await send("me",{})).body.data.role==="member"&&calls===1);
 actor={...actor,aal:"aal1"};check("low MFA rejected",(await send("list",{})).status===401);actor=null;check("revoked rejected",(await send("list",{})).status===401);
 actor={actor:"lead",role:"lead",session:"s2",epoch:1,aal:"aal2"};allow=false;check("quota prevents dispatch",(await send("audit",{})).status===429&&calls===1);allow=true;fail=true;const e=await send("audit",{});check("exception sanitized",e.status===503&&!JSON.stringify(e).includes("secret internal"));fail=false;
 check("strict numeric type",(await send("send",{id:"11111111-1111-1111-1111-111111111111",rev:"1",key:"req-"+"a".repeat(32),body:"test"})).status===400);check("oversized content",(await send("send",{id:"11111111-1111-1111-1111-111111111111",rev:1,key:"req-"+"a".repeat(32),body:"x".repeat(1501)})).status===400);
 const claims={sub:"u1",session_id:"s1",exp:Math.floor(Date.now()/1000)+60,aal:"aal2",role:"authenticated",user_metadata:{role:"lead"}};
 const auth={getClaims:async()=>({data:{claims}}),getUser:async()=>({data:{user:{id:"u1"}}})};let live={userId:"u1",actor:"member-a",session:"s1",role:"member",epoch:1,active:true};const verify=V({auth,resolveLiveSession:async()=>live});
 check("role from trusted mapping not metadata",(await verify("synthetic")).role==="member");live={...live,active:false};check("live session revoked",await verify("synthetic")===null);live={...live,active:true,session:"other"};check("session mismatch",await verify("synthetic")===null);claims.aal="aal1";check("verified low AAL denied",await verify("synthetic")===null);
 return pass;
}
export {createGateway,createSupabaseVerifier,regression};
