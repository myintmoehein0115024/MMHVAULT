/* Actual pure modules, synthetic snapshots only; no DB, browser or native APP. */
import {emptyHierarchy,addType,addTransaction,addCategory,recordLink} from '../js/mmhvault-v11-manage-hierarchy-model.mjs';
import {emptyNestedConfig,changeNestedConfig,captureNestedIntent,linkConfirmedNestedRecord} from '../js/mmhvault-nested-persistence-m004.mjs';
import {createM004WorkspaceRead} from '../js/mmhvault-nested-workspace-read-m004.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
export function runM004WorkspaceReadChecks(){
 const out=[],ck=(name,pass)=>out.push({name,pass:!!pass}),near=(a,b)=>Number.isFinite(a)&&Math.abs(a-b)<1e-7;
 const owner='synthetic-workspace',g=emptyHierarchy(owner);
 const t=addType(g,owner,'Expense','Expense',()=> 'type'),e=addTransaction(g,owner,'Expense',t.id,'Expense|Expense',()=> 'txn'),p=addTransaction(g,owner,'Personal',t.id,'Expense|Personal',()=> 'personal'),d=addCategory(g,owner,'Dining',e.id,()=> 'dining'),f=addCategory(g,owner,'Family',p.id,()=> 'family');
 const ids={type:t.id,transaction:e.id,category:d.id},pid={type:t.id,transaction:p.id,category:f.id};
 let n=emptyNestedConfig(owner);
 for(const [root,id,parent,name] of [[ids,'breakfast',null,'早餐'],[ids,'coffee','breakfast','ကော်ဖီ'],[pid,'school',null,'School']])n=changeNestedConfig(n,owner,g,root,{kind:'add',id,parent,name});
 const ledger=(id,category,amount,group='Expense',account='thb')=>({id,user_id:owner,type:group==='Income'?'Income':'Expense',category,group,from_account:account,to_account:account,from_amount:amount,to_amount:amount,tx_date:'2026-12-09'});
 const linked=ledger('9007199254740993','Dining',100),personal=ledger('2','Family',40,'Personal');
 const rows=[linked,personal,ledger('3','Dining',20),ledger('4','Dining',2,'Expense','usd'),ledger('5','Salary',1000,'Income')];
 for(const [r,root,path] of [[linked,ids,['breakfast','coffee']],[personal,pid,['school']]]){
  recordLink(g,owner,r.id,root.type,root.transaction,root.category);n=linkConfirmedNestedRecord(n,owner,g,captureNestedIntent(n,owner,g,root,path),r);
 }
 const token='00000000-0000-4000-8000-000000000401',month='2026-12',stamp='2026-12-10T01:00:00.000Z';
 const row={user_id:owner,updated_at:stamp,config:{txHierarchyV11:g,categories:{Expense:['Dining'],Personal:['Family']}},subcategories_m004:n};
 const budget={user_id:owner,budget_month:month+'-01',currency:'THB',monthly_amount:300,category_budgets:{Dining:300},personal_category_budgets:{Family:100},budget_write_token:token,budget_expected_token:null};
 const nodeKey=(r,id)=>JSON.stringify([r.type,r.transaction,r.category,id]);
 const child={user_id:owner,month:month+'-01',currency:'THB',parent_token:token,category_revision:n.revision,bound_token:token,bound_category_revision:n.revision,bound_currency:'THB',revision:3,allocations:{[nodeKey(ids,'breakfast')]:15000,[nodeKey(ids,'coffee')]:10000,[nodeKey(pid,'school')]:8000}};
 let s={owner,configOwner:owner,generation:1,month,currency:'THB',syntheticOnly:true,isolatedWorkspace:true,realSession:false,ready:true,pending:false},live=true,reads=0,fault='';
 const rate=c=>c==='THB'?35:c==='USD'?1:null;
 const source=()=>{reads++;const factor=s.currency==='USD'?1/35:1;return {syntheticOnly:true,owner,generation:s.generation,row:copy(row),snapshot:{owner,ready:true,isCurrent:()=>live,rows:fault==='unsafe'?rows.map((r,i)=>i?copy(r):{...r,id:Number(r.id)}):fault==='duplicate'?[...rows,linked]:fault==='foreign'?[...rows,{...linked,user_id:'other'}]:copy(rows),currencies:['THB','USD'],accountRate:a=>({currency:a==='usd'?'USD':'THB',perUsd:a==='usd'?1:35}),displayRate:rate,groupOf:r=>r.group,isLinkedInvestment:()=>false},budgetLoaded:true,budget:copy(budget),childBudgetRow:fault==='missing'?null:fault==='stale-budget'?{...copy(child),bound_token:'00000000-0000-4000-8000-000000000402'}:fault==='foreign-budget'?{...copy(child),user_id:'other'}:copy(child),forecast:{owner,month,currency:s.currency,income:1000*factor,spending:350*factor},today:'2026-12-09'}};
 const m=createM004WorkspaceRead({enabled:true,scope:()=>s,read:source});
 const bounds=()=>({start:month+'-01',end:month+'-31',currency:s.currency});
 const before=reads;ck('disabled does not read',!createM004WorkspaceRead({scope:()=>s,read:source}).refresh()&&reads===before);
 ck('shared snapshot loads once',m.refresh()&&reads===before+1);
 const r=m.prepare(bounds()),c=m.readSurface(bounds()),b=m.readBudget('budget'),a=m.readBudget('analyze'),u=m.readBudget('future');
 ck('actual financial projection and canonical source agree',r?.status==='ready'&&near(r.rollup.totals.expense,230)&&near(c?.canonical.totals.expense,230)&&near(r.rollup.totals.net,770));
 ck('exact historical path and multilingual labels',r?.rollup.rows.find(x=>x.id===linked.id)?.label==='Dining → 早餐 → ကော်ဖီ');
 ck('budget retains parent totals and personal split',near(b?.view.planned,400)&&near(b.view.spent,230)&&near(b.view.groups.find(x=>x.group==='Personal').spent,40));
 ck('child plan is subdivision',near(b?.view.groups.find(x=>x.group==='Expense').rows.find(x=>x.name==='Dining').childAllocated,150));
 ck('daily and future reference share scope',a?.daily?.complete===true&&a.daily.nonAdditive===true&&near(a.daily.rows.find(x=>x.nodeId==='coffee').spent,100)&&near(u?.view.future.difference,50));
 ck('one source read across all surfaces',reads===before+1);
 const filter={...bounds(),accounts:['usd']};ck('financial filter preserves scope',near(m.prepare(filter)?.rollup.totals.expense,70)&&near(m.readSurface(filter)?.canonical.totals.expense,70));
 b.view.planned=1;ck('budget return detached',m.readBudget('budget')?.view.planned===400);
 ck('currency mismatch denied',m.prepare({...bounds(),currency:'USD'})===null);
 s.currency='USD';ck('old currency invalidates all',m.prepare(bounds())===null&&m.readBudget('budget')===null&&!c.isCurrent());
 ck('USD rebuild keeps source allocation',m.refresh()&&near(m.readBudget('budget')?.view.planned,400/35)&&near(m.prepare(bounds())?.rollup.totals.expense,230/35)&&near(m.readBudget('future')?.view.future.difference,50/35));
 s.currency='THB';fault='stale-budget';ck('stale parent token suppresses budget only',m.refresh()&&m.readBudget('budget')===null&&m.prepare(bounds())?.status==='ready');
 fault='missing';ck('missing child workspace is not zero plan',m.refresh()&&m.readBudget('budget')===null);
 fault='foreign-budget';ck('foreign child workspace suppressed',m.refresh()&&m.readBudget('budget')===null);
 fault='unsafe';ck('rounded bigint denies shared snapshot',!m.refresh()&&m.prepare(bounds())===null&&m.readBudget('budget')===null);
 fault='duplicate';ck('duplicate exact record denied',!m.refresh());fault='foreign';ck('foreign ledger denied',!m.refresh());fault='';
 ck('refresh recovers valid snapshot',m.refresh()&&m.readBudget('budget')?.status==='ready');
 const old=m.readSurface(bounds());m.refresh();ck('same-generation refresh invalidates old canonical source',!old.isCurrent());
 live=false;ck('source freshness clears both branches',m.prepare(bounds())===null&&m.readBudget('budget')===null);live=true;
 s.pending=true;const count=reads;ck('pending prevents reads',!m.refresh()&&reads===count);s.pending=false;
 s.realSession=true;ck('real session excluded',!m.refresh()&&reads===count);s.realSession=false;
 ck('valid refresh after blocked mode',m.refresh());s.generation++;ck('generation change invalidates budget and financial',m.prepare(bounds())===null&&m.readBudget('future')===null);
 m.dispose();const end=reads;ck('disposed cannot read',!m.refresh()&&reads===end);
 return {total:out.length,passed:out.filter(x=>x.pass).length,results:out};
}
