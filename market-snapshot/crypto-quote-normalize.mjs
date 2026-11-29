// Offline public reference quote validation; no network access.
export function normalizePublicQuotes(rows,now,allowedSymbols){
 if(!Array.isArray(rows)||rows.length>20000||!Number.isSafeInteger(now)||now<0||!(allowedSymbols instanceof Set)||allowedSymbols.size>100)return null;
 const seen=new Set(),duplicates=new Set(),quotes=[];
 const numeric=v=>typeof v==='number'?v:typeof v==='string'&&/^-?\d+(?:\.\d+)?$/.test(v)?Number(v):NaN;
 for(const row of rows){
  if(!row||typeof row.symbol!=='string'||!allowedSymbols.has(row.symbol)||! /^[A-Z0-9]{2,20}USDT$/.test(row.symbol)||row.symbol==='USDTUSDT')continue;
  if(seen.has(row.symbol)){duplicates.add(row.symbol);continue}
  seen.add(row.symbol);
  const price=numeric(row.lastPrice),change=numeric(row.priceChangePercent),at=row.closeTime;
  if(!Number.isFinite(price)||price<=0||!Number.isFinite(change)||change< -100||!Number.isSafeInteger(at)||at<0||at>now||now-at>900000||!Number.isSafeInteger(row.count)||row.count<=0)continue;
  quotes.push({symbol:row.symbol,unit:'USDT',price,change24h:change,at});
 }
 const valid=quotes.filter(q=>!duplicates.has(q.symbol));
 return valid.length?{asOf:Math.max(...valid.map(q=>q.at)),quotes:valid}:null;
}
