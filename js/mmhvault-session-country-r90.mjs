// R90: DB-IP Country Lite (December 2026), compact public boundary data.
// No IP, token, user ID or other session data is sent over the network.
// Source and attribution: https://db-ip.com/db/lite.php, CC BY 4.0.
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

// R94 shares the already verified public-address filter; no change to the R90 parser.
export function publicAddressKey(ip){return publicAddress(ip)?parse(ip):null}

const MANIFEST=Object.freeze({
  relative:'../assets/geo/dbip-country-lite-2026-12.bin',
  compressedSize:2200893, size:7690419,
  compressedSha:'9734d3eda1cdede3e778da7e89df38bf9308926dbb03650de55e070441def942',
  rawSha:'cd07ea87c9c43112ffaf9fe730c66902ce1444d9049f520e2b6d641302983db0',
  until:Date.parse('2027-02-01T00:00:00Z')
});
function fresh(){const t=Date.now();return t>=Date.parse('2026-12-01T00:00:00Z')&&t<MANIFEST.until}
async function digest(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')}
export async function readExact(stream,size){
 if(!stream)throw Error('NO_DATA');
 const reader=stream.getReader(),data=new Uint8Array(size);let offset=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(!value||offset+value.byteLength>size)throw Error('DATA_SIZE');data.set(value,offset);offset+=value.byteLength;}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 if(offset!==size)throw Error('DATA_SIZE');
 return data;
}
export function parseCountryDatabase(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength!==MANIFEST.size)throw Error('DATA_SIZE');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(String.fromCharCode(...bytes.subarray(0,5))!=='MMHG1')throw Error('DATA_FORMAT');
 const count=bytes[5],v4Count=view.getUint32(6),v6Count=view.getUint32(10);
 if(count!==251||v4Count!==366769||v6Count!==344474||14+count*2+v4Count*5+v6Count*17!==bytes.length)throw Error('DATA_FORMAT');
 const codes=Array.from({length:count},(_,i)=>String.fromCharCode(bytes[14+i*2],bytes[15+i*2]));
 if(codes.some(c=>!/^[A-Z]{2}$/.test(c))||new Set(codes).size!==count)throw Error('DATA_CODES');
 const v4Start=14+count*2,v6Start=v4Start+v4Count*5;
 const readStart=(base,width,i)=>{const off=base+i*(width+1);return width===4?BigInt(view.getUint32(off)):(view.getBigUint64(off)<<64n)|view.getBigUint64(off+8)};
 if(readStart(v4Start,4,0)!==0n||readStart(v6Start,16,0)!==0n)throw Error('DATA_FORMAT');
 return ip=>{
  if(!publicAddress(ip))return null;
  const x=parse(ip),v4=x.family===4,width=v4?4:16,base=v4?v4Start:v6Start;
  let lo=0,hi=(v4?v4Count:v6Count)-1;
  while(lo<=hi){const mid=(lo+hi)>>>1;if(readStart(base,width,mid)<=x.n)lo=mid+1;else hi=mid-1;}
  if(hi<0)return null;const code=codes[bytes[base+hi*(width+1)+width]];
  return COUNTRY_CODES.has(code)?code:null;
 };
}
let cached,pending,failedUntil=0;
async function load(){
 if(!fresh()||typeof DecompressionStream!=='function'||!globalThis.crypto?.subtle)return null;
 if(cached)return cached;if(pending)return pending;
 if(Date.now()<failedUntil)return null;
 pending=(async()=>{
  const asset=new URL(MANIFEST.relative,import.meta.url);
  if(asset.origin!==location.origin||asset.protocol!=='https:'||asset.search||asset.hash)throw Error('ORIGIN');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const r=await fetch(asset.href,{credentials:'omit',cache:'force-cache',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   if(!r.ok)throw Error('ASSET_UNAVAILABLE');
   const compressed=await readExact(r.body,MANIFEST.compressedSize);
   if(await digest(compressed)!==MANIFEST.compressedSha)throw Error('DATA_INTEGRITY');
   const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
   const raw=await readExact(stream,MANIFEST.size);
   if(await digest(raw)!==MANIFEST.rawSha)throw Error('DATA_INTEGRITY');
   return cached=parseCountryDatabase(raw);
  }finally{clearTimeout(timer)}
 })();
 try{return await pending}catch{failedUntil=Date.now()+60000;return null}finally{pending=undefined}
}
export async function lookupCountry(ip){
 if(!fresh()||!publicAddress(ip))return null;
 try{const resolve=await load();return fresh()&&resolve?resolve(ip):null}catch{return null}
}
