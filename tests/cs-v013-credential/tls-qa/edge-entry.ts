// Candidate only. Deploy only after exact approval with verify_jwt=true.
// Default closed: separate explicitly approved configuration required.
import pg from 'npm:pg@8.17.0';
import {createTlsProbe} from './probe.mjs';
import {createAdmission} from './admission.mjs';
const target='ldivswlhtgmznzwhzsoi',base='https://'+target+'.supabase.co';
const slug='mmh-cs-v013-tls-qa';
const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function bounded(stream:ReadableStream<Uint8Array>|null,max:number,ms:number){
 if(!stream)return '';
 const reader=stream.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,value='',timer:number|undefined;
 const read=async()=>{while(true){const part=await reader.read();if(part.done)return value+decoder.decode();size+=part.value.byteLength;if(size>max)throw Error('size');value+=decoder.decode(part.value,{stream:true})}};
 try{return await Promise.race([read(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),ms)})])}
 finally{clearTimeout(timer);void reader.cancel().catch(()=>{});try{reader.releaseLock()}catch{}}
}
Deno.serve(async req=>{
 try{
  const u=new URL(req.url);
  if(Deno.env.get('MMH_CS_V013_TLS_QA_ENABLED')!=='true'||Deno.env.get('SUPABASE_URL')!==base||u.protocol!=='https:'||!['/'+slug,'/functions/v1/'+slug].includes(u.pathname)||u.search||req.method!=='POST'||req.headers.has('Origin')||req.headers.has('Cookie'))return reply(404,{ok:false});
  const key=Deno.env.get('MMH_CS_V013_TLS_QA_PUBLISHABLE_KEY')||'';
  if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return reply(404,{ok:false});
  const raw=Deno.env.get('MMH_CS_V013_TLS_QA_CONFIG')||'';
  if(raw.length>24000)return reply(404,{ok:false});
  const config=JSON.parse(raw);
  if(!config||Object.keys(config).sort().join(',')!=='ca,password,projectRef,start,until')return reply(404,{ok:false});
  const claim=async ({authorization,proof}:{authorization:string,proof:string})=>{
   const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof)));
   const p_digest=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
   const res=await fetch(base+'/rest/v1/rpc/cs_v013_tls_claim',{method:'POST',headers:{apikey:key,Authorization:authorization,'Content-Type':'application/json'},body:JSON.stringify({p_digest}),redirect:'error',signal:AbortSignal.timeout(3000)});
   if(!res.ok)return {allowed:false};
   return JSON.parse(await bounded(res.body,256,1000));
  };
  const admit=createAdmission({enabled:true,projectRef:target,readConfig:()=>config,claim,runProbe:async (c:typeof config)=>createTlsProbe({Client:pg.Client,enabled:true,approved:true,readConfig:()=>c})()});
  const result=await admit({authorization:req.headers.get('Authorization')||'',proof:req.headers.get('X-MMH-QA-Proof')||'',body:await bounded(req.body,2,1000)});
  return reply(result.ok?200:403,{ok:result.ok,...(result.ok?result:{})});
 }catch{return reply(503,{ok:false})}
});
