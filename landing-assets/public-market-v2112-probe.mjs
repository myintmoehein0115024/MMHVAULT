// One isolated read of each explicitly allowed free public endpoint; no retry or credentials.
import assert from 'node:assert/strict';
import {ENDPOINTS,createPublicMarketUpdater} from './public-market-v2112.mjs';
const seen=new Set();
const updater=createPublicMarketUpdater({fetcher:async(url,opts)=>{
 assert.ok(Object.values(ENDPOINTS).includes(url)&&!seen.has(url));
 assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
 seen.add(url);
 try{const r=await fetch(url,opts);console.log('HTTP',url,r.status,r.headers.get('content-type')||'unknown');return r}
 catch(e){console.log('Unavailable',url,e.name);throw e}
}});
const result=await updater.update();
console.log('PUBLIC_PROBE_RESULT',JSON.stringify({attempts:seen.size,fx:result?.fx??null,gold:result?.gold??null}));
assert.equal(seen.size,2);
if(!result?.fx||!result?.gold){console.error('One or more source responses did not pass current schema/freshness checks. No retries.');process.exitCode=1}
