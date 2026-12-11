// Landing-only candidate. No member data, credentials or APP changes.
// Provider documents free commercial use, but upstream rights and actual response
// must be reviewed before enabling a production request.
export const SOURCE='https://api.exchangerate.fun/latest?base=USD';
export const CODES=Object.freeze(['THB','CNY','SGD','JPY','MYR','EUR','GBP']);
export const DAY=86400000;
export function validateFx(raw,now=Date.now()){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.base!=='USD'||typeof raw.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw.date)||!Number.isFinite(now))return null;
 const day=Date.parse(raw.date+'T00:00:00Z');
 if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==raw.date||day>now||now-day>=2*DAY)return null;
 if(!raw.rates||typeof raw.rates!=='object'||Array.isArray(raw.rates)||raw.rates.USD!==1)return null;
 const rates=Object.create(null);
 for(const code of CODES){
  const price=Object.hasOwn(raw.rates,code)?raw.rates[code]:null;
  if(typeof price==='number'&&Number.isFinite(price)&&price>0&&price<1e9)rates[code]=price;
 }
 if(!Object.keys(rates).length)return null;
 return Object.freeze({base:'USD',date:raw.date,rates:Object.freeze(rates)});
}
// Date-only provider field: never invent hour/minute or price change.
export function projectFx(snapshot){
 return CODES.map(code=>({code,price:snapshot?.rates[code]??null,date:snapshot?.date??null,change:null}));
}
