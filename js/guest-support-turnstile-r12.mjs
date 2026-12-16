// R12: standalone guest-only Turnstile adapter. No default sitekey, no login reuse.
// The calling page must supply a reviewed public sitekey and matching server validation.
const SCRIPT='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let pending=null;
export function loadTurnstile({doc=globalThis.document,win=globalThis.window}={}){
 if(typeof win?.turnstile?.render==='function')return Promise.resolve(win.turnstile);
 if(pending)return pending;
 pending=new Promise((resolve,reject)=>{
  const s=doc.createElement('script');s.src=SCRIPT;s.async=true;
  let settled=false;
  const finish=(ok)=>{if(settled)return;settled=true;clearTimeout(timer);s.onload=s.onerror=null;if(ok)resolve(win.turnstile);else{s.remove();reject(Error('verification_unavailable'))}};
  const timer=setTimeout(()=>finish(false),12000);
  s.onload=()=>finish(typeof win?.turnstile?.render==='function');
  s.onerror=()=>finish(false);
  doc.head.append(s);
 }).catch(e=>{pending=null;throw e});
 return pending;
}
export function createGuestChallenge({sitekey,load=loadTurnstile,language=()=> 'auto',theme=()=> 'auto'}={}){
 if(typeof sitekey!=='string'||!/^[a-zA-Z0-9_-]{10,100}$/.test(sitekey)||sitekey.startsWith('1x')||sitekey.startsWith('2x')||sitekey.startsWith('3x'))throw Error('invalid_guest_sitekey');
 function mount(container,onToken,onInvalid){
  const handle={active:true,id:null,api:null};
  const invalidate=()=>{if(handle.active)onInvalid()};
  Promise.resolve().then(load).then(api=>{
   if(!handle.active)return;
   handle.api=api;
   handle.id=api.render(container,{sitekey,action:'guest_support',theme:theme(),language:language(),size:'flexible','response-field':false,
    callback:token=>{if(handle.active&&typeof token==='string'&&token.length>0&&token.length<=2048)onToken(token);else invalidate()},
    'expired-callback':()=>{invalidate();if(handle.active&&handle.id!==null)try{api.reset(handle.id)}catch{}},
    'timeout-callback':invalidate,'error-callback':()=>{invalidate();return false}
   });
  }).catch(invalidate);
  return handle;
 }
 function remove(handle){if(!handle)return;handle.active=false;if(handle.api&&handle.id!==null)try{handle.api.remove(handle.id)}catch{}}
 return Object.freeze({mount,remove});
}
export async function runGuestChallengeTests(){
 let n=0;const ck=(a,b)=>{if(a!==b)throw Error('expected '+b+' got '+a);n++};
 let options,removed=0,reset=0,rendered=0,tokens=[],invalid=0;
 const api={render:(el,o)=>{options=o;rendered++;return 'widget-1'},remove:()=>removed++,reset:()=>reset++};
 const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};
 const c=createGuestChallenge({sitekey:'fixture-public-sitekey',load:async()=>api});
 const h=c.mount({},t=>tokens.push(t),()=>invalid++);await tick();
 ck(rendered,1);ck(options.action,'guest_support');ck(options['response-field'],false);
 options.callback('sample');ck(tokens[0],'sample');
 options['expired-callback']();ck(invalid,1);ck(reset,1);
 options.callback('');ck(invalid,2);options['error-callback']();ck(invalid,3);
 c.remove(h);ck(removed,1);options.callback('late');ck(tokens.length,1);
 const closed=c.mount({},t=>tokens.push(t),()=>invalid++);c.remove(closed);await tick();ck(rendered,1);
 const bad=createGuestChallenge({sitekey:'fixture-public-sitekey',load:async()=>{throw Error('offline')}});
 bad.mount({},()=>{},()=>invalid++);await tick();ck(invalid,4);
 try{createGuestChallenge({sitekey:''});throw Error('unexpected')}catch(e){ck(e.message,'invalid_guest_sitekey')}
 try{createGuestChallenge({sitekey:'1x00000000000000000000AA'});throw Error('unexpected')}catch(e){ck(e.message,'invalid_guest_sitekey')}
 return n;
}
