// Public Landing XAU/USD reference only. Same source, units and freshness as APP.
// Never read member records, cookies, user settings or financial calculations.
export const SOURCE='https://api.gold-api.com/price/XAU';
export const APP_PUBLIC_CACHE='mmhvault_xau_usd_spot_v1';
export const MAX_AGE=15*60*1000;
export const REFRESH_MS=60*1000;
const OZ=31.1034768, KYATTHA=16.329325;
export function validateGold(raw,now=Date.now(),cached=false){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Number.isFinite(now))return null;
  if(!cached&&(raw.symbol!=='XAU'||(raw.currency!==undefined&&raw.currency!=='USD')))return null;
  if(cached&&(raw.symbol!==undefined||raw.currency!==undefined))return null;
  const price=raw.price,at=typeof raw.updatedAt==='string'&&/(Z|[+-]\d{2}:\d{2})$/.test(raw.updatedAt)?Date.parse(raw.updatedAt):NaN;
  if(typeof price!=='number'||!Number.isFinite(price)||price<=0||price>=1e12||!Number.isFinite(at)||at<=0||at>now||now-at>=MAX_AGE)return null;
  return {price,at,gram:price/OZ,kyattha:price*KYATTHA/OZ,cached:cached===true};
}
export async function readGold({fetcher,now=Date.now}={}){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
    const r=await fetcher(SOURCE,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:controller.signal});
    if(!r.ok||!/^application\/json\b/i.test(r.headers.get('content-type')||''))return null;
    const reader=r.body?.getReader();if(!reader)return null;
    const parts=[];let size=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192)return null;parts.push(value);}}
    finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
    const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}
    return validateGold(JSON.parse(new TextDecoder().decode(bytes)),now());
  }catch(_){return null;}finally{clearTimeout(timer);}
}
const labels={
 en:{ready:'Public reference',cached:'Saved reference',time:'Gold updated',missing:'Quote unavailable or expired',loading:'Loading public reference…'},
 zh:{ready:'公开参考报价',cached:'缓存参考报价',time:'黄金更新',missing:'报价不可用或已过期',loading:'正在获取公开参考报价…'},
 my:{ready:'အများသုံး ရည်ညွှန်းဈေး',cached:'သိမ်းဆည်းထားသော ရည်ညွှန်းဈေး',time:'ရွှေ အပ်ဒိတ်ချိန်',missing:'ဈေးနှုန်း မရရှိနိုင်ပါ သို့မဟုတ် သက်တမ်းကုန်နေပါသည်',loading:'အများသုံး ရည်ညွှန်းဈေး ရယူနေပါသည်…'}
};
function mount(){
 const card=document.getElementById('landing-market-gold');if(!card)return;
 const price=card.querySelector('[data-lm-quote="XAU"]'),status=card.querySelector('[data-lm-gold-status]');
 const summary=document.querySelector('[data-lm-source-time="gold"]');
 const weights=[...card.querySelectorAll('[data-lm-weight]')];if(!price||!status||weights.length!==3)return;
 let quote=null,visible=false,busy=false,next=0;
 function paint(){
  const lang=document.documentElement.lang.toLowerCase(),l=lang.startsWith('zh')?'zh':lang.startsWith('my')?'my':'en';
  const t=labels[l],q=quote&&Date.now()-quote.at<MAX_AGE&&Date.now()>=quote.at?quote:null;
  const format=n=>new Intl.NumberFormat(lang||'en',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n)+' USD';
  price.textContent=q?format(q.price):'—';
  for(const node of weights){const value=q?[q.gram,q.price,q.kyattha][Number(node.dataset.lmWeight)]:null;node.textContent=value==null?'—':format(value);}
  status.textContent=q?(q.cached?t.cached:t.ready)+(summary?'':' · '+new Date(q.at).toLocaleString(lang||'en')):(busy?t.loading:t.missing);
  if(summary){summary.textContent=t.time+': '+(q?new Date(q.at).toLocaleString(lang||'en'):'—');summary.dataset.lmTimeState=q?'valid':'missing';}
 }
 async function refresh(){
  paint();if(!visible||document.hidden||busy||Date.now()<next)return;
  const now=Date.now();next=now+REFRESH_MS;
  let cached=null;
  try{cached=validateGold(JSON.parse(localStorage.getItem(APP_PUBLIC_CACHE)||'null'),now,true);}catch(_){}
  // Reuse only the APP's dedicated recent public XAU cache; never write to it.
  if(cached&&now-cached.at<REFRESH_MS&&(!quote||cached.at>=quote.at)){quote=cached;paint();return;}
  busy=true;paint();
  try{const q=await readGold({fetcher:(...args)=>fetch(...args)});if(q&&(!quote||q.at>=quote.at))quote=q;else if(cached&&(!quote||cached.at>quote.at))quote=cached;else if(quote)quote={...quote,cached:true};}
  finally{busy=false;paint();}
 }
 new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 if('IntersectionObserver' in window){new IntersectionObserver(entries=>{visible=entries.some(e=>e.isIntersecting);if(visible)void refresh();}).observe(card);}
 else{visible=true;void refresh();}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});
 setInterval(()=>{if(visible&&!document.hidden)void refresh();},REFRESH_MS);
 paint();
}
if(typeof document!=='undefined')mount();
