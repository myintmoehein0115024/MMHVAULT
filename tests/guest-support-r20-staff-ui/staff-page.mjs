import {mountGuestDesk} from './guest-desk-ui.mjs';
import {createStaffBrowserClient} from './staff-browser-client.mjs';
// Release gate is compiled OFF. Do not replace with query parameter, local storage or user toggle.
const RELEASE_ENABLED=false;
const api=createStaffBrowserClient({enabled:RELEASE_ENABLED,fetcher:(...a)=>fetch(...a),makeId:()=>crypto.randomUUID()});
const $=id=>document.getElementById(id),set=(id,v)=>{$(id).textContent=v};
const node=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
const show=(id,v)=>{$(id).hidden=!v};
const detail=$('member-detail');
let operating=false,lastSelected=null,guestDesk=null;
function closeTools(){if(detail.open)detail.close();set('detail-uid','');set('detail-name','');show('quick-panel',false);$('quick').setAttribute('aria-expanded','false')}
function render(){
 const s=api.snapshot(),auth=s.stage==='authenticated',pending=s.stage==='mfa_pending',busy=operating||s.busy;
 if(!auth)guestDesk?.clear();
 show('login',!auth&&!pending);show('mfa',pending);show('desk',auth);show('logout',auth||pending);
 for(const id of ['account','password','start'])$(id).disabled=!RELEASE_ENABLED||busy||auth||pending;
 for(const id of ['code','verify','cancel'])$(id).disabled=!RELEASE_ENABLED||busy||!pending;
 $('logout').disabled=busy;$('refresh').disabled=busy||!auth;
 const t=s.threads.find(t=>t.id===s.selected);
 if(s.selected!==lastSelected||!auth){$('reply').value='';closeTools();lastSelected=s.selected}
 $('reply').disabled=busy||!t||s.uncertain;$('send').disabled=busy||!t||s.uncertain;
 $('detail').disabled=busy||!t;$('quick').disabled=busy||!t;
 show('more-list',auth&&s.nextList!==null);show('more-history',!!t&&s.nextHistory!==null);
 $('more-list').disabled=busy;$('more-history').disabled=busy;
 const query=$('query').value.trim().toLowerCase();$('threads').replaceChildren();
 if(auth)for(const th of s.threads.filter(x=>(x.uid+' '+x.nickname).toLowerCase().includes(query))){
  const b=node('button',th.nickname||'Member');b.type='button';b.disabled=busy;b.setAttribute('aria-pressed',String(th.id===s.selected));
  b.append(node('span','UID '+th.uid+(th.unread?' · '+th.unread+' unread':'')));
  b.onclick=()=>perform(()=>api.history(th.id));$('threads').append(b);
 }
 set('thread-title',t?t.nickname||('UID '+t.uid):'Select a conversation');$('messages').replaceChildren();
 if(auth&&t)for(const m of s.messages){
  const e=node('p',m.text);e.className='bubble '+m.sender;
  if(m.sender==='staff'){const v=node('small',m.read?'✓✓ Read':'✓ Sent · read not confirmed');v.className='receipt';e.append(v)}else if(!m.read){const v=node('button','Mark read');v.type='button';v.disabled=busy;v.onclick=()=>perform(()=>api.read(m.id));e.append(v)}
  $('messages').append(e);
 }
 guestDesk?.render();
}
const messages={closed:'Service not activated.',denied:'Access denied. Please sign in again.',conflict:'Conversation changed. Refresh before sending.',limited:'Too many requests. Try again later.',unavailable:'Service unavailable. No automatic retry.',uncertain:'Delivery is uncertain. Do not resend until reconciled.',logout_uncertain:'Server logout could not be confirmed.',invalid_response:'Invalid server response. Please contact Admin.',invalid:'Check your input or current selection.',busy:'An operation is already in progress.',stale:'Request discarded.'};
async function perform(fn){
 if(!RELEASE_ENABLED||operating)return;operating=true;render();
 try{const r=await fn();set('status',r.ok?'':messages[r.code]||'Operation unavailable.');if(api.snapshot().uncertain)set('status',messages.uncertain)}
 catch{set('status','Operation unavailable. No automatic retry.')}
 finally{operating=false;render()}
}
$('start').onclick=()=>perform(async()=>{const password=$('password').value;$('password').value='';return api.login($('account').value.trim().toLowerCase(),password)});
$('verify').onclick=()=>perform(async()=>{const code=$('code').value;$('code').value='';const v=await api.mfa(code);return v.ok?api.list():v});
$('logout').onclick=$('cancel').onclick=()=>perform(()=>api.logout());
$('refresh').onclick=()=>perform(()=>api.list());$('more-list').onclick=()=>perform(()=>api.list({more:true}));
$('more-history').onclick=()=>perform(()=>api.history(api.snapshot().selected,{more:true}));
$('query').oninput=render;
$('send').onclick=()=>perform(async()=>{const v=await api.send($('reply').value);if(v.ok){$('reply').value='';return api.history(api.snapshot().selected)}return v});
$('detail').onclick=()=>{const s=api.snapshot(),t=s.threads.find(x=>x.id===s.selected);if(!t||operating)return;set('detail-uid','UID: '+t.uid);set('detail-name','Nickname: '+t.nickname);detail.showModal()};
$('close-detail').onclick=()=>detail.close();
$('quick').onclick=()=>{if(!api.snapshot().selected||operating)return;const v=$('quick-panel').hidden;show('quick-panel',v);$('quick').setAttribute('aria-expanded',String(v))};
for(const text of ['Thank you for contacting MMHVAULT. How may I help?','感谢您联系 MMHVAULT，请问有什么可以帮助您？','MMHVAULT ကို ဆက်သွယ်ပေးသည့်အတွက် ကျေးဇူးတင်ပါသည်။ ဘာကူညီပေးရမလဲ။']){
 const b=node('button',text);b.type='button';b.onclick=()=>{if(!api.snapshot().selected||$('reply').disabled)return;$('reply').value=text;show('quick-panel',false);$('quick').setAttribute('aria-expanded','false');$('reply').focus()};$('quick-panel').append(b)
}
window.addEventListener('pagehide',()=>{api.invalidate();$('password').value='';$('code').value='';$('reply').value='';$('account').value='';$('query').value='';closeTools();render()});
window.addEventListener('pageshow',e=>{if(RELEASE_ENABLED&&e.persisted)perform(async()=>{const v=await api.status();return v.ok?api.list():v})});
guestDesk=mountGuestDesk({enabled:false,authenticated:()=>api.snapshot().stage==='authenticated',root:$('desk'),memberPanels:[$('desk').querySelector('.contacts'),$('desk').querySelector('.conversation')]});
render();if(RELEASE_ENABLED)perform(async()=>{const v=await api.status();return v.ok?api.list():v});

// UI-only theme preference; never affects release or auth state.
const themeSelect=$('theme');
function applyStaffTheme(){const value=themeSelect.value;if(value==='light'||value==='dark')document.documentElement.dataset.theme=value;else delete document.documentElement.dataset.theme;}
themeSelect.addEventListener('change',applyStaffTheme);applyStaffTheme();
