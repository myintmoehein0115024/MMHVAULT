import assert from 'node:assert/strict';
import {createM004PgGate} from '../js/mmhvault-nested-pg-gate-m004.mjs';
async function test(create,assert){
 const uid="00000000-0000-4000-8000-000000000001",sid="00000000-0000-4000-8000-000000000002",op="00000000-0000-4000-8000-000000000003",w="synthetic-"+uid;
 let n=0;const ok=(v,m)=>{assert(v,m);n++},copy=x=>JSON.parse(JSON.stringify(x));
 let db={g:{enabled:true,live:true,generation:op,admissions:0,mutations:0},cfg:{owner:w,revision:0,roots:[],links:[]},receipts:[]},allowed=true,session=true,fault=false,transactions=0,expireAfterAdmission=false;
 const transaction=async f=>{
  transactions++;const draft=copy(db);const rows=rows=>({rows});
  const c={query:async(sql,a=[])=>{
   if(sql.startsWith("SELECT enabled"))return rows([draft.g]);
   if(sql.startsWith("SELECT workspace"))return rows(allowed&&a[0]===uid?[{workspace:w}]:[]);
   if(sql.includes("SET admissions=")){if(!draft.g.live||draft.g.admissions>=40)return rows([]);draft.g.admissions++;return rows([{generation:draft.g.generation}])}
   if(sql.startsWith("SELECT config"))return rows(a[0]===w?[{config:draft.cfg,revision:String(draft.cfg.revision)}]:[]);
   if(sql.startsWith("SELECT graph"))return rows([{graph:{ownerId:w}}]);
   if(sql.startsWith("SELECT request"))return rows(draft.receipts.filter(r=>r.operation_id===a[1]));
   if(sql.startsWith("SELECT result"))return rows(draft.receipts.filter(r=>!a[1]||r.operation_id>a[1]).slice(0,a[2]));
   if(sql.includes("SET mutations=")){if(!draft.g.live||draft.g.mutations>=8)return rows([]);draft.g.mutations++;return rows([{mutations:draft.g.mutations}])}
   if(sql.startsWith("UPDATE m004_staging_candidate.workspaces")){if(a[1]!==w||String(draft.cfg.revision)!==a[2])return rows([]);draft.cfg=JSON.parse(a[0]);return rows([{revision:String(draft.cfg.revision)}])}
   if(sql.startsWith("INSERT INTO")){if(fault)throw Error("receipt failure");draft.receipts.push({operation_id:a[1],request:a[2],result:JSON.parse(a[3])});return rows([{operation_id:a[1]}])}
   throw Error("Unexpected SQL");
  }};
  const result=await f(c);db=draft;if(expireAfterAdmission){expireAfterAdmission=false;db.g.live=false}return result;
 };
 const s={userId:uid,sessionId:sid,active:true,aal:"aal2"};
 const gate=create({enabled:true,transaction,checkSession:async()=>session});
 const read=async t=>({status:200,config:await t.readConfig()});
 const change=()=>({expectedRevision:0,config:{owner:w,revision:1,roots:[],links:[]},operationId:op,request:"{}",result:{operationId:op,revision:"1",status:"committed"}});
 ok((await create()(s,read)).status===503,"default closed");
 ok((await gate({...s,aal:"aal1"},read)).status===403&&transactions===0,"MFA before DB");
 session=false;ok((await gate(s,read)).status===403&&db.g.admissions===0,"inactive session");session=true;
 allowed=false;ok((await gate(s,read)).status===403&&db.g.admissions===0,"allowlist");allowed=true;
 ok((await gate(s,read)).config.revision===0&&db.g.admissions===1,"read admitted");
 let retained;await gate(s,async t=>{retained=t;return {status:200}});let denied=false;try{await retained.readConfig()}catch{denied=true}ok(denied,"retained transaction closed");
 fault=true;let failed=false;try{await gate(s,async t=>t.commitChange(change()))}catch{failed=true}fault=false;
 ok(failed&&db.cfg.revision===0&&db.g.mutations===0&&db.receipts.length===0&&db.g.admissions===3,"receipt failure rolls back mutation but retains admission");
 ok(await gate(s,async t=>t.commitChange(change()))===true&&db.cfg.revision===1&&db.g.mutations===1&&db.receipts.length===1,"atomic commit");
 ok((await gate(s,async t=>t.readReceipt(op))).result.revision==="1","receipt read");
 ok((await gate(s,async t=>t.listReceipts(null,8))).length===1,"receipt list");
 failed=false;try{await gate(s,async t=>t.commitChange(change()))}catch{failed=true}ok(failed&&db.g.mutations===1,"CAS rollback");
 db.g.mutations=8;ok(await gate(s,async t=>t.commitChange(change()))===false&&db.cfg.revision===1,"cap");
 expireAfterAdmission=true;ok((await gate(s,read)).status===403,"expiry between transactions");db.g.live=true;
 db.g.admissions=40;ok((await gate(s,read)).status===429,"request cap");
 return n;
}
console.log('PASS: '+await test(createM004PgGate,(v,m)=>assert.ok(v,m))+' M004 PostgreSQL adapter fixture assertions');
