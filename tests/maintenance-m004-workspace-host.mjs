/* Actual integrated workspace and renderer modules, synthetic DOM double only. */
import {emptyHierarchy,addType,addTransaction,addCategory,recordLink} from '../js/mmhvault-v11-manage-hierarchy-model.mjs';
import {emptyNestedConfig,changeNestedConfig,captureNestedIntent,linkConfirmedNestedRecord} from '../js/mmhvault-nested-persistence-m004.mjs';
import {createM004WorkspaceHost} from '../js/mmhvault-nested-workspace-host-m004.mjs';
import {summarize} from '../js/mmhvault-cashflow-v2-core.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
export function runM004WorkspaceHostChecks(){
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

 const doc={};class E{
  constructor(tag,id=''){this.tag=tag;this.id=id;this.children=[];this.parentNode=null;this.ownerDocument=doc;this.textContent='';this.style={};this.attributes={};this.active=false;this.classList={contains:k=>k==='active'&&this.active}}
  get isConnected(){return this===root||!!this.parentNode?.isConnected}
  append(...xs){for(const x of xs){x.remove();x.parentNode=this;this.children.push(x)}}
  contains(x){return x===this||this.children.some(c=>c.contains(x))}
  after(x){const p=this.parentNode,i=p.children.indexOf(this);x.remove();x.parentNode=p;p.children.splice(i+1,0,x)}
  replaceWith(x){this.after(x);this.remove()}
  remove(){if(this.parentNode){const p=this.parentNode;p.children.splice(p.children.indexOf(this),1);this.parentNode=null}}
  setAttribute(k,v){this.attributes[k]=v}
  querySelector(k){return this.analysisTab?{}:null}
  closest(k){for(let p=this;p;p=p.parentNode)if(p.tag===k)return p;return null}
 }
 const root=new E('main'),add=(tag,id,p=root)=>{const e=new E(tag,id);p.append(e);return e};
 const all=()=>{const a=[];const visit=x=>{a.push(x);x.children.forEach(visit)};visit(root);return a};
 doc.createElement=t=>new E(t);doc.getElementById=id=>all().find(x=>x.id===id)||null;
 doc.querySelectorAll=q=>{const match=q.match(/^\[data-m004-financial-fixture="([^"]+)"\]$/);return match?all().filter(x=>x.attributes['data-m004-financial-fixture']===match[1]):[]};
 const pages={history:add('article','history'),analyze:add('article','cashflow-analyze'),cashflow:add('article','cashflow-summary'),report:add('article','report'),budget:add('article','budget'),future:add('article','forecast')};
 const anchors={analyze:add('div','mmhCashflowV2ReleaseRoot',pages.analyze),budget:add('div','budgetCategoryListV110',pages.budget),future:add('div','fc-budget-reference-m002',pages.future)};
 anchors.analyze.analysisTab=true;
 const originals=Object.values(pages).map(p=>{const x=add('p','',p);x.textContent='Original native content';return x});
 let page='history',filter={},nativeFault='',viewVersion=0,nativeReads=0,coordinator;
 function activate(k){page=k;viewVersion++;for(const [kind,p] of Object.entries(pages)){p.active=kind===k;delete p.attributes['data-m004-financial-fixture'];if(p.active&&['history','analyze','cashflow','report'].includes(kind))p.setAttribute('data-m004-financial-fixture',kind)}}
 const bounds=()=>({start:month+'-01',end:month+'-31',currency:s.currency,...filter});
 const canonical=()=>summarize({rows,scope:bounds(),accountRate:a=>({currency:a==='usd'?'USD':'THB',perUsd:a==='usd'?1:35}),displayRate:rate,groupOf:r=>r.group,isLinkedInvestment:()=>false});
 const proof=()=>{const v=viewVersion,gen=s.generation;return {owner,generation:gen,isCurrent:()=>v===viewVersion&&gen===s.generation&&live}};
 const nativeFinancial=kind=>{nativeReads++;const p=proof(),c=canonical();if(nativeFault==='totals')c.totals.expense+=1;if(nativeFault==='row')c.included[0].amount+=1;if(nativeFault==='switch'){s.generation++;nativeFault=''}if(nativeFault==='reenter'){nativeFault='';coordinator.sync()}return {...p,scope:bounds(),canonical:c}};
 const nativeBudget=kind=>{nativeReads++;const f=s.currency==='USD'?1/35:1,p=proof();if(nativeFault==='late')viewVersion++;return {...p,month,currency:s.currency,planned:(nativeFault==='budget'?401:400)*f,spent:230*f,income:1000*f,dailyDate:'2026-12-09',forecastSpending:(nativeFault==='future'?351:350)*f}};
 const owned=()=>all().filter(x=>x.attributes['data-m004-financial-owned']);
 const budgetSlot=()=>doc.getElementById('mmhM004BudgetNativeSlot');
 const textOf=x=>x?[x.textContent,...x.children.flatMap(textOf)]:[];
 const unchanged=()=>originals.every(x=>x.isConnected&&x.textContent==='Original native content');
 const noViews=()=>!owned().length&&!budgetSlot();
 const make=enabled=>createM004WorkspaceHost({enabled,document:doc,scope:()=>s,read:source,readNativeSurface:nativeFinancial,readNativeBudget:nativeBudget});
 const before=reads;ck('disabled host does not read',make(false).refresh().financial===0&&reads===before&&nativeReads===0);
 coordinator=make(true);activate('history');
 ck('real workspace and host connect',coordinator.refresh().financial===1&&owned().length===1&&textOf(owned()[0]).some(x=>x.includes('Dining → 早餐 → ကော်ဖီ')));
 const loaded=reads;
 activate('analyze');let result=coordinator.sync();ck('Analyze mounts both views',result.financial===1&&result.budget&&owned()[0].attributes['data-m004-financial-owned']==='analyze'&&budgetSlot()?.parentNode===pages.analyze);
 ck('daily uses actual child allocation',textOf(budgetSlot()).some(x=>x.includes('Dining / 早餐 / ကော်ဖီ'))&&textOf(budgetSlot()).some(x=>x.includes('Spent 100 THB')));
 activate('cashflow');result=coordinator.sync();ck('Cash Flow removes daily panel',result.financial===1&&!result.budget&&!budgetSlot());
 activate('report');result=coordinator.sync();ck('Report shows verified paths',result.financial===1&&textOf(owned()[0]).some(x=>x.includes('ကော်ဖီ')));
 filter={accounts:['usd']};viewVersion++;result=coordinator.sync();ck('account filter excludes unrelated paths',result.financial===1&&textOf(owned()[0]).includes('No verified subcategories in this view.'));
 filter={};viewVersion++;
 activate('budget');result=coordinator.sync();ck('Budget uses real child wire output',!result.financial&&result.budget&&textOf(budgetSlot()).some(x=>x.includes('Allocated 150 THB')));
 activate('future');result=coordinator.sync();ck('Future reference remains 400 minus 350',result.budget&&textOf(budgetSlot()).includes('Difference 50 THB'));
 ck('page/filter changes reuse one snapshot',reads===loaded&&unchanged());
 nativeFault='future';ck('native forecast mismatch suppresses reference',!coordinator.sync().budget&&noViews());nativeFault='';
 activate('analyze');nativeFault='budget';result=coordinator.sync();ck('native budget mismatch does not hide valid financial view',result.financial===1&&!result.budget);nativeFault='';
 nativeFault='totals';result=coordinator.sync();ck('native totals mismatch hides financial decoration',!result.financial&&result.budget);nativeFault='row';ck('native row mismatch hides financial decoration',coordinator.sync().financial===0);nativeFault='';
 nativeFault='late';result=coordinator.sync();ck('late native version change clears both',!result.financial&&!result.budget&&noViews());nativeFault='';
 ck('fresh native paint restores both',coordinator.sync().financial===1&&!!budgetSlot());
 s.currency='USD';ck('currency change clears both before refresh',!coordinator.sync().financial&&noViews());
 ck('USD refresh preserves actual budgets',coordinator.refresh().budget&&textOf(budgetSlot()).some(x=>x.includes('USD')));
 s.currency='THB';fault='stale-budget';result=coordinator.refresh();ck('stale child budget hides only budget',result.financial===1&&!result.budget&&!budgetSlot());fault='';
 ck('refresh restores current child budget',coordinator.refresh().budget);
 live=false;ck('source invalidation clears mounted panels',!coordinator.sync().financial&&noViews());live=true;
 ck('explicit fresh reload',coordinator.refresh().financial===1);
 nativeFault='switch';ck('mid-paint generation change clears all',!coordinator.sync().financial&&noViews());
 ck('new generation reload',coordinator.refresh().financial===1);
 nativeFault='reenter';ck('reentrant sync invalidates outer paint',!coordinator.sync().financial&&noViews());
 ck('reentrant recovery needs fresh snapshot',coordinator.refresh().financial===1);
 coordinator.invalidate();ck('explicit invalidation removes only owned DOM',noViews()&&unchanged());
 s.pending=true;const count=reads;ck('pending prevents new source read',!coordinator.refresh().financial&&reads===count&&noViews());s.pending=false;
 s.realSession=true;ck('real session stays excluded',!coordinator.refresh().financial&&reads===count);s.realSession=false;
 ck('final fresh reload',coordinator.refresh().financial===1);
 coordinator.dispose();const end=reads;ck('disposed host cannot remount or read',!coordinator.refresh().financial&&noViews()&&unchanged()&&reads===end);
 return {total:out.length,passed:out.filter(x=>x.pass).length,results:out};
}
