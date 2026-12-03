// Owner-approved one-shot isolated write QA. No scheduler or provider calls.
// Writes only a historical simulated reservation with snapshot:null.
import assert from 'node:assert/strict';
import {DATA_REPOSITORY,DATA_BRANCH,STATE_PATH,createDailyFxGitStore} from './public-market-v2112-git-store.mjs';
import {createGitDataRestCaller} from './public-market-v2112-git-rest.mjs';
import {planDailyClaim} from './public-market-v2112-daily-fx.mjs';
const EXPECTED='b0651d97bf0e27a2fe852909a25ee6774cfd968e',ROOT='https://api.github.com/repos/'+DATA_REPOSITORY;
const REF='/git/ref/heads/'+DATA_BRANCH,UPDATE='/git/refs/heads/'+DATA_BRANCH;
const old={version:1,day:'2020-01-06',snapshot:null},next={version:1,day:'2020-01-07',snapshot:null};
const clock=()=>Date.parse('2020-01-07T16:37:00Z');
if(process.argv.length!==3||process.argv[2]!=='--approved-isolated-write'||process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!==DATA_REPOSITORY||process.env.GITHUB_EVENT_NAME!=='pull_request'||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.GITHUB_HEAD_REF!=='personal/v2.0.112-public-market-data')throw Error('approved isolated CI only');
let requests=0,reads=0,posts=0,patches=0,blob=null,tree=null,commit=null,updated=false;
const caller=createGitDataRestCaller({repository:DATA_REPOSITORY,token:process.env.MMH_WRITE_TOKEN,fetcher:async(url,opts)=>{
 if(!url.startsWith(ROOT+'/git/')||++requests>24)throw Error('request boundary');
 if(!['GET','POST','PATCH'].includes(opts.method))throw Error('method boundary');
 if(opts.method==='GET')reads++;
 if(opts.method==='POST')posts++;
 if(opts.method==='PATCH')patches++;
 return fetch(url,opts);
}});
const call=async(method,path,body)=>{
 if(method==='GET'){
  const r=await caller(method,path,body);
  if(path===REF)assert.equal(r.object?.sha,updated?commit:EXPECTED,'unexpected data branch head');
  return r;
 }
 if(method==='POST'&&path==='/git/blobs'&&!blob&&!tree&&!commit&&!updated){
  assert.deepEqual(body,{content:JSON.stringify(next)+'\n',encoding:'utf-8'});
  const r=await caller(method,path,body);blob=r.sha;return r;
 }
 if(method==='POST'&&path==='/git/trees'&&blob&&!tree&&!commit&&!updated){
  assert.deepEqual(body,{tree:[{path:STATE_PATH,mode:'100644',type:'blob',sha:blob}]});
  const r=await caller(method,path,body);tree=r.sha;return r;
 }
 if(method==='POST'&&path==='/git/commits'&&tree&&!commit&&!updated){
  assert.equal(body.tree,tree);assert.deepEqual(body.parents,[EXPECTED]);assert.match(body.message,/^market data: reserve daily ECB request /);
  const r=await caller(method,path,body);commit=r.sha;return r;
 }
 if(method==='PATCH'&&path===UPDATE&&commit&&!updated&&patches===0){
  assert.deepEqual(body,{sha:commit,force:false});
  const r=await caller(method,path,body);assert.equal(r.object?.sha,commit);updated=true;return r;
 }
 throw Error('write scope rejected');
};
try{
 const store=createDailyFxGitStore({repository:DATA_REPOSITORY,call,clock});
 assert.deepEqual(await store.read(),old);
 assert.deepEqual(planDailyClaim(old,clock()),{claim:true,state:next});
 assert.equal(await store.compareAndSwap(old,next),true);
 assert.deepEqual(await store.read(),next);
 assert.equal(await store.compareAndSwap(old,next),false); // stale state must never write
 // stale attempt reads current state once more; cap includes this check.
 assert.equal(reads,20);assert.equal(posts,3);assert.equal(patches,1);assert.equal(requests,24);
 console.log('PASS_GIT_WRITE_TRANSPORT',JSON.stringify({branch:DATA_BRANCH,previous:EXPECTED,head:commit,reads,posts,patches,snapshotEmpty:true,providerRequests:0}));
}catch{console.error('GIT_WRITE_TRANSPORT_FAILED');process.exitCode=1}
