'use strict';
// Actual Supabase browser SDK, isolated in-memory storage per independent tab.
const STAGE='https://ldivswlhtgmznzwhzsoi.supabase.co';
let sdk=null,guard=null;
const subscribers=[];
const db={auth:{getUser:()=>sdk?sdk.auth.getUser():Promise.resolve({data:{user:null}}),getSession:()=>sdk?sdk.auth.getSession():Promise.resolve({data:{session:null}}),onAuthStateChange(fn){subscribers.push(fn);return {data:{subscription:{unsubscribe(){const i=subscribers.indexOf(fn);if(i>=0)subscribers.splice(i,1)}}}}},signOut:opts=>sdk.auth.signOut(opts)},rpc:(name,args)=>sdk.rpc(name,args)};
const by=id=>document.getElementById(id);
by('loginForm').addEventListener('submit',async e=>{
 e.preventDefault();if(sdk)return;
 const email=by('email').value.trim(),key=by('key').value,pass=by('password').value;
 if(!/^r110-[ab]@example\.invalid$/.test(email)||!(/^sb_publishable_/.test(key)||key.startsWith('ey'))){by('loginMessage').textContent='仅支持 R110 合成账号和 staging publishable key';return}
 by('loginButton').disabled=true;by('password').value='';by('key').value='';by('loginMessage').textContent='登录中…';
 try{
  sdk=supabase.createClient(STAGE,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'r110-independent-tab'}});
  const result=await sdk.auth.signInWithPassword({email,password:pass});
  if(result.error||!result.data?.session)throw Error('fixture sign-in failed');
  const session=result.data.session;if(!['11000000-0000-4000-8000-0000000000a1','11000000-0000-4000-8000-0000000000b1'].includes(session.user.id))throw Error('fixture scope mismatch');
  sdk.auth.onAuthStateChange((event,s)=>subscribers.forEach(fn=>fn(event,s)));
  guard=MMH108.attach({client:db,files:{closeAll(){/* No attachment access or download in this QA host. */}},logo:'images/mmhvault-v2-auth-mark.webp',language:()=> 'zh',login:'./'});
  subscribers.forEach(fn=>fn('INITIAL_SESSION',session));
  if(!await guard.beforeBoot(session))throw Error('initial session verification unavailable');
  by('signin').hidden=true;by('workspace').hidden=false;by('settings').classList.add('active');
 }catch(_){by('loginMessage').textContent='无法登录或核验合成会话。请刷新此隔离页面。';}
});
by('showDraft').onclick=()=>by('draftDialog').showModal();
by('closeDraft').onclick=()=>by('draftDialog').close();
by('refreshSessions').onclick=()=>{const a=by('settings');a.classList.remove('active');setTimeout(()=>a.classList.add('active'),50)};
