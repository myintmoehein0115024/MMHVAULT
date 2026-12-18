// R94: R93 verified data reader + bounded same-origin static asset loader.
// No session identifiers, search parameters, cookies or IP addresses sent by the loader.
import {publicAddressKey,lookupCountry,readExact} from "./mmhvault-session-country-r90.mjs?v=10.790.7";
// DB-IP City Lite 2026-12 (CC BY 4.0): https://db-ip.com/db/lite.php
export const manifest=Object.freeze({
  release:'2026-12',scope:Object.freeze('BN KH ID LA MY MM PH SG TH TL VN'.split(' ')),
  rawSize:3765771,compressedSize:1162094,v4Ranges:97664,v6Ranges:64141,locations:8125,
  rawSha256:'3c3c50a3c9163a5deabf2a4a5c28754accfa9af5360d981d0cdff96756aeb6ef',
  compressedSha256:'d559996f4710665380e3d5f11a0293cc822fcc62d47839f882d4fd2e871eb9f7',
  starts:Date.parse('2026-12-01T00:00:00Z'),expires:Date.parse('2027-02-01T00:00:00Z')
});
const scope=new Set(manifest.scope);
export const freshAt=(now=Date.now())=>Number.isFinite(now)&&now>=manifest.starts&&now<manifest.expires;
const require=(ok,reason)=>{if(!ok)throw Error(reason)};
const validName=s=>typeof s==='string'&&s.length<=160&&s===s.trim()
  &&new TextEncoder().encode(s).length<=512&&!/\p{C}/u.test(s);
async function digest(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
}
// Lookup keys must pass R90's public-address filter and independently verified country.
// No arbitrary address-input endpoint should ever be exposed.
function parseVerifiedTable(bytes){
  require(bytes instanceof Uint8Array&&bytes.byteLength===manifest.rawSize,'SIZE');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  require(String.fromCharCode(...bytes.subarray(0,5))==='MMHC1','HEADER');
  const dictSize=view.getUint32(5),counts=[view.getUint32(9),view.getUint32(13)],dataStart=17+dictSize;
  require(dictSize>0&&dictSize<=2*1024*1024&&counts[0]===manifest.v4Ranges&&counts[1]===manifest.v6Ranges
    &&dataStart+counts[0]*12+counts[1]*36===bytes.length,'LAYOUT');
  const dict=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(17,dataStart)));
  require(Array.isArray(dict)&&dict.length===manifest.locations,'DICTIONARY');
  const locations=dict.map(row=>{
    require(Array.isArray(row)&&row.length===3&&scope.has(row[0])&&validName(row[1])
      &&validName(row[2])&&row[2]&&!/^(unknown|n\/a|-|not available)$/i.test(row[2]),'LOCATION');
    return Object.freeze({country:row[0],region:row[1],city:row[2]});
  });
  require(new Set(dict.map(r=>JSON.stringify(r))).size===dict.length,'DUPLICATE_LOCATION');
  const groups=[{base:dataStart,width:4,step:12,count:counts[0]},
                {base:dataStart+counts[0]*12,width:16,step:36,count:counts[1]}];
  function valueAt(g,off){
    return g.width===4?BigInt(view.getUint32(off)):(view.getBigUint64(off)<<64n)|view.getBigUint64(off+8);
  }
  const used=new Set();
  for(const g of groups){
    let last=-1n;
    for(let i=0;i<g.count;i++){
      const off=g.base+i*g.step,lo=valueAt(g,off),hi=valueAt(g,off+g.width),id=view.getUint32(off+2*g.width);
      require(lo>last&&lo<=hi&&id<locations.length,'RANGE');last=hi;used.add(id);
    }
  }
  require(used.size===locations.length,'UNUSED_LOCATION');
  const lookup=(key,expectedCountry)=>{
    if(!scope.has(expectedCountry)||!key||(key.family!==4&&key.family!==6)||typeof key.n!=='bigint')return null;
    const g=groups[key.family===4?0:1],max=(1n<<BigInt(g.width*8))-1n;
    if(key.n<0n||key.n>max)return null;
    let low=0,high=g.count-1;
    while(low<=high){
      const mid=(low+high)>>>1,off=g.base+mid*g.step;
      if(valueAt(g,off)<=key.n)low=mid+1;else high=mid-1;
    }
    if(high<0)return null;
    const off=g.base+high*g.step;
    if(key.n>valueAt(g,off+g.width))return null;
    const location=locations[view.getUint32(off+2*g.width)];
    return location.country===expectedCountry?location:null;
  };
  return lookup;
}
export async function openCityAsset(compressed){
  if(!freshAt()||typeof DecompressionStream!=='function'||!globalThis.crypto?.subtle)return null;
  try{
    require(compressed instanceof Uint8Array&&compressed.byteLength===manifest.compressedSize,'PACKED_SIZE');
    require(await digest(compressed)===manifest.compressedSha256,'PACKED_HASH');
    const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const reader=stream.getReader(),raw=new Uint8Array(manifest.rawSize);
    let offset=0;
    try{
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        require(value&&offset+value.byteLength<=raw.length,'RAW_SIZE');raw.set(value,offset);offset+=value.byteLength;
      }
    }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    require(offset===raw.length&&await digest(raw)===manifest.rawSha256,'RAW_HASH');
    const lookup=parseVerifiedTable(raw);
    return (key,country)=>freshAt()?lookup(key,country):null;
  }catch{return null;}
}

const ASSET='../assets/geo/dbip-sea-cities-2026-12.bin';
let cached,pending,failedUntil=0;
async function loadCityTable(){
  if(!freshAt()||typeof DecompressionStream!=='function'||!globalThis.crypto?.subtle)return null;
  if(cached)return cached;
  if(pending)return pending;
  if(Date.now()<failedUntil)return null;
  pending=(async()=>{
    const url=new URL(ASSET,import.meta.url);
    if(url.origin!==location.origin||url.protocol!=='https:'||url.search||url.hash)throw Error('ORIGIN');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
      const response=await fetch(url.href,{credentials:'omit',cache:'force-cache',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
      if(!response.ok)throw Error('ASSET');
      const bytes=await readExact(response.body,manifest.compressedSize);
      const lookup=await openCityAsset(bytes);
      if(!lookup)throw Error('INTEGRITY');
      return cached=lookup;
    }finally{clearTimeout(timer)}
  })();
  try{return await pending}
  catch{failedUntil=Date.now()+60000;return null}
  finally{pending=undefined}
}
// Only called from the explicit city action in an owner-authorized active-session detail.
// Even if a caller supplies a wrong country, never download the city asset or return a mismatch.
export async function lookupCity(ip,expectedCountry){
  if(!freshAt()||!scope.has(expectedCountry))return null;
  const key=publicAddressKey(ip);
  if(!key)return null;
  try{
    if(await lookupCountry(ip)!==expectedCountry||!freshAt())return null;
    const resolve=await loadCityTable();
    return freshAt()&&resolve?resolve(key,expectedCountry):null;
  }catch{return null}
}
