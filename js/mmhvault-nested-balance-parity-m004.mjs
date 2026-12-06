/* M004 synthetic parity analysis of the reviewed production SQL and APP balance rules.
 * Exact decimal projection of the APP structural rules, NOT its JS Number runtime.
 * No live account access, no authorization boundary or production balance rewrite. */
import {exactLedgerAmount} from './mmhvault-nested-financial-contract-m004.mjs';
const fail=m=>{throw Error(m)};
const norm=v=>String(v??'').trim().toLowerCase();
function dec(v){
 if(v==null)return {n:0n,s:0};
 if(typeof v!=='string'||v.length>1024||! /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v))fail('Exact fixture decimal required');
 const [a,b='']=v.replace(/^-/,'').split('.');return {n:BigInt(a+b)*(v.startsWith('-')?-1n:1n),s:b.length};
}
function add(a,b){const s=Math.max(a.s,b.s);return {n:a.n*10n**BigInt(s-a.s)+b.n*10n**BigInt(s-b.s),s}}
const neg=a=>({n:-a.n,s:a.s}),sub=(a,b)=>add(a,neg(b));
const zero=()=>dec('0');
function text(a){const sign=a.n<0n?'-':'',n=(a.n<0n?-a.n:a.n).toString().padStart(a.s+1,'0'),v=a.s?n.slice(0,-a.s)+'.'+n.slice(-a.s):n;return sign+(a.s?v.replace(/0+$/,'').replace(/\.$/,''):v)}
const same=(a,b)=>sub(a,b).n===0n;
const linked=t=>t.category==='Investment'&&String(t.note||'').startsWith('Investment:');
const costs=r=>add(add(dec(r.amount),dec(r.fee)),dec(r.other_cost));
function rows(snapshot,owner){
 if(!snapshot||snapshot.syntheticOnly!==true||snapshot.ready!==true||snapshot.owner!==owner||typeof owner!=='string'||!owner||snapshot.isCurrent?.()!==true)fail('Current synthetic owner snapshot required');
 for(const key of ['transactions','investments','customInvestments']){
  const a=snapshot[key];if(!Array.isArray(a)||a.length>100000||a.some(r=>r?.user_id!==owner))fail('Invalid owner rows');
  const ids=new Set();for(const r of a){if(typeof r.id!=='string'||!r.id||ids.has(r.id))fail('Missing or duplicate fixture ID');ids.add(r.id)}
 }
 return snapshot;
}
function ledgerEffect(t,a){return sub(norm(t.to_account)===a?dec(t.to_amount):zero(),norm(t.from_account)===a?dec(t.from_amount):zero())}
export function compareSyntheticBalances({owner,account,snapshot,excludeTransactionId=null,excludeInvestmentId=null,excludeCustomId=null}){
 const s=rows(snapshot,owner),a=norm(account);if(!a)fail('Account required');
 for(const [id,key] of [[excludeTransactionId,'transactions'],[excludeInvestmentId,'investments'],[excludeCustomId,'customInvestments']])if(id!==null&&(typeof id!=='string'||!s[key].some(r=>r.id===id)))fail('Invalid exclusion');
 let app=zero(),db=zero(),linkedDelta=zero(),fallbackDelta=zero();const flags=new Set();
 for(const t of s.transactions){if(t.id===excludeTransactionId)continue;const v=ledgerEffect(t,a);db=add(db,v);
  if(linked(t)){linkedDelta=sub(linkedDelta,v);if(v.n!==0n)flags.add('linked-investment-ledger')}else app=add(app,v);
 }
 for(const i of s.investments){if(i.id===excludeInvestmentId)continue;const v=costs(i);
  const uiAccount=norm(i.source_account||(i.asset==='Gold'?'KPay':'OKX')),dbAccount=norm(i.source_account);
  if(uiAccount===a)app=sub(app,v);if(dbAccount===a)db=sub(db,v);
  if(uiAccount===a&&dbAccount!==a){fallbackDelta=sub(fallbackDelta,v);if(v.n!==0n)flags.add('legacy-default-account')}
 }
 for(const c of s.customInvestments){if(c.id===excludeCustomId)continue;if(norm(c.source_account)===a){const v=costs(c);app=sub(app,v);db=sub(db,v)}}
 if(!same(sub(app,db),add(linkedDelta,fallbackDelta)))fail('Unreconciled balance difference');
 if(s.isCurrent()!==true)fail('Stale snapshot');
 return {owner,account,appRuleBalance:text(app),databaseRuleBalance:text(db),difference:text(sub(app,db)),linkedDelta:text(linkedDelta),fallbackDelta:text(fallbackDelta),reasons:[...flags],equal:same(app,db)};
}
export function assessSyntheticSpend({owner,account,snapshot,amount,...exclusions}){
 const a=exactLedgerAmount(amount);if(a.units<=0n)fail('Positive amount required');
 const p=compareSyntheticBalances({owner,account,snapshot,...exclusions});
 const needed=dec(a.text),ui=dec(p.appRuleBalance),db=dec(p.databaseRuleBalance);
 // Existing UI guard uses 1e-9 and production trigger 0.0000005.
 // Exact arithmetic describes policy thresholds, not binary float runtime.
 const appAllows=sub(needed,add(ui,dec('0.000000001'))).n<=0n;
 const dbAllows=sub(needed,add(db,dec('0.0000005'))).n<=0n;
 const strictAllows=sub(needed,db).n<=0n&&sub(needed,ui).n<=0n;
 // Block candidate even if two known differences cancel numerically.
 const status=!p.equal||p.reasons.length?'balance-review-required':!strictAllows?(appAllows||dbAllows?'tolerance-review-required':'insufficient-balance'):'synthetic-compatible';
 return {...p,appAllows,dbAllows,strictAllows,status,allowCandidate:status==='synthetic-compatible'};
}
