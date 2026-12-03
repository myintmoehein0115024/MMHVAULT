import assert from 'node:assert/strict';
import {ENDPOINTS,FX_CODES} from './public-market-v2112.mjs';
import {probeEcbOnce} from './public-market-v2112-ecb-only.mjs';
const now=Date.parse('2026-12-03T12:00:00Z'),date='2026-12-03';
const xml='<Cube time="'+date+'"><Cube currency="USD" rate="1.2"/>'+FX_CODES.filter(c=>c!=='EUR').map(c=>'<Cube currency="'+c+'" rate="3.6"/>').join('')+'<Cube currency="MMK" rate="9999"/></Cube>';
let count=0;
const execute=(body,status=200,mime='text/xml')=>probeEcbOnce({clock:()=>now,fetcher:async(url,opts)=>{
 count++;assert.equal(url,ENDPOINTS.fx);assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.ok(opts.signal);return new Response(body,{status,headers:{'content-type':mime}});
}});
const first=await execute(xml);assert.equal(first.attempts,1);assert.equal(first.sourceDate,date);assert.equal(first.currencies,7);assert.equal(first.verified,true);assert.equal(count,1);
for(const [body,status,mime] of [[xml,503,'text/xml'],[xml,200,'text/html'],[xml.replace(date,'2026-12-04'),200,'text/xml'],[xml.replace(date,'2026-11-20'),200,'text/xml'],[xml.replace('rate="1.2"','rate="0"'),200,'text/xml'],['x'.repeat(65537),200,'text/xml']]){
 const before=count;await assert.rejects(()=>execute(body,status,mime));assert.equal(count,before+1);
}
let failed=0;await assert.rejects(()=>probeEcbOnce({clock:()=>now,fetcher:async()=>{failed++;throw Error('DNS fixture')}}));assert.equal(failed,1);
await assert.rejects(()=>probeEcbOnce());
console.log('PASS: ECB-only bounded probe, seven independent cross-rate checks, one request per invocation, no retry or gold (fixtures only)');
