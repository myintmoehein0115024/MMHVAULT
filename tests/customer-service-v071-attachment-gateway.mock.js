'use strict';
// Synthetic-only gateway contract. No HTTP, actual authentication, scanner or cloud storage.
// Fetch adapter is trusted fixture code, never a client-provided URL.
function createV071(service,fetchObject,{mode='closed',budget=0,perActor=0,now=()=>1000}={}){
 const ids=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(x);
 const limit=n=>Number.isSafeInteger(n)&&n>=0;
 const headers=()=>({'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'",'Referrer-Policy':'no-referrer'});
 const out=status=>({status,headers:headers()});
 let used=0;const actors=new Map(),active=new Set();
 const enabled=mode==='synthetic-only'&&typeof fetchObject==='function'&&limit(budget)&&limit(perActor)&&budget>0&&perActor>0;
 function current(c,t,id){
  const a=service.attachment(c,t,id),r=service.read(c,t);
  return a.status==='ok'&&r.status==='ok'&&['image/png','image/jpeg'].includes(a.mime)&&Number.isSafeInteger(a.size)&&a.size>0&&a.size<=5*1024*1024?{...a,revision:r.revision}:null;
 }
 async function read(c,t,id){
  if(!enabled||!ids(c?.id)||!['member','staff'].includes(c.role)||!ids(t)||!ids(id))return out('denied');
  const ctx={id:c.id,role:c.role,epoch:c.epoch};
  const key=JSON.stringify([ctx.role,ctx.id]); // No reset on epoch change.
  if(active.has(key))return out('busy');
  let start;try{start=current(ctx,t,id)}catch{return out('denied')}
  if(!start)return out('denied');
  // Charge before storage read; no refunds for uncertain or failed delivery.
  if(start.size>budget-used||start.size>perActor-(actors.get(key)||0))return out('quota');
  used+=start.size;actors.set(key,(actors.get(key)||0)+start.size);active.add(key);
  const began=now();
  try{
   const result=await fetchObject({thread:t,id,maxBytes:start.size});
   if(!result||!(result.bytes instanceof Uint8Array)||result.bytes.length!==start.size||result.mime!==start.mime)return out('invalid_object');
   // Reject stale access after async read, including assignment changes and deletion.
   const end=current(ctx,t,id);
   if(!end||end.revision!==start.revision||end.mime!==start.mime||end.size!==start.size||now()-began>=10||now()<began)return out('stale');
   return {status:'ok',headers:{...headers(),'Content-Type':end.mime,'Content-Length':String(end.size)},bytes:new Uint8Array(result.bytes)};
  }catch{return out('unavailable')}
  finally{active.delete(key)}
 }
 return {read,fixtureUsage:()=>({used,active:active.size})};
}
// A UI lifecycle model: keep only current context bytes, never persist, clear on context switch.
function createPreview(read,{mode='closed'}={}){
 let generation=0,ctx=null,thread=null,bytes=null,busy=false;
 const state=()=>({hasPreview:bytes!==null,busy});
 function select(c,t){generation++;ctx=null;thread=null;bytes=null;busy=false;if(mode==='synthetic-only'&&c&&t){ctx={...c};thread=t}return state()}
 async function open(id){
  if(!ctx||busy)return {status:'blocked'};
  const g=generation;busy=true;bytes=null;
  try{const r=await read(ctx,thread,id);if(g!==generation)return {status:'stale'};
   if(r?.status==='ok'&&r.bytes instanceof Uint8Array)bytes=new Uint8Array(r.bytes);
   return {status:bytes?'ready':r?.status??'invalid'};
  }catch{return {status:g===generation?'unavailable':'stale'}}
  finally{if(g===generation)busy=false}
 }
 return {select,open,state,clear:()=>select(null,null)};
}
async function runV071(createV066){
 const checks=[],check=(n,v)=>{if(!v)throw Error(n);checks.push(n)};
 let time=1000;const f=createV066({mode:'synthetic-only',now:()=>time});
 const m={id:'m1',role:'member',epoch:1},v={id:'m2',role:'member',epoch:1},s={id:'s1',role:'staff',epoch:1},b={id:'s2',role:'staff',epoch:1};
 const meta={mime:'image/png',size:4};const seed=f.reserve(m,'t1',1,meta);f.upload(m,'t1',seed.id,meta);f.fixtureScan(seed.id,'clean');
 const id=seed.id,raw=new Uint8Array([1,2,3,4]);let reads=0;
 const fetch=async()=>{reads++;return {bytes:raw,mime:meta.mime}};
 const options={mode:'synthetic-only',budget:40,perActor:20,now:()=>time};
 const g=createV071(f,fetch,options);
 check('default closed',(await createV071(f,fetch).read(m,'t1',id)).status==='denied');
 check('production closed',(await createV071(f,fetch,{...options,mode:'production'}).read(m,'t1',id)).status==='denied');
 check('zero quota closed',(await createV071(f,fetch,{...options,budget:0}).read(m,'t1',id)).status==='denied');
 check('other member denied without storage read',(await g.read(v,'t1',id)).status==='denied'&&reads===0);
 check('unassigned staff denied',(await g.read(b,'t1',id)).status==='denied');
 check('admin excluded',(await g.read({id:'admin',role:'admin',epoch:1},'t1',id)).status==='denied');
 check('path input rejected',(await g.read(m,'t1','../x')).status==='denied');
 const r=await g.read(m,'t1',id);
 check('member bytes',r.status==='ok'&&r.bytes.join()==='1,2,3,4');
 check('no-store response',r.headers['Cache-Control']==='private, no-store, max-age=0'&&r.headers['X-Content-Type-Options']==='nosniff');
 check('no signed URL projection',Object.keys(r).sort().join()==='bytes,headers,status');
 r.bytes[0]=99;check('bytes copied',raw[0]===1);
 check('assigned staff can read',(await g.read(s,'t1',id)).status==='ok');
 const pending=f.reserve(m,'t1',1,meta);
 check('quarantine excluded',(await g.read(m,'t1',pending.id)).status==='denied');
 check('quota charged for successful reads',g.fixtureUsage().used===8);
 const tiny=createV071(f,fetch,{...options,budget:4,perActor:4});
 await tiny.read(m,'t1',id);
 check('global quota blocks other actor',(await tiny.read(s,'t1',id)).status==='quota');
 const actorCap=createV071(f,fetch,{...options,perActor:4});
 await actorCap.read(m,'t1',id);
 check('actor quota blocks second request',(await actorCap.read(m,'t1',id)).status==='quota');
 check('other actor separate quota',(await actorCap.read(s,'t1',id)).status==='ok');
 const fail=createV071(f,async()=>{throw Error('fixture failure')},options);
 check('storage failure generic',(await fail.read(m,'t1',id)).status==='unavailable');
 check('failed read budget retained',fail.fixtureUsage().used===4&&fail.fixtureUsage().active===0);
 const invalid=createV071(f,async()=>({bytes:new Uint8Array(5),mime:meta.mime}),options);
 check('mismatched size denied',(await invalid.read(m,'t1',id)).status==='invalid_object');
 const wrong=createV071(f,async()=>({bytes:raw,mime:'image/jpeg'}),options);
 check('mismatched mime denied',(await wrong.read(m,'t1',id)).status==='invalid_object');
 let release;const slow=createV071(f,()=>new Promise(r=>{release=r}),options);
 const job=slow.read(s,'t1',id);
 check('one inflight per actor',(await slow.read(s,'t1',id)).status==='busy');
 f.fixtureChange('t1','s2');release({bytes:raw,mime:meta.mime});
 check('reassignment during fetch suppresses bytes',(await job).status==='stale');
 check('old staff denied afterwards',(await g.read(s,'t1',id)).status==='denied');
 check('new staff authorized',(await g.read(b,'t1',id)).status==='ok');
 const timeout=createV071(f,async()=>{time+=10;return {bytes:raw,mime:meta.mime}},options);
 check('late result denied',(await timeout.read(m,'t1',id)).status==='stale');
 const revoked=createV071(f,async()=>{f.fixtureRevoke('m1');return {bytes:raw,mime:meta.mime}},options);
 check('epoch revoked during fetch',(await revoked.read(m,'t1',id)).status==='stale');
 check('old identity denied',(await g.read(m,'t1',id)).status==='denied');
 check('new epoch does not reset budget',(await actorCap.read({...m,epoch:2},'t1',id)).status==='quota');
 let finish;const preview=createPreview(()=>new Promise(r=>{finish=r}),{mode:'synthetic-only'});
 preview.select(b,'t1');const opening=preview.open(id);
 preview.select(v,'t2');finish({status:'ok',bytes:raw});
 check('identity switch ignores late preview',(await opening).status==='stale'&&!preview.state().hasPreview);
 const ui=createPreview(g.read,{mode:'synthetic-only'});ui.select(b,'t1');
 check('preview ready',(await ui.open(id)).status==='ready'&&ui.state().hasPreview);
 ui.clear();check('logout clears preview',!ui.state().hasPreview);
 const deleted=createV071(f,async()=>{f.requestDelete({...m,epoch:2},'t1',{revision:2,operation:'delete',confirmed:true});return {bytes:raw,mime:meta.mime}},options);
 check('delete during fetch suppresses bytes',(await deleted.read(b,'t1',id)).status==='stale');
 check('deleted attachment inaccessible',(await g.read(b,'t1',id)).status==='denied');
 return checks;
}
if(typeof module!=='undefined')module.exports={createV071,createPreview,runV071};
