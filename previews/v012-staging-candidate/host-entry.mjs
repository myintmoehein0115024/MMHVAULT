import {mountAdminSupport,mountMemberSupport,sameOriginSender} from './workspace.mjs';
// Candidate mount contract for existing authenticated APP/Admin right-hand content.
// Do not enable or install into production without explicit approval and real staging acceptance.
// The existing Supabase client is supplied by the trusted host, not created or persisted here.
function installSupportEntry({button,slot,authClient,side,enabled=false,fetchFn=globalThis.fetch}={}){
 if(!button||!slot||!['member','staff'].includes(side)||!authClient?.auth?.getSession||!authClient?.auth?.onAuthStateChange)throw Error('missing existing host context');
 let mounted=null,node=null,disposed=false;
 button.disabled=!enabled;
 function close(){if(mounted){mounted.dispose();mounted=null}if(node){node.remove();node=null}}
 function open(){if(disposed||!enabled||mounted)return;node=slot.ownerDocument.createElement('div');slot.append(node);
  const mount=side==='staff'?mountAdminSupport:mountMemberSupport;
  mounted=mount(node,{enabled:true,getAccessToken:async()=>{const r=await authClient.auth.getSession();return r?.error?null:r?.data?.session?.access_token??null},send:sameOriginSender(fetchFn),onSessionChange:notify=>{const r=authClient.auth.onAuthStateChange((event)=>{if(['SIGNED_OUT','SIGNED_IN','USER_UPDATED','PASSWORD_RECOVERY','MFA_CHALLENGE_VERIFIED'].includes(event))notify()});return ()=>r?.data?.subscription?.unsubscribe()}});
  // Existing auth session is a transport only; server resolves role and revalidates it.
  void mounted.start();
 }
 button.addEventListener('click',open);
 return Object.freeze({open,close,dispose(){disposed=true;close();button.removeEventListener('click',open);button.disabled=true}});
}
export {installSupportEntry};
