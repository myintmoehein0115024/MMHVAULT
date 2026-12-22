// R108 review-only. No runtime switch, no automatic network logout or production activation.
(function(root){
'use strict';
const BUILD=Object.freeze({enabled:true});
// R156: one workspace loader appearance; bounded retry and resumable secure boot.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function sessionStamp(s){
 try{const p=s.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'),c=JSON.parse(atob(p.padEnd(Math.ceil(p.length/4)*4,'=')));
 if(c.sub!==s.user.id||!UUID.test(c.session_id)||!['aal1','aal2'].includes(c.aal)||c.role!=='authenticated')return null;
 return s.user.id+':'+c.session_id.toLowerCase()+':'+c.aal;
 }catch{return null}
}

root.MMH114=Object.freeze({sessionStamp});
function createMonitor({stamp,session,status,visible,online,paint,revokeFiles,clock=Date.now,set=setTimeout,clear=clearTimeout,period=60000}){
 let epoch=0,identity=undefined,ever=null,flight=null,timer=null,dead=false,phase='checking',last=0,terminal=false,failures=0;
 const bootWaiters=new Set();
 function settleBoots(){
  for(const w of bootWaiters){
   const obsolete=dead||terminal||identity!==w.expected||!w.isCurrent();
   const ready=!obsolete&&phase==='active'&&visible()&&online()&&clock()-last<3000;
   if(obsolete||ready){bootWaiters.delete(w);w.resolve(ready)}
  }
 }
 const cancel=()=>{clear(timer);timer=null};
 const output=next=>{phase=next;if(next!=='active'&&next!=='signed-out')revokeFiles();paint(next);settleBoots()};
 // Brief network/visibility races remain masked; retry without calling them a sign-in change.
 const unavailable=()=>{failures++;output(failures<=2?'checking':'unavailable')};
 const schedule=(ms=period)=>{cancel();if(!dead&&!terminal&&identity!==null&&visible()&&online())timer=set(()=>check(),ms)};
 function observe(s){
  const next=s?stamp(s):null;
  if(s&&!next){epoch++;cancel();output('unavailable');schedule();return}
  if(next===identity)return;
  epoch++;identity=next;terminal=false;failures=0;cancel();
  if(ever&&next!==ever){terminal=true;output('reload');return}
  if(!next){output('signed-out');return}
  ever=next;output('checking');schedule(0);
 }
 function suspend(){
  // R143: cached financial content stays shielded across background/resume
  // until this exact session passes a fresh server check.
  epoch++;cancel();if(ever&&!terminal)output('checking');
 }
 async function check(){
  if(dead||terminal)return false;
  if(!visible()||!online()){suspend();return false}
  if(flight)return flight;
  cancel();const started=epoch;
  flight=(async()=>{
   try{
    const a=await session();if(dead||started!==epoch)return false;
    if(a.error)throw a.error;
    const s=a.data?.session,expected=s&&stamp(s);
    if(s&&!expected){output('unavailable');return false}
    if(identity!==expected){observe(s);return false}
    if(!expected){output('signed-out');return false}
    const result=await status();
    if(dead||started!==epoch||!visible()||!online())return false;
    const b=await session();
    if(dead||started!==epoch||!visible()||!online())return false;
    if(b.error)throw b.error;
    if(stamp(b.data?.session)!==expected){observe(b.data?.session);return false}
    last=clock();
    if(result?.error?.code==='PT401'&&result.error.message==='MMH_SESSION_REVOKED'){
     terminal=true;output('revoked');return false
    }
    if(result?.error?.code==='PT403'&&['MMH_SESSION_RESTRICTED','MMH_ADMIN_RESTRICTED'].includes(result.error.message)){
     output('restricted');return false
    }
    if(result?.error||result?.data!=='active'){unavailable();return false}
    failures=0;output('active');return true;
   }catch(_){if(!dead&&started===epoch){last=clock();unavailable()}return false}
  })().finally(()=>{flight=null;schedule(started!==epoch?0:failures===1?1000:failures===2?3000:period)});
  return flight;
 }
 async function beforeBoot(s,{waitForRecovery=false,isCurrent=()=>true}={}){
  const expected=stamp(s);
  if(!expected||!isCurrent())return false;
  observe(s);
  if(terminal||identity!==expected)return false;
  if(phase==='active'&&visible()&&online()&&clock()-last<3000)return isCurrent();
  if(waitForRecovery&&phase==='active')output('checking');
  if(!waitForRecovery){
   let ok=await check();
   if(!ok&&!terminal&&phase==='checking'&&identity===expected)ok=await check();
   return ok&&identity===expected&&!terminal&&isCurrent();
  }
  // Initial entry may be suspended while a tab is backgrounded. Keep its
  // secure boot pending instead of permanently converting recovery to reload.
  return new Promise(resolve=>{
   const w={expected,isCurrent,resolve};bootWaiters.add(w);settleBoots();
   if(bootWaiters.has(w)&&!flight&&visible()&&online())schedule(0);
  });
 }
 function wake(force=false){
  if(dead||terminal)return;
  if(!visible()||!online()){suspend();return}
  // A foreground transition never promotes checking to active on cached evidence.
  // Only check() may lift the shield after its server and identity checks.
  if(!force&&phase==='active'&&clock()-last<3000)return;
  schedule(0);
 }
 function stop(){dead=true;epoch++;cancel();settleBoots()}
 return {observe,suspend,check,beforeBoot,wake,stop,isQuietResume:()=>false,get phase(){return phase},get identity(){return identity}};
}
const copy={
 en:{checking:'Checking session…',unavailable:'Unable to verify your session.',restricted:'Access is restricted.',revoked:'This session has been signed out remotely.',reload:'Your sign-in has changed.',retry:'Retry',reenter:'Return to sign-in',refresh:'Reload securely'},
 zh:{checking:'正在验证会话…',unavailable:'暂时无法验证登录状态。',restricted:'当前会话访问受限。',revoked:'当前设备会话已被远程退出。',reload:'登录会话已变更。',retry:'重试',reenter:'返回登录',refresh:'安全刷新'},
 my:{checking:'ဝင်ရောက်မှုကို စစ်ဆေးနေသည်…',unavailable:'ဝင်ရောက်မှုကို အတည်မပြုနိုင်ပါ။',restricted:'ဝင်ရောက်ခွင့် ကန့်သတ်ထားသည်။',revoked:'ဤစက်၏ ဝင်ရောက်မှုကို အဝေးမှ ထွက်ထားပြီးဖြစ်သည်။',reload:'ဝင်ရောက်မှု ပြောင်းလဲသွားပါသည်။',retry:'ထပ်မံကြိုးစားပါ',reenter:'ပြန်လည်ဝင်ရောက်ရန်',refresh:'ပြန်ဖွင့်ရန်'}
};
function attach({client,files,admin=false,language=()=>document.documentElement.lang,login='login.html',logo='images/mmhvault-v2-auth-mark.webp'}){
 if(!BUILD.enabled)return null;
 const d=root.document;let dialog=null,style=null,monitor,leaving=false;
 function paint(phase){
  if(phase==='active'||phase==='signed-out'){
   if(dialog?.open)dialog.close();if(dialog)dialog.hidden=true;d.documentElement.removeAttribute('data-mmh108-shield');return;
  }
  d.documentElement.setAttribute('data-mmh108-shield','on');
  if(!dialog){
   style=d.createElement('style');style.textContent='html[data-mmh108-shield="on"] body *{visibility:hidden!important} html[data-mmh108-shield="on"] #mmh108Shield,html[data-mmh108-shield="on"] #mmh108Shield *{visibility:visible!important} #mmh108Shield{position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;border:0;padding:0;background:var(--mmh-r156-bg,#111720);color:var(--mmh-r156-text,#eef1f6);z-index:2147483647;text-align:center} #mmh108Shield::backdrop{background:var(--mmh-r156-bg,#111720)} #mmh108Shield[open]{display:grid;place-content:center;gap:14px;justify-items:center} #mmh108Shield .mmh108-mark{position:relative;display:grid;place-items:center;width:70px;height:70px} #mmh108Shield img{width:48px;height:48px;object-fit:contain;animation:none!important;transform:none!important} #mmh108Shield[data-phase="checking"] .mmh108-mark::after{content:"";position:absolute;inset:0;border:2px solid var(--mmh-r156-track,#526176);border-top-color:var(--mmh-r156-accent,#a9c0f1);border-right-color:var(--mmh-r156-accent,#a9c0f1);border-radius:50%;box-sizing:border-box;pointer-events:none;animation:mmh108Spin .95s linear infinite} #mmh108Shield[data-phase="checking"]{gap:0} #mmh108Shield[data-phase="checking"] p{position:absolute;width:1px;height:1px;padding:0;margin:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap} #mmh108Shield button[hidden]{display:none!important} @keyframes mmh108Spin{to{transform:rotate(360deg)}} @media(prefers-reduced-motion:reduce){#mmh108Shield[data-phase="checking"] .mmh108-mark::after{animation:none!important}} #mmh108Shield button{padding:10px 18px;border-radius:12px;border:1px solid currentColor;color:inherit;background:transparent}';d.head.append(style);
   dialog=d.createElement('dialog');dialog.id='mmh108Shield';dialog.setAttribute('aria-modal','true');dialog.addEventListener('cancel',e=>e.preventDefault());
   const img=d.createElement('img');img.src=logo;img.alt='MMHVAULT';const p=d.createElement('p');p.setAttribute('role','status');const button=d.createElement('button');button.type='button';
   button.addEventListener('click',async()=>{
    const now=monitor.phase;
    if(now==='reload'){root.location.reload();return}
    if(now==='revoked'){
     if(leaving)return;leaving=true;button.disabled=true;
     try{
      // No automatic logout; confirm the exact current local session again on explicit user action.
      const a=await client.auth.getSession();
      if(a.error)throw a.error;
      if(a.data?.session&&sessionStamp(a.data.session)!==monitor.identity){root.location.reload();return}
      if(a.data?.session){const r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error}
      root.location.replace(login);
     }catch(_){leaving=false;button.disabled=false}
     return;
    }
    monitor.wake(true);
   });
   const mark=d.createElement('span');mark.className='mmh108-mark';mark.append(img);dialog.append(mark,p,button);d.body.append(dialog);
  }
  const words=copy[String(language()||'en').split('-')[0]]||copy.en;
  dialog.dataset.phase=phase;dialog.querySelector('p').textContent=words[phase]||words.unavailable;
  const button=dialog.querySelector('button');button.textContent=phase==='revoked'?words.reenter:phase==='reload'?words.refresh:words.retry;button.hidden=phase==='checking';
  dialog.hidden=false;if(!dialog.open){try{dialog.showModal()}catch(_){dialog.setAttribute('open','')}}
 }
 const status=async()=>{
  const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),15000);
  try{let q=client.rpc('mmh_r108_session_status',{p_admin:admin});if(q.abortSignal)q=q.abortSignal(abort.signal);return await q}finally{clearTimeout(timeout)}
 };
 monitor=createMonitor({stamp:sessionStamp,session:()=>client.auth.getSession(),status,visible:()=>!d.hidden,online:()=>root.navigator.onLine!==false,paint,revokeFiles:()=>files?.closeAll()});
 paint('checking');
 client.auth.onAuthStateChange((_,s)=>monitor.observe(s));
 d.addEventListener('visibilitychange',()=>d.hidden?monitor.suspend():monitor.wake(true));
 root.addEventListener('pagehide',()=>monitor.suspend());
 root.addEventListener('pageshow',()=>monitor.wake(true));
 root.addEventListener('offline',()=>monitor.suspend());
 root.addEventListener('online',()=>monitor.wake(true));
 root.addEventListener('focus',()=>monitor.wake());
 monitor.wake(true);
 return {beforeBoot:(s,isCurrent)=>monitor.beforeBoot(s,{waitForRecovery:true,isCurrent}),wake:()=>{monitor.suspend();monitor.wake(true)},isQuietResume:()=>monitor.isQuietResume(),get phase(){return monitor.phase}};
}
const api=Object.freeze({BUILD,createMonitor,attach});root.MMH108=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);

