// Offline-only reference quote test. No actual provider or user data.
import assert from 'node:assert/strict';
import {SOURCE,APP_PUBLIC_CACHE,MAX_AGE,REFRESH_MS,validateGold,readGold} from './public-gold-reuse-v2112.mjs';
const now=Date.UTC(2026,11,12,3,0),updatedAt=new Date(now-30000).toISOString();
const sample={symbol:'XAU',currency:'USD',price:2000,updatedAt};
let checks=0;
const check=(name,fn)=>{fn();checks++;};
check('exact APP public source',()=>{assert.equal(SOURCE,'https://api.gold-api.com/price/XAU');assert.equal(APP_PUBLIC_CACHE,'mmhvault_xau_usd_spot_v1')});
check('refresh boundary',()=>assert.equal(REFRESH_MS,60000));
check('gold price',()=>assert.equal(validateGold(sample,now).price,2000));
check('gram conversion',()=>assert.ok(Math.abs(validateGold(sample,now).gram*31.1034768-2000)<1e-8));
check('kyattha conversion',()=>assert.ok(Math.abs(validateGold(sample,now).kyattha*31.1034768/16.329325-2000)<1e-8));
check('timestamp preserved',()=>assert.equal(validateGold(sample,now).at,now-30000));
check('APP cache reference marked cached',()=>assert.equal(validateGold({price:2000,updatedAt},now,true).cached,true));
for(const [name,raw] of Object.entries({null:null,array:[],wrongSymbol:{...sample,symbol:'XAG'},wrongCurrency:{...sample,currency:'MMK'},negative:{...sample,price:-1},zero:{...sample,price:0},notNumber:{...sample,price:'2000'},infinite:{...sample,price:Infinity},future:{...sample,updatedAt:new Date(now+1).toISOString()},expired:{...sample,updatedAt:new Date(now-MAX_AGE).toISOString()},badTime:{...sample,updatedAt:'bad'},noZone:{...sample,updatedAt:'2026-12-12T02:59:30'}}))check(name,()=>assert.equal(validateGold(raw,now),null));
check('reject provider response as APP cache',()=>assert.equal(validateGold(sample,now,true),null));
let calls=0;
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
const q=await readGold({now:()=>now,fetcher:async(url,opts)=>{calls++;assert.equal(url,SOURCE);assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.redirect,'error');return json(sample)}});
check('mock request and parse',()=>{assert.equal(calls,1);assert.equal(q.price,2000);assert.equal(q.cached,false)});
for(const [name,fetcher] of Object.entries({unavailable:async()=>json({},503),nonJson:async()=>new Response('not json'),invalidJson:async()=>new Response('{',{headers:{'Content-Type':'application/json'}}),oversize:async()=>json({blob:'x'.repeat(10000)}),networkFailure:async()=>{throw Error('offline')},invalidQuote:async()=>json({...sample,symbol:'XAG'})})){
 const result=await readGold({now:()=>now,fetcher});check(name,()=>assert.equal(result,null));
}
console.log(JSON.stringify({checks,scope:'offline synthetic inputs and injected fetch only; no live provider requests or DOM/browser test'}));
