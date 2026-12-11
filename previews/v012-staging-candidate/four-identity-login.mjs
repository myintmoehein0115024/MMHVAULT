function createLoginController({enabled=false,auth,signInProtected,approved=[],allowNewStaffMfa=false,now=()=>Date.now()/1000}={}){
 const names=["qa_v2_alpha","qa_v2_beta","qa_support_agent","qa_support_lead"];
 const email=name=>name+"@v2-qa.mmhvault.invalid";
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const valid=enabled===true&&Array.isArray(approved)&&approved.length===4&&names.every(n=>approved.some(a=>a?.name===n&&uuid(a.userId)))&&new Set(approved.map(a=>a.userId.toLowerCase())).size===4&&auth&&typeof signInProtected==="function"&&typeof auth.getClaims==="function"&&typeof auth.getUser==="function"&&typeof auth.getSession==="function"&&typeof auth.signOut==="function"&&typeof auth.mfa?.listFactors==="function"&&typeof auth.mfa?.challengeAndVerify==="function";
 const map=new Map(valid?approved.map(a=>[a.name,a.userId]):[]);
 let name=null,phase=valid?"signed-out":"disabled",factor=null,qr=null,busy=false,stopped=false,ready=null;
 const view=()=>({phase,name,factor:factor?true:false,qr,ready:phase==="ready",busy,canEnroll:phase==="enrollment-required"&&allowNewStaffMfa&&name?.startsWith("qa_support_")});
 const deny=()=>{throw Error("auth denied")};
 async function session(requireMfa=false){
  const s=await auth.getSession(),token=s?.data?.session?.access_token;
  if(s?.error||!token)deny();
  const a=await auth.getClaims(token),c=a?.data?.claims;
  if(a?.error||!uuid(c?.sub)||c.sub!==map.get(name)||!uuid(c.session_id)||c.role!=="authenticated"||c.is_anonymous===true||!Number.isSafeInteger(c.exp)||c.exp<=now()||!["aal1","aal2"].includes(c.aal)||(requireMfa&&c.aal!=="aal2"))deny();
  const u=await auth.getUser(token);if(u?.error||u?.data?.user?.id!==c.sub||u?.data?.user?.email!==email(name)||u?.data?.user?.is_anonymous===true)deny();
  return {userId:c.sub,sessionId:c.session_id,aal:c.aal};
 }
 async function clear(){
  ready=null;factor=null;qr=null;name=null;
  if(!valid)return;
  try{const x=await auth.signOut({scope:"local"});if(x?.error)throw Error("signout")}catch{stopped=true}
  phase=stopped?"stopped":"signed-out";
 }
 async function run(fn){if(!valid||stopped||busy)return view();busy=true;try{await fn()}catch{await clear();if(!stopped)phase="failed"}finally{busy=false}return view()}
 async function login(selected,password,captchaToken){
  if(!["signed-out","failed"].includes(phase)||!map.has(selected)||typeof password!=="string"||!password||password.length>1024||typeof captchaToken!=="string"||!captchaToken)return view();
  return run(async()=>{
   name=selected;phase="signing-in";
   // Host must use the approved protected login gateway (including existing CAPTCHA and per-identity limits). No direct Auth password endpoint fallback.
   const r=await signInProtected({name,email:email(name),password,captchaToken});if(r?.error)deny();
   const c=await session();
   if(c.aal==="aal2"){ready=c;phase="ready";return}
   const list=await auth.mfa.listFactors();if(list?.error||!Array.isArray(list?.data?.all)||!Array.isArray(list?.data?.totp))deny();
   const verified=list.data.totp.filter(f=>f.status==="verified"&&uuid(f.id));
   if(verified.length===1){factor=verified[0].id;phase="challenge";return}
   if(list.data.all.length!==0){phase="factor-review-required";return}
   phase="enrollment-required";
  });
 }
 async function enroll(){
  if(phase!=="enrollment-required"||!allowNewStaffMfa||!name?.startsWith("qa_support_")||typeof auth.mfa?.enroll!=="function")return view();
  return run(async()=>{
   await session();
   const list=await auth.mfa.listFactors();if(list?.error||!Array.isArray(list?.data?.all)||list.data.all.length!==0)deny();
   const r=await auth.mfa.enroll({factorType:"totp",friendlyName:"MMHVAULT isolated support QA"});
   if(r?.error||!uuid(r?.data?.id)||typeof r?.data?.totp?.qr_code!=="string"||!r.data.totp.qr_code.startsWith("data:image/svg+xml;utf-8,"))deny();
   factor=r.data.id;qr=r.data.totp.qr_code;phase="challenge";
  });
 }
 async function verify(code){
  if(phase!=="challenge"||!factor||typeof code!=="string"||!/^\d{6}$/.test(code))return view();
  return run(async()=>{
   await session();const r=await auth.mfa.challengeAndVerify({factorId:factor,code});if(r?.error)deny();
   ready=await session(true);factor=null;qr=null;phase="ready";
  });
 }
 async function logout(){return run(clear)}
 // Private host may consume binding only on explicit action. No token/secret displayed.
 async function binding(){if(!valid||busy||phase!=="ready"||!ready)return null;let value=null;await run(async()=>{const c=await session(true);if(c.userId!==ready.userId||c.sessionId!==ready.sessionId)deny();value={userId:c.userId,sessionId:c.sessionId,epoch:1}});return value}
 return Object.freeze({view,login,enroll,verify,logout,binding});
}

async function regression(C){
 const pass=[],check=(n,v)=>{if(!v)throw Error(n);pass.push(n)},names=["qa_v2_alpha","qa_v2_beta","qa_support_agent","qa_support_lead"],ids=names.map((name,i)=>({name,userId:`0000000${i+1}-1111-4111-8111-111111111111`})),sid="aaaaaaaa-1111-4111-8111-111111111111",fid="bbbbbbbb-1111-4111-8111-111111111111";let calls=[],selected=0,aal="aal1",wrong=false,expired=false,existing=true,unverified=false,bad=false,logoutError=false;
 const auth={signInWithPassword:async x=>{calls.push("login");selected=names.indexOf(x.email.split("@")[0]);aal="aal1";return bad?{error:{message:"private"}}:{}},getSession:async()=>({data:{session:{access_token:"synthetic"}}}),getClaims:async()=>({data:{claims:{sub:ids[wrong?(selected+1)%4:selected].userId,session_id:sid,aal,role:"authenticated",exp:expired?1:2000}}}),getUser:async()=>({data:{user:{id:ids[selected].userId,email:names[selected]+"@v2-qa.mmhvault.invalid"}}}),signOut:async()=>{calls.push("logout");return logoutError?{error:{}}:{}},mfa:{listFactors:async()=>({data:{all:existing||unverified?[{id:fid,status:unverified?"unverified":"verified"}]:[],totp:existing?[{id:fid,status:"verified"}]:[]}}),enroll:async()=>{calls.push("enroll");return {data:{id:fid,totp:{qr_code:"data:image/svg+xml;utf-8,%3Csvg%3E%3C/svg%3E"}}}},challengeAndVerify:async()=>{calls.push("verify");aal="aal2";return {}}}};
 const config={enabled:true,approved:ids,auth,signInProtected:x=>auth.signInWithPassword(x),now:()=>1000};const disabled=C({auth,approved:ids});await disabled.login(names[0],"fixture","captcha");check("default off no auth calls",disabled.view().phase==="disabled"&&calls.length===0);
 check("missing protected host rejected",C({...config,signInProtected:undefined}).view().phase==="disabled");check("duplicate bindings rejected",C({...config,approved:ids.map(x=>({...x,userId:ids[0].userId}))}).view().phase==="disabled");
 const x=C(config);await x.login("other","fixture","captcha");check("unknown name rejected",calls.length===0);await x.login(names[0],"fixture","");check("captcha required",calls.length===0);
 await x.login(names[0],"fixture","captcha");check("existing MFA challenge",x.view().phase==="challenge"&&!x.view().ready);check("binding absent before MFA",await x.binding()===null);await x.verify("bad");check("invalid code local rejection",!calls.includes("verify"));await x.verify("123456");check("AAL2 ready",x.view().ready&&(await x.binding()).userId===ids[0].userId);await x.logout();check("logout clears binding",await x.binding()===null&&x.view().phase==="signed-out");
 wrong=true;await x.login(names[1],"fixture","captcha");check("wrong subject blocked",x.view().phase==="failed");wrong=false;expired=true;await x.login(names[1],"fixture","captcha");check("expired claim blocked",x.view().phase==="failed");expired=false;
 existing=false;const y=C({...config,allowNewStaffMfa:true});await y.login(names[0],"fixture","captcha");await y.enroll();check("member factor not replaced",y.view().phase==="enrollment-required"&&!calls.includes("enroll"));await y.logout();
 await y.login(names[2],"fixture","captcha");check("new staff enrollment explicit",y.view().canEnroll&&!calls.includes("enroll"));await y.enroll();check("staff QR only after enrollment",y.view().phase==="challenge"&&!!y.view().qr);await y.verify("123456");check("new staff AAL2",y.view().ready&&!y.view().qr);await y.logout();
 unverified=true;await y.login(names[3],"fixture","captcha");check("existing unverified factor blocks re-enroll",y.view().phase==="factor-review-required"&&!y.view().canEnroll);await y.logout();unverified=false;
 const z=C(config);await z.login(names[3],"fixture","captcha");check("enrollment default disabled",z.view().phase==="enrollment-required"&&!z.view().canEnroll);await z.logout();
 bad=true;await z.login(names[1],"fixture","captcha");check("failure generic and no automatic retry",z.view().phase==="failed");bad=false;logoutError=true;await z.logout();check("failed logout stops page",z.view().phase==="stopped");
 return pass;
}
export {createLoginController,regression};
