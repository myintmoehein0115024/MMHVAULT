/* B28 shared read-only financial page candidate. No production import, network or writes. */
import {projectLeafBudgetB24} from './mmhvault-budget-b24-leaf-rollup-candidate.mjs?v=b28-r11';
export function readBudgetTotalsB28({owner,month,budget,loaded,codes,current,projection}={}){
 const fail=()=>({status:"unavailable",owner,month,writeEnabled:false});
 try{
  if(typeof current!=="function"||current()!==true||typeof owner!=="string"||!owner||!(/^\d{4}-(0[1-9]|1[0-2])$/).test(month)||!Array.isArray(codes)||loaded!==true)return fail();
  if(budget===null)return {status:"not-set",owner,month,sourceCurrency:null,expenseMinor:0,personalMinor:0,totalMinor:0,mode:"absent",writeEnabled:false};
  const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
  const minor=x=>{if(typeof x==="string"&&x.trim()!=="")x=Number(x);if(typeof x!=="number"||!Number.isFinite(x)||x<0||!Number.isSafeInteger(Math.round(x*100))||Math.abs(Math.round(x*100)/100-x)>1e-8)throw Error("amount");return Math.round(x*100)};
  const add=(a,b)=>{const n=a+b;if(!Number.isSafeInteger(n))throw Error("overflow");return n};
  if(!budget||budget.user_id!==owner||budget.budget_month!==month+"-01"||!codes.includes(budget.currency)||!obj(budget.category_budgets)||!obj(budget.personal_category_budgets)||budget.budget_expected_token!==null)return fail();
  const mode=budget.budget_rollup_mode??"legacy";
  if(!["legacy","leaf-rollup-v1"].includes(mode))return fail();
  const expenseMinor=minor(budget.monthly_amount),categoryMinor=Object.values(budget.category_budgets).map(minor).reduce(add,0),personalMinor=Object.values(budget.personal_category_budgets).map(minor).reduce(add,0),totalMinor=add(expenseMinor,personalMinor);
  if(mode==="leaf-rollup-v1"){
   const child=budget.m004_child_budget,token=budget.budget_write_token;
   const keys=["version","owner","month","currency","parentToken","categoryRevision","revision","allocations"];
   const positiveRevision=v=>Number.isSafeInteger(v)&&v>0;
   const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v)&&v!=="00000000-0000-0000-0000-000000000000";
   if(expenseMinor!==categoryMinor||!obj(child)||Object.keys(child).length!==keys.length||!keys.every(k=>Object.hasOwn(child,k))||child.version!==1||child.owner!==owner||child.month!==month||child.currency!==budget.currency||!uuid(token)||child.parentToken!==token||!positiveRevision(child.categoryRevision)||!positiveRevision(child.revision)||!obj(child.allocations))return fail();
   const allocations=Object.values(child.allocations);
   if(allocations.length>2000||!allocations.every(v=>Number.isSafeInteger(v)&&v>0))return fail();
   // Leaf budgets require a verified current category projection; summary-only readers stay closed.
   if(!projection||projection.owner!==owner||projection.month!==month||projection.currency!==budget.currency||projection.revision!==child.categoryRevision)return fail();
   const rollup=projectLeafBudgetB24({projection,budget,edits:[]});
   if(rollup.status!=="preview-ready"||rollup.writeEnabled!==false||rollup.monthlyMinor!==totalMinor||!Array.isArray(rollup.review)||rollup.review.length!==0||rollup.groups?.find(g=>g.group==="Expense")?.amountMinor!==expenseMinor||rollup.groups?.find(g=>g.group==="Personal")?.amountMinor!==personalMinor)return fail();
  }
  return current()===true?{status:totalMinor>0?"set":"not-set",owner,month,sourceCurrency:budget.currency,expenseMinor,personalMinor,totalMinor,mode,writeEnabled:false}:fail();
 }catch{return fail()}
}
function buildLinkedBudgetCoreB28({totals,projection,rollup,displayCurrency,codes,rate,current,forecast=null}={}){
 const fail=reason=>({status:"unavailable",reason,writeEnabled:false});
 try{
  if(typeof current!=="function"||current()!==true||!totals||!["set","not-set"].includes(totals.status)||!projection||projection.owner!==totals.owner||projection.month!==totals.month||!Array.isArray(codes)||!codes.includes(displayCurrency)||!codes.includes(projection.currency)||!["set","not-set"].includes(projection.status)||!Array.isArray(projection.groups)||projection.groups.length!==2)return fail("scope");
  const src=totals.sourceCurrency??projection.currency;
  if(projection.currency!==src)return fail("source-currency");
  const valid=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
  const same=(a,b)=>valid(a)&&valid(b)&&Math.abs(a-b)<=Math.max(1e-8,Math.max(a,b)*1e-12);
  const safeMinor=n=>Number.isSafeInteger(n)&&n>=0;
  if(![totals.expenseMinor,totals.personalMinor,totals.totalMinor].every(safeMinor)||totals.expenseMinor+totals.personalMinor!==totals.totalMinor||!valid(projection.income)||!valid(projection.spent))return fail("invalid-total");
  // Capture one FX factor; never use an unknown rate as 0 or 1.
  const unit=c=>c==="USD"?1:rate?.(c);
  let factor=1;if(src!==displayCurrency){const a=unit(src),b=unit(displayCurrency);if(!valid(a)||!valid(b)||a===0||b===0)return fail("missing-rate");factor=b/a}
  const convert=n=>{const v=n*factor;if(!valid(v))throw Error("overflow");return v};
  const income=convert(projection.income),spent=convert(projection.spent);
  const share=(n,d)=>d>0&&Number.isFinite(n/d)?n/d:null;
  const metrics=(n,s)=>{const planned=convert(n/100),actual=convert(s);return {planned,spent:actual,remaining:planned-actual,usage:share(actual,planned),incomeShare:share(planned,income)}};
  const names=["Expense","Personal"];
  if(!names.every(name=>projection.groups.filter(g=>g.group===name).length===1))return fail("groups");
  if(!same(projection.groups.reduce((a,g)=>a+g.spent,0),projection.spent))return fail("actual-total");
  const converted=totals.mode==="leaf-rollup-v1";
  if(converted&&(!rollup||rollup.status!=="preview-ready"||rollup.writeEnabled!==false||rollup.monthlyMinor!==totals.totalMinor||!Array.isArray(rollup.review)||rollup.review.length!==0||!Array.isArray(rollup.groups)||rollup.groups.length!==2))return fail("rollup-review");
  const seen=new Set();
  const key=(ids,node)=>JSON.stringify([ids.type,ids.transaction,ids.category,...(node===undefined?[]:[node])]);
  const groups=names.map(name=>{
   const p=projection.groups.find(g=>g.group===name),limit=name==="Expense"?totals.expenseMinor:totals.personalMinor;
   if(!Array.isArray(p.rows)||!valid(p.spent)||!same(p.rows.reduce((a,r)=>a+r.spent,0),p.spent))throw Error("category-actual");
   const r=converted?rollup.groups.find(g=>g.group===name):null;
   if(converted&&(!r||r.amountMinor!==limit||!Array.isArray(r.rows)||r.rows.reduce((a,x)=>a+x.amountMinor,0)!==limit))throw Error("group-rollup");
   const node=(n,s,ids,depth)=>{
    if(!s||depth>64||seen.has(n.id)||!safeMinor(n.amountMinor)||!valid(s.spent)||!Array.isArray(n.children)||!Array.isArray(s.children)||n.archived!==s.archived)throw Error("node");
    seen.add(n.id);
    if(n.archived&&n.amountMinor!==0)throw Error("archived-budget");
    if(n.children.length!==s.children.length||n.children.length&&n.children.reduce((a,c)=>a+c.amountMinor,0)!==n.amountMinor)throw Error("child-total");
    return {id:n.id,name:n.name,archived:n.archived,auto:n.children.length>0,...metrics(n.amountMinor,s.spent),children:n.children.map(c=>node(c,s.children.find(x=>key(ids,x.id)===c.id),ids,depth+1))};
   };
   const active=[],historical=[];
   for(const row of p.rows){
    if(!valid(row.spent)||!Array.isArray(row.roots)||typeof row.name!=="string")throw Error("category");
    const root=row.roots.length===1?row.roots[0]:null;
    const match=converted&&root?r.rows.find(n=>n.id===key(root.ids)):null;
    if(converted&&root&&!match)throw Error("missing-root");
    if(converted&&!root&&row.sourceLimit>0)throw Error("unmapped-limit");
    if(match){
     const v=node(match,{...root,spent:row.spent},root.ids,0);
     (v.archived?historical:active).push(v);
    }else{
     // Legacy parent totals are authoritative. Never silently substitute proposed leaf totals.
     const raw=row.sourceLimit??0,minor=Math.round(raw*100);
     if(!valid(raw)||!safeMinor(minor)||Math.abs(minor/100-raw)>1e-8)throw Error("legacy-category");
     const v={id:root?key(root.ids):JSON.stringify([name,row.name]),name:row.name,archived:root?.archived===true,auto:false,...metrics(converted?0:minor,row.spent),children:[]};
     (v.archived||!root?historical:active).push(v);
    }
   }
   if(converted&&r.rows.some(n=>!seen.has(n.id)))throw Error("missing-projection-root");
   return {group:name,...metrics(limit,p.spent),active,historical};
  });
  const monthly=metrics(totals.totalMinor,projection.spent);
  let future=null;if(forecast!==null){
   if(forecast.owner!==totals.owner||forecast.month!==totals.month||forecast.currency!==displayCurrency||!valid(forecast.income)||!valid(forecast.spending))return fail("forecast-scope");
   future={planned:monthly.planned,forecastSpending:forecast.spending,income:forecast.income,plannedShare:share(monthly.planned,forecast.income),forecastShare:share(forecast.spending,forecast.income),difference:monthly.planned-forecast.spending,comparisonOnly:true};
  }
  if(current()!==true)return fail("stale");
  return {status:totals.status,mode:totals.mode,owner:totals.owner,month:totals.month,currency:displayCurrency,sourceCurrency:src,income,spent,monthly,groups,active:groups.flatMap(g=>g.active),historical:groups.flatMap(g=>g.historical),future,writeEnabled:false};
 }catch(e){return fail(e.message||"invalid")}
}
export function buildLinkedBudgetB28({owner,month,budget,loaded,codes,current,projection,displayCurrency,rate,forecast=null}={}){
 const totals=readBudgetTotalsB28({owner,month,budget,loaded,codes,current,projection});
 const rollup=totals.mode==='leaf-rollup-v1'?projectLeafBudgetB24({projection,budget,edits:[]}):null;
 return buildLinkedBudgetCoreB28({totals,projection,rollup,displayCurrency,codes,rate,current,forecast});
}
