'use strict';
// V0.6.1 offline snapshot transport prototype, not a live endpoint.
// Caller-supplied fixture context is NOT authentication. No network or persistent cache.
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(v);
const modes=['ai','waiting','human','closed'];
const roles=['member','staff','ai'];
const validText=v=>typeof v==='string'&&v.length>0&&v.length<=500;
function project(t){
 if(!t||!id(t.id)||!Number.isSafeInteger(t.rev)||t.rev<1||!modes.includes(t.mode)||!Array.isArray(t.items)||t.items.length>500)return null;
 if(t.items.some(x=>!x||!roles.includes(x.from)||!validText(x.text)))return null;
 return {id:t.id,rev:t.rev,mode:t.mode,items:t.items.map(x=>({from:x.from,text:x.text}))};
}
function createFixtureAdapter(workflow,{mode='closed'}={}){
 return async (context,thread)=>{
  if(mode!=='synthetic-only'||!id(thread)||!['member','staff'].includes(context?.role))return {status:'denied'};
  // Recheck current fixture authorization on every read; no global thread list sent to client.
  const t=workflow.list(context).find(x=>x.id===thread);
  const snapshot=project(t);
  return snapshot?{status:'ok',snapshot}:{status:'denied'};
 };
}
function createSnapshotClient(read,{mode='closed'}={}){
 let generation=0,context=null,thread=null,inFlight=false,snapshot=null,revision=0,fingerprint=null,status='closed';
 const state=()=>({status,snapshot:snapshot?JSON.parse(JSON.stringify(snapshot)):null});
 function select(c,t){
  generation++;context=null;thread=null;inFlight=false;snapshot=null;revision=0;fingerprint=null;status='closed';
  if(mode!=='synthetic-only'||typeof read!=='function'||!id(t)||!['member','staff'].includes(c?.role)||!id(c.id))return state();
  context={...c};thread=t;status='loading';return state();
 }
 async function refresh(){
  if(!context)return {status:'closed'};
  if(inFlight)return {status:'busy'};
  const g=generation,c={...context},t=thread;inFlight=true;
  try{
   const r=await read(c,t);
   if(g!==generation)return {status:'stale'};
   if(r?.status==='denied'){select(null,null);status='denied';return state()}
   const next=r?.status==='ok'?project(r.snapshot):null;
   if(!next||next.id!==t){snapshot=null;status='invalid';return state()}
   const json=JSON.stringify(next);
   if(next.rev<revision||(next.rev===revision&&fingerprint!==null&&json!==fingerprint)){snapshot=null;status='stale_revision';return state()}
   snapshot=next;revision=next.rev;fingerprint=json;status='ready';return state();
  }catch{
   if(g!==generation)return {status:'stale'};
   snapshot=null;status='offline';return state();
  }finally{if(g===generation)inFlight=false}
 }
 return {select,refresh,state,clear:()=>select(null,null)};
}
async function runV061(createWorkflow){
 const checks=[];const check=(name,ok)=>{if(!ok)throw Error(name);checks.push(name)};
 const w=createWorkflow(),a={role:'admin',id:'demo-admin'},u={role:'member',id:'m1'},v={role:'member',id:'m2'},s=w.login('a'),b=w.login('b');
 const read=createFixtureAdapter(w,{mode:'synthetic-only'}),client=createSnapshotClient(read,{mode:'synthetic-only'});
 const rev=()=>w.list(u).find(t=>t.id==='t1').rev;
 check('default adapter closed',(await createFixtureAdapter(w)(u,'t1')).status==='denied');
 check('production adapter closed',(await createFixtureAdapter(w,{mode:'production'})(u,'t1')).status==='denied');
 check('default client closed',createSnapshotClient(read).select(u,'t1').status==='closed');
 check('admin does not use chat transport',(await read(a,'t1')).status==='denied');
 check('member isolation',(await read(v,'t1')).status==='denied');
 check('unassigned staff denied',(await read(s,'t1')).status==='denied');
 client.select(u,'t1');check('member loads own conversation',(await client.refresh()).snapshot.id==='t1');
 check('member sends',w.message(u,'t1',rev(),'m1-send','fixture message').ok);
 check('member refresh sees message',(await client.refresh()).snapshot.items.length===1);
 const pending=w.startAI(u,'t1',rev());
 check('AI pending created',pending.ok);
 check('human handoff',w.requestHuman(u,'t1',rev()).ok);
 check('late AI blocked',!w.completeAI(u,'t1',pending.key).ok);
 check('assigned staff',w.assign(a,'t1',rev(),'a').ok);
 const desk=createSnapshotClient(read,{mode:'synthetic-only'});desk.select(s,'t1');
 check('staff receives member message',(await desk.refresh()).snapshot.items[0].text==='fixture message');
 check('staff sends reply',w.message(s,'t1',rev(),'staff-send','fixture reply').ok);
 check('member receives staff reply',(await client.refresh()).snapshot.items.at(-1).from==='staff');
 check('repeat refresh no duplicate',(await client.refresh()).snapshot.items.length===2);
 check('member cannot read internal note field',w.addNote(s,'t1',rev(),'note-1','private-fixture-note').ok&&!JSON.stringify(await read(u,'t1')).includes('private-fixture-note'));
 check('minimal projection',Object.keys((await read(u,'t1')).snapshot).sort().join(',')==='id,items,mode,rev');
 let resolve;
 const delay=createSnapshotClient(()=>new Promise(r=>{resolve=r}),{mode:'synthetic-only'});
 delay.select(u,'t1');const job=delay.refresh();
 check('no overlapping refresh',(await delay.refresh()).status==='busy');
 delay.select(v,'t2');check('switch clears old history',delay.state().snapshot===null);
 resolve(await read(u,'t1'));check('late response suppressed',(await job).status==='stale'&&delay.state().snapshot===null);
 let answer=await read(u,'t1');
 const recover=createSnapshotClient(async()=>{if(answer==='offline')throw Error('fixture network failure');return answer},{mode:'synthetic-only'});
 recover.select(u,'t1');check('baseline loaded',(await recover.refresh()).status==='ready');
 const baseline=answer;answer='offline';check('disconnect hides old snapshot',(await recover.refresh()).status==='offline'&&recover.state().snapshot===null);
 answer=baseline;check('reconnect refresh succeeds',(await recover.refresh()).status==='ready');
 answer={status:'ok',snapshot:{...baseline.snapshot,rev:baseline.snapshot.rev-1}};check('older revision rejected',(await recover.refresh()).status==='stale_revision');
 answer={status:'ok',snapshot:{...baseline.snapshot,items:[{from:'ai',text:'changed'}]}};check('same revision changed snapshot rejected',(await recover.refresh()).status==='stale_revision');
 answer={status:'ok',snapshot:{...baseline.snapshot,id:'t2'}};check('wrong thread rejected',(await recover.refresh()).status==='invalid');
 answer={status:'ok',snapshot:{...baseline.snapshot,items:[{from:'admin',text:'wrong'}]}};check('invalid author rejected',(await recover.refresh()).status==='invalid');
 answer=baseline;check('valid snapshot restores',(await recover.refresh()).status==='ready');
 check('reassignment applied',w.assign(a,'t1',rev(),'b').ok);
 check('previous staff access cleared',(await desk.refresh()).status==='denied'&&desk.state().snapshot===null);
 check('new staff reads thread',(await read(b,'t1')).status==='ok');
 client.clear();check('logout clear',client.state().snapshot===null&&(await client.refresh()).status==='closed');
 return checks;
}
if(typeof module!=='undefined')module.exports={createFixtureAdapter,createSnapshotClient,runV061};
