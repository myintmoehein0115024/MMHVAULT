/* Read-only bridge from period net cashflow to the current Overview balance. */
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const name=v=>String(v??'').trim().toLowerCase();
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const amount=v=>v==null||v===''?0:typeof v==='boolean'?NaN:Number(v);
export function balanceBridge({scope,net,displayRate,snapshot,investmentSource,groupOf,isLinkedInvestment,owner}){
 if(!scope||!date(scope.start)||!date(scope.end)||scope.start>scope.end||
   ['accounts','categories','originalCurrencies'].some(k=>scope[k]?.length))return null;
 const factor=scope.currency==='USD'?1:displayRate(scope.currency);
 if(!finite(net)||!finite(factor)||factor<=0||!owner||snapshot?.owner!==owner||snapshot.verified!==true||
   !Array.isArray(snapshot.rows)||!snapshot.rows.every(r=>r?.user_id===owner)||
   !Array.isArray(snapshot.accounts)||investmentSource?.owner!==owner||investmentSource.ready!==true||
   investmentSource.customReady!==true||!Array.isArray(investmentSource.rows)||!Array.isArray(investmentSource.custom)||
   ![...investmentSource.rows,...investmentSource.custom].every(r=>r?.user_id===owner)||
   ![snapshot.cash,snapshot.cashRaw,snapshot.investments,snapshot.receivable].every(finite))return null;
 const accounts=new Map();
 for(const a of snapshot.accounts){const k=name(a.name);if(!k||accounts.has(k))return null;accounts.set(k,a.usdPerUnit)}
 const sums={opening:0,ordinary:0,investment:0,adjustments:0,loans:0,transfers:0,other:0,after:0};
 let valid=true;
 function add(kind,d,account,raw){
  const k=name(account),v=amount(raw);
  if(!finite(v)){valid=false;return}
  if(!accounts.has(k)||v===0)return;
  const rate=accounts.get(k);
  if(!date(d)||!finite(rate)||rate<=0||!finite(v*rate)){valid=false;return}
  const bucket=d<scope.start?'opening':d>scope.end?'after':kind;
  sums[bucket]+=v*rate;
 }
 for(const t of snapshot.rows){
  if(isLinkedInvestment(t))continue;
  const d=String(t.tx_date??'').slice(0,10),g=groupOf(t);
  const kind=t.category==='Data Adjustment'?'adjustments':t.type==='Transfer'?'transfers':
   g==='Loans'?'loans':t.category!=='Investment'&&((t.type==='Income'&&g==='Income')||(t.type==='Expense'&&['Expense','Personal'].includes(g)))?'ordinary':'other';
  add(kind,d,t.to_account,t.to_amount);
  add(kind,d,t.from_account,-amount(t.from_amount));
 }
 for(const [r,legacy] of [...investmentSource.rows.map(r=>[r,true]),...investmentSource.custom.map(r=>[r,false])]){
  const account=r.source_account||(legacy?(r.asset==='Gold'?'KPay':'OKX'):null);
  if(!account||r.amount==null||r.amount===''){valid=false;continue}
  add('investment',r.inv_date,account,-(amount(r.amount)+amount(r.fee)+amount(r.other_cost)));
 }
 if(!valid||!Object.values(sums).every(finite))return null;
 const netUSD=net/factor,fxScope=sums.ordinary-netUSD;
 const ledgerCash=sums.opening+sums.ordinary+sums.investment+sums.adjustments+sums.loans+sums.transfers+sums.other+sums.after;
 const unexplained=snapshot.cashRaw-ledgerCash,cashClamp=snapshot.cash-snapshot.cashRaw;
 const total=snapshot.cash+snapshot.investments+snapshot.receivable;
 const result={net:netUSD,opening:sums.opening,fxScope,investment:sums.investment,adjustments:sums.adjustments,
  loans:sums.loans,transfers:sums.transfers,other:sums.other,after:sums.after,unexplained,cashClamp,
  cash:snapshot.cash,portfolio:snapshot.investments,receivable:snapshot.receivable,total};
 if(!Object.values(result).every(v=>finite(v)&&finite(v*factor)))return null;
 return Object.fromEntries(Object.entries(result).map(([k,v])=>[k,v*factor]));
}
