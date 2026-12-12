// Offline parser candidate for public informational reference only; no network or production import.
const assets=Object.freeze({BTC:['90','bitcoin'],ETH:['80','ethereum'],BNB:['2710','binance-coin'],SOL:['48543','solana'],XRP:['58','ripple'],DOGE:['2','dogecoin']});
const decimal=v=>typeof v==='string'&&v.length<=64&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v)?Number(v):NaN;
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
