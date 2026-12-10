'use strict';
// V0.4.2: offline server transport contract, NOT a deployable authentication service.
// Only synthetic mode can be enabled. No actual password, MFA, IP or database adapters.
function createV042({mode='closed',origin,ingress,reserve,begin,complete,reply,revoke}={}){
 const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(v);
 const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
 const password=v=>typeof v==='string'&&v.length>0&&v.length<=256;
 const otp=v=>typeof v==='string'&&/^[0-9]{6}$/.test(v);
 const rev=v=>Number.isSafeInteger(v)&&v>0;
 const result=(status,body,cookie)=>({status,body,headers:{'Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff',...(cookie?{'Set-Cookie':cookie}:{})}});
 const deny=()=>result(403,{error:'access_denied'}),closed=()=>result(503,{error:'service_unavailable'}),bad=()=>result(400,{error:'invalid_request'}),limit=()=>result(429,{error:'try_later'});
 const cookie=(name,value,maxAge)=>'__Host-mmh_'+name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge;
 const shape=(b,keys)=>b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
 const input=(route,b)=>{
  if(route==='login')return shape(b,['account','password'])&&id(b.account)&&password(b.password);
  if(route==='mfa')return shape(b,['code'])&&otp(b.code);
  if(route==='reply')return shape(b,['threadId','revision','operationId','text'])&&id(b.threadId)&&rev(b.revision)&&id(b.operationId)&&typeof b.text==='string'&&b.text.trim().length>0&&b.text.length<=500;
  return route==='logout'&&shape(b,[]);
 };
 const parseCookie=(raw,name)=>{
  if(typeof raw!=='string'||raw.length>2048)return null;
  const prefix='__Host-mmh_'+name+'=';
  const matches=raw.split(';').map(s=>s.trim()).filter(s=>s.startsWith(prefix));
  return matches.length===1&&token(matches[0].slice(prefix.length))?matches[0].slice(prefix.length):null;
 };
 return async req=>{
  if(mode!=='synthetic-only'||typeof origin!=='string'||!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?$/.test(origin)||![ingress,reserve,begin,complete,reply,revoke].every(f=>typeof f==='function'))return closed();
  if(!req||req.method!=='POST'||req.origin!==origin)return deny();
  if(req.contentType!=='application/json'||typeof req.body!=='string'||req.body.length>2048)return bad();
  // Conservative UTF-8 byte ceiling; HTTP adapter must enforce byte limits before buffering.
  if(encodeURIComponentSafeLength(req.body)>2048)return bad();
  let b;try{b=JSON.parse(req.body)}catch{return bad()}
  const route=req.route;if(!input(route,b))return bad();
  try{
   // Trusted transport adapter derives IP; never accept body/forwarded-header claims.
   const ip=await ingress(req);if(!ip||ip.trusted!==true||typeof ip.key!=='string'||!ip.key||ip.key.length>128)return deny();
   if(route==='login'){
    if(await reserve({stage:'password',account:b.account,ipKey:ip.key})!==true)return limit();
    const x=await begin({account:b.account,password:b.password,ipKey:ip.key});
    if(x?.ok!==true||!token(x.challenge))return deny();
    // Password proof is never a staff session. Challenge is short-lived, one-use, server-issued.
    return result(202,{next:'mfa'},cookie('challenge',x.challenge,300));
   }
   if(route==='mfa'){
    const challenge=parseCookie(req.cookie,'challenge');if(!challenge)return deny();
    if(await reserve({stage:'mfa',challenge,ipKey:ip.key})!==true)return limit();
    // Adapter must atomically consume valid challenge, verify actual MFA and admit current session.
    const x=await complete({challenge,code:b.code,ipKey:ip.key});
    if(x?.ok!==true||x.mfaVerified!==true||!token(x.session)||x.session===challenge)return deny();
    return result(200,{ok:true},[cookie('staff',x.session,3600),cookie('challenge','',0)]);
   }
   const session=parseCookie(req.cookie,'staff');if(!session)return deny();
   if(route==='logout'){
    // Durable revoke must succeed before acknowledging logout.
    if(await revoke({session,ipKey:ip.key})!==true)return closed();
    return result(200,{ok:true},cookie('staff','',0));
   }
   // Adapter must hash session internally and repeat IP/epoch/assignment checks in the write transaction.
   const out=await reply({session,ipKey:ip.key,threadId:b.threadId,revision:b.revision,operationId:b.operationId,text:b.text});
   if(out?.status==='conflict'||out?.status==='operation_conflict')return result(409,{error:'conflict'});
   if(!['sent','duplicate'].includes(out?.status)||!rev(out.revision))return deny();
   return result(200,{ok:true,duplicate:out.status==='duplicate',revision:out.revision});
  }catch{return closed()}
 };
}
function encodeURIComponentSafeLength(s){
 try{return encodeURIComponent(s).replace(/%[0-9A-F]{2}/g,'x').length}catch{return Infinity}
}
async function runV042(){
 const checks=[],check=(name,pass)=>checks.push({name,pass:!!pass});
 const challenge='C'.repeat(43),session='S'.repeat(43),origin='https://fixture.invalid';
 let counts={reserve:0,begin:0,complete:0,reply:0,revoke:0},allowed=true,active=true,used=false,issued=false,epoch=1,challengeEpoch=0,assigned=true,ipAllowed=true,failRevoke=false,replyStatus='sent';
 const cfg={mode:'synthetic-only',origin,ingress:async r=>r.fixtureTrusted?{trusted:true,key:'fixture-ip'}:null,reserve:async()=>{counts.reserve++;return allowed},begin:async x=>{counts.begin++;if(x.account!=='staff-a'||x.password!=='fixture-only')return null;used=false;challengeEpoch=epoch;return {ok:true,challenge,session:'must-not-leak'}},complete:async x=>{counts.complete++;if(used||x.challenge!==challenge||x.code!=='123456'||challengeEpoch!==epoch)return null;used=true;issued=true;return {ok:true,mfaVerified:true,session,providerToken:'must-not-leak'}},reply:async x=>{counts.reply++;return issued&&active&&assigned&&ipAllowed&&x.session===session?{status:replyStatus,revision:2,staffId:'must-not-leak'}:null},revoke:async x=>{counts.revoke++;if(failRevoke||x.session!==session)return false;active=false;return true}};
 const base={method:'POST',origin,contentType:'application/json',fixtureTrusted:true};
 const h=createV042(cfg),call=(route,b,extra={})=>h({...base,route,body:JSON.stringify(b),...extra}),login={account:'staff-a',password:'fixture-only'},mfa={code:'123456'},msg={threadId:'thread-a',revision:1,operationId:'op-a',text:'demo'},cc='__Host-mmh_challenge='+challenge,sc='__Host-mmh_staff='+session;
 check('default closed',(await createV042()(base)).status===503);
 check('production mode closed',(await createV042({...cfg,mode:'production'})(base)).status===503);
 check('missing adapter closed',(await createV042({...cfg,complete:null})(base)).status===503);
 check('method blocked',(await call('login',login,{method:'GET'})).status===403);
 check('wrong origin blocked',(await call('login',login,{origin:'https://other.invalid'})).status===403);
 check('untrusted forwarded IP blocked',(await call('login',login,{fixtureTrusted:false,forwardedFor:'192.0.2.1'})).status===403);
 check('registration absent',(await call('register',login)).status===400);
 check('self reset absent',(await call('reset_password',login)).status===400);
 check('self change absent',(await call('change_password',login)).status===400);
 check('admin create not exposed on staff service',(await call('admin_create',login)).status===400);
 check('forged role blocked',(await call('login',{...login,role:'admin'})).status===400);
 check('malformed JSON blocked',(await call('login',login,{body:'{'})).status===400);
 check('oversized UTF8 blocked',(await call('reply',{...msg,text:'မြ'.repeat(500)},{body:JSON.stringify({...msg,text:'မြ'.repeat(500),padding:'မြ'.repeat(300)})})).status===400);
 check('invalid inputs no auth calls',counts.begin===0&&counts.reserve===0);
 allowed=false;check('password reservation before KDF',(await call('login',login)).status===429&&counts.begin===0);allowed=true;
 check('unknown account denied',(await call('login',{...login,account:'unknown'})).status===403);
 const first=await call('login',login);check('password phase only challenge',first.status===202&&first.body.next==='mfa'&&first.headers['Set-Cookie'].includes('challenge=')&&!JSON.stringify(first).includes('must-not-leak'));
 check('password phase no staff session',(await call('reply',msg,{cookie:cc})).status===403);
 check('forged MFA boolean rejected',(await call('mfa',{...mfa,mfaVerified:true},{cookie:cc})).status===400);
 check('missing challenge rejected',(await call('mfa',mfa)).status===403);
 check('duplicate cookie rejected',(await call('mfa',mfa,{cookie:cc+'; '+cc})).status===403);
 allowed=false;check('MFA reservation before verification',(await call('mfa',mfa,{cookie:cc})).status===429&&counts.complete===0);allowed=true;
 check('incorrect code denied',(await call('mfa',{code:'000000'},{cookie:cc})).status===403);
 epoch++;check('reset invalidates pending challenge',(await call('mfa',mfa,{cookie:cc})).status===403);
 await call('login',login);
 const unverified=createV042({...cfg,complete:async()=>({ok:true,mfaVerified:false,session})});check('MFA adapter must verify',(await unverified({...base,route:'mfa',body:JSON.stringify(mfa),cookie:cc})).status===403);
 const same=createV042({...cfg,complete:async()=>({ok:true,mfaVerified:true,session:challenge})});check('challenge cannot be reused as session',(await same({...base,route:'mfa',body:JSON.stringify(mfa),cookie:cc})).status===403);
 const logged=await call('mfa',mfa,{cookie:cc});check('MFA session issued and challenge cleared',logged.status===200&&logged.headers['Set-Cookie'].length===2&&logged.headers['Set-Cookie'][0].includes('Secure; HttpOnly; SameSite=Strict')&&logged.headers['Set-Cookie'][1].includes('Max-Age=0')&&!JSON.stringify(logged).includes('must-not-leak'));
 check('challenge replay blocked',(await call('mfa',mfa,{cookie:cc})).status===403);
 check('no-cache response',logged.headers['Cache-Control']==='no-store');
 check('forged staff ID blocked',(await call('reply',{...msg,staffId:'staff-b'},{cookie:sc})).status===400);
 check('invalid message revision blocked',(await call('reply',{...msg,revision:0},{cookie:sc})).status===400);
 check('blank message blocked',(await call('reply',{...msg,text:' '},{cookie:sc})).status===400);
 const sent=await call('reply',msg,{cookie:sc});check('authorized message minimal receipt',sent.status===200&&sent.body.revision===2&&!JSON.stringify(sent).includes('must-not-leak'));
 replyStatus='duplicate';check('duplicate receipt preserved',(await call('reply',msg,{cookie:sc})).body.duplicate===true);
 replyStatus='operation_conflict';check('operation conflict mapped',(await call('reply',msg,{cookie:sc})).status===409);replyStatus='sent';
 assigned=false;check('assignment rechecked by adapter',(await call('reply',msg,{cookie:sc})).status===403);assigned=true;
 ipAllowed=false;check('IP rechecked by adapter',(await call('reply',msg,{cookie:sc})).status===403);ipAllowed=true;
 failRevoke=true;check('failed revoke not acknowledged',(await call('logout',{}, {cookie:sc})).status===503);failRevoke=false;
 check('successful revoke clears cookie',(await call('logout',{}, {cookie:sc})).headers['Set-Cookie'].includes('Max-Age=0'));
 check('revoked session rejected',(await call('reply',msg,{cookie:sc})).status===403);
 const err=createV042({...cfg,begin:async()=>{throw Error('secret-fixture')}});const e=await err({...base,route:'login',body:JSON.stringify(login)});check('exception redacted',e.status===503&&!JSON.stringify(e).includes('secret-fixture'));
 return checks;
}
if(typeof module!=='undefined'&&module.exports)module.exports={createV042,runV042};
