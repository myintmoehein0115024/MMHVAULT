// Server-only transport draft. No environment lookup, CLI, scheduler or network on import.
// The caller must explicitly supply a scoped credential and fetch adapter.
// Never import this file into a browser or expose its credential in a client.
import {DATA_REPOSITORY,DATA_BRANCH,STATE_PATH} from './public-market-v2112-git-store.mjs';
const ROOT='https://api.github.com/repos/'+DATA_REPOSITORY,REF='/git/ref/heads/'+DATA_BRANCH,UPDATE='/git/refs/heads/'+DATA_BRANCH;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const exact=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function permitted(method,path,body){
 if(method==='GET')return body===undefined&&(path===REF||/^\/git\/(?:commits|trees|blobs)\/[0-9a-f]{40}$/.test(path));
 if(method==='PATCH')return path===UPDATE&&exact(body,['sha','force'])&&sha(body.sha)&&body.force===false;
 if(method!=='POST')return false;
 if(path==='/git/blobs')return exact(body,['content','encoding'])&&body.encoding==='utf-8'&&typeof body.content==='string'&&Buffer.byteLength(body.content,'utf8')<=16384;
 if(path==='/git/trees')return exact(body,['tree'])&&Array.isArray(body.tree)&&body.tree.length===1&&exact(body.tree[0],['path','mode','type','sha'])&&body.tree[0].path===STATE_PATH&&body.tree[0].mode==='100644'&&body.tree[0].type==='blob'&&sha(body.tree[0].sha);
 if(path==='/git/commits')return exact(body,['message','tree','parents'])&&typeof body.message==='string'&&/^market data: (?:reserve daily ECB request|save verified ECB reference) \[[0-9a-f-]{36}\]$/.test(body.message)&&sha(body.tree)&&Array.isArray(body.parents)&&body.parents.length===1&&sha(body.parents[0]);
 return false;
}
async function readJSON(response){
 if(!response.ok||!/^application\/(?:json|vnd\.github\+json)\b/i.test(response.headers.get('content-type')||'')||!response.body?.getReader)throw Error('response rejected');
 const reader=response.body.getReader(),parts=[];let count=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>65536)throw Error('response too large');parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const bytes=new Uint8Array(count);let i=0;for(const part of parts){bytes.set(part,i);i+=part.byteLength}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
export function createGitDataRestCaller({repository,token,fetcher}={}){
 if(repository!==DATA_REPOSITORY||typeof token!=='string'||!(token.length>=16&&token.length<=8192&&!/[^-_.a-zA-Z0-9]/.test(token))||typeof fetcher!=='function')throw TypeError('explicit repository, credential and transport required');
 return async function call(method,path,body){
  if(typeof path!=='string'||!permitted(method,path,body))throw Error('data transport scope rejected');
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
  try{
   const headers={Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28'};
   if(body!==undefined)headers['Content-Type']='application/json';
   const response=await fetcher(ROOT+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),credentials:'omit',redirect:'error',cache:'no-store',signal:ctl.signal});
   return await readJSON(response);
  }catch{throw Error('Git data transport failed')}finally{clearTimeout(timer)}
 };
}
