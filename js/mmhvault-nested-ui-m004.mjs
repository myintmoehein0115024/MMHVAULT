/* M004 isolated UI prototype. Caller owns the two hosts and verified scope.
 * No transaction save, auth, cloud, localStorage or network access. */
import {categoryTree,changeCategoryTree,selectionLevels,chooseCategoryLevel,rememberCategoryPath,restoreCategoryPath,snapshotCategoryPath} from './mmhvault-nested-categories-m004.mjs';
export function createNestedPreview({owner,roots,initialState={owner,nodes:[]},newId}){
 if(!owner||!Array.isArray(roots)||!roots.length||typeof newId!=='function')throw Error('Preview scope unavailable');
 const rootKey=r=>JSON.stringify([r.type,r.transaction,r.category]);
 const known=new Map(roots.map(r=>[rootKey(r),Object.freeze({...r})]));
 if(known.size!==roots.length)throw Error('Duplicate root');
 let state=categoryTree(initialState,owner).serialize(),root=known.values().next().value,ids=[],memory=new Map();
 if(state.nodes.some(n=>!known.has(rootKey(n.root))))throw Error('Unknown root');
 const listeners=new Set();
 const notify=()=>{for(const fn of listeners)fn()};
 const current=()=>selectionLevels(state,owner,root,ids);
 const saveMemory=()=>memory.set(rootKey(root),rememberCategoryPath(state,owner,root,ids));
 return {
  roots:[...known.values()],
  read:()=>({root:{...root},state:categoryTree(state,owner).serialize(),...current()}),
  subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},
  setRoot(value){const next=known.get(rootKey(value));if(!next)throw Error('Unknown root');saveMemory();root=next;ids=restoreCategoryPath(state,owner,root,memory.get(rootKey(root))).ids;notify()},
  add(parent,name){state=changeCategoryTree(state,owner,{kind:'add',root,parent,id:newId(),name});ids=current().ids;saveMemory();notify()},
  action(kind,id,value){const node=categoryTree(state,owner).get(id);if(!node||rootKey(node.root)!==rootKey(root))throw Error('Wrong root');
   const action=kind==='rename'?{kind,id,name:value}:{kind,id};
   if(!['rename','archive','restore'].includes(kind))throw Error('Invalid action');
   state=changeCategoryTree(state,owner,action);ids=current().ids;saveMemory();notify()},
  move(id,delta){if(![-1,1].includes(delta))throw Error('Invalid move');const tree=categoryTree(state,owner),n=tree.get(id);if(!n||rootKey(n.root)!==rootKey(root))throw Error('Wrong root');
   const ordered=tree.children(root,n.parent,{includeArchived:true}).map(x=>x.id),i=ordered.indexOf(id),j=i+delta;if(j<0||j>=ordered.length)return;
   [ordered[i],ordered[j]]=[ordered[j],ordered[i]];state=changeCategoryTree(state,owner,{kind:'reorder',root,parent:n.parent,ids:ordered});notify()},
  choose(level,id){ids=chooseCategoryLevel(state,owner,root,ids,level,id).ids;saveMemory();notify()},
  snapshot(){return snapshotCategoryPath(state,owner,root,ids)}
 };
}
export function mountNestedPreview({manageHost,entryHost,model}){
 if(!manageHost||!entryHost||manageHost===entryHost||!model)throw Error('Preview hosts unavailable');
 const doc=manageHost.ownerDocument;if(entryHost.ownerDocument!==doc)throw Error('Different document');
 const el=(tag,text,cls)=>{const e=doc.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
 const button=(text,fn)=>{const b=el('button',text,'mmh-hier-btn');b.type='button';b.addEventListener('click',fn);return b};
 const option=(id,text)=>{const e=el('option',text);e.value=id;return e};
 const field=(text,control)=>{const e=el('label',null,'m004-field');e.append(el('span',text),control);return e};
 let expanded=new Set(),parent=null,edit=null,error='',active=true,rootStamp='';
 const safe=fn=>()=>{if(!active)return;try{error='';fn()}catch(e){error=String(e?.message||'Unable to update');render()}};
 function rootSelector(current){
  const s=el('select');for(const [i,r] of model.roots.entries())s.append(option(String(i),[r.type,r.transaction,r.category].join(' / ')));
  s.value=String(model.roots.findIndex(r=>JSON.stringify(r)===JSON.stringify(current)));
  s.addEventListener('change',safe(()=>{parent=null;edit=null;expanded.clear();model.setRoot(model.roots[Number(s.value)])}));return s;
 }
 function render(){
  if(!active)return;
  const {root,state,levels}=model.read(),tree=categoryTree(state,state.owner),stamp=JSON.stringify(root);
  if(stamp!==rootStamp){rootStamp=stamp;parent=null;edit=null;expanded.clear()}
  if(parent!==null&&!tree.isActive(parent)){parent=null;edit=null}
  manageHost.replaceChildren();entryHost.replaceChildren();
  manageHost.append(el('h3','Subcategory'),el('p','Simulation only · no real settings or transactions saved','m004-muted'),field('Category path',rootSelector(root)));
  const status=el('p',error,'m004-muted');status.setAttribute('role','status');manageHost.append(status);
  const list=el('div',null,'m004-tree');
  function draw(pid,depth){
   for(const n of tree.children(root,pid,{includeArchived:true})){
    const row=el('div',null,'m004-row');row.style.paddingInlineStart=Math.min(depth,6)*12+'px';
    const kids=tree.children(root,n.id,{includeArchived:true}),toggle=button(kids.length?(expanded.has(n.id)?'−':'+'):'·',safe(()=>{if(expanded.has(n.id))expanded.delete(n.id);else expanded.add(n.id);render()}));
    toggle.disabled=!kids.length;toggle.setAttribute('aria-label','Expand or collapse '+n.name);toggle.setAttribute('aria-expanded',String(expanded.has(n.id)));
    const label=el('span',n.name+(n.archived?' · Archived':''),'m004-name');row.append(toggle,label);
    const add=button('+ Child',safe(()=>{parent=n.id;edit=null;expanded.add(n.id);render()}));add.disabled=!tree.isActive(n.id);row.append(add);
    const details=el('details',null,'m004-actions');details.append(el('summary','More'));
    const rename=button('Rename',safe(()=>{edit=n.id;parent=null;render()}));rename.disabled=!tree.isActive(n.id);
    const archive=button(n.archived?'Restore':'Archive',safe(()=>{edit=null;model.action(n.archived?'restore':'archive',n.id)}));
    archive.disabled=!n.archived&&!tree.isActive(n.id)||n.archived&&n.parent!==null&&!tree.isActive(n.parent);
    details.append(rename,archive,button('Move up',safe(()=>model.move(n.id,-1))),button('Move down',safe(()=>model.move(n.id,1))));
    row.append(details);list.append(row);if(expanded.has(n.id))draw(n.id,depth+1);
   }
  }
  draw(null,0);manageHost.append(list,button('Add under Category',safe(()=>{parent=null;edit=null;render()})));
  const name=el('input');name.maxLength=100;name.placeholder='Subcategory name';if(edit)name.value=tree.get(edit)?.name||'';
  const addRow=el('div',null,'m004-editor');addRow.append(field(edit?'Rename subcategory':'Add under '+(tree.get(parent)?.name||root.category),name),button(edit?'Save name':'Add',safe(()=>{const value=name.value;if(edit){const id=edit;edit=null;model.action('rename',id,value)}else{if(parent!==null)expanded.add(parent);model.add(parent,value)}})));manageHost.append(addRow);
  entryHost.append(el('h3','Add Transaction · preview'),field('Category path',rootSelector(root)));
  const grid=el('div',null,'m004-select-grid');
  levels.forEach((level,i)=>{
   const s=el('select');s.append(option('','None'));for(const n of level.options)s.append(option(n.id,n.name));s.value=level.selected||'';
   s.addEventListener('change',safe(()=>model.choose(i,s.value||null)));grid.append(field('Subcategory '+(i+1),s));
  });entryHost.append(grid);
  const snap=model.snapshot();entryHost.append(el('p',[root.transaction,root.category,...snap.path.map(n=>n.name)].join(' → '),'m004-path'));
  if(!levels.length)entryHost.append(el('p','No subcategories configured. Existing category remains valid.','m004-muted'));
  entryHost.append(el('p','Preview only · transaction saving is not connected.','m004-muted'));
 }
 const unsub=model.subscribe(render);render();
 return ()=>{active=false;unsub();manageHost.replaceChildren();entryHost.replaceChildren()};
}
