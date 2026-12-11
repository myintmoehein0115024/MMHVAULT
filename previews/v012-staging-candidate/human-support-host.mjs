import {installSupportCandidate} from './support-host-integration.mjs';
import {mountAdminSupport,mountMemberSupport} from './workspace.mjs';
// This host is intentionally closed until the approved staging integration supplies a verified Auth client.
function mountHumanSupportHost(root,{side,enabled=false,authClient,origin,publishableKey,fetchFn=globalThis.fetch}={}){
 if(!root||!['member','staff'].includes(side))throw Error('invalid host');
 const button=root.querySelector('[data-support-open]'),close=root.querySelector('[data-support-close]'),slot=root.querySelector('[data-support-slot]'),status=root.querySelector('[data-support-status]');
 if(!button||!close||!slot||!status)throw Error('missing support host elements');
 let panel=null,disposed=false;
 button.disabled=true;close.disabled=true;
 status.textContent='Service closed · 服务未启用';
 if(!enabled){
  const node=slot.ownerDocument.createElement('div');slot.append(node);
  const preview=(side==='member'?mountMemberSupport:mountAdminSupport)(node,{enabled:false});
  return Object.freeze({close(){},dispose(){if(disposed)return;disposed=true;preview.dispose();node.remove()}});
 }
 try{
  panel=installSupportCandidate({button,slot,side,authClient,origin,publishableKey,enabled:true,fetchFn});
  if(!button.disabled){status.textContent='Approved staging session required · 需要授权测试会话';close.disabled=false;}
 }catch{status.textContent='Connection unavailable · 连接不可用';}
 const leave=()=>panel?.close();
 close.addEventListener('click',leave);
 return Object.freeze({close:leave,dispose(){if(disposed)return;disposed=true;close.removeEventListener('click',leave);panel?.dispose();button.disabled=close.disabled=true;}});
}
export {mountHumanSupportHost};
