// Public-only read adapter. No direct provider access, personal rates or auth.
import {createSharedReferenceReader,marketGoldReferenceView} from './public-market-v2112-shared-reader.mjs';
const reader=createSharedReferenceReader({fetcher:(...args)=>fetch(...args),goldOnly:true}),INTERVAL=300000;
const copy={
 en:{none:'No verified quote available',gold:'Gold API · USD/troy oz',weight:'Calculated from international spot',wait:'Loading reference data'},
 zh:{none:'暂无有效参考报价',gold:'Gold API · 美元/金衡盎司',weight:'按国际现货价格换算',wait:'正在读取参考行情'},
 my:{none:'အတည်ပြု ရည်ညွှန်းဈေး မရရှိသေးပါ',gold:'Gold API · USD/troy oz',weight:'နိုင်ငံတကာ လက်ငင်းဈေးမှ တွက်ချက်ထားသည်',wait:'ရည်ညွှန်းဈေးနှုန်း ရယူနေသည်'}
};
export const readGoldReference=()=>reader.read();
let lastAttempt=-Infinity,inFlight=false,loading=false;
const root=document.documentElement;
function render(){
 const lang=['en','zh','my'].includes(root.dataset.language)?root.dataset.language:'en',t=copy[lang],locale=lang==='zh'?'zh-CN':lang;
 const v=marketGoldReferenceView(readGoldReference(),Date.now()),number=(n,d)=>n===null?'—':new Intl.NumberFormat(locale,{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);

 const xau=document.querySelector('#landing-market-gold [data-lm-quote="XAU"]');if(xau)xau.textContent=number(v.quote?.price??null,2);
 for(let i=0;i<3;i++){const el=document.querySelector('#landing-market-gold [data-lm-weight="'+i+'"]');if(el)el.textContent=number(v.weights[i],2)}
 const gold=document.querySelector('#landing-market-gold [data-lm-source]'),weight=document.querySelector('[data-lm-weight-note]');

 if(gold)gold.textContent=v.quote?t.gold+' · '+new Date(v.quote.time).toISOString().replace('T',' ').slice(0,16)+' UTC':loading?t.wait:t.none;
 if(weight)weight.textContent=t.weight;
}
async function refresh(){
 if(document.hidden||navigator.onLine===false||Date.now()-lastAttempt<INTERVAL||inFlight)return;
 lastAttempt=Date.now();inFlight=true;loading=true;render();
 try{await reader.refresh()}catch{}finally{loading=false;inFlight=false;render()}
}
const paint=()=>{render();void refresh()};
new MutationObserver(render).observe(root,{attributes:true,attributeFilter:['data-language']});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)paint()});
window.addEventListener('online',paint);
setInterval(()=>{if(!document.hidden)paint()},30000);
paint();
