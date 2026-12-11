import {createReadiness} from './readiness.mjs';
import {preview} from './preview-config.mjs';
const STAGING='https://ldivswlhtgmznzwhzsoi.supabase.co';
const el=id=>document.getElementById(id);
const say=x=>{el('status').textContent=x};
const forms=['setup','login','mfa'];
let port=null,approvedEmail='',approvedOwner='',otherOwner='',busy=false,deadline=0,expired=false;
const show=id=>{for(const x of forms)el(x).hidden=x!==id};
function disable(on){for(const e of document.querySelectorAll('input,button'))e.disabled=on}
function clearInputs(){for(const e of document.querySelectorAll('input'))e.value=''}
export function allowRequest(url,method,owner,other){
 let u;try{u=new URL(url)}catch{return false}
 if(u.origin!==STAGING||u.username||u.password||u.hash)return false;
 const keys=[...u.searchParams.keys()];
 if(new Set(keys).size!==keys.length)return false;
 if(method==='POST'&&u.pathname==='/auth/v1/token')return keys.length===1&&u.searchParams.get('grant_type')==='password';
 if(method==='POST'&&u.pathname==='/auth/v1/logout')return keys.length===1&&u.searchParams.get('scope')==='local';
 if(method==='GET'&&['/auth/v1/user','/auth/v1/factors'].includes(u.pathname))return keys.length===0;
 if(method==='POST'&&/^\/auth\/v1\/factors\/[a-f0-9-]{36}\/(challenge|verify)$/i.test(u.pathname))return keys.length===0;
 if(method==='GET'&&u.pathname==='/rest/v1/personal_configuration'){
  if(keys.length!==2||!keys.every(k=>['select','user_id'].includes(k)))return false;
  const selected=u.searchParams.get('select'),filter=u.searchParams.get('user_id');
  return (typeof owner==='string'&&/^[a-f0-9-]{36}$/i.test(owner)&&selected==='user_id,subcategories_m004'&&filter==='eq.'+owner)||(typeof other==='string'&&/^[a-f0-9-]{36}$/i.test(other)&&other!==owner&&selected==='user_id'&&filter==='eq.'+other);
 }
 return false;
}
const scopedFetch=async(input,init={})=>{
 const url=typeof input==='string'||input instanceof URL?String(input):input.url;
 const method=String(init.method||input.method||'GET').toUpperCase();
 if(!allowRequest(url,method,approvedOwner,otherOwner)||((expired||Date.now()>=deadline)&&!new URL(url).pathname.endsWith('/logout')))throw Error('Request outside test scope');
 return fetch(input,{...init,redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
};
async function finish(message){
 show('');clearInputs();approvedEmail='';approvedOwner='';otherOwner='';let closed=true;
 if(port){try{const v=await port.close();closed=v.status==='closed'}catch{closed=false}}
 port=null;el('close').hidden=true;
 say(message+(closed?' Local session closed.':' Local logout not confirmed; close this tab and report status only.'));
}
async function run(fn){if(busy)return;busy=true;disable(true);try{await fn()}catch{await finish('Test not verified. No retry.')}finally{busy=false;disable(false)}}
const hostOK=preview.enabled===true&&typeof preview.origin==='string'&&location.origin===preview.origin&&location.protocol==='https:'&&location.hostname.endsWith('.mmhvault-app-v117-staging.pages.dev')&&location.hostname!=='mmhvault-app-v117-staging.pages.dev'&&window.top===window.self;
if(hostOK&&typeof window.supabase?.createClient==='function'){
 show('setup');say('Private operator setup required. Only use a designated QA A or B account.');
 el('setupForm').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
  const key=el('publicKey').value.trim(),owner=el('owner').value.trim().toLowerCase(),email=el('email').value.trim(),other=el('otherOwner').value.trim().toLowerCase();
  if(!/^sb_publishable_[A-Za-z0-9_-]{15,}$/.test(key))throw Error('Publishable key only');
  if(!/^[a-f0-9-]{36}$/.test(other)||other===owner)throw Error('Distinct approved test accounts required');
  deadline=Date.now()+600000;approvedOwner=owner;otherOwner=other;
  const client=window.supabase.createClient(STAGING,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:scopedFetch}});
  port=createReadiness({enabled:true,projectUrl:STAGING,approvedOwner:owner,approvedEmail:email,otherOwner:other,client,expiresAt:deadline});
  approvedEmail=email;clearInputs();show('login');el('close').hidden=false;say('Ready for one normal sign-in.');
  setTimeout(()=>{expired=true;if(!busy&&port)run(()=>finish('Test expired.'));},600000);
 })});
 el('loginForm').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
  const password=el('password').value;el('password').value='';
  const v=await port.login(approvedEmail,password);
  if(v.status!=='mfa-required'||expired)return finish('Login or AAL1 denial not verified: '+v.status+'. No retry.');
  show('mfa');say('Existing TOTP required.');
 })});
 el('mfaForm').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
  const code=el('code').value;el('code').value='';
  const v=await port.verify(code);
  const message=v.status==='own-closed-and-cross-owner-denied'?'AAL1 denied; AAL2 own closed field and cross-owner denial observed. Repeat with the other designated account.':'Readiness not verified: '+v.status+'.';
  await finish(message);
 })});
 el('close').addEventListener('click',()=>run(()=>finish('Test ended.')));
}else{show('');say('Closed: reviewed protected preview and local SDK required. No requests sent.')}
