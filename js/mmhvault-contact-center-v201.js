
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
// R3 only rearranges the service's existing emoji controls and authenticated image thumbnails.
function mountEmojiPicker(emoji,toggle,compose){
 if(!emoji||!toggle||!compose)return{update(){},close(){},destroy(){}};
 const originalParent=emoji.parentNode,originalNext=emoji.nextSibling,buttons=[...emoji.querySelectorAll('button')],byEmoji=new Map(buttons.map(b=>[b.textContent,b]));
 const groups=[
  {label:['Popular','常用','အသုံးများ'],icon:'◷',items:'😀 😊 😂 😅 ❤️ 👍 🙏 ✨ 🎉 😢 🤔 👌 ✅ 👋 🙌 💬'},
  {label:['Smileys','表情','မျက်နှာများ'],icon:'☺',items:'😀 😃 😄 😁 😆 😅 😂 😊 😉 😍 🥰 😎 🙂 🙃 😇 😋 😮 😯 😳 😢 😭 😕 😔 😴 😤 😠 😬 🤔 🤗 🤩 🥳 🫡 👀'},
  {label:['People','手势','လက်ဟန်များ'],icon:'✋',items:'🙏 👍 👎 👌 👋 🙌 🤝 👏 ✌️ 💪 🤞 👈 👉 ☝️ ✋'},
  {label:['Hearts','爱心','နှလုံးသားများ'],icon:'♡',items:'❤️ 💙 💚 💛 💜 🤍 💔 ✨ ⭐ 🌟 🔥 💯'},
  {label:['Symbols','符号','သင်္ကေတများ'],icon:'☆',items:'✅ ❌ ⚠️ ❓ ❗ ℹ️ 🔄 🔔 🔒 🔑 💬'},
  {label:['Objects','物品','ပစ္စည်းများ'],icon:'▣',items:'📷 💳 💰 📱 💻 📎 📄 📅 ⏰ 💵 🧾 📊 📈 🏦 🛒 🎁 🎉'},
  {label:['Life','生活','ဘဝ'],icon:'🌿',items:'🐱 🐶 🌻 🌈 ☀️ 🌙 🍀 🍎 🍔 ☕ 🍰 ⚽ 🎮 🚗 ✈️ 🏠 🌍'}
 ];
 const keywords='😀 grin smile|😊 smile happy|😂 laugh tears|😅 sweat smile|❤️ love heart|👍 like thumbs up|🙏 thanks pray|✨ sparkle|🎉 party celebration|😢 sad tear|🤔 thinking|👌 okay|✅ check success|👋 wave hello|🙌 celebrate|💬 chat message|😃 smile|😄 smile|😁 grin|😆 laugh|😉 wink|😍 love|🥰 love|😎 cool|🙂 smile|🙃 upside down|😇 angel|😋 tasty|😮 surprised|😯 surprised|😳 blush|😭 cry|😕 confused|😔 sad|😴 sleep|😤 frustrated|😠 angry|😬 grimace|🤗 hug|🤩 star|🥳 party|🫡 salute|👀 eyes|👎 dislike|🤝 handshake|👏 clap|✌️ peace|💪 strength|🤞 fingers crossed|👈 left|👉 right|☝️ up|✋ hand stop|💙 blue heart|💚 green heart|💛 yellow heart|💜 purple heart|🤍 white heart|💔 broken heart|⭐ star|🌟 star|🔥 fire|💯 hundred|❌ cross error|⚠️ warning|❓ question|❗ exclamation|ℹ️ information|🔄 refresh|🔔 bell|🔒 lock|🔑 key|📷 camera photo|💳 card payment|💰 money|📱 phone|💻 laptop|📎 attachment|📄 document|📅 calendar|⏰ clock time|💵 dollar cash|🧾 receipt|📊 chart|📈 growth|🏦 bank|🛒 shopping|🎁 gift|🐱 cat|🐶 dog|🌻 flower|🌈 rainbow|☀️ sun|🌙 moon|🍀 clover|🍎 apple|🍔 burger|☕ coffee|🍰 cake|⚽ football|🎮 game|🚗 car|✈️ plane|🏠 home|🌍 earth';
 const searchWords=new Map(keywords.split('|').map(item=>{const i=item.indexOf(' ');return[item.slice(0,i),item.slice(i+1)]}));
 let selected=0;
 const header=make('div','mc-emoji-header-r3'),heading=make('strong'),dismiss=make('button','mc-emoji-dismiss-r3','×');dismiss.type='button';header.append(heading,dismiss);
 const search=make('input','mc-emoji-search-r3');search.type='search';search.autocomplete='off';
 const scroll=make('div','mc-emoji-scroll-r3'),groupTitle=make('div','mc-emoji-title-r3'),grid=make('div','mc-emoji-grid-r3'),empty=make('div','mc-emoji-empty-r3');scroll.append(groupTitle,grid,empty);
 const nav=make('div','mc-emoji-nav-r3');nav.setAttribute('role','group');
 const navButtons=groups.map((g,i)=>{const b=make('button','mc-emoji-cat-r3',g.icon);b.type='button';b.onclick=()=>{selected=i;search.value='';render();scroll.scrollTop=0};nav.append(b);return b});
 const render=()=>{
   const q=search.value.trim().toLowerCase(),g=groups[selected];
   const entries=q?buttons.filter(b=>{const e=b.textContent;return e.includes(q)||(searchWords.get(e)||'').includes(q)||groups.some(g=>g.items.split(' ').includes(e)&&g.label.some(l=>l.toLowerCase().includes(q)))}):g.items.split(' ').map(e=>byEmoji.get(e)).filter(Boolean);
   heading.textContent=t('Emoji','表情','အီမိုဂျီ');search.placeholder=t('Search emoji','搜索表情','အီမိုဂျီရှာရန်');search.setAttribute('aria-label',search.placeholder);dismiss.setAttribute('aria-label',t('Close emoji','关闭表情','အီမိုဂျီပိတ်ရန်'));
   nav.setAttribute('aria-label',t('Emoji categories','表情分类','အီမိုဂျီ အမျိုးအစားများ'));groupTitle.textContent=q?t('Search results','搜索结果','ရှာဖွေမှုရလဒ်များ'):g.label[lang()];
   navButtons.forEach((b,i)=>{b.title=groups[i].label[lang()];b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',String(!q&&i===selected))});
   grid.replaceChildren(...entries);empty.hidden=entries.length>0;empty.textContent=t('No emoji found','没有找到表情','အီမိုဂျီ မတွေ့ပါ');
 };
 const close=(focus=false)=>{emoji.hidden=true;if(focus)toggle.focus({preventScroll:true})};
 const outside=e=>{if(!emoji.hidden&&!emoji.contains(e.target)&&!toggle.contains(e.target))close()};
 const select=e=>{if(e.target.closest('.mc-emoji-grid-r3 button')&&window.matchMedia('(max-width:767px)').matches)close()};
 const searchInput=()=>{render();scroll.scrollTop=0};
 const update=()=>{compose.parentElement.style.setProperty('--mc-composer-height',compose.offsetHeight+'px')};
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(update):null;
 emoji.hidden=true;emoji.classList.add('mc-emoji-picker-r3');emoji.replaceChildren(header,search,scroll,nav);compose.parentElement.append(emoji);
 toggle.setAttribute('aria-controls',emoji.id);dismiss.onclick=()=>close(true);search.addEventListener('input',searchInput);emoji.addEventListener('click',select);drawer.addEventListener('pointerdown',outside,true);observer?.observe(compose);render();update();
 const relabel=()=>render();for(const event of ['mmhvault-language-change','languagechange'])window.addEventListener(event,relabel);
 return{update,close,destroy(){observer?.disconnect();drawer.removeEventListener('pointerdown',outside,true);for(const event of ['mmhvault-language-change','languagechange'])window.removeEventListener(event,relabel);emoji.removeEventListener('click',select);emoji.hidden=true;emoji.classList.remove('mc-emoji-picker-r3');emoji.replaceChildren(...buttons);if(originalNext?.parentNode===originalParent)originalParent.insertBefore(emoji,originalNext);else originalParent.append(emoji);compose.parentElement.style.removeProperty('--mc-composer-height');toggle.removeAttribute('aria-controls')}};
}
function mountImagePreview(thread,picker){
 const panel=make('div','mc-image-preview-r3'),inner=make('div','mc-image-inner-r3'),closeBtn=make('button','mc-image-close-r3'),title=make('div','mc-image-title-r3'),img=make('img'),error=make('div','mc-image-error-r3');
 panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label',t('Image preview','图片预览','ပုံကြိုတင်ကြည့်ရန်'));closeBtn.type='button';setIcon(closeBtn,'m6 6 12 12M18 6 6 18');closeBtn.setAttribute('aria-label',t('Close preview','关闭预览','ပိတ်ရန်'));error.hidden=true;error.textContent=t('Image unavailable. Close the preview and try again.','图片暂时无法显示，请关闭后重试。','ပုံကို မပြနိုင်ပါ။ ပိတ်ပြီး ထပ်စမ်းပါ။');inner.append(title,closeBtn,img,error);panel.append(inner);drawer.append(panel);
 let trigger=null;const originals=new Map();
 const close=(restore=true)=>{if(panel.hidden)return;panel.hidden=true;img.removeAttribute('src');img.alt='';error.hidden=true;head.inert=false;body.inert=false;if(restore){if(trigger?.isConnected)trigger.focus({preventScroll:true});else x.focus({preventScroll:true})}trigger=null};
 const open=(button,source)=>{picker.close();trigger=button;title.textContent=t('Image preview','图片预览','ပုံကြိုတင်ကြည့်ရန်');img.alt=source.alt||title.textContent;error.hidden=true;img.hidden=false;panel.hidden=false;head.inert=true;body.inert=true;img.src=source.currentSrc||source.src;closeBtn.focus({preventScroll:true})};
 img.onerror=()=>{if(!panel.hidden){img.hidden=true;error.hidden=false}};img.onload=()=>{if(!panel.hidden){img.hidden=false;error.hidden=true}};
 closeBtn.onclick=()=>close();panel.onclick=e=>{if(e.target===panel)close()};
 const prepare=()=>{for(const button of originals.keys())if(!thread.contains(button))originals.delete(button);for(const a of thread.querySelectorAll('.cs-attachments-v1518 a')){const source=a.querySelector('img');if(!source)continue;const button=make('button','mc-image-thumb-r3');button.type='button';button.setAttribute('aria-label',t('Preview image','预览图片','ပုံကြည့်ရန်')+' '+source.alt);button.append(source);a.replaceWith(button);originals.set(button,a)}};
 const click=e=>{const button=e.target.closest('.mc-image-thumb-r3');if(!button||!thread.contains(button))return;const source=button.querySelector('img');if(source)open(button,source)};
 thread.addEventListener('click',click);prepare();
 return{prepare,destroy(){close(false);thread.removeEventListener('click',click);for(const [button,a] of originals)if(thread.contains(button)){const source=button.querySelector('img');if(source){a.append(source);button.replaceWith(a)}}originals.clear();panel.remove()}};
}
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
 const oldRows=input.getAttribute('rows');input.rows=1;
 const picker=mountEmojiPicker(emoji,toggle,input.closest('.cs-compose-v1518')),imagePreview=mountImagePreview(thread,picker);
 const resize=()=>{input.style.height='0px';input.style.height=Math.min(110,Math.max(44,input.scrollHeight))+'px';picker.update()};
 // The backend owns the send button's disabled state. Prevent edits to a submitted draft until it finishes.
 const sync=()=>{
   const {hasDraft,busy}=supportDraftState(input.value,preview.childElementCount,send.disabled);
   input.readOnly=busy;page.classList.toggle('mc-support-busy',busy);send.setAttribute('aria-busy',String(busy));
   if(busy||!hasDraft)send.setAttribute('aria-disabled','true');else send.removeAttribute('aria-disabled');
   toggle?.setAttribute('aria-expanded',String(!!emoji&&!emoji.hidden));compactLabels();
   if(result){const value=result.textContent.trim(),quiet=['Live sync is on · messages refresh automatically.','已开启自动同步 · 消息会自动刷新。'].includes(value),sent=['Message sent.','消息已发送。','စာပို့ပြီးပါပြီ။'].includes(value);if(!sent)result.classList.remove('mc-sent-confirmed-r2');else if(thread.querySelector('.mc-support-waiting-r2'))result.classList.add('mc-sent-confirmed-r2');result.classList.toggle('mc-quiet-result-r2',quiet||sent&&result.classList.contains('mc-sent-confirmed-r2'))}
   imagePreview.prepare();resize();updateJump();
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
 return()=>{observer.disconnect();imagePreview.destroy();picker.destroy();if(oldRows===null)input.removeAttribute('rows');else input.setAttribute('rows',oldRows);info.remove();privacy.remove();result?.classList.remove('mc-quiet-result-r2','mc-sent-confirmed-r2');for(const name of ['mmhvault-language-change','languagechange'])window.removeEventListener(name,sync);thread.removeEventListener('scroll',updateJump);jump.remove();input.removeEventListener('input',sync);input.removeEventListener('keydown',key,true);page.removeEventListener('click',guard,true);page.removeEventListener('click',afterClick);input.readOnly=false;input.style.removeProperty('height');page.classList.remove('mc-support-busy');send.removeAttribute('aria-busy');send.removeAttribute('aria-disabled')};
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
document.addEventListener('keydown',e=>{if(!layer.classList.contains('is-open'))return;if(e.key==='Escape'&&!e.isComposing){const image=drawer.querySelector('.mc-image-preview-r3:not([hidden]) .mc-image-close-r3');if(image){e.preventDefault();e.stopPropagation();image.click();return}const emoji=$('csEmojiPanelV1518');if(emoji&&!emoji.hidden){e.preventDefault();e.stopPropagation();emoji.hidden=true;$('csEmojiToggleV1518')?.focus();return}e.preventDefault();e.stopPropagation();close()}else if(e.key==='Tab'){const nodes=[...drawer.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),iframe')].filter(n=>n.getClientRects().length&&n.tabIndex>=0&&!n.closest('[inert]'));if(nodes.length&&!drawer.contains(document.activeElement)){e.preventDefault();(e.shiftKey?nodes.at(-1):nodes[0]).focus()}else if(nodes.length&&e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1).focus()}else if(nodes.length&&!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0].focus()}}},true);
document.addEventListener('focusin',e=>{if(layer.classList.contains('is-open')&&!drawer.contains(e.target))(drawer.querySelector('.mc-image-preview-r3:not([hidden]) .mc-image-close-r3')||x).focus({preventScroll:true})},true);
function bind(){if(!originalSupport&&typeof window.mmhOpenSupportV1518==='function'){originalSupport=window.mmhOpenSupportV1518;window.mmhOpenSupportV1518=()=>open()}if(layer.classList.contains('is-open')&&!document.body.classList.contains('mmh-workspace-active'))close()}
new MutationObserver(bind).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
window.addEventListener('mmhvault:config-owner-changed',close);window.addEventListener('pagehide',close);
for(const event of ['mmhvault-language-change','languagechange'])window.addEventListener(event,()=>{labels()});
const viewport=window.visualViewport;function resizeDrawer(){if(!viewport)return;layer.style.setProperty('--mc-visible-height',Math.round(viewport.height)+'px');layer.style.setProperty('--mc-visible-top',Math.round(viewport.offsetTop)+'px')}if(viewport){viewport.addEventListener('resize',resizeDrawer);viewport.addEventListener('scroll',resizeDrawer);resizeDrawer()}
labels();bind();
})();
