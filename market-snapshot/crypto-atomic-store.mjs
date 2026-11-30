// Adapter for an isolated SQLite-backed Durable Object storage binding.
// No resource creation, routing, upstream calls or production configuration.
const KEYS=new Set(['crypto-budget-v1','crypto-public-snapshot-v1']);
const READ_KEYS=new Set(['crypto-read-budget-v1']);
export function createAtomicQuoteStore(storage){return createScopedStore(storage,KEYS)}
export function createAtomicReadStore(storage){return createScopedStore(storage,READ_KEYS)}
function createScopedStore(storage,keys){
 if(typeof storage?.transaction!=='function')throw new TypeError('atomic storage required');
 return Object.freeze({
  transaction(fn){
   if(typeof fn!=='function')throw new TypeError('transaction callback required');
   return storage.transaction(async txn=>{
    if(typeof txn?.get!=='function'||typeof txn?.put!=='function')throw new TypeError('transaction storage required');
    let active=true;
    const check=key=>{if(!active||!keys.has(key))throw new Error('invalid storage access')};
    try{
     return await fn(Object.freeze({
      get:async key=>{check(key);return txn.get(key)},
      put:async(key,value)=>{
       check(key);
       const json=JSON.stringify(value);
       if(typeof json!=='string'||new TextEncoder().encode(json).length>65536)throw new Error('invalid storage value');
       await txn.put(key,JSON.parse(json));
      }
     }));
    }finally{active=false}
   });
  }
 });
}
