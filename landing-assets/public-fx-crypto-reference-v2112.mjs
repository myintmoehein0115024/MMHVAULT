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
// Public reference change between distinct published dates, not intraday trading movement.
export function fxDailyChanges(history,current,now=Date.now()){
 const out=Object.create(null);
 if(!Array.isArray(history)||history.length>100||!current||!Number.isFinite(now))return out;
 for(const code of FX_CODES){
  const q=current[code];
  if(!q||!positive(q.price)||!Number.isFinite(q.at)||dateOnly(q.date,now)!==q.at)continue;
  const dated=new Map();
  for(const row of history){
   if(!row||row.quote!==code||typeof row.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.date))continue;
   const at=Date.parse(row.date+'T00:00:00Z');
   if(!Number.isFinite(at)||new Date(at).toISOString().slice(0,10)!==row.date||at>q.at||q.at-at>7*DAY)continue;
   if(dated.has(at)){dated.set(at,null);continue;}
   dated.set(at,row.base==='USD'&&positive(row.rate)?row:null);
  }
  const latest=dated.get(q.at);
  if(!latest||latest.rate!==q.price)continue;
  const prevAt=[...dated.keys()].filter(at=>at<q.at).sort((a,b)=>b-a)[0],prev=dated.get(prevAt);
  if(!prev)continue;
  const percent=(q.price/prev.rate-1)*100;
  if(!Number.isFinite(percent)||!Number.isFinite(percent*100))continue;
  out[code]={percent,date:q.date,previousDate:prev.date,price:q.price,previousPrice:prev.rate};
 }
 return out;
}
export function fxHistoryURL(current,now=Date.now()){
 const dates=FX_CODES.map(c=>current?.[c]).filter(q=>q&&positive(q.price)&&Number.isFinite(q.at)&&dateOnly(q.date,now)===q.at).map(q=>q.at);
 if(!dates.length)return null;
 const from=new Date(Math.min(...dates)-7*DAY).toISOString().slice(0,10),to=new Date(Math.max(...dates)).toISOString().slice(0,10);
 return FX_URL+'&from='+from+'&to='+to;
}
export function fxHistoryPairs(changes){
 return FX_CODES.flatMap(quote=>{const c=changes[quote];return c?[{base:'USD',quote,date:c.date,rate:c.price},{base:'USD',quote,date:c.previousDate,rate:c.previousPrice}]:[]});
}
export function coinURL(code){return COIN_CODES.includes(code)?GOLD_ORIGIN+code:null;}
export function validateCoin(raw,code,now=Date.now()){
 if(!COIN_CODES.includes(code)||!raw||raw.symbol!==code||(raw.currency!==undefined&&raw.currency!=='USD')||!positive(raw.price)||typeof raw.updatedAt!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(raw.updatedAt))return null;
 const at=Date.parse(raw.updatedAt);
 return Number.isFinite(now)&&Number.isFinite(at)&&at>0&&at<=now&&now-at<COIN_AGE?{price:raw.price,at}:null;
}
export async function readJson(url,fetcher,historyRows=null,now=Date.now()){
 if(url!==FX_URL&&!COIN_CODES.some(c=>coinURL(c)===url)&&(!url||url!==fxHistoryURL(historyRows,now)))return null;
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
// Group only quotes with identical source dates/timestamps; never imply missing rows are current.
export function referenceTimeText(codes,rows,fx,lang,now){
 const groups=new Map(),maxAge=fx?5*DAY:COIN_AGE;
 for(const code of codes){const q=rows[code];if(!q||!positive(q.price)||!Number.isFinite(q.at)||q.at>now||now-q.at>=maxAge)continue;
  const key=fx?q.date:q.at;if(fx&&dateOnly(key,now)!==q.at)continue;
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(code);}
 if(!groups.size)return '—';
 return [...groups].map(([key,group])=>((fx&&group.length===codes.length)?'':group.join('/')+' ')+(fx?key:new Date(key).toLocaleString(lang))).join(' · ');
}
const COPY={
 en:{daily:'Daily reference · vs previous published date',price:'Public USD reference',fxTime:'FX date',coinTime:'Crypto updated',missing:'Reference unavailable or expired',loading:'Loading public reference…',cached:'Saved reference included',pending:'Other assets and changes not connected',comparisonMissing:'Comparison unavailable',comparisonLoading:'Loading comparison…'},
 zh:{daily:'每日参考汇率 · 对比上一公布日期',price:'美元公开参考价',fxTime:'汇率日期',coinTime:'加密货币更新',missing:'参考报价不可用或已过期',loading:'正在获取公开参考报价…',cached:'含缓存参考价',pending:'其他资产及涨跌幅尚未接入',comparisonMissing:'历史涨跌幅暂不可用',comparisonLoading:'正在获取历史比较…'},
 my:{daily:'နေ့စဉ် ရည်ညွှန်းငွေလဲနှုန်း · ယခင် ထုတ်ပြန်ရက်နှင့် နှိုင်းယှဉ်',price:'USD ရည်ညွှန်းဈေး',fxTime:'ငွေလဲနှုန်း ရက်စွဲ',coinTime:'ခရစ်ပတို အပ်ဒိတ်ချိန်',missing:'ရည်ညွှန်းဈေး မရရှိနိုင်ပါ သို့မဟုတ် သက်တမ်းကုန်နေပါသည်',loading:'အများသုံး ရည်ညွှန်းဈေး ရယူနေပါသည်…',cached:'သိမ်းဆည်းထားသော ရည်ညွှန်းဈေး ပါဝင်သည်',pending:'အခြားပိုင်ဆိုင်မှုများနှင့် ပြောင်းလဲမှု မချိတ်ဆက်ရသေးပါ',comparisonMissing:'ယခင်နှုန်းနှင့် နှိုင်းယှဉ်ချက် မရရှိပါ',comparisonLoading:'ယခင်နှုန်းနှင့် နှိုင်းယှဉ်နေပါသည်…'}
};
function mount(kind){
 const fx=kind==='fx',card=document.getElementById('landing-market-'+kind);if(!card)return;
 const codes=fx?FX_CODES:COIN_CODES,status=card.querySelector('[data-lm-reference-status]');
 const summary=document.querySelector('[data-lm-source-time="'+kind+'"]');
 if(!status)return;
 const entries=codes.map(code=>({code,price:card.querySelector('[data-lm-quote="'+code+'"]'),legacyDate:card.querySelector('[data-lm-reference-time="'+code+'"]'),change:fx?card.querySelector('[data-lm-fx-change="'+code+'"]'):null}));
 if(entries.some(e=>!e.price||(!summary&&!e.legacyDate)))return;
 let rows=Object.create(null),history=[],visible=false,busy=false,next=0,saved=false,hydrated=false,fetchedAt=0,historyAttemptAt=null;
 const interval=fx?FX_INTERVAL:COIN_INTERVAL,key='mmhvault.landing.public.reference.v2112.'+kind;
 const fetcher=(...args)=>fetch(...args);
 function validRow(row,now){return row&&positive(row.price)&&Number.isFinite(row.at)&&row.at<=now&&now-row.at<(fx?5*DAY:COIN_AGE);}
 function paint(){
  const now=Date.now(),lang=document.documentElement.lang||'en',l=lang.startsWith('zh')?'zh':lang.startsWith('my')?'my':'en',t=COPY[l];
  const fmt=new Intl.NumberFormat(lang,{minimumFractionDigits:fx?3:2,maximumFractionDigits:fx?6:2});let count=0;
  const changes=fx?fxDailyChanges(history,rows,now):{},changeFmt=new Intl.NumberFormat(lang,{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'});
  for(const e of entries){
   const row=rows[e.code],q=validRow(row,now)?row:null;if(q)count++;
   e.price.textContent=q?fmt.format(q.price):'—';
   if(e.legacyDate)e.legacyDate.textContent=q?(fx?q.date:new Date(q.at).toLocaleString(lang)):'—';
   if(e.change){const c=q?changes[e.code]:null,rounded=c?Math.round(c.percent*100)/100:0;e.change.textContent=c?changeFmt.format(rounded/100):'—';e.change.dataset.lmChangeState=c?(rounded>0?'up':rounded<0?'down':'flat'):'missing';e.change.title=c?c.previousDate+' → '+c.date:'';}

  }
  if(summary){const time=referenceTimeText(codes,rows,fx,lang,now);summary.textContent=(fx?t.fxTime:t.coinTime)+': '+time;summary.dataset.lmTimeState=time==='—'?'missing':'valid';}
  status.textContent=(count?(saved?t.cached+' · ':'')+(fx?t.daily:t.price):busy?t.loading:t.missing)+(fx?(count&&Object.keys(changes).length<count?' · '+(busy?t.comparisonLoading:t.comparisonMissing):''):' · '+t.pending);
 }
 function restore(now){
  try{const packet=JSON.parse(sessionStorage.getItem(key)||'null');
   if(!packet||!Number.isFinite(packet.fetchedAt)||packet.fetchedAt>now||packet.fetchedAt<0)return false;
   const restored=fx?validateFx(packet.raw,now):Object.fromEntries(codes.map(c=>[c,validateCoin(packet.raw?.[c],c,now)]).filter(([,q])=>q));
   if(!Object.keys(restored).length)return false;
   rows=restored;fetchedAt=packet.fetchedAt;if(fx){history=fxHistoryPairs(fxDailyChanges(packet.history,rows,now));historyAttemptAt=Number.isFinite(packet.historyAttemptAt)&&packet.historyAttemptAt>=0&&packet.historyAttemptAt<=now?packet.historyAttemptAt:(Array.isArray(packet.history)?packet.fetchedAt:null);}saved=true;next=fetchedAt+interval;return true;
  }catch(_){return false;}
 }
 function persist(){
  if(!Object.keys(rows).length)return;
  const safe=fx?Object.entries(rows).map(([quote,q])=>({base:'USD',quote,rate:q.price,date:q.date})):Object.fromEntries(Object.entries(rows).map(([code,q])=>[code,{symbol:code,currency:'USD',price:q.price,updatedAt:new Date(q.at).toISOString()}]));
  try{sessionStorage.setItem(key,JSON.stringify({fetchedAt,raw:safe,...(fx?{history,historyAttemptAt}:{})}));}catch(_){}
 }
 function historyDue(now){
  return fx&&!!fxHistoryURL(rows,now)&&Object.keys(fxDailyChanges(history,rows,now)).length<Object.values(rows).filter(q=>validRow(q,now)).length&&(historyAttemptAt===null||now-historyAttemptAt>=FX_INTERVAL);
 }
 async function refresh(){
  paint();if(!visible||document.hidden||busy)return;
  const now=Date.now();if(!hydrated){hydrated=true;restore(now);paint();}
  const latestDue=now>=next;
  if(!latestDue&&!historyDue(now))return;
  busy=true;paint();
  try{
   if(latestDue){
    fetchedAt=now;next=now+interval;
    let valid;
    if(fx){valid=validateFx(await readJson(FX_URL,fetcher));}
    else{valid=Object.create(null);
     for(const code of codes){if(document.hidden||!visible)break;const response=await readJson(coinURL(code),fetcher);const q=validateCoin(response,code);if(q)valid[code]=q;}
    }
    const merged=mergeReferenceRows(codes,rows,valid,Date.now(),fx?5*DAY:COIN_AGE);
    rows=merged.rows;saved=merged.retained;
   }
   if(fx){
    const at=Date.now(),existing=fxDailyChanges(history,rows,at);
    history=fxHistoryPairs(existing);
    if(visible&&!document.hidden&&historyDue(at)){
     // An old packet may contain valid quotes but no comparisons. Repair independently
     // of latest refresh, and record the attempt before network I/O to bound reloads.
     const url=fxHistoryURL(rows,at);
     historyAttemptAt=at;persist();paint();
     const raw=await readJson(url,fetcher,rows,at);
     history=fxHistoryPairs({...existing,...fxDailyChanges(raw,rows,Date.now())});
    }
   }
   persist();
  }finally{busy=false;paint();}
 }
 new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 if('IntersectionObserver' in window)new IntersectionObserver(es=>{visible=es.some(e=>e.isIntersecting);if(visible)void refresh();}).observe(card);
 else{visible=true;void refresh();}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});
 setInterval(()=>{if(visible&&!document.hidden)void refresh();else paint();},COIN_INTERVAL);
 paint();
}
if(typeof document!=='undefined'){mount('fx');if(document.getElementById('landing-market-crypto')?.getAttribute('data-lm-reference-source')!=='coinlore-v2')mount('crypto');}
