// R49 candidate: use the existing admin's Supabase client, never another origin.
 // New RPCs are NOT installed. This adapter remains disabled until server authorization is reviewed.
 // Initially text-only reply; image writes require a reviewed server-side decoder.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=x=>typeof x==='string'&&UUID.test(x);
const fail=code=>({ok:false,code});
const exact=(p,keys)=>p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k));
export function createAdminGuestRpcTransport({client,enabled=false,reviewedServerAuth=false,isCurrentAdmin=()=>false}={}){
 const ready=enabled===true&&reviewedServerAuth===true&&typeof client?.rpc==='function'&&typeof isCurrentAdmin==='function';
 return async(action,p={})=>{
  if(!ready||!isCurrentAdmin())return fail('unavailable');
  let name,args;
  if(action==='list'&&exact(p,['limit','before'])&&p.limit===100&&p.before===null){name='mmh_admin_guest_list_r49';args={p_limit:100};}
  else if(action==='history'&&exact(p,['guestId'])&&id(p.guestId)){name='mmh_admin_guest_history_r49';args={p_guest:p.guestId};}
  else if(action==='photo'&&exact(p,['guestId','photoId'])&&id(p.guestId)&&id(p.photoId)){name='mmh_admin_guest_photo_r49';args={p_guest:p.guestId,p_photo:p.photoId};}
  else if(action==='reply'&&exact(p,['guestId','requestId','text','photos'])&&id(p.guestId)&&id(p.requestId)&&typeof p.text==='string'&&p.text.trim()&&p.text.length<=2000&&Array.isArray(p.photos)&&p.photos.length===0){name='mmh_admin_guest_reply_r49';args={p_guest:p.guestId,p_request:p.requestId,p_text:p.text.trim()};}
  else return fail('invalid_request');
  try{
   const {data,error}=await client.rpc(name,args);
   if(!isCurrentAdmin())return fail('denied');
   if(error)return fail(error.code==='42501'||error.code==='28000'?'denied':error.code==='23505'?'request_conflict':'unavailable');
   if(data?.ok!==true)return fail(data?.code==='denied'?'denied':data?.code==='request_conflict'?'request_conflict':'unavailable');
   if(action==='photo'){
    const mime=data.mime,b64=data.base64;
    if(!['image/jpeg','image/png','image/webp'].includes(mime)||typeof b64!=='string'||!b64.length||b64.length>4194304||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))return fail('invalid_response');
    const raw=atob(b64);if(!raw.length||raw.length>3145728)return fail('invalid_response');
    return {ok:true,blob:new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:mime})};
   }
   return data;
  }catch{return fail('unavailable')}
 };
}
