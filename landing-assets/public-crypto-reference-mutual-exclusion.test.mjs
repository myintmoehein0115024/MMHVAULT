import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const strip=s=>s.replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const parser=strip(read('public-crypto-reference-candidate.mjs'));
const modern=strip(read('public-crypto-reference-landing-v2112.mjs'));
const legacy=strip(read('public-fx-crypto-reference-v2112.mjs'));
const start=Date.parse('2026-12-12T01:00:00Z');
const ids={BTC:['90','bitcoin'],ETH:['80','ethereum'],BNB:['2710','binance-coin'],SOL:['48543','solana'],XRP:['58','ripple'],DOGE:['2','dogecoin']};
const fxCodes=['THB','CNY','SGD','JPY','MYR','EUR','GBP'];
const element=()=>({textContent:'—',dataset:{},setAttribute(k,v){this[k]=v}});
function fixture(marker,order,initialHidden=false){
 let now=start,hidden=initialHidden;const requests=[],observers=[],intervals=[],listeners=[],cache=new Map(),errors=[];
 const summary={fx:element(),crypto:element(),gold:element()};
 const makeCard=(kind,codes)=>{
  const status=element(),source=element(),rows=Object.fromEntries(codes.map(code=>{
   const unit=element(),price=element(),change=element();price.closest=()=>({querySelector:()=>unit});
   return [code,{price,change,unit}];
  }));
  return {kind,status,source,rows,getAttribute:()=>kind==='crypto'?marker:null,querySelector(q){
   if(q==='[data-lm-reference-status]')return status;if(q==='.lm-foot a')return source;
   const row=rows[q.match(/"([A-Z]+)"/)?.[1]];if(!row)return null;
   if(q.includes('reference-time'))return null;
   return q.includes('-change')?row.change:row.price;
  }};
 };
 const fx=makeCard('fx',fxCodes),crypto=makeCard('crypto',Object.keys(ids));
 const document={documentElement:{lang:'en'},get hidden(){return hidden},getElementById(id){return id==='landing-market-fx'?fx:id==='landing-market-crypto'?crypto:null;},querySelector(q){return summary[q.match(/"([a-z]+)"/)?.[1]]||null},addEventListener(name,fn){if(name==='visibilitychange')listeners.push(fn)}};
 const sessionStorage={getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v)};
 class IO{constructor(fn){this.fn=fn}observe(target){observers.push({target,fn:this.fn})}}
 class MO{constructor(fn){this.fn=fn}observe(){}}
 class Clock extends Date{static now(){return now}}
 const raw=()=>({data:Object.fromEntries(Object.entries(ids).map(([symbol,[id,nameid]])=>[nameid,{id,symbol,nameid,prices:{USD:'1.25'},percent_change_24h:'0'}])),meta:{synced_at:new Date(now-1000).toISOString().replace('.000Z','Z'),vs:['USD'],not_found:[]}});
 const fetch=async(url,options)=>{
  const provider=url.startsWith('https://api.coinlore.com/')?'modern':url.startsWith('https://api.frankfurter.dev/')?'fx':url.startsWith('https://api.gold-api.com/')?'legacy':'unknown';
  requests.push(provider);
  let body;if(provider==='modern')body=raw();else if(provider==='fx'){
   const day=new Date(now).toISOString().slice(0,10),prev=new Date(now-86400000).toISOString().slice(0,10);
   body=fxCodes.flatMap(quote=>url.includes('&from=')?[{base:'USD',quote,date:prev,rate:1},{base:'USD',quote,date:day,rate:1.25}]:[{base:'USD',quote,date:day,rate:1.25}]);
  }else if(provider==='legacy')body={symbol:url.split('/').pop(),currency:'USD',price:1.25,updatedAt:new Date(now-1000).toISOString()};
  else{errors.push('unexpected provider');throw Error('unexpected provider')}
  const bytes=new TextEncoder().encode(JSON.stringify(body));let delivered=false;
  return {ok:true,status:200,redirected:false,headers:{get:()=> 'application/json'},body:{getReader:()=>({read:async()=>delivered?{done:true}:(delivered=true,{done:false,value:bytes}),cancel:async()=>{},releaseLock(){}})}};
 };
 const args=['document','window','sessionStorage','IntersectionObserver','MutationObserver','fetch','setInterval','setTimeout','clearTimeout','Date','AbortController','TextEncoder','TextDecoder'];
 const values=[document,{IntersectionObserver:IO},sessionStorage,IO,MO,fetch,fn=>{intervals.push(fn);return 1},()=>1,()=>{},Clock,AbortController,TextEncoder,TextDecoder];
 for(const which of order)new Function(...args,which==='modern'?parser+'\n'+modern:legacy)(...values);
 const flush=async()=>{for(let i=0;i<120;i++)await Promise.resolve()};
 return {requests,observers,fx,crypto,summary,errors,flush,show:async kind=>{for(const o of observers)if(o.target.kind===kind)o.fn([{isIntersecting:true}]);await flush()},tick:async delta=>{now+=delta;for(const fn of intervals)fn();await flush()},visibility:async value=>{hidden=value;for(const fn of listeners)fn();await flush()},count:provider=>requests.filter(r=>r===provider).length};
}
let checks=0;
for(const order of [['legacy','modern'],['modern','legacy']]){
 const f=fixture('coinlore-v2',order);assert.equal(f.observers.filter(o=>o.target.kind==='crypto').length,1);
 await f.show('crypto');assert.equal(f.count('modern'),1);assert.equal(f.count('legacy'),0);assert.equal(f.count('fx'),0);
 for(const row of Object.values(f.crypto.rows)){assert.equal(row.price.textContent,'1.25');assert.equal(row.change.textContent,'0.00%')}
 await f.show('fx');assert.equal(f.count('fx'),2);assert.equal(f.count('modern'),1);assert.equal(f.fx.rows.THB.price.textContent,'1.250');assert.equal(f.summary.gold.textContent,'—');
 await f.tick(60000);assert.equal(f.count('modern'),1);assert.equal(f.count('legacy'),0);
 await f.visibility(true);await f.tick(300000);assert.equal(f.count('modern'),1);
 await f.visibility(false);assert.equal(f.count('modern'),2);assert.equal(f.count('legacy'),0);assert.equal(f.errors.length,0);checks++;
 const g=fixture('legacy',order);assert.equal(g.observers.filter(o=>o.target.kind==='crypto').length,1);await g.show('crypto');assert.equal(g.count('legacy'),2);assert.equal(g.count('modern'),0);assert.equal(g.crypto.rows.BTC.price.textContent,'1.25');assert.equal(g.crypto.rows.BNB.price.textContent,'—');await g.show('fx');assert.equal(g.count('fx'),2);assert.equal(g.errors.length,0);checks++;
 const h=fixture('unknown',order);await h.show('crypto');assert.equal(h.count('modern'),0);assert.equal(h.count('legacy'),2);checks++;
 const i=fixture('coinlore-v2',order,true);await i.show('crypto');assert.equal(i.count('modern'),0);await i.visibility(false);assert.equal(i.count('modern'),1);assert.equal(i.count('legacy'),0);checks++;
}
console.log(JSON.stringify({checks,scope:'exact module bodies, mocked browser lifecycle/storage/fetch; no network'}));
