// Offline candidate only. No network, actual password verifier, credential store or MFA provider.
// Integrate only after separately approved real adapters and isolated acceptance.
function createStaffLoginAdmission({enabled=false,origin,ingress,reserve,beginPassword,completeMfa,checkSession,revokeSession}={}){
 const adapters=[ingress,reserve,beginPassword,completeMfa,checkSession,revokeSession];
 const ready=enabled===true&&typeof origin==="string"&&/^https:\/\/[^/?#]+$/.test(origin)&&adapters.every(x=>typeof x==="function");
 const opaque=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{32,128}$/.test(x);
 const account=x=>typeof x==="string"&&/^[a-z0-9][a-z0-9_-]{1,31}$/.test(x);
 const password=x=>typeof x==="string"&&x.length>0&&x.length<=256;
 const otp=x=>typeof x==="string"&&/^[0-9]{6}$/.test(x);
 const shape=(b,k)=>b!==null&&typeof b==="object"&&!Array.isArray(b)&&Object.keys(b).sort().join(",")===k;
 const cookie=(name,value,clear=false)=>"__Host-mmh_"+name+"="+value+"; Path=/; Secure; HttpOnly; SameSite=Strict"+(clear?"; Max-Age=0":"");
 const clearPending=()=>cookie("staff_pending","",true),clearStaff=()=>cookie("staff","",true);
 const result=(status,body,cookies=[])=>({status,headers:{"Cache-Control":"no-store","Content-Type":"application/json","X-Content-Type-Options":"nosniff"},cookies,body});
 const deny=(cookies=[])=>result(403,{error:"access_denied"},cookies),closed=()=>result(503,{error:"service_unavailable"});
 // All adapters must derive identity, clock and IP from trusted server context; never client assertions.
 // beginPassword returns only a limited one-use MFA admission, not a staff session.
 // completeMfa must atomically consume pending admission, recheck grant/epoch/IP and MFA proof,
 // then create opaque session. Failed or uncertain completion invalidates admission; no auto retry.
 // Session validation/revocation must be durable, and rechecked atomically for all desk actions.
 return async function handle(req){
  if(!ready)return closed();
  if(!req||req.method!=="POST"||req.origin!==origin)return deny();
  if(req.contentType!=="application/json"||typeof req.body!=="string"||req.body.length>4096)return result(400,{error:"invalid_request"});
  let b;try{b=JSON.parse(req.body)}catch{return result(400,{error:"invalid_request"})}
  const route=req.route;
  if(route==="login"){if(!shape(b,"account,password")||!account(b.account)||!password(b.password))return result(400,{error:"invalid_request"})}
  else if(route==="mfa"){if(!shape(b,"code")||!otp(b.code))return result(400,{error:"invalid_request"})}
  else if(route==="status"||route==="logout"){if(!shape(b,""))return result(400,{error:"invalid_request"})}
  else return result(400,{error:"invalid_request"});
  try{
   const ip=await ingress(req);if(ip?.trusted!==true||typeof ip.key!=="string"||!ip.key)return deny();
   if(route==="login"){
    if(await reserve({stage:"password",account:b.account,ipKey:ip.key})!==true)return result(429,{error:"try_later"});
    const v=await beginPassword({account:b.account,password:b.password,ipKey:ip.key,priorPending:opaque(req.pendingCookie)?req.pendingCookie:null,priorSession:opaque(req.staffCookie)?req.staffCookie:null});
    b.password="";
    if(v?.ok!==true||v.stage!=="mfa_required"||!opaque(v.pending)||v.staffSession!==undefined)return deny([clearPending()]);
    return result(200,{stage:"mfa_required"},[cookie("staff_pending",v.pending),clearStaff()]);
   }
   if(route==="mfa"){
    if(!opaque(req.pendingCookie))return deny([clearPending()]);
    if(await reserve({stage:"mfa",pending:req.pendingCookie,ipKey:ip.key})!==true)return result(429,{error:"try_later"});
    const v=await completeMfa({pending:req.pendingCookie,code:b.code,ipKey:ip.key});b.code="";
    if(v?.ok!==true||v.aal!==2||!opaque(v.staffSession)||v.staffSession===req.pendingCookie)return deny([clearPending(),clearStaff()]);
    return result(200,{stage:"authenticated"},[clearPending(),cookie("staff",v.staffSession)]);
   }
   if(route==="logout"){
    // Revoke both, including pending admission. Do not claim successful server logout on error.
    const v=await revokeSession({pending:opaque(req.pendingCookie)?req.pendingCookie:null,session:opaque(req.staffCookie)?req.staffCookie:null,ipKey:ip.key});
    return v===true?result(200,{ok:true},[clearPending(),clearStaff()]):result(503,{error:"service_unavailable"},[clearPending(),clearStaff()]);
   }
   if(!opaque(req.staffCookie))return deny([clearStaff()]);
   const v=await checkSession({session:req.staffCookie,ipKey:ip.key});
   if(v?.ok!==true||v.aal!==2||v.realm!=="staff")return deny([clearStaff()]);
   return result(200,{stage:"authenticated"});
  }catch{return result(503,{error:"service_unavailable"},route==="mfa"||route==="logout"?[clearPending(),clearStaff()]:[])}
  finally{if(b&&typeof b==="object"){if(Object.hasOwn(b,"password"))b.password="";if(Object.hasOwn(b,"code"))b.code=""}}
 };
}
async function regressionStaffAdmission(){
 const tests=[],check=(name,v)=>{if(!v)throw Error("FAIL "+name);tests.push(name)};
 const origin="https://fixture.invalid",pending="fixture_pending_000000000000000000001",staff="fixture_staff_00000000000000000000001",pw="public-fixture-only",otp="123456";
 let active=true,allowed=true,reserved=true,mfaOk=true,beginCalls=0,completeCalls=0,reserveCalls=0,livePending=false,liveStaff=false,logoutOk=true,aal=2,realm="staff";
 const cfg={enabled:true,origin,ingress:async r=>r.fixtureTrusted?{trusted:true,key:"fixture-ip"}:null,reserve:async()=>{reserveCalls++;return reserved},beginPassword:async x=>{beginCalls++;if(!active||!allowed||x.account!=="staff-a"||x.password!==pw)return null;livePending=true;liveStaff=false;return {ok:true,stage:"mfa_required",pending,private:"do-not-return"}},completeMfa:async x=>{completeCalls++;if(!livePending||x.pending!==pending)return null;livePending=false;if(!active||!allowed||!mfaOk||x.code!==otp)return null;liveStaff=true;return {ok:true,aal,staffSession:staff,private:"do-not-return"}},checkSession:async x=>liveStaff&&active&&allowed&&x.session===staff?{ok:true,aal,realm,private:"do-not-return"}:null,revokeSession:async()=>{if(!logoutOk)return false;livePending=false;liveStaff=false;return true}};
 const h=createStaffLoginAdmission(cfg),base={method:"POST",origin,contentType:"application/json",fixtureTrusted:true};
 const call=(route,body,extra={})=>h({...base,route,body:JSON.stringify(body),...extra}),login={account:"staff-a",password:pw},mfa={code:otp},pc={pendingCookie:pending},sc={staffCookie:staff};
 check("default closed",(await createStaffLoginAdmission()(base)).status===503);
 check("missing adapter closed",(await createStaffLoginAdmission({...cfg,completeMfa:null})(base)).status===503);
 check("foreign origin blocked",(await call("login",login,{origin:"https://other.invalid"})).status===403);
 check("untrusted ingress blocked",(await call("login",login,{fixtureTrusted:false,forwardedFor:"192.0.2.1"})).status===403);
 check("registration absent",(await call("register",login)).status===400);
 check("self reset absent",(await call("reset_password",login)).status===400);
 check("self change absent",(await call("change_password",login)).status===400);
 check("admin create absent",(await call("admin_create",login)).status===400);
 check("client role rejected",(await call("login",{...login,role:"staff"})).status===400);
 check("client MFA assertion rejected",(await call("mfa",{...mfa,aal:2},pc)).status===400);
 check("no provider on malformed requests",beginCalls===0&&completeCalls===0&&reserveCalls===0);
 reserved=false;check("password cap before verifier",(await call("login",login)).status===429&&beginCalls===0);reserved=true;
 check("unknown account generic",(await call("login",{...login,account:"unknown"})).status===403);
 const l=await call("login",login);
 check("password stage not authenticated",l.status===200&&l.body.stage==="mfa_required"&&!liveStaff);
 check("pending cookie isolated",l.cookies[0].includes("__Host-mmh_staff_pending=")&&l.cookies[0].includes("HttpOnly")&&l.cookies[0].includes("Secure")&&l.cookies[0].includes("SameSite=Strict")&&l.cookies[1].includes("Max-Age=0"));
 check("no password or private field in reply",!JSON.stringify(l).includes(pw)&&!JSON.stringify(l).includes("do-not-return"));
 check("pending cannot access staff status",(await call("status",{},pc)).status===403);
 check("pending token cannot act as staff cookie",(await call("status",{},{staffCookie:pending})).status===403);
 check("MFA requires pending cookie",(await call("mfa",mfa)).status===403&&completeCalls===0);
 reserved=false;check("MFA cap before verifier",(await call("mfa",mfa,pc)).status===429&&completeCalls===0);reserved=true;
 check("wrong MFA denied",(await call("mfa",{code:"000000"},pc)).status===403);
 check("failed pending consumed in fixture",(await call("mfa",mfa,pc)).status===403);
 await call("login",login);active=false;check("disable between stages denied",(await call("mfa",mfa,pc)).status===403);active=true;
 await call("login",login);allowed=false;check("IP change policy denial between stages",(await call("mfa",mfa,pc)).status===403);allowed=true;
 await call("login",login);const done=await call("mfa",mfa,pc);
 check("MFA returns authenticated only after proof",done.status===200&&done.body.stage==="authenticated"&&liveStaff);
 check("MFA cookie cleared and staff issued",done.cookies[0].includes("Max-Age=0")&&done.cookies[1].includes("__Host-mmh_staff="+staff));
 check("MFA result minimal",!JSON.stringify(done).includes(otp)&&!JSON.stringify(done).includes("do-not-return")&&done.headers["Cache-Control"]==="no-store");
 check("consumed challenge replay denied",(await call("mfa",mfa,pc)).status===403);
 check("staff status",(await call("status",{},sc)).status===200);
 realm="admin";check("wrong realm blocked",(await call("status",{},sc)).status===403);realm="staff";
 aal=1;check("low assurance blocked",(await call("status",{},sc)).status===403);aal=2;
 allowed=false;check("current IP restriction enforced",(await call("status",{},sc)).status===403);allowed=true;
 active=false;check("current account disabled",(await call("status",{},sc)).status===403);active=true;
 logoutOk=false;check("uncertain logout not reported success",(await call("logout",{},sc)).status===503);logoutOk=true;
 check("logout revokes",(await call("logout",{},sc)).status===200&&!liveStaff&&!livePending);
 check("old session rejected",(await call("status",{},sc)).status===403);
 const f=createStaffLoginAdmission({...cfg,beginPassword:async()=>({ok:true,stage:"mfa_required",pending,staffSession:staff})});
 check("premature staff session rejected",(await f({...base,route:"login",body:JSON.stringify(login)})).status===403);
 const e=createStaffLoginAdmission({...cfg,completeMfa:async()=>{throw Error("private provider failure")}});
 const err=await e({...base,route:"mfa",body:JSON.stringify(mfa),...pc});
 check("uncertain MFA fails closed",err.status===503&&err.cookies.length===2&&!JSON.stringify(err).includes("private provider failure"));
 return {passed:tests.length,tests};
}
export {createStaffLoginAdmission,regressionStaffAdmission};
