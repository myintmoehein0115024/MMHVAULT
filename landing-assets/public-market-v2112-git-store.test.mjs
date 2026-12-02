import assert from 'node:assert/strict';
import {createDailyFxGitStore,DATA_REPOSITORY,DATA_BRANCH,STATE_PATH} from './public-market-v2112-git-store.mjs';
import {planDailyClaim,runDailyFx} from './public-market-v2112-daily-fx.mjs';
import {FX_CODES,ENDPOINTS} from './public-market-v2112.mjs';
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
const call=async(method,path,body)=>{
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
 return new Response(xml,{status:200,headers:{'content-type':'text/xml'}});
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
