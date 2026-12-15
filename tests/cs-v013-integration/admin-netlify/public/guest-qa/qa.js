/* R93 browser-only staging QA. No credentials in source, no persistence, no production fallback. */
(() => {
"use strict";
const BASE="https://ldivswlhtgmznzwhzsoi.supabase.co";
const REF="ldivswlhtgmznzwhzsoi", EMAIL="r91-admin@example.invalid";
const $=id=>document.getElementById(id);
const buttons=["health","start","send","history","login","enroll","mfa","adminHistory","reply","finish","logout"];
let key="",invite="",token="",network=false,started=false,sent=false,guestSeen=false,finished=false,aal2=false,busy=false;
let canEnroll=false,enrolling=false,aal1Denied=false,preparation=false;
const secure=window.isSecureContext&&location.protocol==="https:"&&location.pathname==="/guest-qa/"&&location.hostname==="guest-support-r94-browser-preview--mmhvault-cs-admin-staging.netlify.app";
const uuid=s=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const claims=s=>{try{const p=s.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(atob(p))}catch{return {}}};
const publicKey=s=>/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(s)||(s.split(".").length===3&&claims(s).role==="anon"&&claims(s).ref===REF);
const message=(id,s)=>{$(id).textContent=s};
function render(){
 const validInvite=/^[a-f0-9]{64}$/.test(invite);
 const ready=false; // R94 preview is enrollment-only; all guest and staff RPCs remain disabled.
 const available={health:secure&&!network,start:ready&&!started,send:ready&&started&&!sent,history:ready&&sent,login:secure&&network&&!finished&&!token&&!sent,enroll:secure&&network&&!!token&&preparation&&canEnroll&&!aal2,mfa:secure&&network&&!!token&&!aal2&&uuid($("factor").value),adminHistory:ready&&sent&&aal2&&aal1Denied&&!preparation,reply:ready&&sent&&aal2&&aal1Denied&&!preparation&&guestSeen,finish:ready&&started,logout:!!token};
 for(const id of buttons)$(id).disabled=busy||!available[id];
 $("factor").disabled=busy||!token||aal2;
 $("key").disabled=busy||network;
 $("invite").disabled=busy||started;
}
function clearAuth(){token="";aal2=false;guestSeen=false;canEnroll=false;enrolling=false;aal1Denied=false;preparation=false;$("setup").textContent="";$("setup").hidden=true;$("password").value="";$("code").value="";$("factor").replaceChildren()}
async function req(path,{method="POST",body,bearer=""}={}){
 if(!secure||!publicKey(key)||!/^\/(auth|rest)\/v1\//.test(path))throw Error("configuration");
 const headers={apikey:key,Accept:"application/json"};if(bearer)headers.Authorization="Bearer "+bearer;
 else if(claims(key).role==="anon")headers.Authorization="Bearer "+key;
 if(body!==undefined)headers["Content-Type"]="application/json";
 const r=await fetch(BASE+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(12000)});
 let data=null;try{data=await r.json()}catch{}
 return {status:r.status,ok:r.ok,data};
}
const rpc=(admin,action,bearer="")=>req("/rest/v1/rpc/mmh_guest_r91_"+(admin?"admin":"guest")+"_qa",{body:{p_action:action,p_invite:invite},bearer});
function verify(r,field){if(!r.ok||r.data?.ok!==true||r.data?.[field]!==true)throw Error("not passed");return r.data}
const bind=(id,out,fn)=>$(id).addEventListener("click",async()=>{if(busy||$(id).disabled)return;busy=true;render();try{await fn()}catch{message(out,"未通过或连接不可用；未显示原始响应。请停止并检查测试窗口。")}finally{busy=false;render()}});
$("invite").addEventListener("input",()=>{if(!started)invite=$("invite").value.trim();render()});
$("factor").addEventListener("change",render);
bind("health","network",async()=>{
 key=$("key").value.trim();$("key").value="";
 if(!publicKey(key)){key="";throw Error("public key required")}
 const r=await req("/auth/v1/health",{method:"GET"});
 if(!r.ok){key="";message("network","HTTPS 返回 "+r.status+"；健康检查未通过。");return}
 network=true;message("network","HTTPS 健康检查通过。仅限 Auth-Staging。");
});
bind("start","guest",async()=>{verify(await rpc(false,"start"),"started");started=true;$("invite").value="";message("guest","合成访客会话已建立。")});
bind("send","guest",async()=>{verify(await rpc(false,"send"),"sent");sent=true;message("guest","固定访客消息已提交。")});
bind("history","guest",async()=>{const r=verify(await rpc(false,"history"),"guest_seen");message("guest",r.staff_seen===true?"双向消息验收通过：访客已读取固定客服回复。":"访客消息可读取；尚未确认客服回复。")});
bind("login","admin",async()=>{
 const password=$("password").value;$("password").value="";
 if(!password||$("email").value!==EMAIL)throw Error("test account only");
 try{
  const r=await req("/auth/v1/token?grant_type=password",{body:{email:EMAIL,password}});
  if(!r.ok||typeof r.data?.access_token!=="string"||r.data?.user?.email!==EMAIL||claims(r.data.access_token).aal!=="aal1")throw Error("login");
  token=r.data.access_token;
  preparation=!sent;
  if(!preparation){
   const rejected=await rpc(true,"history",token);
   if(![401,403].includes(rejected.status))throw Error("AAL1 not rejected");
   aal1Denied=true;
  }
  const u=await req("/auth/v1/user",{method:"GET",bearer:token});
  if(!u.ok||u.data?.email!==EMAIL||!Array.isArray(u.data?.factors))throw Error("factor");
  for(const f of u.data.factors.filter(f=>f.factor_type==="totp"&&f.status==="verified"&&uuid(f.id))){
   const opt=document.createElement("option");opt.value=f.id;opt.textContent="Verified TOTP "+($("factor").options.length+1);$("factor").append(opt);
  }
  if(!$("factor").options.length){
   if(!preparation||u.data.factors.length!==0)throw Error("enrollment requires clean fixture");
   canEnroll=true;message("admin","专用账号已登录；可绑定测试 TOTP。此阶段不开放客服权限。");
  }else message("admin",preparation?"专用账号登录通过；请验证 TOTP，之后退出。":"专用账号登录通过；AAL1 读取请求被拒绝。请选择已验证 TOTP。");
 }catch{if(token)try{await req("/auth/v1/logout?scope=local",{bearer:token})}catch{}clearAuth();throw Error("login or boundary failed")}
});
bind("enroll","admin",async()=>{
 if(!preparation||!canEnroll||enrolling||!token||aal2)throw Error("not allowed");
 canEnroll=false;
 const r=await req("/auth/v1/factors",{body:{factor_type:"totp",friendly_name:"MMH R93 test only"},bearer:token});
 if(!r.ok||!uuid(r.data?.id)||typeof r.data?.totp?.secret!=="string"||!/^[A-Z2-7]{16,128}$/.test(r.data.totp.secret))throw Error("enroll");
 const opt=document.createElement("option");opt.value=r.data.id;opt.textContent="New test TOTP";$("factor").replaceChildren(opt);
 enrolling=true;$("setup").textContent="仅在本机 Authenticator 中添加测试设置密钥："+r.data.totp.secret;$("setup").hidden=false;
 message("admin","输入测试 Authenticator 当前验证码完成绑定。不要截图或发送设置密钥。");
});
bind("mfa","admin",async()=>{
 const code=$("code").value.trim();$("code").value="";
 const factor=$("factor").value;if(!uuid(factor)||!/^\d{6}$/.test(code)||!token)throw Error("factor");
 const c=await req("/auth/v1/factors/"+factor+"/challenge",{body:{},bearer:token});
 if(!c.ok||!uuid(c.data?.id))throw Error("challenge");
 const v=await req("/auth/v1/factors/"+factor+"/verify",{body:{challenge_id:c.data.id,code},bearer:token});
 if(!v.ok||typeof v.data?.access_token!=="string"||claims(v.data.access_token).aal!=="aal2")throw Error("verify");
 token=v.data.access_token;aal2=true;enrolling=false;canEnroll=false;$("setup").textContent="";$("setup").hidden=true;message("admin",preparation?"专用账号已获得原生 AAL2。请退出后再进行联合验收。":"Supabase 已签发 AAL2 会话；管理员 RPC 仍需服务端验证。");
});
bind("adminHistory","admin",async()=>{const r=verify(await rpc(true,"history",token),"guest_seen");guestSeen=true;message("admin",r.staff_seen===true?"固定访客消息及客服回复已读取。":"AAL2 管理员已读取固定访客消息。")});
bind("reply","admin",async()=>{verify(await rpc(true,"reply",token),"replied");message("admin","固定客服回复已提交；请点击访客历史验证。")});
bind("finish","end",async()=>{verify(await rpc(false,"finish"),"finished");finished=true;invite="";message("end","合成会话已撤销；仍需后台清理和回读。")});
bind("logout","end",async()=>{const r=await req("/auth/v1/logout?scope=local",{bearer:token});if(!r.ok)throw Error("logout not confirmed");clearAuth();message("end","管理员本地会话已退出；仍需后台验收。")});
window.addEventListener("pagehide",()=>{clearAuth();invite="";key="";$("invite").value="";$("key").value=""});
if(!secure)message("network","默认关闭：仅允许已批准的 HTTPS 管理员测试站。");
render();
})();