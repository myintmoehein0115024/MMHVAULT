import {createAdminEmailSessionBridge} from './diagnostic-bridge.mjs';
// Temporary acceptance UI only. No new login, no mail operations, no automatic verification.
export function mountAdminEmailReview({doc=document,win=window,makeBridge=createAdminEmailSessionBridge,Observer=MutationObserver}={}){
 if(win.location.origin!=='https://mmhvault.com'||win.location.pathname!=='/admin.html'||!win.mmhAdminClient||doc.getElementById('mmhEmailAuthReviewV020'))return null;
 const dashboard=doc.getElementById('dashboard'),actions=doc.querySelector('body>header .adm-header-actions');if(!dashboard||!actions||!doc.body.classList.contains('admin-premium-v1'))return null;
 const wrap=doc.createElement('span');wrap.id='mmhEmailAuthReviewV020';wrap.hidden=dashboard.hidden;const button=doc.createElement('button');button.type='button';button.textContent='Email 身份验收';const status=doc.createElement('span');status.setAttribute('role','status');status.setAttribute('aria-live','polite');wrap.append(button,status);
 const codes=new Set(['PROBE_TRANSPORT','SESSION_UNAVAILABLE','AUTH_TRANSPORT','RESPONSE_INVALID','CONFIG_DISABLED','METHOD_DENIED','BODY_DENIED','BEARER_REQUIRED','CLOCK_INVALID','CLAIM_FAILED','GRANT_UNAVAILABLE','FINISH_FAILED','IDENTITY_DENIED']);
 const labels={idle:'',checking:'正在验证…',verified:'管理员身份已验证 · 邮箱未连接',denied:'身份验收未通过 · 请停止并检查'};
 let clicked=false,bridge;try{bridge=makeBridge({client:win.mmhAdminClient,pageOrigin:win.location.origin,onStatus:s=>{button.disabled=clicked||s==='checking';status.textContent=labels[s]??(codes.has(s)?'验收未通过 · '+s:labels.denied)}})}catch{return null}
 button.addEventListener('click',()=>{if(dashboard.hidden||doc.hidden||button.disabled)return;clicked=true;button.disabled=true;void bridge.verify()});
 const sync=()=>{wrap.hidden=dashboard.hidden;if(dashboard.hidden)status.textContent=''};
 const observer=new Observer(sync);observer.observe(dashboard,{attributes:true,attributeFilter:['hidden']});
 actions.append(wrap);sync();
 win.addEventListener('pagehide',()=>{observer.disconnect();bridge.dispose();wrap.remove()},{once:true});
 return wrap;
}
if(typeof window!=='undefined'&&typeof document!=='undefined')mountAdminEmailReview();
