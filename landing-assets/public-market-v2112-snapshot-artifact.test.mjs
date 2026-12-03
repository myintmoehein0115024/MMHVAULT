import assert from 'node:assert/strict';
import {ENDPOINTS,FX_CODES} from './public-market-v2112.mjs';
import {parseStaticFx} from './public-market-v2112-static-fx.mjs';
import {ARTIFACT_NAME,generateReviewArtifact,saveReviewArtifact} from './public-market-v2112-snapshot-artifact.mjs';
const now=Date.parse('2026-12-03T12:00:00Z'),date='2026-12-03';
const xml='<Cube time="'+date+'"><Cube currency="USD" rate="1.2"/>'+FX_CODES.filter(c=>c!=='EUR').map(c=>'<Cube currency="'+c+'" rate="3.6"/>').join('')+'<Cube currency="MMK" rate="9999"/></Cube>';
let requests=0,writes=0,last=null;
const fetcher=(body=xml,status=200)=>async(url,opts)=>{requests++;assert.equal(url,ENDPOINTS.fx);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');return new Response(body,{status,headers:{'content-type':'text/xml'}})};
const writer=async(name,text)=>{writes++;assert.equal(name,ARTIFACT_NAME);last=parseStaticFx(text,now);assert.ok(last);assert.equal(last.gold,null);assert.equal(Object.hasOwn(last.fx.quotes,'MMK'),false);assert.equal(last.fx.quotes.THB,3)};
const metadata=await saveReviewArtifact({fetcher:fetcher(),clock:()=>now,writer});
assert.equal(metadata.attempts,1);assert.equal(metadata.currencies,7);assert.equal(metadata.sourceDate,date);assert.equal(requests,1);assert.equal(writes,1);
const same=await generateReviewArtifact({fetcher:fetcher(),clock:()=>now+1000,previous:last});assert.equal(same.changed,false);assert.equal(parseStaticFx(same.text,now+1000).fetchedAt,now);assert.equal(requests,2);
for(const [body,status] of [[xml,503],[xml.replace(date,'2026-11-20'),200],[xml.replace('rate="1.2"','rate="0"'),200],['x'.repeat(65537),200]]){
 const before=requests;await assert.rejects(()=>saveReviewArtifact({fetcher:fetcher(body,status),clock:()=>now,writer}));assert.equal(requests,before+1);assert.equal(writes,1);
}
await assert.rejects(()=>saveReviewArtifact({fetcher:fetcher(),clock:()=>now}));assert.equal(requests,6);
await assert.rejects(()=>saveReviewArtifact({fetcher:fetcher(),clock:()=>now,previous:{...last,memberId:'forbidden'},writer}));assert.equal(writes,1);
await assert.rejects(()=>saveReviewArtifact({fetcher:fetcher(),clock:()=>now,writer:async()=>{throw Error('file exists')}}));assert.equal(requests,8);
console.log('PASS: ECB review artifact, exact schema, one GET, no gold/MMK, no write on invalid data, no retries on writer failure (fixtures only)');
