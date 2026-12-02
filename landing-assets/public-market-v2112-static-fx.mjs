// Offline reference export only. No scheduler, filesystem writes, provider calls or credentials.
// A static daily FX file can serve both clients without a Cloudflare route.
// Never represent this fallback as a live gold feed or include member-specific rates.
import {normalizeEcb,validateSnapshot,FX_CODES} from './public-market-v2112.mjs';
export const STATIC_FX_PATH='/landing-assets/public-market-reference.json';
const MAX=16384;
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function readStaticFx(raw,now){
 if(!exact(raw,['version','fetchedAt','fx','gold'])||raw.gold!==null||!exact(raw.fx,['source','date','base','quotes'])||!exact(raw.fx.quotes,FX_CODES))return null;
 const valid=validateSnapshot(raw,now);return valid?.fx?valid:null;
}
export function exportStaticFx(xml,now,previous=null){
 if(!Number.isSafeInteger(now)||now<=0)throw Error('invalid clock');
 // Validate the prior file at its original timestamp so an expired but authentic file
 // can be replaced after a holiday/outage, without accepting future or malformed state.
 const old=previous===null?null:(Number.isSafeInteger(previous?.fetchedAt)&&previous.fetchedAt<=now?readStaticFx(previous,previous.fetchedAt):null);
 if(previous!==null&&!old)throw Error('invalid previous snapshot; explicit review required');
 const fx=normalizeEcb(xml,now);
 if(!fx)throw Error('invalid or expired ECB reference');
 if(old&&(fx.date<old.fx.date||now<old.fetchedAt))throw Error('snapshot regression');
 if(old&&fx.date===old.fx.date&&FX_CODES.every(k=>old.fx.quotes[k]===fx.quotes[k]))return {changed:false,snapshot:old,text:JSON.stringify(old)+'\n'};
 const snapshot=readStaticFx({version:1,fetchedAt:now,fx,gold:null},now);
 if(!snapshot)throw Error('invalid export');
 const text=JSON.stringify(snapshot)+'\n';if(text.length>MAX)throw Error('export too large');
 return {changed:true,snapshot,text};
}
export function parseStaticFx(text,now){
 if(typeof text!=='string'||text.length>MAX)return null;
 try{return readStaticFx(JSON.parse(text),now)}catch{return null}
}

// Shared pure reader for both public clients; never merges into account/manual FX state.
// Prefer the newest source date; a valid primary wins over a static file on equal dates.
export function mergePublicReference(previous,primary,fallback,now){
 const old=validateSnapshot(previous,now),live=validateSnapshot(primary,now),file=readStaticFx(fallback,now);
 let fx=null,gold=null;
 for(const candidate of [old,file,live]){
  if(candidate?.fx&&(!fx||candidate.fx.date>fx.date||(candidate.fx.date===fx.date&&candidate.fetchedAt>=fx.fetchedAt)))fx={...candidate.fx,fetchedAt:candidate.fetchedAt};
  if(candidate?.gold&&(!gold||candidate.gold.at>=gold.at))gold=candidate.gold;
 }
 if(live?.fx&&fx&&live.fx.date===fx.date&&(!old?.fx||old.fx.date!==fx.date||live.fetchedAt>=old.fetchedAt))fx={...live.fx,fetchedAt:live.fetchedAt};
 const latest=Math.max(0,...[old,live,file].filter(Boolean).map(x=>x.fetchedAt));
 if(!latest)return null;
 const publicFx=fx?{source:fx.source,date:fx.date,base:fx.base,quotes:fx.quotes}:null;
 return validateSnapshot({version:1,fetchedAt:latest,fx:publicFx,gold},now);
}
