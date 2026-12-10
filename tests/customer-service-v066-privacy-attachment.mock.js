'use strict';
// Offline synthetic privacy and attachment lifecycle model. Never deploy as authentication,
// malware scanner, file parser, storage gateway, retention policy or actual deletion service.
function createV066({mode='closed',now=()=>1000}={}){
 const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
 const deny=()=>({status:'denied'}),invalid=()=>({status:'invalid'});
 const clone=x=>JSON.parse(JSON.stringify(x));
 let data={actors:{m1:{role:'member',epoch:1},m2:{role:'member',epoch:1},s1:{role:'staff',epoch:1},s2:{role:'staff',epoch:1}},
 threads:{t1:{member:'m1',owner:'s1',revision:1,state:'active',messages:['synthetic message one'],notes:['synthetic note'],receipts:['synthetic receipt'],positions:{m1:1},hold:false},t2:{member:'m2',owner:'s2',revision:1,state:'active',messages:['synthetic other message'],notes:[],receipts:[],positions:{},hold:false}},
 uploads:[],objects:[],jobs:[],tombstones:[]};
 let seq=0;
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k)?o[k]:null;
 function actor(c){if(mode!=='synthetic-only'||!id(c?.id))return null;const a=own(data.actors,c.id);return a&&a.role===c.role&&a.epoch===c.epoch?a:null}
 function access(c,thread){const a=actor(c),t=id(thread)?own(data.threads,thread):null;return a&&t&&t.state==='active'&&((a.role==='member'&&t.member===c.id)||(a.role==='staff'&&t.owner===c.id))?t:null}
 function read(c,thread){const t=access(c,thread);return t?{status:'ok',revision:t.revision,messages:[...t.messages],attachments:data.uploads.filter(u=>u.thread===thread&&u.state==='ready').map(u=>({id:u.id,mime:u.mime,size:u.size}))}:deny()}
 function send(c,thread,revision,body){const t=access(c,thread);if(!t)return deny();if(revision!==t.revision)return {status:'conflict'};if(typeof body!=='string'||!body.trim()||body.length>500)return invalid();t.messages.push(body);t.revision++;return {status:'sent'}}
 function reserve(c,thread,revision,{mime,size}={}){
  const t=access(c,thread);if(!t)return deny();
  if(revision!==t.revision)return {status:'conflict'};
  if(!['image/png','image/jpeg'].includes(mime)||!Number.isSafeInteger(size)||size<1||size>5*1024*1024)return invalid();
  if(data.uploads.filter(u=>u.thread===thread).length>=10)return {status:'fixture_limit'};
  const upload={id:'fixture-upload-'+(++seq),thread,actor:c.id,epoch:c.epoch,revision,mime,size,expires:now()+300,state:'reserved'};
  data.uploads.push(upload);return {status:'reserved',id:upload.id};
 }
 function upload(c,thread,uploadId,{mime,size}={}){
  const t=access(c,thread);if(!t)return deny();
  const u=data.uploads.find(x=>x.id===uploadId&&x.thread===thread&&x.actor===c.id&&x.epoch===c.epoch);
  if(!u||u.state!=='reserved'||u.expires<=now()||u.revision!==t.revision)return deny();
  if(mime!==u.mime||size!==u.size)return invalid();
  // A simulated object record, not actual file bytes or validation.
  data.objects.push({id:u.id,thread});u.state='quarantine';return {status:'quarantine'};
 }
 // Fixture-only scanner result. No caller-supplied "clean" flag in member upload.
 function fixtureScan(uploadId,result){
  if(mode!=='synthetic-only'||!['clean','rejected'].includes(result))return deny();
  const u=data.uploads.find(x=>x.id===uploadId),t=u&&own(data.threads,u.thread),a=u&&own(data.actors,u.actor);
  if(!u||u.state!=='quarantine'||!t||t.state!=='active'||u.expires<=now()||u.revision!==t.revision||!a||a.epoch!==u.epoch)return deny();
  if(result==='rejected'){u.state='rejected';data.objects=data.objects.filter(o=>o.id!==u.id);return {status:'rejected'}}
  u.state='ready';return {status:'ready'};
 }
 function attachment(c,thread,uploadId){
  if(!access(c,thread))return deny();
  const u=data.uploads.find(x=>x.id===uploadId&&x.thread===thread&&x.state==='ready');
  if(!u||!data.objects.some(o=>o.id===u.id))return deny();
  return {status:'ok',id:u.id,mime:u.mime,size:u.size}; // No URL or bytes returned.
 }
 function requestDelete(c,thread,{revision,operation,confirmed}={}){
  const a=actor(c),t=id(thread)?own(data.threads,thread):null;
  if(!a||a.role!=='member'||!t||t.member!==c.id)return deny();
  if(!id(operation)||confirmed!==true)return invalid();
  const prior=data.tombstones.find(x=>x.thread===thread);
  if(prior)return prior.operation===operation&&prior.epoch===c.epoch?{status:'duplicate',state:t.state}:{status:'conflict'};
  if(t.state!=='active'||t.revision!==revision)return {status:'conflict'};
  const next=clone(data),target=next.threads[thread];target.state='deletion_pending';target.revision++;
  next.tombstones.push({thread,operation,epoch:c.epoch});
  next.jobs.push({thread,state:'pending'});
  data=next;return {status:'accepted',state:'deletion_pending'};
 }
 // Fixture worker only. Commit all simulated records together; object store atomicity is NOT proven.
 function fixturePurge(thread,{fail=false}={}){
  if(mode!=='synthetic-only')return deny();
  const t=id(thread)?own(data.threads,thread):null,job=data.jobs.find(x=>x.thread===thread);
  if(!t||!job)return deny();
  if(t.state==='deleted')return {status:'duplicate'};
  if(t.state!=='deletion_pending')return deny();
  if(t.hold)return {status:'held'};
  const next=clone(data),target=next.threads[thread];
  target.messages=[];target.notes=[];target.receipts=[];target.positions={};
  next.uploads=next.uploads.filter(u=>u.thread!==thread);next.objects=next.objects.filter(o=>o.thread!==thread);
  if(fail)return {status:'failed'}; // Discard copy, preserve pending job and deny access.
  target.state='deleted';target.owner=null;next.jobs.find(x=>x.thread===thread).state='done';data=next;return {status:'deleted'};
 }
 // Fixture-only cleanup of inaccessible incomplete uploads; ready attachments are retained.
 function fixtureSweep(){
  if(mode!=='synthetic-only')return deny();
  const next=clone(data),expired=new Set();
  for(const u of next.uploads){
   const t=own(next.threads,u.thread),a=own(next.actors,u.actor);
   // Pending deletion is handled by purge, including any fixture retention hold.
   if(t?.state!=='active')continue;
   if(u.state==='rejected'||(['reserved','quarantine'].includes(u.state)&&(u.expires<=now()||u.revision!==t.revision||!a||a.epoch!==u.epoch)))expired.add(u.id);
  }
  next.uploads=next.uploads.filter(u=>!expired.has(u.id));next.objects=next.objects.filter(o=>!expired.has(o.id));data=next;
  return {status:'ok',removed:expired.size};
 }
 function fixtureChange(thread,owner){if(mode!=='synthetic-only'||!own(data.threads,thread)||!own(data.actors,owner))return false;data.threads[thread].owner=owner;data.threads[thread].revision++;return true}
 function fixtureHold(thread,hold){if(mode!=='synthetic-only'||!own(data.threads,thread))return false;data.threads[thread].hold=hold;return true}
 function fixtureRevoke(who){if(mode!=='synthetic-only'||!own(data.actors,who))return false;data.actors[who].epoch++;return true}
 function fixtureInspect(thread){
  if(mode!=='synthetic-only'||!own(data.threads,thread))return null;
  const t=data.threads[thread];return {state:t.state,messages:t.messages.length,notes:t.notes.length,receipts:t.receipts.length,positions:Object.keys(t.positions).length,uploads:data.uploads.filter(u=>u.thread===thread).length,objects:data.objects.filter(o=>o.thread===thread).length,jobs:data.jobs.filter(j=>j.thread===thread).map(j=>j.state),tombstones:data.tombstones.filter(x=>x.thread===thread).length};
 }
 return {read,send,reserve,upload,attachment,requestDelete,fixtureScan,fixturePurge,fixtureSweep,fixtureChange,fixtureHold,fixtureRevoke,fixtureInspect};
}
function runV066(){
 const checks=[],check=(n,v)=>{if(!v)throw Error(n);checks.push(n)};
 let time=1000;const m={id:'m1',role:'member',epoch:1},v={id:'m2',role:'member',epoch:1},s={id:'s1',role:'staff',epoch:1},b={id:'s2',role:'staff',epoch:1};
 const f=createV066({mode:'synthetic-only',now:()=>time}),meta={mime:'image/png',size:128};
 check('default closed',createV066().read(m,'t1').status==='denied');
 check('production closed',createV066({mode:'production'}).reserve(m,'t1',1,meta).status==='denied');
 check('other member denied',f.read(v,'t1').status==='denied');
 check('unassigned staff denied',f.reserve(b,'t1',1,meta).status==='denied');
 check('forged identity role denied',f.read({...m,role:'staff'},'t1').status==='denied');
 check('SVG excluded',f.reserve(m,'t1',1,{mime:'image/svg+xml',size:128}).status==='invalid');
 check('oversize excluded',f.reserve(m,'t1',1,{mime:'image/png',size:5*1024*1024+1}).status==='invalid');
 check('stale revision excluded',f.reserve(m,'t1',2,meta).status==='conflict');
 const r=f.reserve(m,'t1',1,meta);
 check('private upload reservation',r.status==='reserved'&&Object.keys(r).sort().join(',')==='id,status');
 check('reserved object inaccessible',f.attachment(m,'t1',r.id).status==='denied');
 check('cross identity upload denied',f.upload(s,'t1',r.id,meta).status==='denied');
 check('metadata mismatch denied',f.upload(m,'t1',r.id,{...meta,size:129}).status==='invalid');
 check('upload quarantined',f.upload(m,'t1',r.id,{...meta,clean:true}).status==='quarantine');
 check('untrusted clean flag ignored',f.attachment(m,'t1',r.id).status==='denied');
 check('duplicate upload denied',f.upload(m,'t1',r.id,meta).status==='denied');
 check('fixture scan approves metadata',f.fixtureScan(r.id,'clean').status==='ready');
 check('authorized minimal projection',f.attachment(s,'t1',r.id).status==='ok'&&Object.keys(f.attachment(s,'t1',r.id)).sort().join(',')==='id,mime,size,status');
 check('cross thread access denied',f.attachment(v,'t2',r.id).status==='denied');
 const bad=f.reserve(m,'t1',1,meta);f.upload(m,'t1',bad.id,meta);
 check('rejected object removed',f.fixtureScan(bad.id,'rejected').status==='rejected'&&f.fixtureInspect('t1').objects===1);
 const expire=f.reserve(m,'t1',1,meta);time+=301;
 check('expired upload denied',f.upload(m,'t1',expire.id,meta).status==='denied');
 const late=f.reserve(m,'t1',1,meta);f.upload(m,'t1',late.id,meta);
 check('reassign invalidates previous staff',f.fixtureChange('t1','s2')&&f.attachment(s,'t1',r.id).status==='denied'&&f.attachment(b,'t1',r.id).status==='ok');
 check('stale scan denied',f.fixtureScan(late.id,'clean').status==='denied');
 check('staff cannot delete',f.requestDelete(b,'t1',{revision:2,operation:'del',confirmed:true}).status==='denied');
 check('other member cannot delete',f.requestDelete(v,'t1',{revision:2,operation:'del',confirmed:true}).status==='denied');
 check('confirmation required',f.requestDelete(m,'t1',{revision:2,operation:'del',confirmed:false}).status==='invalid');
 check('stale delete denied',f.requestDelete(m,'t1',{revision:1,operation:'del',confirmed:true}).status==='conflict');
 check('delete accepted',f.requestDelete(m,'t1',{revision:2,operation:'del',confirmed:true}).status==='accepted');
 check('member history immediately hidden',f.read(m,'t1').status==='denied');
 check('staff attachment immediately hidden',f.attachment(b,'t1',r.id).status==='denied');
 check('old sends cannot resurrect',f.send(m,'t1',2,'late').status==='denied');
 check('old upload cannot resurrect',f.upload(m,'t1',late.id,meta).status==='denied');
 check('old scanner cannot resurrect',f.fixtureScan(late.id,'clean').status==='denied');
 check('duplicate delete safe',f.requestDelete(m,'t1',{revision:2,operation:'del',confirmed:true}).status==='duplicate'&&f.fixtureInspect('t1').jobs.length===1);
 check('different deletion operation conflict',f.requestDelete(m,'t1',{revision:2,operation:'other',confirmed:true}).status==='conflict');
 const pending=f.fixtureInspect('t1');
 check('fixture hold blocks purge',f.fixtureHold('t1',true)&&f.fixturePurge('t1').status==='held'&&f.read(m,'t1').status==='denied');
 f.fixtureHold('t1',false);
 check('injected purge failure leaves records unchanged',f.fixturePurge('t1',{fail:true}).status==='failed'&&JSON.stringify(f.fixtureInspect('t1'))===JSON.stringify(pending));
 check('purge succeeds',f.fixturePurge('t1').status==='deleted');
 const after=f.fixtureInspect('t1');
 check('all simulated content removed',['messages','notes','receipts','positions','uploads','objects'].every(k=>after[k]===0));
 check('minimal tombstone and completed job retained',after.tombstones===1&&after.jobs.join()==='done');
 check('purge duplicate no effect',f.fixturePurge('t1').status==='duplicate');
 check('other member data untouched',f.read(v,'t2').messages[0]==='synthetic other message');
 check('old epoch rejected',f.fixtureRevoke('m1')&&f.requestDelete(m,'t1',{revision:2,operation:'del',confirmed:true}).status==='denied');
 check('new epoch cannot reuse old deletion receipt',f.requestDelete({...m,epoch:2},'t1',{revision:2,operation:'del',confirmed:true}).status==='conflict');
 const g=createV066({mode:'synthetic-only',now:()=>time});
 const keep=g.reserve(m,'t1',1,meta);g.upload(m,'t1',keep.id,meta);g.fixtureScan(keep.id,'clean');
 const expired=g.reserve(m,'t1',1,meta);g.upload(m,'t1',expired.id,meta);
 const reserved=g.reserve(m,'t1',1,meta);time+=301;
 check('sweep removes expired reserved and quarantine records',g.fixtureSweep().removed===2&&g.fixtureInspect('t1').uploads===1&&g.fixtureInspect('t1').objects===1);
 check('sweep preserves ready attachment',g.attachment(m,'t1',keep.id).status==='ok');
 check('sweep blocks late expired upload',g.upload(m,'t1',reserved.id,meta).status==='denied');
 check('sweep idempotent',g.fixtureSweep().removed===0);
 const stale=g.reserve(m,'t1',1,meta);g.upload(m,'t1',stale.id,meta);g.fixtureChange('t1','s2');
 check('sweep removes revision-invalid object',g.fixtureSweep().removed===1&&g.fixtureScan(stale.id,'clean').status==='denied');
 const revoked=g.reserve(m,'t1',2,meta);g.upload(m,'t1',revoked.id,meta);g.fixtureRevoke('m1');
 check('sweep removes old epoch upload',g.fixtureSweep().removed===1&&g.fixtureInspect('t1').objects===1);
 const fresh={...m,epoch:2},held=g.reserve(fresh,'t1',2,meta);g.upload(fresh,'t1',held.id,meta);g.fixtureHold('t1',true);g.requestDelete(fresh,'t1',{revision:2,operation:'hold',confirmed:true});time+=301;
 check('sweep respects pending deletion hold',g.fixtureSweep().removed===0&&g.fixtureInspect('t1').objects===2&&g.fixturePurge('t1').status==='held');
 check('sweep closed by default',createV066().fixtureSweep().status==='denied');
 return checks;
}
if(typeof module!=='undefined')module.exports={createV066,runV066};
