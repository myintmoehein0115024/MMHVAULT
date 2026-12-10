import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
// Offline synthetic candidate. No real endpoint, identity provider, timer or network.
const positive=n=>Number.isSafeInteger(n)&&n>0;
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
export function createListSync(request,{mode='closed',now=()=>0}={}){
 let context=null,generation=0,active=null,online=true,visible=true,last=-Infinity,retryAt=0,failures=0,watermark=0;
 const attempts=[];let state={status:'closed',threads:[],hasMore:false};
 const clear=status=>{state={status,threads:[],hasMore:false}};
 const invalidate=status=>{generation++;active=null;clear(status)};
 const select=c=>{invalidate('closed');context=null;if(mode==='synthetic-only'&&c&&id(c.session)){context={session:c.session};clear(online&&visible?'idle':'paused')}};
 const setOnline=v=>{online=v===true;invalidate(context?(online&&visible?'idle':'paused'):'closed')};
 const setVisible=v=>{visible=v===true;invalidate(context?(online&&visible?'idle':'paused'):'closed')};
 const logout=()=>{context=null;invalidate('closed')};
 function validPage(d){return d?.code==='ok'&&Object.keys(d).sort().join()==='code,hasMore,threads'&&typeof d.hasMore==='boolean'&&Array.isArray(d.threads)&&d.threads.length<=20&&(!d.hasMore||d.threads.length===20)&&d.threads.every((t,i)=>t&&Object.keys(t).sort().join()==='revision,thread,unread'&&id(t.thread)&&positive(t.revision)&&nonnegative(t.unread)&&t.unread<t.revision&&(!i||t.thread>d.threads[i-1].thread))}
 async function tick(){
  if(!context||!online||!visible||active||mode!=='synthetic-only')return 'blocked';
  const t=now();if(!nonnegative(t)||t<watermark){clear('clock_error');return 'clock_error'}watermark=t;
  while(attempts.length&&attempts[0]<=t-60000)attempts.shift();
  if(t<retryAt||t-last<10000||attempts.length>=4)return 'limited';
  attempts.push(t);last=t;const g=generation,marker={};active=marker;clear('loading');
  try{
   const r=await request({...context});if(g!==generation||marker!==active)return 'stale';
   if(r?.status===403){clear('denied');context=null;return 'denied'}
   if(r?.status!==200||!validPage(r.data))throw Error('fixture response');
   failures=0;retryAt=0;state={status:'ready',threads:JSON.parse(JSON.stringify(r.data.threads)),hasMore:r.data.hasMore};return 'ready';
  }catch{if(g!==generation||marker!==active)return 'stale';failures=Math.min(failures+1,3);retryAt=t+10000*2**failures;clear('unavailable');return 'unavailable'}
  finally{if(active===marker)active=null}
 }
 return {select,setOnline,setVisible,logout,tick,state:()=>JSON.parse(JSON.stringify(state))};
}
async function main(){
 const raw=readFileSync(process.argv[2]??new URL('./customer-service-v083-history-read-sync-local.mjs',import.meta.url));
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'a2f96887c0bf5f3ec9ccb2c694450537a0acb3b9');
 let s=raw.toString('utf8');const replace=(a,b)=>{assert.equal(s.split(a).length,2);s=s.replace(a,()=>b)};
 replace("['/history','/send','/receipt','/attachment','/read']","['/history','/send','/receipt','/attachment','/read','/list']");
 replace("  const t=req.headers.get('x-fixture-thread');",`  if(u.pathname==='/list'){
   if(req.body!==null||req.headers.has('x-fixture-thread'))return out(400,'invalid');
   return tx(()=>{
    const token=req.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];if(!token)return out(403,'denied');
    const a=get('SELECT a.id,a.role,a.epoch FROM session s JOIN actor a ON a.id=s.actor WHERE s.digest=? AND s.epoch=a.epoch AND s.revoked=0 AND s.expires>? AND a.active=1',digest(token),now);
    if(!a||!['member','staff'].includes(a.role))return out(403,'denied');
    const rows=all('SELECT id,rev FROM thread WHERE active=1 AND ((?=\\'member\\' AND member=?) OR (?=\\'staff\\' AND staff=?)) ORDER BY id LIMIT 21',a.role,a.id,a.role,a.id);
    return out(200,'ok',{threads:rows.slice(0,20).map(t=>({thread:t.id,revision:t.rev,unread:readStatus(a,t.id).unread})),hasMore:rows.length>20});
   });
  }
  const t=req.headers.get('x-fixture-thread');`);
 assert.ok(s.endsWith('await test();\n'));const {open}=await import('data:text/javascript;base64,'+Buffer.from(s.replace(/await test\(\);\n$/,'export {open};\n')).toString('base64'));
 const dir=mkdtempSync(join(tmpdir(),'mmh-v086-')),path=join(dir,'fixture.db');let f=open(path,'synthetic-only');const checks=[],check=(n,v)=>{assert.ok(v,n);checks.push(n)};
 try{
  f.setup();const tokens={m1:f.fixtureSession('m1'),m2:f.fixtureSession('m2'),s1:f.fixtureSession('s1'),s2:f.fixtureSession('s2'),expired:f.fixtureSession('m1',1000)};
  const call=async(session,route='/list',thread=null,body=null,extra={})=>{const r=await f.handle(new Request('https://fixture.invalid'+route,{method:'POST',headers:{origin:'https://fixture.invalid',...(tokens[session]?{authorization:'Bearer '+tokens[session]}:{}),...(thread?{'x-fixture-thread':thread}:{}),...(body?{'content-type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,data:await r.json(),cache:r.headers.get('cache-control')}};
  const list=async session=>(await call(session)).data.threads;
  check('unauthenticated list denied',(await call('missing')).status===403);check('expired list denied',(await call('expired')).status===403);
  check('list rejects injected thread',(await call('m1','/list','t2')).status===400);check('list rejects wrong origin',(await call('m1','/list',null,null,{origin:'https://other.invalid'})).status===403);
  check('member lists only own thread',(await list('m1')).map(x=>x.thread).join()==='t1');check('staff lists only assigned thread',(await list('s2')).map(x=>x.thread).join()==='t2');
  for(let i=0;i<6;i++){const r=await call(i%2?'s1':'m1','/send','t1',{op:'list-'+i,rev:i+1,kind:'text',body:'synthetic '+i});assert.equal(r.status,200)}
  check('member unread count',(await list('m1'))[0].unread===3);check('staff unread count',(await list('s1'))[0].unread===3);check('other member unread isolated',(await list('m2'))[0].unread===0);
  check('minimal no-store list',Object.keys((await list('m1'))[0]).sort().join()==='revision,thread,unread'&&(await call('m1')).cache.includes('no-store'));
  assert.equal((await call('m1','/read','t1',null,{'x-fixture-seq':'7','x-fixture-revision':'7'})).status,200);
  check('read updates list',(await list('m1'))[0].unread===0&&(await list('s1'))[0].unread===3);
  tokens.device=f.fixtureSession('m1');check('other session sees read position',(await list('device'))[0].unread===0);
  f.run("UPDATE thread SET staff='s2',rev=rev+1 WHERE id='t1'");check('reassignment removes from former staff',(await list('s1')).length===0);check('assigned staff gets permitted threads',(await list('s2')).map(x=>x.thread).join()==='t1,t2');
  f.run("UPDATE thread SET active=0 WHERE id='t2'");check('inactive thread excluded',(await list('m2')).length===0);
  for(let i=0;i<21;i++)f.run('INSERT INTO thread VALUES(?,?,?,1,1)','z'+String(i).padStart(2,'0'),'m2','s2');const capped=await call('m2');check('bounded list signals more',capped.data.threads.length===20&&capped.data.hasMore===true);
  let clock=0,calls=0;const request=async c=>{calls++;return call(c.session)};const ui=createListSync(request,{mode:'synthetic-only',now:()=>clock});
  const closed=createListSync(request);closed.select({session:'m1'});check('default closed',await closed.tick()==='blocked'&&calls===0);
  ui.select({session:'m1'});check('tick connects list',await ui.tick()==='ready'&&ui.state().threads[0].thread==='t1');check('interval prevents repeated refresh',await ui.tick()==='limited'&&calls===1);
  clock=10000;await ui.tick();clock=20000;await ui.tick();clock=30000;await ui.tick();clock=40000;check('rolling budget prevents excess calls',await ui.tick()==='limited'&&calls===4);
  ui.select({session:'m2'});check('switch clears list without resetting budget',ui.state().threads.length===0&&await ui.tick()==='limited');clock=60000;check('window permits refresh',await ui.tick()==='ready'&&calls===5&&ui.state().hasMore);
  ui.setVisible(false);clock=70000;check('hidden pauses and clears',await ui.tick()==='blocked'&&ui.state().threads.length===0);ui.setVisible(true);check('visibility resumes via tick',await ui.tick()==='ready');
  ui.setOnline(false);clock=80000;check('offline pauses',await ui.tick()==='blocked'&&ui.state().threads.length===0);ui.setOnline(true);check('reconnect fresh authorized list',await ui.tick()==='ready');
  const queue=[];let delayedClock=0;const delayed=createListSync(c=>new Promise(resolve=>queue.push(async()=>resolve(await call(c.session)))),{mode:'synthetic-only',now:()=>delayedClock});delayed.select({session:'m1'});const old=delayed.tick();check('one active request per context',await delayed.tick()==='blocked');delayed.select({session:'m2'});delayedClock=10000;const newer=delayed.tick();await queue[1]();check('new selection fresh list',await newer==='ready'&&delayed.state().hasMore);await queue[0]();check('late response cannot restore old list',await old==='stale'&&delayed.state().threads[0].thread==='z00');
  delayedClock=20000;const pending=delayed.tick();delayed.logout();await queue[2]();check('logout suppresses callback',await pending==='stale'&&delayed.state().status==='closed');
  let errTime=0,errCalls=0;const failed=createListSync(async()=>{errCalls++;throw Error('offline fixture')},{mode:'synthetic-only',now:()=>errTime});failed.select({session:'m1'});check('failure clears and backs off',await failed.tick()==='unavailable');errTime=10000;check('failure backoff suppresses retry',await failed.tick()==='limited'&&errCalls===1);errTime=20000;check('bounded retry eligible',await failed.tick()==='unavailable'&&errCalls===2);errTime=19999;check('backward clock fails closed',await failed.tick()==='clock_error');
  const malformed=createListSync(async()=>({status:200,data:{code:'ok',hasMore:false,threads:[{thread:'t1',revision:2,unread:0,body:'private'}]}}),{mode:'synthetic-only'});malformed.select({session:'m1'});check('unexpected field fails closed',await malformed.tick()==='unavailable'&&malformed.state().threads.length===0);
  f.run("UPDATE actor SET epoch=epoch+1 WHERE id='m1'");check('old session list denied',(await call('m1')).status===403);clock=120000;ui.select({session:'m1'});check('denial stops further refresh',await ui.tick()==='denied'&&await ui.tick()==='blocked');
  f.close();f=open(path,'synthetic-only');check('reopen preserves permitted list',(await list('m2')).length===20);
 }finally{f.close();rmSync(dir,{recursive:true,force:true})}
 check('temporary fixture removed',!existsSync(dir));console.log(JSON.stringify({passed:checks.length,checks,node:process.version}));
}
await main();
