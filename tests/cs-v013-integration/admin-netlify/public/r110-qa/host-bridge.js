// R106 compatibility candidate ONLY. No production endpoint or revision RPC is enabled.
// A release must replace this reviewed build-time configuration, never a URL/query/localStorage switch.
(function(root){
'use strict';
const BUILD=Object.freeze({endpoint:null,revisionEnabled:false});
const LIMITS=Object.freeze({receipts:10*1024*1024,'mmh-feedback':5*1024*1024,'mmh-business-assets':4*1024*1024});
const MEDIA=/^(image\/(png|jpeg|webp|gif)|application\/pdf)$/i;
const DOWNLOAD_EXT=new Set(['txt','csv','zip','doc','docx','xls','xlsx']);
function safeDownloadName(name,path,type){
 const fromPath=path.split('/').at(-1)||'attachment';
 const ext=type==='application/pdf'?'pdf':type==='image/jpeg'?'jpg':type==='image/png'?'png':type==='image/webp'?'webp':type==='image/gif'?'gif':fromPath.split('.').at(-1).toLowerCase();
 let base=String(name||'attachment').normalize('NFKC').replace(/\.[a-z0-9]{1,8}$/i,'').replace(/[\\/:*?"<>|.\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,'_').trim().slice(0,100);
 if(!base||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base))base='attachment';
 // Untrusted display name never controls final extension or path.
 return base+'.'+ext;
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function sessionStamp(s){
 try{const p=s.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'),c=JSON.parse(atob(p.padEnd(Math.ceil(p.length/4)*4,'=')));
 if(c.sub!==s.user.id||!UUID.test(c.session_id)||!['aal1','aal2'].includes(c.aal)||c.role!=='authenticated')return null;
 return s.user.id+':'+c.session_id.toLowerCase()+':'+c.aal;
 }catch{return null}
}
function pathOK(bucket,path){return Object.hasOwn(LIMITS,bucket)&&typeof path==='string'&&path.length<=512&&!/[\\%\u0000-\u001f\u007f]/u.test(path)&&path.split('/').length>=2&&!path.split('/').some(x=>!x||x==='.'||x==='..')}
function createFiles({client,key,projectOrigin,endpoint=BUILD.endpoint,fetcher=fetch,createURL=URL.createObjectURL.bind(URL),revokeURL=URL.revokeObjectURL.bind(URL),doc=root.document}){
 const url=endpoint?new URL(endpoint):null;
 if(url&&(url.protocol!=='https:'||url.origin!==new URL(projectOrigin).origin||!/^\/functions\/v1\/[a-z0-9-]+$/.test(url.pathname)||url.username||url.password||url.search||url.hash||!key))throw Error('Attachment proxy endpoint not approved');
 let sessionIdentity=null,version=0,closed=false;const scopes=new Map();
 function closeAll(){version++;for(const s of [...scopes.values()])s.close()}
 const change=(event,session)=>{const next=sessionStamp(session);if(event==='SIGNED_OUT'||event==='USER_DELETED'||next!==sessionIdentity){closeAll();sessionIdentity=next}}
 const sub=client.auth.onAuthStateChange(change);
 const purge=()=>closeAll();
 const hidden=()=>{if(doc?.hidden)purge()};
 root.addEventListener?.('pagehide',purge);doc?.addEventListener?.('visibilitychange',hidden);
 function begin(name,guard=()=>true){
  if(closed)throw Error('Attachment manager closed');scopes.get(name)?.close();const born=version;let ended=false;
  const requests=new Set(),leases=new Set();
  const current=()=>{try{return !closed&&!ended&&born===version&&!doc?.hidden&&guard()}catch{return false}};
  const close=()=>{if(ended)return;ended=true;for(const r of requests)r.abort();for(const l of [...leases])l.release();if(scopes.get(name)===scope)scopes.delete(name)};
  const scope={
   current,close,
   async open(bucket,path){
    if(!url)throw Error('Private attachment interface is not enabled');
    if(!current()||!pathOK(bucket,path))throw Error('Attachment unavailable');
    const abort=new AbortController();requests.add(abort);const timeout=setTimeout(()=>abort.abort(),20000);
    const active=()=>current()&&!abort.signal.aborted;
    try{
     const {data,error}=await client.auth.getSession(),sess=data?.session,stamp=sessionStamp(sess);
     if(error||!stamp||!active()||(sessionIdentity!==null&&stamp!==sessionIdentity))throw Error('Session unavailable');
     if(sessionIdentity===null)sessionIdentity=stamp;
     const r=await fetcher(url,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+sess.access_token,'Content-Type':'application/json'},body:JSON.stringify({bucket,path}),cache:'no-store',redirect:'error',signal:abort.signal});
     if(!active()||!r.ok||!(r.headers.get('cache-control')||'').split(',').some(x=>x.trim().toLowerCase()==='no-store'))throw Error('Attachment unavailable');
     const type=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase(),delivery=r.headers.get('X-MMH-Delivery');
     const download=delivery==='download'&&type==='application/octet-stream'&&bucket==='mmh-feedback'&&path.split('/')[1]==='support-admin'&&DOWNLOAD_EXT.has(path.split('.').at(-1).toLowerCase())&&r.headers.get('Content-Disposition')==='attachment';
     if(!download&&!(delivery==='preview'&&MEDIA.test(type)))throw Error('Attachment type unsupported');
     const declared=r.headers.get('content-length');if(declared&&(!/^\d+$/.test(declared)||Number(declared)>LIMITS[bucket]))throw Error('Attachment too large');
     if(!r.body)throw Error('Attachment unavailable');
     const reader=r.body.getReader(),parts=[];let size=0;
     try{for(;;){const part=await reader.read();if(part.done)break;if(!active())throw Error('Attachment cancelled');size+=part.value.byteLength;if(size>LIMITS[bucket])throw Error('Attachment too large');parts.push(part.value)}}
     finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
     const after=await client.auth.getSession();if(!active()||after.error||sessionStamp(after.data?.session)!==stamp||sessionIdentity!==stamp||size===0)throw Error('Session changed');
     const objectURL=createURL(new Blob(parts,{type}));let released=false;const nodes=new Map();let observed=false;
     const release=()=>{if(released)return;released=true;leases.delete(lease);clearTimeout(unmounted);
      for(const [node,attr] of nodes)if(node.getAttribute?.(attr)===objectURL)node.removeAttribute(attr);
      // Business cards render by HTML string; clear all remaining exact blob references as well.
      for(const node of doc?.querySelectorAll?.('img[src],iframe[src],a[href]')||[])for(const attr of ['src','href'])if(node.getAttribute(attr)===objectURL)node.removeAttribute(attr);
      revokeURL(objectURL);
     };
     const lease={url:objectURL,type,delivery,safeName(name){return safeDownloadName(name,path,type)},get active(){return !released&&current()},release,
      bind(node,attr='src'){if(released||!current()){release();return false}if(!['src','href'].includes(attr)||download&&(attr!=='href'||node.tagName!=='A'||!node.hasAttribute?.('download')))throw Error('Unsupported media binding');nodes.set(node,attr);node.setAttribute(attr,objectURL);if(node.isConnected)observed=true;return true},
      sweep(){if(released)return;if(!current()){release();return}if([...nodes.keys()].some(n=>n.isConnected))observed=true;else if(observed)release()}
     };
     const unmounted=setTimeout(()=>{if(nodes.size&&![...nodes.keys()].some(n=>n.isConnected))release()},60000);
     leases.add(lease);return lease;
    }finally{clearTimeout(timeout);requests.delete(abort)}
   },
   sweep(){if(!current()){close();return}for(const l of [...leases])l.sweep()}
  };scopes.set(name,scope);return scope;
 }
 const observer=doc&&typeof MutationObserver==='function'?new MutationObserver(()=>{for(const scope of [...scopes.values()])scope.sweep()}):null;
 if(observer)observer.observe(doc.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
 return {begin,close(name){scopes.get(name)?.close()},closePrefix(prefix){for(const [n,s] of [...scopes])if(n.startsWith(prefix))s.close()},closeAll,sessionStamp:()=>sessionIdentity,
  dispose(){closed=true;closeAll();observer?.disconnect();sub?.data?.subscription?.unsubscribe?.();root.removeEventListener?.('pagehide',purge);doc?.removeEventListener?.('visibilitychange',hidden)}};
}
function createRevision({context,read,refresh,canRun,isBusy,onRevoked,onState=()=>{},interval=60000,timer=setTimeout,clear=clearTimeout,now=Date.now}){
 let active=false,suspended=false,handle=null,busy=false,serial=0,baseline=null,last=-Infinity;const key=c=>c?.stamp&&c.owner?c.stamp+'|'+c.owner+'|'+c.epoch:null;
 const cancel=()=>{if(handle!==null)clear(handle);handle=null};const schedule=(ms=interval)=>{cancel();if(active&&!suspended)handle=timer(()=>{handle=null;void tick()},ms)};
 async function tick(){
  if(!active||suspended||busy)return;if(!canRun()){schedule();return}if(isBusy()){schedule();return}
  const ctx=context(),k=key(ctx);if(!k){schedule();return}
  busy=true;last=now();const ticket=serial,current=()=>active&&ticket===serial&&canRun()&&key(context())===k;
  try{const r=await read(ctx);if(!current())return;
   if(r?.error?.code==='PT401'&&r.error.message==='MMH_SESSION_REVOKED'){active=false;baseline=null;cancel();onState('revoked');await onRevoked(ctx);return}
   if(r?.error||typeof r?.data!=='string'||!/^\d+$/.test(r.data)){onState('unavailable');return}
   if(baseline?.key!==k||baseline.revision!==r.data){if(isBusy())return;const result=await refresh(ctx,()=>current()&&!isBusy(true));if(!current()||result?.ok!==true||result?.errors?.length)return;baseline={key:k,revision:r.data}}
   onState('checked')
  }catch{if(current())onState('unavailable')}finally{busy=false;schedule()}
 }
 return {start(){if(!active){active=true;serial++;baseline=null}this.wake()},wake(){suspended=false;if(active&&!busy)schedule(canRun()?Math.max(0,3000-(now()-last)):interval)},suspend(){suspended=true;serial++;cancel()},stop(){active=false;suspended=true;serial++;baseline=null;cancel()},get active(){return active}};
}
root.MMH105=Object.freeze({BUILD,createFiles,createRevision,sessionStamp});
})(typeof window!=='undefined'?window:globalThis);
