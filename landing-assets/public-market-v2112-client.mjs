// Public-only read adapter. No direct provider access, personal rates or auth.
import {FX_CODES,validateSnapshot,viewMarket} from './public-market-v2112.mjs';
import {STATIC_FX_PATH,readStaticFx,mergePublicReference} from './public-market-v2112-static-fx.mjs';
const PATH='/v1/public-market-reference',INTERVAL=300000,MAX_BYTES=16384;
const copy={
 en:{none:'No verified quote available',fx:'ECB daily reference · calculated USD rate · information only',gold:'Gold API · USD/troy oz',weight:'Calculated from international spot',wait:'Loading reference data'},
 zh:{none:'暂无有效参考报价',fx:'ECB 每日参考汇率 · USD 换算 · 仅供参考',gold:'Gold API · 美元/金衡盎司',weight:'按国际现货价格换算',wait:'正在读取参考行情'},
 my:{none:'အတည်ပြု ရည်ညွှန်းဈေး မရရှိသေးပါ',fx:'ECB နေ့စဉ် ရည်ညွှန်းနှုန်း · USD တွက်ချက်နှုန်း · ကိုးကားရန်သာ',gold:'Gold API · USD/troy oz',weight:'နိုင်ငံတကာ လက်ငင်းဈေးမှ တွက်ချက်ထားသည်',wait:'ရည်ညွှန်းဈေးနှုန်း ရယူနေသည်'}
};
let snapshot=null,lastAttempt=-Infinity,inFlight=false,loading=false;
const root=document.documentElement;
function render(){
 const lang=['en','zh','my'].includes(root.dataset.language)?root.dataset.language:'en',t=copy[lang],locale=lang==='zh'?'zh-CN':lang;
 const v=viewMarket(snapshot,Date.now()),number=(n,d)=>n===null?'—':new Intl.NumberFormat(locale,{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);
 for(const code of FX_CODES){const el=document.querySelector('#landing-market-fx [data-lm-quote="'+code+'"]');if(el)el.textContent=number(v.fx[code],4)}
 const xau=document.querySelector('#landing-market-gold [data-lm-quote="XAU"]');if(xau)xau.textContent=number(v.gold,2);
 for(let i=0;i<3;i++){const el=document.querySelector('#landing-market-gold [data-lm-weight="'+i+'"]');if(el)el.textContent=number(v.weights[i],2)}
 const fx=document.querySelector('#landing-market-fx [data-lm-source]'),gold=document.querySelector('#landing-market-gold [data-lm-source]'),weight=document.querySelector('[data-lm-weight-note]');
 if(fx)fx.textContent=v.fxDate?t.fx+' · '+v.fxDate:loading?t.wait:t.none;
 if(gold)gold.textContent=v.goldAt?t.gold+' · '+new Date(v.goldAt).toISOString().replace('T',' ').slice(0,16)+' UTC':loading?t.wait:t.none;
 if(weight)weight.textContent=t.weight;
}
async function readBounded(response){
 if(!response.ok||!/^application\/json\b/i.test(response.headers.get('content-type')||'')||!response.body?.getReader)return null;
 const reader=response.body.getReader(),parts=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)return null;parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const bytes=new Uint8Array(size);let n=0;for(const p of parts){bytes.set(p,n);n+=p.byteLength}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
async function refresh(){
 if(document.hidden||navigator.onLine===false||Date.now()-lastAttempt<INTERVAL||inFlight)return;
 lastAttempt=Date.now();inFlight=true;loading=true;render();
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const read=async path=>{
   try{return await readBounded(await fetch(path,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:controller.signal}))}catch{return null}
  };
  const next=validateSnapshot(await read(PATH),Date.now());
  const fallback=!next?.fx&&!controller.signal.aborted?readStaticFx(await read(STATIC_FX_PATH),Date.now()):null;
  snapshot=mergePublicReference(snapshot,next,fallback,Date.now());
 }catch{}finally{clearTimeout(timer);loading=false;inFlight=false;render()}
}
const paint=()=>{render();void refresh()};
new MutationObserver(render).observe(root,{attributes:true,attributeFilter:['data-language']});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)paint()});
window.addEventListener('online',paint);
setInterval(()=>{if(!document.hidden)paint()},30000);
paint();
