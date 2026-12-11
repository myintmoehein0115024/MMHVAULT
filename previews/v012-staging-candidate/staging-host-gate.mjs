function createStagingHostGate({enabled=false,origin,locationOrigin,authClient,publishableKey,now=()=>Date.now()/1000}={}){
 const url="https://ldivswlhtgmznzwhzsoi.supabase.co",iss=url+"/auth/v1";
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const valid=enabled===true&&typeof origin==="string"&&/^https:\/\/[^/?#]+$/.test(origin)&&origin===locationOrigin&&authClient?.supabaseUrl===url&&typeof publishableKey==="string"&&publishableKey.startsWith("sb_publishable_")&&authClient.supabaseKey===publishableKey&&typeof authClient.auth?.getClaims==="function"&&typeof authClient.auth?.getSession==="function"&&typeof authClient.auth?.getUser==="function"&&typeof authClient.auth?.onAuthStateChange==="function";
 let epoch=0,disposed=false;
 const listeners=new Set();const invalidate=()=>{epoch++;for(const f of [...listeners])try{f()}catch{}};
 const sub=valid?authClient.auth.onAuthStateChange(event=>{if(["SIGNED_OUT","SIGNED_IN","USER_UPDATED","PASSWORD_RECOVERY","MFA_CHALLENGE_VERIFIED"].includes(event))invalidate()}):null;
 async function getAccessToken(){
  if(!valid||disposed)return null;const g=epoch;
  try{
   const s=await authClient.auth.getSession(),token=s?.data?.session?.access_token;
   if(g!==epoch||disposed||s?.error||typeof token!=="string"||!token)return null;
   const a=await authClient.auth.getClaims(token),c=a?.data?.claims;
   if(g!==epoch||disposed||a?.error||c?.iss!==iss||c.role!=="authenticated"||c.aal!=="aal2"||c.is_anonymous===true||!uuid(c.sub)||!uuid(c.session_id)||!Number.isSafeInteger(c.exp)||c.exp<=now())return null;
   const u=await authClient.auth.getUser(token);
   if(g!==epoch||disposed||u?.error||u?.data?.user?.id!==c.sub||u?.data?.user?.is_anonymous===true)return null;
   return token;
  }catch{return null}
 }
 return Object.freeze({enabled:!!valid,getAccessToken,onSessionChange(f){if(disposed||typeof f!=="function")return ()=>{};listeners.add(f);return ()=>listeners.delete(f)},invalidate,dispose(){disposed=true;invalidate();listeners.clear();sub?.data?.subscription?.unsubscribe()}});
}

function attachSupportPanel({button,slot,side,gate,createSender,mountMember,mountAdmin}={}){
 if(!button||!slot||!["member","staff"].includes(side)||!gate||typeof createSender!=="function"||typeof mountMember!=="function"||typeof mountAdmin!=="function")throw Error("missing host context");
 let active=null,node=null,disposed=false,generation=0;
 // Dedicated new button only; never disable or replace the existing support route.
 button.disabled=!gate.enabled;
 function close(){generation++;if(active){active.dispose();active=null}if(node){node.remove();node=null}}
 async function open(){
  if(disposed||!gate.enabled||node)return;const g=++generation;const token=await gate.getAccessToken();
  if(disposed||g!==generation||!token)return;
  node=slot.ownerDocument.createElement("div");slot.append(node);
  try{const mount=side==="member"?mountMember:mountAdmin;active=mount(node,{enabled:true,getAccessToken:gate.getAccessToken,send:createSender(),onSessionChange:gate.onSessionChange});await active.start()}
  catch{if(g===generation)close()}
 }
 const unsub=gate.onSessionChange(close);button.addEventListener("click",open);
 return Object.freeze({open,close,dispose(){disposed=true;close();unsub();button.removeEventListener("click",open);button.disabled=true;gate.dispose()}});
}

async function regression(G,A){
 const pass=[],check=(n,v)=>{if(!v)throw Error(n);pass.push(n)},origin="https://support.invalid",url="https://ldivswlhtgmznzwhzsoi.supabase.co",key="sb_publishable_fixture",uid="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222";let calls=0,events=[],resolveSession=null,claim={iss:url+"/auth/v1",role:"authenticated",aal:"aal2",sub:uid,session_id:sid,exp:2000};
 const authClient={supabaseUrl:url,supabaseKey:key,auth:{getSession:async()=>{calls++;return {data:{session:{access_token:"fixture-token"}}}},getClaims:async()=>({data:{claims:claim}}),getUser:async()=>({data:{user:{id:uid}}}),onAuthStateChange:f=>{events.push(f);return {data:{subscription:{unsubscribe(){}}}}}}};
 const cfg={enabled:true,origin,locationOrigin:origin,authClient,publishableKey:key,now:()=>1000};
 const disabled=G({...cfg,enabled:false});check("default disabled",!disabled.enabled&&await disabled.getAccessToken()===null&&calls===0);
 check("wrong origin blocked",!G({...cfg,locationOrigin:"https://different.invalid"}).enabled);
 check("production client blocked",!G({...cfg,authClient:{...authClient,supabaseUrl:"https://production.invalid"}}).enabled);
 check("non-publishable key blocked",!G({...cfg,publishableKey:"secret-fixture"}).enabled);
 const g=G(cfg);claim={...claim,iss:"https://production.invalid/auth/v1"};check("production token not forwarded",await g.getAccessToken()===null);claim={...claim,iss:url+"/auth/v1",aal:"aal1"};check("AAL1 refused",await g.getAccessToken()===null);claim={...claim,aal:"aal2"};check("verified staging AAL2 accepted",await g.getAccessToken()==="fixture-token");
 const delayed=G({...cfg,authClient:{...authClient,auth:{...authClient.auth,getSession:()=>new Promise(r=>resolveSession=r)}}});const pending=delayed.getAccessToken();delayed.invalidate();resolveSession({data:{session:{access_token:"fixture-token"}}});check("stale token blocked",await pending===null);delayed.dispose();
 let mounted=0,cleared=0,nodes=0,fn;const button={disabled:false,addEventListener(_,f){fn=f},removeEventListener(){fn=null}},slot={ownerDocument:{createElement(){return {remove(){nodes--}}}},append(){nodes++}},mount=()=>{mounted++;return {start:async()=>{},dispose(){cleared++}}};
 const p=A({button,slot,side:"member",gate:g,createSender:()=>()=>{},mountMember:mount,mountAdmin:mount});await p.open();check("dedicated member panel opens",mounted===1&&nodes===1);g.invalidate();check("auth change clears mounted panel",cleared===1&&nodes===0);await p.open();p.close();check("navigation closes",cleared===2&&nodes===0);p.dispose();check("teardown prevents reopen",button.disabled&&!fn&&await g.getAccessToken()===null);return pass
}
export {createStagingHostGate,attachSupportPanel,regression};
