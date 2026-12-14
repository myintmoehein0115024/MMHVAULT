// Guest Support R2 — isolated reference core. NOT an HTTP deployment.
// No member identity, SQL, production credentials, public bucket or network access.
// Repository transaction must be durable, serializable and rollback on any throw in a real adapter.
export const POLICY=Object.freeze({sessionMs:180*86400000,historyMs:86400000,purgeMs:72*3600000,maxPhotos:3,maxBytes:3145728,maxText:4000,verifyLimit:5,sendLimit:12,windowMs:60000,maxHistory:100});
export const COOKIE='__Host-mmh_guest_support';
export function guestCookie(token,seconds=180*86400){
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('invalid_cookie');
 return COOKIE+'='+token+'; Path=/; Max-Age='+seconds+'; Secure; HttpOnly; SameSite=Strict';
}
export function createCryptoAdapter(webCrypto=globalThis.crypto){
 if(!webCrypto?.getRandomValues||!webCrypto?.subtle)throw Error('secure_crypto_required');
 const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
 return {random:()=>hex(webCrypto.getRandomValues(new Uint8Array(32))),digest:async token=>hex(new Uint8Array(await webCrypto.subtle.digest('SHA-256',new TextEncoder().encode('mmh-guest-v1:'+token))))};
}
class Failure extends Error{constructor(code){super(code);this.code=code}}
const reject=code=>{throw new Failure(code)};
const tokenOK=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const validRequestId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{16,80}$/.test(v);
const imageTypes=new Set(['image/jpeg','image/png','image/webp']);
function signature(type,b){
 const match=(offset,values)=>values.every((v,i)=>b[offset+i]===v);
 return type==='image/jpeg'?b.length>=4&&match(0,[255,216,255])&&match(b.length-2,[255,217]):
 type==='image/png'?b.length>=24&&match(0,[137,80,78,71,13,10,26,10])&&match(12,[73,72,72,82]):
 type==='image/webp'?b.length>=16&&match(0,[82,73,70,70])&&match(8,[87,69,66,80])&&(match(12,[86,80,56,32])||match(12,[86,80,56,76])||match(12,[86,80,56,88])):false;
}
function photosOf(input){
 if(!Array.isArray(input)||input.length>POLICY.maxPhotos)reject('invalid_photos');
 return input.map(f=>{
  if(!f||!imageTypes.has(f.type)||!(f.bytes instanceof Uint8Array)||f.bytes.byteLength===0||f.bytes.byteLength>POLICY.maxBytes||!signature(f.type,f.bytes))reject('invalid_image');
  return {type:f.type,bytes:new Uint8Array(f.bytes)};
 });
}
function textOf(value){if(typeof value!=='string'||value.length>POLICY.maxText)reject('invalid_message');return value.trim()}
function contactOf(email,name){
 if(typeof email!=='string'||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email.trim())||typeof name!=='string'||name.length>100)reject('invalid_contact');
 return {email:email.trim(),name:name.trim(),emailVerified:false};
}
function safeId(v){if(!tokenOK(v))throw Error('secure_random_required');return v}
function hit(s,key,max,now){
 const old=s.rates.get(key)||[];
 const live=old.filter(t=>t>now-POLICY.windowMs);
 if(live.length>=max)return false;
 s.rates.set(key,[...live,now]);return true;
}
function session(s,digest,now){
 const v=s.sessions.get(digest);
 if(!v||v.revoked||v.expiresAt<=now)reject('verification_required');
 return v;
}
function publicMessage(m){return {id:m.id,side:m.side,text:m.text,createdAt:m.createdAt,photos:m.photoIds.map(id=>({id}))}}
export function createGuestCore({repo,crypto,verifyCaptcha,now=Date.now}){
 if(!repo?.transaction||!crypto?.random||!crypto?.digest||typeof verifyCaptcha!=='function')throw Error('missing_adapter');
 const digest=async token=>{if(!tokenOK(token))reject('verification_required');const hash=await crypto.digest(token);if(!tokenOK(hash))throw Error('invalid_digest');return hash};
 const transaction=fn=>repo.transaction(fn);
 async function start({email,name='',captcha,rateKey}={}){
  const contact=contactOf(email,name);
  if(typeof captcha!=='string'||!captcha||captcha.length>4096||typeof rateKey!=='string'||!rateKey||rateKey.length>128)reject('verification_required');
  // rateKey must come from trusted server ingress; never from request JSON.
  const allowed=await transaction(s=>hit(s,'verify:'+rateKey,POLICY.verifyLimit,now()));
  if(!allowed)reject('rate_limited');
  // Adapter must verify challenge server-side, single-use, expected hostname/action.
  if(await verifyCaptcha(captcha)!==true)reject('verification_required');
  const token=safeId(crypto.random()),hash=await digest(token),id=safeId(crypto.random()),time=now();
  await transaction(s=>{if(s.sessions.has(hash)||s.guests.has(id))throw Error('collision');s.guests.set(id,{id,...contact,createdAt:time,closed:false});s.sessions.set(hash,{guestId:id,expiresAt:time+POLICY.sessionMs,revoked:false});});
  return {token,guest:{id,emailVerified:false},expiresAt:time+POLICY.sessionMs};
 }
 async function resume(token){const hash=await digest(token);return transaction(s=>{const v=session(s,hash,now());const g=s.guests.get(v.guestId);if(!g)reject('verification_required');v.expiresAt=now()+POLICY.sessionMs;return {guest:{id:g.id,email:g.email,name:g.name,emailVerified:false,closed:g.closed},expiresAt:v.expiresAt}})}
 async function send(token,{requestId,text='',photos=[]}={}){
  const hash=await digest(token);if(!validRequestId(requestId))reject('invalid_request');const body=textOf(text),images=photosOf(photos);if(!body&&!images.length)reject('empty_message');
  // Content fingerprint covers actual image bytes, not client names or client hashes.
  const parts=[body,...images.map(f=>[f.type,Array.from(f.bytes)])];
  const fingerprint=await crypto.digest(JSON.stringify(parts));
  const result=await transaction(s=>{
   const time=now(),v=session(s,hash,time),g=s.guests.get(v.guestId);if(!g)reject('verification_required');
   const key=g.id+':'+requestId,old=s.requests.get(key);
   if(old){if(old.fingerprint!==fingerprint)reject('request_conflict');return {messageId:old.messageId,duplicate:true}}
   if(!hit(s,'send:'+g.id,POLICY.sendLimit,time))return {limited:true};
   const id=safeId(crypto.random());if(s.messages.has(id))throw Error('collision');const photoIds=[];
   for(const f of images){const pid=safeId(crypto.random());if(s.photos.has(pid))throw Error('collision');s.photos.set(pid,{guestId:g.id,messageId:id,type:f.type,bytes:f.bytes,createdAt:time});photoIds.push(pid)}
   s.messages.set(id,{id,guestId:g.id,side:'guest',text:body,photoIds,createdAt:time});s.requests.set(key,{fingerprint,messageId:id,createdAt:time});g.closed=false;return {messageId:id,duplicate:false};
  });if(result.limited)reject('rate_limited');return result;
 }
 async function history(token){const hash=await digest(token);return transaction(s=>{const time=now(),v=session(s,hash,time),g=s.guests.get(v.guestId);if(!g)reject('verification_required');const rows=[...s.messages.values()].filter(m=>m.guestId===v.guestId&&m.createdAt>time-POLICY.historyMs).sort((a,b)=>a.createdAt-b.createdAt);return {closed:g.closed,messages:rows.slice(-POLICY.maxHistory).map(publicMessage)}})}
 async function photo(token,id){const hash=await digest(token);return transaction(s=>{const time=now(),v=session(s,hash,time),f=s.photos.get(id);if(!f||f.guestId!==v.guestId||f.createdAt<=time-POLICY.historyMs||!s.messages.has(f.messageId))reject('not_found');return {type:f.type,bytes:new Uint8Array(f.bytes)}})}
 async function revoke(token){const hash=await digest(token);return transaction(s=>{session(s,hash,now()).revoked=true;return {ok:true}})}
 return Object.freeze({start,resume,send,history,photo,revoke});
}
// In-memory fixture only. Transactions queue and clone for rollback; never use as persistent storage.
export function createFixtureRepo(){
 let state={guests:new Map(),sessions:new Map(),messages:new Map(),photos:new Map(),requests:new Map(),rates:new Map()},tail=Promise.resolve();
 const clone=s=>Object.fromEntries(Object.entries(s).map(([k,m])=>[k,new Map([...m].map(([id,v])=>[id,Array.isArray(v)?[...v]:{...v,...(v.bytes?{bytes:new Uint8Array(v.bytes)}:{}),...(v.photoIds?{photoIds:[...v.photoIds]}:{})}]))]));
 return {transaction(fn){const run=tail.then(async()=>{const next=clone(state),result=await fn(next);state=next;return result});tail=run.catch(()=>{});return run}};
}
// Trusted staff fixture ONLY; production must integrate the existing staff gateway and role checks.
export function createStaffFixture(repo,crypto,now=Date.now){
 return {async reply(guestId,text){const body=textOf(text);if(!body)reject('empty_message');return repo.transaction(s=>{const g=s.guests.get(guestId);if(!g)reject('not_found');const id=safeId(crypto.random());s.messages.set(id,{id,guestId,side:'staff',text:body,photoIds:[],createdAt:now()});return id})},async close(guestId){return repo.transaction(s=>{const g=s.guests.get(guestId);if(!g)reject('not_found');g.closed=true})},async purge(){return repo.transaction(s=>{const t=now();for(const [k,m] of s.messages)if(m.createdAt<=t-POLICY.purgeMs)s.messages.delete(k);for(const [k,f] of s.photos)if(f.createdAt<=t-POLICY.purgeMs||!s.messages.has(f.messageId))s.photos.delete(k);for(const [k,r] of s.requests)if(r.createdAt<=t-POLICY.purgeMs)s.requests.delete(k);for(const [k,r] of s.sessions)if(r.revoked||r.expiresAt<=t)s.sessions.delete(k);for(const [k,r] of s.rates){const active=r.filter(x=>x>t-POLICY.windowMs);if(active.length)s.rates.set(k,active);else s.rates.delete(k)};const activeGuests=new Set([...s.sessions.values()].map(v=>v.guestId));for(const m of s.messages.values())activeGuests.add(m.guestId);for(const [k,g] of s.guests)if(!activeGuests.has(k))s.guests.delete(k);return {ok:true}})}};
}

// Fixture test suite, no real users, no network, no production system.
export async function runGuestTests({createGuestCore,createFixtureRepo,createStaffFixture,guestCookie,POLICY}){
 let n=0,t=1000000000,passed=0;const hashMap=new Map(),captchas=new Set();
 const crypto={random:()=> (++n).toString(16).padStart(64,'0'),digest:async x=>{if(!hashMap.has(x))hashMap.set(x,(++n).toString(16).padStart(64,'0'));return hashMap.get(x)}};
 const repo=createFixtureRepo(),now=()=>t,api=createGuestCore({repo,crypto,now,verifyCaptcha:async x=>{if(!x.startsWith('fixture:')||captchas.has(x))return false;captchas.add(x);return true}}),staff=createStaffFixture(repo,crypto,now);
 function ck(x,name){if(!x)throw Error(name);passed++}
 async function fail(fn,code){try{await fn();throw Error('expected '+code)}catch(e){ck(e.code===code,'expected '+code+' got '+e.message)}}
 const make=(name,rateKey='fixture-ip')=>api.start({email:name+'@example.invalid',name,captcha:'fixture:'+name,rateKey});
 await fail(()=>api.start({email:'test@example.invalid',captcha:'bad',rateKey:'fixture-invalid'}),'verification_required');
 await fail(()=>api.start({email:'bad',captcha:'fixture:x',rateKey:'fixture-invalid'}),'invalid_contact');
 const a=await make('a'),b=await make('b');
 ck(a.guest.id!==b.guest.id,'different guests');ck(a.token!==b.token,'different tokens');
 ck(guestCookie(a.token).includes('Secure; HttpOnly; SameSite=Strict'),'cookie flags');
 ck((await api.resume(a.token)).guest.id===a.guest.id,'same token resumes');ck((await api.resume(a.token)).guest.emailVerified===false,'email not identity');
 await fail(()=>api.start({email:'other@example.invalid',captcha:'fixture:a',rateKey:'fixture-replay'}),'verification_required');
 await fail(()=>api.history('fake'),'verification_required');
 ck(await repo.transaction(s=>!s.sessions.has(a.token)),'raw token absent from store');
 const photo={type:'image/jpeg',bytes:new Uint8Array([255,216,255,1,2,255,217])};
 const requestId='fixture-request-0001';
 const [first,second]=await Promise.all([api.send(a.token,{requestId,text:'Hello 😊',photos:[photo]}),api.send(a.token,{requestId,text:'Hello 😊',photos:[photo]})]);
 ck(first.messageId===second.messageId&&first.duplicate!==second.duplicate,'atomic retry dedup');
 await fail(()=>api.send(a.token,{requestId,text:'changed',photos:[photo]}),'request_conflict');
 await fail(()=>api.send(a.token,{requestId:'fixture-request-0002',text:'',photos:[] }),'empty_message');
 await fail(()=>api.send(a.token,{requestId:'fixture-request-0002',photos:[{type:'image/png',bytes:photo.bytes}]}),'invalid_image');
 await fail(()=>api.send(a.token,{requestId:'fixture-request-0002',photos:[photo,photo,photo,photo]}),'invalid_photos');
 await fail(()=>api.send(a.token,{requestId:'fixture-request-0002',photos:[{type:'image/jpeg',bytes:new Uint8Array(POLICY.maxBytes+1)}]}),'invalid_image');
 await fail(()=>api.send(a.token,{requestId:'fixture-request-0002',text:'x'.repeat(4001)}),'invalid_message');
 const h=await api.history(a.token);ck(h.messages.length===1&&h.messages[0].text==='Hello 😊','guest sees own message');
 ck((await api.history(b.token)).messages.length===0,'guest isolation');
 const pid=h.messages[0].photos[0].id;ck((await api.photo(a.token,pid)).bytes.length===7,'own photo read');
 await fail(()=>api.photo(b.token,pid),'not_found');
 await staff.reply(a.guest.id,'Sample reply');ck((await api.history(a.token)).messages.some(m=>m.side==='staff'),'staff fixture reply');
 await staff.close(a.guest.id);ck((await api.history(a.token)).closed,'close');
 await api.send(a.token,{requestId:'fixture-request-0003',text:'again'});ck(!(await api.history(a.token)).closed,'reopen');
 for(let i=0;i<10;i++)await api.send(a.token,{requestId:'fixture-rate-'+String(i).padStart(8,'0'),text:'rate'});
 await fail(()=>api.send(a.token,{requestId:'fixture-rate-blocked',text:'blocked'}),'rate_limited');
 for(let i=0;i<5;i++)await fail(()=>api.start({email:'x@example.invalid',captcha:'bad',rateKey:'fixture-limited'}),'verification_required');
 await fail(()=>api.start({email:'x@example.invalid',captcha:'fixture:limited',rateKey:'fixture-limited'}),'rate_limited');
 t+=POLICY.historyMs+1;ck((await api.history(a.token)).messages.length===0,'24h visibility');await fail(()=>api.photo(a.token,pid),'not_found');
 t+=POLICY.purgeMs-POLICY.historyMs;await staff.purge();ck(await repo.transaction(s=>s.messages.size===0&&s.photos.size===0&&s.requests.size===0),'72h purge');
 ck((await api.resume(a.token)).guest.id===a.guest.id,'remembered after purge');await api.revoke(b.token);await fail(()=>api.resume(b.token),'verification_required');
 t+=POLICY.sessionMs+1;await fail(()=>api.resume(a.token),'verification_required');
 return passed;
}
