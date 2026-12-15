// R35: reproducible bidirectional handler fixture. In-memory SQL contract only.
// Never use these fake accounts, bytes, CAPTCHA or session adapters in deployment.
import {createGuestRuntime} from './guest-support-r21-runtime-composition.mjs';
import {createStaffGuestHttp} from './guest-support-r34-staff-http.mjs';
const PAGE='https://mmhvault.com',API='https://support.mmhvault.com',STAFF='https://mmhvault-customer-service.netlify.app';
const id=n=>'35000000-0000-4000-8000-'+String(n).padStart(12,'0');
const roleGuard=(role,functions)=>({rows:[{role,login:role,restricted:true,no_membership:true,tls:true,functions,direct_tables:0}]});
const sqlError=message=>Object.assign(Error(message),{code:'P0001'});
export async function runBidirectionalFixture({makeRequest,rateKey,staffSession='fixture_staff_session_000000000000',makeId=id}){
 let checks=0,sequence=1,queries=0,closes=0,authorizations=0,decodes=0;
 const ck=(a,b)=>{if(a!==b)throw Error('fixture assertion '+JSON.stringify(a)+' != '+JSON.stringify(b));checks++};
 const guests=new Map(),sessions=new Map(),messages=[],photos=new Map(),claims=new Set();
 const active=hash=>sessions.get(hash)||null;
 const thread=guest=>messages.filter(m=>m.guest===guest).slice().reverse().map(m=>({message_id:m.id,side:m.side,body:m.body,created_at:m.created,photo_ids:m.photos}));
 const send=(guest,request,fingerprint,body,mimes,data,side)=>{
 if(!guests.has(guest))throw sqlError('verification_required');
 const old=messages.find(m=>m.guest===guest&&m.request===request);
 if(old){if(old.fingerprint!==fingerprint)throw sqlError('request_conflict');return old.id}
 if(side==='guest')guests.get(guest).closed=false;
 const m={id:makeId(sequence++),guest,request,fingerprint,body,side,created:'2026-12-15T00:00:00Z',photos:[]};
 for(let i=0;i<mimes.length;i++){const pid=makeId(sequence++);photos.set(pid,{guest,mime:mimes[i],data:data[i]});m.photos.push(pid)}
 messages.push(m);return m.id;
 };
 const connect=kind=>async()=>({query:async(sql,args=[])=>{
 queries++;const one=x=>({rows:[x]}),[a,b,c,d,e,f]=args;
 if(sql.startsWith('select current_user'))return kind==='guest'?roleGuard('mmh_guest_connect_r14',9):roleGuard('mmh_guest_staff_connect_r14',5);
 if(/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(sql))return {rows:[]};
 if(kind==='guest'){
 if(sql.includes('.take_rate('))return one({ok:true});
 if(sql.includes('.claim_challenge(')){if(claims.has(a))return one({ok:false});claims.add(a);return one({ok:true})}
 if(sql.includes('.start_guest(')){const g=makeId(sequence++);guests.set(g,{email:b,name:c,closed:false});sessions.set(a,g);return one({id:g})}
 if(sql.includes('.active_guest(')||sql.includes('.resume_guest('))return one({id:active(a)});
 if(sql.includes('.history('))return {rows:thread(active(a))};
 if(sql.includes('.send_guest('))return one({id:send(active(a),b,c,d,e,f,'guest')});
 if(sql.includes('.read_photo(')){const p=photos.get(b);return {rows:p&&p.guest===active(a)?[p]:[]}}
 if(sql.includes('.revoke_guest(')){sessions.delete(a);return one({ok:true})}
 }else{
 if(sql.includes('.staff_guest_list('))return {rows:[...guests].filter(([g])=>messages.some(m=>m.guest===g)).map(([g,x])=>({guest_id:g,kind:'Guest',email:x.email,name:x.name,closed:x.closed,last_message_at:'2026-12-15T00:00:00Z'})).slice(0,a)};
 if(sql.includes('.staff_guest_thread('))return {rows:thread(a)};
 if(sql.includes('.staff_guest_photo(')){const p=photos.get(b);return {rows:p&&p.guest===a?[p]:[]}}
 if(sql.includes('.staff_guest_reply('))return one({id:send(a,b,c,d,e,f,'staff')});
 if(sql.includes('.staff_guest_close(')){if(!guests.has(a))return one({closed:false});guests.get(a).closed=true;return one({closed:true})}
 }
 throw Error('unexpected fixture SQL');
 },close:async()=>{closes++}});
 const runtime=createGuestRuntime({enabled:true,reviewedIsolation:true,approvedRuntime:true,connectGuest:connect('guest'),connectStaff:connect('staff'),withAuthorizedStaff:async(input,work)=>{authorizations++;return input.session===staffSession&&input.ipKey==='127.0.0.1'?work({staffId:makeId(9999),guestSupport:true}):{ok:false,code:'denied'}},normalizePhoto:async f=>{decodes++;if(f.bytes[0]===0)throw Object.assign(Error('invalid_image'),{code:'invalid_image'});return f},turnstileSecret:'fixture-only',rateKey,fetcher:async()=>({ok:true,json:async()=>({success:true,hostname:'mmhvault.com',action:'guest_support'})})});
 const staff=createStaffGuestHttp({enabled:true,approvedRuntime:true,desk:runtime.staff,readStaffSession:async req=>req.headers.get('cookie')==='fixture_staff=authorized'?staffSession:null,attestIngress:async(_,ctx)=>({ok:ctx?.fixture===true,ip:'127.0.0.1'})});
 const guest=(route,body={},cookie='',extra={})=>runtime.guest(makeRequest({url:API+'/api/guest-support/'+route,origin:PAGE,site:'same-site',cookie,body,...extra}),{ip:'127.0.0.1'});
 const employee=(route,body={},extra={})=>staff(makeRequest({url:STAFF+'/staff/api/guest/'+route,origin:STAFF,site:'same-origin',cookie:'fixture_staff=authorized',body,...extra}),{fixture:true});
 const json=r=>r.json();const cookie=r=>r.headers.get('set-cookie').split(';')[0];
 const closed=createGuestRuntime();ck((await closed.guest(makeRequest({url:API}))).status,503);
 ck((await guest('history')).status,401);
 const start=await guest('start',{email:'visitor@example.invalid',name:'Fixture',captcha:'fixture-one'});
 ck(start.status,201);const visitor=(await json(start)).guest.id,token=cookie(start);
 ck((await guest('resume',{},token)).status,200);
 const start2=await guest('start',{email:'other@example.invalid',name:'Other',captcha:'fixture-two'});
 ck(start2.status,201);const second=(await json(start2)).guest.id,token2=cookie(start2);ck(visitor===second,false);
 const replay=await guest('start',{email:'replay@example.invalid',captcha:'fixture-one'});ck(replay.status,401);
 const attachment={type:'image/png',bytes:new Uint8Array([137,80,78,71,13,10,26,10])};
 const draft={requestId:'fixture-request-0001',text:'Hello from guest',photos:[attachment]};
 const first=await guest('send',draft,token,{multipart:true});ck(first.status,200);const message=(await json(first)).messageId;
 const duplicate=await guest('send',draft,token,{multipart:true});ck(duplicate.status,200);ck((await json(duplicate)).messageId,message);ck(messages.length,1);
 ck((await guest('send',{...draft,text:'changed'},token,{multipart:true})).status,409);
 ck((await guest('send',{...draft,requestId:'staff-forbidden-0001'},token,{multipart:true})).status,400);
 ck((await guest('send',{...draft,requestId:'fixture-bad-image-01',photos:[{type:'image/png',bytes:new Uint8Array([0])}]},token,{multipart:true})).status,400);
 const listed=await employee('list',{limit:100,before:null});ck(listed.status,200);ck((await json(listed)).threads[0].id,visitor);
 ck((await employee('list',{limit:100,before:null},{cookie:''})).status,403);
 const hist=await json(await employee('history',{guestId:visitor}));ck(hist.messages.length,1);ck(hist.messages[0].text,draft.text);const pid=hist.messages[0].photos[0].id;
 ck((await employee('photo',{guestId:visitor,photoId:pid})).status,200);
 ck((await employee('photo',{guestId:second,photoId:pid})).status,404);
 ck((await guest('photo',{id:pid},token2)).status,404);
 const reply={guestId:visitor,requestId:'fixture-staff-00001',text:'Reply from staff',photos:[attachment]};
 const sent=await employee('reply',reply,{multipart:true});ck(sent.status,200);const replyId=(await json(sent)).messageId;
 const sentAgain=await employee('reply',reply,{multipart:true});ck(sentAgain.status,200);ck((await json(sentAgain)).messageId,replyId);ck(messages.length,2);
 const guestHistory=await json(await guest('history',{},token));ck(guestHistory.messages.length,2);ck(guestHistory.messages[1].side,'staff');ck(guestHistory.messages[1].text,reply.text);
 const replyPhoto=guestHistory.messages[1].photos[0].id;
 ck((await guest('photo',{id:replyPhoto},token)).status,200);ck((await guest('photo',{id:replyPhoto},token2)).status,404);
 ck((await employee('close',{guestId:visitor})).status,200);ck((await json(await employee('list',{limit:100,before:null}))).threads[0].closed,true);
 ck((await guest('send',{...draft,requestId:'fixture-reopen-0001'},token,{multipart:true})).status,200);ck((await json(await employee('list',{limit:100,before:null}))).threads[0].closed,false);
 ck((await guest('revoke',{},token)).status,200);ck((await guest('resume',{},token)).status,401);ck((await guest('history',{},token)).status,401);
 ck((await guest('history',{},token2)).status,200);ck((await json(await guest('history',{},token2))).messages.length,0);
 ck((await runtime.cleanup()).ok,false);
 return {checks,queries,closes,authorizations,decodes,fixtureMessages:messages.length,fixturePhotos:photos.size};
}
