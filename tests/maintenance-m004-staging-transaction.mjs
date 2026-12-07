import assert from 'node:assert/strict';
import {createM004TransactionRunner} from '../js/mmhvault-nested-staging-transaction-m004.mjs';
async function tests(make,assert){
 const p="abcdefghijklmnopqrst";let n=0,seq=[],release=[],fail="",role="m004_staging_runtime";
 const ok=(v,m)=>{assert(v,m);n++};
 const checkout=async()=>({query:async(sql,args)=>{seq.push([sql,args]);if(sql===fail)throw Error("injected");return sql.startsWith("SELECT current_user")?{rows:[{role,login:role}]}:{rows:[]}},release:async d=>release.push(d)});
 const create=()=>make({enabled:true,expectedProject:p,runtimeProject:p,checkout});
 let bad=false;try{await make()(()=>1)}catch{bad=true}ok(bad&&seq.length===0,"closed");
 bad=false;try{make({enabled:true,expectedProject:p,runtimeProject:"zyxwvutsrqponmlkjihg",checkout})}catch{bad=true}ok(bad,"wrong project");
 let tx;const v=await create()(async c=>{tx=c;await c.query("SELECT fixture WHERE id=$1",[1]);return 42});ok(v===42,"return after commit");
 ok(seq.at(-1)[0]==="COMMIT"&&release.at(-1)===false,"commit and release");
 ok(seq.some(x=>x[0].startsWith("SET LOCAL lock_timeout")),"bounded locks");
 bad=false;try{await tx.query("SELECT stale")}catch{bad=true}ok(bad,"no use after transaction");
 seq=[];bad=false;try{await create()(async()=>{throw Error("callback")})}catch{bad=true}ok(bad&&seq.at(-1)[0]==="ROLLBACK"&&release.at(-1)===false,"callback rollback");
 role="postgres";seq=[];bad=false;try{await create()(()=>1)}catch{bad=true}ok(bad&&seq.at(-1)[0]==="ROLLBACK","reject broad role");role="m004_staging_runtime";
 fail="COMMIT";seq=[];bad=false;try{await create()(()=>1)}catch{bad=true}ok(bad&&seq.at(-1)[0]==="COMMIT"&&release.at(-1)===true,"unknown commit discards connection no retry");
 fail="ROLLBACK";bad=false;try{await create()(()=>{throw Error("callback")})}catch{bad=true}ok(bad&&release.at(-1)===true,"rollback failure discard");
 return n;
}
console.log('PASS: '+await tests(createM004TransactionRunner,(v,m)=>assert.ok(v,m))+' transaction runner fixture assertions');
