import assert from 'node:assert/strict';
import {createDailyFxGitStore,DATA_REPOSITORY,DATA_BRANCH,STATE_PATH} from './public-market-v2112-git-store.mjs';
import {planDailyClaim,runDailyFx} from './public-market-v2112-daily-fx.mjs';
import {FX_CODES,ENDPOINTS,viewMarket} from './public-market-v2112.mjs';
import {createGitDataRestCaller} from './public-market-v2112-git-rest.mjs';
import {createSharedReferenceReader,marketReferenceView} from './public-market-v2112-shared-reader.mjs';
const now=Date.parse('2026-12-03T16:37:00Z'),next=now+86400000;
let time=now,seq=0,head,failPatch=false,ambiguous=false,foreign=false,requests=0,patches=0;
const blobs=new Map(),trees=new Map(),commits=new Map(),objects=new Map();
const objectId=(kind,value)=>{const key=kind+JSON.stringify(value);if(!objects.has(key))objects.set(key,id());return objects.get(key)};
const id=()=> (++seq).toString(16).padStart(40,'0');
const blob=content=>{const sha=objectId('blob',content);blobs.set(sha,content);return sha};
const tree=entries=>{const sha=objectId('tree',entries);trees.set(sha,entries);return sha};
const commit=(tree,parents,message='initial')=>{const sha=objectId('commit',[tree,parents,message]);commits.set(sha,{sha,tree:{sha:tree},parents:parents.map(sha=>({sha})),message});return sha};
head=commit(tree([{path:STATE_PATH,mode:'100644',type:'blob',sha:blob('null\n')}]),[]);
const ref='refs/heads/'+DATA_BRANCH,readRef='/git/ref/heads/'+DATA_BRANCH,writeRef='/git/refs/heads/'+DATA_BRANCH;
const refValue=()=>({ref,object:{type:'commit',sha:head}});
const clone=x=>JSON.parse(JSON.stringify(x));
const fakeGit=async(method,path,body)=>{
 if(method==='GET'&&path===readRef)return refValue();
 if(method==='GET'&&path.startsWith('/git/commits/'))return clone(commits.get(path.split('/').pop()));
 if(method==='GET'&&path.startsWith('/git/trees/')){const sha=path.split('/').pop();return {sha,truncated:false,tree:foreign?[...trees.get(sha),{path:'app.html'}]:clone(trees.get(sha))}}
 if(method==='GET'&&path.startsWith('/git/blobs/')){const sha=path.split('/').pop(),bytes=Buffer.from(blobs.get(sha));return {sha,size:bytes.length,encoding:'base64',content:bytes.toString('base64')}}
 if(method==='POST'&&path==='/git/blobs'){assert.equal(body.encoding,'utf-8');return {sha:blob(body.content)}}
 if(method==='POST'&&path==='/git/trees'){assert.equal(body.tree.length,1);assert.equal(body.tree[0].path,STATE_PATH);return {sha:tree(clone(body.tree))}}
 if(method==='POST'&&path==='/git/commits'){assert.equal(body.parents.length,1);return clone(commits.get(commit(body.tree,body.parents,body.message)))}
 if(method==='PATCH'&&path===writeRef){patches++;assert.equal(body.force,false);if(failPatch||(body.sha!==head&&commits.get(body.sha).parents[0].sha!==head))throw Error('non-fast-forward');head=body.sha;if(ambiguous)throw Error('response lost');return refValue()}
 throw Error('unexpected API '+method+' '+path);
};
// Exercise the actual scoped HTTP transport in front of the same Git object fixture.
const root='https://api.github.com/repos/'+DATA_REPOSITORY,token='fixture_only_not_a_real_token';
let gitRequests=0,providerFailure=false;
const call=createGitDataRestCaller({repository:DATA_REPOSITORY,token,fetcher:async(url,opts)=>{
 gitRequests++;assert.ok(url.startsWith(root+'/git/'));assert.equal(opts.headers.Authorization,'Bearer '+token);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
 const path=url.slice(root.length);assert.ok(!path.includes('/main'));
 const result=await fakeGit(opts.method,path,opts.body===undefined?undefined:JSON.parse(opts.body));
 return new Response(JSON.stringify(result),{headers:{'content-type':'application/json'}});
}});
const store=createDailyFxGitStore({repository:DATA_REPOSITORY,call,clock:()=>time});
assert.throws(()=>createDailyFxGitStore({repository:'wrong',call}));assert.equal(await store.read(),null);
const first=planDailyClaim(null,now).state;
const parallel=await Promise.all(Array.from({length:16},()=>store.compareAndSwap(null,first)));
assert.equal(parallel.filter(Boolean).length,1);assert.deepEqual(await store.read(),first);
assert.equal([...commits.values()].filter(c=>c.message.startsWith('market data: reserve')).length,16);
const before=patches;assert.equal(await store.compareAndSwap(null,first),false);assert.equal(patches,before);
foreign=true;await assert.rejects(()=>store.read());foreign=false;
time=next;
const run=()=>runDailyFx({enabled:true,event:'schedule',store,clock:()=>time,fetcher:async(url,opts)=>{
 requests++;assert.equal(url,ENDPOINTS.fx);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
 const date=new Date(time).toISOString().slice(0,10);
 const xml='<Cube time="'+date+'"><Cube currency="USD" rate="1.2"/>'+FX_CODES.filter(c=>c!=='EUR').map(c=>'<Cube currency="'+c+'" rate="3.6"/>').join('')+'</Cube>';
 return new Response(xml,{status:providerFailure?503:200,headers:{'content-type':'text/xml'}});
}});
failPatch=true;assert.equal((await run()).status,'not-claimed');assert.equal(requests,0);failPatch=false;
ambiguous=true;assert.equal((await run()).status,'not-claimed');assert.equal(requests,0);ambiguous=false;
assert.equal((await run()).status,'not-due');assert.equal(requests,0);
time=Date.parse('2026-12-07T16:37:00Z');
assert.equal((await run()).status,'saved');assert.equal(requests,1);const state=await store.read();assert.equal(state.snapshot.fx.date,'2026-12-07');assert.equal(state.snapshot.gold,null);
assert.equal((await run()).status,'not-due');assert.equal(requests,1);
assert.equal(await store.compareAndSwap(state,{...state,day:'2026-12-04'}),false);
assert.equal(await store.compareAndSwap(state,{...state,snapshot:null}),false);
assert.equal(await store.compareAndSwap(state,undefined),false);
console.log('PASS: isolated Git data store, exact one-file tree, non-force updates, 16 competing commits, lost response blocks ECB, no rollback (mock REST/network)');

// Full chain: scheduled core -> approved provider fixture -> Git transport and
// content-addressed storage -> separate Landing and Market public consumers.
time=Date.parse('2026-12-08T16:37:00Z');
const full=await Promise.all(Array.from({length:16},()=>run()));
assert.equal(full.filter(x=>x.status==='saved').length,1);
assert.equal(requests,2);
const persisted=await store.read();
assert.equal(persisted.day,'2026-12-08');assert.equal(persisted.snapshot.fx.date,persisted.day);
let publicReads=0;
const publicURL='https://raw.githubusercontent.com/'+DATA_REPOSITORY+'/'+DATA_BRANCH+'/'+STATE_PATH;
const publicFetcher=async(path,opts)=>{
 assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.headers,undefined);
 if(['/v1/public-market-reference','/landing-assets/public-market-reference.json'].includes(path))return new Response('',{status:404,headers:{'content-type':'text/plain'}});
 assert.equal(path,publicURL);publicReads++;
 const saved=await store.read();
 return new Response(JSON.stringify(saved),{headers:{'content-type':'text/plain; charset=utf-8'}});
};
const landing=createSharedReferenceReader({fetcher:publicFetcher,clock:()=>time,allowBranch:true});
const market=createSharedReferenceReader({fetcher:publicFetcher,clock:()=>time,allowBranch:true});
const [l,m]=await Promise.all([landing.refresh(),market.refresh()]);
assert.deepEqual(l,persisted.snapshot);assert.deepEqual(m,l);assert.equal(publicReads,2);
assert.deepEqual(viewMarket(l,time).fx,marketReferenceView(m,time).quotes);
assert.equal(requests,2);assert.equal((await run()).status,'not-due');assert.equal(requests,2);
time=Date.parse('2026-12-09T16:37:00Z');providerFailure=true;
assert.equal((await run()).status,'failed');assert.equal(requests,3);
assert.equal((await run()).status,'not-due');assert.equal(requests,3);
assert.deepEqual((await store.read()).snapshot,persisted.snapshot);
assert.deepEqual(await landing.refresh(),persisted.snapshot);assert.deepEqual(await market.refresh(),persisted.snapshot);
time+=5*86400000;
assert.ok(Object.values(viewMarket(landing.read(),time).fx).every(x=>x===null));
assert.ok(Object.values(marketReferenceView(market.read(),time).quotes).every(x=>x===null));
assert.equal(requests,3);assert.ok(gitRequests>0);
console.log('PASS: full daily refresh chain, real modules with mock HTTP/Git/ECB, 16 concurrent schedules, two isolated consumers, no retry on failure and expired quotes hidden');
