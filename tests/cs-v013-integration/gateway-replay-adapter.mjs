// Isolated candidate: no network, credentials, schema writes or enabled service.
// The injected transport must make one independently committed, atomic consume
// request, without automatic retries, and return only the exact result contract.
export function createReplayAdmission({enabled=false,consumeCommitted,clock=Date.now}={}) {
 const ready=enabled===true&&typeof consumeCommitted==='function'&&typeof clock==='function';
 return async function consumeNonce(input) {
  if(!ready)return false;
  try {
   if(!input||Object.keys(input).sort().join(',')!=='expiresAt,nonce')return false;
   const {nonce,expiresAt}=input;
   const now=Math.floor(clock()/1000);
   if(typeof nonce!=='string'||!/^[0-9a-f]{32}$/.test(nonce)||!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(expiresAt)||expiresAt<now+2||expiresAt>now+19)return false;
   const result=await consumeCommitted({nonce,expiresAt});
   if(!result||Object.keys(result).sort().join(',')!=='consumed,expiresAt,nonce'||result.consumed!==true||result.nonce!==nonce||result.expiresAt!==expiresAt)return false;
   const after=Math.floor(clock()/1000);
   return Number.isSafeInteger(after)&&after>=now&&after<=expiresAt-2;
  }catch{return false;}
 };
}
