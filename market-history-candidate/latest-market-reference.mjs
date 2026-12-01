// Latest informational references only. No archive, runtime binding, or provider requests.
const FUEL_CODES=new Set(['ron92','ron95','diesel','premium-diesel']);
const GOLD_CODES=new Set(['16peye','15peye','new16peye','new15peye']);
const decimal=(v,positive=false)=>{
 if(typeof v!=='number'&&!(typeof v==='string'&&/^-?\d+(?:\.\d+)?$/.test(v)))return null;
 const n=Number(v);return Number.isFinite(n)&&(!positive||n>0)?n:null;
};
const time=(v,now)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=now?new Date(v).toISOString():null;
function item(row,kind,unit,currency,type,asOf,now,region=null){
 const s=row?.series,q=row?.quote,at=time(q?.recorded_at,now);
 if(s?.kind!==kind||s.unit!==unit||s.quote_currency!==currency||s.quote_type!==type||!at||Date.parse(at)>Date.parse(asOf)||typeof row.stale!=='boolean'||(region!==null?s.region?.code!==region:s.region!==null))return null;
 const common={source:'SetLive',referenceOnly:true,unit,currency,recordedAt:at,stale:row.stale||now-Date.parse(at)>=7200000};
 if(type==='two_way'){
  const buy=decimal(q.buy,true),sell=decimal(q.sell,true);
  return buy!==null&&sell!==null&&buy<=sell?{...common,buy,sell,buyChange:decimal(q.buy_change),sellChange:decimal(q.sell_change)}:null;
 }
 const rate=decimal(q.rate,true);
 return rate===null?null:{...common,rate,change:decimal(q.change)};
}
function list(rows,valid,project,limit){
 if(!Array.isArray(rows)||rows.length>limit)return null;
 const out=Object.create(null),seen=new Set();
 for(const row of rows){
  const code=typeof row?.series?.code==='string'?row.series.code.toLowerCase():'';
  if(!valid(code))continue;
  if(seen.has(code)){delete out[code];continue}
  seen.add(code);const q=project(row);if(q)out[code]=q;
 }
 return out;
}
export function normalizeLatestMarketReferences(payload,{now=Date.now(),region='yangon'}={}){
 if(!Number.isSafeInteger(now)||now<=0||region!=='yangon'||payload?.result!==1)return null;
 const data=payload.data,asOf=time(data?.as_of,now);
 if(!asOf)return null;
 const currencies=list(data.currencies,c=>/^[a-z]{3}$/.test(c)&&c!=='mmk',row=>item(row,'currency','unit','MMK','two_way',asOf,now),300);
 const gold=list(data.gold,c=>GOLD_CODES.has(c),row=>item(row,'myanmar_gold','kyattha','MMK','two_way',asOf,now),16);
 const fuel=data.petrol?.region?.code===region?list(data.petrol.items,c=>FUEL_CODES.has(c),row=>item(row,'petrol','litre','MMK','single',asOf,now,region),16):null;
 const world=data.world_gold?.series?.code==='xau'?item(data.world_gold,'world_gold','troy_ounce','USD','single',asOf,now):null;
 if(!currencies||!gold||!fuel)return null;
 if(!Object.keys(currencies).length&&!Object.keys(gold).length&&!Object.keys(fuel).length&&!world)return null;
 return {version:1,source:'SetLive',referenceOnly:true,asOf,fetchedAt:new Date(now).toISOString(),currencies,gold,worldGold:world,fuel:{region,quotes:fuel}};
}
// One diagnostic result only, without retaining quotes, raw bodies or secrets.
export function summarizeLatestMarketReferences(snapshot){
 if(!snapshot||snapshot.referenceOnly!==true)return {status:'invalid'};
 return {status:'validated',currencyCount:Object.keys(snapshot.currencies).length,goldCount:Object.keys(snapshot.gold).length,fuelCount:Object.keys(snapshot.fuel.quotes).length,worldGoldAvailable:!!snapshot.worldGold,region:snapshot.fuel.region,asOf:snapshot.asOf};
}
