// Public display only; no accounts, trading, API keys or APP state.
export const FX_CODES=Object.freeze(['THB','CNY','SGD','JPY','MYR','EUR','GBP']);
export const COIN_CODES=Object.freeze(['BTC','ETH']);
export const FX_URL='https://api.frankfurter.dev/v2/rates?base=USD&quotes='+FX_CODES.join(',');
const GOLD_ORIGIN='https://api.gold-api.com/price/';
export const DAY=86400000, FX_INTERVAL=3600000, COIN_INTERVAL=60000, COIN_AGE=900000;
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<1e12;
function dateOnly(date,now){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 const t=Date.parse(date+'T00:00:00Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===date&&t<=now&&now-t<5*DAY?t:null;
}
export function validateFx(raw,now=Date.now()){
 const out=Object.create(null),seen=new Set(),duplicates=new Set();
 if(!Array.isArray(raw)||raw.length>100||!Number.isFinite(now))return out;
 for(const row of raw){
  if(!row||!FX_CODES.includes(row.quote))continue;
  if(seen.has(row.quote)){duplicates.add(row.quote);continue;}seen.add(row.quote);
  const t=dateOnly(row.date,now);
  if(row.base==='USD'&&t!==null&&positive(row.rate))out[row.quote]={price:row.rate,date:row.date,at:t};
 }
 for(const code of duplicates)delete out[code];
 return out;
}
export function coinURL(code){return COIN_CODES.includes(code)?GOLD_ORIGIN+code:null;}
export function validateCoin(raw,code,now=Date.now()){
 if(!COIN_CODES.includes(code)||!raw||raw.symbol!==code||(raw.currency!==undefined&&raw.currency!=='USD')||!positive(raw.price)||typeof raw.updatedAt!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(raw.updatedAt))return null;
 const at=Date.parse(raw.updatedAt);
 return Number.isFinite(now)&&Number.isFinite(at)&&at>0&&at<=now&&now-at<COIN_AGE?{price:raw.price,at}:null;
}
export async function readJson(url,fetcher){
 if(url!==FX_URL&&!COIN_CODES.some(c=>coinURL(c)===url))return null;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
  const r=await fetcher(url,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:controller.signal});
  if(!r.ok||!/^application\/json\b/i.test(r.headers.get('content-type')||''))return null;
  const reader=r.body?.getReader();if(!reader)return null;
  let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768)return null;chunks.push(value);}}
  finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.byteLength;}
  return JSON.parse(new TextDecoder().decode(bytes));
 }catch(_){return null;}finally{clearTimeout(timer);}
}
// Retain only still-valid public reference rows, never replace a newer quote with an older one.
export function mergeReferenceRows(codes,previous,incoming,now,maxAge){
 const rows=Object.create(null);let retained=false;
 const valid=q=>q&&positive(q.price)&&Number.isFinite(q.at)&&q.at<=now&&now-q.at<maxAge;
 for(const code of codes){
  const old=previous[code],fresh=incoming[code];
  if(valid(fresh)&&(!valid(old)||fresh.at>=old.at))rows[code]=fresh;
  else if(valid(old)){rows[code]=old;retained=true;}
 }
 return {rows,retained};
}
const COPY={
 en:{daily:'Daily reference · dates shown below',price:'Public USD reference · update times shown below',missing:'Reference unavailable or expired',loading:'Loading public reference…',cached:'Saved reference included',pending:'Other assets and changes not connected'},
 zh:{daily:'每日参考汇率 · 下方显示数据日期',price:'美元公开参考价 · 下方显示更新时间',missing:'参考报价不可用或已过期',loading:'正在获取公开参考报价…',cached:'含缓存参考价',pending:'其他资产及涨跌幅尚未接入'},
 my:{daily:'နေ့စဉ် ရည်ညွှန်းငွေလဲနှုန်း · ရက်စွဲများ အောက်တွင်',price:'USD ရည်ညွှန်းဈေး · အပ်ဒိတ်ချိန် အောက်တွင်',missing:'ရည်ညွှန်းဈေး မရရှိနိုင်ပါ သို့မဟုတ် သက်တမ်းကုန်နေပါသည်',loading:'အများသုံး ရည်ညွှန်းဈေး ရယူနေပါသည်…',cached:'သိမ်းဆည်းထားသော ရည်ညွှန်းဈေး ပါဝင်သည်',pending:'အခြားပိုင်ဆိုင်မှုများနှင့် ပြောင်းလဲမှု မချိတ်ဆက်ရသေးပါ'}
};
function mount(kind){
 const fx=kind==='fx',card=document.getElementById('landing-market-'+kind);if(!card)return;
 const codes=fx?FX_CODES:COIN_CODES,status=card.querySelector('[data-lm-reference-status]');
 if(!status)return;
 const entries=codes.map(code=>({code,price:card.querySelector('[data-lm-quote="'+code+'"]'),date:card.querySelector('[data-lm-reference-time="'+code+'"]')}));
 if(entries.some(e=>!e.price||!e.date))return;
 let rows=Object.create(null),visible=false,busy=false,next=0,saved=false;
 const interval=fx?FX_INTERVAL:COIN_INTERVAL,key='mmhvault.landing.public.reference.v2112.'+kind;
 const fetcher=(...args)=>fetch(...args);
 function validRow(row,now){return row&&positive(row.price)&&Number.isFinite(row.at)&&row.at<=now&&now-row.at<(fx?5*DAY:COIN_AGE);}
 function paint(){
  const now=Date.now(),lang=document.documentElement.lang||'en',l=lang.startsWith('zh')?'zh':lang.startsWith('my')?'my':'en',t=COPY[l];
  const fmt=new Intl.NumberFormat(lang,{minimumFractionDigits:fx?3:2,maximumFractionDigits:fx?6:2});let count=0;
  for(const e of entries){
   const row=rows[e.code],q=validRow(row,now)?row:null;if(q)count++;
   e.price.textContent=q?fmt.format(q.price):'—';
   e.date.textContent=q?(fx?q.date:new Date(q.at).toLocaleString(lang)):'—';
  }
  status.textContent=(count?(saved?t.cached+' · ':'')+(fx?t.daily:t.price):busy?t.loading:t.missing)+(fx?'':' · '+t.pending);
 }
 function restore(now){
  try{const packet=JSON.parse(sessionStorage.getItem(key)||'null');
   if(!packet||!Number.isFinite(packet.fetchedAt)||packet.fetchedAt>now||now-packet.fetchedAt>=interval)return false;
   const restored=fx?validateFx(packet.raw,now):Object.fromEntries(codes.map(c=>[c,validateCoin(packet.raw?.[c],c,now)]).filter(([,q])=>q));
   if(!Object.keys(restored).length)return false;
   rows=restored;saved=true;next=packet.fetchedAt+interval;return true;
  }catch(_){return false;}
 }
 async function refresh(){
  paint();if(!visible||document.hidden||busy||Date.now()<next)return;
  const now=Date.now();if(restore(now)){paint();return;}
  next=now+interval;busy=true;paint();
  try{
   let raw,valid;
   if(fx){raw=await readJson(FX_URL,fetcher);valid=validateFx(raw);}
   else{raw=Object.create(null);valid=Object.create(null);
    for(const code of codes){if(document.hidden||!visible)break;const response=await readJson(coinURL(code),fetcher);const q=validateCoin(response,code);if(q){raw[code]={symbol:code,currency:'USD',price:q.price,updatedAt:new Date(q.at).toISOString()};valid[code]=q;}}
   }
   // Keep only validated public fields, never persist raw upstream payload.
   const merged=mergeReferenceRows(codes,rows,valid,Date.now(),fx?5*DAY:COIN_AGE);
   rows=merged.rows;saved=merged.retained;
   if(Object.keys(rows).length){const safe=fx?Object.entries(rows).map(([quote,q])=>({base:'USD',quote,rate:q.price,date:q.date})):Object.fromEntries(Object.entries(rows).map(([code,q])=>[code,{symbol:code,currency:'USD',price:q.price,updatedAt:new Date(q.at).toISOString()}]));
    try{sessionStorage.setItem(key,JSON.stringify({fetchedAt:now,raw:safe}));}catch(_){}
   }
  }finally{busy=false;paint();}
 }
 new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 if('IntersectionObserver' in window)new IntersectionObserver(es=>{visible=es.some(e=>e.isIntersecting);if(visible)void refresh();}).observe(card);
 else{visible=true;void refresh();}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});
 setInterval(()=>{if(visible&&!document.hidden)void refresh();else paint();},COIN_INTERVAL);
 paint();
}
if(typeof document!=='undefined'){mount('fx');mount('crypto');}
