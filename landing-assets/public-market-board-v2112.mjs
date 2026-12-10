// Shared delivery URL: keep null until the exact independent HTTPS endpoint is approved.
// Never derive this URL from user input, query strings or local storage.
export const BOARD_DISPLAY_ENDPOINT_V2112=null;
// Landing-only candidate. No provider traffic, user data, auth, or secret keys.
// The shared endpoint must be separately authorized and operational before release.
// Normalizers consume supplied public responses; they do not fetch anything.
export const FX=Object.freeze(['THB','CNY','SGD','JPY','MYR','EUR','GBP']);
export const COINS=Object.freeze(['BTC','ETH','BNB','SOL','XRP','DOGE']);
export const MAX_AGE=Object.freeze({fx:10800000,crypto:900000,gold:900000});
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<1e12;
const change=v=>typeof v==='number'&&Number.isFinite(v)&&v>=-100&&v<1e6?v:null;
const fresh=(at,now,age)=>Number.isSafeInteger(at)&&at>0&&at<=now&&now-at<age;
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
export function normalizeFx(raw,now){
 // Require actual timestamp (seconds), not a date or fabricated fetch timestamp.
 if(raw?.base!=='USD'||!Number.isSafeInteger(raw.timestamp)||!fresh(raw.timestamp*1000,now,MAX_AGE.fx)||!raw.rates)return null;
 if(FX.some(c=>!positive(raw.rates[c])))return null;
 return {source:'ExchangeRate.fun',at:raw.timestamp*1000,quotes:Object.fromEntries(FX.map(c=>[c,raw.rates[c]]))};
}
export function normalizeCrypto(raw,now){
 if(!fresh(raw?.updated,now,MAX_AGE.crypto)||!Array.isArray(raw.data)||raw.data.length>50)return null;
 const quotes={};
 for(const c of COINS){
  const rows=raw.data.filter(r=>r?.symbol===c);
  if(rows.length!==1||!positive(rows[0].price_usd)||rows[0].wrapped!==false||rows[0].stablecoin!==false)return null;
  quotes[c]={price:rows[0].price_usd,change24h:change(rows[0].change_24h)};
 }
 return {source:'CoinXview',at:raw.updated,quotes};
}
export function normalizeGold(raw,now){
 if(raw?.symbol!=='XAU'||!positive(raw.price)||typeof raw.updatedAt!=='string'||!/(?:Z|\+00:00)$/.test(raw.updatedAt))return null;
 const at=Date.parse(raw.updatedAt);
 return fresh(at,now,MAX_AGE.gold)?{source:'Gold API',at,price:raw.price}:null;
}
export function validateBoard(raw,now){
 if(!Number.isSafeInteger(now)||!exact(raw,['version','fx','crypto','gold'])||raw.version!==1)return null;
 const f=raw.fx,c=raw.crypto,g=raw.gold;
 const fx=exact(f,['source','at','quotes'])&&f.source==='ExchangeRate.fun'&&fresh(f.at,now,MAX_AGE.fx)&&exact(f.quotes,FX)&&FX.every(k=>positive(f.quotes[k]))?{source:f.source,at:f.at,quotes:{...f.quotes}}:null;
 const crypto=exact(c,['source','at','quotes'])&&c.source==='CoinXview'&&fresh(c.at,now,MAX_AGE.crypto)&&exact(c.quotes,COINS)&&COINS.every(k=>exact(c.quotes[k],['price','change24h'])&&positive(c.quotes[k].price)&&(c.quotes[k].change24h===null||change(c.quotes[k].change24h)!==null))?{source:c.source,at:c.at,quotes:Object.fromEntries(COINS.map(k=>[k,{...c.quotes[k]}]))}:null;
 const gold=exact(g,['source','at','price'])&&g.source==='Gold API'&&fresh(g.at,now,MAX_AGE.gold)&&positive(g.price)?{...g}:null;
 return {version:1,fx,crypto,gold};
}
export function mergeBoard(previous,next,now){
 const a=validateBoard(previous,now),b=validateBoard(next,now);
 return {version:1,...Object.fromEntries(['fx','crypto','gold'].map(k=>[k,b?.[k]&&(!a?.[k]||b[k].at>=a[k].at)?b[k]:a?.[k]??null]))};
}
export function goldWeights(price){return positive(price)?[price/31.1034768,price,price*16.329325/31.1034768]:[null,null,null]}

// Client-only reconciliation. Null or invalid sections in a valid envelope
// withdraw that section. Preserve a high-water timestamp even when hidden.
// A malformed envelope is not an authoritative withdrawal.
export function createBoardDisplayState(){
 let board={version:1,fx:null,crypto:null,gold:null};
 const high={fx:-Infinity,crypto:-Infinity,gold:-Infinity};
 function snapshot(now){return validateBoard(board,now)}
 function withdraw(){board={version:1,fx:null,crypto:null,gold:null}}
 function update(raw,now){
  const incoming=validateBoard(raw,now);
  if(!incoming)return false;
  const current=snapshot(now);
  for(const k of ['fx','crypto','gold']){
   const q=incoming[k],p=current?.[k]??null;
   if(!q){board[k]=null;continue}
   if(q.at>high[k]){high[k]=q.at;board[k]=q;continue}
   // Equal timestamps may retain an already visible quote, not replace it
   // or resurrect a withdrawn/expired quote.
   board[k]=p;
  }
  return true;
 }
 return Object.freeze({snapshot,update,withdraw});
}
// Explicit denial/unavailability from the fixed board endpoint: fail closed.
export const isBoardWithdrawalStatus=status=>[401,403,404,410,503].includes(status);
