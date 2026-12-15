// R5: shared Login/Landing browser API candidate, not wired to production pages.
// Cookie credentials are managed by the server; no identity token in JS or storage.
const routes=new Set(['start','resume','history','send','photo','revoke']);
const PHOTO_TYPES=new Set(['image/jpeg','image/png','image/webp']);
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function err(code){const e=Error(code);e.code=code;return e}
export function createBrowserPost({fetcher=globalThis.fetch,base='/api/guest-support/',apiOrigin='',pageOrigin='',makeForm=()=>new FormData()}={}){
 if(typeof fetcher!=='function'||typeof base!=='string'||!/^\/[a-zA-Z0-9_/-]+\/$/.test(base)||base.startsWith('//'))throw Error('invalid_same_origin_route');
 const remote=apiOrigin!=='';
 if(remote&&(apiOrigin!=='https://support.mmhvault.com'||pageOrigin!=='https://mmhvault.com'||base!=='/api/guest-support/'))throw Error('invalid_same_site_route');
 return async (route,payload={})=>{
  if(!routes.has(route))throw err('invalid_route');
  const opts={method:'POST',credentials:remote?'include':'same-origin',...(remote?{mode:'cors',referrerPolicy:'no-referrer'}:{}),cache:'no-store',redirect:'error',headers:{Accept:route==='photo'?'image/jpeg,image/png,image/webp':'application/json'}};
  if(route==='send'){
   const form=makeForm();form.append('requestId',payload.requestId);form.append('text',payload.text);
   for(const f of payload.photos)form.append('photos',f,'attachment');
   opts.body=form;
  }else{opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(payload)}
  const response=await fetcher(apiOrigin+base+route,opts);
  if(!response.ok){let code='request_failed';try{const x=await response.json();if(typeof x.error==='string'&&/^[a-z_]{1,50}$/.test(x.error))code=x.error}catch{}throw err(response.status===401?'verification_required':code)}
  if(route==='photo'){
   const type=(response.headers.get('Content-Type')||'').split(';')[0].toLowerCase();
   if(!PHOTO_TYPES.has(type))throw err('invalid_image');
   const blob=await response.blob();if(!blob.size||blob.size>3145728||blob.type!==type)throw err('invalid_image');return blob;
  }
  const out=await response.json();if(out?.ok!==true)throw err('request_failed');return out;
 };
}
export function createGuestClient({post,newId=()=>globalThis.crypto.randomUUID(),onState=()=>{}}){
 if(typeof post!=='function'||typeof newId!=='function')throw Error('missing_client_adapter');
 let epoch=0,open=false,verified=false,guest=null,messages=[],draft=null,sending=false,loading=false,blocked=false,revision=0,readSeq=0;
 const state=()=>({open,verified,guest,messages:messages.slice(),sending,loading,blocked});
 const emit=()=>onState(state());
 function invalidate(){epoch++;revision++;readSeq++;verified=false;guest=null;messages=[];draft=null;sending=false;loading=false;blocked=false}
 function requireVerified(){if(!open||!verified)throw err('verification_required')}
 function acceptGuest(result){if(!ID.test(result?.guest?.id||''))throw err('invalid_response');guest={id:result.guest.id,emailVerified:false};verified=true;emit()}
 function authFailure(e,at){if(at===epoch&&e?.code==='verification_required'){invalidate();emit()}}
 async function refresh(){
  requireVerified();const at=epoch,seq=++readSeq;try{const result=await post('history',{});
   if(at!==epoch||seq!==readSeq)return false;
   if(!Array.isArray(result.messages))throw err('invalid_response');
   messages=result.messages.slice(-100).map(m=>{
    if(!ID.test(m.id||'')||!['guest','staff'].includes(m.side)||typeof m.text!=='string'||!Number.isFinite(m.createdAt)||!Array.isArray(m.photos))throw err('invalid_response');
    return {id:m.id,side:m.side,text:m.text,createdAt:m.createdAt,photos:m.photos.filter(p=>ID.test(p?.id||'')).slice(0,3).map(p=>({id:p.id}))};
   });emit();return true;
  }catch(e){authFailure(e,at);throw e}
 }
 async function show(){
  if(open)return state();invalidate();open=true;loading=true;emit();const at=epoch;
  try{const r=await post('resume',{});if(at!==epoch)return state();acceptGuest(r);await refresh()}
  catch(e){if(at===epoch&&e.code!=='verification_required'){if(!verified)blocked=true;throw e}}
  finally{if(at===epoch){loading=false;emit()}}
  return state();
 }
 function close(){open=false;invalidate();emit()}
 async function verify({email,name='',captcha}){
  if(!open||verified||loading||blocked)throw err('invalid_state');
  const at=epoch;loading=true;emit();
  try{const r=await post('start',{email,name,captcha});if(at!==epoch)return false;acceptGuest(r);try{await refresh()}catch(e){if(e?.code==='verification_required'||at!==epoch)throw e}return at===epoch&&verified}
  catch(e){authFailure(e,at);throw e}finally{if(at===epoch){loading=false;emit()}}
 }
 function setDraft(text,photos=[]){
  requireVerified();if(sending)throw err('send_in_progress');
  if(typeof text!=='string'||text.length>4000||!Array.isArray(photos)||photos.length>3)throw err('invalid_message');
  if(photos.some(f=>!PHOTO_TYPES.has(f?.type)||!Number.isInteger(f.size)||f.size<1||f.size>3145728)||photos.reduce((n,f)=>n+f.size,0)>3900000)throw err('invalid_image');
  const clean=text.trim();if(draft&&draft.text===clean&&draft.photos.length===photos.length&&draft.photos.every((f,i)=>f===photos[i]))return;
  draft=clean||photos.length?{requestId:newId(),text:clean,photos:photos.slice()}:null;revision++;emit();
 }
 async function send(){
  requireVerified();if(sending||!draft)throw err('invalid_state');
  const at=epoch,rev=revision,snapshot=draft;sending=true;emit();
  try{const result=await post('send',snapshot);if(at!==epoch)return false;if(!ID.test(result?.messageId||''))throw err('invalid_response');if(rev===revision){draft=null;revision++}try{await refresh()}catch{/* send is already acknowledged; never retry with a new ID just because history failed */}return true}
  catch(e){authFailure(e,at);throw e}finally{if(at===epoch){sending=false;emit()}}
 }
 async function photo(id){requireVerified();if(!ID.test(id)||!messages.some(m=>m.photos.some(p=>p.id===id)))throw err('not_found');const at=epoch;try{const b=await post('photo',{id});if(at!==epoch)throw err('stale_response');return b}catch(e){authFailure(e,at);throw e}}
 async function forget(){requireVerified();const at=epoch;await post('revoke',{});if(at===epoch){invalidate();emit()}}
 return Object.freeze({show,close,verify,setDraft,send,refresh,photo,forget,state});
}
