import {probeLatestReferenceOnce} from './latest-market-probe.mjs';
let n=0;const check=(v,m)=>{if(!v)throw Error(m);n++};
const now=Date.UTC(2026,10,30,12),at=new Date(now-1000).toISOString();
const fixture={result:1,data:{as_of:at,currencies:[{series:{kind:'currency',code:'usd',unit:'unit',quote_currency:'MMK',quote_type:'two_way',region:null},quote:{recorded_at:at,buy:'100',sell:'110'},stale:false}],gold:[],world_gold:null,petrol:{region:{code:'yangon'},items:[]}}};
function makeStore(){const map=new Map();let q=Promise.resolve();return {map,transaction(fn){const p=q.then(()=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)}));q=p.catch(()=>{});return p}}}
let calls=0;const key='synthetic-not-a-secret';
const req=async(url,opt)=>{calls++;check(url.endsWith('/api/v1/market-prices?region=yangon')&&opt.method==='GET'&&opt.redirect==='manual','fixed endpoint');check(opt.headers['X-API-Key']===key,'test key');let once=false;const bytes=Uint8Array.from([...JSON.stringify(fixture)].map(c=>c.charCodeAt(0)));return {ok:true,headers:{get:()=> 'application/json'},body:{getReader:()=>({read:async()=>once?{done:true}:(once=true,{done:false,value:bytes}),cancel:async()=>{},releaseLock(){}})}}};
const store=makeStore(),args={store,request:req,apiKey:key,authorized:true,now,makeSignal:()=>({})};
check((await probeLatestReferenceOnce({...args,authorized:false})).status==='disabled'&&calls===0,'default off');
check((await probeLatestReferenceOnce({...args,apiKey:''})).status==='disabled'&&calls===0,'missing key');
const results=await Promise.all([probeLatestReferenceOnce(args),probeLatestReferenceOnce(args)]);
check(calls===1&&results.some(x=>x.status==='validated')&&results.some(x=>x.status==='already-attempted'),'one claim');
const saved=JSON.stringify([...store.map.values()]);
check(!saved.includes(key)&&!saved.includes('"buy"')&&!saved.includes('"sell"')&&!saved.includes('100'),'metadata only');
const failStore=makeStore();let failCalls=0;
const failArgs={...args,store:failStore,request:async()=>{failCalls++;return {ok:false,status:429}}};
check((await probeLatestReferenceOnce(failArgs)).status==='rate-limited','rate limit');
check((await probeLatestReferenceOnce(failArgs)).status==='already-attempted'&&failCalls===1,'no retry');
console.log('PASS: '+n+' aggregate probe assertions');