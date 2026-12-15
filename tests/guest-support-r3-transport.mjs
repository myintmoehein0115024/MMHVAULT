// R3 reference HTTP boundary; no deployment or production configuration.
// Ingress must enforce bounded streaming request parsing and supply a trusted rate key.
// Photo bytes must be decoded, dimension-bounded and re-encoded by a trusted image adapter.
export function createTurnstileVerifier({secret,hostname,action='guest_support',request,claimChallenge}){
 if(typeof secret!=='string'||!secret||!hostname||typeof request!=='function'||typeof claimChallenge!=='function')throw Error('missing_turnstile_config');
 return async token=>{
  if(typeof token!=='string'||!token||token.length>2048)return false;
  try{
   const r=await request('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,response:token}),signal:AbortSignal.timeout(8000)});
   if(!r.ok)return false;
   const d=await r.json();
   if(d.success!==true||d.hostname!==hostname||d.action!==action)return false;
   return await claimChallenge(token)===true;
  }catch{return false}
 };
}
const COOKIE='__Host-mmh_guest_support',validToken=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const cookieValue=(token,age)=>COOKIE+'='+token+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Strict';
const readCookie=h=>{const values=String(h||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'=')).map(x=>x.slice(COOKIE.length+1));return values.length===1&&validToken(values[0])?values[0]:null};
const baseHeaders={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin'};
const reply=(status,body,headers={})=>({status,headers:{...baseHeaders,'Content-Type':'application/json; charset=utf-8',...headers},body});
const fail=(status,error,headers)=>reply(status,{ok:false,error},headers);
const resumePayload=r=>({guest:{id:r.guest.id,emailVerified:false},expiresAt:r.expiresAt});
const paths=new Set(['start','resume','send','history','photo','revoke']);
const errorStatus={verification_required:401,invalid_contact:400,invalid_photos:400,invalid_image:400,invalid_message:400,empty_message:400,invalid_request:400,request_conflict:409,not_found:404,rate_limited:429};
export function createGuestTransport({core,origin,normalizePhoto,enabled=false}){
 if(!core||!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/i.test(origin)||typeof normalizePhoto!=='function')throw Error('missing_transport_config');
 return async function handle(req){
  if(!enabled)return fail(503,'guest_support_unavailable');
  if(!req||!paths.has(req.route))return fail(404,'not_found');
  if(req.method!=='POST')return fail(405,'method_not_allowed',{Allow:'POST'});
  if(req.origin!==origin||req.fetchSite&&req.fetchSite!=='same-origin')return fail(403,'origin_denied');
  if(req.bodyTooLarge)return fail(413,'request_too_large');
  const token=readCookie(req.cookie),body=req.body;
  if(!body||typeof body!=='object'||Array.isArray(body))return fail(400,'invalid_request');
  try{
   if(req.route==='start'){
    if(token){try{const r=await core.resume(token);return reply(200,{ok:true,...resumePayload(r)},{'Set-Cookie':cookieValue(token,15552000)})}catch(e){if(e.code!=='verification_required')throw e}}
    const r=await core.start({email:body.email,name:body.name??'',captcha:body.captcha,rateKey:req.trustedRateKey});
    return reply(201,{ok:true,guest:r.guest,expiresAt:r.expiresAt},{'Set-Cookie':cookieValue(r.token,15552000)});
   }
   if(!token){if(req.route==='revoke')return reply(200,{ok:true},{'Set-Cookie':cookieValue('',0)});return fail(401,'verification_required',{'Set-Cookie':cookieValue('',0)})}
   if(req.route==='resume'){const r=await core.resume(token);return reply(200,{ok:true,...resumePayload(r)},{'Set-Cookie':cookieValue(token,15552000)})}
   if(req.route==='history')return reply(200,{ok:true,...await core.history(token)});
   if(req.route==='revoke'){await core.revoke(token);return reply(200,{ok:true},{'Set-Cookie':cookieValue('',0)})}
   if(req.route==='photo'){
    if(!validToken(body.id)&&!(typeof body.id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.id)))return fail(404,'not_found');
    const f=await core.photo(token,body.id);
    if(!['image/jpeg','image/png','image/webp'].includes(f.type)||!(f.bytes instanceof Uint8Array))return fail(500,'internal_error');
    return {status:200,headers:{...baseHeaders,'Content-Type':f.type,'Content-Disposition':'inline'},body:f.bytes};
   }
   // Authenticate before expensive decoding. Renewing a cookie remains explicit via resume.
   if(typeof core.assertSession!=='function')return fail(503,'guest_support_unavailable');
   await core.assertSession(token);
   const files=body.photos??[];
   if(!Array.isArray(files)||files.length>3)return fail(400,'invalid_photos');
   const photos=[];let inputTotal=0,outputTotal=0;
   for(const f of files){
    if(!f||!['image/jpeg','image/png','image/webp'].includes(f.type)||!(f.bytes instanceof Uint8Array)||!f.bytes.length||f.bytes.length>3145728)return fail(400,'invalid_image');
    inputTotal+=f.bytes.length;if(inputTotal>3900000)return fail(400,'invalid_image');
    const clean=await normalizePhoto(f);
    if(!clean||!['image/jpeg','image/png','image/webp'].includes(clean.type)||!(clean.bytes instanceof Uint8Array)||!clean.bytes.length||clean.bytes.length>3145728)return fail(400,'invalid_image');
    outputTotal+=clean.bytes.length;if(outputTotal>3900000)return fail(400,'invalid_image');
    photos.push(clean);
   }
   return reply(200,{ok:true,...await core.send(token,{requestId:body.requestId,text:body.text??'',photos})});
  }catch(e){const code=e?.code;if(Object.hasOwn(errorStatus,code))return fail(errorStatus[code],code,code==='verification_required'?{'Set-Cookie':cookieValue('',0)}:undefined);return fail(500,'internal_error')}
 };
}
// Deterministic transport fixtures; no provider network, no credentials, no database.
export async function runTransportTests(){
 let count=0,calls=0,decoded=0,seen=new Set();const ck=(a,b)=>{if(a!==b)throw Error('expected '+b+' got '+a);count++};
 const token='a'.repeat(64),origin='https://example.invalid',headers={method:'POST',origin,fetchSite:'same-origin',cookie:COOKIE+'='+token,body:{}};
 const core={start:async o=>{calls++;ck(o.rateKey,'trusted');return {token,guest:{id:'guest'},expiresAt:1}},resume:async()=>({guest:{id:'guest'}}),history:async()=>({messages:[]}),assertSession:async()=>true,revoke:async()=>{},send:async o=>({messageId:'id'}),photo:async()=>({type:'image/png',bytes:new Uint8Array([1])})};
 const config={core,origin,normalizePhoto:async f=>{decoded++;return f}};
 ck((await createGuestTransport(config)({...headers,route:'history'})).status,503);
 const h=createGuestTransport({...config,enabled:true});
 const call=(route,other={})=>h({...headers,route,...other});
 ck((await call('staff')).status,404);ck((await call('history',{method:'GET'})).status,405);ck((await call('history',{origin:'https://bad.invalid'})).status,403);
 ck((await call('history',{fetchSite:'cross-site'})).status,403);ck((await call('send',{bodyTooLarge:true})).status,413);
 ck((await call('history',{cookie:''})).status,401);ck((await call('history',{cookie:headers.cookie+'; '+headers.cookie})).status,401);
 const start=await call('start',{cookie:'',trustedRateKey:'trusted',body:{captcha:'test',rateKey:'spoof'}});
 ck(start.status,201);ck('token' in start.body,false);ck(start.headers['Set-Cookie'].includes('HttpOnly; SameSite=Strict'),true);ck(calls,1);
 ck((await call('start')).status,200);ck(calls,1);
 ck((await call('resume')).headers['Cache-Control'],'no-store, private');
 ck((await call('send',{body:{photos:[1,2,3,4]}})).status,400);ck((await call('send',{body:{photos:[{type:'image/svg+xml',bytes:new Uint8Array([1])}]}})).status,400);ck(decoded,0);
 ck((await call('send',{body:{photos:[{type:'image/png',bytes:new Uint8Array([1])}]}})).status,200);ck(decoded,1);
 ck((await call('photo',{body:{id:'bad'}})).status,404);
 ck((await call('photo',{body:{id:'12345678-1234-4234-8234-123456789abc'}})).status,200);
 ck((await call('photo',{body:{id:token}})).headers['X-Content-Type-Options'],'nosniff');
 ck((await call('revoke')).headers['Set-Cookie'].includes('Max-Age=0'),true);
 let data={success:true,hostname:'example.invalid',action:'guest_support'};
 const verify=createTurnstileVerifier({secret:'fixture-only',hostname:'example.invalid',request:async()=>({ok:true,json:async()=>data}),claimChallenge:async x=>{if(seen.has(x))return false;seen.add(x);return true}});
 ck(await verify('one'),true);ck(await verify('one'),false);data={...data,hostname:'bad.invalid'};ck(await verify('two'),false);data={...data,hostname:'example.invalid',action:'other'};ck(await verify('three'),false);data={...data,action:'guest_support',success:false};ck(await verify('four'),false);ck(await verify(''),false);
 return count;
}
