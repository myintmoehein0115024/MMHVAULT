// Offline UI projection: direct MMK quotes only, never substitute reference rates.
// No network, DOM mounting, storage or live configuration.
const ranges={'24H':86400000,'7D':604800000,'30D':2592000000};
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const pair=q=>positive(q?.buy)&&positive(q?.sell)&&q.sell>=q.buy;
const isoTime=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(s)?Date.parse(s):NaN;
export function projectCurrencyView(payload,{code,base='MMK',range='30D',now=Date.now()}={}){
 const empty={code,base,range,quote:null,history:[],canChart:false,firstAt:null,lastAt:null,status:'unavailable'};
 if(base!=='MMK'||typeof code!=='string'||! /^[A-Z]{3}$/.test(code)||code==='MMK'||!Object.hasOwn(ranges,range)||!Number.isSafeInteger(now)||now<=0)return empty;
 const asOf=isoTime(payload?.asOf);
 if(payload?.version!==1||payload.code!==code||payload.base!=='MMK'||!Number.isFinite(asOf)||asOf>now)return empty;
 const q=payload.quote,at=isoTime(q?.recordedAt);
 const delta=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
 const quote=pair(q)&&typeof q.stale==='boolean'&&Number.isFinite(at)&&at<=asOf?{buy:q.buy,sell:q.sell,buyChange:delta(q.buyChange),sellChange:delta(q.sellChange),at,stale:q.stale||now-at>=7200000,source:'setlive'}:null;
 const h=payload.history,from=now-ranges[range];
 let rows=[];
 // Server/client clocks may differ; re-check every timestamp against client window.
 if(h?.series==='fx:'+code+':MMK'&&h.source==='setlive'&&h.range===range&&Array.isArray(h.points)&&h.points.length<=372){
  const accepted=[];
  let valid=true,previous=0;
  for(const p of h.points){
   if(p?.series!==h.series||p.source!==h.source||!pair(p)||!Number.isSafeInteger(p.at)||p.at<=previous||p.at>now||p.at>asOf){valid=false;break}
   previous=p.at;
   if(p.at>=from)accepted.push({at:p.at,buy:p.buy,sell:p.sell});
  }
  if(valid)rows=accepted;
 }
 return {...empty,quote,history:rows,canChart:rows.length>=2,firstAt:rows[0]?.at??null,lastAt:rows.at(-1)?.at??null,status:quote?(quote.stale?'stale':'available'):rows.length?'history-only':'unavailable'};
}
