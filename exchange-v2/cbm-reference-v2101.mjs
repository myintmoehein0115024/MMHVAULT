// Isolated official reference data adapter, not a live feed or buy/sell source.
// Unit basis verified against CBM reference table dated 2026-08-10.
// No network, persistence, application integration or account access.
const DAY=86400000;
const SINGLE='USD RUB KWD INR BND EUR ZAR NPR CNY CHF KES THB PKR EGP BDT SAR SGD LKR NZD CZK PHP HKD BRL RSD MYR CAD GBP SEK NOK ILS DKK AUD'.split(' ');
const HUNDRED='LAK IDR KHR JPY KRW VND'.split(' ');
const units=Object.freeze(Object.fromEntries([...SINGLE.map(c=>[c,1]),...HUNDRED.map(c=>[c,100])]));
function price(v){
 if(typeof v!=='number'&&!(typeof v==='string'&&/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v)))return null;
 const n=Number(typeof v==='string'?v.replaceAll(',',''):v);
 return Number.isFinite(n)&&n>0&&n<1e12?n:null;
}
export function normalizeCbmReference(payload,now=Date.now()){
 if(!Number.isSafeInteger(now)||now<=0||payload?.info!=='Central Bank of Myanmar'||!payload.rates||typeof payload.rates!=='object'||Array.isArray(payload.rates))return null;
 const stamp=payload.timestamp;
 if(typeof stamp!=='number'&&!(typeof stamp==='string'&&/^\d{10}$/.test(stamp)))return null;
 const time=Number(stamp)*1000;
 if(!Number.isSafeInteger(time)||time<=0||time>now||now-time>4*DAY||Object.keys(payload.rates).length>100)return null;
 const rates=Object.create(null);
 for(const [code,value] of Object.entries(payload.rates)){
  if(!Object.hasOwn(units,code))continue;
  const p=price(value);if(p===null)continue;
  rates[code]=p/units[code];
 }
 if(!Object.hasOwn(rates,'USD'))return null;
 rates.MMK=1;
 return Object.freeze({source:'CBM',kind:'official-reference',base:'MMK',asOf:new Date(time).toISOString(),rates:Object.freeze(rates)});
}
export function cbmReferencePair(snapshot,base,code){
 if(snapshot?.source!=='CBM'||snapshot.kind!=='official-reference'||snapshot.base!=='MMK'||base===code||![base,code].every(c=>typeof c==='string'&&/^[A-Z]{3}$/.test(c)&&Object.hasOwn(snapshot.rates||{},c)))return null;
 const a=snapshot.rates[base],b=snapshot.rates[code];
 if(typeof a!=='number'||typeof b!=='number'||!Number.isFinite(a)||!Number.isFinite(b)||a<=0||b<=0)return null;
 const rate=b/a;
 return Number.isFinite(rate)&&rate>0?Object.freeze({source:'CBM',kind:'official-reference',base,code,rate,asOf:snapshot.asOf}):null;
}
