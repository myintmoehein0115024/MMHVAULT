import {createM004ReceiptRecovery} from '../js/mmhvault-m004-durable-receipt-recovery.mjs';
export async function runDurableReceiptChecks(){
 const owner='00000000-0000-4000-8000-000000000001',sid='00000000-0000-4000-8000-000000000002',op='00000000-0000-4000-8000-000000000003';
 const id='9007199254740993',intent={ids:{type:'expense',transaction:'expense',category:'dining'},canonical:{type:'Expense',group:'Expense',category:'Dining'},path:[{id:'breakfast',name:'Breakfast'}]};
 const row=(state='ledger-confirmed',more={})=>({operation_id:op,state,revision:state==='reserved'?'1':state==='claiming'?'2':'3',record_id:state==='ledger-confirmed'?id:null,intent,expected_config_stamp:'2026-12-10T00:00:00Z',expected_nested_revision:'4',...more});
 const f=(rows=[row()],fault='')=>{
  let calls=0,scopes=0,reads=0;const p={scope:async()=>({authorized:fault!=='denied',aal:fault==='aal1'?'aal1':'aal2',owner,sessionId:sid,epoch:fault==='switch'&&++scopes>2?2:1}),readPending:async()=>{reads++;return rows},verifyLedger:async x=>{calls++;return {verified:fault!=='unverified',owner:fault==='wrong-owner'?sid:owner,operationId:x.operationId,recordId:x.recordId}}};
  return {p,calls:()=>calls,reads:()=>reads,run:()=>createM004ReceiptRecovery({enabled:true,ports:p}).discover()};
 };
 const checks=[],add=(name,ok)=>checks.push({name,ok:!!ok});
 let t=f(),r=await createM004ReceiptRecovery({ports:t.p}).discover();add('default closed',r.status==='closed'&&t.reads()===0);
 t=f();r=await t.run();add('new device discovers exact large ledger ID',r.status==='read-only'&&r.items[0].recordId===id&&r.items[0].status==='association-pending'&&!r.repeatLedger);
 r=await t.run();add('second fresh controller only reads',r.status==='read-only'&&t.calls()===2);
 for(const state of ['reserved','claiming']){t=f([row(state)]);r=await t.run();add(state+' never dispatches',r.items[0]?.status===(state==='reserved'?'reserved-review':'outcome-unknown')&&t.calls()===0&&!r.repeatLedger)}
 for(const fault of ['denied','aal1']){t=f([row()],fault);r=await t.run();add(fault+' cannot read',r.status==='closed'&&t.reads()===0)}
 t=f([row()],'switch');r=await t.run();add('same owner new session epoch discards results',r.status==='session-changed'&&r.items.length===0);
 for(const fault of ['unverified','wrong-owner']){t=f([row()],fault);r=await t.run();add(fault+' no confirmed ledger result',r.items[0]?.status==='ledger-review-required'&&!('recordId'in r.items[0]))}
 for(const bad of [row('ledger-confirmed',{record_id:9007199254740992}),row('ledger-confirmed',{record_id:'9223372036854775808'}),row('ledger-confirmed',{revision:'2'})]){t=f([bad]);r=await t.run();add('malformed receipt rejected '+checks.length,r.status==='unverified'&&t.calls()===0)}
 t=f([row(),row()]);r=await t.run();add('duplicate operation/page cursor rejected',r.status==='unverified'&&r.items.length===0);
 t=f([]);r=await t.run();add('empty list not a rollback proof',r.status==='read-only'&&r.items.length===0&&!r.repeatLedger);
 return {total:checks.length,passed:checks.filter(x=>x.ok).length,checks};
}
