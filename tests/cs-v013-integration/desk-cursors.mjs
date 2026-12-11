// Server-only authenticated paging cursors. Key is supplied by a reviewed runtime,
// never a browser, repository constant, or reused database password.
import {createHmac,timingSafeEqual} from 'node:crypto';
function createDeskCursors(key){
 if(!Buffer.isBuffer(key)||key.length!==32)throw Error('cursor_key_required');
 const secret=Buffer.from(key);
 const mac=(scope,payload)=>createHmac('sha256',secret).update('mmh-staff-cursor-v1\0').update(scope,'utf8').update('\0').update(payload).digest().subarray(0,16);
 const validScope=x=>typeof x==='string'&&x.length>0&&x.length<=512;
 return Object.freeze({
  seal(scope,v){
   if(!validScope(scope))throw Error('scope');
   const p=Buffer.from(JSON.stringify(v),'utf8');if(p.length<1||p.length>80)throw Error('payload');
   const out=Buffer.concat([p,mac(scope,p)]).toString('base64url');
   if(out.length<32||out.length>128)throw Error('cursor_size');return out;
  },
  open(scope,t){
   try{
    if(!validScope(scope)||typeof t!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(t))return null;
    const raw=Buffer.from(t,'base64url');if(raw.toString('base64url')!==t||raw.length<17||raw.length>96)return null;
    const p=raw.subarray(0,-16),signature=raw.subarray(-16);
    if(!timingSafeEqual(signature,mac(scope,p)))return null;
    return JSON.parse(p.toString('utf8'));
   }catch{return null}
  }
 });
}
export {createDeskCursors};
