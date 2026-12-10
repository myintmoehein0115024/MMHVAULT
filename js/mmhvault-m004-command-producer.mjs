/* M004 R1 command-correlated producer/recovery candidate. Server-only, unmounted.
 * SQL fixture a906630 passed 13 groups. No real driver or authentication here.
 * Trusted ports are mandatory; default disabled. Do not mount alongside V2.
 * claimOriginal must atomically consume a durable per-command attempt BEFORE
 * resolving, with no retry, never refresh the original mark, and enforce
 * current owner/session and command authorization. A crash may leave the
 * command review-required; absence of a receipt never authorizes a replay.
 * loadOriginal reads the immutable authorized command (including expected mark
 * and keyed binding) for the current owner; it must not reconstruct from UI.
 * prepareOriginal independently applies original native validation and derives
 * the keyed binding from the same immutable request, exact config and intent.
 * readTransaction MUST be a true read-only transaction. transaction resolves
 * only after confirmed COMMIT. Neither may implicitly retry.
 * The underlying fixture is closed. This adapter alone is not a trusted port.
 */
import {validateM004IssuedPreparation} from './mmhvault-m004-ordinal-dispatch.mjs';
const max=9223372036854775807n;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const mark=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,18})$/.test(x)&&BigInt(x)<max;
const seq=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=max;
const binding=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const valid=s=>s?.authorized===true&&s.aal==='aal2'&&uuid(s.owner)&&uuid(s.sessionId)&&Number.isSafeInteger(s.epoch)&&s.epoch>=0;
const snap=s=>({authorized:true,aal:'aal2',owner:s.owner,sessionId:s.sessionId,epoch:s.epoch});
const same=(a,b)=>valid(a)&&valid(b)&&a.owner===b.owner&&a.sessionId===b.sessionId&&a.epoch===b.epoch;
const copy=x=>JSON.parse(JSON.stringify(x));
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const states=Object.freeze({admitted:'0',issued:'1',claiming:'2','ledger-confirmed':'3','association-confirmed':'4'});
const result=(status,extra={})=>Object.freeze({status,...extra,repeatProducer:false,repeatLedger:false});
const sql=Object.freeze({
 config:'SELECT user_id::text AS owner, config, config::text AS exact_config, subcategories_m004, subcategories_m004::text AS exact_nested, updated_at::text AS stamp FROM public.personal_configuration WHERE user_id=$1::uuid FOR UPDATE',
 produce:'SELECT admission_ordinal,admission_id::text AS admission_id FROM m004_admission_window_qa.produce($1::uuid,$2::uuid,$3::bigint,$4::text,$5::text,$6::bigint,$7::jsonb)',
 read:'SELECT owner,command_id::text AS command_id,admission_ordinal,admission_id::text AS admission_id,issued_seq,operation_id::text AS operation_id,state,revision FROM m004_admission_window_qa.read_command($1::uuid,$2::uuid,$3::bigint,$4::text)'
});
function one(rows){if(!Array.isArray(rows)||rows.length!==1||!rows[0])throw Error('Unexpected rows');return rows[0]}
function original(x,s,id){
 if(!x||x.owner!==s.owner||x.commandId!==id||!mark(x.expectedMark)||!binding(x.requestBinding)||typeof x.configStamp!=='string'||!x.configStamp.length||x.configStamp.length>64||typeof x.nestedRevision!=='string'||!x.intent)throw Error('Original command unavailable');
 return copy({owner:x.owner,commandId:id,expectedMark:x.expectedMark,requestBinding:x.requestBinding,configStamp:x.configStamp,nestedRevision:x.nestedRevision,intent:x.intent});
}
function project(x,c){
 if(!x||x.owner!==c.owner||x.command_id!==c.commandId||!seq(x.admission_ordinal)||BigInt(x.admission_ordinal)!==BigInt(c.expectedMark)+1n||!uuid(x.admission_id)||!Object.hasOwn(states,x.state)||states[x.state]!==x.revision)throw Error('Receipt mismatch');
 if(x.state==='admitted'?(x.issued_seq!==null||x.operation_id!==null):(!seq(x.issued_seq)||!uuid(x.operation_id)))throw Error('Operation mismatch');
 return Object.freeze({commandId:c.commandId,admissionId:x.admission_id,admissionOrdinal:x.admission_ordinal,state:x.state,...(x.state==='admitted'?{}:{operationId:x.operation_id,issuedSeq:x.issued_seq})});
}
export function createM004CommandProducer({enabled=false,ports}={}){
 if(enabled!==true)return Object.freeze({produce:async()=>result('closed'),recover:async()=>result('closed')});
 if(!ports||!['scope','authorize','loadOriginal','claimOriginal','prepareOriginal','transaction','readTransaction'].every(k=>typeof ports[k]==='function'))throw Error('Trusted command ports required');
 let busy=false;
 async function auth(tx,s){const v=await ports.authorize(tx);if(!same(s,v))throw Error('Session changed')}
 async function current(s){if(!same(s,await ports.scope()))throw Error('Session changed')}
 async function read(s,id,expected){
  const r=await ports.readTransaction(async tx=>{
   await auth(tx,s);
   const c=original(await ports.loadOriginal(tx,{...s,commandId:id}),s,id);
   if(expected&&!equal(c,expected))throw Error('Original changed');
   const rows=await tx.query(sql.read,[c.owner,id,c.expectedMark,c.requestBinding]);
   if(!Array.isArray(rows)||rows.length>1)throw Error('Ambiguous receipt');
   await auth(tx,s);
   return rows.length?project(rows[0],c):null;
  });
  await current(s);
  return r;
 }
 async function run(id,write){
  if(!uuid(id))return result('invalid-command');
  if(busy)return result('busy');
  busy=true;
  try{
   const v=await ports.scope();if(!valid(v))throw Error('Unauthorized');const s=snap(v);
   if(!write){const p=await read(s,id);return p?result('original-command-found',p):result('review-required')}
   // Claim must durably commit independent of the subsequent SQL transaction.
   // No command creation or new mark is performed by this adapter.
   const claim=await ports.claimOriginal({...s,commandId:id});
   if(claim?.claimed!==true)return result('review-required');
   const c=original(claim,s,id);
   await current(s);
   const key=await ports.transaction(async tx=>{
    await auth(tx,s);
    const config=one(await tx.query(sql.config,[s.owner]));
    const stored=original(await ports.loadOriginal(tx,{...s,commandId:id}),s,id);
    if(!equal(c,stored)||config.stamp!==c.configStamp)throw Error('Source changed');
    const p=validateM004IssuedPreparation(await ports.prepareOriginal(tx,{...s,command:copy(c),config:copy(config)}),s.owner,config);
    if(p.requestBinding!==c.requestBinding||p.nestedRevision!==c.nestedRevision||!equal(p.intent,c.intent))throw Error('Prepared command mismatch');
    await auth(tx,s);
    const k=one(await tx.query(sql.produce,[s.owner,id,c.expectedMark,c.requestBinding,c.configStamp,c.nestedRevision,JSON.stringify(c.intent)]));
    if(!uuid(k.admission_id)||!seq(k.admission_ordinal)||BigInt(k.admission_ordinal)!==BigInt(c.expectedMark)+1n)throw Error('Invalid key');
    await auth(tx,s);return {admissionId:k.admission_id,admissionOrdinal:k.admission_ordinal};
   });
   const p=await read(s,id,c);
   if(!p||p.admissionId!==key.admissionId||p.admissionOrdinal!==key.admissionOrdinal)return result('review-required');
   return result('original-command-found',p);
  }catch{return result('review-required')}finally{busy=false}
 }
 return Object.freeze({produce:id=>run(id,true),recover:id=>run(id,false)});
}
