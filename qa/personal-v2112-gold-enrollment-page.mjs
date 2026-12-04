// QA-only browser enrollment entry. NOT deployed. Host on an isolated QA origin.
// Requires a locally packaged, integrity-verified Supabase 2.57.4 SDK.
// Never use production keys, service-role credentials or real finance records.
import {createGoldEnrollment} from './personal-v2112-gold-mfa-enrollment.mjs';
export const staging='https://ldivswlhtgmznzwhzsoi.supabase.co';
export const email='qa_gold_v2112@example.com';
const authRoot=staging+'/auth/v1';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const factorPath=new RegExp('^'+authRoot.replaceAll('.','\\.')+'/factors/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/(challenge|verify)$','i');
export function allowedEnrollmentRequest(method,url,body){
 if(method==='POST'&&url===authRoot+'/token?grant_type=password'){
  try{const b=JSON.parse(body);return b?.email===email&&typeof b.password==='string'&&b.password.length>0&&!('phone' in b)&&!('refresh_token' in b)}catch{return false}
 }
 if(method==='GET'&&(url===authRoot+'/user'||url===authRoot+'/factors'))return true;
 if(method==='POST'&&url===authRoot+'/logout?scope=local')return true;
 if(method==='POST'&&url===authRoot+'/factors'){
  try{const b=JSON.parse(body);return b?.factor_type==='totp'&&b.friendly_name==='MMHVAULT Gold QA'}catch{return false}
 }
 return method==='POST'&&factorPath.test(url);
}
export function makeEnrollmentFetch(network){
 if(typeof network!=='function')throw Error('trusted native transport required');
 return async (input,init)=>{
  const req=new Request(input,init),body=req.method==='POST'?await req.clone().text():null;
  if(!allowedEnrollmentRequest(req.method,req.url,body))throw Error('QA network denied');
  return network(new Request(req,{redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'}));
 };
}
export function qrImageSource(value){
 if(typeof value!=='string'||value.length>100000)return null;
 if(/^<svg(?:\s|>)/i.test(value))return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(value);
 if(/^data:image\/svg\+xml;(?:utf-8,|charset=utf-8,|base64,)/i.test(value))return value;
 return null;
}
export function mountEnrollment({doc,createClient,network,owner,key}={}){
 if(!uuid.test(owner||'')||!/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key||'')||typeof createClient!=='function')throw Error('exact QA config required');
 const auth=createClient(staging,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:makeEnrollmentFetch(network)}}).auth;
 const get=id=>{const el=doc.getElementById(id);if(!el)throw Error('QA UI missing');return el};
 const login=get('login'),password=get('password'),otp=get('otp'),code=get('code'),qr=get('qr'),status=get('status'),submit=get('submit'),confirm=get('confirm'),exit=get('exit');
 let busy=false,finished=false,flow=null;
 const say=s=>{status.textContent=s};
 const clear=()=>{password.value='';code.value='';qr.removeAttribute('src');qr.hidden=true;otp.hidden=true};
 async function exclusive(fn){if(busy||finished)return;busy=true;submit.disabled=true;confirm.disabled=true;exit.disabled=true;try{await fn()}finally{busy=false;exit.disabled=false;if(!finished){submit.disabled=!!flow;confirm.disabled=!flow}}}
 login.addEventListener('submit',e=>{e.preventDefault();void exclusive(async()=>{
  const secret=password.value;password.value='';
  if(!secret||flow)return;
  try{
   const r=await auth.signInWithPassword({email,password:secret});
   if(r?.error||r?.data?.user?.id!==owner||r?.data?.user?.email?.toLowerCase()!==email)throw Error('denied');
   flow=createGoldEnrollment({auth,owner});
   const result=await flow.start(),src=qrImageSource(result.qrCode);
   if(!src)throw Error('QR unavailable');
   qr.src=src;qr.hidden=false;otp.hidden=false;login.hidden=true;say('Scan privately with your authenticator, then enter its current code.');
  }catch{clear();finished=true;login.hidden=true;try{await (flow?flow.close():auth.signOut({scope:'local'}))}catch{}say('Enrollment stopped. Review account or factor state before another attempt.')}
 })});
 otp.addEventListener('submit',e=>{e.preventDefault();void exclusive(async()=>{
  const value=code.value;code.value='';
  try{const result=await flow?.verify(value);if(!result?.enrolled||result.aal!=='aal2'||result.appAccess!==false)throw Error('denied');
   clear();finished=true;let signedOut=false;try{signedOut=(await flow.close()).signedOut===true}catch{}
   say(signedOut?'MFA verified. Test session signed out. App access remains closed.':'MFA verified, but sign-out could not be confirmed. Close this page and review session state.');
  }catch{say('Verification not confirmed. Enter a current code; do not send it in chat.')}
 })});
 exit.addEventListener('click',()=>{if(busy)return;void (async()=>{busy=true;finished=true;submit.disabled=true;confirm.disabled=true;exit.disabled=true;clear();login.hidden=true;let ok=false;try{ok=flow?(await flow.close()).signedOut===true:!(await auth.signOut({scope:'local'}))?.error}catch{}say(ok?'Signed out. Any unfinished factor requires review.':'Sign-out not confirmed. Review test session.');busy=false})()});
 say('Dedicated Auth-Staging account only. No financial data or App access.');
}
export function buildEnrollmentHtml({owner,key,sdkIntegrity}={}){
 if(!uuid.test(owner||'')||!/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key||'')||!/^sha384-[A-Za-z0-9+/]{64}$/.test(sdkIntegrity||''))throw Error('reviewed local SDK integrity and QA identity required');
 const csp=["default-src 'none'","base-uri 'none'","form-action 'none'","script-src 'self'","style-src 'unsafe-inline'","connect-src "+authRoot+"/token "+authRoot+"/user "+authRoot+"/logout "+authRoot+"/factors "+authRoot+"/factors/","img-src data:","object-src 'none'","frame-src 'none'","worker-src 'none'"].join('; ');
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><meta name="referrer" content="no-referrer"><meta name="qa-owner" content="'+owner+'"><meta name="qa-key" content="'+key+'"><title>MMHVAULT Gold QA · Auth-Staging</title><style>body{margin:0;background:#10182b;color:#e9eef8;font:16px system-ui}main{max-width:420px;margin:10vh auto;padding:24px}form{display:grid;gap:12px}input,button{font:inherit;padding:12px;border-radius:8px;border:1px solid #64748b}button{background:#264b80;color:white}button:disabled{opacity:.5}[hidden]{display:none!important}img{max-width:240px;background:white;padding:12px}</style></head><body><main><h1>MMHVAULT Gold QA</h1><p>Auth-Staging only · MFA setup · No App access</p><p>'+email+'</p><form id="login"><label for="password">Test password</label><input id="password" type="password" autocomplete="current-password" required><button id="submit" type="submit">Sign in &amp; bind MFA</button></form><img id="qr" alt="Private authenticator QR" hidden><form id="otp" hidden><label for="code">Authenticator code</label><input id="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" maxlength="6" required><button id="confirm" type="submit">Verify MFA</button></form><p id="status" role="status">Initializing isolated test page…</p><button id="exit" type="button">Sign out</button></main><script src="/qa-assets/supabase-2.57.4.js" integrity="'+sdkIntegrity+'"></script><script type="module" src="./gold-enrollment-start.mjs"></script></body></html>';
}
