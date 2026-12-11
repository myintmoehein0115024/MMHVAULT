function restrictMinimumEndpoint(endpoint,bindings){
 const routes=new Set(["me","list","detail","create","send","note","take","resolve","seen"]);
 const exact=Array.isArray(bindings)&&bindings.length===3&&new Set(bindings.map(b=>b?.userId)).size===3&&new Set(bindings.map(b=>b?.sessionId)).size===3;
 return async req=>{
  const reject=(status,code)=>({status,body:{ok:false,code},headers:{"Cache-Control":"no-store","Content-Type":"application/json","X-Content-Type-Options":"nosniff"}});
  if(!exact||typeof endpoint!=="function")return reject(503,"disabled");
  const prefix="/api/customer-service/",path=req?.path;
  if(typeof path!=="string"||!path.startsWith(prefix)||!routes.has(path.slice(prefix.length)))return reject(403,"denied");
  const out=await endpoint(req);
  // Only the database's server-derived identity may identify a member or agent.
  if(path===prefix+"me"&&out?.status===200&&out.body?.ok===true&&!["member","agent"].includes(out.body?.data?.role))return reject(403,"denied");
  return out;
 };
}

async function regression(R){
 const b=[1,2,3].map(i=>({userId:"u"+i,sessionId:"s"+i}));let calls=0,role="member";
 const endpoint=async()=>{calls++;return {status:200,body:{ok:true,data:{role}}}};
 const h=R(endpoint,b),req=route=>({path:"/api/customer-service/"+route}),pass=[];
 const check=(name,v)=>{if(!v)throw Error(name);pass.push(name)};
 check("three bindings required",(await R(endpoint,b.slice(0,2))(req("me"))).status===503);
 check("four deferred",(await R(endpoint,[...b,{userId:"u4",sessionId:"s4"}])(req("me"))).status===503);
 for(const route of ["assign","close","audit","presence","agents","../me"])check(route+" unavailable",(await h(req(route))).status===403);
 check("blocked routes never dispatch",calls===0);
 check("member identity allowed",(await h(req("me"))).status===200);role="agent";check("agent identity allowed",(await h(req("me"))).status===200);
 role="lead";check("lead identity response denied",(await h(req("me"))).status===403);
 check("message path retained",(await h(req("send"))).status===200);
 return pass;
}
export {restrictMinimumEndpoint,regression};
