'use strict';
// V0.6.3 offline service contract fixture. No HTTP, auth credentials, persistent storage or live AI.
function createV063({mode='closed'}={}){
 const actors=new Map([['m1',{role:'member',epoch:1,enabled:true}],['m2',{role:'member',epoch:1,enabled:true}],['s1',{role:'staff',epoch:1,enabled:true}],['s2',{role:'staff',epoch:1,enabled:true}]]);
 const threads=new Map([['t1',{member:'m1',owner:'s1',mode:'human',revision:1,items:[],receipts:new Map()}],['t2',{member:'m2',owner:'s2',mode:'human',revision:1,items:[],receipts:new Map()}]]);
 const deny=()=>({status:'denied'}),invalid=()=>({status:'invalid'});
 const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
 const integer=x=>Number.isSafeInteger(x)&&x>=1;
 function access(ctx,thread){
  if(mode!=='synthetic-only'||!ctx||!id(ctx.id)||!id(thread))return null;
  const a=actors.get(ctx.id),t=threads.get(thread);
  if(!a||!t||!a.enabled||a.epoch!==ctx.epoch||a.role!==ctx.role)return null;
  return (a.role==='member'&&t.member===ctx.id)||(a.role==='staff'&&t.owner===ctx.id&&['human','closed'].includes(t.mode))?t:null;
 }
 function page(ctx,thread,{before=null,limit=20,revision=null}={}){
  const t=access(ctx,thread);if(!t)return deny();
  if(!integer(limit)||limit>50||(before!==null&&!integer(before))||(revision!==null&&!integer(revision))||(before!==null&&revision===null))return invalid();
  if(revision!==null&&revision!==t.revision)return {status:'conflict'};
  const rows=t.items.filter(x=>before===null||x.seq<before);
  const selected=rows.slice(-limit);
  return {status:'ok',thread,revision:t.revision,items:selected.map(x=>({seq:x.seq,from:x.from,text:x.text})),before:rows.length>limit?selected[0].seq:null};
 }
 function send(ctx,thread,{operation,body,revision}={}){
  const t=access(ctx,thread);if(!t)return deny();
  if(!id(operation)||typeof body!=='string'||!body.trim()||body.length>500||!integer(revision))return invalid();
  const key=JSON.stringify([ctx.id,operation]),old=t.receipts.get(key);
  if(old)return old.epoch===ctx.epoch&&old.body===body?{status:'duplicate',seq:old.seq}:{status:'operation_conflict'};
  if(t.mode==='closed')return {status:'closed'};
  if(revision!==t.revision)return {status:'conflict'};
  if(t.items.length>=200)return {status:'fixture_limit'};
  const seq=++t.revision;
  t.items.push({seq,from:ctx.role,text:body});
  t.receipts.set(key,{seq,body,epoch:ctx.epoch});
  return {status:'sent',seq};
 }
 function receipt(ctx,thread,{operation,body}={}){
  const t=access(ctx,thread);if(!t)return deny();
  if(!id(operation)||typeof body!=='string'||!body.trim()||body.length>500)return invalid();
  const old=t.receipts.get(JSON.stringify([ctx.id,operation]));
  if(!old)return {status:'unknown'};
  if(old.epoch!==ctx.epoch||old.body!==body)return {status:'operation_conflict'};
  return {status:'committed',seq:old.seq};
 }
 // Fixture control plane only, no exposed admin endpoint.
 function fixtureChange(thread,patch){
  if(mode!=='synthetic-only')return false;
  const t=threads.get(thread);if(!t)return false;Object.assign(t,patch);t.revision++;return true;
 }
 function fixtureRevoke(actor){if(mode!=='synthetic-only'||!actors.has(actor))return false;actors.get(actor).epoch++;return true}
 return {page,send,receipt,fixtureChange,fixtureRevoke};
}
// Single operation recovery controller; context switch discards pending display; never silently retries.
function createRecovery(adapter,{mode='closed'}={}){
 let generation=0,ctx=null,thread=null,pending=null,busy=false;
 const state=()=>({status:pending?.status??'idle',operation:pending?.operation??null,seq:pending?.seq??null,busy});
 function select(c,t){generation++;ctx=null;thread=null;pending=null;busy=false;if(mode==='synthetic-only'&&c&&typeof t==='string'){ctx={...c};thread=t}return state()}
 async function send(input){
  if(!ctx||busy||pending&&pending.status==='unknown')return {status:'blocked'};
  const g=generation;busy=true;pending={...input,status:'sending'};
  try{const r=await adapter.send(ctx,thread,input);if(g!==generation)return {status:'stale'};const valid=r&&((['sent','duplicate'].includes(r.status)&&Number.isSafeInteger(r.seq)&&r.seq>0)||['denied','invalid','closed','conflict','operation_conflict','fixture_limit'].includes(r.status));pending={...pending,status:valid?r.status:'unknown',seq:valid&&['sent','duplicate'].includes(r.status)?r.seq:null};busy=false;return state()}
  catch{if(g!==generation)return {status:'stale'};pending.status='unknown';busy=false;return state()}
  finally{if(g===generation)busy=false}
 }
 async function recover(){
  if(!ctx||busy||pending?.status!=='unknown')return {status:'blocked'};
  const g=generation;busy=true;
  try{const r=await adapter.receipt(ctx,thread,{operation:pending.operation,body:pending.body});if(g!==generation)return {status:'stale'};const valid=r&&((r.status==='committed'&&Number.isSafeInteger(r.seq)&&r.seq>0)||['denied','invalid','operation_conflict','unknown'].includes(r.status));pending={...pending,status:valid?r.status:'unknown',seq:valid&&r.status==='committed'?r.seq:null};busy=false;return state()}
  catch{if(g!==generation)return {status:'stale'};busy=false;return state()}
  finally{if(g===generation)busy=false}
 }
 return {select,state,send,recover,clear:()=>select(null,null)};
}
async function runV063(){
 const checks=[];const check=(name,v)=>{if(!v)throw Error(name);checks.push(name)};
 const m={id:'m1',role:'member',epoch:1},other={id:'m2',role:'member',epoch:1},s={id:'s1',role:'staff',epoch:1},s2={id:'s2',role:'staff',epoch:1};
 const service=createV063({mode:'synthetic-only'}),page=(c=m,o={})=>service.page(c,'t1',o);
 check('default closed',createV063().page(m,'t1').status==='denied');
 check('production closed',createV063({mode:'production'}).page(m,'t1').status==='denied');
 check('empty history',page().items.length===0&&page().before===null);
 check('other member denied',page(other).status==='denied');
 check('unassigned staff denied',page(s2).status==='denied');
 check('forged role denied',page({...m,role:'staff'}).status==='denied');
 for(let i=0;i<7;i++){const r=service.send(m,'t1',{operation:'op'+i,body:'message '+i,revision:i+1});if(r.status!=='sent')throw Error('seed failed')}
 const p=page(m,{limit:3});
 check('latest page bounded',p.items.map(x=>x.seq).join(',')==='6,7,8'&&p.before===6);
 const q=page(m,{limit:3,before:p.before,revision:p.revision});
 check('older page stable',q.items.map(x=>x.seq).join(',')==='3,4,5'&&q.before===3);
 const r=page(m,{limit:3,before:q.before,revision:q.revision});
 check('last page',r.items.length===1&&r.items[0].seq===2&&r.before===null);
 check('page no duplicate',new Set([...r.items,...q.items,...p.items].map(x=>x.seq)).size===7);
 check('limit rejected',page(m,{limit:51}).status==='invalid');
 check('cursor requires revision',page(m,{before:6}).status==='invalid');
 check('bad cursor rejected',page(m,{before:-1,revision:8}).status==='invalid');
 check('minimal history projection',Object.keys(p.items[0]).sort().join(',')==='from,seq,text');
 check('assigned staff read',page(s).items.length===7);
 check('original receipt',service.receipt(m,'t1',{operation:'op0',body:'message 0'}).seq===2);
 check('receipt body mismatch',service.receipt(m,'t1',{operation:'op0',body:'changed'}).status==='operation_conflict');
 check('receipt other member denied',service.receipt(other,'t1',{operation:'op0',body:'message 0'}).status==='denied');
 check('receipt actor scoped',service.receipt(s,'t1',{operation:'op0',body:'message 0'}).status==='unknown');
 check('same operation stale revision duplicate',service.send(m,'t1',{operation:'op0',body:'message 0',revision:1}).status==='duplicate');
 check('altered duplicate denied',service.send(m,'t1',{operation:'op0',body:'changed',revision:8}).status==='operation_conflict');
 check('stale new operation denied',service.send(m,'t1',{operation:'new',body:'stale',revision:1}).status==='conflict');
 let sends=0;
 const client=createRecovery({send:async(c,t,x)=>{sends++;service.send(c,t,x);throw Error('lost response')},receipt:async(...args)=>service.receipt(...args)},{mode:'synthetic-only'});
 client.select(m,'t1');
 check('lost response unknown',(await client.send({operation:'lost',body:'fixture lost ack',revision:8})).status==='unknown');
 check('uncertain send blocks new send',(await client.send({operation:'other',body:'other',revision:9})).status==='blocked'&&sends===1);
 check('read-only receipt recovery',(await client.recover()).status==='committed'&&sends===1);
 check('single stored message',page().items.filter(x=>x.text==='fixture lost ack').length===1);
 check('old page revision rejected',page(m,{before:p.before,revision:p.revision}).status==='conflict');
 const offline=createRecovery({send:async()=>{throw Error('before write')},receipt:async(...a)=>service.receipt(...a)},{mode:'synthetic-only'});
 offline.select(m,'t1');await offline.send({operation:'absent',body:'not sent',revision:9});
 check('missing receipt remains unknown',(await offline.recover()).status==='unknown');
 check('missing receipt cannot imply retry safe',(await offline.send({operation:'other',body:'no',revision:9})).status==='blocked');
 let release;const delayed=createRecovery({send:async()=>new Promise(resolve=>{release=resolve}),receipt:async()=>({status:'unknown'})},{mode:'synthetic-only'});
 delayed.select(m,'t1');const job=delayed.send({operation:'pending',body:'pending',revision:9});
 check('single inflight',(await delayed.send({})).status==='blocked');
 delayed.select(other,'t2');release({status:'sent',seq:10});
 check('old context response ignored',(await job).status==='stale'&&delayed.state().status==='idle');
 check('reassign changes authorization',service.fixtureChange('t1',{owner:'s2'})&&page(s).status==='denied'&&page(s2).status==='ok');
 check('revoke current epoch',service.fixtureRevoke('s2')&&page(s2).status==='denied');
 check('close preserves member history',service.fixtureChange('t1',{mode:'closed'})&&page().items.length===8);
 check('closed cannot send',service.send(m,'t1',{operation:'closed',body:'no',revision:11}).status==='closed');
 check('closed receipt recoverable',service.receipt(m,'t1',{operation:'lost',body:'fixture lost ack'}).status==='committed');
 check('new epoch cannot recover old receipt',service.fixtureRevoke('m1')&&service.receipt({...m,epoch:2},'t1',{operation:'lost',body:'fixture lost ack'}).status==='operation_conflict');
 check('old member epoch denied',page().status==='denied');
 client.clear();check('clear pending state',client.state().status==='idle'&&(await client.recover()).status==='blocked');
 const bad=createRecovery({send:async()=>({status:'sent'}),receipt:async()=>({status:'committed',seq:-1})},{mode:'synthetic-only'});
 bad.select(m,'t1');const badSend=await bad.send({operation:'bad',body:'fixture',revision:1});
 check('invalid send acknowledgement fails closed',badSend.status==='unknown'&&badSend.busy===false);
 const badReceipt=await bad.recover();check('invalid receipt fails closed',badReceipt.status==='unknown'&&badReceipt.busy===false);
 const good=createRecovery({send:async()=>({status:'sent',seq:2}),receipt:async()=>({status:'committed',seq:2})},{mode:'synthetic-only'});
 good.select(m,'t1');check('successful response releases busy',(await good.send({operation:'good',body:'fixture',revision:1})).busy===false);
 const fail=createRecovery({send:async()=>{throw Error('offline')},receipt:async()=>{throw Error('offline')}},{mode:'synthetic-only'});
 fail.select(m,'t1');check('send failure releases busy',(await fail.send({operation:'fail',body:'fixture',revision:1})).busy===false);
 check('receipt failure releases busy',(await fail.recover()).busy===false&&fail.state().status==='unknown');
 return checks;
}
if(typeof module!=='undefined')module.exports={createV063,createRecovery,runV063};
