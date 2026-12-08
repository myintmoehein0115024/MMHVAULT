/* Candidate IndexedDB adapter. No access on import or while disabled. No fallback to localStorage; browser durability and concurrent transaction behavior require real browser validation. */
export function createM004RecoveryStore({enabled=false,indexedDB}={}){
 if(!enabled)return Object.freeze({enabled:false,atomic:async()=>{throw Error("Closed")},close(){}});
 if(!indexedDB||typeof indexedDB.open!=="function")throw Error("IndexedDB required");
 const validKey=k=>typeof k==="string"&&/^m004:[a-z0-9]{20}:[0-9a-f-]{36}:[0-9a-f-]{36}$/.test(k);
 let opening=null,db=null,closed=false;
 function open(){
  if(closed)return Promise.reject(Error("Closed"));
  if(db)return Promise.resolve(db);
  if(opening)return opening;
  opening=new Promise((resolve,reject)=>{
   let request;try{request=indexedDB.open("mmhvault-m004-preview-recovery-v1",1)}catch(e){reject(e);return}
   let blocked=false;
   request.onupgradeneeded=()=>{
    if(closed||blocked){request.transaction.abort();return}
    const d=request.result;if(!d.objectStoreNames.contains("journals"))d.createObjectStore("journals");
   };
   request.onblocked=()=>{blocked=true;reject(Error("Journal upgrade blocked"))};
   request.onerror=()=>reject(Error("Journal open failed"));
   request.onsuccess=()=>{
    const d=request.result;if(closed||blocked){d.close();reject(Error("Closed or blocked"));return}
    db=d;d.onversionchange=()=>{d.close();if(db===d)db=null;closed=true};
    resolve(d);
   };
  }).finally(()=>{opening=null});
  return opening;
 }
 return Object.freeze({
  enabled:true,
  close:()=>{closed=true;db?.close();db=null},
  atomic:async(key,fn)=>{
   if(!validKey(key)||typeof fn!=="function")throw Error("Invalid journal request");
   const d=await open();if(closed)throw Error("Closed");
   return new Promise((resolve,reject)=>{
    let tx;try{tx=d.transaction("journals","readwrite",{durability:"strict"})}catch(e){reject(e);return}
    let result,prepared=false;const fail=()=>{try{tx.abort()}catch{}};
    tx.oncomplete=()=>{if(prepared)resolve(result);else reject(Error("Incomplete journal transaction"))};
    tx.onabort=()=>reject(Error("Journal aborted"));tx.onerror=()=>{/* default abort; do not suppress */};
    try{
     const store=tx.objectStore("journals"),req=store.get(key);
     req.onsuccess=()=>{
      try{
       const out=fn(req.result);
       if(!out||typeof out!=="object"||!Object.prototype.hasOwnProperty.call(out,"value")||!Object.prototype.hasOwnProperty.call(out,"result"))throw Error("Invalid synchronous journal callback");
       // Only journal data; enforce at storage boundary, not just the caller.
       const x=out.value,fields=(a,k)=>a&&typeof a==="object"&&!Array.isArray(a)&&Object.keys(a).length===k.length&&k.every(y=>Object.prototype.hasOwnProperty.call(a,y));
       const rev=r=>typeof r==="string"&&/^(0|[1-9]\d{0,15})$/.test(r)&&Number.isSafeInteger(Number(r));
       const id=r=>typeof r==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(r);
       if(!fields(x,["version","floor","pending"])||x.version!==1||!rev(x.floor)||!(x.pending===null||(fields(x.pending,["operationId","expectedRevision"])&&id(x.pending.operationId)&&rev(x.pending.expectedRevision)&&Number(x.pending.expectedRevision)<Number.MAX_SAFE_INTEGER)))throw Error("Unexpected journal data");
       result=out.result;store.put(x,key);prepared=true;
      }catch{fail()}
     };
    }catch{fail()}
   });
  }
 });
}
