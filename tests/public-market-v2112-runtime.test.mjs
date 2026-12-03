import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Miniflare} from 'miniflare';
const dir=await mkdtemp(join(tmpdir(),'mmh-market-')),url='https://mmh-test.invalid/v1/public-market-reference',priv='https://internal.market.invalid';
const setup=enabled=>new Miniflare({modules:true,modulesRoot:resolve('.'),scriptPath:resolve('tests/public-market-v2112-runtime-fixture.mjs'),compatibilityDate:'2026-05-01',host:'127.0.0.1',durableObjects:{PUBLIC_MARKET:{className:'PublicMarketSnapshot',useSQLite:true}},durableObjectsPersist:dir,bindings:{MARKET_PUBLIC_ENABLED:enabled?'1':'0',MARKET_REFRESH_ENABLED:enabled?'1':'0'}});
let mf=setup(false);
const obj=async()=>{const ns=await mf.getDurableObjectNamespace('PUBLIC_MARKET');return ns.get(ns.idFromName('public-market-reference-v1'))};
const count=async()=>Number(await (await (await obj()).fetch(priv+'/fixture-count')).json());
try{
 assert.equal((await mf.dispatchFetch(url)).status,503);assert.equal((await (await obj()).fetch(priv+'/refresh',{method:'POST'})).status,404);assert.equal(await count(),0);
 await mf.dispose();mf=setup(true);
 assert.equal((await (await mf.dispatchFetch(url)).json()).gold,null);assert.equal(await count(),0);
 for(const path of ['/refresh','/fixture-count','/v1/public-market-reference?private=1'])assert.equal((await mf.dispatchFetch('https://mmh-test.invalid'+path)).status,404);
 assert.equal((await mf.dispatchFetch(url,{method:'POST'})).status,404);
 assert.equal((await mf.dispatchFetch(url,{headers:{Authorization:'fixture'}})).status,400);
 const stub=await obj(),results=await Promise.all(Array.from({length:16},()=>stub.fetch(priv+'/refresh',{method:'POST'})));
 assert.ok(results.every(r=>r.ok));assert.equal(await count(),2);
 const snap=await (await mf.dispatchFetch(url)).json();assert.equal(snap.fx.quotes.THB,3);assert.equal(snap.gold.price,2000);assert.equal(Object.hasOwn(snap.fx.quotes,'MMK'),false);
 await Promise.all(Array.from({length:20},()=>mf.dispatchFetch(url)));assert.equal(await count(),2);
 await mf.dispose();mf=setup(true);
 assert.equal((await (await obj()).fetch(priv+'/refresh',{method:'POST'})).status,200);assert.equal(await count(),2);assert.equal((await (await mf.dispatchFetch(url)).json()).gold.price,2000);
 console.log('PASS: local workerd SQLite persistence, concurrent reserve, restart cooldown, read-only route; fixture network only');
}finally{await mf.dispose();await rm(dir,{recursive:true,force:true})}
