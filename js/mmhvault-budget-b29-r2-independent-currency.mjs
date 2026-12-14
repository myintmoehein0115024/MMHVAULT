/* B29 R2 isolated multi-currency leaf model; no network, DB writes, or runtime imports. Accounting amounts are compatibility projections, not original values. */
export function projectIndependentBudgetB29({scope,rollup,metadata=null,edits=[],displayCurrency,codes,rates,accountingOnly=false}={}){
 const fail=reason=>({status:'unavailable',reason,writeEnabled:false});
 try{
  const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const own=(o,k)=>Object.hasOwn(o,k);
  const safe=n=>Number.isSafeInteger(n)&&n>=0;
  const add=(a,b)=>{const n=a+b;if(!safe(n))throw Error('amount overflow');return n};
  const sum=xs=>xs.reduce(add,0);
  const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
  const code=x=>typeof x==='string'&&/^[A-Z]{3}$/.test(x)&&codes.includes(x);
  if(!obj(scope)||!uuid(scope.owner)||!uuid(scope.token)||! /^\d{4}-(0[1-9]|1[0-2])$/.test(scope.month)||!safe(scope.categoryRevision)||scope.categoryRevision<1||!Array.isArray(codes)||!code(scope.accountingCurrency)||!code(displayCurrency)||!obj(rates)||!Array.isArray(edits))return fail('invalid scope');
  if(!obj(rollup)||rollup.status!=='preview-ready'||rollup.writeEnabled!==false||!Array.isArray(rollup.review)||rollup.review.length||!Array.isArray(rollup.groups)||rollup.groups.length!==2||!['Expense','Personal'].every(g=>rollup.groups.filter(x=>x.group===g).length===1))return fail('verified leaf rollup required');
  const decimal=n=>{
   if(typeof n!=='number'||!Number.isFinite(n)||n<=0||n>1e12)throw Error('rate unavailable');
   const m=String(n).match(/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i);if(!m)throw Error('invalid rate');
   const d=BigInt(m[1]+(m[2]||'')),scale=(m[2]||'').length-Number(m[3]||0);if(scale>18)throw Error('rate precision unsupported');
   return scale<0?{n:d*10n**BigInt(-scale),d:1n}:{n:d,d:10n**BigInt(scale)};
  };
  const rate=c=>decimal(c==='USD'?1:own(rates,c)?rates[c]:null);
  const convert=(n,source,target)=>{
   if(!safe(n)||!code(source)||!code(target))throw Error('invalid amount or currency');
   if(source===target||n===0)return n;
   const s=rate(source),t=rate(target),num=t.n*s.d,den=s.n*t.d;
   const result=(2n*BigInt(n)*num+den)/(2n*den);
   if(result>BigInt(Number.MAX_SAFE_INTEGER))throw Error('amount overflow');return Number(result);
  };
  const leaves=new Map(),savedAccounting=new Map(),seen=new Set();
  function inspect(n,depth=0,inactive=false){
   if(!obj(n)||typeof n.id!=='string'||!n.id||n.id.length>1600||seen.has(n.id)||seen.size>=2200||depth>64||typeof n.archived!=='boolean'||!safe(n.amountMinor)||!Array.isArray(n.children))throw Error('invalid node');
   seen.add(n.id);const hidden=inactive||n.archived;
   if(hidden&&n.amountMinor!==0)throw Error('archive unresolved');
   const child=n.children.map(c=>inspect(c,depth+1,hidden));
   if(child.length&&sum(child)!==n.amountMinor)throw Error('parent mismatch');
   if(!child.length&&!hidden){if(n.editable!==true)throw Error('leaf not editable');leaves.set(n.id,{amountMinor:n.amountMinor,currency:scope.accountingCurrency});savedAccounting.set(n.id,n.amountMinor);}
   return n.amountMinor;
  }
  for(const g of rollup.groups){if(!Array.isArray(g.rows)||!safe(g.amountMinor)||sum(g.rows.map(n=>inspect(n)))!==g.amountMinor)throw Error('group mismatch');}
  if(sum(rollup.groups.map(g=>g.amountMinor))!==rollup.monthlyMinor)throw Error('monthly mismatch');
  const binding={owner:scope.owner,month:scope.month,token:scope.token,categoryRevision:scope.categoryRevision,accountingCurrency:scope.accountingCurrency};
  const validEntry=e=>obj(e)&&Object.keys(e).length===2&&safe(e.amountMinor)&&code(e.currency);
  if(metadata!==null){
   if(!obj(metadata)||metadata.version!==1||!obj(metadata.binding)||Object.keys(binding).some(k=>metadata.binding[k]!==binding[k])||!obj(metadata.leaves)||Object.keys(metadata.leaves).length!==leaves.size)return fail('metadata scope or mapping changed');
   for(const [id,entry] of Object.entries(metadata.leaves)){if(!leaves.has(id)||!validEntry(entry))return fail('invalid original leaf');leaves.set(id,{...entry});}
  }
  if(accountingOnly===true&&displayCurrency!==scope.accountingCurrency)return fail('invalid accounting projection');
  const before=new Map(leaves),edited=new Set();
  for(const e of edits){if(!obj(e)||!leaves.has(e.id)||edited.has(e.id)||!validEntry({amountMinor:e.amountMinor,currency:e.currency}))return fail('invalid leaf edit');edited.add(e.id);leaves.set(e.id,{amountMinor:e.amountMinor,currency:e.currency});}
  const visit=n=>{
   if(n.archived)return null;
   const children=n.children.map(visit).filter(Boolean);
   if(n.children.length){return {id:n.id,original:null,accountingMinor:sum(children.map(c=>c.accountingMinor)),displayMinor:sum(children.map(c=>c.displayMinor)),children};}
   const original=leaves.get(n.id);if(!original)throw Error('missing leaf');
   const prior=before.get(n.id),unchanged=prior.amountMinor===original.amountMinor&&prior.currency===original.currency;
   const accountingMinor=accountingOnly===true&&unchanged?savedAccounting.get(n.id):convert(original.amountMinor,original.currency,scope.accountingCurrency);
   if(original.amountMinor>0&&accountingMinor===0)throw Error('accounting amount below precision');
   return {id:n.id,original:{...original},accountingMinor,displayMinor:accountingOnly===true?accountingMinor:convert(original.amountMinor,original.currency,displayCurrency),children:[]};
  };
  const groups=rollup.groups.map(g=>{const rows=g.rows.map(visit).filter(Boolean);return {group:g.group,rows,accountingMinor:sum(rows.map(n=>n.accountingMinor)),displayMinor:sum(rows.map(n=>n.displayMinor))}});
  const candidate={version:1,binding,leaves:Object.fromEntries(leaves)};
  if(JSON.stringify(candidate).length*3>500000)return fail('metadata size');
  return {status:'candidate-ready',writeEnabled:false,accountingCurrency:scope.accountingCurrency,displayCurrency,metadata:candidate,groups,accountingMinor:sum(groups.map(g=>g.accountingMinor)),displayMinor:sum(groups.map(g=>g.displayMinor))};
 }catch(e){return fail(e.message||'invalid candidate')}
}
