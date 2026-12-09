/* Review-only, default-closed native placement. Explicit synthetic workspace only. No write, network, storage, or automatic installation. */
export function createM004BudgetNativeHost({enabled=false,document:doc,scope,read,reportError=()=>{}}={}){
 const off=()=>Object.freeze({enabled:false,sync:()=>false,dispose:()=>{}});
 if(enabled!==true)return off();
 if(!doc||typeof scope!=="function"||typeof read!=="function")throw Error("Explicit isolated host required");
 let disposed=false,mounted=null;
 const scopeNow=()=>{
  const s=scope();
  return s?.syntheticOnly===true&&s.isolatedWorkspace===true&&s.realSession===false&&typeof s.owner==="string"&&s.owner.startsWith("synthetic-")&&s.configOwner===s.owner&&Number.isSafeInteger(s.epoch)&&s.epoch>=0&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s.month||"")&&/^[A-Z]{3}$/.test(s.currency||"")?s:null;
 };
 const key=s=>JSON.stringify([s.owner,s.epoch,s.month,s.currency]);
 const pages={
  budget:["budget","budgetCategoryListV110"],
  analyze:["cashflow-analyze","mmhCashflowV2ReleaseRoot"],
  future:["forecast","fc-budget-reference-m002"]
 };
 const loc=()=>{
  const active=Object.entries(pages).filter(([,a])=>doc.getElementById(a[0])?.classList.contains("active"));
  if(active.length!==1)return null;
  const [kind,[pageId,anchorId]]=active[0],page=doc.getElementById(pageId),anchor=doc.getElementById(anchorId);
  if(!anchor||!page.contains(anchor)||!anchor.isConnected||anchor.ownerDocument!==doc||!anchor.parentNode)return null;
  if(kind==="analyze"){
   const tab=anchor.querySelector('[data-action="tab"][data-key="analysis"][aria-pressed="true"]');
   if(!tab)return null;
  }
  return {kind,page,anchor};
 };
 function detach(){const m=mounted;mounted=null;m?.slot.remove()}
 const validNum=x=>typeof x==="number"&&Number.isFinite(x);
 const validAmount=x=>validNum(x)&&x>=0;
 const append=(host,tag,text,cls)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);host.append(e);return e};
 function draw(slot,kind,v,d,s){
  const amount=x=>validNum(x)?new Intl.NumberFormat("en",{maximumFractionDigits:2}).format(x)+" "+s.currency:"—";
  const title={budget:"Nested category budget",analyze:"Daily subcategory budget",future:"Subcategory budget reference"}[kind];
  append(slot,"h2",title);append(slot,"p","Isolated preview · read only","m004-budget-note");
  if(kind==="analyze"){
   if(!d||d.owner!==s.owner||d.currency!==s.currency||d.complete!==true||d.nonAdditive!==true||d.date?.slice(0,7)!==s.month||!Array.isArray(d.rows)||d.rows.length>2000)throw Error("Unverified daily view");
   for(const r of d.rows){
    if(!Array.isArray(r.path)||r.path.length>65||!r.path.every(x=>typeof x==="string")||!validAmount(r.limit)||!validAmount(r.spent)||!validNum(r.remaining))throw Error("Invalid daily row");
    const item=append(slot,"div",undefined,"m004-budget-row");
    append(item,"span",r.path.join(" / "));append(item,"strong",amount(r.remaining),r.remaining<0?"m004-budget-negative":"");
    append(item,"small","Spent "+amount(r.spent)+" · Daily limit "+amount(r.limit));
   }
   append(slot,"p","Parent and child amounts are not additive.","m004-budget-note");
   return;
  }
  if(kind==="future"){
   if(!v.future||!validAmount(v.future.planned)||!validAmount(v.future.forecastSpending))throw Error("Unverified future reference");
   append(slot,"p","Budget "+amount(v.future.planned));append(slot,"p","Forecast spending "+amount(v.future.forecastSpending));append(slot,"p","Difference "+amount(v.future.planned-v.future.forecastSpending));
   append(slot,"p","Child allocations are included in parent limits.","m004-budget-note");return;
  }
  let count=0;
  for(const group of v.groups){
   if(!["Expense","Personal"].includes(group.group)||!Array.isArray(group.rows))throw Error("Invalid group");
   append(slot,"h3",group.group);
   for(const row of group.rows){
    if(++count>3024||typeof row.name!=="string"||!Array.isArray(row.roots)||!validAmount(row.childAllocated)||!validAmount(row.childUnallocated))throw Error("Invalid budget row");
    const section=append(slot,"div",undefined,"m004-budget-row");
    append(section,"strong",row.name);append(section,"small","Allocated "+amount(row.childAllocated)+" · Unallocated "+amount(row.childUnallocated));
    function walk(n,depth){
     if(++count>3024||depth>64||typeof n.name!=="string"||!Array.isArray(n.children)||!validAmount(n.spent)||!(n.planned===null||validAmount(n.planned)))throw Error("Invalid child");
     const item=append(section,"div",undefined,"m004-budget-row m004-budget-child");item.style.marginInlineStart=Math.min(depth,4)*8+"px";
     append(item,"span",n.name+(n.archived?" · Archived":""));append(item,"strong",amount(n.planned));append(item,"small","Spent "+amount(n.spent));for(const c of n.children)walk(c,depth+1)
    }
    for(const root of row.roots)for(const n of root.children)walk(n,1);
   }
  }
 }
 function sync(){
  if(disposed)return false;
  try{
   const s=scopeNow(),l=s&&loc();
   if(!s||!l){detach();return false}
   const snapshot=read(l.kind);
   if(!snapshot||snapshot.status!=="ready"||snapshot.syntheticOnly!==true||snapshot.owner!==s.owner||snapshot.epoch!==s.epoch||snapshot.month!==s.month||snapshot.currency!==s.currency||snapshot.view?.owner!==s.owner||snapshot.view?.month!==s.month||snapshot.view?.currency!==s.currency||snapshot.view?.childBudgetStatus!=="ready"||!Array.isArray(snapshot.view.groups)){detach();return false}
   const now=scopeNow(),next=loc();
   if(!now||key(now)!==key(s)||!next||next.anchor!==l.anchor||next.kind!==l.kind){detach();return false}
   if(mounted&&(mounted.key!==key(s)||mounted.anchor!==l.anchor||mounted.kind!==l.kind||!mounted.slot.isConnected))detach();
   // Draw off-DOM. Never clear or replace native content, forms or handlers.
   const slot=doc.createElement("section");slot.className=l.kind==="analyze"?"cfv2-card m004-budget-native":l.kind==="future"?"fc-panel m004-budget-native":"m004-budget-native";
   slot.id="mmhM004BudgetNativeSlot";slot.setAttribute("data-m004-synthetic","");slot.setAttribute("aria-label","Synthetic read-only budget preview");
   draw(slot,l.kind,snapshot.view,snapshot.daily,s);
   const final=scopeNow();if(!final||key(final)!==key(s)||loc()?.anchor!==l.anchor){detach();return false}
   if(mounted){mounted.slot.replaceWith(slot)}else{if(doc.getElementById(slot.id))throw Error("Native slot collision");l.anchor.after(slot)}
   mounted={slot,anchor:l.anchor,key:key(s),kind:l.kind};return true;
  }catch(e){detach();try{reportError(e)}catch{}return false}
 }
 return Object.freeze({enabled:true,sync,dispose(){disposed=true;detach()}});
}
