import {createM004NativeDispatch} from '../js/mmhvault-m004-native-dispatch.mjs';
export async function runNativeDispatchChecks(){
 const owner='00000000-0000-4000-8000-000000000001',sessionId='00000000-0000-4000-8000-000000000002',op='00000000-0000-4000-8000-000000000003',recordId='9007199254740993',hash='a'.repeat(64);
 const intent={ids:{type:'expense',transaction:'expense',category:'dining'},canonical:{type:'Expense',group:'Expense',category:'Dining'},path:[{id:'breakfast',name:'Breakfast'}]};
 const fixture=(fault='')=>{
  let committed={state:null,rows:[]},txs=0,calls=0,insertArgs=null,authCalls=0;
  const config={owner,config:{m003:'untouched'},subcategories_m004:null,stamp:'2026-12-10 00:00:00+00'};
  const scope=()=>({authorized:fault!=='denied',aal:'aal2',owner,sessionId,epoch:1});
  const ports={
   authorize:async()=>({...scope(),...(fault==='session-change'&&++authCalls>2?{epoch:2}:{})}),
   prepare:async()=>({row:{tx_date:'2026-12-10',type:'Expense',category:'Dining',from_account:'Cash',from_amount:fault==='numeric-number'?1.25:'1234567890.123456',to_account:null,to_amount:'0',note:null},intent,nestedRevision:'0',requestBinding:hash}),
   transaction:async run=>{const num=++txs,d=JSON.parse(JSON.stringify(committed));const tx={query:async(sql,args)=>{
    if(sql.startsWith('SELECT user_id'))return [{...config,config:fault==='config-change'&&num===2?{m003:'changed'}:config.config}];
    if(sql.includes('.reserve(')){if(!d.state)d.state='reserved';return [{state:d.state}]}
    if(sql.includes('.claim(')){if(d.state!=='reserved')return [{claimed:false}];d.state='claiming';return [{claimed:true}]}
    if(sql.includes('FROM m004_ledger_receipt_candidate.operations'))return [{owner,operation_id:op,request_binding:hash,expected_config_stamp:config.stamp,expected_nested_revision:'0',intent,state:d.state,revision:'2',record_id:null}];
    if(sql.startsWith('INSERT INTO public.transactions')){calls++;insertArgs=args;d.rows.push(recordId);return [{record_id:fault==='rounded-id'?9007199254740992:recordId}]}
    if(sql.includes('.record_ledger(')){if(fault==='record-failure')throw Error('rollback');d.state='ledger-confirmed';return [{record_id:recordId}]}
    throw Error('Unexpected SQL');
   }};const v=await run(tx);committed=d;if(fault==='claim-response-lost'&&num===1||fault==='commit-response-lost'&&num===2)throw Error('unknown result');return v},
   verifyCommitted:async()=>({...scope(),verified:fault!=='readback-failure',operationId:op,recordId})
  };
  return {ports,state:()=>committed.state,rows:()=>committed.rows.length,calls:()=>calls,txs:()=>txs,args:()=>insertArgs,make:()=>createM004NativeDispatch({enabled:true,ports})};
 };
 const checks=[],check=(name,ok)=>checks.push({name,ok:!!ok});
 let f=fixture(),r=await createM004NativeDispatch({ports:f.ports}).save(op);check('default closed',r.status==='closed'&&f.txs()===0);
 r=await f.make().save('bad');check('invalid operation no transaction',r.status==='invalid-operation'&&f.txs()===0);
 f=fixture();r=await f.make().save(op);check('confirmed two transaction stages and exact text id',r.status==='ledger-confirmed-association-pending'&&r.recordId===recordId&&f.rows()===1&&f.txs()===2);
 check('native numeric text and exact column parameter mapping preserved',f.args().length===9&&f.args()[5]==='1234567890.123456'&&f.args()[6]===null&&f.args()[7]==='0');
 r=await f.make().save(op);check('fresh instance cannot dispatch completed operation',r.status==='review-required'&&f.calls()===1);
 for(const fault of ['denied','numeric-number','config-change','session-change','claim-response-lost']){
  f=fixture(fault);r=await f.make().save(op);check(fault+' blocks ledger dispatch',r.status==='review-required'&&f.calls()===0&&f.rows()===0);
 }
 for(const fault of ['rounded-id','record-failure']){
  f=fixture(fault);r=await f.make().save(op);check(fault+' rolls back ledger and receipt',r.status==='review-required'&&f.rows()===0&&f.state()==='claiming'&&f.calls()===1);
  r=await f.make().save(op);check(fault+' cannot retry claimed operation',r.status==='review-required'&&f.calls()===1);
 }
 for(const fault of ['commit-response-lost','readback-failure']){
  f=fixture(fault);r=await f.make().save(op);check(fault+' leaves committed ledger but no success claim',r.status==='review-required'&&f.rows()===1&&f.state()==='ledger-confirmed'&&!r.repeatLedger);
  r=await f.make().save(op);check(fault+' no duplicate after restart',r.status==='review-required'&&f.calls()===1);
 }
 return {total:checks.length,passed:checks.filter(x=>x.ok).length,checks};
}
