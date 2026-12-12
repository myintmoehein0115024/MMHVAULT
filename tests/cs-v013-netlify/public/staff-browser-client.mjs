// Staff browser API client; default closed. No mock login, localStorage or client secrets.
// Enable only in a reviewed same-origin release with the actual server adapters operational.
const routes={login:'login',mfa:'mfa',status:'status',logout:'logout',list:'threads',history:'history',send:'send',read:'read'};
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const cursor=x=>x===null||(typeof x==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(x));
function createStaffBrowserClient({enabled=false,fetcher,makeId}={}){
 const ready=enabled===true&&typeof fetcher==='function'&&typeof makeId==='function';
 let epoch=0,stage='signed_out',busy=false,selected=null,threads=[],messages=[],nextList=null,nextHistory=null,pendingSend=null;
 const fail=code=>({ok:false,code});
 const clear=()=>{selected=null;threads=[];messages=[];nextList=null;nextHistory=null;pendingSend=null};
 const invalidate=()=>{epoch++;stage='signed_out';clear()};
 const snapshot=()=>({stage,busy,selected,threads:threads.map(t=>({...t})),messages:messages.map(m=>({...m})),nextList,nextHistory,uncertain:pendingSend!==null});
 async function request(route,body){
  const e=epoch;
  try{
   const res=await fetcher('/staff/api/'+routes[route],{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(e!==epoch)return fail('stale');
   if(res.status===403){invalidate();return fail('denied')}
   if(res.status===409)return fail('conflict');
   if(res.status===429)return fail('limited');
   if(res.status!==200)return fail('unavailable');
   const data=await res.json();
   if(e!==epoch)return fail('stale');
   if(!data||typeof data!=='object'||Array.isArray(data))return fail('invalid_response');
   return {ok:true,data};
  }catch{return fail(e===epoch?'unavailable':'stale')}
 }
 async function exclusive(fn){if(!ready)return fail('closed');if(busy)return fail('busy');busy=true;try{return await fn()}finally{busy=false}}
 async function login(account,password){return exclusive(async()=>{
  if(stage!=='signed_out'||typeof account!=='string'||!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(account)||typeof password!=='string'||!password||password.length>256)return fail('invalid');
  const e=epoch;const r=await request('login',{account,password});password='';
  if(e!==epoch||!r.ok||r.data.stage!=='mfa_required')return fail(r.code||'invalid_response');
  stage='mfa_pending';return {ok:true};
 })}
 async function mfa(code){return exclusive(async()=>{
  if(stage!=='mfa_pending'||typeof code!=='string'||!/^\d{6}$/.test(code))return fail('invalid');
  const e=epoch;const r=await request('mfa',{code});code='';
  if(e!==epoch||!r.ok||r.data.stage!=='authenticated'){invalidate();return fail(r.code||'invalid_response')}
  stage='authenticated';return {ok:true};
 })}
 async function status(){return exclusive(async()=>{
  if(stage==='mfa_pending')return fail('invalid');
  const e=epoch;const r=await request('status',{});
  if(e!==epoch||!r.ok||r.data.stage!=='authenticated'){invalidate();return fail(r.code||'invalid_response')}
  stage='authenticated';return {ok:true};
 })}
 async function logout(){return exclusive(async()=>{invalidate();const e=epoch;const r=await request('logout',{});return e===epoch&&r.ok&&r.data.ok===true?{ok:true}:fail(r.code||'logout_uncertain')})}
 const validThread=t=>id(t?.id)&&typeof t.uid==='string'&&t.uid.length<=40&&typeof t.nickname==='string'&&t.nickname.length<=100&&int(t.revision)&&int(t.unread);
 const validMessage=m=>id(m?.id)&&['member','staff'].includes(m.sender)&&typeof m.text==='string'&&m.text.length<=2000&&int(m.createdAt)&&typeof m.read==='boolean';
 async function list({more=false}={}){return exclusive(async()=>{
  if(stage!=='authenticated'||(more&&nextList===null))return fail('invalid');
  const r=await request('list',{cursor:more?nextList:null,limit:30});
  if(!r.ok)return r;
  const d=r.data;if(!Array.isArray(d.threads)||d.threads.length>30||!d.threads.every(validThread)||!cursor(d.cursor))return fail('invalid_response');
  const safe=d.threads.map(({id,uid,nickname,revision,unread})=>({id,uid,nickname,revision,unread}));
  threads=[...new Map([...(more?threads:[]),...safe].map(t=>[t.id,t])).values()];nextList=d.cursor;
  if(selected&&!threads.some(t=>t.id===selected)){selected=null;messages=[];nextHistory=null}
  return {ok:true};
 })}
 async function history(threadId,{more=false}={}){return exclusive(async()=>{
  if(stage!=='authenticated'||!threads.some(t=>t.id===threadId)||(more&&(selected!==threadId||nextHistory===null)))return fail('invalid');
  if(!more){selected=threadId;messages=[];nextHistory=null}
  const r=await request('history',{threadId,cursor:more?nextHistory:null,limit:30});if(!r.ok)return r;
  const d=r.data;if(d.threadId!==selected||!Array.isArray(d.messages)||d.messages.length>30||!d.messages.every(validMessage)||!cursor(d.cursor))return fail('invalid_response');
  const safe=d.messages.map(({id,sender,text,createdAt,read})=>({id,sender,text,createdAt,read}));
  messages=[...new Map([...(more?messages:[]),...safe].map(m=>[m.id,m])).values()].sort((a,b)=>a.createdAt-b.createdAt);nextHistory=d.cursor;return {ok:true};
 })}
 async function send(text){return exclusive(async()=>{
  if(stage!=='authenticated'||!selected||pendingSend||typeof text!=='string'||!text.trim()||text.length>2000)return fail('invalid');
  const t=threads.find(t=>t.id===selected),operationId=makeId();if(!t||!id(operationId))return fail('invalid');
  const body={threadId:selected,operationId,text,expectedRevision:t.revision};pendingSend={threadId:selected,operationId};
  const r=await request('send',body);
  if(!r.ok){if(['conflict','limited'].includes(r.code))pendingSend=null;return r}
  const d=r.data;if(d.threadId!==body.threadId||d.operationId!==operationId||!id(d.messageId)||!int(d.revision)||d.revision!==t.revision+1)return fail('uncertain');
  t.revision=d.revision;pendingSend=null;
  // A committed receipt is not a member read receipt. Reload history explicitly.
  return {ok:true,messageId:d.messageId};
 })}
 async function read(messageId){return exclusive(async()=>{
  if(stage!=='authenticated'||!selected||!id(messageId)||!messages.some(m=>m.id===messageId&&m.sender==='member'))return fail('invalid');
  const threadId=selected,r=await request('read',{threadId,messageId});
  if(!r.ok)return r;
  if(r.data.threadId!==threadId||r.data.messageId!==messageId||r.data.read!==true)return fail('invalid_response');
  const m=messages.find(m=>m.id===messageId);if(!m||selected!==threadId)return fail('stale');
  m.read=true;const t=threads.find(t=>t.id===threadId);if(t)t.unread=Math.max(0,t.unread-1);
  return {ok:true};
 })}
 // Uncertain sends are deliberately blocked until a fresh authenticated session
 // and explicit operator reconciliation; refreshing the list cannot replay them.
 return Object.freeze({login,mfa,status,logout,list,history,send,read,snapshot,invalidate});
}
export {createStaffBrowserClient};
