'use strict';
// QA response replay ONLY: no real backend or SDK authentication.
const by=id=>document.getElementById(id);
let device=null,session=null,guard=null;
const subscribers=[];
// Deterministic response replay only. No network, not real backend or SDK authentication.
const user='11000000-0000-4000-8000-0000000000a1',ids={A:'11000000-0000-4000-8000-000000000aa1',B:'11000000-0000-4000-8000-000000000aa2'};
const stateKey='mmh-r110-replay-v1-a-revoked';
const revoked=()=>localStorage.getItem(stateKey)==='yes';
const ok=data=>({data,error:null}),fail=(code,message)=>({data:null,error:{code,message}});
const service=async(op,params={})=>{
 if(!device)return fail('UNAVAILABLE','Not started');
 if(op==='identity')return ok({id:user,sid:ids[device],aal:'aal1'});
 if(device==='A'&&revoked())return fail('PT401','MMH_SESSION_REVOKED');
 if(op==='status')return ok('active');
 if(op==='list')return ok([device,device==='A'?'B':'A'].filter(x=>!(x==='A'&&revoked())).map(x=>({session_ref:ids[x],current_device:x===device,device_os:x==='A'?'iPhone':'macOS',browser:x==='A'?'Safari':'Chrome',signed_in_at:'2026-12-19T00:00:00Z',last_refresh_at:'2026-12-19T00:01:00Z',session_ip:null})));
 if(op==='revoke'&&device==='B'&&params.actor===ids.B&&params.target===ids.A){if(revoked())return ok('not_found');localStorage.setItem(stateKey,'yes');return ok('revoked')}
 return fail('42501','session_target_not_authorized');
};
const db={auth:{getUser:async()=>({data:{user:session?.user||null}}),getSession:async()=>({data:{session}}),onAuthStateChange(fn){subscribers.push(fn);return {data:{subscription:{unsubscribe(){const i=subscribers.indexOf(fn);if(i>=0)subscribers.splice(i,1)}}}}},async signOut(opts){if(opts?.scope!=='local')return {error:{code:'SCOPE'}};session=null;subscribers.forEach(fn=>fn('SIGNED_OUT',null));return {error:null}}},rpc:(name,args={})=>{
 if(name==='mmh_r108_session_status'&&args.p_admin===false)return service('status');
 if(name==='mmh_r110_list_login_devices')return service('list');
 if(name==='mmh_r110_revoke_login_device')return service('revoke',{actor:args.p_actor_session,target:args.p_target_session});
 return Promise.resolve({error:{code:'PGRST202'}});
}};
async function start(which){
 if(device)return;device=which;by('startA').disabled=by('startB').disabled=true;
 by('loginMessage').textContent='正在连接隔离会话…';
 const r=await service('identity');if(r.error||!r.data){by('loginMessage').textContent='测试会话不可用。';return}
 const {id,sid,aal}=r.data;
 // Deliberately not a signed JWT and cannot authorize any external request; used only by candidate sessionStamp.
 const payload=btoa(JSON.stringify({sub:id,session_id:sid,aal,role:'authenticated'})).replace(/=+$/,'').replace(/\+/g,'-').replace(/\//g,'_');
 session={user:{id},access_token:'QA_ONLY.'+payload+'.NOT_A_SIGNATURE'};
 guard=MMH108.attach({client:db,files:{closeAll(){}},logo:'images/mmhvault-v2-auth-mark.webp',language:()=> 'zh',login:'./'});
 subscribers.forEach(fn=>fn('INITIAL_SESSION',session));
 if(!await guard.beforeBoot(session)){by('loginMessage').textContent='会话核验失败。';return}
 by('signin').hidden=true;by('workspaceStatus').textContent='测试工作区 · 设备 '+which;by('workspace').hidden=false;by('settings').classList.add('active');
}
by('startA').onclick=()=>start('A');by('startB').onclick=()=>start('B');
by('showDraft').onclick=()=>by('draftDialog').showModal();
by('closeDraft').onclick=()=>by('draftDialog').close();
by('refreshSessions').onclick=()=>{const a=by('settings');a.classList.remove('active');setTimeout(()=>a.classList.add('active'),50)};
