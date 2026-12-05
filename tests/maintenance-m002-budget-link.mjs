import assert from 'node:assert/strict';
import {budgetDisplayCurrency,convertBudgetDisplay,budgetIncomeAllocation,futureBudgetComparison,convertBudgetDraft} from '../js/mmhvault-budget-link-m002.mjs';
const owner='mock-a',rates={USD:1,THB:35,JPY:150},rate=c=>rates[c]??null;
const codes=['USD','THB','JPY','MMK','SGD'];
const base={owner,verifiedOwner:owner,codes};
assert.equal(budgetDisplayCurrency({...base,defaultCurrency:'JPY'}),'JPY');
assert.equal(budgetDisplayCurrency({...base,preference:'SGD',defaultCurrency:'JPY'}),'SGD');
assert.equal(budgetDisplayCurrency({...base,preference:'ZZZ',defaultCurrency:'THB'}),'THB');
assert.equal(budgetDisplayCurrency({...base,verifiedOwner:'mock-b'}),null);
assert.equal(convertBudgetDisplay(350,'THB','USD',rate),10);
assert.equal(convertBudgetDisplay(350,'THB','JPY',rate),1500);
assert.equal(convertBudgetDisplay(25,'MMK','MMK',rate),25);
assert.equal(convertBudgetDisplay(25,'THB','MMK',rate),null);
assert.equal(convertBudgetDisplay(null,'THB','USD',rate),null);
let active=true;
const rows=[
 {user_id:owner,id:1,tx_date:'2026-12-05',type:'Income',group:'Income',to_account:'THB',to_amount:40000,category:'Salary'},
 {user_id:owner,id:2,tx_date:'2026-12-06',type:'Expense',group:'Expense',from_account:'THB',from_amount:1180,category:'Dining'},
 {user_id:owner,id:3,tx_date:'2026-12-06',type:'Expense',group:'Personal',from_account:'THB',from_amount:500,category:'Other'},
 {user_id:owner,id:4,tx_date:'2026-12-06',type:'Income',group:'Loans',to_account:'THB',to_amount:99999,category:'Loan'},
 {user_id:owner,id:5,tx_date:'2026-11-30',type:'Income',group:'Income',to_account:'THB',to_amount:10000,category:'Salary'},
 {user_id:owner,id:6,tx_date:'2026-12-06',type:'Expense',group:'Expense',from_account:'THB',from_amount:900,category:'Investment'}
];
const snapshot={owner,ready:true,isCurrent:()=>active,rows,currencies:codes,accountRate:a=>({currency:a,perUsd:rate(a)}),displayRate:rate,groupOf:t=>t.group,isLinkedInvestment:()=>false};
const budget={user_id:owner,budget_month:'2026-12-01',currency:'THB',monthly_amount:25000,category_budgets:{Dining:15000,Other:10000}};
const saved=JSON.stringify(budget);
const args={snapshot,owner,month:'2026-12',currency:'THB',budgetLoaded:true,budget};
const near=(a,b)=>assert(Math.abs(a-b)<1e-8);
const p=budgetIncomeAllocation(args);
near(p.income,40000);near(p.spent,1180);near(p.otherExpense,500);near(p.budgetRemaining,23820);near(p.unallocatedIncome,15000);near(p.budgetShare,.625);near(p.spentShare,.0295);near(p.unallocatedShare,.375);
near(p.categories[0].budgetShare,.6);near(p.categories[0].incomeShare,.375);near(p.categories[0].spent,1180);
const usd=budgetIncomeAllocation({...args,currency:'USD'});near(usd.budgetShare,.625);near(usd.unallocatedIncome,15000/35);
assert.equal(JSON.stringify(budget),saved);
assert.equal(budgetIncomeAllocation({...args,budgetLoaded:false}).budgetState,'unavailable');
assert.equal(budgetIncomeAllocation({...args,budget:null}).budgetState,'not-set');
assert.equal(budgetIncomeAllocation({...args,budget:{...budget,user_id:'other'}}).budgetState,'unavailable');
assert.equal(budgetIncomeAllocation({...args,budget:{...budget,budget_month:'2026-11-01'}}).budgetState,'unavailable');
assert.equal(budgetIncomeAllocation({...args,budget:{...budget,monthly_amount:0}}).budgetShare,null);
const empty=budgetIncomeAllocation({...args,snapshot:{...snapshot,rows:[]}});assert.equal(empty.income,0);assert.equal(empty.budgetShare,null);assert.equal(empty.unallocatedIncome,-25000);
const deficit=budgetIncomeAllocation({...args,budget:{...budget,monthly_amount:50000}});near(deficit.budgetShare,1.25);near(deficit.unallocatedIncome,-10000);
assert.equal(budgetIncomeAllocation({...args,budget:{...budget,currency:'MMK'}}).budgetState,'missing-rate');
const missing=budgetIncomeAllocation({...args,snapshot:{...snapshot,rows:[...rows,{...rows[0],to_account:'MMK'}]}});assert.equal(missing.income,null);assert.equal(missing.budgetShare,null);assert.equal(missing.spent,null);
assert.equal(budgetIncomeAllocation({...args,month:'2026-13'}),null);
assert.equal(budgetIncomeAllocation({...args,snapshot:{...snapshot,rows:[...rows,{...rows[0],user_id:'other'}]}}),null);
active=false;assert.equal(budgetIncomeAllocation(args),null);
console.log('PASS: M002 read-only display FX, month scope, verified owner, missing FX, no income, deficit and category/income allocation');

active=true;
const forecast={owner,month:'2026-12',incomeUsd:40000/35,personalUsd:20000/35};
const futureArgs={...args,forecast};
const compared=futureBudgetComparison(futureArgs);
near(compared.income,40000);near(compared.personal,20000);near(compared.personalShare,.5);near(compared.budgetShare,.625);near(compared.difference,5000);
assert.equal(compared.budgetState,'set');
near(futureBudgetComparison({...futureArgs,currency:'JPY'}).budgetShare,.625);
assert.equal(futureBudgetComparison({...futureArgs,forecast:{...forecast,incomeUsd:0}}).budgetShare,null);
assert.equal(futureBudgetComparison({...futureArgs,forecast:{...forecast,personalUsd:null}}).difference,null);
assert.equal(futureBudgetComparison({...futureArgs,forecast:{...forecast,owner:'other'}}),null);
assert.equal(futureBudgetComparison({...futureArgs,forecast:{...forecast,month:'2027-01'}}),null);
assert.equal(futureBudgetComparison({...futureArgs,budgetLoaded:false}).budgetState,'unavailable');
assert.equal(futureBudgetComparison({...futureArgs,budget:null}).budgetState,'not-set');
assert.equal(futureBudgetComparison({...futureArgs,budget:{...budget,budget_month:'2026-11-01'}}).budgetState,'unavailable');
assert.equal(futureBudgetComparison({...futureArgs,budget:{...budget,currency:'MMK'}}).budgetState,'missing-rate');
near(futureBudgetComparison({...futureArgs,forecast:{...forecast,personalUsd:30000/35}}).difference,-5000);
assert.equal(JSON.stringify(budget),saved);
const draft=Object.freeze({currency:'THB',monthly:350,categories:Object.freeze({Dining:175,Other:35})});
const converted=convertBudgetDraft({draft,to:'JPY',codes,rate});
assert.equal(converted.currency,'JPY');near(converted.monthly,1500);near(converted.categories.Dining,750);
assert.equal(convertBudgetDraft({draft,to:'MMK',codes,rate}),null);
assert.equal(convertBudgetDraft({draft,to:'ZZZ',codes,rate}),null);
assert.equal(convertBudgetDraft({draft:{...draft,categories:{Dining:-1}},to:'JPY',codes,rate}),null);
assert.equal(draft.monthly,350);assert.equal(draft.currency,'THB');
active=false;assert.equal(futureBudgetComparison(futureArgs),null);
console.log('PASS: M002 future comparison, no automatic application, identity and month checks, safe atomic currency conversion');
