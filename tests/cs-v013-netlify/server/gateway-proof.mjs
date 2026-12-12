// Isolated gateway proof candidate, no deployment or configured key.
// Sign only after a separately reviewed edge adapter establishes the true client IP.
// Verify only with an independently committed replay-admission store; no in-memory fallback.
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
const paths=new Set(['login','mfa','status','logout','threads','history','send','read'].map(x=>'/staff/api/'+x));
const keyOk=k=>Buffer.isBuffer(k)&&k.length===32;
const idOk=x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x);
const validIp=x=>typeof x==='string'&&x.length<=45&&isIP(x)>0&&!x.includes('%')&&!/^::ffff:/i.test(x);
const digest=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
function canonical(x){
 if(!x||!paths.has(x.path)||x.method!=='POST'||typeof x.origin!=='string'||!/^https:\/\/[a-z0-9.-]+$/.test(x.origin)||!validIp(x.ip)||!idOk(x.nonce)||!Number.isSafeInteger(x.time)||x.time<0||!hex(x.bodyHash)||!hex(x.cookieHash))throw Error('invalid_proof');
 return JSON.stringify(['mmh-staff-gateway-v1',x.origin,x.path,x.method,x.ip,x.nonce,x.time,x.bodyHash,x.cookieHash]);
}
function makeGatewayProof({key,origin,path,ip,nonce,time,body,cookie=''}){
 if(!keyOk(key)||!Buffer.isBuffer(body)||body.length>8192||typeof cookie!=='string'||Buffer.byteLength(cookie)>8192)throw Error('invalid_proof');
 const proof={origin,path,method:'POST',ip,nonce,time,bodyHash:digest(body),cookieHash:digest(cookie)};
 return {...proof,mac:createHmac('sha256',key).update(canonical(proof)).digest('hex')};
}
function createGatewayVerifier({enabled=false,approvedGateway=false,key,origin,consumeNonce,clock=Date.now}={}){
 const ready=enabled===true&&approvedGateway===true&&keyOk(key)&&typeof consumeNonce==='function'&&typeof clock==='function'&&typeof origin==='string';
 const deny=()=>({trusted:false});
 return async function verify({proof,path,body,cookie=''}={}){
  if(!ready||!proof||!Buffer.isBuffer(body)||body.length>8192||typeof cookie!=='string'||Buffer.byteLength(cookie)>8192)return deny();
  try{
   if(Object.keys(proof).sort().join(',')!=='bodyHash,cookieHash,ip,mac,method,nonce,origin,path,time'||proof.origin!==origin||proof.path!==path||!hex(proof.mac)||proof.bodyHash!==digest(body)||proof.cookieHash!==digest(cookie))return deny();
   const now=Math.floor(clock()/1000);
   if(!Number.isSafeInteger(now)||!Number.isSafeInteger(proof.time)||proof.time>now+2||proof.time<now-15)return deny();
   const expected=createHmac('sha256',key).update(canonical(proof)).digest();
   const supplied=Buffer.from(proof.mac,'hex');
   const match=timingSafeEqual(expected,supplied);expected.fill(0);supplied.fill(0);
   if(!match)return deny();
   // Store must atomically consume nonce and retain it through the full proof window.
   // No retry or authorization when the transaction outcome is uncertain.
   if(await consumeNonce({nonce:proof.nonce,expiresAt:proof.time+17})!==true)return deny();
   const after=Math.floor(clock()/1000);
   if(!Number.isSafeInteger(after)||after<now||after>proof.time+15)return deny();
   return {trusted:true,ipKey:proof.ip};
  }catch{return deny()}
 };
}
export {makeGatewayProof,createGatewayVerifier};
