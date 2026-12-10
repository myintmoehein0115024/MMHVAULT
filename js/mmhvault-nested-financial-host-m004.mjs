/* Synthetic-only, read-only financial UI host. Never mount on live APP.
 * The caller must sync on every owner, generation, source, filter or DOM change.
 * Native totals, filters, history, export and handlers are never replaced. */
const kinds=['history','analyze','cashflow','report'];
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const same=(a,b)=>stable(a)===stable(b);
const exact=v=>typeof v==='string'&&/^[1-9]\d{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n?v:typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):null;
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Number.EPSILON*16*Math.max(1,Math.abs(a),Math.abs(b));
const totals=['income','expense','individual','personal','net'];
const key=r=>exact(r?.id);
function match(c,p){
 if(c?.complete!==true||p?.status!=='complete'||c.currency!==p.currency||!Array.isArray(c.included)||!Array.isArray(p.rows)||c.included.length!==p.rows.length||!totals.every(k=>near(c.totals?.[k],p.totals?.[k])))return false;
 const index=new Map();for(const r of c.included){const id=key(r);if(!id||index.has(id))return false;index.set(id,r)}
 for(const r of p.rows){const id=key(r),x=index.get(id);if(!x||!['date','kind','group','category','account','currency'].every(k=>x[k]===r[k])||!near(x.amount,r.amount)||!near(x.nativeAmount,r.nativeAmount))return false;index.delete(id)}
 return index.size===0;
}
export function createM004FinancialHost({enabled=false,document:doc,scope,projection,readSurface}={}){
 if(enabled!==true)return Object.freeze({enabled:false,sync:()=>0,dispose(){}});
 if(!doc||typeof scope!=='function'||projection?.enabled!==true||typeof projection.prepare!=='function'||typeof readSurface!=='function')throw Error('Explicit isolated financial host required');
 let disposed=false,paint=0;const mounted=new Map();
 function identity(){const s=scope();return !disposed&&s?.syntheticOnly===true&&s.isolatedWorkspace===true&&s.realSession===false&&s.ready===true&&s.pending===false&&!s.conflict&&typeof s.owner==='string'&&s.owner.startsWith('synthetic-')&&s.configOwner===s.owner&&Number.isSafeInteger(s.generation)&&s.generation>=0?{owner:s.owner,generation:s.generation}:null}
 function clear(){for(const n of mounted.values())n.remove();mounted.clear()}
 const slot=k=>{const xs=doc.querySelectorAll('[data-m004-financial-fixture="'+k+'"]');return xs.length===1&&xs[0].isConnected&&xs[0].ownerDocument===doc&&!xs[0].closest('form')?xs[0]:null};
 const el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n};
 function build(k,p){
  const rollup=p.rollup,section=el('section');section.className='m004-financial-preview';section.setAttribute('data-m004-financial-owned',k);section.setAttribute('aria-label','Subcategory preview');
  const label={history:'Verified historical subcategories',analyze:'Expense subcategory breakdown',cashflow:'Subcategory cash flow',report:'Verified report paths'}[k];
  section.append(el('h3',label),el('p','Simulation only · existing totals unchanged'));
  const list=el('ul'),fmt=n=>new Intl.NumberFormat('en',{maximumFractionDigits:2,minimumFractionDigits:2}).format(n)+' '+rollup.currency;
  if(k==='analyze'||k==='cashflow'){
   const nodes=rollup.nodes.filter(n=>k!=='analyze'||['Expense','Personal'].includes(n.group));
   // Parent and child amounts overlap by design; never sum them into native totals.
   for(const n of nodes){const li=el('li',n.group+' / '+n.category+' / '+n.name+' · '+fmt(n.total)+' (includes descendants)'+(n.archived?' · Archived':''));li.setAttribute('data-depth',String(n.ids.length));list.append(li)}
  }else{
   // History/report are supplementary views of eligible financial rows only.
   for(const r of rollup.rows.filter(x=>x.status==='verified')){const li=el('li',r.date+' · '+r.label+' · '+fmt(r.amount));li.setAttribute('data-record-id',r.id);list.append(li)}
  }
  if(!list.children.length)section.append(el('p','No verified subcategories in this view.'));else section.append(list);
  return section;
 }
 function sync(){
  const ticket=++paint;clear();let initial;
  try{
   initial=identity();if(!initial)return 0;
   const current=()=>ticket===paint&&same(identity(),initial);
   for(const k of kinds){
    if(!current()){clear();return 0}
    const target=slot(k);if(!target)continue;
    const input=readSurface(k);
    if(!current()){clear();return 0}
    if(input?.owner!==initial.owner||input.generation!==initial.generation||typeof input.isCurrent!=='function'||input.isCurrent()!==true)continue;
    const bounds=JSON.parse(JSON.stringify(input.scope)),p=projection.prepare(bounds);
    if(!current()){clear();return 0}
    if(p?.status!=='ready'||p.owner!==initial.owner||p.generation!==initial.generation||!same(p.rollup?.scope,bounds)||!match(input.canonical,p.rollup)||input.isCurrent()!==true)continue;
    const node=build(k,p);
    if(!current()){clear();return 0}
    if(slot(k)!==target||input.isCurrent()!==true)continue;
    mounted.set(k,node);target.append(node);
   }
   if(!current()){clear();return 0}
   return mounted.size;
  }catch{clear();return 0}
 }
 return Object.freeze({enabled:true,sync,dispose(){disposed=true;paint++;clear()}});
}
