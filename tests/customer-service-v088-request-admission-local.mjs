import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
// Offline fixture only: limits are test values, not provider billing controls.
const origin='https://fixture.invalid',digest=v=>createHash('sha256').update(v).digest('hex');
const routes=['/list','/history','/read','/receipt','/attachment'];
const limits={actorDay:3,actorMonth:5,globalDay:6,globalMonth:9};
const out=(status,code)=>new Response(JSON.stringify({code}),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
function setup(db){db.exec(`CREATE TABLE request_quota(period TEXT NOT NULL,subject TEXT NOT NULL,used INTEGER NOT NULL CHECK(used>=0),PRIMARY KEY(period,subject));
CREATE TABLE request_clock(id INTEGER PRIMARY KEY CHECK(id=1),stamp INTEGER NOT NULL);INSERT INTO request_clock VALUES(1,0);`)}
function admit(db,req,now,{mode='closed',fail=false}={}){
 if(mode!=='synthetic-only')return 'closed';
 const u=new URL(req.url);if(u.origin!==origin||u.search||!routes.includes(u.pathname)||req.method!=='POST'||req.headers.get('origin')!==origin||req.body!==null)return 'invalid';
 const token=req.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1],thread=req.headers.get('x-fixture-thread');
 if(!token)return 'denied';if(u.pathname==='/list'?thread!==null:!/^[A-Za-z0-9_-]{1,64}$/.test(thread??''))return 'invalid';
 if(!Number.isSafeInteger(now)||now<1||now>4102444800)return 'clock_error';
 let began=false;
 try{
  db.exec('BEGIN IMMEDIATE');began=true;
  const finish=code=>{db.exec('COMMIT');began=false;return code};
  const a=db.prepare('SELECT a.id,a.role FROM session s JOIN actor a ON a.id=s.actor WHERE s.digest=? AND s.epoch=a.epoch AND s.revoked=0 AND s.expires>? AND a.active=1').get(digest(token),now);
  if(!a||!['member','staff'].includes(a.role))return finish('denied');
  if(u.pathname!=='/list'&&!db.prepare("SELECT 1 FROM thread WHERE id=? AND active=1 AND ((?='member' AND member=?) OR (?='staff' AND staff=?))").get(thread,a.role,a.id,a.role,a.id))return finish('denied');
  if(now<db.prepare('SELECT stamp FROM request_clock WHERE id=1').get().stamp)return finish('clock_error');
  db.prepare('UPDATE request_clock SET stamp=? WHERE id=1').run(now);
  const day=new Date(now*1000).toISOString().slice(0,10),month=day.slice(0,7),actor='actor:'+a.id;
  const keys=[[day,actor,limits.actorDay],[month,actor,limits.actorMonth],[day,'global',limits.globalDay],[month,'global',limits.globalMonth]];
  const used=db.prepare('SELECT used FROM request_quota WHERE period=? AND subject=?');
  if(keys.some(([p,s,cap])=>(used.get(p,s)?.used??0)>=cap))return finish('quota');
  const bump=db.prepare('INSERT INTO request_quota VALUES(?,?,1) ON CONFLICT(period,subject) DO UPDATE SET used=used+1');
  for(const [i,[p,s]] of keys.entries()){bump.run(p,s);if(fail&&i===0)throw Error('fixture rollback')}
  return finish('admitted');
 }catch{if(began)db.exec('ROLLBACK');return 'unavailable'}
}
function request(token,route='/list',thread=null,extra={}){return new Request(origin+route,{method:'POST',headers:{origin,...(token?{authorization:'Bearer '+token}:{}),...(thread?{'x-fixture-thread':thread}:{}),...extra}})}
async function handle(f,req,now,opts={}){const code=admit(f.db,req,now,opts);if(code!=='admitted')return out(({closed:503,invalid:400,denied:403,quota:429,clock_error:503,unavailable:503})[code],code);return f.handle(req,{now})}
function exact(path,sha){const b=readFileSync(path);assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),sha);return b.toString('utf8')}
async function main(){
 const server=process.argv[2]??new URL('./customer-service-v083-history-read-sync-local.mjs',import.meta.url),list=process.argv[3]??new URL('./customer-service-v086-conversation-list-sync-local.mjs',import.meta.url);
 const s=exact(server,'a2f96887c0bf5f3ec9ccb2c694450537a0acb3b9'),l=exact(list,'e1edf46e5fbd49b5db2d7c19c3abb4dc84a17198');
 // Reuse pinned V086 server adaptation unchanged; replace only its entry-point import.
 const patch=l.slice(l.indexOf(' const raw=readFileSync'),l.indexOf(' const dir=mkdtempSync'));
 const {open}=await new Function('raw','createHash','assert','Buffer','return async()=>{'+patch.slice(patch.indexOf('\n')+1)+'return {open}}')(Buffer.from(s),createHash,assert,Buffer)();
 const dir=mkdtempSync(join(tmpdir(),'mmh-v088-')),path=join(dir,'fixture.db');let f=open(path,'synthetic-only');const checks=[],check=(n,v)=>{assert.ok(v,n);checks.push(n)};
 const day=Date.parse('2026-12-10T00:00:00Z')/1000,next=day+86400,jan=Date.parse('2027-01-01T00:00:00Z')/1000,expiry=jan+86400,opts={mode:'synthetic-only'};
 try{
  f.setup();setup(f.db);f.db.exec('PRAGMA busy_timeout=5000');
  const tokens=Object.fromEntries(['m1','m2','s1','s2'].map(a=>[a,f.fixtureSession(a,expiry)]));tokens.device=f.fixtureSession('m1',expiry);tokens.expired=f.fixtureSession('m1',day);
  const use=(who,route='/list',thread=null,now=day,extra={})=>handle(f,request(tokens[who],route,thread,extra),now,opts);
  const count=(p,s)=>f.get('SELECT used FROM request_quota WHERE period=? AND subject=?',p,s)?.used??0;
  check('default closed', (await handle(f,request(tokens.m1),day)).status===503);
  check('missing token denied',(await use('missing')).status===403);
  check('expired token denied',(await use('expired')).status===403);
  check('other thread denied',(await use('m1','/history','t2')).status===403);
  check('wrong origin denied',(await use('m1','/list',null,day,{origin:'https://other.invalid'})).status===400);
  check('unknown route denied',(await use('m1','/send','t1')).status===400);
  check('denials do not reserve',count('2026-12','global')===0);
  const one=await use('m1');check('actual scoped list admitted',one.status===200&&(await one.json()).threads[0].thread==='t1');
  check('second device shares quota',(await use('device','/history','t1')).status===200&&count('2026-12-10','actor:m1')===2);
  check('downstream validation failure still charged',(await use('m1','/history','t1',day,{'x-fixture-limit':'51'})).status===400&&count('2026-12-10','actor:m1')===3);
  check('daily actor cap',(await use('device')).status===429);
  f.close();f=open(path,'synthetic-only');f.db.exec('PRAGMA busy_timeout=5000');
  check('restart does not reset cap',(await use('m1')).status===429);
  f.run("UPDATE actor SET epoch=epoch+1 WHERE id='m1'");tokens.newer=f.fixtureSession('m1',expiry);
  check('old token denied',(await use('m1')).status===403);
  check('new epoch shares stable quota',(await use('newer')).status===429);
  check('other member admitted',(await use('m2')).status===200);
  check('assigned staff admitted',(await use('s1','/history','t1')).status===200);
  check('five reservations before contention',count('2026-12-10','global')===5);
  const shared=new SharedArrayBuffer(4),signal=new Int32Array(shared);
  const launch=token=>{const w=new Worker(new URL(import.meta.url),{workerData:{path,token,day,shared}});let ready,done;const r=new Promise(v=>ready=v),d=new Promise((v,j)=>{done=v;w.once('error',j);w.once('exit',c=>{if(c!==0)j(Error('worker exit '+c))})});w.on('message',m=>{if(m==='ready')ready();else done(m)});return {r,d,w}};
  const a=launch(tokens.m2),b=launch(tokens.s1);await Promise.all([a.r,b.r]);Atomics.store(signal,0,1);Atomics.notify(signal,0,2);
  const results=await Promise.all([a.d,b.d]);check('independent worker connections one admitted',results.sort().join()==='admitted,quota');
  check('daily global cap not exceeded',count('2026-12-10','global')===6&&count('2026-12','global')===6);
  const denied=await use('s2');check('safe quota response',denied.status===429&&(await denied.json()).code==='quota'&&denied.headers.get('cache-control').includes('no-store'));
  check('next day resets daily only',(await use('newer','/list',null,next)).status===200&&count('2026-12-11','actor:m1')===1&&count('2026-12','actor:m1')===4);
  check('month usage retained',(await use('newer','/history','t1',next)).status===200&&count('2026-12','actor:m1')===5);
  check('monthly actor cap',(await use('newer','/list',null,next)).status===429);
  check('ninth global request admitted',(await use('s2','/list',null,next)).status===200&&count('2026-12','global')===9);
  check('monthly global cap',(await use('m2','/list',null,next)).status===429);
  check('clock regression denied',(await use('s2','/list',null,day)).status===503);
  check('month rollover admits new period',(await use('newer','/list',null,jan)).status===200&&count('2027-01','global')===1&&count('2026-12','global')===9);
  check('injected reservation rollback',admit(f.db,request(tokens.m2),jan,{...opts,fail:true})==='unavailable'&&count('2027-01-01','actor:m2')===0&&count('2027-01','global')===1);
  check('all four counters atomically increment',(await use('m2','/list',null,jan)).status===200&&count('2027-01-01','actor:m2')===1&&count('2027-01','actor:m2')===1&&count('2027-01-01','global')===2&&count('2027-01','global')===2);
  f.run("UPDATE thread SET staff='s2',rev=rev+1 WHERE id='t1'");check('reassigned staff denied before charge',(await use('s1','/history','t1',jan)).status===403&&count('2027-01','actor:s1')===0);
  check('new assigned staff admitted',(await use('s2','/history','t1',jan)).status===200);
  f.close();f=open(path,'synthetic-only');check('persistent clock and counters survive reopen',f.get('SELECT stamp FROM request_clock').stamp===jan&&count('2027-01','global')===3);
 }finally{f.close();rmSync(dir,{recursive:true,force:true})}
 check('temporary fixture removed',!existsSync(dir));console.log(JSON.stringify({passed:checks.length,checks,node:process.version}));
}
if(isMainThread)await main();else{const db=new DatabaseSync(workerData.path);db.exec('PRAGMA busy_timeout=5000');const signal=new Int32Array(workerData.shared);parentPort.postMessage('ready');if(Atomics.wait(signal,0,0,5000)==='timed-out')throw Error('barrier timeout');const r=admit(db,request(workerData.token),workerData.day,{mode:'synthetic-only'});db.close();parentPort.postMessage(r)}
