import {syncBudgetCategoryRenameM003} from '../js/mmhvault-budget-write-m003.mjs';
const tok="00000000-0000-4000-8000-000000000001",next="00000000-0000-4000-8000-000000000002";
function fake(rows,{conflict=false,readError=false}={}){const writes=[];return {writes,db:{from(table){if(table!=="budgets")throw Error("unexpected table");return {select(){let owner,after;const q={eq(k,v){owner=v;return q},order(){return q},limit(){return q},gt(k,v){after=v;return q},then(resolve){resolve(readError?{error:Error("read denied")}:{data:rows.filter(r=>r.user_id===owner&&(!after||r.budget_month>after)).slice(0,100),error:null})}};return q},update(patch){const predicates={};const q={eq(k,v){predicates[k]=v;return q},select(){return q},async maybeSingle(){writes.push({patch,predicates});if(conflict)return{data:null,error:null};const r=rows.find(x=>x.user_id===predicates.user_id&&x.budget_month===predicates.budget_month&&x.budget_write_token===predicates.budget_write_token);return{data:r?{...r,...patch,budget_expected_token:null}:null,error:null}}};return q}}}}}}
const mk=(category={Old:50},personal={Old:80},extra={})=>({user_id:"u",budget_month:"2099-01-01",currency:"THB",monthly_amount:100,category_budgets:category,personal_category_budgets:personal,budget_write_token:tok,budget_expected_token:null,...extra});
const checks=[];function ck(v,label){if(!v)throw Error(label);checks.push(label)}
async function run(row,group="Expense",opts={}){const f=fake([row],opts);const r=await syncBudgetCategoryRenameM003({db:f.db,owner:"u",group,oldName:"Old",newName:"New",makeToken:()=>next});return {...r,w:f.writes}}
async function tests(){
let r=await run(mk());ck(r.changed===1&&r.w[0].patch.category_budgets.New===50&&r.w[0].patch.personal_category_budgets.Old===80,"expense preserves personal");ck(r.w[0].predicates.budget_write_token===tok&&r.w[0].patch.budget_expected_token===tok&&r.w[0].predicates.user_id==="u","CAS owner/month/old token");
r=await run(mk(),"Personal");ck(r.changed===1&&r.w[0].patch.personal_category_budgets.New===80&&r.w[0].patch.category_budgets.Old===50,"personal preserves expense");
r=await run(mk({Old:50,New:60}));ck(r.review===1&&r.w.length===0,"positive collision retained");
r=await run(mk({Old:50,New:0}));ck(r.changed===1&&r.w[0].patch.category_budgets.New===50,"zero target");
r=await run(mk({Old:0,New:60}));ck(r.changed===1&&r.w[0].patch.category_budgets.New===60,"zero source");
r=await run(mk({Other:1}));ck(r.changed===0&&r.review===0&&r.w.length===0,"no source no write");
r=await run(mk({},{}),"Income");ck(r.changed===0&&r.w.length===0,"irrelevant group");
r=await run(mk(undefined,undefined,{budget_write_token:null}));ck(r.review===1&&r.w.length===0,"missing token");
r=await run(mk(),"Expense",{conflict:true});ck(r.review===1&&r.w.length===1,"conflict no retry");
r=await run(mk({Old:"50"}));ck(r.review===1&&r.w.length===0,"invalid legacy amount");
const f2=fake([mk()]);let failed=false;try{await syncBudgetCategoryRenameM003({db:f2.db,owner:"u",group:"Expense",oldName:"Old",newName:"New",current:()=>false})}catch{failed=true}ck(failed&&f2.writes.length===0,"owner context changed");
const rows=Array.from({length:101},(_,i)=>mk({Old:50},{Old:80},{budget_month:String(2099+Math.floor(i/12))+"-"+String(i%12+1).padStart(2,"0")+"-01"}));const f3=fake(rows);r=await syncBudgetCategoryRenameM003({db:f3.db,owner:"u",group:"Expense",oldName:"Old",newName:"New",makeToken:()=>next});ck(r.changed===101&&r.review===0&&f3.writes.length===101,"pagination 101 rows");
return checks;
}
console.log("PASS: "+(await tests()).length+" budget rename assertions");
