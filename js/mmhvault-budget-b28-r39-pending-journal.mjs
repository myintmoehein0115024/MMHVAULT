/* B28 R39: atomic, owner-keyed pending operation journal. No financial rows or auth tokens.
 * IndexedDB transactions serialize competing tabs. No memory/localStorage fallback.
 * Caller must supply a current authenticated scope; storage failures are fail-closed.
 * Browser storage is not a guaranteed backup; eviction and private mode remain limits.
 */
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid=x=>typeof x==='string'&&UUID.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const fields=['version','owner','month','currency','operationId','kind','nextToken','categoryRevision','rowHash'];
export function validateBudgetPendingMarkerB28(owner,value){
 if(!uuid(owner)||!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==fields.length||!fields.every(k=>Object.hasOwn(value,k))||![1,2].includes(value.version)||value.version===2&&!['create','edit'].includes(value.kind)||value.owner!==owner||!/^\d{4}-(0[1-9]|1[0-2])$/.test(value.month)||!(/^[A-Z]{3}$/.test(value.currency))||!uuid(value.operationId)||!uuid(value.nextToken)||value.operationId===value.nextToken||!['create','edit','convert','currency'].includes(value.kind)||!Number.isSafeInteger(value.categoryRevision)||value.categoryRevision<1||typeof value.rowHash!=='string'||!(/^[0-9a-f]{64}$/.test(value.rowHash)))throw new Error('invalid budget journal marker');
 return Object.fromEntries(fields.map(k=>[k,value[k]]));
}
export function createBudgetPendingJournalB28({indexedDB:factory,scope,namespace='mmhvault-budget-b28-v1'}={}){
 const STORE='pending';let opening=null,db=null,closed=false;
 const permitted=owner=>{try{const s=scope();return !closed&&uuid(owner)&&s?.ready===true&&s.owner===owner}catch{return false}};
 function check(owner){if(!permitted(owner))throw new Error('budget journal scope unavailable')}
 function open(){
  if(closed||!factory||typeof factory.open!=='function'||typeof namespace!=='string'||!(/^mmhvault-budget-b28-v1(?:-[a-z0-9-]{1,40})?$/.test(namespace)))return Promise.reject(new Error('budget journal unavailable'));
  if(db)return Promise.resolve(db);if(opening)return opening;
  opening=new Promise((resolve,reject)=>{
   const req=factory.open(namespace,1);let settled=false;
   const fail=()=>{if(!settled){settled=true;reject(new Error('budget journal open failed'))}};
   req.onupgradeneeded=()=>{try{if(req.oldVersion!==undefined&&req.oldVersion!==0)throw Error('unexpected schema');const d=req.result;if(!d.objectStoreNames.contains(STORE))d.createObjectStore(STORE,{keyPath:'owner'});}catch{try{req.transaction.abort()}catch{}fail()}};
   req.onblocked=fail;req.onerror=fail;
   req.onsuccess=()=>{const d=req.result;if(settled||closed){d.close();fail();return}if(!d.objectStoreNames.contains(STORE)){d.close();fail();return}db=d;db.onversionchange=()=>{d.close();if(db===d)db=null;opening=null};settled=true;resolve(d)};
  }).finally(()=>{opening=null});
  return opening;
 }
 async function run(owner,mode,action){
  check(owner);const d=await open();check(owner);
  return new Promise((resolve,reject)=>{
   let tx,answer,failed=false;
   try{tx=d.transaction(STORE,mode)}catch{reject(new Error('budget journal transaction failed'));return}
   const abort=()=>{failed=true;try{tx.abort()}catch{}};
   tx.onabort=()=>reject(new Error('budget journal transaction aborted'));
   tx.onerror=()=>{failed=true};
   tx.oncomplete=()=>{if(failed||!permitted(owner))reject(new Error('budget journal scope changed'));else resolve(answer)};
   try{
    const store=tx.objectStore(STORE);if(store.keyPath!=='owner'){abort();return}
    const req=store.get(owner);
    req.onsuccess=()=>{try{check(owner);const value=req.result===undefined?null:validateBudgetPendingMarkerB28(owner,req.result);action(store,value,v=>{answer=v},abort)}catch{abort()}};
    req.onerror=abort;
   }catch{abort()}
  });
 }
 return Object.freeze({
  read(owner){return run(owner,'readonly',(_s,v,done)=>done(v))},
  putIfAbsent(owner,marker){check(owner);const value=validateBudgetPendingMarkerB28(owner,marker);return run(owner,'readwrite',(store,existing,done,abort)=>{if(existing){done(false);return}const req=store.add(value);req.onsuccess=()=>done(true);req.onerror=abort})},
  removeIfMatch(owner,operationId){check(owner);if(!uuid(operationId))return Promise.reject(new Error('invalid operation'));return run(owner,'readwrite',(store,v,done,abort)=>{if(!v||v.operationId!==operationId){done(false);return}const req=store.delete(owner);req.onsuccess=()=>done(true);req.onerror=abort})},
  close(){closed=true;if(db){db.close();db=null}}
 });
}
