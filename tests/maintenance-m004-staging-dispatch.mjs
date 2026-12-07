import assert from 'node:assert/strict';
import {createM004StagingDispatch} from '../js/mmhvault-nested-staging-dispatch-m004.mjs';
async function runTests(create,assert){
 const user="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",session="00000000-0000-4000-8000-000000000003",op=i=>"00000000-0000-4000-8000-"+String(i).padStart(12,"0");
 const state=new Map(),receipts=new Map(),copy=x=>JSON.parse(JSON.stringify(x));let gateCalls=0,mutations=0,admissions=0,active=true,allow=true,limit=40,fail=false,count=0;
 const check=(v,m)=>{assert(v,m);count++};
 const verifySession=async token=>({userId:token==="other"?other:user,sessionId:session,project:token==="wrong"?"prod":"staging",aal:token==="aal1"?"aal1":"aal2",active:token!=="revoked"});
 const withGate=async(s,fn)=>{
  gateCalls++;if(!active||!allow)return {status:403};if(admissions>=limit)return {status:429};admissions++;
  const owner="synthetic-"+s.userId,read=()=>state.get(owner)||{owner,revision:0,roots:[],links:[]},rr=receipts.get(owner)||new Map();
  return fn({owner,readConfig:async()=>copy(read()),readGraph:async()=>({owner}),readReceipt:async id=>rr.get(id),listReceipts:async(after,l)=>[...rr.entries()].sort(([a],[b])=>a.localeCompare(b)).filter(([k])=>after===null||k>after).slice(0,l).map(([,r])=>r),
   commitChange:async x=>{if(fail)throw Error("injected");if(mutations>=8)return false;if(x.expectedRevision!==read().revision)throw Error("CAS");state.set(owner,copy(x.config));rr.set(x.operationId,{request:x.request,result:x.result});receipts.set(owner,rr);mutations++;return true}});
 };
 const readConfig=(c,o)=>{if(c.owner!==o)throw Error("owner");return c};
 const changeConfig=(c,o,g,ids,a)=>{if(ids.category!=="c"||a.name==="invalid")throw Error("root");return {...c,revision:c.revision+1,roots:[...c.roots,a.id]}};
 const d=create({enabled:true,project:"staging",verifySession,withGate,changeConfig,readConfig});
 const req=(method,route,body,token="good")=>d({method,route,body,token});
 const cmd=(i,r="0")=>({operationId:op(i),expectedRevision:r,ids:{type:"t",transaction:"x",category:"c"},action:{kind:"add",id:"n"+i,parent:null,name:"Category"}});
 check((await create()({})).status===503,"default closed");
 check((await req("GET","snapshot",undefined,"")).status===401,"missing token");
 for(const t of ["wrong","aal1","revoked"])check((await req("GET","snapshot",undefined,t)).status===403,t);
 check(gateCalls===0,"no storage before verified auth");
 check((await req("GET","snapshot")).body.revision==="0","initial snapshot");
 check((await req("POST","manage",{...cmd(1),owner:"spoof"})).status===400,"spoof rejected");
 check((await req("POST","manage",cmd(1,0))).status===400,"numeric revision rejected");
 check((await req("POST","manage",cmd(1,"9007199254740992"))).status===400,"unsafe revision rejected");
 check((await req("POST","manage",{...cmd(1),action:{kind:"delete"}})).status===400,"delete denied");
 check((await req("POST","manage",{...cmd(1),ids:{type:"t",transaction:"x",category:"bad"}})).status===422,"invalid root");
 check((await req("POST","manage",cmd(1))).body.revision==="1"&&mutations===1,"save");
 check((await req("POST","manage",cmd(1))).status===200&&mutations===1,"idempotent");
 check((await req("POST","manage",{...cmd(1),action:{...cmd(1).action,name:"other"}})).status===409,"payload collision");
 check((await req("POST","manage",cmd(2))).status===409,"stale revision");
 check((await req("GET","receipt",{operationId:op(1)})).body.status==="committed","receipt recovery");
 check((await req("GET","receipts",{after:null,limit:8})).body.receipts.length===1,"receipt discovery");
 check((await req("GET","receipt",{operationId:op(1)},"other")).status===404,"owner isolation");
 check((await req("GET","snapshot",undefined,"other")).body.revision==="0","other config isolated");
 check((await req("POST","manage",cmd(2),"other")).status===200,"other owner mutation");
 fail=true;check((await req("POST","manage",cmd(3,"1"))).status===503,"storage failure");fail=false;
 check((await req("GET","snapshot")).body.revision==="1"&&(await req("GET","receipt",{operationId:op(3)})).status===404,"no fixture partial write");
 allow=false;check((await req("GET","snapshot")).status===403,"allowlist gate");allow=true;
 active=false;check((await req("POST","manage",cmd(3,"1"))).status===403,"expired scope");active=true;
 for(let i=3;i<=8;i++)check((await req("POST","manage",cmd(i,String(i-2)))).status===200,"bounded mutation "+i);
 check(mutations===8&&(await req("POST","manage",cmd(9,"7"))).status===429,"mutation cap");
 check((await req("POST","manage",cmd(8,"6"))).status===200,"replay does not consume mutation cap");
 check((await req("GET","receipts",{after:op(1),limit:1})).body.receipts[0].operationId===op(3),"pagination");
 limit=admissions;check((await req("GET","snapshot")).status===429,"admission cap");
 return count;
}
console.log('PASS: '+await runTests(createM004StagingDispatch,(v,m)=>assert.ok(v,m))+' M004 staging dispatch fixture assertions');
