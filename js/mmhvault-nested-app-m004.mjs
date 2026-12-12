/* M004 V11 host integration candidate. No live transport is installed.
 * Only an explicitly injected synthetic test port may be used in this revision.
 * Never pass real ledger payloads or expose a simulated success as a saved entry. */
import {normalizePersistedHierarchy,pathFor,storedLinkMatches} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readNestedConfig,nestedLevels,captureNestedIntent,changeNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {categoryTree} from './mmhvault-nested-categories-m004.mjs';
import {exactTransactionId,recoverAtomicSave} from './mmhvault-nested-atomic-save-m004.mjs';
const fail=m=>{throw Error(m)},copy=x=>JSON.parse(JSON.stringify(x));
const key=x=>JSON.stringify([x.type,x.transaction,x.category]);
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export function historyNestedLabel({owner,graph,nested,row}){
 const fallback=String(row?.category||row?.type||'');
 if(!owner||row?.user_id!==owner)return {status:'unavailable',label:''};
 try{
  const id=exactTransactionId(typeof row.id==='number'&&Number.isSafeInteger(row.id)&&row.id>0?String(row.id):row.id);
  const c=readNestedConfig(nested,owner),link=c.links.find(x=>x.recordId===id);
  if(!link)return {status:'legacy',label:fallback};
  if(row.type!==link.canonical.type||row.category!==link.canonical.category||!storedLinkMatches(graph,owner,id,link.ids,link.canonical))return {status:'unverified',label:fallback};
  return {status:'verified',label:[link.canonical.category,...link.path.map(x=>x.name)].join(' → ')};
 }catch{return {status:'unverified',label:fallback}}
}
export function createNestedAppBridge({scope,port=null,newId}={}){
 // Production integration is intentionally disabled and has no user data access.
 if(port===null)return Object.freeze({enabled:false,refresh:()=>null,reset:()=>{},blocksNativeSubmit:()=>false,historyLabel:()=>null});
 if(port.syntheticOnly!==true||typeof scope!=='function'||typeof newId!=='function'||!['read','manage','save','receipt','confirmed'].every(k=>typeof port[k]==='function'))fail('Synthetic-only host required');
 let owner='',graph=null,nested=null,selectedRoot=null,selected=[],memory=new Map(),pending=null,busy=false,epoch=0,readTicket=0,status='idle';
 function reset(){epoch++;readTicket++;owner='';graph=null;nested=null;selectedRoot=null;selected=[];memory.clear();pending=null;status='idle'}
 function identity(){const s=scope();if(!s||s.syntheticOnly!==true||!token(s.owner)||s.configOwner!==s.owner||!s.ready||s.conflict){reset();fail('Synthetic owner not ready')}
  if(owner&&owner!==s.owner)reset();owner=s.owner;return s;}
 function current(s=identity()){
  graph=normalizePersistedHierarchy(s.graph,owner);if(!graph||!nested)fail('Load verified nested configuration first');
  const ids=s.ids;if(!ids||!['type','transaction','category'].every(k=>typeof ids[k]==='string'&&ids[k])){selectedRoot=null;selected=[];return null}
  const root={type:ids.type,transaction:ids.transaction,category:ids.category};
  pathFor(graph,owner,root.type,root.transaction,root.category);
  if(!selectedRoot||key(root)!==key(selectedRoot)){if(selectedRoot)memory.set(key(selectedRoot),selected);selectedRoot=root;selected=memory.get(key(root))||[]}
  const levels=nestedLevels(nested,owner,graph,root,selected);selected=levels.ids;memory.set(key(root),selected);
  return {root,levels:levels.levels,ids:[...selected],revision:nested.revision};
 }
 function guard(who,g){if(epoch!==g)fail('Session changed');const s=identity();if(s.owner!==who||epoch!==g)fail('Session changed');return s}
 async function refresh(){
  const s=identity(),who=owner,g=epoch;if(busy||pending)fail('Resolve pending operation first');const ticket=++readTicket;const value=await port.read(who);const latest=guard(who,g);
  if(ticket!==readTicket||busy||pending)fail('Superseded read');const next=readNestedConfig(value,who);if(nested&&next.revision<nested.revision)fail('Stale configuration read');
  nested=next;return current(latest);
 }
 function view(){const v=current();return v?{...v,owner,status,busy,hasPending:!!pending}:null}
 function roots(){const s=identity(),g=normalizePersistedHierarchy(s.graph,owner);if(!g)return [];
  return g.categories.flatMap(c=>{const t=g.transactions.find(x=>x.id===c.parentId),p=g.types.find(x=>x.id===t?.parentId);if(!p||!t||c.archived||t.archived||p.archived)return [];
   const ids={type:p.id,transaction:t.id,category:c.id};try{pathFor(g,owner,p.id,t.id,c.id);return [{ids,label:[p.label,t.label,c.label].join(' / ')}]}catch{return []}})}
 function tree(root){const s=identity(),g=normalizePersistedHierarchy(s.graph,owner);pathFor(g,owner,root.type,root.transaction,root.category);
  if(!nested)fail('Load first');const part=nested.roots.find(x=>key(x.ids)===key(root));return part?categoryTree(part.tree,owner):categoryTree({owner,nodes:[]},owner)}
 function choose(level,id){if(busy||pending)fail('Operation pending');const v=current(),row=v?.levels[level];if(!row||!Number.isSafeInteger(level)||level<0||id!==null&&!row.options.some(x=>x.id===id))fail('Invalid choice');selected=[...selected.slice(0,level),...(id===null?[]:[id])];return view()}
 async function change(root,action){
  if(busy||pending)fail('Operation pending');const s=identity(),who=owner,g=epoch;if(!nested)fail('Load first');
  pathFor(normalizePersistedHierarchy(s.graph,owner),owner,root.type,root.transaction,root.category);
  const expected=changeNestedConfig(nested,who,normalizePersistedHierarchy(s.graph,who),root,action),revision=nested.revision;
  readTicket++;busy=true;try{const result=await port.manage(who,{operationId:newId(),expectedRevision:revision,ids:copy(root),action:copy(action)});guard(who,g);
   const next=readNestedConfig(await port.read(who),who);guard(who,g);
   if(!result||result.owner!==who||result.revision!==revision+1||stable(next)!==stable(expected))fail('Manage readback unverified');
   nested=next;status='manage-verified';return view()
  }catch(e){if(epoch===g){nested=null;status='reload-required'}throw e}finally{busy=false}
 }
 async function recover(){
  if(!pending||busy)fail('No recoverable operation');const s=identity(),who=owner,g=epoch;if(!pending||pending.owner!==who)fail('Operation owner changed');
  const expected=copy(pending);readTicket++;busy=true;
  try{const result=await recoverAtomicSave({currentOwner:()=>scope()?.owner,configOwner:()=>scope()?.configOwner,expectedOwner:who,operationId:expected.command.operationId,readReceipt:id=>port.receipt(who,id),readConfirmed:id=>port.confirmed(who,id)});
   guard(who,g);if(result.status==='verified'){
    if(stable(result.receipt.path)!==stable(expected.intent.path)||stable(result.receipt.ids)!==stable(expected.intent.ids)||stable(result.receipt.canonical)!==stable(expected.intent.canonical)){status='unverified';return {status}}
    const next=readNestedConfig(await port.read(who),who);guard(who,g);if(next.revision<result.receipt.revision)fail('Stale recovery read');nested=next;pending=null;status='verified-simulation';return {status,receipt:result.receipt}
   }status=result.status;return result
  }finally{busy=false}
 }
 async function saveSimulation(){
  if(busy||pending)fail('Resolve pending operation first');const s=identity(),v=current(s);if(!v)fail('Select a valid root');
  const who=owner,g=epoch,intent=captureNestedIntent(nested,who,graph,v.root,v.ids);
  const command={operationId:newId(),expectedRevision:v.revision,ids:copy(v.root),path:[...v.ids],fixturePayload:'M004 synthetic entry'};
  pending={owner:who,command,intent};readTicket++;busy=true;status='pending';
  try{await port.save(who,copy(command));guard(who,g)}
  catch(e){if(epoch!==g)return {status:'session-changed'};if(scope()?.owner!==who){reset();return {status:'session-changed'}}return {status:'pending'}}
  finally{busy=false}
  return recover()
 }
 return {enabled:true,newNodeId:()=>newId(),refresh,reset,view,roots,tree,choose,change,saveSimulation,recover,pending:()=>{try{identity();return pending?copy(pending):null}catch{return null}},
  // Synthetic mode may NEVER submit native financial form, including empty paths.
  blocksNativeSubmit:()=>true,
  historyLabel:row=>{try{identity();return historyNestedLabel({owner,graph:normalizePersistedHierarchy(scope().graph,owner),nested,row})}catch{return null}}};
}
export function mountM004HostFields({bridge,host,managerHost,historyHost,readRows=()=>[],onError=()=>{}}){
 if(!bridge?.enabled)return ()=>{};if(!host||!managerHost||!historyHost)fail('Missing integration host');
 const d=host.ownerDocument;if(managerHost.ownerDocument!==d||historyHost.ownerDocument!==d)fail('Host document mismatch');
 const el=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
 let active=true,managerRoot=null,expanded=new Set(),parent=null,rename=null;let render;
 const btn=(label,fn)=>{const n=el('button',label,'mmh-hier-btn');n.type='button';n.addEventListener('click',()=>{if(!active)return;Promise.resolve().then(fn).then(()=>{if(active)render()}).catch(e=>{onError(e);if(active)render()})});return n};
 const field=(label,input)=>{const n=el('label',null,'m004-field');n.append(el('span',label),input);return n};
 const select=options=>{const n=el('select');for(const [v,label] of options){const o=el('option',label);o.value=v;n.append(o)}return n};
 render=()=>{
  if(!active)return;host.replaceChildren();managerHost.replaceChildren();historyHost.replaceChildren();
  try{
   const v=bridge.view();if(!v)return;
   const roots=bridge.roots();
   if(!managerRoot||!roots.some(r=>key(r.ids)===key(managerRoot))){managerRoot=v.root;parent=null;rename=null;expanded.clear()}
   managerHost.append(el('h4','Subcategory · test only'));
   const rs=select(roots.map((r,i)=>[String(i),r.label]));rs.value=String(roots.findIndex(r=>key(r.ids)===key(managerRoot)));
   rs.addEventListener('change',()=>{if(!active)return;managerRoot=roots[Number(rs.value)]?.ids||v.root;parent=null;rename=null;expanded.clear();render()});
   managerHost.append(field('Category',rs));
   const t=bridge.tree(managerRoot),partition=t.serialize().nodes,treeRoot={type:'Expense',transaction:'Nested',category:'Root'};
   if(parent&&!t.isActive(parent))parent=null;if(rename&&!t.isActive(rename))rename=null;
   const draw=(p,depth)=>{for(const n of t.children(treeRoot,p,{includeArchived:true})){
    const row=el('div',null,'m004-row');row.style.paddingInlineStart=Math.min(depth,6)*12+'px';
    const children=t.children(treeRoot,n.id,{includeArchived:true}),toggle=btn(expanded.has(n.id)?'−':'+',()=>{expanded.has(n.id)?expanded.delete(n.id):expanded.add(n.id)});toggle.disabled=!children.length;toggle.setAttribute('aria-label','Expand '+n.name);
    const child=btn('+ Child',()=>{parent=n.id;rename=null;expanded.add(n.id)});child.disabled=!t.isActive(n.id);
    const edit=btn('Rename',()=>{rename=n.id;parent=null});edit.disabled=!t.isActive(n.id);
    const archive=btn(n.archived?'Restore':'Archive',()=>bridge.change(managerRoot,{kind:n.archived?'restore':'archive',id:n.id}));archive.disabled=n.archived?n.parent!==null&&!t.isActive(n.parent):!t.isActive(n.id);
    const order=partition.filter(x=>x.parent===n.parent).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id)).map(x=>x.id),idx=order.indexOf(n.id);
    const move=delta=>{const next=[...order],j=idx+delta;if(j<0||j>=next.length)return;[next[idx],next[j]]=[next[j],next[idx]];return bridge.change(managerRoot,{kind:'reorder',parent:n.parent,ids:next})};
    const up=btn('↑',()=>move(-1)),down=btn('↓',()=>move(1));up.disabled=idx<=0;down.disabled=idx>=order.length-1;
    row.append(toggle,el('span',n.name+(n.archived?' · Archived':''),'m004-name'),child,edit,archive,up,down);managerHost.append(row);if(expanded.has(n.id))draw(n.id,depth+1)
   }};draw(null,0);
   managerHost.append(btn('Add under Category',()=>{parent=null;rename=null}));
   const name=el('input');name.maxLength=100;name.value=rename?t.get(rename).name:'';managerHost.append(field(rename?'Rename subcategory':'Add under '+(t.get(parent)?.name||'Category'),name),btn(rename?'Save name':'Add',async()=>{if(rename)await bridge.change(managerRoot,{kind:'rename',id:rename,name:name.value});else await bridge.change(managerRoot,{kind:'add',id:'node-'+bridge.newNodeId(),parent,name:name.value});rename=null}));
   v.levels.forEach((l,i)=>{const s=select([['','None'],...l.options.map(n=>[n.id,n.name])]);s.value=l.selected||'';s.disabled=v.busy||v.hasPending;s.addEventListener('change',()=>{try{bridge.choose(i,s.value||null);render()}catch(e){onError(e)}});host.append(field('Subcategory '+(i+1),s))});
   host.append(el('p','Synthetic preview only. Real transaction saving is disabled.','m004-muted'));
   const save=btn('Simulate save',()=>bridge.saveSimulation()),recover=btn('Recover operation',()=>bridge.recover());save.disabled=v.busy||v.hasPending;recover.disabled=v.busy||!v.hasPending;
   host.append(save,recover,el('p',v.status,'m004-muted'));
   for(const row of readRows()){const result=bridge.historyLabel(row);if(result?.label)historyHost.append(el('div',result.label,'m004-history-path'))}
  }catch(e){onError(e);host.append(el('p','Nested preview unavailable','m004-muted'))}
 };
 render();const dispose=()=>{active=false;host.replaceChildren();managerHost.replaceChildren();historyHost.replaceChildren()};dispose.refresh=render;return dispose;
}
