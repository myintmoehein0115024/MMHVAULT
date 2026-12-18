// R87: review-only candidate. NEVER deploy to production.
// Reuses R65 resolver, R69 validated session reader, and R75 bounded asset loader.
// Staging synthetic-user allowlist, default disabled; no frontend integration.
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { gunzipSync } from 'node:zlib';
import { Reader } from 'npm:mmdb-lib@3.0.3';

const HOST='https://ldivswlhtgmznzwhzsoi.supabase.co';
const ASSET=HOST+'/storage/v1/object/authenticated/mmh-r72-geo-qa/'+encodeURIComponent('dbip-country-lite-2026-12 (1).mmdb.gz');
const SIZE=4166653, RAW=8412283;
const HASH='377db6bea7629904eace4bfc84291d1bf9008bc05c71a1b24af2ffa37b10c521';
const RAW_HASH='83d74f5ddede7aa8a842e4025318f5428e06db969593a9210b92c80b17c09c1d';
const UNTIL=Date.parse('2026-12-19T00:00:00Z');
const BUILD=Date.parse('2026-12-01T02:37:53Z');
const digest=b=>createHash('sha256').update(b).digest('hex');

// R65, excluding standalone self-test.
// R65 isolated server-side adapter candidate. No HTTP handler or auth bypass.
// Call ONLY after the existing server-side session ownership/MFA checks.
// The reader and manifest are deployment-owned, never browser-supplied.
// No network lookup, logging, persistent cache or raw database response.

const COUNTRY_CODES=new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
function v4(s){
 const a=s.split('.');
 if(a.length!==4||a.some(x=>!/^(0|[1-9][0-9]{0,2})$/.test(x)||Number(x)>255))return null;
 return a.reduce((n,x)=>(n<<8n)|BigInt(x),0n);
}
function parse(s){
 if(typeof s!=='string'||!s||s.length>45||s!==s.trim())return null;
 if(!s.includes(':')){const n=v4(s);return n===null?null:{family:4,n};}
 let x=s.toLowerCase();
 if(x.includes('.')){const p=x.lastIndexOf(':'),n=v4(x.slice(p+1));if(n===null)return null;x=x.slice(0,p+1)+(n>>16n).toString(16)+':'+(n&65535n).toString(16);}
 if(!/^[0-9a-f:]+$/.test(x))return null;
 const halves=x.split('::');if(halves.length>2)return null;
 const a=halves[0]?halves[0].split(':'):[],b=halves.length===2&&halves[1]?halves[1].split(':'):[];
 const size=a.length+b.length;
 if(halves.length===1?size!==8:size>=8)return null;
 const groups=halves.length===2?[...a,...Array(8-size).fill('0'),...b]:a;
 if(groups.some(g=>!/^[0-9a-f]{1,4}$/.test(g)))return null;
 const n=groups.reduce((acc,g)=>(acc<<16n)|BigInt('0x'+g),0n);
 return n>>32n===65535n?{family:4,n:n&4294967295n}:{family:6,n};
}
const ranges4=['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3'];
const ranges6=['2001::/23','2001:db8::/32','2002::/16','3fff::/20'];
const blocks=[...ranges4,...ranges6].map(s=>{const [ip,p]=s.split('/');return {...parse(ip),prefix:Number(p)};});
function publicAddress(ip){
 const x=parse(ip);if(!x)return false;
 // Conservative: IPv6 outside currently allocated global-unicast space is unavailable.
 if(x.family===6&&(x.n>>125n)!==1n)return false;
 return !blocks.some(b=>{if(b.family!==x.family)return false;const shift=BigInt((x.family===4?32:128)-b.prefix);return x.n>>shift===b.n>>shift;});
}
const unavailable=()=>({country_code:null,country_source:null});
function createResolver({reader,verifiedManifest,now=Date.now}={}){
 // Caller must separately compare the publisher checksum to the exact artifact
 // and validate a reviewed reader. A locally computed digest alone is not approval.
 const valid=()=>{const t=now();return verifiedManifest?.publisherVerified===true&&verifiedManifest?.readerReviewed===true&&verifiedManifest?.source==='db-ip-country-lite'&&Number.isFinite(verifiedManifest?.buildTime)&&Number.isFinite(t)&&t>=verifiedManifest.buildTime&&t-verifiedManifest.buildTime<=62*86400000&&typeof reader?.get==='function';};
 return function resolveAuthorizedSessionRow(row){
  try{
   if(!valid()||!publicAddress(row?.session_ip))return unavailable();
   const result=reader.get(row.session_ip);
   const code=result?.country?.iso_code;
   if(!COUNTRY_CODES.has(code))return unavailable();
   return {country_code:code,country_source:'db-ip-country-lite'};
  }catch{return unavailable();}
 };
}
// Reused without the standalone synthetic test harness.


// R69, excluding standalone self-test.
// R69 isolated adapter candidate, NOT a deployed HTTP function.
// The trusted host supplies an authenticated, caller-scoped RPC client and
// a verified offline resolver. Never use a service-role client here.
// No caller-supplied IP, user ID or session ID is accepted.
function createSessionReader({rpc, resolveCountry}) {
  if(typeof rpc!=='function'||typeof resolveCountry!=='function')throw new TypeError('Missing dependencies');
  return async function listOwnSessions(){
    const result=await rpc('mmh_r55_list_login_devices');
    if(result?.error)return {data:null,error:{code:result.error.code==='42501'?'42501':'SESSION_LIST_UNAVAILABLE'}};
    if(!Array.isArray(result?.data)||result.data.filter(r=>r?.current_device===true).length!==1||
       !result.data.every(r=>r&&typeof r.current_device==='boolean'&&typeof r.device_os==='string'&&typeof r.browser==='string'&&(r.session_ip===null||(typeof r.session_ip==='string'&&r.session_ip.length<=45&&/^[0-9a-fA-F:.]+$/.test(r.session_ip)))))
      return {data:null,error:{code:'INVALID_SESSION_LIST'}};
    const data=result.data.map(r=>{
      let country_code=null,country_source=null;
      try{const g=resolveCountry({session_ip:r.session_ip});
        if(r.session_ip&&g?.country_source==='db-ip-country-lite'&&/^[A-Z]{2}$/.test(g?.country_code??'')){country_code=g.country_code;country_source=g.country_source;}
      }catch{/* Keep verified session list usable if location fails. */}
      return {current_device:r.current_device,device_os:r.device_os,browser:r.browser,signed_in_at:r.signed_in_at,last_refresh_at:r.last_refresh_at,session_ip:r.session_ip,country_code,country_source};
    });
    return {data,error:null};
  };
}


// R75, excluding the admin-only diagnostic HTTP handler.
let pending,cached;
async function load(key){
 if(cached)return cached;
 if(pending)return pending;
 pending=(async()=>{
 const response=await fetch(ASSET,{headers:{Authorization:'Bearer '+key,apikey:key},redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok||!response.body)throw Error('STORAGE_UNAVAILABLE');
 const length=response.headers.get('content-length');
 if(length!==null&&Number(length)!==SIZE)throw Error('SIZE_MISMATCH');
 const bytes=Buffer.alloc(SIZE);let offset=0;
 const stream=response.body.getReader();
 try{while(true){const {done,value}=await stream.read();if(done)break;if(offset+value.byteLength>SIZE)throw Error('SIZE_MISMATCH');bytes.set(value,offset);offset+=value.byteLength;}}
 finally{await stream.cancel().catch(()=>{});stream.releaseLock();}
 if(offset!==SIZE||digest(bytes)!==HASH)throw Error('COMPRESSED_INTEGRITY');
 const raw=gunzipSync(bytes,{maxOutputLength:RAW});
 if(raw.length!==RAW||digest(raw)!==RAW_HASH)throw Error('RAW_INTEGRITY');
 cached=raw;return raw;
 })();
 try{return await pending}finally{pending=undefined}
}


const missing=()=>({country_code:null,country_source:null});
let resolver, retryAfter=0;
async function getResolver(){
  if(Date.now()>=UNTIL)return missing;
  if(resolver)return resolver;
  if(Date.now()<retryAfter)return missing;
  try{
    // The role secret is used ONLY for the fixed private artifact, never auth or RPC.
    const storageKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
    if(!storageKey)return missing;
    const raw=await load(storageKey);
    const reader=new Reader(Buffer.from(raw));
    if(reader.get('8.8.8.8')?.country?.iso_code!=='US')throw Error('READER_INVALID');
    resolver=createResolver({reader,verifiedManifest:{publisherVerified:true,readerReviewed:true,source:'db-ip-country-lite',buildTime:BUILD}});
    return resolver;
  }catch{
    retryAfter=Date.now()+60000;
    return missing;
  }
}
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const deny=()=>reply(403,{data:null,error:{code:'ACCESS_DENIED'}});
const listUnavailable=()=>reply(503,{data:null,error:{code:'SESSION_LIST_UNAVAILABLE'}});
async function readJson(response,limit){
  if(!response.body)throw Error('NO_BODY');
  const stream=response.body.getReader();
  const chunks=[];let total=0;
  try{
    while(true){
      const {done,value}=await stream.read();if(done)break;
      total+=value.byteLength;if(total>limit)throw Error('RESPONSE_TOO_LARGE');chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks,total).toString('utf8'));
  }finally{await stream.cancel().catch(()=>{});stream.releaseLock();}
}

Deno.serve(async req=>{
  // Deployment is NOT approved. All switches are server-owned, no arbitrary IP input.
  if(Deno.env.get('SUPABASE_URL')!==HOST || Deno.env.get('MMH_R87_ENABLED')!=='true' ||
     Deno.env.get('MMH_R87_READER_APPROVED')!=='true' || Date.now()>=UNTIL)
    return reply(404,{data:null,error:{code:'QA_DISABLED'}});
  if(req.method!=='POST'||new URL(req.url).search||req.body!==null)
    return reply(405,{data:null,error:{code:'NO_INPUT_ACCEPTED'}});
  const qaIds=new Set((Deno.env.get('MMH_R87_QA_USER_IDS')||'').split(',').map(x=>x.trim()).filter(x=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)));
  const token=req.headers.get('Authorization')||'';
  const anon=Deno.env.get('SUPABASE_ANON_KEY')||'';
  if(qaIds.size===0||!anon||anon===Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||token.length>8192||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))
    return deny();
  // Both calls use the caller's JWT with the anonymous project key. Never elevate.
  const headers={Authorization:token,apikey:anon,'Content-Type':'application/json'};
  try{
    const auth=await fetch(HOST+'/auth/v1/user',{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!auth.ok){await auth.body?.cancel().catch(()=>{});return deny();}
    const user=await readJson(auth,131072);
    if(!qaIds.has(user?.id)||user?.is_anonymous===true||user?.role!=='authenticated')return deny();
    const rpc=async name=>{
      if(name!=='mmh_r55_list_login_devices')return {error:{code:'42501'}};
      const result=await fetch(HOST+'/rest/v1/rpc/mmh_r55_list_login_devices',{method:'POST',headers,body:'{}',redirect:'error',signal:AbortSignal.timeout(10000)});
      if(!result.ok){
        await result.body?.cancel().catch(()=>{});
        return {error:{code:[401,403].includes(result.status)?'42501':'SESSION_LIST_UNAVAILABLE'}};
      }
      return {data:await readJson(result,1048576),error:null};
    };
    // R55 enforces existing session ownership/MFA. R69 rejects malformed lists.
    // Load/resolve the asset only after R55 and R69 both succeed.
    const result=await createSessionReader({rpc,resolveCountry:missing})();
    if(result.error)return result.error.code==='42501'?deny():listUnavailable();
    const resolve=await getResolver();
    if(Date.now()>=UNTIL)return reply(404,{data:null,error:{code:'QA_DISABLED'}});
    const data=result.data.map(row=>({...row,...resolve({session_ip:row.session_ip})}));
    return reply(200,{data,error:null,attribution:'IP Geolocation by DB-IP',attribution_url:'https://db-ip.com/',country_is_estimate:true});
  }catch{return listUnavailable();}
});
