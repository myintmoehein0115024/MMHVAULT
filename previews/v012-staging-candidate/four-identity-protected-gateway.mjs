function createProtectedLogin({enabled=false,origin,approved=[],verifyCaptcha,chargeAttempt,legacyLogin,staffLogin,verifyGrant,revokeGrant}={}){
 const names=["qa_v2_alpha","qa_v2_beta","qa_support_agent","qa_support_lead"];
 const validId=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const valid=enabled===true&&typeof origin==="string"&&/^https:\/\/[^/?#]+$/.test(origin)&&Array.isArray(approved)&&approved.length===4&&names.every(n=>approved.some(a=>a?.name===n&&validId(a.userId)))&&new Set(approved.map(a=>a.userId.toLowerCase())).size===4&&[verifyCaptcha,chargeAttempt,legacyLogin,staffLogin,verifyGrant,revokeGrant].every(f=>typeof f==="function");
 const ids=new Map(valid?approved.map(a=>[a.name,a.userId]):[]);
 const reject=(status,code)=>({status,body:{ok:false,code}});
 return async request=>{
  if(!valid)return reject(503,"disabled");
  if(request?.method!=="POST"||request.origin!==origin)return reject(403,"denied");
  const p=request.body;
  if(!p||Array.isArray(p)||typeof p!=="object"||Object.keys(p).sort().join(",")!=="captchaToken,name,password"||!ids.has(p.name)||typeof p.password!=="string"||!p.password||p.password.length>1024||typeof p.captchaToken!=="string"||p.captchaToken.length<20||p.captchaToken.length>2048)return reject(400,"invalid");
  let grant;
  try{
   const member=p.name.startsWith("qa_v2_"),uid=ids.get(p.name),email=p.name+"@v2-qa.mmhvault.invalid";
   if(member){
    if(p.password.length<12||p.password.length>20)return reject(400,"invalid");
    // The legacy adapter must preserve the actual legacy CAPTCHA, quota, mapping and Auth validation.
    // Do not consume the single-use CAPTCHA token twice or fall back to native password auth.
    grant=await legacyLogin({name:p.name,password:p.password,captchaToken:p.captchaToken,origin});
   }else{
    // The new staff adapter is separate and must use server-side CAPTCHA and atomic attempt quota.
    if(!await verifyCaptcha({token:p.captchaToken,origin,action:"support_login"}))return reject(403,"denied");
    if(!await chargeAttempt({userId:uid,action:"support_login"}))return reject(429,"limited");
    grant=await staffLogin({email,password:p.password});
   }
   if(!grant||grant.ok!==true)return reject(401,"invalid-credentials");
   const claims=await verifyGrant(grant);
   if(!claims||claims.userId!==uid||claims.email!==email||claims.role!=="authenticated"||claims.anonymous===true||!validId(claims.sessionId)||!["aal1","aal2"].includes(claims.aal)||(member&&claims.legacyBindingVerified!==true)){
    await revokeGrant(grant);return reject(401,"invalid-credentials");
   }
   // Private session transport adapter must keep tokens out of URLs/logs and require MFA before binding.
   return {status:200,body:{ok:true,session:grant.session,mfaRequired:claims.aal!=="aal2"}};
  }catch{if(grant?.ok===true)try{await revokeGrant(grant)}catch{}return reject(503,"unavailable")}
 };
}
async function regression(G){
 const names=["qa_v2_alpha","qa_v2_beta","qa_support_agent","qa_support_lead"],approved=names.map((name,i)=>({name,userId:`0000000${i+1}-1111-4111-8111-111111111111`}));
 const pass=[],check=(name,v)=>{if(!v)throw Error(name);pass.push(name)},origin="https://support.invalid",sid="aaaaaaaa-1111-4111-8111-111111111111";let old=0,staff=0,captcha=0,charge=0,revoked=0,selected=0,allow=true,cap=true,wrong=false,legacy=true,fail=false;
 const cfg={enabled:true,origin,approved,verifyCaptcha:async()=>{captcha++;return cap},chargeAttempt:async()=>{charge++;return allow},legacyLogin:async p=>{old++;selected=names.indexOf(p.name);return {ok:true,session:{fixture:true}}},staffLogin:async p=>{staff++;selected=names.indexOf(p.email.split("@")[0]);return {ok:true,session:{fixture:true}}},verifyGrant:async()=>{if(fail)throw Error("fixture secret");return {userId:approved[wrong?(selected+1)%4:selected].userId,email:names[selected]+"@v2-qa.mmhvault.invalid",sessionId:sid,role:"authenticated",aal:"aal1",legacyBindingVerified:legacy}},revokeGrant:async()=>{revoked++}};
 const req=n=>({method:"POST",origin,body:{name:n,password:"fixture-password",captchaToken:"x".repeat(24)}});const h=G(cfg);
 check("disabled",(await G()(req(names[0]))).status===503);check("missing adapter disabled",(await G({...cfg,chargeAttempt:undefined})(req(names[2]))).status===503);
 check("wrong origin",(await h({...req(names[0]),origin:"https://other.invalid"})).status===403);
 check("unknown account",(await h(req("other"))).status===400);
 check("client role rejected",(await h({...req(names[0]),body:{...req(names[0]).body,role:"lead"}})).status===400);
 check("legacy route preserved",(await h(req(names[0]))).body.mfaRequired===true&&old===1&&staff===0&&captcha===0&&charge===0);
 legacy=false;check("legacy binding required",(await h(req(names[1]))).status===401&&revoked===1);legacy=true;
 cap=false;check("staff CAPTCHA gate",(await h(req(names[2]))).status===403&&staff===0&&charge===0);cap=true;
 allow=false;check("staff quota gate",(await h(req(names[2]))).status===429&&staff===0);allow=true;
 check("new staff separate route",(await h(req(names[2]))).status===200&&staff===1&&old===2);
 wrong=true;check("wrong identity revoked",(await h(req(names[3]))).status===401&&revoked===2);wrong=false;
 fail=true;const e=await h(req(names[3]));check("unknown grant cleanup and sanitized failure",e.status===503&&revoked===3&&!JSON.stringify(e).includes("fixture secret"));
 return pass;
}
export {createProtectedLogin,regression};
