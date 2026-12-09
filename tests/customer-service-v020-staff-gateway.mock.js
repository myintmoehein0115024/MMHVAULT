'use strict';
// Non-deployed reference gateway. The default is closed. No SDK, credentials, DB or network.
// Adapter must verify provider tokens AND enforce grant/session/assignment atomically in DB.
// The synthetic adapter below is NOT a production implementation.
function createStaffGateway({enabled=false,origin,verify,operate,now=()=>Date.now()}={}){
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const result=(status,body)=>({status,headers:{'Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'},body});
 const deny=()=>result(403,{error:'access_denied'});
 const validRev=x=>Number.isSafeInteger(x)&&x>=1;
 const isText=(x,n)=>typeof x==='string'&&x.length<=n;
 function shape(action,data){
  if(action==='list'){
   if(!Array.isArray(data)||data.length>50||data.some(x=>!x||!uuid(x.id)||!isText(x.uid,32)||!validRev(x.revision)))return null;
   return {threads:data.map(({id,uid,revision})=>({id,uid,revision}))};
  }
  if(action==='detail'){
   if(!data||!uuid(data.id)||!isText(data.uid,32)||!(data.nickname===null||isText(data.nickname,40))||!validRev(data.revision))return null;
   return {id:data.id,uid:data.uid,nickname:data.nickname,revision:data.revision};
  }
  if(action==='reply'){
   if(!data||!validRev(data.revision)||typeof data.replayed!=='boolean')return null;
   return {revision:data.revision,replayed:data.replayed};
  }
  return null;
 }
 return async function handle(req){
  if(!enabled||typeof verify!=='function'||typeof operate!=='function'||typeof origin!=='string'||!origin.startsWith('https://'))return result(503,{error:'service_closed'});
  if(!req||req.method!=='POST')return result(405,{error:'method_not_allowed'});
  if(req.origin!==origin)return deny();
  if(req.contentType!=='application/json')return result(415,{error:'invalid_content_type'});
  if(typeof req.body!=='string'||req.body.length>8192)return result(413,{error:'invalid_size'});
  if(typeof req.authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(req.authorization))return deny();
  let input;try{input=JSON.parse(req.body)}catch(_){return result(400,{error:'invalid_request'})}
  if(!input||typeof input!=='object'||Array.isArray(input))return result(400,{error:'invalid_request'});
  const action=input.action,fields={list:['action'],detail:['action','threadId'],reply:['action','threadId','revision','operationId','text']};
  if(!Object.hasOwn(fields,action)||Object.keys(input).some(k=>!fields[action].includes(k)))return result(400,{error:'invalid_request'});
  if(action!=='list'&&!uuid(input.threadId))return result(400,{error:'invalid_request'});
  if(action==='reply'&&(!uuid(input.operationId)||!validRev(input.revision)||!isText(input.text,2000)||!input.text.trim()))return result(400,{error:'invalid_request'});
  try{
   // Verification result comes ONLY from trusted server adapter, never request JSON or decoded unverified JWT.
   const v=await verify(req.authorization.slice(7));
   if(!v||v.verified!==true||v.aal!=='aal2'||!uuid(v.actorId)||!uuid(v.sessionId)||!Number.isFinite(v.expiresAt)||v.expiresAt<=now())return deny();
   const command=action==='list'?{action}:action==='detail'?{action,threadId:input.threadId}:{action,threadId:input.threadId,revision:input.revision,operationId:input.operationId,text:input.text.trim()};
   // Must be one atomic DB operation including current session admission, epoch, assignment and write.
   const out=await operate({actorId:v.actorId,sessionId:v.sessionId,expiresAt:v.expiresAt,command});
   if(!out||out.ok!==true)return out?.reason==='revision_conflict'?result(409,{error:'revision_conflict'}):deny();
   const body=shape(action,out.data);
   if(!body||(action==='detail'&&body.id!==command.threadId))return result(503,{error:'service_unavailable'});
   return result(200,body);
  }catch(_){return result(503,{error:'service_unavailable'})}
 };
}
async function runV020(){
 const r=[],check=(name,pass)=>r.push({name,pass:!!pass});
 const a='00000000-0000-4000-8000-000000000001',s='00000000-0000-4000-8000-000000000002',thread='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002',op='20000000-0000-4000-8000-000000000001';
 let verified=0,operated=0,active=true,assigned=true,rev=1,stored=null;
 const config={enabled:true,origin:'https://fixture.invalid',now:()=>1000,verify:async token=>{verified++;if(token==='bad')return null;if(token==='throw')throw Error('private error');return {verified:token!=='unverified',aal:token==='low'?'aal1':'aal2',actorId:a,sessionId:token==='no-session'?null:s,expiresAt:token==='expired'?999:2000}},operate:async x=>{operated++;if(!active||!assigned||x.actorId!==a||x.sessionId!==s)return {ok:false};const c=x.command;if(c.action==='list')return {ok:true,data:[{id:thread,uid:'0001',revision:rev,email:'not returned'}]};if(c.threadId!==thread)return {ok:false};if(c.action==='detail')return {ok:true,data:{id:thread,uid:'0001',nickname:'Demo',revision:rev,email:'not returned'}};if(stored&&stored.op===c.operationId)return stored.text===c.text&&stored.base===c.revision?{ok:true,data:{revision:stored.result,replayed:true}}:{ok:false};if(c.revision!==rev)return {ok:false,reason:'revision_conflict'};stored={op:c.operationId,text:c.text,base:rev,result:++rev};return {ok:true,data:{revision:rev,replayed:false}}}};
 const h=createStaffGateway(config),req={method:'POST',origin:config.origin,contentType:'application/json',authorization:'Bearer good',body:'{"action":"list"}'},call=(input,extra={})=>h({...req,body:JSON.stringify(input),...extra});
 check('default closed',(await createStaffGateway()(req)).status===503);
 check('missing adapter closed',(await createStaffGateway({...config,operate:null})(req)).status===503);
 check('non HTTPS closed',(await createStaffGateway({...config,origin:'http://fixture.invalid'})(req)).status===503);
 check('GET rejected',(await h({...req,method:'GET'})).status===405);
 check('foreign origin rejected',(await h({...req,origin:'https://other.invalid'})).status===403);
 check('wrong content type',(await h({...req,contentType:'text/plain'})).status===415);
 check('oversize rejected',(await h({...req,body:'x'.repeat(8193)})).status===413);
 check('malformed JSON rejected',(await h({...req,body:'{'})).status===400);
 check('missing bearer rejected',(await h({...req,authorization:''})).status===403);
 check('unknown route rejected',(await call({action:'admin'})).status===400);
 check('client actor rejected',(await call({action:'list',actorId:a})).status===400);
 check('client role rejected',(await call({action:'list',role:'admin'})).status===400);
 check('bad thread ID rejected',(await call({action:'detail',threadId:'invalid'})).status===400);
 check('no auth calls on invalid input',verified===0&&operated===0);
 for(const token of ['bad','unverified','low','no-session','expired'])check('denied '+token,(await h({...req,authorization:'Bearer '+token})).status===403);
 check('no database calls for rejected tokens',operated===0);
 const l=await call({action:'list'});check('authorized list projection',l.status===200&&l.body.threads.length===1&&!Object.hasOwn(l.body.threads[0],'email'));check('no-store',l.headers['Cache-Control']==='no-store');
 check('other thread denied',(await call({action:'detail',threadId:other})).status===403);
 const d=await call({action:'detail',threadId:thread});check('minimal detail projection',d.status===200&&d.body.nickname==='Demo'&&!Object.hasOwn(d.body,'email'));
 const cmd={action:'reply',threadId:thread,revision:1,operationId:op,text:'Mock'};
 check('blank reply rejected',(await call({...cmd,text:' '})).status===400);
 check('first reply candidate',(await call(cmd)).body.revision===2);
 check('duplicate replay',(await call(cmd)).body.replayed===true);
 check('changed replay denied',(await call({...cmd,text:'Changed'})).status===403);
 check('stale revision conflict',(await call({...cmd,operationId:other})).status===409);
 assigned=false;check('revoked assignment blocks replay',(await call(cmd)).status===403);assigned=true;
 active=false;check('revoked session denies list',(await call({action:'list'})).status===403);active=true;
 const bad=await h({...req,authorization:'Bearer throw'});check('internal error hidden',bad.status===503&&!JSON.stringify(bad).includes('private error'));
 const wrong=createStaffGateway({...config,operate:async()=>({ok:true,data:{id:other,uid:'0002',nickname:null,revision:1}})});
 check('mismatched detail rejected',(await wrong({...req,body:JSON.stringify({action:'detail',threadId:thread})})).status===503);
 return r;
}
if(typeof module!=='undefined'&&module.exports)module.exports={createStaffGateway,runV020};
