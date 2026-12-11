// Staff-only service boundary candidate. No network or DB implementation.
// Never delegate to mmh_list_feedback / mmh_update_feedback with a shared admin credential.
// Each execute operation MUST be one durable transaction: validate live staff realm/AAL2,
// epoch, session expiry, credential revision, trusted IP policy, rate limits and assignment
// under the same transaction/locks as the read or mutation. Fail closed on uncertainty.
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(x);
const integer=(x,max)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
const shape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys;
const str=(v,max)=>typeof v==='string'&&v.length<=max;
const result=(status,body)=>({status,body,headers:{'Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'}});
function createStaffDeskService({enabled=false,reviewedIsolation=false,origin,ingress,execute}={}){
 const ready=enabled===true&&reviewedIsolation===true&&typeof origin==='string'&&/^https:\/\/[^/?#]+$/.test(origin)&&typeof ingress==='function'&&typeof execute==='function';
 const deny=()=>result(403,{error:'access_denied'}),closed=()=>result(503,{error:'service_unavailable'}),bad=()=>result(400,{error:'invalid_request'});
 const safeThread=t=>id(t?.id)&&str(t.uid,40)&&str(t.nickname,100)&&integer(t.revision,Number.MAX_SAFE_INTEGER)&&integer(t.unread,100000);
 const safeMessage=m=>id(m?.id)&&['member','staff'].includes(m.sender)&&str(m.text,2000)&&integer(m.createdAt,8640000000000000)&&typeof m.read==='boolean';
 return async req=>{
  if(!ready)return closed();
  if(req?.method!=='POST'||req.origin!==origin||!token(req.staffCookie))return deny();
  if(req.contentType!=='application/json'||!str(req.body,8192))return bad();
  let b;try{b=JSON.parse(req.body)}catch{return bad()}
  const action=req.route;
  if(action==='list'){if(!shape(b,'cursor,limit')||!(b.cursor===null||token(b.cursor))||!integer(b.limit,50)||b.limit<1)return bad()}
  else if(action==='history'){if(!shape(b,'cursor,limit,threadId')||!id(b.threadId)||!(b.cursor===null||token(b.cursor))||!integer(b.limit,50)||b.limit<1)return bad()}
  else if(action==='send'){if(!shape(b,'expectedRevision,operationId,text,threadId')||!id(b.threadId)||!id(b.operationId)||!integer(b.expectedRevision,Number.MAX_SAFE_INTEGER)||!str(b.text,2000)||!b.text.trim())return bad()}
  else if(action==='read'){if(!shape(b,'messageId,threadId')||!id(b.threadId)||!id(b.messageId))return bad()}
  else return bad();
  try{
   const ip=await ingress(req);if(ip?.trusted!==true||!str(ip.key,128)||!ip.key)return deny();
   // Single adapter call, no separate precheck-then-write, no client-supplied actor or role.
   const v=await execute({action,session:req.staffCookie,ipKey:ip.key,params:Object.freeze({...b})});
   if(v?.code==='denied')return deny();
   if(v?.code==='conflict')return result(409,{error:'refresh_required'});
   if(v?.code==='limited')return result(429,{error:'try_later'});
   if(v?.ok!==true)return closed();
   if(action==='list'){
    if(!Array.isArray(v.threads)||v.threads.length>b.limit||!v.threads.every(safeThread)||!(v.cursor===null||token(v.cursor)))return closed();
    return result(200,{threads:v.threads.map(({id,uid,nickname,revision,unread})=>({id,uid,nickname,revision,unread})),cursor:v.cursor});
   }
   if(action==='history'){
    if(v.threadId!==b.threadId||!Array.isArray(v.messages)||v.messages.length>b.limit||!v.messages.every(safeMessage)||!(v.cursor===null||token(v.cursor)))return closed();
    return result(200,{threadId:v.threadId,messages:v.messages.map(({id,sender,text,createdAt,read})=>({id,sender,text,createdAt,read})),cursor:v.cursor});
   }
   if(action==='send'){
    if(v.threadId!==b.threadId||v.operationId!==b.operationId||!id(v.messageId)||!integer(v.revision,Number.MAX_SAFE_INTEGER)||v.revision<=b.expectedRevision)return closed();
    return result(200,{threadId:v.threadId,operationId:v.operationId,messageId:v.messageId,revision:v.revision});
   }
   if(v.threadId!==b.threadId||v.messageId!==b.messageId||v.read!==true)return closed();
   return result(200,{threadId:v.threadId,messageId:v.messageId,read:true});
  }catch{return closed()} // uncertain send never retried by this service
 };
}
async function regressionDesk(){
 const checks=[],check=(n,x)=>{if(!x)throw Error(n);checks.push(n)};
 const thread='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',operation='00000000-0000-4000-8000-000000000003',message='00000000-0000-4000-8000-000000000004',session='s'.repeat(40),origin='https://fixture.invalid';
 let calls=0,mode='ok',last;
 const execute=async x=>{calls++;last=x;if(mode==='error')throw Error('uncertain');if(mode!=='ok')return {code:mode};if(x.action==='list')return {ok:true,threads:[{id:thread,uid:'0001',nickname:'Demo',revision:1,unread:0,email:'not returned'}],cursor:null};if(x.action==='history')return {ok:true,threadId:x.params.threadId,messages:[{id:message,sender:'member',text:'Demo',createdAt:100,read:false,private:'not returned'}],cursor:null};if(x.action==='send')return {ok:true,threadId:x.params.threadId,operationId:x.params.operationId,messageId:message,revision:2};return {ok:true,threadId:x.params.threadId,messageId:x.params.messageId,read:true}};
 const make=(opts={})=>createStaffDeskService({enabled:true,reviewedIsolation:true,origin,ingress:async()=>({trusted:true,key:'fixture-ip'}),execute,...opts});
 const req=(route,b,extra={})=>({route,method:'POST',origin,staffCookie:session,contentType:'application/json',body:JSON.stringify(b),...extra});
 const list={cursor:null,limit:20},send={threadId:thread,operationId:operation,expectedRevision:1,text:'Demo reply'},h={threadId:thread,cursor:null,limit:20};
 check('default closed',(await createStaffDeskService()(req('list',list))).status===503&&calls===0);
 check('unreviewed isolation closed',(await make({reviewedIsolation:false})(req('list',list))).status===503&&calls===0);
 check('missing staff cookie',(await make()(req('list',list,{staffCookie:''}))).status===403&&calls===0);
 check('cross origin',(await make()(req('list',list,{origin:'https://other.invalid'}))).status===403&&calls===0);
 check('untrusted IP',(await make({ingress:async()=>({trusted:false})})(req('list',list))).status===403&&calls===0);
 check('client actor rejected',(await make()(req('list',{...list,actor:'admin'}))).status===400&&calls===0);
 check('oversized page rejected',(await make()(req('list',{...list,limit:51}))).status===400&&calls===0);
 const api=make(),l=await api(req('list',list));
 check('list projection',l.status===200&&l.body.threads.length===1&&!('email' in l.body.threads[0]));
 check('server session forwarded',last.session===session&&last.ipKey==='fixture-ip'&&calls===1);
 const hr=await api(req('history',h));check('history projection',hr.status===200&&!('private' in hr.body.messages[0]));
 mode='denied';check('unassigned thread denied',(await api(req('history',{...h,threadId:other}))).status===403);
 check('revoked session denied',(await api(req('send',send))).status===403);
 mode='conflict';check('revision conflict',(await api(req('send',send))).status===409);
 mode='limited';check('rate limit',(await api(req('send',send))).status===429);
 mode='ok';const sr=await api(req('send',send));check('send receipt exact',sr.status===200&&sr.body.operationId===operation&&sr.body.revision===2);
 check('read receipt',(await api(req('read',{threadId:thread,messageId:message}))).body.read===true);
 mode='error';const before=calls;check('uncertain send no retry',(await api(req('send',send))).status===503&&calls===before+1);
 check('unknown route denied',(await api(req('admin-reset',{}))).status===400);
 const wrong=make({execute:async()=>({ok:true,threadId:other,operationId:operation,messageId:message,revision:2})});
 check('mismatched receipt denied',(await wrong(req('send',send))).status===503);
 return {passed:checks.length,checks};
}
export {createStaffDeskService,regressionDesk};
