// Offline parser candidate for public informational reference only; no network or production import.
const assets=Object.freeze({BTC:['90','bitcoin'],ETH:['80','ethereum'],BNB:['2710','binance-coin'],SOL:['48543','solana'],XRP:['58','ripple'],DOGE:['2','dogecoin']});
// Accept only bounded base-10 strings, including scientific notation. Reject overflow and nonzero underflow.
function decimal(v){
 if(typeof v!=='string'||v.length===0||v.length>64)return NaN;
 const m=/^(-?(?:0|[1-9]\d*)(?:\.\d+)?)(?:[eE]([+-]?\d{1,3}))?$/.exec(v);
 if(!m||m[0]!==v)return NaN;
 const exponent=m[2]===undefined?0:Number(m[2]);
 if(Math.abs(exponent)>324)return NaN;
 const n=Number(v);
 if(!Number.isFinite(n)||(n===0&&/[1-9]/.test(m[1])))return NaN;
 return n;
}
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function validatePublicReference(raw,now){
 const rows=Object.create(null);
 if(!Number.isFinite(now)||!record(raw)||!record(raw.data)||!record(raw.meta))return rows;
 const {meta,data}=raw;
 if(!Array.isArray(meta.vs)||meta.vs.length!==1||meta.vs[0]!=='USD'||!Array.isArray(meta.not_found)||!meta.not_found.every(v=>typeof v==='string'))return rows;
 const stamp=meta.synced_at;
 if(typeof stamp!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(stamp))return rows;
 const at=Date.parse(stamp);
 if(!Number.isFinite(at)||new Date(at).toISOString()!==stamp.replace('Z','.000Z')||at>now||now-at>=900000||Object.keys(data).length>6)return rows;
 for(const [symbol,[id,slug]] of Object.entries(assets)){
  if(meta.not_found.some(x=>[id,slug,symbol].includes(x)))continue;
  const item=data[slug];
  if(!Object.hasOwn(data,slug)||!record(item)||item.id!==id||item.symbol!==symbol||item.nameid!==slug||!record(item.prices)||!Object.hasOwn(item.prices,'USD'))continue;
  const price=decimal(item.prices.USD);
  if(!Number.isFinite(price)||price<=0||price>=1e12)continue;
  const change=decimal(item.percent_change_24h);
  rows[symbol]={price,at,change:Number.isFinite(change)&&change>=-100&&Math.abs(change)<=1e9?change:null,source:'CoinLore'};
 }
 return rows;
}

const labels=Object.freeze({
 en:{locale:'en-US',source:'Data provided by CoinLore',period:'24h reference change',missing:'Reference unavailable or expired',partial:'Some references unavailable',ready:'Public USD reference',time:'Source snapshot'},
 zh:{locale:'zh-CN',source:'数据来源：CoinLore',period:'24小时参考变动',missing:'参考报价不可用或已过期',partial:'部分参考报价不可用',ready:'美元公开参考价',time:'行情快照'},
 my:{locale:'my-MM',source:'အချက်အလက်ရင်းမြစ် — CoinLore',period:'၂၄ နာရီ ရည်ညွှန်းပြောင်းလဲမှု',missing:'ရည်ညွှန်းဈေး မရရှိပါ သို့မဟုတ် သက်တမ်းကုန်ပါသည်',partial:'ရည်ညွှန်းဈေးအချို့ မရရှိပါ',ready:'USD ရည်ညွှန်းဈေး',time:'အချက်အလက် အပ်ဒိတ်ချိန်'}
});
function supportedLabel(lang){
 const key=typeof lang==='string'?lang.toLowerCase().split('-')[0]:'en';
 return Object.hasOwn(labels,key)?labels[key]:labels.en;
}
function isCurrent(row,now){
 return record(row)&&row.source==='CoinLore'&&Number.isFinite(row.price)&&row.price>0&&row.price<1e12&&Number.isFinite(now)&&Number.isFinite(row.at)&&row.at>0&&row.at<=now&&now-row.at<900000;
}
// Presentation only. No network, DOM, storage, financial action or production import.
// Keep price/change/source paired; never backfill a missing change from another provider.
export function referenceDisplay(rows,lang,now){
 const t=supportedLabel(lang);
 const standard=new Intl.NumberFormat(t.locale,{minimumFractionDigits:2,maximumFractionDigits:2});
 const small=new Intl.NumberFormat(t.locale,{minimumFractionDigits:2,maximumFractionDigits:8});
 const pct=new Intl.NumberFormat(t.locale,{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'});
 let count=0;const times=new Set();
 const entries=Object.keys(assets).map(symbol=>{
  const row=record(rows)&&Object.hasOwn(rows,symbol)?rows[symbol]:null;
  if(!isCurrent(row,now))return {symbol,price:'—',change:'—',state:'missing',source:null,at:null};
  count++;times.add(row.at);
  const value=row.price<0.00000001?'< '+small.format(0.00000001):(row.price<1?small:standard).format(row.price);
  const validChange=Number.isFinite(row.change)&&row.change>=-100&&Math.abs(row.change)<=1e9;
  const rounded=validChange?Math.sign(row.change)*Math.round((Math.abs(row.change)+Number.EPSILON)*100)/100:null;
  return {symbol,price:value,change:validChange?pct.format(rounded/100):'—',state:!validChange?'missing':rounded>0?'up':rounded<0?'down':'flat',source:row.source,at:row.at};
 });
 return {currency:'USD',source:count?t.source:null,period:t.period,status:count===0?t.missing:count===entries.length?t.ready:t.partial,snapshot:times.size===1?[...times][0]:null,timeLabel:t.time,entries};
}
