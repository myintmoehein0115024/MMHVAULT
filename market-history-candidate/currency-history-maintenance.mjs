// Offline maintenance contract. Only isolated market history keys are in scope.
// Runtime must supply a bounded transactional prefix-list and atomic put/delete.
import {RETENTION_MS,MAX_POINTS} from './history-core.mjs';
const PREFIX='market-fx-history-v1:fx:';
export async function pruneCurrencyHistory({store,now=Date.now(),allowMaintenance=false}){
 if(allowMaintenance!==true)return {status:'disabled',removed:0};
 if(!Number.isSafeInteger(now)||now<=0)throw new TypeError('invalid clock');
 return store.transaction(async tx=>{
  const entries=await tx.list({prefix:PREFIX,limit:301});
  if(!(entries instanceof Map)||entries.size>300)throw new Error('history key limit');
  let removed=0;
  for(const [key,points] of entries){
   const suffix=typeof key==='string'&&key.startsWith(PREFIX)?key.slice(PREFIX.length):'';
   if(!/^[A-Z]{3}:MMK$/.test(suffix)||suffix==='MMK:MMK'||!Array.isArray(points)||points.length>MAX_POINTS)throw new Error('invalid history key');
   const series='fx:'+suffix;
   if(points.some(p=>p?.series!==series||p.source!=='setlive'||!Number.isSafeInteger(p.at)||p.at<=0||p.at>now))throw new Error('invalid stored record');
   const kept=points.filter(p=>p.at>now-RETENTION_MS);
   if(kept.length===points.length)continue;
   removed+=points.length-kept.length;
   if(kept.length)await tx.put(key,kept);else await tx.delete(key);
  }
  return {status:'pruned',removed};
 });
}
