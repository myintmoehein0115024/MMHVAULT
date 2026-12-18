// R97 automatic-city integration: real R90/R93 public assets, unchanged R94 module and
// new R97 session-details script, synthetic DOM / authentication only. No network or member data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const base=path.resolve(process.argv[2]||'.');
const countrySource=fs.readFileSync(path.join(base,'js/mmhvault-session-country-r90.mjs'),'utf8');
const citySource=fs.readFileSync(path.join(base,'js/mmhvault-session-city-r94.mjs'),'utf8');
const uiSource=fs.readFileSync(path.join(base,'js/mmhvault-n10-a7-83-security-center.js'),'utf8');
const marker='/* R78: history section and detail presentation;';
assert.equal(uiSource.split(marker).length,2);
const ui=uiSource.slice(uiSource.indexOf(marker));
const countryBytes=fs.readFileSync(path.join(base,'assets/geo/dbip-country-lite-2026-12.bin'));
const cityBytes=fs.readFileSync(path.join(base,'assets/geo/dbip-sea-cities-2026-12.bin'));
const origin='https://mmhvault.invalid';
const countryURL=origin+'/assets/geo/dbip-country-lite-2026-12.bin';
const cityURL=origin+'/assets/geo/dbip-sea-cities-2026-12.bin';
const countrySpec='./mmhvault-session-country-r90.mjs?v=10.790.7';
const citySpec='./mmhvault-session-city-r94.mjs?v=10.790.7';
const now=Date.parse('2026-12-18T12:00:00Z');
const TH='1.0.128.0',SG='2001:208::',US='8.8.8.8',PRIVATE='192.168.1.1'; // public reference/special-use fixtures only
const expectedTH={country:'TH',region:'Yala',city:'Yala'};
const expectedSG={country:'SG',region:'',city:'Singapore (Queenstown Estate)'};
const same=(x,y)=>assert.deepEqual(JSON.parse(JSON.stringify(x)),y);
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const turn=()=>new Promise(r=>setImmediate(r));
async function until(fn,msg){
  const start=Date.now();
  while(!fn()){if(Date.now()-start>5000)throw Error('TIMEOUT: '+msg);await new Promise(r=>setTimeout(r,2))}
}
class Emitter{
  constructor(){this.events=new Map()}
  addEventListener(type,fn){if(!this.events.has(type))this.events.set(type,[]);this.events.get(type).push(fn)}
  emit(type){for(const fn of this.events.get(type)||[])fn({target:this,preventDefault(){}})}
}
class Element extends Emitter{
  constructor(tag,doc){super();this.tag=tag;this.doc=doc;this.children=[];this.dataset={};this.attrs={};this.className='';this.hidden=false;this.open=false;this.own='';this.classList={contains:n=>this.className.split(/\s+/).includes(n)}}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=[...nodes];this.own=''}
  get textContent(){return this.own+this.children.map(n=>n.textContent).join('')}
  set textContent(v){this.own=String(v??'');this.children=[]}
  get childElementCount(){return this.children.length}
  setAttribute(k,v){this.attrs[k]=String(v)}
  querySelector(){return null}
  closest(){return null}
  focus(){this.doc.activeElement=this}
  showModal(){if(this.open)throw Error('ALREADY_OPEN');this.open=true}
  close(){this.open=false;setImmediate(()=>this.emit('close'))}
}
function makeDocument(){
  const d=new Emitter();d.readyState='complete';d.hidden=false;d.documentElement={lang:'en'};
  d.createElement=tag=>new Element(tag,d);d.createElementNS=(_ns,tag)=>d.createElement(tag);
  d.head=d.createElement('head');d.body=d.createElement('body');d.activeElement=d.body;
  d.settings=d.createElement('section');d.settings.className='page active';d.page=d.createElement('section');d.root=d.createElement('main');
  d.getElementById=id=>({settings:d.settings,stPage_sessions:d.page,mmhR52SessionsBody:d.root}[id]||null);
  return d;
}
const all=(n,p)=>[...(p(n)?[n]:[]),...n.children.flatMap(c=>all(c,p))];
const byClass=(n,c)=>all(n,x=>x.className.split(/\s+/).includes(c));
const fakeRow=(ip,current_device,device_os,browser)=>({session_ip:ip,current_device,device_os,browser,signed_in_at:'2026-12-18T09:00:00Z',last_refresh_at:'2026-12-18T10:00:00Z'});
const fakeRows=[fakeRow(TH,true,'iPhone','Safari'),fakeRow(SG,false,'Windows','Chrome'),fakeRow(US,false,'macOS','Safari'),fakeRow(PRIVATE,false,'Linux','Chrome')];
async function harness(options={}){
  const requests=[],rpcCalls=[],imports=[],importsCompleted=[];
  let clock=now,authListener,owner='synthetic-owner-a',cityGate=options.cityGate,importGate=options.importGate,mode=options.mode||'ok';
  class Clock extends Date{static now(){return clock}}
  const document=makeDocument(),window=new Emitter();
  const db={auth:{getUser:async()=>({data:{user:{id:owner}}}),onAuthStateChange:fn=>{authListener=fn}},rpc:async(name)=>{
    rpcCalls.push(name);
    if(options.fallback&&name==='mmh_r55_list_login_devices')return {error:{code:'PGRST202'}};
    return {data:fakeRows.map(r=>({...r,session_ip:options.fallback?null:r.session_ip}))};
  }};
  const context=vm.createContext({console,document,window,db,Element,
    MutationObserver:class{observe(){}},localStorage:{getItem:()=>null},Date:Clock,Intl,
    URL,location:{origin:options.origin||origin},crypto:webcrypto,AbortController,DecompressionStream,Blob,Response,ReadableStream,Uint8Array,DataView,TextDecoder,TextEncoder,setTimeout,clearTimeout,
    fetch:async(url,opts)=>{
      requests.push({url,credentials:opts.credentials,cache:opts.cache,redirect:opts.redirect,referrerPolicy:opts.referrerPolicy,method:opts.method,body:opts.body,signal:!!opts.signal});
      assert(url===countryURL||url===cityURL,'unexpected network destination');
      if(url===countryURL){if(options.countryGate)await options.countryGate.promise;return new Response(countryBytes)}
      if(cityGate)await cityGate.promise;
      if(mode==='http')return new Response('',{status:503});
      if(mode==='corrupt'){const bytes=Uint8Array.from(cityBytes);bytes[33]^=1;return new Response(bytes)}
      if(mode==='truncated')return new Response(cityBytes.subarray(0,cityBytes.length-1));
      if(mode==='oversize')return new Response(Buffer.concat([cityBytes,Buffer.from([1])]));
      if(mode==='throw')throw Error('NETWORK');
      return new Response(cityBytes);
    }
  });
  const country=new vm.SourceTextModule(countrySource,{context,identifier:countrySpec,initializeImportMeta(m){m.url=origin+'/js/'+countrySpec.slice(2)}});
  const city=new vm.SourceTextModule(citySource,{context,identifier:citySpec,initializeImportMeta(m){m.url=origin+'/js/'+citySpec.slice(2)}});
  await city.link(spec=>{assert.equal(spec,countrySpec);return country});
  await city.evaluate();
  const h={document,requests,rpcCalls,imports,importsCompleted,country:country.namespace,city:city.namespace,
    count:url=>requests.filter(r=>r.url===url).length,
    setClock:v=>{clock=v},setMode:v=>{mode=v},setGate:v=>{cityGate=v},
    setImportGate:v=>{importGate=v},
    auth:(event,id)=>{owner=id||'';authListener(event,id?{user:{id}}:null)},
    hide:()=>{document.hidden=true;document.emit('visibilitychange')},
    async start(){
      new vm.Script(ui,{importModuleDynamically:async(spec)=>{
        imports.push(spec);if(spec===citySpec&&importGate)await importGate.promise;importsCompleted.push(spec);
        if(spec===countrySpec)return country;
        if(spec===citySpec)return city;
        throw Error('unexpected dynamic import '+spec);
      }}).runInContext(context);
      await until(()=>byClass(document.root,'mmh-r52-row').filter(e=>e.tag==='button').length===4,'active rows rendered');
    },
    rows:()=>byClass(document.root,'mmh-r52-row').filter(e=>e.tag==='button'),
    open:i=>h.rows()[i].emit('click'),
    dialog:()=>byClass(document.root,'mmh-r54-dialog')[0],
    buttons:()=>all(h.dialog(),n=>n.tag==='button'),
    note:()=>byClass(document.root,'mmh-r94-city-note')[0],
    fields:()=>Object.fromEntries(byClass(document.root,'mmh-r54-field').map(e=>e.children.map(n=>n.textContent))),
    close:()=>byClass(document.root,'mmh-r54-close')[0].emit('click'),
    language:lang=>{document.documentElement.lang=lang;window.emit('mmhvault-language-change')}
  };
  return h;
}
function assertRequests(h){
  for(const r of h.requests){
    assert([countryURL,cityURL].includes(r.url));
    assert.equal(r.credentials,'omit');assert.equal(r.cache,'force-cache');assert.equal(r.redirect,'error');
    assert.equal(r.referrerPolicy,'no-referrer');assert.equal(r.method,undefined);assert.equal(r.body,undefined);assert(r.signal);
  }
}
const passed=[];
function noButton(h){assert.equal(h.buttons().length,1);assert(h.buttons()[0].className.includes('mmh-r54-close'));assert.equal(byClass(h.dialog(),'mmh-r94-city-action').length,0)}
async function waitPending(h,index=0){h.open(index);await until(()=>h.count(cityURL)===1,'automatic city fetch began');assert.equal(h.fields()['Estimated city'],'Estimating city…');noButton(h)}
{
  const gate=deferred(),h=await harness({cityGate:gate});await h.start();
  assert.equal(h.requests.length,0);assert.equal(h.imports.length,0);
  await waitPending(h);
  assert.equal(h.fields()['Country / region'],'Thailand');
  assert.equal(h.count(countryURL),1);assert.equal(h.count(cityURL),1);
  h.language('zh');assert.equal(h.fields()['国家 / 地区'],'泰国');assert.equal(h.fields()['估算城市'],'正在估算城市…');noButton(h);
  h.language('my');assert.equal(h.fields()['ခန့်မှန်း မြို့'],'မြို့ကို ခန့်မှန်းနေသည်…');noButton(h);
  h.language('en');assert.equal(h.count(cityURL),1);
  gate.resolve();await until(()=>h.fields()['Estimated city']===expectedTH.city,'automatic Thai city rendered');
  assert.equal(h.fields()['Estimated province / state'],expectedTH.region);noButton(h);
  assert.equal(h.document.activeElement,h.buttons()[0]);
  h.close();await turn();h.open(1);
  await until(()=>h.fields()['Estimated city']===expectedSG.city,'automatic IPv6 city rendered');
  assert.equal(h.fields()['Estimated province / state'],'Not available');
  assert.equal(h.count(cityURL),1);assert.equal(h.count(countryURL),1);noButton(h);assertRequests(h);
  passed.push('No startup/list fetch; automatic IPv4/IPv6 city on opening detail; EN/ZH/MY pending states; no estimate/retry button; shared dataset and stable focus');
}
{
  const h=await harness();await h.start();h.open(2);
  await until(()=>h.fields()['Country / region']==='United States','outside SEA country resolved');
  assert.equal(h.fields()['Estimated city'],'Not available');assert.equal(h.count(cityURL),0);assert(!h.imports.includes(citySpec));noButton(h);
  h.close();await turn();h.open(3);
  await until(()=>h.fields()['Country / region']==='Not available','private IP fallback');
  assert.equal(h.fields()['Estimated city'],'Not available');assert.equal(h.count(cityURL),0);assert(!h.imports.includes(citySpec));noButton(h);
  assertRequests(h);
  passed.push('Unsupported country and private IP retain existing fallback with no city module/asset request');
}
{
  const gate=deferred(),h=await harness({cityGate:gate});await h.start();await waitPending(h);
  h.close();h.open(1);
  await until(()=>h.fields()['Country / region']==='Singapore'&&h.fields()['Estimated city']==='Estimating city…','second device auto pending');
  gate.resolve();await until(()=>h.fields()['Estimated city']===expectedSG.city,'second device auto resolved');
  assert.equal(h.fields()['Recorded session IP'],SG);assert.equal(h.count(cityURL),1);noButton(h);
  passed.push('Switch devices during automatic shared download: no stale result from previous device');
}
{
  const gate=deferred(),h=await harness({importGate:gate});await h.start();h.open(0);
  await until(()=>h.imports.includes(citySpec),'auto city dynamic import started');h.close();
  gate.resolve();await until(()=>h.importsCompleted.includes(citySpec),'late import completed');await turn();
  assert(!h.dialog().open);assert.equal(h.count(cityURL),0);assert.equal(Object.keys(h.fields()).length,0);
  passed.push('Close before city import completion: no city asset download or stale detail');
}
{
  const gate=deferred(),h=await harness({countryGate:gate});await h.start();h.open(0);
  await until(()=>h.count(countryURL)===1,'country fetch started');h.close();
  const completed=h.country.lookupCountry(TH);gate.resolve();assert.equal(await completed,'TH');await turn();
  assert(!h.dialog().open);assert.equal(h.count(cityURL),0);assert(!h.imports.includes(citySpec));assert.equal(Object.keys(h.fields()).length,0);
  passed.push('Close before country result: no city module/asset request');
}
for(const action of ['signout','switchOwner','hidden']){
  const gate=deferred(),h=await harness({cityGate:gate});await h.start();await waitPending(h);
  if(action==='signout')h.auth('SIGNED_OUT',null);else if(action==='switchOwner')h.auth('SIGNED_IN','synthetic-owner-b');else h.hide();
  assert(!h.dialog().open);assert.equal(Object.keys(h.fields()).length,0);
  const completed=h.city.lookupCity(TH,'TH');gate.resolve();same(await completed,expectedTH);await turn();
  assert(!h.dialog().open);assert.equal(Object.keys(h.fields()).length,0);assert.equal(h.note().textContent,'');
  passed.push(action+' clears detail and discards late automatic result');
}
{
  const h=await harness({mode:'http'});await h.start();h.open(0);
  await until(()=>h.note().textContent.includes('City estimate unavailable'),'automatic failure fallback');
  assert.equal(h.fields()['Country / region'],'Thailand');assert.equal(h.fields()['Recorded session IP'],TH);assert.equal(h.fields()['Estimated city'],'Not available');noButton(h);
  assert.equal(h.count(cityURL),1);h.close();await turn();h.setMode('ok');h.open(0);
  await until(()=>h.note().textContent.includes('City estimate unavailable'),'cooldown fallback');
  assert.equal(h.count(cityURL),1);h.close();await turn();h.setClock(now+60001);h.open(0);
  await until(()=>h.fields()['Estimated city']===expectedTH.city,'automatic retry on reopen after cooldown');
  assert.equal(h.count(cityURL),2);noButton(h);assertRequests(h);
  passed.push('Failure preserves IP/country, no retry button or loop; reopening after cooldown automatically retries');
}
{
  const h=await harness({fallback:true});await h.start();h.open(0);
  assert.equal(h.fields()['Recorded session IP'],'Not available');assert.equal(h.fields()['Estimated city'],'Not available');noButton(h);
  assert.equal(h.requests.length,0);assert.equal(h.imports.length,0);same(h.rpcCalls,['mmh_r55_list_login_devices','mmh_r36_list_login_devices']);assert(byClass(h.document.root,'mmh-r52-group')[2].hidden);
  passed.push('R36 fallback unchanged; no geolocation request; history stays hidden');
}
console.log(JSON.stringify({passed,groups:passed.length},null,2));
