// R5: explicit bridge between R3 transport and R4 private database.
// Not installed, not exposed. query must be a parameterized trusted server-side driver.
// Do not use service_role as a substitute for a dedicated least-privilege gateway role.
const TOKEN=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const REQ=/^[a-zA-Z0-9_-]{16,80}$/;
const types=new Set(['image/jpeg','image/png','image/webp']);
const DAY=86400000;
function fail(code){const e=Error(code);e.code=code;throw e}
function assertHash(s){if(typeof s!=='string'||!TOKEN.test(s))fail('verification_required');return s}
function contact(email,name){
 if(typeof email!=='string'||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email.trim())||typeof name!=='string'||name.length>100)fail('invalid_contact');
 return [email.trim(),name.trim()];
}
const knownErrors=new Set(['verification_required','invalid_contact','invalid_request','invalid_message','request_conflict','rate_limited','invalid_image']);
export function createDatabaseGuestCore({query,crypto,verifyCaptcha,now=Date.now}){
 if(typeof query!=='function'||typeof crypto?.random!=='function'||typeof crypto?.digest!=='function'||typeof verifyCaptcha!=='function')throw Error('missing_adapter');
 async function q(sql,args=[]){try{const r=await query(sql,args);if(!Array.isArray(r?.rows))throw Error('invalid_db_result');return r.rows}catch(e){if(e?.code==='P0001'&&knownErrors.has(e.message))fail(e.message);throw e}}
 const digest=async token=>assertHash(await crypto.digest(assertHash(token)));
 const random=()=>assertHash(crypto.random());
 async function active(hash){const r=await q('select mmh_guest_support_r4.active_guest($1) as id',[hash]);if(!UUID.test(r[0]?.id||''))fail('verification_required');return r[0].id}
 async function assertSession(token){return active(await digest(token))}
 async function start({email,name='',captcha,rateKey}){
  const [mail,nick]=contact(email,name);
  if(typeof captcha!=='string'||!captcha||captcha.length>2048||typeof rateKey!=='string'||!TOKEN.test(rateKey))fail('verification_required');
  if((await q("select mmh_guest_support_r4.take_rate('verify',$1) as ok",[rateKey]))[0]?.ok!==true)fail('rate_limited');
  if(await verifyCaptcha(captcha)!==true)fail('verification_required');
  const token=random(),hash=await digest(token);
  const id=(await q('select mmh_guest_support_r4.start_guest($1,$2,$3) as id',[hash,mail,nick]))[0]?.id;
  if(!UUID.test(id||''))throw Error('invalid_db_result');
  return {token,guest:{id,emailVerified:false},expiresAt:now()+180*DAY};
 }
 async function resume(token){const hash=await digest(token);const id=(await q('select mmh_guest_support_r4.resume_guest($1) as id',[hash]))[0]?.id;if(!UUID.test(id||''))fail('verification_required');return {guest:{id,emailVerified:false},expiresAt:now()+180*DAY}}
 async function history(token){const hash=await digest(token);await active(hash);const rows=await q('select * from mmh_guest_support_r4.history($1)',[hash]);return {messages:rows.slice().reverse().map(r=>({id:r.message_id,side:r.side,text:r.body,createdAt:new Date(r.created_at).getTime(),photos:r.photo_ids.map(id=>({id}))}))}}
 async function send(token,{requestId,text='',photos=[]}){
  const hash=await digest(token);await active(hash);
  if(typeof requestId!=='string'||(!REQ.test(requestId)||requestId.startsWith('staff-'))||typeof text!=='string'||text.length>4000)fail('invalid_request');
  if(!Array.isArray(photos)||photos.length>3||(!text.trim()&&!photos.length))fail('invalid_message');
  for(const f of photos)if(!types.has(f?.type)||!(f.bytes instanceof Uint8Array)||!f.bytes.length||f.bytes.length>3145728)fail('invalid_image');
  // Driver must encode Uint8Array values as bytea[]. Only normalized bytes are accepted.
  const photoHashes=await Promise.all(photos.map(async f=>[f.type,f.bytes.byteLength,assertHash(await crypto.digest(f.bytes))]));
  const fingerprint=assertHash(await crypto.digest(JSON.stringify(['guest-message-r18',text.trim(),photoHashes])));
  const id=(await q('select mmh_guest_support_r4.send_guest($1,$2,$3,$4,$5::text[],$6::bytea[]) as id',[hash,requestId,fingerprint,text.trim(),photos.map(f=>f.type),photos.map(f=>f.bytes)]))[0]?.id;
  if(!UUID.test(id||''))throw Error('invalid_db_result');return {messageId:id};
 }
 async function photo(token,id){const hash=await digest(token);await active(hash);if(!UUID.test(id||''))fail('not_found');const r=(await q('select * from mmh_guest_support_r4.read_photo($1,$2::uuid)',[hash,id]))[0];if(!r)fail('not_found');if(!types.has(r.mime)||!(r.data instanceof Uint8Array))throw Error('invalid_db_result');return {type:r.mime,bytes:r.data}}
 async function revoke(token){const hash=await digest(token);await q('select mmh_guest_support_r4.revoke_guest($1)',[hash]);return {ok:true}}
 async function claimChallenge(token){if(typeof token!=='string'||!token||token.length>2048)return false;const hash=assertHash(await crypto.digest('challenge:'+token));return (await q('select mmh_guest_support_r4.claim_challenge($1) as ok',[hash]))[0]?.ok===true}
 return Object.freeze({start,resume,history,send,photo,revoke,claimChallenge,assertSession});
}
export async function runDatabaseBridgeTests(){
 const id='12345678-1234-4234-8234-123456789abc',token='a'.repeat(64),hash='b'.repeat(64);let passed=0,queries=[],allow=true,verified=true,exists=true,photoExists=true;
 const ck=(a,b)=>{if(a!==b)throw Error('expected '+b+' got '+a);passed++};
 const crypto={random:()=>token,digest:async()=>hash};
 const core=createDatabaseGuestCore({crypto,verifyCaptcha:async()=>verified,now:()=>1000,query:async(sql,args)=>{
  queries.push({sql,args});
  if(sql.includes('take_rate'))return {rows:[{ok:allow}]};
  if(sql.includes('claim_challenge'))return {rows:[{ok:allow}]};
  if(sql.includes('history('))return {rows:[{message_id:id,side:'guest',body:'Hello 😊',created_at:'2026-01-01T00:00:00Z',photo_ids:[id]}]};
  if(sql.includes('read_photo'))return {rows:photoExists?[{mime:'image/png',data:new Uint8Array([1,2])}]:[]};
  return {rows:[{id:exists?id:null}]};
 }});
 async function expect(fn,code){try{await fn();throw Error('unexpected success')}catch(e){ck(e.code,code)}}
 const start=await core.start({email:'fixture@example.invalid',name:'A',captcha:'fixture',rateKey:hash});ck(start.token,token);ck(start.guest.emailVerified,false);ck(queries.at(-1).args[0],hash);
 ck((await core.resume(token)).guest.id,id);
 ck((await core.history(token)).messages[0].text,'Hello 😊');
 ck((await core.history(token)).messages[0].photos[0].id,id);
 ck((await core.photo(token,id)).bytes.length,2);
 const msg=await core.send(token,{requestId:'fixture-request-1',text:"hello ';",photos:[{type:'image/png',bytes:new Uint8Array([1])}]});ck(msg.messageId,id);ck(queries.at(-1).sql.includes("hello"),false);ck(queries.at(-1).args[3],"hello ';");ck(queries.at(-1).args[5][0] instanceof Uint8Array,true);
 await expect(()=>core.send(token,{requestId:'fixture-request-2',photos:[]}), 'invalid_message');
 await expect(()=>core.send(token,{requestId:'fixture-request-2',photos:[{type:'image/svg+xml',bytes:new Uint8Array([1])}]}),'invalid_image');
 await expect(()=>core.photo(token,'bad'),'not_found');
 photoExists=false;await expect(()=>core.photo(token,id),'not_found');
 exists=false;await expect(()=>core.history(token),'verification_required');exists=true;
 allow=false;await expect(()=>core.start({email:'fixture@example.invalid',captcha:'fixture',rateKey:hash}),'rate_limited');allow=true;
 verified=false;await expect(()=>core.start({email:'fixture@example.invalid',captcha:'fixture',rateKey:hash}),'verification_required');verified=true;
 ck(await core.claimChallenge('fixture'),true);allow=false;ck(await core.claimChallenge('fixture'),false);
 ck((await core.revoke(token)).ok,true);
 ck(queries.every(q=>!q.args.includes(token)),true);
 return passed;
}
