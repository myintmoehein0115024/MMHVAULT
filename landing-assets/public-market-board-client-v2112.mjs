// Landing-only shared board consumer. No external provider fallback or account access.
import {FX,COINS,validateBoard,createBoardDisplayState,isBoardWithdrawalStatus,goldWeights,BOARD_DISPLAY_ENDPOINT_V2112} from './public-market-board-v2112.mjs';
const PATH=BOARD_DISPLAY_ENDPOINT_V2112,INTERVAL=300000,MAX_BYTES=16384;
const COPY={
 en:{intro:'Latest available reference prices and source timestamps.',empty:'Verified public data unavailable',loading:'Loading verified public data',partial:'Some market data is available',ready:'Latest reference data available',fx:'Hourly reference rates · daily change unavailable',crypto:'USD reference price · 24h change',gold:'USD per troy oz · calculated weights',updated:'Updated',none:'No verified quote available'},
 zh:{intro:'最新可用参考行情与数据源更新时间。',empty:'暂无已验证的公开行情',loading:'正在读取已验证行情',partial:'部分行情已获取',ready:'最新参考行情已获取',fx:'小时参考汇率 · 暂无日涨跌幅',crypto:'美元参考报价 · 24 小时涨跌',gold:'美元/金衡盎司 · 重量换算',updated:'更新于',none:'暂无有效参考报价'},
 my:{intro:'နောက်ဆုံးရ ရည်ညွှန်းဈေးနှုန်းများနှင့် အချက်အလက် အပ်ဒိတ်အချိန်။',empty:'အတည်ပြုထားသော အချက်အလက် မရရှိသေးပါ',loading:'အတည်ပြုထားသော အချက်အလက်ကို ရယူနေသည်',partial:'ဈေးကွက် အချက်အလက်အချို့ ရရှိသည်',ready:'နောက်ဆုံးရ ရည်ညွှန်းဈေးနှုန်းများ ရရှိသည်',fx:'နာရီအလိုက် ရည်ညွှန်းနှုန်း · နေ့စဉ် ပြောင်းလဲမှု မရရှိပါ',crypto:'USD ရည်ညွှန်းဈေး · ၂၄ နာရီ ပြောင်းလဲမှု',gold:'USD/troy oz · အလေးချိန် တွက်ချက်မှု',updated:'အပ်ဒိတ်',none:'အတည်ပြု ရည်ညွှန်းဈေး မရရှိသေးပါ'}
};
const sources={fx:{label:'ExchangeRate.fun',href:'https://exchangerate.fun/'},crypto:{label:'Data: CoinXview',href:'https://coinxview.com/'},gold:{label:'Gold API',href:'https://gold-api.com/'}};
export function renderBoard(doc,raw,now,loading=false){
 const lang=Object.hasOwn(COPY,doc.documentElement.dataset.language)?doc.documentElement.dataset.language:'en',t=COPY[lang],locale=lang==='zh'?'zh-CN':lang;
 const state=validateBoard(raw,now),count=['fx','crypto','gold'].filter(k=>state?.[k]).length;
 const get=s=>doc.querySelector(s),put=(s,value)=>{const n=get(s);if(n)n.textContent=value};
 const fmt=(n,min,max)=>n==null?'—':new Intl.NumberFormat(locale,{minimumFractionDigits:min,maximumFractionDigits:max}).format(n);
 put('[data-lm-board-intro]',t.intro);put('[data-lm-board-status]',count===3?t.ready:count?t.partial:loading?t.loading:t.empty);
 for(const k of ['fx','crypto','gold']){
  const host=get('[data-lm-board-source="'+k+'"]');if(!host)continue;
  const value=state?.[k];host.replaceChildren();
  if(!value){host.textContent=t.none;continue}
  const a=doc.createElement('a');a.href=sources[k].href;a.textContent=sources[k].label;a.rel='noopener noreferrer';a.target='_blank';
  const stamp=new Date(value.at).toISOString().replace('T',' ').slice(0,16)+' UTC';
  host.append(a,doc.createTextNode(' · '+t.updated+' '+stamp+' · '+t[k]));
 }
 for(const c of FX)put('#landing-market-fx [data-lm-quote="'+c+'"]',fmt(state?.fx?.quotes[c],4,4));
 for(const c of COINS){
  const q=state?.crypto?.quotes[c];
  put('#landing-market-crypto [data-lm-quote="'+c+'"]',fmt(q?.price,2,q?.price<1?6:2));
  const cell=get('#landing-market-crypto [data-lm-change="'+c+'"]');if(!cell)continue;
  const n=q?.change24h;cell.textContent=n==null?'—':(n>0?'+':'')+fmt(n,2,2)+'%';
  cell.dataset.direction=n==null||n===0?'neutral':n>0?'up':'down';
 }
 const price=state?.gold?.price;
 put('#landing-market-gold [data-lm-quote="XAU"]',fmt(price,2,2));
 for(const [i,n] of goldWeights(price).entries())put('#landing-market-gold [data-lm-weight="'+i+'"]',fmt(n,2,2));
 return count;
}
export function startBoard({doc,fetcher,clock=Date.now,online=()=>true}={}){
 if(!doc||typeof fetcher!=='function')throw TypeError('explicit browser adapters required');
 const state=createBoardDisplayState();
 let flight=null,last=-Infinity,stopped=false,visible=false;
 const paint=()=>renderBoard(doc,state.snapshot(clock()),clock(),!!flight);
 async function load(){
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
  try{
   const r=await fetcher(PATH,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',mode:'cors',referrerPolicy:'no-referrer',signal:ctl.signal});
   if(!stopped&&isBoardWithdrawalStatus(r.status)){state.withdraw();return}
   if(!r.ok||!/^application\/json\b/i.test(r.headers.get('content-type')||'')||!r.body?.getReader)return;
   const reader=r.body.getReader(),parts=[];let bytes=0;
   try{for(;;){const v=await reader.read();if(v.done)break;bytes+=v.value.byteLength;if(bytes>MAX_BYTES)return;parts.push(v.value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
   const all=new Uint8Array(bytes);let at=0;for(const v of parts){all.set(v,at);at+=v.byteLength}
   const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));
   if(!stopped)state.update(data,clock());
  }catch{}finally{clearTimeout(timer)}
 }
 function refresh(){
  paint();if(!PATH||stopped||!visible||doc.hidden||!online())return Promise.resolve();
  if(flight)return flight;
  if(clock()-last<INTERVAL)return Promise.resolve();
  last=clock();flight=load().finally(()=>{flight=null;if(!stopped)paint()});paint();return flight;
 }
 const api={paint,refresh,setVisible(v){visible=v===true;return refresh()},stop(){stopped=true;state.withdraw();paint()}};
 paint();return Object.freeze(api);
}
// Release gate: no automatic network reads until explicit activation approval.
const BOARD_LANDING_V2112_ENABLED=false;
if(BOARD_LANDING_V2112_ENABLED&&typeof document!=='undefined'&&document.getElementById('landing-market')){
 const app=startBoard({doc:document,fetcher:(...args)=>fetch(...args),online:()=>navigator.onLine!==false});
 const host=document.getElementById('landing-market');
 if(typeof IntersectionObserver==='function'){new IntersectionObserver(entries=>{void app.setVisible(entries.some(e=>e.isIntersecting))}).observe(host)}else{void app.setVisible(true)}
 new MutationObserver(app.paint).observe(document.documentElement,{attributes:true,attributeFilter:['data-language']});
 document.addEventListener('visibilitychange',()=>{void app.refresh()});window.addEventListener('online',()=>{void app.refresh()});
 setInterval(()=>{void app.refresh()},30000);
}
