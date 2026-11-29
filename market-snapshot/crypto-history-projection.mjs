// Offline projection of approved, retained public quote snapshots. No storage or network.
const RANGES=Object.freeze({'24H':86400000,'7D':604800000,'30D':2592000000});
const INTERVAL=900000;
const MAX_SNAPSHOTS=2976;
export function projectQuoteHistory({snapshots,symbol,source,range,now,policy}={}){
 const span=RANGES[range];
 if(policy?.retentionAllowed!==true||policy?.publicationAllowed!==true||policy?.source!==source||typeof source!=='string'||!source.trim()||source.length>100||typeof symbol!=='string'||!/^[A-Z0-9]{2,20}USDT$/.test(symbol)||symbol==='USDTUSDT'||!Object.hasOwn(RANGES,range)||!Number.isSafeInteger(now)||now<span||!Array.isArray(snapshots)||snapshots.length>MAX_SNAPSHOTS)return null;
 const start=now-span,points=new Map(),conflicts=new Set();
 for(const s of snapshots){
  if(!s||s.version!==1||s.source!==source||!Number.isSafeInteger(s.asOf)||!Number.isSafeInteger(s.fetchedAt)||s.asOf<0||s.asOf>s.fetchedAt||s.fetchedAt>now||!Array.isArray(s.quotes)||s.quotes.length>100)continue;
  const matches=s.quotes.filter(q=>q?.symbol===symbol);
  if(matches.length!==1)continue;
  const q=matches[0];
  if(q.unit!=='USDT'||typeof q.price!=='number'||!Number.isFinite(q.price)||q.price<=0||q.price>=1e15||!Number.isSafeInteger(q.at)||q.at<start||q.at>s.asOf||s.fetchedAt-q.at>INTERVAL)continue;
  if(points.has(q.at)&&points.get(q.at)!==q.price)conflicts.add(q.at);
  else points.set(q.at,q.price);
 }
 const observations=[...points].filter(([t])=>!conflicts.has(t)).sort((a,b)=>a[0]-b[0]).map(([time,price])=>({time,price}));
 // Coverage matches existing UI guard: no claim of a full period from a tiny fragment.
 const covered=observations.length>=2&&observations[0].time<=start+span*.25&&observations.at(-1).time>=now-span*.25;
 return {symbol,source,unit:'USDT',range,start,end:now,covered,observations};
}
