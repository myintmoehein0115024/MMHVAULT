// R47: adapter for the existing admin.html inbox, not the independent employee portal.
// No live transport is installed here. The injected transport must enforce the current
// admin authorization server-side for every operation. Email is a label, never identity.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIME=new Set(['image/jpeg','image/png','image/webp']);
const validId=x=>typeof x==='string'&&UUID.test(x);
const email=x=>typeof x==='string'&&x.length<=254&&/^\S+@[^\s@]+\.[^\s@]+$/.test(x);
const fault=code=>Object.assign(Error(code),{code});
const uid=x=>{const n=Number(x);return Number.isSafeInteger(n)&&n>0?String(n).padStart(4,'0'):'----'};
export function mergeInboxGroups(members,guests){
 if(!Array.isArray(members)||!Array.isArray(guests))throw fault('invalid_inbox');
 const out=[],seen=new Set();
 for(const m of members){
  if(!m||typeof m.key!=='string'||!m.key||m.key.startsWith('guest:'))throw fault('invalid_member');
  if(seen.has(m.key))throw fault('duplicate_member');seen.add(m.key);
  out.push({...m,kind:'Member',label:uid(m.customer_no)});
 }
 for(const g of guests){
  if(g?.kind!=='Guest'||!validId(g.id)||!email(g.email)||typeof g.closed!=='boolean'||!Number.isFinite(g.lastMessageAt))throw fault('invalid_guest');
  const key='guest:'+g.id.toLowerCase();if(seen.has(key))throw fault('duplicate_guest');seen.add(key);
  out.push({key,kind:'Guest',guestId:g.id.toLowerCase(),email:g.email,label:g.email,closed:g.closed,lastMessageAt:g.lastMessageAt});
 }
 return out;
}
export function matchesInboxContact(group,query){
 const q=String(query||'').trim().toLowerCase();if(!q)return true;
 return group.kind==='Guest'?group.email.toLowerCase().includes(q):/^\d+$/.test(q)&&uid(group.customer_no)!=='----'&&uid(group.customer_no).includes(q);
}
export function createAdminGuestInbox({enabled=false,reviewedServerAuth=false,transport,isCurrentAdmin=()=>false,makeId=()=>crypto.randomUUID()}={}){
 const ready=enabled===true&&reviewedServerAuth===true&&typeof transport==='function';
 let epoch=0,pending=null,busy=false;
 const clear=()=>{epoch++;pending=null};
 async function call(action,params){
  if(!ready||!isCurrentAdmin())throw fault('unavailable');
  const at=epoch,r=await transport(action,params);
  if(at!==epoch||!isCurrentAdmin())throw fault('stale');
  if(r?.ok!==true){if(r?.code==='denied')clear();throw fault(r?.code==='denied'?'denied':r?.code==='request_conflict'?'request_conflict':'unavailable')}
  return r;
 }
 const guestId=g=>{if(g?.kind!=='Guest'||!validId(g.guestId)||g.key!=='guest:'+g.guestId.toLowerCase())throw fault('invalid_guest');return g.guestId};
 async function list(){const r=await call('list',{limit:100,before:null});if(!Array.isArray(r.threads)||r.threads.length>100)throw fault('invalid_response');return mergeInboxGroups([],r.threads)}
 async function history(g){const id=guestId(g),r=await call('history',{guestId:id});if(r.kind!=='Guest'||r.guestId!==id||!Array.isArray(r.messages)||r.messages.length>200||!r.messages.every(m=>validId(m?.id)&&['guest','staff'].includes(m.side)&&typeof m.text==='string'&&m.text.length<=8000&&Number.isFinite(m.createdAt)&&Array.isArray(m.photos)&&m.photos.length<=3&&m.photos.every(p=>validId(p?.id))))throw fault('invalid_response');return r.messages.map(m=>({id:m.id,side:m.side,text:m.text,createdAt:m.createdAt,photos:m.photos.map(p=>({id:p.id}))}))}
 async function photo(g,id){if(!validId(id))throw fault('invalid_photo');const r=await call('photo',{guestId:guestId(g),photoId:id});if(!MIME.has(r.blob?.type)||!Number.isInteger(r.blob.size)||r.blob.size<1||r.blob.size>3145728)throw fault('invalid_response');return r.blob}
 async function reply(g,text,photos=[]){
  const id=guestId(g);if(busy||g.closed||typeof text!=='string'||text.length>2000||!Array.isArray(photos)||photos.length>3||(!text.trim()&&!photos.length)||photos.some(f=>!MIME.has(f?.type)||!Number.isInteger(f.size)||f.size<1||f.size>3145728)||photos.reduce((n,f)=>n+f.size,0)>3900000)throw fault('invalid_reply');
  if(pending&&(pending.guestId!==id||pending.text!==text.trim()||pending.photos.length!==photos.length||!pending.photos.every((p,i)=>p===photos[i])))throw fault('uncertain_previous_reply');
  if(!pending){const requestId=makeId();if(!validId(requestId))throw fault('invalid_request_id');pending={guestId:id,requestId,text:text.trim(),photos:photos.slice()}}
  busy=true;try{const r=await call('reply',pending);if(r.kind!=='Guest'||!validId(r.messageId))throw fault('invalid_response');pending=null;return {messageId:r.messageId}}finally{busy=false}
 }
 return Object.freeze({list,history,photo,reply,clear,uncertain:()=>pending!==null});
}
