// Offline candidate: only verified informational market snapshots; no network/storage binding.
export const SLOT_MS=7200000, RETENTION_MS=31*86400000, MAX_POINTS=372;
const allowedSeries=/^(?:fx:[A-Z]{3}:MMK|gold:(?:16peye|15peye|new16peye|new15peye):MMK\/kyattha|gold:XAU:USD\/troy_ounce|crypto:[A-Z0-9]{2,12}:(?:USD|USDT)|fuel:(?:ron92|ron95|diesel):MMK\/litre|oil:(?:palm|soy|sun):MMK\/(?:litre|viss|kg))$/;
const goodNum=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const goodTime=v=>Number.isSafeInteger(v)&&v>0;
function validatePoint(p,now){
 if(!p||typeof p.series!=='string'||!allowedSeries.test(p.series)||typeof p.source!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(p.source)||!goodTime(p.at)||p.at>now||p.at<=now-RETENTION_MS)return null;
 const pair=p.series.startsWith('fx:')||p.series.startsWith('gold:')&&!p.series.startsWith('gold:XAU:');
 if(pair){if(!goodNum(p.buy)||!goodNum(p.sell)||p.sell<p.buy||p.price!==undefined)return null;return {series:p.series,source:p.source,at:p.at,buy:p.buy,sell:p.sell}}
 if(!goodNum(p.price)||p.buy!==undefined||p.sell!==undefined)return null;
 return {series:p.series,source:p.source,at:p.at,price:p.price};
}
const identical=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Keep independent source/unit series. Reject conflicting repeated timestamps; never interpolate.
export function recordHistory(previous,quote,now){
 if(!goodTime(now)||!Array.isArray(previous)||previous.length>MAX_POINTS)throw new TypeError('invalid history');
 const existing=previous.map(p=>validatePoint(p,Math.max(p?.at||0,now))).filter(Boolean).filter(p=>p.at<=now&&p.at>now-RETENTION_MS);
 if(existing.length&&existing.some(p=>p.series!==existing[0].series||p.source!==existing[0].source))throw new TypeError('mixed history');
 const sorted=existing.sort((a,b)=>a.at-b.at);
 if(sorted.some((p,i)=>i>0&&p.at<=sorted[i-1].at))throw new TypeError('invalid ordering');
 const next=quote?.stale===false?validatePoint(quote,now):null;
 if(!next||sorted.length&&(next.series!==sorted[0].series||next.source!==sorted[0].source))return {status:'rejected',points:sorted};
 const match=sorted.find(p=>p.at===next.at);
 if(match)return {status:identical(match,next)?'duplicate':'conflict',points:sorted};
 if(sorted.length&&next.at<sorted.at(-1).at)return {status:'older',points:sorted};
 const slot=Math.floor(next.at/SLOT_MS);
 if(sorted.length&&Math.floor(sorted.at(-1).at/SLOT_MS)===slot)return {status:'slot-full',points:sorted};
 return {status:'recorded',points:[...sorted,next].slice(-MAX_POINTS)};
}
export function selectHistory(points,range,now){
 if(!goodTime(now)||!Array.isArray(points)||points.length>MAX_POINTS||!Object.hasOwn({ '24H':1,'7D':7,'30D':30 },range))throw new TypeError('invalid history range');
 const days={'24H':1,'7D':7,'30D':30}[range],from=now-days*86400000;
 const rows=points.map(p=>validatePoint(p,now)).filter(Boolean).filter(p=>p.at>=from);
 if(rows.some((p,i)=>i>0&&(p.series!==rows[0].series||p.source!==rows[0].source||p.at<=rows[i-1].at)))throw new TypeError('invalid series');
 return {range,from,to:now,firstAt:rows[0]?.at??null,lastAt:rows.at(-1)?.at??null,points:rows,canChart:rows.length>=2};
}
