// R20 browser candidate. Same-origin staff cookie only. No auth simulation or live default.
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const MIME=new Set(['image/jpeg','image/png','image/webp']);
const fail=code=>({ok:false,code});
export function createGuestDeskClient({enabled=false,authenticated=()=>false,fetcher=globalThis.fetch,makeId=()=>crypto.randomUUID(),makeForm=()=>new FormData()}={}){
 let epoch=0,busy=false,selected=null,threads=[],messages=[],pending=null;
 const snapshot=()=>({busy,selected,threads:threads.map(x=>({...x})),messages:messages.map(x=>({...x,photos:x.photos.map(p=>({...p}))})),uncertain:!!pending});
 function clear(){epoch++;selected=null;threads=[];messages=[];pending=null}
 async function run(fn){if(!enabled||!authenticated())return fail('closed');if(busy)return fail('busy');busy=true;try{return await fn(epoch)}catch{return fail('unavailable')}finally{busy=false}}
 async function post(action,params,e,photo=false){
 const headers={Accept:photo?'image/png,image/jpeg,image/webp':'application/json'};let body;
 if(action==='reply'){body=makeForm();for(const k of ['guestId','requestId','text'])body.append(k,params[k]);for(const f of params.photos)body.append('photos',f,'attachment')}else{headers['Content-Type']='application/json';body=JSON.stringify(params)}
 const r=await fetcher('/staff/api/guest/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers,body});
 if(e!==epoch||!authenticated())return fail('stale');if(r.status===401||r.status===403){clear();return fail('denied')}
 if(!r.ok)return fail(r.status===409?'conflict':r.status===429?'limited':'unavailable');
 if(photo){const type=(r.headers.get('Content-Type')||'').split(';')[0];if(!MIME.has(type))return fail('invalid_response');const blob=await r.blob();return e===epoch&&authenticated()&&blob.type===type&&blob.size>0&&blob.size<=3145728?{ok:true,blob}:fail('invalid_response')}
 const d=await r.json();return e===epoch&&authenticated()&&d?.ok===true?d:fail('invalid_response')
 }
 const validThread=t=>t?.kind==='Guest'&&ID.test(t.id||'')&&typeof t.email==='string'&&t.email.length<=254&&typeof t.name==='string'&&t.name.length<=100&&typeof t.closed==='boolean'&&Number.isFinite(t.lastMessageAt);
 const validMessage=m=>ID.test(m?.id||'')&&['guest','staff'].includes(m.side)&&typeof m.text==='string'&&m.text.length<=8000&&Number.isFinite(m.createdAt)&&Array.isArray(m.photos)&&m.photos.length<=3&&m.photos.every(p=>ID.test(p?.id||''));
 async function list(){return run(async e=>{const d=await post('list',{limit:100,before:null},e);if(!d.ok)return d;if(!Array.isArray(d.threads)||d.threads.length>100||!d.threads.every(validThread))return fail('invalid_response');threads=d.threads.map(({kind,id,email,name,closed,lastMessageAt})=>({kind,id,email,name,closed,lastMessageAt}));if(!threads.some(t=>t.id===selected)){selected=null;messages=[]}return {ok:true,hasMore:d.hasMore===true}})}
 async function history(id){return run(async e=>{if(!threads.some(t=>t.id===id))return fail('invalid');if(selected!==id){selected=id;messages=[]}const d=await post('history',{guestId:id},e);if(!d.ok)return d;if(d.kind!=='Guest'||d.guestId!==id||!Array.isArray(d.messages)||d.messages.length>200||!d.messages.every(validMessage))return fail('invalid_response');messages=d.messages.map(({id,side,text,createdAt,photos})=>({id,side,text,createdAt,photos:photos.map(p=>({id:p.id}))}));return {ok:true}})}
 async function reply(text,photos=[]){return run(async e=>{if(!selected||!threads.some(t=>t.id===selected&&!t.closed)||typeof text!=='string'||text.length>4000||!Array.isArray(photos)||photos.length>3||(!text.trim()&&!photos.length)||photos.some(f=>!MIME.has(f?.type)||!Number.isInteger(f.size)||f.size<1||f.size>3145728)||photos.reduce((n,f)=>n+f.size,0)>3900000)return fail('invalid');if(pending&&(pending.guestId!==selected||pending.text!==text||pending.photos.length!==photos.length||!pending.photos.every((f,i)=>f===photos[i])))return fail('uncertain');if(!pending){const requestId=makeId();if(!ID.test(requestId))return fail('invalid');pending={guestId:selected,requestId,text,photos:photos.slice()}}const d=await post('reply',pending,e);if(d.ok&&d.kind==='Guest'&&ID.test(d.messageId||'')){pending=null;return {ok:true}}return fail(d.code||'uncertain')})}
 async function photo(id){return run(async e=>selected&&messages.some(m=>m.photos.some(p=>p.id===id))?post('photo',{guestId:selected,photoId:id},e,true):fail('invalid'))}
 async function close(){return run(async e=>{if(!selected||pending)return fail('invalid');const d=await post('close',{guestId:selected},e);if(d.ok&&d.kind==='Guest'&&d.closed===true){const t=threads.find(t=>t.id===selected);if(t)t.closed=true;return {ok:true}}return fail(d.code||'invalid_response')})}
 return Object.freeze({snapshot,clear,list,history,reply,photo,close})
}
