// Server-only Auth-Staging candidate. No environment access or live entrypoint.
// Callers must inject the reviewed signed handler, private ingress and secret reader.
const project='ldivswlhtgmznzwhzsoi',origin='https://mmhvault-customer-service.netlify.app';
const endpoint='https://'+project+'.supabase.co/functions/v1/mmh-cs-v013-staff-qa';
const shape=(x,k)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k;
const windowOk=x=>shape(x,'deployId,start,until')&&typeof x.deployId==='string'&&/^[a-f0-9]{24}$/.test(x.deployId)&&Number.isSafeInteger(x.start)&&Number.isSafeInteger(x.until)&&x.start>=0&&x.until>x.start&&x.until-x.start<=300000;
const password=x=>typeof x==='string'&&x.length>=32&&x.length<=128&&!/[\x00-\x1f\x7f]/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const unavailable=()=>new Response('{"error":"service_unavailable"}',{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive'}});
export function createStagingEdgeRuntime({enabled=false,approvedRuntime=false,approvedGateway=false,approvedJwtGateway=false,reviewedIsolation=false,approvedMfa=false,approvedScope,readSecret,Client,createSignedHandler,createPrivateIngress,readProof,clock=Date.now,connectionMode='direct',approvedSessionPooler=false}={}){
 const ready=(connectionMode==='direct'||(connectionMode==='session_pooler'&&approvedSessionPooler===true))&&[enabled,approvedRuntime,approvedGateway,approvedJwtGateway,reviewedIsolation,approvedMfa].every(x=>x===true)&&windowOk(approvedScope)&&[readSecret,Client,createSignedHandler,createPrivateIngress,readProof,clock].every(x=>typeof x==='function');
 const scope=ready?Object.freeze({...approvedScope}):null;
 const active=()=>{if(!scope)return false;const now=clock();return Number.isSafeInteger(now)&&now>=scope.start&&now<scope.until};
 return async function handle(req){
  let keys=[],c;
  try{
   if(!active())return unavailable();
   if(!(req instanceof Request)||req.url!==endpoint||req.method!=='POST'||req.headers.get('Origin')!==origin||req.headers.has('Content-Encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('Content-Type')||'')||!req.body||req.bodyUsed)return unavailable();
   const proof=req.headers.get('X-MMH-Gateway-Proof'),auth=req.headers.get('Authorization');
   if(!proof||proof.length>2048||!auth||auth.length>8199||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth))return unavailable();
   const raw=readSecret();if(typeof raw!=='string'||raw.length>24000||!active())return unavailable();
   c=JSON.parse(raw);
   if(!shape(c,'ca,cursorKey,deployId,gatewayKey,mfaKey,mfaKeyVersion,origin,passwords,projectRef,rateKey,replayPassword,start,until')||c.projectRef!==project||c.origin!==origin||c.deployId!==scope.deployId||c.start!==scope.start||c.until!==scope.until)return unavailable();
   const allKeys=[c.gatewayKey,c.cursorKey,c.rateKey,c.mfaKey];
   if(!allKeys.every(hex)||new Set(allKeys).size!==4||!Number.isSafeInteger(c.mfaKeyVersion)||c.mfaKeyVersion<1||c.mfaKeyVersion>=2147483647)return unavailable();
   if(typeof c.ca!=='string'||c.ca.length>16000||!c.ca.startsWith('-----BEGIN CERTIFICATE-----')||!c.ca.trimEnd().endsWith('-----END CERTIFICATE-----')||/PRIVATE KEY/.test(c.ca))return unavailable();
   if(!shape(c.passwords,'chat,credential,rate,session'))return unavailable();
   const passwords=[...Object.values(c.passwords),c.replayPassword];
   if(!passwords.every(password)||new Set(passwords).size!==5||passwords.some(p=>allKeys.includes(p)))return unavailable();
   keys=allKeys.map(x=>Buffer.from(x,'hex'));const [key,cursorKey,rateKey,mfaKey]=keys;
   const requireActive=()=>{if(!active())throw Error('closed')};
   const base=()=>({projectRef:project,start:scope.start,until:scope.until,ca:c.ca});
   const readConfig=()=>{requireActive();return {...base(),passwords:{...c.passwords}}};
   const readReplayConfig=()=>{requireActive();return {...base(),password:c.replayPassword}};
   const readMfaKey=async v=>{requireActive();if(v!==c.mfaKeyVersion)throw Error('closed');return Buffer.from(mfaKey)};
   const handleSigned=createSignedHandler({enabled:true,approvedRuntime:true,approvedGateway:true,reviewedIsolation:true,approvedMfa:true,origin,key,Client,readConfig,readReplayConfig,readMfaKey,readProof,cursorKey,rateKey,clock,connectionMode,approvedSessionPooler});
   if(typeof handleSigned!=='function'||!active())return unavailable();
   const handleIngress=createPrivateIngress({enabled:true,approvedRuntime:true,approvedJwtGateway:true,origin,handleSigned});
   if(typeof handleIngress!=='function'||!active())return unavailable();
   const result=await handleIngress(req);
   if(!active()||!(result instanceof Response))return unavailable();
   const headers=new Headers(result.headers);headers.set('Cache-Control','no-store');headers.set('X-Robots-Tag','noindex, nofollow, noarchive');
   return new Response(result.body,{status:result.status,headers});
  }catch{return unavailable()}
  finally{for(const k of keys)k.fill(0);if(c&&typeof c==='object'&&!Array.isArray(c)){for(const k of ['gatewayKey','cursorKey','rateKey','mfaKey','replayPassword'])if(Object.hasOwn(c,k))c[k]='';if(c.passwords&&typeof c.passwords==='object')for(const k of Object.keys(c.passwords))c.passwords[k]=''}}
 };
}
