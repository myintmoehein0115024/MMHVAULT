/* Browser-only Budget preferences and unsaved drafts. No DB, network, auth or save port. */
const draftMemory=new Map(),groupMemory=new Map();
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const code=s=>typeof s==='string'&&/^[A-Z]{3}$/.test(s);
const leaf=s=>typeof s==='string'&&s.length>0&&s.length<=1600;
const object=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const id=s=>typeof s==='string'&&/^(personal|fixed|family|custom-[0-9]+)$/.test(s);
const groupDefaults=()=>({version:1,groups:[{id:'personal',name:null},{id:'fixed',name:null},{id:'family',name:null}],assignments:{}});
const binding=s=>uuid(s?.owner)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s.month)&&code(s.accountingCurrency)&&Number.isSafeInteger(s.categoryRevision)&&s.categoryRevision>0&&(s.token===null||uuid(s.token))?{owner:s.owner,month:s.month,accountingCurrency:s.accountingCurrency,categoryRevision:s.categoryRevision,token:s.token}:null;
const match=(a,b)=>object(a)&&Object.keys(b).every(k=>a[k]===b[k]);
const validEdits=a=>Array.isArray(a)&&a.length<=2200&&new Set(a.map(e=>e?.id)).size===a.length&&a.every(e=>object(e)&&leaf(e.id)&&code(e.currency)&&Number.isSafeInteger(e.amountMinor)&&e.amountMinor>=0);
function read(storage,memory,key){if(memory.has(key))return memory.get(key);try{const v=storage()?.getItem(key);if(v!==null&&v!==undefined)return JSON.parse(v)}catch{}return null}
function write(storage,memory,key,value){try{const s=storage();if(s){if(value===null)s.removeItem(key);else s.setItem(key,JSON.stringify(value));memory.delete(key);return true}}catch{}memory.set(key,value);while(memory.size>36)memory.delete(memory.keys().next().value);return false}
export function createBudgetDraftCacheR169(storage=()=>globalThis.sessionStorage){
 const key=b=>'mmhvault_budget_draft_r169_'+b.owner+'_'+b.month;
 return Object.freeze({
  read(scope){const b=binding(scope);if(!b)return {status:'unavailable',edits:[]};const r=read(storage,draftMemory,key(b));if(!r)return {status:'empty',edits:[]};if(r.version!==1||!match(r.binding,b)||!validEdits(r.edits))return {status:'stale',edits:[]};return {status:'restored',edits:r.edits.map(e=>({...e}))}},
  write(scope,edits){const b=binding(scope);if(!b||!validEdits(edits))return false;const r={version:1,binding:b,edits:edits.map(e=>({id:e.id,amountMinor:e.amountMinor,currency:e.currency}))};if(JSON.stringify(r).length>500000)return false;return write(storage,draftMemory,key(b),edits.length?r:null)},
  clear(scope){const b=binding(scope);if(!b)return false;const r=read(storage,draftMemory,key(b));return r&&match(r.binding,b)?write(storage,draftMemory,key(b),null):false}
 });
}
function normalizeGroups(raw){
 if(!object(raw)||raw.version!==1||!Array.isArray(raw.groups)||raw.groups.length>24||!object(raw.assignments)||Object.keys(raw.assignments).length>2200)return groupDefaults();
 const groups=raw.groups.filter(g=>object(g)&&id(g.id)&&(g.id.startsWith('custom-')?typeof g.name==='string'&&g.name.trim().length>0&&g.name.length<=48:g.name===null)).map(g=>({id:g.id,name:g.name}));
 if(new Set(groups.map(g=>g.id)).size!==groups.length||!['personal','fixed','family'].every(x=>groups.some(g=>g.id===x)))return groupDefaults();
 return {version:1,groups,assignments:Object.fromEntries(Object.entries(raw.assignments).filter(([k,v])=>leaf(k)&&groups.some(g=>g.id===v)))};
}
export function createBudgetGroupPreferencesR169(owner,storage=()=>globalThis.localStorage){
 if(!uuid(owner))return null;const key='mmhvault_budget_groups_r169_'+owner;
 return Object.freeze({read:()=>normalizeGroups(read(storage,groupMemory,key)),write(config){const v=normalizeGroups(config);if(JSON.stringify(v).length>500000)return false;write(storage,groupMemory,key,v);return true}});
}
