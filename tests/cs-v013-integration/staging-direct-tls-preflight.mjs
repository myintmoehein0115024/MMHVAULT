// Offline candidate: credential-free PostgreSQL TLS preflight, no listener or deployment.
import {connect as openTcp} from 'node:net';
import {connect as openTls} from 'node:tls';
const host='db.ldivswlhtgmznzwhzsoi.supabase.co';
const port=5432;
// PostgreSQL SSLRequest, not a startup/authentication message.
const sslRequest=Buffer.from([0,0,0,8,4,210,22,47]);
const outcome=(stage,ok=false)=>Object.freeze({ok,stage});
export function createDirectTlsPreflight({approved=false,ca,dial=openTcp,upgrade=openTls}={}){
 const ready=approved===true&&typeof ca==='string'&&ca.length<=16000&&ca.startsWith('-----BEGIN CERTIFICATE-----')&&ca.trimEnd().endsWith('-----END CERTIFICATE-----')&&!/PRIVATE KEY/.test(ca)&&typeof dial==='function'&&typeof upgrade==='function';
 let used=false;
 return async function run(){
  if(!ready||used)return outcome('closed');
  used=true;
  let tcp,secure,timer,stage='tcp';
  try{
   return await Promise.race([new Promise((resolve,reject)=>{
    tcp=dial({host,port,family:6});
    tcp.once('error',reject);tcp.once('end',()=>reject(Error('closed')));
    tcp.once('connect',()=>{
     stage='ssl_request';
     tcp.once('data',bytes=>{
      if(bytes.length!==1||bytes[0]!==83){reject(Error('ssl unavailable'));return}
      stage='tls';
      try{
       secure=upgrade({socket:tcp,servername:host,ca,minVersion:'TLSv1.2',rejectUnauthorized:true});
       secure.once('error',reject);secure.once('end',()=>reject(Error('closed')));
       secure.once('secureConnect',()=>{
        if(secure.authorized!==true||!['TLSv1.2','TLSv1.3'].includes(secure.getProtocol())){reject(Error('tls unavailable'));return}
        resolve(outcome('tls_verified',true));
       });
      }catch(e){reject(e)}
     });
     try{tcp.write(sslRequest)}catch(e){reject(e)}
    });
   }),new Promise(resolve=>{timer=setTimeout(()=>resolve(outcome(stage+'_timeout')),5000)})]);
  }catch{return outcome(stage+'_failed')}
  finally{clearTimeout(timer);try{secure?.destroy()}catch{}try{tcp?.destroy()}catch{}}
 };
}
