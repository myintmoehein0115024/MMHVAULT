// Isolated QA enrollment bootstrap. Never use on production or public landing.
import {mountEnrollment} from './personal-v2112-gold-enrollment-page.mjs';
export function start(doc=globalThis.document,host=globalThis){
 const submit=doc.getElementById('submit'),confirm=doc.getElementById('confirm'),exit=doc.getElementById('exit'),status=doc.getElementById('status');
 if(!submit||!confirm||!exit||!status)throw Error('Incomplete QA page');
 submit.disabled=confirm.disabled=exit.disabled=true;
 try{
  if(typeof host.supabase?.createClient!=='function'||typeof host.fetch!=='function')throw Error('SDK not loaded');
  const owner=doc.querySelector('meta[name="qa-owner"]')?.content,key=doc.querySelector('meta[name="qa-key"]')?.content;
  mountEnrollment({doc,owner,key,createClient:host.supabase.createClient,network:host.fetch.bind(host)});
  submit.disabled=false;exit.disabled=false;
  return true;
 }catch{
  status.textContent='Isolated test entry unavailable. Do not enter credentials.';
  return false;
 }
}
if(typeof document!=='undefined')start();
