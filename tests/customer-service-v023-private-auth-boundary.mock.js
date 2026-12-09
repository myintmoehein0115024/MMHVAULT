'use strict';
// Non-deployed synthetic reference only. Never connect these fixtures to actual credentials.
// Server-owned adapters must provide trusted ingress, atomic rate reservation, independent
// admin authorization, credential verification and opaque portal sessions.
function createBoundary({enabled=false,origin,ingress,reserve,authenticate,session,admin,manage,operate,signout}={}){
 const ready=()=>enabled===true&&typeof origin==='string'&&origin.startsWith('https://')&&[ingress,reserve,authenticate,session,admin,manage,operate,signout].every(x=>typeof x==='function');
 const response=(status,body,cookie)=>({status,headers:{'Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff',...(cookie?{'Set-Cookie':cookie}:{})},body});
 const denied=()=>response(403,{error:'access_denied'}),closed=()=>response(503,{error:'service_unavailable'});
 const id=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{1,31}$/.test(x);
 const pwd=x=>typeof x==='string'&&x.length>=1&&x.length<=256;
 const opaque=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(x);
 const cookie=x=>'__Host-mmh_staff='+x+'; Path=/; Secure; HttpOnly; SameSite=Strict';
 const routes={login:['account','password'],logout:[],list:[],detail:['threadId'],reply:['threadId','revision','operationId','text'],admin_create:['account','password','displayName','operationId'],admin_reset:['staffId','password','revision','operationId'],admin_disable:['staffId','revision','operationId'],admin_enable:['staffId','revision','operationId']};
 function valid(route,b){
  if(!Object.hasOwn(routes,route)||!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==routes[route].length||Object.keys(b).some(k=>!routes[route].includes(k)))return false;
  if(route==='login')return id(b.account)&&pwd(b.password);
  if(route==='logout'||route==='list')return true;
  if(route==='detail')return id(b.threadId);
  if(route==='reply')return id(b.threadId)&&id(b.operationId)&&Number.isSafeInteger(b.revision)&&b.revision>0&&typeof b.text==='string'&&b.text.trim().length>0&&b.text.length<=2000;
  if(!id(b.operationId))return false;
  if(route==='admin_create')return id(b.account)&&pwd(b.password)&&typeof b.displayName==='string'&&b.displayName.trim().length>0&&b.displayName.length<=60;
  return id(b.staffId)&&Number.isSafeInteger(b.revision)&&b.revision>0&&(route!=='admin_reset'||pwd(b.password));
 }
 return async function handle(req){
  if(!ready())return closed();
  if(!req||req.method!=='POST'||req.origin!==origin)return denied();
  if(req.contentType!=='application/json'||typeof req.body!=='string'||req.body.length>8192)return response(400,{error:'invalid_request'});
  let b;try{b=JSON.parse(req.body)}catch(_){return response(400,{error:'invalid_request'})}
  const route=req.route;if(!valid(route,b))return response(400,{error:'invalid_request'});
  try{
   const ip=await ingress(req);if(!ip||ip.trusted!==true||typeof ip.key!=='string'||!ip.key)return denied();
   if(route==='login'){
    // Reserve before provider call, including unknown accounts; no automatic retry.
    if(await reserve({account:b.account,ipKey:ip.key})!==true)return response(429,{error:'try_later'});
    const v=await authenticate({account:b.account,password:b.password,ipKey:ip.key});
    if(!v||v.ok!==true||v.mfaVerified!==true||!opaque(v.portalSession))return denied();
    // Never return provider JWT, refresh token, password, user record or IP.
    return response(200,{ok:true},cookie(v.portalSession));
   }
   if(route.startsWith('admin_')){
    // Admin context is independent of staff portal cookie and request JSON.
    const a=await admin(req);
    if(!a||a.verified!==true||a.aal!==2||a.role!=='admin'||!id(a.actorId))return denied();
    const out=await manage({actorId:a.actorId,route,command:b,ipKey:ip.key});
    // Real adapter must lock admission before provider mutation and reconcile uncertain outcomes.
    if(out?.pending===true)return response(409,{error:'operation_pending'});
    if(out?.ok!==true)return denied();
    return response(200,{ok:true});
   }
   if(!opaque(req.portalCookie))return denied();
   const s=await session({portalSession:req.portalCookie,ipKey:ip.key});
   if(!s||s.ok!==true||!id(s.staffId))return denied();
   if(route==='logout'){await signout({portalSession:req.portalCookie,staffId:s.staffId});return response(200,{ok:true},cookie('')+'; Max-Age=0')}
   // Adapter must repeat current session/grant/IP/assignment checks atomically with each action.
   const out=await operate({staffId:s.staffId,portalSession:req.portalCookie,ipKey:ip.key,route,command:b});
   if(out?.ok!==true)return denied();
   if(route==='list'){
    if(!Array.isArray(out.threads)||out.threads.length>50||out.threads.some(x=>!id(x?.id)||typeof x.uid!=='string'||x.uid.length>32))return closed();
    return response(200,{threads:out.threads.map(({id,uid})=>({id,uid}))});
   }
   if(route==='detail'){
    const d=out.detail;if(!d||d.id!==b.threadId||typeof d.uid!=='string'||d.uid.length>32||!(d.nickname===null||typeof d.nickname==='string'&&d.nickname.length<=40))return closed();
    return response(200,{detail:{id:d.id,uid:d.uid,nickname:d.nickname}});
   }
   if(!Number.isSafeInteger(out.revision)||out.revision<1)return closed();
   return response(200,{ok:true,revision:out.revision});
  }catch(_){return closed()}
 };
}
// Synthetic bounded fixed-window reservation. Real deployment requires durable atomic counters,
// canonical trusted IP, bounded keys and overload protection before password verification.
function createLimiter({now=()=>Date.now(),windowMs=60000,accountLimit=5,ipLimit=10,globalLimit=100,maxKeys=500}={}){
 let bucket=-1,global=0;const accounts=new Map(),ips=new Map();
 return ({account,ipKey})=>{
  const next=Math.floor(now()/windowMs);if(next<bucket)return false;
  if(next!==bucket){bucket=next;global=0;accounts.clear();ips.clear()}
  if(global>=globalLimit||(accounts.get(account)||0)>=accountLimit||(ips.get(ipKey)||0)>=ipLimit)return false;
  if(accounts.size+ips.size+Number(!accounts.has(account))+Number(!ips.has(ipKey))>maxKeys)return false;
  global++;accounts.set(account,(accounts.get(account)||0)+1);ips.set(ipKey,(ips.get(ipKey)||0)+1);return true;
 };
}
async function runV023(){
 const r=[],check=(name,pass)=>r.push({name,pass:!!pass});
 let time=1000;const lim=createLimiter({now:()=>time,accountLimit:2,ipLimit:3,globalLimit:4,maxKeys:10});
 check('first reservation',lim({account:'a',ipKey:'x'}));check('second reservation',lim({account:'a',ipKey:'y'}));check('account throttle across IP',!lim({account:'a',ipKey:'z'}));check('third global',lim({account:'b',ipKey:'x'}));check('fourth global',lim({account:'c',ipKey:'x'}));check('IP/global cap',!lim({account:'d',ipKey:'x'}));check('global cap across IP',!lim({account:'d',ipKey:'z'}));time=61000;check('window reset',lim({account:'a',ipKey:'x'}));time=0;check('clock rollback denied',!lim({account:'b',ipKey:'y'}));const tiny=createLimiter({maxKeys:2});check('bounded keys first',tiny({account:'a',ipKey:'x'}));check('bounded keys overload',!tiny({account:'b',ipKey:'x'}));const ipOnly=createLimiter({accountLimit:10,ipLimit:1,globalLimit:100});check('IP cap independent of account/global',ipOnly({account:'a',ipKey:'x'})&&!ipOnly({account:'b',ipKey:'x'})&&ipOnly({account:'b',ipKey:'y'}));const globalOnly=createLimiter({accountLimit:10,ipLimit:10,globalLimit:1});check('global cap independent of account/IP',globalOnly({account:'a',ipKey:'x'})&&!globalOnly({account:'b',ipKey:'y'}));
 let authCalls=0,manageCalls=0,opCalls=0,active=true,assigned=true,limit=true,pending=false,validAdmin=true;
 const token='synthetic_opaque_session_000000000001',cfg={enabled:true,origin:'https://fixture.invalid',ingress:async req=>req.fixtureTrusted?{trusted:true,key:'fixture-ip'}:null,reserve:async()=>limit,authenticate:async x=>{authCalls++;return x.account==='staff-a'&&x.password==='fixture-only'&&active?{ok:true,mfaVerified:true,portalSession:token,providerToken:'must-not-leak'}:null},session:async x=>active&&x.portalSession===token?{ok:true,staffId:'staff-a'}:null,admin:async req=>validAdmin&&req.fixtureAdmin?{verified:true,role:'admin',aal:2,actorId:'admin-a'}:null,manage:async x=>{manageCalls++;return pending?{pending:true}:{ok:true,secret:'never return'}},operate:async x=>{opCalls++;if(!assigned)return null;if(x.route==='list')return {ok:true,threads:[{id:'thread-a',uid:'0001',email:'private'}]};if(x.route==='detail')return {ok:true,detail:{id:'thread-a',uid:'0001',nickname:null,email:'private'}};return {ok:true,revision:2}},signout:async()=>{active=false}};
 const h=createBoundary(cfg),base={method:'POST',origin:cfg.origin,contentType:'application/json',fixtureTrusted:true,portalCookie:token};
 const call=(route,body,extra={})=>h({...base,route,body:JSON.stringify(body),...extra}),login={account:'staff-a',password:'fixture-only'};
 check('default closed',(await createBoundary()(base)).status===503);check('missing provider adapter closed',(await createBoundary({...cfg,authenticate:null})(base)).status===503);
 check('untrusted origin',(await call('login',login,{origin:'https://other.invalid'})).status===403);
 check('untrusted ingress',(await call('login',login,{fixtureTrusted:false,forwardedFor:'192.0.2.1'})).status===403);
 check('registration absent',(await call('register',login)).status===400);
 check('self password reset absent',(await call('reset_password',login)).status===400);
 check('self password change absent',(await call('change_password',login)).status===400);
 check('extra role rejected',(await call('login',{...login,role:'admin'})).status===400);
 check('no auth on invalid input',authCalls===0);
 limit=false;check('rate blocked before auth',(await call('login',login)).status===429&&authCalls===0);limit=true;
 check('unknown login generic',(await call('login',{...login,account:'unknown'})).status===403);
 const logged=await call('login',login);check('opaque cookie only',logged.status===200&&logged.headers['Set-Cookie'].includes('HttpOnly')&&logged.headers['Set-Cookie'].includes('SameSite=Strict')&&!JSON.stringify(logged).includes('must-not-leak')&&!JSON.stringify(logged).includes('fixture-only'));
 check('no cache',logged.headers['Cache-Control']==='no-store');
 const noMfa=createBoundary({...cfg,authenticate:async()=>({ok:true,mfaVerified:false,portalSession:token})});check('MFA required',(await noMfa({...base,route:'login',body:JSON.stringify(login)})).status===403);
 const reset={staffId:'staff-a',password:'fixture-new',revision:1,operationId:'op-1'};
 check('staff cannot reset',(await call('admin_reset',reset)).status===403&&manageCalls===0);
 check('staff cannot create',(await call('admin_create',{account:'staff-b',password:'fixture-new',displayName:'Demo',operationId:'op-2'})).status===403);
 validAdmin=false;check('invalid admin denied',(await call('admin_reset',reset,{fixtureAdmin:true})).status===403);validAdmin=true;
 pending=true;check('uncertain reset not successful',(await call('admin_reset',reset,{fixtureAdmin:true})).status===409);pending=false;
 const created=await call('admin_create',{account:'staff-b',password:'fixture-new',displayName:'Demo',operationId:'op-2'},{fixtureAdmin:true});check('authorized admin create minimal response',created.status===200&&!JSON.stringify(created).includes('fixture-new'));const resetOut=await call('admin_reset',reset,{fixtureAdmin:true});check('admin reset result minimal',resetOut.status===200&&!JSON.stringify(resetOut).includes('fixture-new')&&!JSON.stringify(resetOut).includes('never return'));
 check('staff listing strips extras',(await call('list',{})).body.threads[0].email===undefined);
 check('staff detail strips extras',(await call('detail',{threadId:'thread-a'})).body.detail.email===undefined);
 check('mismatched detail blocked',(await call('detail',{threadId:'thread-b'})).status===503);
 assigned=false;check('unassigned denied',(await call('reply',{threadId:'thread-a',revision:1,operationId:'op-3',text:'demo'})).status===403);assigned=true;
 active=false;const before=opCalls;check('revoked session denied',(await call('list',{})).status===403&&opCalls===before);active=true;
 check('logout clears cookie',(await call('logout',{})).headers['Set-Cookie'].includes('Max-Age=0'));check('logout rejects replay',(await call('list',{})).status===403);
 const fail=createBoundary({...cfg,authenticate:async()=>{throw Error('secret fixture error')}});const err=await fail({...base,route:'login',body:JSON.stringify(login)});check('internal errors hidden',err.status===503&&!JSON.stringify(err).includes('secret fixture error'));
 return r;
}
if(typeof module!=='undefined'&&module.exports)module.exports={createBoundary,createLimiter,runV023};
