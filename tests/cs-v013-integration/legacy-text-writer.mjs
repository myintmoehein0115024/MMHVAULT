// Compatibility with current Admin [MMHCHAT1] envelope at ba625fd.
// Text only. Do not return existing attachment paths or raw reply to staff clients.
// Untrusted stored legacy data must never silently disappear on append.
const PREFIX='[MMHCHAT1]',MAX=3900;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>=0;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function appendLegacyReply({raw,updatedAt,text,now}={}){
 if(!(raw===null||typeof raw==='string')||typeof text!=='string'||text.length>2000||!text.trim()||!Number.isSafeInteger(now)||now<0||now>8640000000000000)return {ok:false,code:'invalid'};
 if(typeof raw==='string'&&raw.length>MAX)return {ok:false,code:'capacity'};
 let envelope={messages:[]};
 if(raw){
  if(raw.startsWith(PREFIX)){
   try{envelope=JSON.parse(raw.slice(PREFIX.length))}catch{return {ok:false,code:'legacy_invalid'}}
   if(!plain(envelope)||!Array.isArray(envelope.messages)||!envelope.messages.every(m=>plain(m)&&typeof m.text==='string'&&Array.isArray(m.files)&&m.files.every(plain)&&(m.ts===null||typeof m.ts==='string')))return {ok:false,code:'legacy_invalid'};
  }else{
   if(updatedAt!==null&&typeof updatedAt!=='string')return {ok:false,code:'legacy_invalid'};
   envelope.messages.push({text:raw,files:[],ts:updatedAt});
  }
 }
 const payload=PREFIX+JSON.stringify({...envelope,messages:[...envelope.messages,{text,files:[],ts:new Date(now).toISOString()}]});
 if(payload.length>MAX)return {ok:false,code:'capacity'};
 return {ok:true,payload};
}
// Transaction contract. Bind session digest, trusted IP, assigned stable thread UUID,
// and lock its mapped existing member/feedback row before reading or writing.
// All adapters below MUST share one transaction; no separate Admin RPC call.
// A real DB adapter and exact existing schema mapping are not yet available.
function createLegacyTextWriter({enabled=false,reviewedIsolation=false,transaction}={}){
 return async input=>{
  const fail=code=>({ok:false,code});
  if(enabled!==true||reviewedIsolation!==true||typeof transaction!=='function')return fail('unavailable');
  if(!input||typeof input.session!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(input.session)||typeof input.ipKey!=='string'||!input.ipKey||input.ipKey.length>128)return fail('denied');
  const p=input.params;
  if(input.action!=='send'||!plain(p)||Object.keys(p).sort().join(',')!=='expectedRevision,operationId,text,threadId'||!uuid(p.threadId)||!uuid(p.operationId)||!positive(p.expectedRevision)||typeof p.text!=='string'||!p.text.trim()||p.text.length>2000)return fail('invalid');
  try{
   // transaction must return only after durable commit; failed/unknown commit returns no success.
   return await transaction(async tx=>{
    const a=await tx.lockAuthorizedAssignment({session:input.session,ipKey:input.ipKey,threadId:p.threadId});
    if(a?.ok!==true||!uuid(a.staffId)||!uuid(a.memberId)||!uuid(a.feedbackId)||a.threadId!==p.threadId||a.mode!=='human'||a.supportRecord!==true||typeof a.title!=='string'||!a.title.startsWith('[SUPPORT]')||!['new','working','resolved'].includes(a.status)||!positive(a.epoch)||a.epoch===0||!positive(a.revision)||!Number.isSafeInteger(a.now)||a.now<0)return fail('denied');
    // Receipt scoped to assigned thread, employee, epoch, operation and exact input.
    const existing=await tx.findReceipt({threadId:p.threadId,staffId:a.staffId,epoch:a.epoch,operationId:p.operationId});
    if(existing){
     if(existing.feedbackId!==a.feedbackId||existing.memberId!==a.memberId||existing.expectedRevision!==p.expectedRevision||existing.text!==p.text||!uuid(existing.messageId)||!positive(existing.revision)||existing.revision<=p.expectedRevision||existing.revision>a.revision)return fail('conflict');
     return {ok:true,threadId:p.threadId,operationId:p.operationId,messageId:existing.messageId,revision:existing.revision};
    }
    if(a.revision!==p.expectedRevision)return fail('conflict');
    const next=appendLegacyReply({raw:a.reply,updatedAt:a.updatedAt,text:p.text,now:a.now});
    if(!next.ok)return fail(next.code==='capacity'?'limited':'conflict');
    // Preserve the current Admin transition: resolved -> working; otherwise retain status.
    // Adapter must use the same verified member-facing notification semantics as the current RPC,
    // and perform revision-checked write + receipt + audit atomically. No synthetic read receipt.
    // Any mismatch must THROW, not return a failure that commits a partial write.
    const v=await tx.appendAndRecord({threadId:p.threadId,feedbackId:a.feedbackId,memberId:a.memberId,staffId:a.staffId,epoch:a.epoch,expectedRevision:p.expectedRevision,operationId:p.operationId,text:p.text,payload:next.payload,expectedStatus:a.status,nextStatus:a.status==='resolved'?'working':a.status,now:a.now});
    if(v?.ok!==true||!uuid(v.messageId)||v.revision!==p.expectedRevision+1)throw Error('uncertain_write');
    return {ok:true,threadId:p.threadId,operationId:p.operationId,messageId:v.messageId,revision:v.revision};
   });
  }catch{return fail('unavailable')}
 };
}
async function regressionLegacyWriter(){
 const tests=[],ok=(n,v)=>{if(!v)throw Error(n);tests.push(n)};
 const now=1000,ts=new Date(now).toISOString(),append=(raw,text='new',updatedAt=ts)=>appendLegacyReply({raw,updatedAt,text,now});
 ok('empty reply',JSON.parse(append(null).payload.slice(PREFIX.length)).messages.length===1);
 const old=append('original');ok('preserve plain legacy',JSON.parse(old.payload.slice(PREFIX.length)).messages[0].text==='original');
 const obj={extra:'keep',messages:[{text:'old',files:[{path:'fixture/private.png',name:'fixture.png',unknown:1}],ts,other:'preserve'}]};
 const next=JSON.parse(append(PREFIX+JSON.stringify(obj)).payload.slice(PREFIX.length));
 ok('existing attachments exact',JSON.stringify(next.messages[0])===JSON.stringify(obj.messages[0])&&next.extra==='keep');
 ok('new text only',next.messages[1].text==='new'&&next.messages[1].files.length===0&&next.messages[1].ts===ts);
 ok('malformed envelope blocked',!append(PREFIX+'{').ok);
 ok('invalid messages blocked',!append(PREFIX+'{"messages":[null]}').ok);
 ok('capacity protected',append('a'.repeat(3899)).code==='capacity');
 ok('blank reply rejected',!append(null,' ').ok);
 const ids=Array.from({length:5},(_,i)=>'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'));
 const [threadId,staffId,memberId,feedbackId,messageId]=ids,op='00000000-0000-4000-8000-000000000009';
 const input={action:'send',session:'s'.repeat(40),ipKey:'fixture-ip',params:{threadId,operationId:op,expectedRevision:1,text:'new'}};
 let a={ok:true,threadId,staffId,memberId,feedbackId,mode:'human',supportRecord:true,title:'[SUPPORT] Demo',status:'resolved',epoch:1,revision:1,now,reply:'old',updatedAt:ts},receipt=null,writes=0,txs=0,failCommit=false;
 const transaction=async fn=>{txs++;const v=await fn({lockAuthorizedAssignment:async()=>a,findReceipt:async()=>receipt,appendAndRecord:async x=>{writes++;receipt={...x,messageId,revision:2};a={...a,revision:2,reply:x.payload,status:x.nextStatus};return {ok:true,messageId,revision:2}}});if(failCommit)throw Error('lost commit');return v};
 const write=createLegacyTextWriter({enabled:true,reviewedIsolation:true,transaction});
 ok('default closed',(await createLegacyTextWriter()(input)).code==='unavailable'&&txs===0);
 a={...a,mode:'waiting'};ok('human assignment required',(await write(input)).code==='denied'&&writes===0);a={...a,mode:'human'};
 a={...a,title:'Ordinary feedback'};ok('ordinary feedback excluded',(await write(input)).code==='denied'&&writes===0);a={...a,title:'[SUPPORT] Demo',supportRecord:false};ok('verified support classification required',(await write(input)).code==='denied'&&writes===0);a={...a,supportRecord:true,status:'unknown'};ok('unknown status closed',(await write(input)).code==='denied'&&writes===0);a={...a,status:'resolved'};
 ok('revision mismatch',(await write({...input,params:{...input.params,expectedRevision:0}})).code==='conflict'&&writes===0);
 const first=await write(input);ok('send uses compatible format',first.ok&&writes===1&&a.reply.startsWith(PREFIX));ok('resolved status reopens as working',a.status==='working'&&receipt.expectedStatus==='resolved'&&receipt.nextStatus==='working');
 ok('receipt readback no duplicate write',(await write(input)).messageId===messageId&&writes===1);
 ok('changed body conflicts',(await write({...input,params:{...input.params,text:'changed'}})).code==='conflict'&&writes===1);
 a={...a,mode:'closed'};ok('replay requires current authorization',(await write(input)).code==='denied');a={...a,mode:'human'};
 failCommit=true;const count=txs;ok('lost commit no success or retry',(await write(input)).code==='unavailable'&&txs===count+1);
 return {passed:tests.length,tests};
}
export {appendLegacyReply,createLegacyTextWriter,regressionLegacyWriter};
