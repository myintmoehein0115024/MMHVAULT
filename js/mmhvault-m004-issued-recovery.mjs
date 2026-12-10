/* S2B owner-scoped cross-device recovery projection; read-only, default closed.
 * Unmounted. All ports are trusted server adapters, not client authorization.
 * No save, insert, patch, retry, local storage, or financial payload access. */
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const issuedSeqValid=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const bigint=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const revision=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(x)&&BigInt(x)<=9007199254740991n;
const validText=(x,max)=>typeof x==='string'&&x.length>0&&x.length<=max&&x.trim()===x&&!/[\u0000-\u001f\u007f]/.test(x);
const sameScope=(a,b)=>a?.authorized===true&&b?.authorized===true&&a.aal==='aal2'&&b.aal==='aal2'&&uuid(a.owner)&&a.owner===b.owner&&uuid(a.sessionId)&&a.sessionId===b.sessionId&&Number.isSafeInteger(a.epoch)&&a.epoch>=0&&a.epoch===b.epoch;
const stateMap=Object.freeze({issued:'1',claiming:'2','ledger-confirmed':'3','association-confirmed':'4'});
function rowValid(x){
 if(!x||!uuid(x.operation_id)||!issuedSeqValid(x.issued_seq)||!Object.hasOwn(stateMap,x.state)||stateMap[x.state]!==x.revision)return false;
 if(['issued','claiming'].includes(x.state)?x.record_id!==null:!bigint(x.record_id))return false;
 if(!revision(x.expected_nested_revision)||!validText(x.expected_config_stamp,64))return false;
 const i=x.intent;
 return !!i&&Object.keys(i).sort().join()==='canonical,ids,path'&&i.ids&&Object.keys(i.ids).sort().join()==='category,transaction,type'&&['type','transaction','category'].every(k=>validText(i.ids[k],180))&&i.canonical&&Object.keys(i.canonical).sort().join()==='category,group,type'&&['Income','Expense','Transfer'].includes(i.canonical.type)&&validText(i.canonical.group,100)&&validText(i.canonical.category,100)&&Array.isArray(i.path)&&i.path.length<=64&&new Set(i.path.map(n=>n?.id)).size===i.path.length&&i.path.every(n=>n&&Object.keys(n).sort().join()==='id,name'&&typeof n.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(n.id)&&validText(n.name,100));
}
const outcome=(status,items=[],next=null)=>({status,items,next,repeatLedger:false});
export function createM004IssuedRecovery({enabled=false,ports}={}){
 if(enabled!==true)return Object.freeze({discover:async()=>outcome('closed')});
 if(!ports||!['scope','readPending','verifyLedger'].every(k=>typeof ports[k]==='function'))throw Error('Reviewed adapters required');
 let running=false;
 return Object.freeze({async discover({after=null}={}){
  if(running)return outcome('busy');
  if(after!==null&&!issuedSeqValid(after))return outcome('invalid-cursor');
  running=true;
  try{
   const s=await ports.scope();if(!sameScope(s,s))return outcome('closed');
   const initial=Object.freeze({authorized:true,aal:'aal2',owner:s.owner,sessionId:s.sessionId,epoch:s.epoch});
   const fresh=async()=>sameScope(initial,await ports.scope());
   const rows=await ports.readPending(Object.freeze({after,limit:20}));
   if(!await fresh())return outcome('session-changed');
   if(!Array.isArray(rows)||rows.length>20)return outcome('unverified');
   // Require the actual stored owner on every row. The port must never
   // synthesize owner from requested scope. Validate the whole page before
   // any ledger verification; never disclose partial mixed-owner results.
   let previous=after;const items=[],seen=new Set();
   for(const x of rows){
    if(!rowValid(x)||x.owner!==initial.owner||x.state==='association-confirmed'||(previous!==null&&BigInt(x.issued_seq)<=BigInt(previous))||seen.has(x.operation_id))return outcome('unverified');
    seen.add(x.operation_id);
    previous=x.issued_seq;
   }
   // Snapshot only after whole-page validation, so async proof reads cannot
   // accidentally observe a mutated adapter result.
   const page=JSON.parse(JSON.stringify(rows));
   for(const x of page){
    if(x.state!=='ledger-confirmed'){
     items.push(Object.freeze({operationId:x.operation_id,issuedSeq:x.issued_seq,status:x.state==='issued'?'issued-review':'outcome-unknown',repeatLedger:false}));continue;
    }
    // Adapter verifies exact operation binding, owner, record and immutable
    // path/canonical values against the independently read authoritative row.
    // This is NOT a generic fetch of a client-chosen record ID.
    const v=await ports.verifyLedger(Object.freeze({operationId:x.operation_id,issuedSeq:x.issued_seq,recordId:x.record_id,expectedIntent:JSON.parse(JSON.stringify(x.intent))}));
    if(!await fresh())return outcome('session-changed');
    if(v?.verified!==true||!sameScope(initial,v)||v.operationId!==x.operation_id||v.issuedSeq!==x.issued_seq||v.recordId!==x.record_id){
     items.push(Object.freeze({operationId:x.operation_id,issuedSeq:x.issued_seq,status:'ledger-review-required',repeatLedger:false}));continue;
    }
    items.push(Object.freeze({operationId:x.operation_id,issuedSeq:x.issued_seq,recordId:x.record_id,status:'association-pending',repeatLedger:false}));
   }
   if(!await fresh())return outcome('session-changed');
   return outcome('read-only',items,page.length===20?previous:null);
  }catch{return outcome('unverified')}finally{running=false}
 }});
}
