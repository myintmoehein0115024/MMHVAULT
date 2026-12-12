// Isolated response-contract audit. No fetch, credentials, storage, DOM or production import.
// Accepts an already captured response envelope. Never returns provider prices, body or headers.
import {validatePublicReference} from './public-crypto-reference-candidate.mjs';
const symbols=Object.freeze(['BTC','ETH','BNB','SOL','XRP','DOGE']);
const limit=65536;
const site='https://mmhvault.com';
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function auditReferenceEnvelope(input,now){
 const result={statusOK:false,jsonTypeOK:false,corsHeaderOK:false,sizeOK:false,parsed:false,validAssets:0,complete:false,changesAvailable:0,pass:false};
 if(!object(input)||!Number.isFinite(now))return result;
 result.statusOK=input.status===200&&input.redirected===false;
 result.jsonTypeOK=typeof input.contentType==='string'&&/^application\/json(?:\s*;[^\r\n]*)?$/i.test(input.contentType);
 result.corsHeaderOK=input.allowOrigin==='*'||input.allowOrigin===site;
 if(typeof input.body!=='string'||input.body.length>limit)return result;
 result.sizeOK=new TextEncoder().encode(input.body).byteLength<=limit;
 if(!result.statusOK||!result.jsonTypeOK||!result.sizeOK)return result;
 let parsed;try{parsed=JSON.parse(input.body);result.parsed=true;}catch{return result;}
 const rows=validatePublicReference(parsed,now);
 result.validAssets=symbols.filter(s=>Object.hasOwn(rows,s)).length;
 result.complete=result.validAssets===symbols.length;
 result.changesAvailable=symbols.filter(s=>Object.hasOwn(rows,s)&&Number.isFinite(rows[s].change)).length;
 result.pass=result.complete&&result.corsHeaderOK&&result.changesAvailable===symbols.length;
 return result;
}
