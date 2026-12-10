import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
// Synthetic UI state controller. No live credentials, DOM, network or deployment.
export function createHistoryUI(request,{mode='closed',limit=20}={}){
 let ctx=null,generation=0,active=null,online=true;
 let state={status:'closed',messages:[],revision:0,nextCursor:null,readThrough:0,unread:0,anchor:null};
 const snapshot=()=>JSON.parse(JSON.stringify(state));
 const clear=status=>{state={status,messages:[],revision:0,nextCursor:null,readThrough:0,unread:0,anchor:null}};
 const cancel=status=>{generation++;active=null;clear(status)};
 const positive=n=>Number.isSafeInteger(n)&&n>0;
 const count=n=>Number.isSafeInteger(n)&&n>=0;
 const valid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
 function select(c){cancel('closed');ctx=null;if(mode!=='synthetic-only'||!c||!valid(c.actor)||!valid(c.thread)||!valid(c.session))return;ctx={actor:c.actor,thread:c.thread,session:c.session};clear(online?'idle':'offline')}
 function setOnline(v){online=v===true;cancel(ctx?(online?'idle':'offline'):'closed')}
 function logout(){ctx=null;cancel('closed')}
 const validStatus=d=>positive(d?.revision)&&count(d.readThrough)&&d.readThrough<=d.revision&&count(d.unread);
 function validPage(d){return d?.code==='ok'&&validStatus(d)&&Array.isArray(d.messages)&&d.messages.length<=limit&&d.messages.every((m,i)=>m&&Object.keys(m).sort().join()==='authorRole,body,kind,seq'&&positive(m.seq)&&m.seq<=d.revision&&(!i||m.seq>d.messages[i-1].seq)&&['member','staff'].includes(m.authorRole)&&['text','image'].includes(m.kind)&&typeof m.body==='string'&&m.body.length<=500)&&(d.nextCursor===null||(typeof d.nextCursor==='string'&&d.nextCursor.length>0&&d.nextCursor.length<=1024&&d.messages.length===limit))}
 async function work(kind,seq){
  if(mode!=='synthetic-only'||!ctx||!online||active)return 'blocked';
  if(kind==='older'&&(!state.nextCursor||state.status!=='ready'))return 'blocked';
  if(kind==='read'&&(state.status!=='ready'||!state.messages.some(x=>x.seq===seq)))return 'blocked';
  const old=snapshot(),g=generation,c={...ctx},marker={};active=marker;
  if(kind==='refresh')clear('loading');else state.status='loading';
  try{
   const r=await request(c,kind==='read'?'/read':'/history',kind==='read'?{'x-fixture-seq':String(seq),'x-fixture-revision':String(old.revision)}:{'x-fixture-limit':String(limit),...(kind==='older'?{'x-fixture-cursor':old.nextCursor}:{})});
   if(g!==generation||active!==marker)return 'stale';
   if(r?.status!==200){clear(r?.status===403?'denied':r?.status===409?'refresh_required':'unavailable');return state.status}
   const d=r.data;
   if(kind==='read'){
    if(d?.code!=='ok'||!validStatus(d)||d.revision!==old.revision||d.readThrough<Math.max(seq,old.readThrough)){clear('refresh_required');return state.status}
    state={...old,status:'ready',readThrough:d.readThrough,unread:d.unread};return 'ready';
   }
   if(!validPage(d)){clear('invalid_response');return state.status}
   if(kind==='older'&&(d.revision!==old.revision||!d.messages.length||d.messages.at(-1).seq>=old.messages[0].seq||d.nextCursor===old.nextCursor||d.readThrough<old.readThrough)){clear('refresh_required');return state.status}
   // Anchor is the first previously displayed message; DOM scroll correction is separate.
   const messages=kind==='older'?[...d.messages,...old.messages]:d.messages;
   if(messages.length>500){state={...old,status:'ready',nextCursor:null,anchor:null};return 'history_limit'}
   state={status:'ready',messages:JSON.parse(JSON.stringify(messages)),revision:d.revision,nextCursor:d.nextCursor,readThrough:d.readThrough,unread:d.unread,anchor:kind==='older'?old.messages[0].seq:null};return 'ready';
  }catch{if(g!==generation||active!==marker)return 'stale';clear('unavailable');return state.status}
  finally{if(active===marker)active=null}
 }
 return {select,setOnline,logout,state:snapshot,refresh:()=>work('refresh'),older:()=>work('older'),markRead:seq=>work('read',seq)};
}
async function run(){
 const checks=[],check=(n,v)=>{assert.ok(v,n);checks.push(n)};
 const raw=readFileSync(process.argv[2]??new URL('./customer-service-v083-history-read-sync-local.mjs',import.meta.url));
 const hash=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');assert.equal(hash,'a2f96887c0bf5f3ec9ccb2c694450537a0acb3b9');
 const source=raw.toString('utf8');assert.ok(source.endsWith('await test();\n'));
 const {open}=await import('data:text/javascript;base64,'+Buffer.from(source.replace(/await test\(\);\n$/,'export {open};\n')).toString('base64'));
 const dir=mkdtempSync(join(tmpdir(),'mmh-v084-')),path=join(dir,'fixture.db');let f=open(path,'synthetic-only');
 try{
  f.setup();const tokens={m1:f.fixtureSession('m1'),m2:f.fixtureSession('m2'),s1:f.fixtureSession('s1'),s2:f.fixtureSession('s2')};
  const context=(actor,thread,session=actor)=>({actor,thread,session});
  const call=async(c,route,extra={},body=null)=>{const response=await f.handle(new Request('https://fixture.invalid'+route,{method:'POST',headers:{origin:'https://fixture.invalid',authorization:'Bearer '+tokens[c.session],'x-fixture-thread':c.thread,...extra,...(body===null?{}:{'content-type':'application/json'})},...(body===null?{}:{body:JSON.stringify(body)})}));return {status:response.status,data:await response.json()}};
  for(let i=0;i<55;i++)assert.equal((await call(context(i%2?'s1':'m1','t1'),'/send',{}, {op:'fixture-'+i,rev:i+1,kind:'text',body:'fixture '+i})).status,200);
  const closed=createHistoryUI(call);closed.select(context('m1','t1'));check('default closed',await closed.refresh()==='blocked'&&closed.state().messages.length===0);
  const ui=createHistoryUI(call,{mode:'synthetic-only'});ui.select(context('m1','t1'));
  check('latest page connected to actual local handler',await ui.refresh()==='ready'&&ui.state().messages.length===20&&ui.state().messages[0].seq===37);
  check('unread shown without automatic read',ui.state().unread===27&&ui.state().readThrough===0);
  check('older prepends and anchor retained',await ui.older()==='ready'&&ui.state().messages.length===40&&ui.state().anchor===37);
  check('final page ordered unique',await ui.older()==='ready'&&ui.state().messages.length===55&&ui.state().messages.every((x,i)=>x.seq===i+2)&&ui.state().nextCursor===null);
  check('end of history no extra call',await ui.older()==='blocked');
  check('unseen sequence rejected',await ui.markRead(57)==='blocked');
  check('read updates server and UI',await ui.markRead(40)==='ready'&&ui.state().readThrough===40&&ui.state().unread===8);
  tokens.device=f.fixtureSession('m1');const other=createHistoryUI(call,{mode:'synthetic-only'});other.select(context('m1','t1','device'));
  check('second session receives same read position',await other.refresh()==='ready'&&other.state().readThrough===40);
  check('monotonic read position',await ui.markRead(20)==='ready'&&ui.state().readThrough===40);
  const copied=ui.state();copied.messages[0].body='tampered';check('state copy protects view',ui.state().messages[0].body!=='tampered');
  await ui.refresh();assert.equal((await call(context('s1','t1'),'/send',{}, {op:'new',rev:56,kind:'text',body:'new fixture'})).status,200);
  check('new revision invalidates old page',await ui.older()==='refresh_required'&&ui.state().messages.length===0);
  check('manual refresh latest message',await ui.refresh()==='ready'&&ui.state().messages.at(-1).seq===57);
  ui.select(context('m2','t1'));check('switch clears previous conversation immediately',ui.state().messages.length===0);
  check('cross owner response denied',await ui.refresh()==='denied'&&ui.state().messages.length===0);
  ui.select(context('s1','t1'));await ui.refresh();f.run("UPDATE thread SET staff='s2',rev=rev+1 WHERE id='t1'");
  check('reassigned staff clears old view on refresh',await ui.refresh()==='denied'&&ui.state().messages.length===0);
  ui.select(context('m1','t1'));await ui.refresh();ui.setOnline(false);check('offline hides messages and unread',ui.state().status==='offline'&&ui.state().messages.length===0&&ui.state().unread===0&&await ui.refresh()==='blocked');
  ui.setOnline(true);check('reconnect requires fresh load',ui.state().status==='idle'&&await ui.refresh()==='ready');
  const queue=[];const delayed=createHistoryUI((...args)=>new Promise(resolve=>queue.push(async()=>resolve(await call(...args)))),{mode:'synthetic-only'});
  delayed.select(context('m1','t1'));const p=delayed.refresh();check('single in-flight request',await delayed.refresh()==='blocked'&&queue.length===1);
  delayed.select(context('m2','t2'));const q=delayed.refresh();await queue[1]();check('new conversation loads',await q==='ready'&&delayed.state().messages.length===0);await queue[0]();check('late old response suppressed',await p==='stale'&&delayed.state().messages.length===0);
  delayed.select(context('m1','t1'));const z=delayed.refresh();delayed.logout();await queue[2]();check('logout suppresses late response',await z==='stale'&&delayed.state().status==='closed');
  const malformed=createHistoryUI(async()=>({status:200,data:{code:'ok',revision:2,messages:[{seq:2,kind:'text',body:'x',authorRole:'staff',secret:'x'}],nextCursor:null,readThrough:0,unread:1}}),{mode:'synthetic-only'});malformed.select(context('m1','t1'));check('unexpected message fields rejected',await malformed.refresh()==='invalid_response'&&malformed.state().messages.length===0);
  const failed=createHistoryUI(async()=>{throw Error('fixture offline')},{mode:'synthetic-only'});failed.select(context('m1','t1'));check('transport rejection fails closed',await failed.refresh()==='unavailable'&&failed.state().messages.length===0);
  f.close();f=open(path,'synthetic-only');ui.select(context('m1','t1'));check('read position restored after DB reopen',await ui.refresh()==='ready'&&ui.state().readThrough===40);
 }finally{f.close();rmSync(dir,{recursive:true,force:true})}
 check('temporary directory removed',!existsSync(dir));console.log(JSON.stringify({passed:checks.length,checks,node:process.version}));
}
await run();
