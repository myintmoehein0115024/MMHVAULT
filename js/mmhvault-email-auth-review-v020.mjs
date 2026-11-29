import {createAdminEmailSessionBridge} from './mmhvault-email-session-bridge-v020.mjs';
// Temporary acceptance UI only. No new login, no mail operations, no automatic verification.
export function mountAdminEmailReview({doc=document,win=window,makeBridge=createAdminEmailSessionBridge}={}){
 if(win.location.origin!=='https://mmhvault.com'||win.location.pathname!=='/admin.html'||!win.mmhAdminClient||doc.getElementById('mmhEmailAuthReviewV020'))return null;
 const dashboard=doc.getElementById('dashboard'),actions=dashboard?.querySelector('.toolbar .actions');if(!actions)return null;
 const wrap=doc.createElement('span');wrap.id='mmhEmailAuthReviewV020';const button=doc.createElement('button');button.type='button';button.textContent='Email 身份验收';const status=doc.createElement('span');status.setAttribute('role','status');status.setAttribute('aria-live','polite');wrap.append(button,status);
 const labels={idle:'',checking:'正在验证…',verified:'管理员身份已验证 · 邮箱未连接',denied:'身份验收未通过 · 请停止并检查'};
 let bridge;try{bridge=makeBridge({client:win.mmhAdminClient,pageOrigin:win.location.origin,onStatus:s=>{button.disabled=s==='checking';status.textContent=labels[s]??labels.denied}})}catch{return null}
 button.addEventListener('click',()=>{if(dashboard.hidden||doc.hidden||button.disabled)return;void bridge.verify()});
 actions.append(wrap);
 win.addEventListener('pagehide',()=>{bridge.dispose();wrap.remove()},{once:true});
 return wrap;
}
if(typeof window!=='undefined'&&typeof document!=='undefined')mountAdminEmailReview();
