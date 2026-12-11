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
export {createStaffLoginAdmission};
