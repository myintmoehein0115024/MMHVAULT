import {persistBudgetM003,isBudgetToken} from '../js/mmhvault-budget-write-m003.mjs';
const tests=async (persistBudgetM003,isBudgetToken)=>{
 const owner="synthetic-a",month="2026-12-01",old="00000000-0000-4000-8000-000000000001",next="00000000-0000-4000-8000-000000000002";
 const payload={user_id:owner,budget_month:month,currency:"THB",monthly_amount:15000,category_budgets:{Shared:3500},personal_category_budgets:{Shared:7000}};
 const row={...payload,budget_write_token:next,budget_expected_token:null};let n=0;
 const check=(v,m)=>{if(!v)throw Error(m);n++};
 const reject=async(f,m)=>{let e;try{await f()}catch(err){e=err}check(e&&String(e.message).includes(m),"expected rejection: "+m)};
 function fake(response){const calls=[];const chain={insert(v){calls.push(["insert",v]);return chain},update(v){calls.push(["update",v]);return chain},eq(k,v){calls.push(["eq",k,v]);return chain},select(v){calls.push(["select",v]);return chain},async maybeSingle(){return response}};return {calls,db:{from(t){calls.push(["from",t]);return chain}}}}
 const run=(f,token=old,p=payload,current=()=>true)=>persistBudgetM003({db:f.db,payload:p,expectedToken:token,fields:"*",makeToken:()=>next,current});
 let f=fake({data:row});check((await run(f)).budget_write_token===next,"readback");check(f.calls.some(x=>x[0]==="eq"&&x[1]==="budget_write_token"&&x[2]===old),"cas");const patch=f.calls.find(x=>x[0]==="update")[1];check(patch.budget_expected_token===old,"explicit prior token");check(!Object.hasOwn(patch,"user_id")&&!Object.hasOwn(patch,"budget_month"),"immutable owner and month");
 f=fake({data:row});await run(f,null);check(f.calls.some(x=>x[0]==="insert"),"insert not upsert");
 await reject(()=>run(fake({data:null})),"another device");await reject(()=>run(fake({error:{code:"23505"}}),null),"Reload");await reject(()=>run(fake({error:{code:"23514"}})),"Reload");
 await reject(()=>run(fake({data:{...row,personal_category_budgets:{Shared:1}}})),"verified");await reject(()=>run(fake({data:{...row,category_budgets:{Shared:1}}})),"verified");await reject(()=>run(fake({data:{...row,user_id:"other"}})),"verified");await reject(()=>run(fake({data:{...row,budget_expected_token:old}})),"verified");await reject(()=>run(fake({data:{...row,budget_write_token:old}})),"verified");await reject(()=>run(fake({data:row}),"invalid"),"version");await reject(()=>run(fake({data:row}),old,{...payload,personal_category_budgets:{Shared:-1}}),"Invalid");await reject(()=>run(fake({data:row}),old,payload,()=>false),"context changed");
 const clear={...payload,monthly_amount:0,category_budgets:{},personal_category_budgets:{}};f=fake({data:{...clear,budget_write_token:next,budget_expected_token:null}});check((await run(f,old,clear)).monthly_amount===0,"clear");check(f.calls.some(x=>x[0]==="update"),"clear is conditional update");check(isBudgetToken(next)&&!isBudgetToken("bad"),"token format");return n;
};
console.log('PASS: '+await tests(persistBudgetM003,isBudgetToken)+' guarded budget assertions');
