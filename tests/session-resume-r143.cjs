// Synthetic browser lifecycle tests; no credentials, no remote requests.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const guard=path.resolve(__dirname,'../js/mmh-r115-app-session-guard.js');
const {createMonitor}=require(guard);
const stamp=globalThis.MMH114.sessionStamp;
const user='00000000-0000-4000-8000-000000014301';
const s1='00000000-0000-4000-8000-000000014311',s2='00000000-0000-4000-8000-000000014312';
const jwt=(sid,aal='aal2')=>({user:{id:user},access_token:'stub.'+Buffer.from(JSON.stringify({sub:user,session_id:sid,aal,role:'authenticated'})).toString('base64url')+'.stub',expires_at:9999999999});
const revoked={error:{code:'PT401',message:'MMH_SESSION_REVOKED'}},active={data:'active'},restricted={error:{code:'PT403',message:'MMH_SESSION_RESTRICTED'}};
function fixture(sid=s1){
 let s=jwt(sid),status=async()=>active,visible=true,online=true,now=100000,timers=[],phases=[],filesClosed=0,calls=0;
 const mon=createMonitor({stamp,session:async()=>({data:{session:s}}),status:()=>{calls++;return status()},visible:()=>visible,online:()=>online,paint:p=>phases.push(p),revokeFiles:()=>filesClosed++,clock:()=>now,set:(fn,ms)=>{const item={fn,ms};timers.push(item);return item},clear:item=>{timers=timers.filter(v=>v!==item)}});
 return {mon,phases,get phase(){return mon.phase},get calls(){return calls},get filesClosed(){return filesClosed},get timers(){return timers},get s(){return s},set s(v){s=v},set status(v){status=v},set visible(v){visible=v},set online(v){online=v},advance(ms){now+=ms}};
}
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject}}
async function boot(f){assert.equal(await f.mon.beforeBoot(f.s),true);assert.equal(f.phase,'active')}
function resume(f){f.visible=false;f.mon.suspend(true);f.visible=true;f.advance(1000);f.mon.wake(true)}
async function tick(){await Promise.resolve();await Promise.resolve()}
async function run(){
 let passed=0;async function test(name,fn){await fn();console.log('PASS '+name);passed++}
 await test('quick return stays shielded before scheduled check',async()=>{const f=fixture();await boot(f);resume(f);assert.equal(f.phase,'checking');assert.equal(f.mon.isQuietResume(),false);assert.equal(f.timers[0].ms,0);assert.equal(f.calls,1)});
 await test('valid session unshields only after fresh server response',async()=>{const f=fixture();await boot(f);resume(f);const d=deferred();f.status=()=>d.promise;const check=f.mon.check();await tick();assert.equal(f.phase,'checking');d.resolve(active);assert.equal(await check,true);assert.equal(f.phase,'active');assert.equal(f.calls,2)});
 await test('revoked session never shows cached screen on resume',async()=>{const f=fixture();await boot(f);resume(f);const n=f.phases.length;f.status=async()=>revoked;assert.equal(await f.mon.check(),false);assert.equal(f.phase,'revoked');assert.ok(!f.phases.slice(n).includes('active'));assert.equal(f.timers.length,0)});
 await test('restricted/MFA result keeps shield',async()=>{const f=fixture();await boot(f);resume(f);f.status=async()=>restricted;assert.equal(await f.mon.check(),false);assert.equal(f.phase,'restricted')});
 await test('failed network response stays unavailable',async()=>{const f=fixture();await boot(f);resume(f);f.status=async()=>{throw Error('network')};assert.equal(await f.mon.check(),false);assert.equal(f.phase,'unavailable');assert.ok(f.filesClosed>0)});
 await test('offline return cannot restore cached page; online rechecks',async()=>{const f=fixture();await boot(f);f.online=false;resume(f);assert.equal(f.phase,'checking');assert.equal(f.timers.length,0);f.online=true;f.mon.wake(true);assert.equal(f.phase,'checking');assert.equal(await f.mon.check(),true)});
 await test('stale response from before suspend is discarded',async()=>{const f=fixture();await boot(f);const d=deferred(),started=deferred();f.status=()=>{started.resolve();return d.promise};const check=f.mon.check();await started.promise;resume(f);d.resolve(active);assert.equal(await check,false);assert.equal(f.phase,'checking');f.status=async()=>active;assert.equal(await f.mon.check(),true)});
 await test('identity change during pending query forces reload',async()=>{const f=fixture();await boot(f);resume(f);const d=deferred(),started=deferred();f.status=()=>{started.resolve();return d.promise};const check=f.mon.check();await started.promise;f.s=jwt(s2);f.mon.observe(f.s);d.resolve(active);assert.equal(await check,false);assert.equal(f.phase,'reload')});
 await test('same session changes AAL during pending query; stale reply blocked',async()=>{const f=fixture();await boot(f);resume(f);const d=deferred(),started=deferred();f.status=()=>{started.resolve();return d.promise};const check=f.mon.check();await started.promise;f.s=jwt(s1,'aal1');f.mon.observe(f.s);d.resolve(active);assert.equal(await check,false);assert.equal(f.phase,'reload')});
 await test('other active device remains independent of revoked target',async()=>{const target=fixture(s1),actor=fixture(s2);await boot(target);await boot(actor);resume(target);target.status=async()=>revoked;await target.mon.check();assert.equal(target.phase,'revoked');assert.equal(await actor.mon.check(),true);assert.equal(actor.phase,'active')});
 await test('focus without background transition avoids unnecessary duplicate check',async()=>{const f=fixture();await boot(f);const n=f.calls;f.advance(1000);f.mon.wake(false);assert.equal(f.phase,'active');assert.equal(f.calls,n);assert.equal(f.timers[0].ms,60000)});
 await test('beforeBoot cannot use old active result once suspension begun',async()=>{const f=fixture();await boot(f);resume(f);f.status=async()=>revoked;assert.equal(await f.mon.beforeBoot(f.s),false);assert.equal(f.phase,'revoked')});
 await test('real attach wiring masks body through visibility return and BFCache',async()=>{
  class El{constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.open=false;this.hidden=false}append(...v){this.children.push(...v)}setAttribute(k,v){this.attrs[k]=v}removeAttribute(k){delete this.attrs[k]}addEventListener(){}querySelector(tag){return this.children.find(x=>x.tag===tag)}showModal(){this.open=true}close(){this.open=false}}
  const listeners={},events={};
  const doc={head:new El('head'),body:new El('body'),documentElement:new El('html'),hidden:false,createElement:t=>new El(t),addEventListener:(n,cb)=>listeners[n]=cb};
  const tasks=new Map();let id=0;
  const set=(fn,ms)=>{const k=++id;tasks.set(k,{fn,ms});return k},clear=k=>tasks.delete(k);
  const win={document:doc,navigator:{onLine:true},addEventListener:(n,cb)=>events[n]=cb};
  const context={window:win,document:doc,Date,atob,console,AbortController,setTimeout:set,clearTimeout:clear};
  vm.runInNewContext(fs.readFileSync(guard,'utf8'),context);
  let reply=active;
  const client={auth:{getSession:async()=>({data:{session:jwt(s1)}}),onAuthStateChange(){}},rpc:async()=>reply};
  const api=win.MMH108.attach({client,language:()=> 'en'});
  assert.equal(await api.beforeBoot(jwt(s1)),true);
  assert.equal(doc.documentElement.attrs['data-mmh108-shield'],undefined);
  doc.hidden=true;listeners.visibilitychange();assert.equal(doc.documentElement.attrs['data-mmh108-shield'],'on');
  doc.hidden=false;listeners.visibilitychange();assert.equal(doc.documentElement.attrs['data-mmh108-shield'],'on');
  const zero=[...tasks.values()].find(t=>t.ms===0);assert.ok(zero);await zero.fn();assert.equal(doc.documentElement.attrs['data-mmh108-shield'],undefined);
  events.pagehide();events.pageshow({persisted:true});assert.equal(doc.documentElement.attrs['data-mmh108-shield'],'on');
  reply=revoked;const next=[...tasks.values()].find(t=>t.ms===0);assert.ok(next);await next.fn();assert.equal(doc.documentElement.attrs['data-mmh108-shield'],'on');assert.equal(doc.body.children[0].dataset.phase,'revoked');
 });
 console.log('TOTAL '+passed+'/13 — synthetic client checks only.');
}
run().catch(e=>{console.error(e);process.exitCode=1});
