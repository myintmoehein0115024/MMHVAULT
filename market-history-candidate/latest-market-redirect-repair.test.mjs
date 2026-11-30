import {probeLatestReferenceOnce} from './latest-market-probe.mjs';
let n=0;const check=(v,m)=>{if(!v)throw Error(m);n++};
const now=Date.UTC(2026,10,30,12),original='setlive-aggregate-probe-v2104',repairKey=original+'-redirect-repair-once';
const makeStore=(sqlite,prior)=>{const map=new Map();if(prior!==undefined)map.set(original,prior);let queue=Promise.resolve();const api={get:k=>map.get(k),put:(k,v)=>map.set(k,v)};return sqlite?{map,kv:api,transactionSync:f=>f(),sync:async()=>{}}:{map,transaction(fn){const p=queue.then(()=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)}));queue=p.catch(()=>{});return p}}};
for(const sqlite of [false,true]){
 let calls=0;const prior={status:'unavailable',at:now-60000},store=makeStore(sqlite,prior);
 const args={store,apiKey:'fixture',authorized:true,now,makeSignal:()=>({}),request:async(url,opt)=>{calls++;check(opt.redirect==='manual','manual only');return {ok:false,status:429}}};
 check((await probeLatestReferenceOnce(args)).status==='already-attempted'&&calls===0,'legacy claim untouched');
 check((await probeLatestReferenceOnce({...args,repair:true,authorized:false})).status==='disabled'&&calls===0,'no authorization');
 const res=await Promise.all([probeLatestReferenceOnce({...args,repair:true}),probeLatestReferenceOnce({...args,repair:true})]);
 check(calls===1&&res.some(v=>v.status==='rate-limited')&&res.some(v=>v.status==='already-attempted'),'one new attempt maximum');
 check(store.map.get(original)===prior&&store.map.get(repairKey)?.status==='rate-limited','old marker retained');
 check((await probeLatestReferenceOnce({...args,repair:true})).status==='already-attempted'&&calls===1,'no retry');
 for(const p of [undefined,{status:'attempted'},{status:'validated'},{status:'permission-denied'},{status:'rate-limited'}]){
  const other=makeStore(sqlite,p);check((await probeLatestReferenceOnce({...args,store:other,repair:true})).status==='already-attempted'&&!other.map.has(repairKey)&&calls===1,'unverified prior result denies repair');
 }
 check((await probeLatestReferenceOnce({...args,repair:'true'})).status==='disabled'&&calls===1,'invalid mode denied');
}
console.log('PASS: '+n+' repair claim assertions');