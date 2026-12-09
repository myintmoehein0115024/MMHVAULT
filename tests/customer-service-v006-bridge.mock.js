'use strict';
// Standalone synthetic bridge candidate. Not imported by admin.html/app.html.
// No RPC names, network, database credentials or permission grants.
function createSupportBridge({transport,enabled=false,onChange=()=>{}}={}){
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 const token=v=>uuid(v)?v.toLowerCase():null;
 const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
 let active=null,epoch=0,detail=null,receipts=new Map(),detailSeq=0,readSeq=0;
 function snapshot(){return {detail:detail?{...detail}:null,receipts:Object.fromEntries(receipts)}}
 function reset(){++epoch;++detailSeq;++readSeq;active=null;detail=null;receipts=new Map();onChange(snapshot())}
 function open(context){reset();if(!enabled||!transport||!context||!token(context.thread)||!token(context.owner)||!['agent','member'].includes(context.role))return false;active={thread:token(context.thread),owner:token(context.owner),role:context.role};return true}
 function ticket(role){return active?.role===role?{...active,epoch}:null}
 function current(t){return !!active&&t.epoch===epoch&&t.thread===active.thread&&t.owner===active.owner&&t.role===active.role}
 function matches(t,r){return !!r&&token(r.thread)===t.thread&&token(r.owner)===t.owner}
 function idsFor(t,items,visibleOnly=false){
  if(!Array.isArray(items))return[];
  return [...new Set(items.filter(x=>x&&token(x.thread)===t.thread&&token(x.owner)===t.owner&&x.sender==='support'&&x.persisted===true&&!x.legacy&&(!visibleOnly||(x.rendered===true&&x.visible===true))).map(x=>token(x.requestId)).filter(Boolean))].slice(0,50);
 }
 async function loadDetail(){
  const t=ticket('agent');if(!t)return false;const seq=++detailSeq;detail=null;onChange(snapshot());
  try{const r=await transport.detail({thread:t.thread});if(!current(t)||seq!==detailSeq)return false;
   if(!matches(t,r)||typeof r.uid!=='string'||!/^\d{1,20}$/.test(r.uid))return false;
   const name=typeof r.nickname==='string'?r.nickname.trim():'';detail={uid:r.uid,nickname:name&&name.length<=40?name:null};onChange(snapshot());return true;
  }catch(_){return false}
 }
 async function loadReceipts(items){
  const t=ticket('agent');if(!t)return false;const ids=idsFor(t,items),seq=++readSeq;
  receipts=new Map();onChange(snapshot());if(!ids.length)return false;
  try{const r=await transport.read({thread:t.thread,requestIds:ids});if(!current(t)||seq!==readSeq||!matches(t,r)||!Array.isArray(r.receipts))return false;
   const valid=new Set(ids),seen=new Set(),next=new Map();for(const v of r.receipts){const id=token(v?.requestId);if(!id||!valid.has(id)||seen.has(id))return false;seen.add(id);const at=date(v.firstReadAt);if(at)next.set(id,at)}
   receipts=next;onChange(snapshot());return true;
  }catch(_){return false}
 }
 async function acknowledgeVisible(view){
  const t=ticket('member');if(!t||!view||view.active!==true||view.foreground!==true||token(view.thread)!==t.thread||token(view.owner)!==t.owner)return false;
  const ids=idsFor(t,view.items,true);if(!ids.length)return false;
  try{const r=await transport.ack({thread:t.thread,requestIds:ids});return current(t)&&matches(t,r)&&r.ok===true}catch(_){return false}
 }
 function mark(item){const t=ticket('agent');if(!item?.persisted)return 'pending';return t&&idsFor(t,[item]).length&&receipts.has(token(item.requestId))?'double':'single'}
 return {open,reset,loadDetail,loadReceipts,acknowledgeVisible,mark,snapshot};
}
async function runV006(){
 const results=[],check=(name,pass)=>results.push({name,pass:!!pass});
 const U=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const a={thread:U(1),owner:U(2),role:'agent'},b={thread:U(3),owner:U(4),role:'agent'};
 const item={thread:a.thread,owner:a.owner,requestId:U(5),sender:'support',persisted:true,rendered:true,visible:true};
 let calls=0,detailReply={thread:a.thread,owner:a.owner,uid:'0001',nickname:'Mock Name',extra:'ignore'},readReply={thread:a.thread,owner:a.owner,receipts:[{requestId:item.requestId,firstReadAt:'2026-12-10T03:00:00Z'}]},sent=null;
 const transport={detail:async()=>{calls++;return detailReply},read:async x=>{calls++;sent=x;return readReply},ack:async x=>{calls++;sent=x;return {thread:a.thread,owner:a.owner,ok:true}}};
 const off=createSupportBridge({transport});check('disabled by default',!off.open(a)&&!await off.loadDetail()&&calls===0);
 const bridge=createSupportBridge({transport,enabled:true});check('reject invalid context',!bridge.open({...a,owner:'email@example.invalid'}));
 check('open agent context',bridge.open(a));check('nickname returns minimal fields',await bridge.loadDetail()&&JSON.stringify(bridge.snapshot().detail)==='{"uid":"0001","nickname":"Mock Name"}');
 detailReply={...detailReply,nickname:' '};check('empty nickname remains null',await bridge.loadDetail()&&bridge.snapshot().detail.nickname===null);
 detailReply={...detailReply,owner:b.owner};check('wrong owner denied',!await bridge.loadDetail()&&bridge.snapshot().detail===null);
 detailReply={thread:b.thread,owner:a.owner,uid:'0001',nickname:'Wrong'};check('wrong thread denied',!await bridge.loadDetail());
 check('persisted reply not read by default',bridge.mark(item)==='single');check('pending not read',bridge.mark({...item,persisted:false})==='pending');
 check('confirmed scoped receipt',await bridge.loadReceipts([item])&&bridge.mark(item)==='double');
 check('same request ID different owner stays single',bridge.mark({...item,owner:b.owner})==='single');
 check('legacy remains single',bridge.mark({...item,legacy:true})==='single');
 check('incoming remains single',bridge.mark({...item,sender:'member'})==='single');
 readReply={...readReply,receipts:[{requestId:item.requestId,firstReadAt:'bad'}]};check('malformed date not read',await bridge.loadReceipts([item])&&bridge.mark(item)==='single');
 readReply={...readReply,receipts:[{requestId:U(9),firstReadAt:'2026-12-10T03:00:00Z'}]};check('unsolicited receipt denied',!await bridge.loadReceipts([item]));
 readReply={...readReply,receipts:[{requestId:item.requestId,firstReadAt:'2026-12-10T03:00:00Z'},{requestId:item.requestId,firstReadAt:'2026-12-10T03:00:00Z'}]};check('duplicate response rejected',!await bridge.loadReceipts([item]));
 check('request filters wrong owner and duplicates', (await bridge.loadReceipts([item,item,{...item,owner:b.owner}]),sent.requestIds.length===1));
 check('agent cannot acknowledge',!await bridge.acknowledgeVisible({active:true,foreground:true,thread:a.thread,owner:a.owner,items:[item]}));
 bridge.open({...a,role:'member'});const v={active:true,foreground:true,thread:a.thread,owner:a.owner,items:[item]};
 check('member cannot load agent detail',!await bridge.loadDetail());check('hidden tab denied',!await bridge.acknowledgeVisible({...v,foreground:false}));check('hidden message denied',!await bridge.acknowledgeVisible({...v,items:[{...item,visible:false}]}));check('unrendered message denied',!await bridge.acknowledgeVisible({...v,items:[{...item,rendered:false}]}));check('cross-owner view denied',!await bridge.acknowledgeVisible({...v,owner:b.owner}));check('visible member ack scoped',await bridge.acknowledgeVisible(v)&&sent.thread===a.thread&&sent.requestIds[0]===item.requestId);
 let resolve;const delay=new Promise(r=>resolve=r);const slow=createSupportBridge({enabled:true,transport:{detail:()=>delay}});slow.open(a);const pending=slow.loadDetail();slow.open(b);resolve({thread:a.thread,owner:a.owner,uid:'0001',nickname:'Old'});check('stale detail after switch rejected',!await pending&&slow.snapshot().detail===null);
 let resolve2;const delay2=new Promise(r=>resolve2=r);const logout=createSupportBridge({enabled:true,transport:{read:()=>delay2}});logout.open(a);const pending2=logout.loadReceipts([item]);logout.reset();resolve2({thread:a.thread,owner:a.owner,receipts:[{requestId:item.requestId,firstReadAt:'2026-12-10T03:00:00Z'}]});check('logout rejects late receipt',!await pending2&&Object.keys(logout.snapshot().receipts).length===0);
 const fail=createSupportBridge({enabled:true,transport:{detail:async()=>{throw Error('denied')},read:async()=>{throw Error('denied')}}});fail.open(a);check('network failure remains closed',!await fail.loadDetail()&&!await fail.loadReceipts([item])&&fail.mark(item)==='single');
 let rOld,rNew;let n=0;const order=createSupportBridge({enabled:true,transport:{detail:()=>new Promise(r=>{if(n++===0)rOld=r;else rNew=r})}});order.open(a);const first=order.loadDetail(),second=order.loadDetail();rNew({thread:a.thread,owner:a.owner,uid:'0001',nickname:'New'});await second;rOld({thread:a.thread,owner:a.owner,uid:'0001',nickname:'Old'});check('out of order detail cannot overwrite',!await first&&order.snapshot().detail.nickname==='New');
 return results;
}
if(typeof module!=='undefined'&&module.exports){module.exports={createSupportBridge,runV006};if(require.main===module)runV006().then(results=>{console.log(JSON.stringify({passed:results.filter(x=>x.pass).length,total:results.length,results},null,2));if(results.some(x=>!x.pass))process.exitCode=1})}
