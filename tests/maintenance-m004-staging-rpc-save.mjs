import assert from 'node:assert/strict';
import {createM004RpcSavePort} from '../js/mmhvault-nested-staging-rpc-save-m004.mjs';
async function test(make,assert){
 const p="abcdefghijklmnopqrst",u="00000000-0000-4000-8000-000000000001",s="00000000-0000-4000-8000-000000000002",o="00000000-0000-4000-8000-000000000003";
 let n=0,calls=[],state={project:p,aal:"aal2",isolatedPreview:true,userId:u,sessionId:s},pending=null,fail=false;
 const ok=(v,m)=>{assert(v,m);n++};
 const good={status:"ok",subject:u,session:s,receipt:{operationId:o,revision:"1",status:"committed"}};
 let response=good;
 const rpc=async(name,args)=>{calls.push({name,args});if(fail)throw Error("network");return pending?await pending:{data:response}};
 const port=make({enabled:true,expectedProject:p,runtimeProject:p,rpc,scope:()=>state});
 const command={operationId:o,expectedRevision:"0",ids:{type:"expense",transaction:"spend",category:"dining"},action:{kind:"add",id:"breakfast",parent:null,name:"早餐"}};
 ok((await make().save(command)).status==="closed"&&calls.length===0,"default closed");
 let denied=false;try{make({enabled:true,expectedProject:p,runtimeProject:"zyxwvutsrqponmlkjihg",rpc,scope:()=>state})}catch{denied=true}ok(denied,"wrong project");
 state.aal="aal1";ok((await port.save(command)).status==="forbidden","aal1");state.aal="aal2";
 state.isolatedPreview=false;ok((await port.save(command)).status==="forbidden","normal app");state.isolatedPreview=true;
 for(const b of [{...command,owner:u},{...command,expectedRevision:"00"},{...command,action:{kind:"delete",id:"breakfast"}},{...command,action:{kind:"add",id:"x",parent:null,name:"x",owner:u}},{...command,action:{kind:"reorder",parent:null,ids:["x","x"]}},{...command,action:{kind:"rename",id:"x",name:""}},{...command,ids:{type:"a",transaction:"b","category,extra":"c"}},{...command,expectedRevision:"9007199254740991"}])ok((await port.save(b)).status==="invalid","invalid command");
 ok(calls.length===0,"no calls for invalid input");
 ok((await port.save(command)).receipt.revision==="1","committed receipt");
 ok(Object.keys(calls[0].args).sort().join(",")==="p_action,p_ids,p_operation,p_revision","no caller owner or replacement config");
 for(const a of [{kind:"rename",id:"x",name:"Dinner"},{kind:"archive",id:"x"},{kind:"restore",id:"x"},{kind:"reorder",parent:null,ids:["x","y"]}])ok((await port.save({...command,action:a})).status==="ok","allowed action");
 response={status:"revision-conflict",revision:"2"};ok((await port.save(command)).revision==="2","conflict no retry");
 response={status:"mutation-limit"};ok((await port.save(command)).status==="mutation-limit","cap");
 response={...good,subject:s};ok((await port.save(command)).status==="unknown","foreign receipt");
 response={...good,receipt:{...good.receipt,revision:"2"}};ok((await port.save(command)).status==="unknown","unexpected revision");
 fail=true;let count=calls.length;const x=await port.save(command);ok(x.status==="unknown"&&x.operationId===o&&calls.length===count+1,"lost response no retry");fail=false;
 let resolve;pending=new Promise(r=>resolve=r);const task=port.save(command);ok((await port.save(command)).status==="busy","block simultaneous local submits");port.reset();resolve({data:good});ok((await task).status==="session-changed","logout");pending=null;
 return n;
}
console.log('PASS: '+await test(createM004RpcSavePort,(v,m)=>assert.ok(v,m))+' M004 RPC save fixture assertions');
