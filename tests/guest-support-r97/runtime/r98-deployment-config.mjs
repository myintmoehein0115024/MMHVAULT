// Server-side configuration only. No environment read occurs until approval passes.
// No secret values, no fallback to privileged Supabase keys, no logging.
const key=/^[a-f0-9]{64}$/;
export function readReviewedConfig({approved=false,read,context,expectedSiteId,expectedProjectRef,now=Date.now}={}){
 if(approved!==true||typeof read!=='function'||typeof now!=='function'||typeof expectedSiteId!=='string'||!expectedSiteId||! /^[a-z0-9]{20}$/.test(expectedProjectRef||''))return null;
 if(context?.site?.id!==expectedSiteId||context?.deploy?.context!=='production'||context?.deploy?.published!==true)return null;
 try{
  if(read('MMH_GUEST_RUNTIME_ENABLED')!=='true'||read('MMH_GUEST_PROJECT_REF')!==expectedProjectRef)return null;
  const apiKey=read('MMH_GUEST_PUBLISHABLE_KEY'),capability=read('MMH_GUEST_CAPABILITY'),rate=read('MMH_GUEST_RATE_KEY'),turnstileSecret=read('MMH_GUEST_TURNSTILE_SECRET'),expiry=read('MMH_GUEST_CAPABILITY_EXPIRES_AT');
  if(typeof apiKey!=='string'||! /^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(apiKey)||!key.test(capability||'')||!key.test(rate||'')||capability===rate||typeof turnstileSecret!=='string'||!turnstileSecret||turnstileSecret.length>1024||typeof expiry!=='string'||! /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(expiry))return null;
  // Reject known Cloudflare dummy secrets; actual provider verification remains mandatory.
  if(/^[123]x0+AA$/i.test(turnstileSecret))return null;
  const expiresAt=Date.parse(expiry),t=now();
  if(!Number.isFinite(t)||!Number.isFinite(expiresAt)||expiresAt<=t||expiresAt>t+86400000)return null;
  return {projectRef:expectedProjectRef,apiKey,capability,rateKey:Buffer.from(rate,'hex'),turnstileSecret,expiresAt};
 }catch{return null}
}
