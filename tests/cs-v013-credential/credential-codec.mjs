// Server-only candidate. No network, database, provider or production credential access.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const derive=promisify(scrypt);
const profile=Object.freeze({N:131072,r:8,p:1,maxmem:192*1024*1024});
const algorithm='scrypt-v1';
const exact=(o,k)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===k;
const canonical=(v,n)=>typeof v==='string'&&/^[A-Za-z0-9_-]+$/.test(v)&&Buffer.from(v,'base64url').length===n&&Buffer.from(v,'base64url').toString('base64url')===v;
const validRevision=v=>Number.isSafeInteger(v)&&v>0;
export function validCredentialRecord(record){
 return exact(record,'algorithm,digest,revision,salt')&&record.algorithm===algorithm&&validRevision(record.revision)&&canonical(record.salt,32)&&canonical(record.digest,32);
}
// consumePermit must be trusted, independently committed, single-use and bound to the exact operation.
// revalidate must check live authority, account epoch, credential revision and operation ownership.
// Callers must NEVER expose this codec, record or permit to a browser. Per-process cap is not a global cap.
export function createCredentialCodec({enabled=false,consumePermit,revalidate}={}){
 const ready=enabled===true&&typeof consumePermit==='function'&&typeof revalidate==='function';
 let busy=false;
 const dummySalt=randomBytes(32),dummyDigest=randomBytes(32);
 const fail=code=>({ok:false,code});
 async function run(operation,{password,subject,revision,permit,record}={}){
  if(!ready)return fail('closed');
  if(typeof password!=='string'||!password||Buffer.byteLength(password,'utf8')>256||typeof subject!=='string'||!subject||subject.length>64||!validRevision(revision)||typeof permit!=='string'||!permit||permit.length>128)return fail('invalid');
  if(operation==='derive'&&Array.from(password).length<12)return fail('invalid');
  if(busy)return fail('busy');busy=true;
  let input,computed,salt,target;
  try{
   const binding={operation,subject,revision,permit};
   if(await consumePermit(binding)!==true)return fail('denied');
   const real=operation==='verify'&&validCredentialRecord(record)&&record.revision===revision;
   salt=operation==='derive'?randomBytes(32):real?Buffer.from(record.salt,'base64url'):Buffer.from(dummySalt);
   if(operation==='verify')target=real?Buffer.from(record.digest,'base64url'):Buffer.from(dummyDigest);
   input=Buffer.from(password,'utf8');password='';
   computed=await derive(input,salt,32,profile);
   if(await revalidate(binding)!==true)return fail('denied');
   if(operation==='derive')return {ok:true,record:{algorithm,revision,salt:salt.toString('base64url'),digest:computed.toString('base64url')}};
   const equal=timingSafeEqual(computed,target);
   return real&&equal?{ok:true}:fail('denied');
  }catch{return fail('unavailable')}
  finally{password='';input?.fill(0);computed?.fill(0);salt?.fill(0);target?.fill(0);busy=false}
 }
 return Object.freeze({derive:args=>run('derive',args),verify:args=>run('verify',args)});
}
