
(()=>{
'use strict';
const $=id=>document.getElementById(id), lang=()=>{let l='en';try{l=(localStorage.getItem('mmhvault_language_v3363')||'en').toLowerCase()}catch(_){}return l.startsWith('zh')?1:/^(my|mm)/.test(l)?2:0};
const t=(en,zh,my)=>[en,zh,my][lang()];
const make=(tag,cls,txt)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(txt)el.textContent=txt;return el};
const launcher=make('button');launcher.id='mmhContactLauncherV2';launcher.type='button';launcher.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.7 8.7 0 0 1-3.8-.9L3 21l1.9-5.7a8.7 8.7 0 0 1-.9-3.8A8.5 8.5 0 0 1 12.5 3H13a8.5 8.5 0 0 1 8 8.5z"/></svg>';launcher.setAttribute('aria-haspopup','dialog');launcher.setAttribute('aria-controls','mmhContactLayerV2');launcher.setAttribute('aria-expanded','false');
const layer=make('div');layer.id='mmhContactLayerV2';layer.inert=true;layer.setAttribute('aria-hidden','true');
const scrim=make('div','mc-scrim'),drawer=make('aside','mc-drawer'),head=make('div','mc-head'),heading=make('div','mc-heading'),body=make('div','mc-body');
drawer.setAttribute('role','dialog');drawer.setAttribute('aria-modal','true');drawer.setAttribute('aria-labelledby','mmhContactTitleV2');
const x=make('button','mc-icon');const setIcon=(el,path)=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',path);svg.append(p);el.append(svg)};setIcon(x,'m6 6 12 12M18 6 6 18');x.type='button';const title=make('strong');title.id='mmhContactTitleV2';const sub=make('small');heading.append(title,sub);head.append(heading,x);drawer.append(head,body);layer.append(scrim,drawer);document.body.append(launcher,layer);
let mounted=null,previousFocus=null,settingsSnapshot=null,originalSupport=null,supportCleanup=null;
function labels(){launcher.title=t('Contact MMHVAULT','联系 MMHVAULT','MMHVAULT ကို ဆက်သွယ်ရန်');launcher.setAttribute('aria-label',launcher.title);x.setAttribute('aria-label',t('Close','关闭','ပိတ်ရန်'));title.textContent=t('MMHVAULT Support','MMHVAULT 人工客服','MMHVAULT ဝန်ဆောင်မှု');sub.textContent='';sub.hidden=true}
function signedIn(){try{return !!currentSessionUser?.id}catch(_){return false}}
function workspaceScroll(){try{return mmhWorkspaceScrollYV2()}catch(_){return null}}
function restoreWorkspaceScroll(y){if(Number.isFinite(y))try{mmhWorkspaceScrollToV2({top:y,behavior:'instant'})}catch(_){}}
function release(){if(supportCleanup){supportCleanup();supportCleanup=null;}if(mounted){const {page,parent,next,backId}=mounted;mounted=null;$(backId)?.click();page.hidden=true;if(parent.isConnected){if(next?.parentNode===parent)parent.insertBefore(page,next);else parent.append(page)}if(settingsSnapshot){for(const [el,hidden] of settingsSnapshot.pages)if(el.isConnected)el.hidden=hidden;settingsSnapshot.settings.classList.toggle('st-in-subpage',settingsSnapshot.sub);restoreWorkspaceScroll(settingsSnapshot.scroll);settingsSnapshot=null;}}body.replaceChildren()}
// Keep all support mutations with the existing authenticated service. The drawer only controls presentation.
function supportDraftState(text,photos,busy){return{hasDraft:!!String(text||'').trim()||photos>0,busy:!!busy}}
function attachSupportUI(page){
 const thread=$('csThreadV1518'),input=$('csMessageV1518'),send=$('csSendV1518'),preview=$('csPhotoPreviewV1518'),emoji=$('csEmojiPanelV1518'),toggle=$('csEmojiToggleV1518');
 if(!thread||!input||!send||!preview)return()=>{};
 const photo=$('csPhotoBtnV1518'),clear=$('csClearPhotosV1518'),result=$('csResultV1518');
 const info=make('button','mc-icon mc-support-info-r2');info.type='button';setIcon(info,'M12 11v5m0-8h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0');info.setAttribute('aria-expanded','false');info.setAttribute('aria-controls','mmhSupportPrivacyR2');
 const privacy=make('div','mc-support-privacy-r2');privacy.id='mmhSupportPrivacyR2';privacy.hidden=true;thread.before(privacy);head.insertBefore(info,x);
 const labelControl=(el,label)=>{if(el){el.title=label;el.setAttribute('aria-label',label)}};
 const compactLabels=()=>{
   labelControl(photo,t('Attach photos (up to 3, 3 MB each)','添加照片（最多3张，每张3 MB）','ဓာတ်ပုံတွဲရန် (၃ ပုံအထိ၊ တစ်ပုံ 3 MB)'));
   labelControl(toggle,t('Emoji','表情','အီမိုဂျီ'));labelControl(send,t('Send message','发送消息','စာပို့ရန်'));labelControl(clear,t('Clear photos','清除照片','ဓာတ်ပုံများဖယ်ရန်'));
   labelControl(info,t('Privacy and message retention','隐私与消息保留期限','ကိုယ်ရေးအချက်အလက်နှင့် စာသိမ်းဆည်းချိန်'));
   input.placeholder=t('Type a message…','输入消息…','စာရေးပါ…');input.setAttribute('aria-label',input.placeholder);
   const copy=t('Support can see your signed-in email, message time and attachments, but not your financial records. Messages are visible here for 24 hours and retained by support for up to 72 hours.','客服可以看到您登录的邮箱、消息时间和附件，但不会共享您的财务记录。用户端显示最近24小时的消息；客服端最多保留72小时。','ဝန်ဆောင်မှုအဖွဲ့သည် သင့်အီးမေးလ်၊ စာပို့ချိန်နှင့် ပူးတွဲဖိုင်များကို မြင်နိုင်သော်လည်း ငွေကြေးမှတ်တမ်းများကို မမြင်နိုင်ပါ။ စာများကို ဤနေရာတွင် ၂၄ နာရီနှင့် ဝန်ဆောင်မှုဘက်တွင် ၇၂ နာရီအထိ သိမ်းထားပါသည်။');
   if(privacy.textContent!==copy)privacy.textContent=copy;
 };
 info.onclick=()=>{privacy.hidden=!privacy.hidden;info.setAttribute('aria-expanded',String(!privacy.hidden))};
 const jump=make('button','mc-support-jump',t('↓ Latest messages','↓ 最新消息','↓ နောက်ဆုံးစာများ'));jump.type='button';jump.hidden=true;thread.after(jump);
 const near=()=>thread.scrollHeight-thread.scrollTop-thread.clientHeight<=80;
 const updateJump=()=>{jump.hidden=near()};const goLatest=()=>{thread.scrollTop=thread.scrollHeight;updateJump()};
 const resize=()=>{input.style.height='auto';input.style.height=Math.min(110,Math.max(44,input.scrollHeight))+'px'};
 // The backend owns the send button's disabled state. Prevent edits to a submitted draft until it finishes.
 const sync=()=>{
   const {hasDraft,busy}=supportDraftState(input.value,preview.childElementCount,send.disabled);
   input.readOnly=busy;page.classList.toggle('mc-support-busy',busy);send.setAttribute('aria-busy',String(busy));
   if(busy||!hasDraft)send.setAttribute('aria-disabled','true');else send.removeAttribute('aria-disabled');
   toggle?.setAttribute('aria-expanded',String(!!emoji&&!emoji.hidden));compactLabels();
   if(result){const value=result.textContent.trim(),quiet=['Live sync is on · messages refresh automatically.','已开启自动同步 · 消息会自动刷新。'].includes(value),sent=['Message sent.','消息已发送。','စာပို့ပြီးပါပြီ။'].includes(value);if(!sent)result.classList.remove('mc-sent-confirmed-r2');else if(thread.querySelector('.mc-support-waiting-r2'))result.classList.add('mc-sent-confirmed-r2');result.classList.toggle('mc-quiet-result-r2',quiet||sent&&result.classList.contains('mc-sent-confirmed-r2'))}
   resize();updateJump();
 };
 const guard=e=>{
   const busy=send.disabled,target=e.target;
   if(target?.closest?.('#csSendV1518')&&!supportDraftState(input.value,preview.childElementCount,busy).hasDraft){e.preventDefault();e.stopImmediatePropagation();return}
   if(busy&&target?.closest?.('#csEmojiPanelV1518,#csEmojiToggleV1518,#csPhotoBtnV1518,#csClearPhotosV1518,.cs-preview-remove-v201')){e.preventDefault();e.stopImmediatePropagation()}
 };
 const key=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&(send.disabled||!supportDraftState(input.value,preview.childElementCount,false).hasDraft)){e.preventDefault();e.stopImmediatePropagation()}};
 const observer=new MutationObserver(sync);observer.observe(send,{attributes:true,attributeFilter:['disabled']});observer.observe(preview,{childList:true});observer.observe(thread,{childList:true});if(emoji)observer.observe(emoji,{attributes:true,attributeFilter:['hidden']});if(result)observer.observe(result,{childList:true,characterData:true,subtree:true});
 thread.addEventListener('scroll',updateJump,{passive:true});jump.addEventListener('click',goLatest);input.addEventListener('input',sync);input.addEventListener('keydown',key,true);page.addEventListener('click',guard,true);
 // Emoji insertion in the legacy service is programmatic and does not emit an input event.
 const afterClick=()=>queueMicrotask(sync);page.addEventListener('click',afterClick);for(const name of ['mmhvault-language-change','languagechange'])window.addEventListener(name,sync);sync();
 return()=>{observer.disconnect();info.remove();privacy.remove();result?.classList.remove('mc-quiet-result-r2','mc-sent-confirmed-r2');for(const name of ['mmhvault-language-change','languagechange'])window.removeEventListener(name,sync);thread.removeEventListener('scroll',updateJump);jump.remove();input.removeEventListener('input',sync);input.removeEventListener('keydown',key,true);page.removeEventListener('click',guard,true);page.removeEventListener('click',afterClick);input.readOnly=false;input.style.removeProperty('height');page.classList.remove('mc-support-busy');send.removeAttribute('aria-busy');send.removeAttribute('aria-disabled')};
}
function show(){release();labels();x.focus({preventScroll:true});
 if(!signedIn()){body.append(make('p','mc-text',t('Sign in to use this service.','请登录后使用此服务。','အသုံးပြုရန် အကောင့်ဝင်ပါ။')));return}
 const settings=$('settings'),page=$('stPage_supportV1518'),open=originalSupport;
 
 if(!settings||!page||!open){body.append(make('p','mc-text',t('Service is not ready. Close and reopen this panel.','服务尚未准备好，请关闭后重新打开。','ဝန်ဆောင်မှု အဆင်သင့် မဖြစ်သေးပါ။')));return}
 settingsSnapshot={settings,scroll:workspaceScroll(),sub:settings.classList.contains('st-in-subpage'),pages:[...settings.querySelectorAll('.st-page,#stSettingsHomeV3')].filter(p=>p!==page).map(p=>[p,p.hidden])};
 mounted={page,parent:page.parentNode,next:page.nextSibling,backId:'csBackV1518'};body.append(page);open();supportCleanup=attachSupportUI(page);
 // Opening the old service should not change the underlying workspace.
 for(const [el,hidden] of settingsSnapshot.pages)if(el.isConnected)el.hidden=hidden;
 settings.classList.toggle('st-in-subpage',settingsSnapshot.sub);restoreWorkspaceScroll(settingsSnapshot.scroll);

}
function open(){if(!document.body.classList.contains('mmh-workspace-active'))return;previousFocus=layer.classList.contains('is-open')?previousFocus:document.activeElement;layer.inert=false;layer.setAttribute('aria-hidden','false');layer.classList.add('is-open');launcher.setAttribute('aria-expanded','true');show()}
function close(){if(!layer.classList.contains('is-open'))return;release();layer.classList.remove('is-open');launcher.setAttribute('aria-expanded','false');layer.inert=true;layer.setAttribute('aria-hidden','true');if(previousFocus?.isConnected&&previousFocus.getClientRects().length)previousFocus.focus({preventScroll:true});previousFocus=null}
launcher.onclick=()=>open();x.onclick=close;scrim.onclick=close;
document.addEventListener('keydown',e=>{if(!layer.classList.contains('is-open'))return;if(e.key==='Escape'&&!e.isComposing){const emoji=$('csEmojiPanelV1518');if(emoji&&!emoji.hidden){e.preventDefault();e.stopPropagation();emoji.hidden=true;$('csEmojiToggleV1518')?.focus();return}e.preventDefault();e.stopPropagation();close()}else if(e.key==='Tab'){const nodes=[...drawer.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),iframe')].filter(n=>n.getClientRects().length&&n.tabIndex>=0);if(nodes.length&&!drawer.contains(document.activeElement)){e.preventDefault();(e.shiftKey?nodes.at(-1):nodes[0]).focus()}else if(nodes.length&&e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1).focus()}else if(nodes.length&&!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0].focus()}}},true);
document.addEventListener('focusin',e=>{if(layer.classList.contains('is-open')&&!drawer.contains(e.target))x.focus({preventScroll:true})},true);
function bind(){if(!originalSupport&&typeof window.mmhOpenSupportV1518==='function'){originalSupport=window.mmhOpenSupportV1518;window.mmhOpenSupportV1518=()=>open()}if(layer.classList.contains('is-open')&&!document.body.classList.contains('mmh-workspace-active'))close()}
new MutationObserver(bind).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
window.addEventListener('mmhvault:config-owner-changed',close);window.addEventListener('pagehide',close);
for(const event of ['mmhvault-language-change','languagechange'])window.addEventListener(event,()=>{labels()});
const viewport=window.visualViewport;function resizeDrawer(){if(!viewport)return;layer.style.setProperty('--mc-visible-height',Math.round(viewport.height)+'px');layer.style.setProperty('--mc-visible-top',Math.round(viewport.offsetTop)+'px')}if(viewport){viewport.addEventListener('resize',resizeDrawer);viewport.addEventListener('scroll',resizeDrawer);resizeDrawer()}
labels();bind();
})();
