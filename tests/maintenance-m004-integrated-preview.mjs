import assert from 'node:assert/strict';
import {createM004IntegratedPreview} from '../js/mmhvault-nested-integrated-preview-m004.mjs';
import * as hierarchy from '../js/mmhvault-v11-manage-hierarchy-model.mjs';
import * as persistence from '../js/mmhvault-nested-persistence-m004.mjs';
async function test(make,model,assert){
 const project="abcdefghijklmnopqrst",u="00000000-0000-4000-8000-000000000101",v="00000000-0000-4000-8000-000000000102",sid="00000000-0000-4000-8000-000000000201",sid2="00000000-0000-4000-8000-000000000202",runId="00000000-0000-4000-8000-000000000401";
 const op=i=>"00000000-0000-4000-8000-"+String(i).padStart(12,"0");
 const ids={type:"expense",transaction:"spend",category:"dining"};
 let scope={project,userId:u,sessionId:sid,aal:"aal2",isolatedPreview:true},n=0,calls=0,mutations=0,lost=false,corrupt=false,stale=false,abort=false,opens=0;
 const ok=(x,m)=>{assert(x,m);n++};
 const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
 const users=new Map(),rows=new Map();
 for(const user of [u,v]){
  const owner="synthetic-"+user,g=model.emptyHierarchy(owner);
  model.addType(g,owner,"Expense","Expense",()=>ids.type);model.addTransaction(g,owner,"Spending",ids.type,"Expense|Expense",()=>ids.transaction);model.addCategory(g,owner,"Dining",ids.transaction,()=>ids.category);
  users.set(user,{cfg:model.emptyNestedConfig(owner),graph:g,receipts:new Map()});
 }
 // Simulated PostgREST, but uses actual repository category and persistence models.
 const rpc=async(name,args)=>{
  calls++;const who=scope.userId,session=scope.sessionId,x=users.get(who),base={status:"ok",subject:who,session};
  if(name==="mmh_m004_preview_read_v1"){
   if(args.p_kind==="snapshot"){
    const cfg=clone(x.cfg);if(stale)cfg.revision=0;if(corrupt)cfg.roots=[{ids,tree:{owner:"wrong",nodes:[]}}];
    return {data:{...base,config:{...cfg,revision:String(cfg.revision)}}};
   }
   const r=x.receipts.get(args.p_operation);return {data:r?{...base,receipt:r}:{status:"not-found"}};
  }
  if(name!=="mmh_m004_preview_save_v1")throw Error("unexpected RPC");
  if(String(x.cfg.revision)!==args.p_revision)return {data:{status:"revision-conflict",revision:String(x.cfg.revision)}};
  try{x.cfg=model.changeNestedConfig(x.cfg,x.cfg.owner,x.graph,args.p_ids,args.p_action)}catch{return {data:{status:"invalid"}}}
  const r={operationId:args.p_operation,revision:String(x.cfg.revision),status:"committed"};x.receipts.set(args.p_operation,r);mutations++;
  if(lost){lost=false;throw Error("lost reply")}return {data:{...base,receipt:r}};
 };
 // Minimal event-driven IndexedDB fixture; production adapter is exact source.
 const later=f=>Promise.resolve().then(f);
 const makeDb=()=>({objectStoreNames:{contains:()=>true},close(){},transaction(){
  let active=true;
  const tx={abort(){if(active){active=false;later(()=>tx.onabort?.())}},objectStore(){return {
   get(k){const req={};later(()=>{if(active){req.result=clone(rows.get(k));req.onsuccess?.()}});return req},
   put(value,k){later(()=>{if(!active)return;if(abort){abort=false;tx.abort();return}rows.set(k,clone(value));active=false;tx.oncomplete?.()});return{}}
  }}};return tx
 }});
 const indexedDB={open(){opens++;const req={result:makeDb()};later(()=>req.onsuccess?.());return req}};
 const open=()=>make({enabled:true,expectedProject:project,runtimeProject:project,runId,scope:()=>scope,rpc,indexedDB});
 const cmd=(i,id,name,parent=null)=>({operationId:op(i),ids,action:{kind:"add",id,name,parent}});
 let a=open();ok((await make().refresh()).status==="closed"&&opens===0&&calls===0,"disabled");
 ok((await a.save(cmd(301,"breakfast","早餐"))).status==="refresh-required","snapshot required");
 ok((await a.refresh()).revision===0,"initial real model snapshot");
 ok((await a.save(cmd(301,"breakfast","早餐"))).status==="committed"&&mutations===1,"add");
 ok(a.view().config===null,"invalidate after save");
 ok((await a.refresh()).revision===1,"readback");
 ok(a.view().config.roots[0].tree.nodes[0].name==="早餐","actual model category");
 lost=true;ok((await a.save(cmd(302,"child","မုန့်","breakfast"))).status==="receipt-required"&&mutations===2,"lost committed response");
 a.dispose();scope={...scope,sessionId:sid2};a=open();
 ok((await a.refresh()).status==="receipt-required","reload detects persisted operation");
 ok((await a.save(cmd(303,"third","Dinner","child"))).status==="receipt-required"&&mutations===2,"reload blocks write");
 ok((await a.recover()).revision==="2","recover verified receipt");
 stale=true;ok((await a.refresh()).status==="stale-snapshot","durable floor");stale=false;
 ok((await a.refresh()).revision===2,"latest config");
 ok(a.view().config.roots[0].tree.nodes[1].parent==="breakfast","nested path retained");
 corrupt=true;ok((await a.refresh()).status==="unverified","actual model rejects invalid tree");corrupt=false;
 ok((await a.refresh()).revision===2,"recover valid tree");
 const b=open();ok((await b.refresh()).revision===2,"second controller");
 ok((await a.save(cmd(303,"third","Dinner","child"))).status==="committed","third level");
 ok((await b.save(cmd(304,"old","Old"))).status==="stale-snapshot"&&mutations===3,"second controller stale floor");
 ok((await b.refresh()).revision===3,"second controller latest");
 abort=true;const before=mutations;ok((await b.save(cmd(305,"failed","Failed"))).status==="journal-unavailable"&&mutations===before,"storage abort no write");
 scope={...scope,userId:v};ok(a.view().config===null,"account switch");
 ok((await a.refresh()).revision===0&&a.view().config.roots.length===0,"second member isolated");
 scope={...scope,aal:"aal1"};ok((await a.refresh()).status==="forbidden"&&a.view()===null,"MFA gate");
 return n;
}
console.log('PASS: '+await test(createM004IntegratedPreview,{...hierarchy,...persistence},(v,m)=>assert.ok(v,m))+' integrated preview assertions');
