import {mountAdminSupport,mountMemberSupport} from './workspace.mjs';
const base='https://ldivswlhtgmznzwhzsoi.supabase.co/functions/v1/mmh-cs-v012-trial/';
function createTrialSender({enabled=false,publishableKey,fetchFn=globalThis.fetch}={}){
 const routes=new Set(['me','list','detail','agents','audit','create','send','note','assign','take','resolve','close','seen','presence']);
 return async({route,method,authorization,body})=>{
  if(!enabled||typeof publishableKey!=='string'||!publishableKey||typeof fetchFn!=='function')return {status:503,body:{ok:false,code:'disabled'}};
  if(!routes.has(route)||method!=='POST'||typeof authorization!=='string'||!authorization.startsWith('Bearer '))return {status:400,body:{ok:false,code:'invalid'}};
  const r=await fetchFn(base+route,{method:'POST',headers:{'Content-Type':'application/json',Authorization:authorization,apikey:publishableKey},body,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  return {status:r.status,body:await r.json()};
 };
}
function installTrialEntry({button,slot,authClient,side,enabled=false,publishableKey,fetchFn=globalThis.fetch}={}){
 if(!button||!slot||!['member','staff'].includes(side)||!authClient?.auth?.getSession||!authClient?.auth?.onAuthStateChange)throw Error('missing existing host context');
 let mounted=null,node=null,disposed=false;
 button.disabled=!enabled;
 const close=()=>{if(mounted){mounted.dispose();mounted=null}if(node){node.remove();node=null}};
 function open(){
  if(disposed||!enabled||mounted)return;
  node=slot.ownerDocument.createElement('div');slot.append(node);
  try{
   mounted=(side==='staff'?mountAdminSupport:mountMemberSupport)(node,{enabled:true,getAccessToken:async()=>{const r=await authClient.auth.getSession();return r?.error?null:r?.data?.session?.access_token??null},send:createTrialSender({enabled,publishableKey,fetchFn}),onSessionChange:notify=>{const r=authClient.auth.onAuthStateChange(event=>{if(['SIGNED_OUT','SIGNED_IN','USER_UPDATED','PASSWORD_RECOVERY','MFA_CHALLENGE_VERIFIED'].includes(event))notify()});return ()=>r?.data?.subscription?.unsubscribe()}});
   void mounted.start();
  }catch{close()}
 }
 button.addEventListener('click',open);
 return Object.freeze({open,close,dispose(){disposed=true;close();button.removeEventListener('click',open);button.disabled=true}});
}
export {createTrialSender,installTrialEntry};
