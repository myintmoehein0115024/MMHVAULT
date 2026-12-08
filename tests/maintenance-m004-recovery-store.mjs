import assert from 'node:assert/strict';
import {createM004RecoveryStore} from '../js/mmhvault-nested-recovery-store-m004.mjs';
async function test(make,assert){
 let n=0,opens=0,txs=0,commits=0,abortNext=false,putFailure=false,blocked=false,closeCount=0;
 const ok=(v,m)=>{assert(v,m);n++};
 const rows=new Map();
 const later=f=>Promise.resolve().then(f);
 const key="m004:abcdefghijklmnopqrst:00000000-0000-4000-8000-000000000401:00000000-0000-4000-8000-000000000101";
 const row={version:1,floor:"0",pending:null};
 const db={objectStoreNames:{contains:()=>true},close(){closeCount++},transaction(name,mode,opts){
  txs++;if(name!=="journals"||mode!=="readwrite"||opts.durability!=="strict")throw Error("transaction contract");
  let active=true,queued=null;
  const tx={abort(){if(!active)return;active=false;later(()=>tx.onabort?.())},objectStore(){return{
   get(k){const req={};later(()=>{if(!active)return;req.result=rows.get(k);req.onsuccess?.()});return req},
   put(value,k){if(putFailure)throw Error("put");queued=[k,JSON.parse(JSON.stringify(value))];later(()=>{if(!active)return;if(abortNext){abortNext=false;tx.abort();return}active=false;rows.set(...queued);commits++;tx.oncomplete?.()});return{}}
  }}};
  return tx;
 }};
 const idb={open(){opens++;const req={result:db};later(()=>{if(blocked){req.onblocked?.();return}req.onsuccess?.()});return req}};
 const off=make();let err=false;try{await off.atomic(key,()=>({value:row,result:1}))}catch{err=true}ok(err&&opens===0,"disabled no storage");
 const st=make({enabled:true,indexedDB:idb});
 err=false;try{await st.atomic("bad",()=>({value:row,result:1}))}catch{err=true}ok(err&&opens===0,"invalid key");
 ok(await st.atomic(key,raw=>({value:row,result:raw===undefined}))===true&&commits===1,"result after commit");
 ok(await st.atomic(key,raw=>({value:{...raw,floor:"1"},result:raw.floor}))==="0"&&rows.get(key).floor==="1","read and atomic update");
 abortNext=true;err=false;try{await st.atomic(key,raw=>({value:{...raw,floor:"2"},result:true}))}catch{err=true}ok(err&&rows.get(key).floor==="1","abort not success");
 putFailure=true;err=false;try{await st.atomic(key,raw=>({value:raw,result:true}))}catch{err=true}ok(err&&rows.get(key).floor==="1","write error");putFailure=false;
 err=false;try{await st.atomic(key,()=>Promise.resolve({value:row,result:true}))}catch{err=true}ok(err,"async callback rejected");
 err=false;try{await st.atomic(key,()=>({value:{...row,token:"not-allowed"},result:true}))}catch{err=true}ok(err&&!Object.hasOwn(rows.get(key),"token"),"extra field denied");
 ok(opens===1&&txs===6,"reuse connection");
 db.onversionchange();err=false;try{await st.atomic(key,()=>({value:row,result:true}))}catch{err=true}ok(err&&closeCount===1,"version change closes");
 blocked=true;const st2=make({enabled:true,indexedDB:idb});err=false;try{await st2.atomic(key,()=>({value:row,result:true}))}catch{err=true}ok(err,"blocked upgrade");
 return n;
}
console.log('PASS: '+await test(createM004RecoveryStore,(v,m)=>assert.ok(v,m))+' mock IndexedDB assertions');
