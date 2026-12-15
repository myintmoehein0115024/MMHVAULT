// R42 public user UI candidate. No backend or production activation.
// No storage, fingerprinting, real member authentication, or unapproved contact collection.
import {createBrowserPost,createGuestClient} from './guest-support-client-r7.mjs';
import {createGuestChallenge} from './guest-support-turnstile-r12.mjs';
const emojis=['😀','😊','🙏','👍','❤️','✨','🎉','😅','😢','😕','🤔','👌','✅','📷','💳','💰','📱','💻','🔄','⚠️','❓','👋','🙌','💬','😂','😁','😃','😄','😆','😉','😍','🥰','😎','🙂','🙃','😇','😋','😮','😯','😳','😭','😔','😴','😤','😠','😬','🤗','🤩','🥳','🫡','👀','🤝','👏','✌️','👎','💪','🤞','👈','👉','☝️','✋','💙','💚','💛','💜','🤍','💔','⭐','🌟','🔥','💯','❌','ℹ️','❗','🔔','🔒','🔑','📎','📄','📅','⏰','💵','🧾','📊','📈','🏦','🛒','🎁','🐱','🐶','🌻','🌈','☀️','🌙','🍀','🍎','🍔','☕','🍰','⚽','🎮','🚗','✈️','🏠','🌍'];
const words={
en:{contact:'Contact support',title:'MMHVAULT Support',unavailable:'Guest support is not available yet.',email:'Email',name:'Name (optional)',verify:'Start chat',checking:'Checking your device…',welcome:'Welcome to MMHVAULT support. Never share passwords or recovery codes.',message:'Type a message…',photo:'Photo',emoji:'Emoji',send:'Send',close:'Close',remove:'Remove photo',limit:'Up to 3 JPEG, PNG or WebP images; 3 MB each, 3.9 MB total.',retry:'Unable to complete the request. Please try again.',security:'Complete the security check first.',forget:'Forget this device',confirm:'Forget this device? You will need to verify again.',guest:'Guest',waiting:'Your message has been sent. Please wait for a support reply.',retention:'Messages are visible for 24 hours. Support retains them for up to 72 hours.'},
zh:{contact:'联系客服',title:'MMHVAULT 人工客服',unavailable:'访客客服暂未开放。',email:'邮箱',name:'昵称（可选）',verify:'开始聊天',checking:'正在检查设备…',welcome:'欢迎联系 MMHVAULT 客服。请勿发送密码或恢复密钥。',message:'输入消息…',photo:'图片',emoji:'表情',send:'发送',close:'关闭',remove:'移除图片',limit:'最多3张 JPEG、PNG 或 WebP 图片，每张不超过3 MB，合计不超过3.9 MB。',retry:'请求未完成，请重试。',security:'请先完成人机验证。',forget:'忘记此设备',confirm:'忘记此设备？再次联系时需要验证。',guest:'访客',waiting:'消息已发送，请等待客服回复。',retention:'用户端显示最近24小时消息，客服最多保留72小时。'},
my:{contact:'အကူအညီရယူရန်',title:'MMHVAULT အကူအညီ',unavailable:'ဧည့်သည်အကူအညီ မရနိုင်သေးပါ။',email:'အီးမေးလ်',name:'အမည် (မဖြည့်လည်းရ)',verify:'စကားပြောရန်',checking:'စက်ကို စစ်ဆေးနေသည်…',welcome:'MMHVAULT အကူအညီမှ ကြိုဆိုပါသည်။ စကားဝှက်နှင့် ပြန်လည်ရယူရေးကုဒ် မပေးပါနှင့်။',message:'စာရိုက်ပါ…',photo:'ပုံ',emoji:'Emoji',send:'ပို့ရန်',close:'ပိတ်ရန်',remove:'ပုံဖယ်ရန်',limit:'JPEG၊ PNG သို့မဟုတ် WebP ပုံ ၃ ပုံအထိ၊ တစ်ပုံ ၃ MB၊ စုစုပေါင်း ၃.၉ MB အထိ။',retry:'မပြီးမြောက်ပါ။ ထပ်ကြိုးစားပါ။',security:'လုံခြုံရေး စစ်ဆေးမှု အရင်လုပ်ပါ။',forget:'ဤစက်ကို မမှတ်ထားရန်',confirm:'ဤစက်ကို မမှတ်ထားတော့ပါက နောက်တစ်ကြိမ် စစ်ဆေးရပါမည်။',guest:'ဧည့်သည်',waiting:'စာပို့ပြီးပါပြီ။ အကြောင်းပြန်မှုကို စောင့်ပါ။',retention:'စာများကို ၂၄ နာရီ မြင်နိုင်ပြီး အကူအညီဌာနတွင် ၇၂ နာရီအထိ သိမ်းထားသည်။'}};
const r42Words={
en:{intro:'Contact us without signing in. Enter your email and complete the security check.',identity:'Your email identifies your guest conversation. It is not verified as yours.',closed:'Guest chat is not open yet. No message or email will be submitted.',retryCheck:'Security check unavailable. Close and reopen to retry.',privacy:'Do not share passwords, recovery codes or financial records.'},
zh:{intro:'无需登录账号。填写邮箱并完成人机验证，即可联系客服。',identity:'客服将通过您填写的邮箱识别会话；此处不验证邮箱归属。',closed:'访客客服暂未开放。不会提交邮箱或发送消息。',retryCheck:'人机验证暂不可用，请关闭后重新打开。',privacy:'请勿提供密码、恢复密钥或个人财务记录。'},
my:{intro:'အကောင့်ဝင်ရန် မလိုပါ။ အီးမေးလ်ဖြည့်ပြီး လုံခြုံရေးစစ်ဆေးမှု ပြုလုပ်ပါ။',identity:'ဧည့်သည်စကားဝိုင်းကို အီးမေးလ်ဖြင့် ခွဲခြားမည်။ အီးမေးလ်ပိုင်ဆိုင်မှုကို အတည်မပြုပါ။',closed:'ဧည့်သည်စကားဝိုင်း မဖွင့်သေးပါ။ အီးမေးလ်နှင့် စာများ မပို့ပါ။',retryCheck:'လုံခြုံရေးစစ်ဆေးမှု မရနိုင်ပါ။ ပိတ်ပြီး ပြန်ဖွင့်ပါ။',privacy:'စကားဝှက်၊ ပြန်လည်ရယူရေးကုဒ်နှင့် ကိုယ်ရေးဘဏ္ဍာရေးမှတ်တမ်း မပေးပါနှင့်။'}};
const icon={headset:'M3 14v-3a9 9 0 0 1 18 0v3M3 13a2 2 0 0 1 2-2h2v7H5a2 2 0 0 1-2-2Zm18 0a2 2 0 0 0-2-2h-2v7h2a2 2 0 0 0 2-2Zm-2 5c0 3-3 4-7 4',send:'M5 12h14M12 5l7 7-7 7',photo:'M3 3h18v18H3zM3 18l5-5 4 4 4-6 5 5M8 8h.01'};
function svg(name){const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(s.namespaceURI,'path');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('fill','none');s.setAttribute('stroke','currentColor');s.setAttribute('stroke-width','1.7');s.setAttribute('stroke-linecap','round');s.setAttribute('stroke-linejoin','round');s.setAttribute('aria-hidden','true');p.setAttribute('d',icon[name]);s.append(p);return s}
export function mountGuestSupport({host=document.body,enabled=false,challenge=null,post=null}={}){
 if(document.getElementById('mmhGuestSupportR7'))return null;
 const root=document.createElement('div');root.id='mmhGuestSupportR7';host.append(root);
 const $=id=>root.querySelector('[data-gs="'+id+'"]');
 const lang=()=>{const l=(document.documentElement.lang||'en').toLowerCase();return l.startsWith('zh')?'zh':/^(my|mm)/.test(l)?'my':'en'};
 const t=k=>r42Words[lang()][k]||words[lang()][k]||r42Words.en[k]||words.en[k]||k;
 const el=(tag,attrs={})=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n};
 const make=(tag,id,attrs={})=>el(tag,{'data-gs':id,...attrs});
 const button=(id,key,graphic)=>{const b=make('button',id,{type:'button','data-label':key});if(graphic)b.append(svg(graphic));else if(key==='close')b.textContent='×';else if(key==='emoji')b.textContent='😊';else b.dataset.text=key;return b};
 const entry=button('entry','contact','headset');entry.className='gs-entry';root.append(entry);
 const dialog=make('dialog','dialog',{'aria-labelledby':'mmhGsR7Title'});dialog.className='gs-dialog';
 const head=el('header',{class:'gs-head'}),brand=el('div',{class:'gs-brand'}),mark=el('img',{src:'/images/mmhvault-v2-auth-mark.webp',alt:'',width:'36',height:'36'}),title=make('strong','title',{id:'mmhGsR7Title','data-text':'title'});brand.append(mark,title);head.append(brand,button('close','close'));dialog.append(head);
 const main=make('div','main',{class:'gs-main'}),notice=make('p','notice',{role:'status',class:'gs-note'});main.append(notice);dialog.append(main);
 const form=make('form','verifyForm',{hidden:''});form.append(el('p',{'data-text':'intro',class:'gs-intro'}));
 for(const [id,key,type,max] of [['email','email','email',254]]){const lab=el('label'),span=el('span',{'data-text':key}),input=make('input',id,{type,maxlength:max,autocomplete:id==='email'?'email':'nickname'});if(id==='email')input.required=true;lab.append(span,input);form.append(lab)}
 const captcha=make('div','captcha');const verify=make('button','verify',{type:'submit','data-text':'verify',disabled:''});form.append(el('small',{'data-text':'identity',class:'gs-identity'}),captcha,verify,el('small',{'data-text':'privacy',class:'gs-identity'}));main.append(form);
 const thread=make('section','thread',{hidden:'',role:'log','aria-live':'polite'}),welcome=el('p',{'data-text':'welcome',class:'gs-note'}),messages=make('div','messages');thread.append(welcome,messages);main.append(thread);
 const compose=make('section','compose',{hidden:'',class:'gs-compose'}),emojiPanel=make('div','emojiPanel',{class:'gs-emojis',hidden:''}),previews=make('div','previews',{class:'gs-previews'}),row=el('div',{class:'gs-row'}),input=make('input','files',{type:'file',accept:'image/jpeg,image/png,image/webp',multiple:'',hidden:''}),message=make('textarea','message',{rows:'1',maxlength:'4000','data-placeholder':'message'}),send=button('send','send','send');
 row.append(button('emoji','emoji'),button('photo','photo','photo'),input,message,send);const status=make('p','status',{class:'gs-status',role:'status'}),foot=el('div',{class:'gs-foot'});foot.append(el('small',{'data-text':'retention'}),button('forget','forget'));compose.append(emojiPanel,previews,row,status,foot);dialog.append(compose);root.append(dialog);
 const photoDialog=make('dialog','imageDialog',{class:'gs-image-dialog','aria-label':'Image preview'}),full=make('img','fullPhoto',{alt:''});photoDialog.append(button('imageClose','close'),full);root.append(photoDialog);
 let lastVerified=false,client=null,selected=[],urls=[],photoUrl=null,poll=null,challengeToken='',widget=null,renderKey='',generation=0,previous=null;
 const showStatus=k=>status.textContent=k?t(k):'';
 function translate(){for(const n of root.querySelectorAll('[data-text]'))n.textContent=t(n.dataset.text);for(const n of root.querySelectorAll('[data-label]'))n.setAttribute('aria-label',t(n.dataset.label));message.placeholder=t('message');if(!enabled)notice.textContent=t('closed')}
 function release(){for(const u of urls)URL.revokeObjectURL(u);urls=[];previews.replaceChildren();if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=null;full.removeAttribute('src')}
 function resetDraft(){selected=[];input.value='';message.value='';release();updateSend()}
 function updateSend(){send.disabled=!client?.state().verified||client.state().sending||(!message.value.trim()&&!selected.length)}
 function previewsRender(){for(const u of urls)URL.revokeObjectURL(u);urls=[];previews.replaceChildren();selected.forEach((file,i)=>{const box=el('div',{class:'gs-thumb'}),img=el('img',{alt:file.name}),u=URL.createObjectURL(file),b=el('button',{type:'button','aria-label':t('remove')});urls.push(u);img.src=u;b.textContent='×';b.onclick=()=>{selected.splice(i,1);previewsRender();updateSend()};box.append(img,b);previews.append(box)})}
 function render(s){
  if(!dialog.open)return;
  if(lastVerified&&!s.verified){generation++;stopPoll();resetDraft();removeWidget();if(photoDialog.open)photoDialog.close();emojiPanel.hidden=true;showStatus('')}
  lastVerified=s.verified;
  if(s.blocked){stopPoll();removeWidget();form.hidden=true;thread.hidden=true;compose.hidden=true;notice.hidden=false;notice.textContent=t('retry');return}
  form.hidden=s.verified||s.loading;thread.hidden=!s.verified;compose.hidden=!s.verified;notice.hidden=s.verified||!s.loading;
  if(s.loading&&!s.verified)notice.textContent=t('checking');
  message.disabled=s.sending;for(const n of [$('photo'),$('emoji'),$('forget')])n.disabled=s.sending;updateSend();
  if(s.verified&&widget)removeWidget();
  if(!s.verified&&!s.loading&&!widget&&challenge){try{widget=challenge.mount(captcha,v=>{challengeToken=v||'';verify.disabled=!challengeToken;notice.hidden=true},()=>{challengeToken='';verify.disabled=true;notice.hidden=false;notice.textContent=t('retryCheck')})||null}catch{notice.hidden=false;notice.textContent=t('retry')}}
  const key=JSON.stringify(s.messages);
  if(key===renderKey)return;renderKey=key;const atBottom=main.scrollHeight-main.scrollTop-main.clientHeight<90;messages.replaceChildren();
  for(const m of s.messages){const b=el('article',{class:'gs-bubble '+(m.side==='guest'?'gs-self':'gs-staff')}),txt=el('div'),time=el('time');txt.textContent=m.text;time.textContent=new Date(m.createdAt).toLocaleString(lang()==='my'?'my-MM':lang(),{dateStyle:'medium',timeStyle:'short'});b.append(txt);for(const p of m.photos){const pb=el('button',{type:'button',class:'gs-photo-link','aria-label':t('photo')});pb.textContent='▧ '+t('photo');pb.onclick=async()=>{const g=generation;try{const blob=await client.photo(p.id);if(g!==generation||!dialog.open)return;if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=URL.createObjectURL(blob);full.src=photoUrl;photoDialog.showModal()}catch{showStatus('retry')}};b.append(pb)}b.append(time);messages.append(b)}if(atBottom)main.scrollTop=main.scrollHeight;
 }
 function stopPoll(){if(poll)clearTimeout(poll);poll=null}
 function schedule(){stopPoll();if(!dialog.open||!client?.state().verified||document.hidden||!navigator.onLine)return;poll=setTimeout(async()=>{try{await client.refresh()}catch{}schedule()},5000)}
 function removeWidget(){if(widget){try{challenge.remove(widget)}catch{}widget=null}challengeToken='';verify.disabled=true}
 async function open(){if(dialog.open)return;previous=document.activeElement;generation++;translate();dialog.showModal();if(!enabled||!challenge){notice.hidden=false;notice.textContent=t('closed');form.hidden=false;$('email').disabled=true;verify.disabled=true;captcha.hidden=true;return}try{$('email').disabled=false;captcha.hidden=false;if(!client)client=createGuestClient({post:post||createBrowserPost({apiOrigin:'https://support.mmhvault.com',pageOrigin:location.origin}),onState:render});await client.show();schedule()}catch(e){removeWidget();form.hidden=true;notice.hidden=false;notice.textContent=t(e?.code==='guest_support_unavailable'?'unavailable':'retry')}}
 entry.onclick=open;$('close').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{generation++;lastVerified=false;stopPoll();removeWidget();if(photoDialog.open)photoDialog.close();client?.close();resetDraft();form.hidden=true;thread.hidden=true;compose.hidden=true;emojiPanel.hidden=true;renderKey='';messages.replaceChildren();$('email').value='';showStatus('');previous?.focus()});
 form.onsubmit=async e=>{e.preventDefault();if(!client||!challengeToken)return;verify.disabled=true;try{await client.verify({email:$('email').value,name:'',captcha:challengeToken});removeWidget();$('email').value='';schedule();message.focus()}catch{removeWidget();notice.hidden=false;notice.textContent=t('retry');render(client.state())}};
 for(const v of emojis){const b=el('button',{type:'button','aria-label':'Emoji '+v});b.textContent=v;b.onclick=()=>{const s=message.selectionStart,e=message.selectionEnd;if(message.value.length-(e-s)+v.length<=4000){message.setRangeText(v,s,e,'end');message.focus();updateSend()}};emojiPanel.append(b)}
 $('emoji').onclick=()=>{emojiPanel.hidden=!emojiPanel.hidden};$('photo').onclick=()=>input.click();input.onchange=()=>{const files=Array.from(input.files||[]);input.value='';if(files.length>3||files.reduce((n,f)=>n+f.size,0)>3900000||files.some(f=>!/^image\/(jpeg|png|webp)$/.test(f.type)||f.size<1||f.size>3145728)){showStatus('limit');return}selected=files;previewsRender();updateSend();showStatus('')};message.oninput=updateSend;
 async function submit(){if(send.disabled||!client)return;try{client.setDraft(message.value,selected);if(await client.send()){resetDraft();emojiPanel.hidden=true;showStatus('waiting');main.scrollTop=main.scrollHeight}}catch{showStatus('retry')}schedule()}
 send.onclick=submit;message.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();submit()}});
 $('imageClose').onclick=()=>photoDialog.close();photoDialog.addEventListener('close',()=>{if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=null;full.removeAttribute('src')});
 $('forget').onclick=async()=>{if(!globalThis.confirm(t('confirm')))return;try{await client.forget();}catch{showStatus('retry')}};
 window.addEventListener('mmhvault-language-change',translate);new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});document.addEventListener('visibilitychange',schedule);window.addEventListener('online',schedule);window.addEventListener('offline',stopPoll);translate();
 return {open};
}
// Production integrations must explicitly enable via a reviewed deployment, not URL flags.
const LIVE_GUEST_SUPPORT=false; // Explicit release gate: no collection while closed.
if(typeof document!=='undefined'){
 const theme=()=>document.documentElement.dataset.mmhLoginTheme==='light'||document.documentElement.dataset.theme==='light'?'light':'dark';
 const challenge=LIVE_GUEST_SUPPORT?createGuestChallenge({sitekey:'0x4AAAAAAGvt-fPy96VI4UUw',theme,language:()=> 'auto'}):null;
 mountGuestSupport({enabled:LIVE_GUEST_SUPPORT,challenge});
}
