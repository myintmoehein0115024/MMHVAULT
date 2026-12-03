// One-time CI read-only QA. No scheduler, provider calls, repository writes or output of credentials.
import assert from 'node:assert/strict';
import {DATA_REPOSITORY,DATA_BRANCH,createDailyFxGitStore} from './public-market-v2112-git-store.mjs';
import {createGitDataRestCaller} from './public-market-v2112-git-rest.mjs';
const EXPECTED='b0651d97bf0e27a2fe852909a25ee6774cfd968e',REF='/git/ref/heads/'+DATA_BRANCH,ROOT='https://api.github.com/repos/'+DATA_REPOSITORY;
if(process.argv.length!==3||process.argv[2]!=='--isolated-read'||process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!==DATA_REPOSITORY||process.env.GITHUB_EVENT_NAME!=='pull_request'||process.env.GITHUB_RUN_ATTEMPT!=='1')throw Error('isolated CI only');
let requests=0;
const caller=createGitDataRestCaller({repository:DATA_REPOSITORY,token:process.env.MMH_READ_TOKEN,fetcher:async(url,opts)=>{
 if(opts.method!=='GET'||!url.startsWith(ROOT+'/git/')||++requests>4)throw Error('read-only request boundary');
 return fetch(url,opts);
}});
const call=async(method,path,body)=>{
 if(method!=='GET'||body!==undefined)throw Error('read-only');
 const result=await caller(method,path);
 if(path===REF)assert.equal(result.object?.sha,EXPECTED,'expected isolated branch');
 return result;
};
try{
 const store=createDailyFxGitStore({repository:DATA_REPOSITORY,call});
 assert.deepEqual(await store.read(),{version:1,day:'2020-01-06',snapshot:null});
 assert.equal(requests,4);
 console.log('PASS_GIT_READ_TRANSPORT',JSON.stringify({requests,branch:DATA_BRANCH,expectedHead:EXPECTED,snapshotEmpty:true,writes:0,providerRequests:0}));
}catch{console.error('GIT_READ_TRANSPORT_FAILED');process.exitCode=1}
