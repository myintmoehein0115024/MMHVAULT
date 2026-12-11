// Candidate only: deploy as a separate function mmh-cs-v012-trial with verify_jwt=true.
// No credentials or production config. Disabled unless all private configuration gates pass.
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import postgres from 'npm:postgres@3.4.3';
import {createTrialEndpoint} from './trial-endpoint.mjs';
import {restrictMinimumEndpoint} from './minimum-route-gate.mjs';
import {createHttpAdapter,createRestrictedExecutor,validateConfig} from './runtime-adapter-minimum.mjs';

const projectUrl='https://ldivswlhtgmznzwhzsoi.supabase.co';
let handler:(req:Request)=>Response|Promise<Response>=(req:Request)=>new Response(JSON.stringify({ok:false,code:'disabled'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
try {
 const origin=Deno.env.get('CS_TRIAL_ORIGIN');
 const deadline=Number(Deno.env.get('CS_TRIAL_DEADLINE_MS')??'0');
 const bindings=JSON.parse(Deno.env.get('CS_TRIAL_BINDINGS')??'[]');
 const enabled=Deno.env.get('CS_TRIAL_ENABLED')==='true';
 if(validateConfig({enabled,projectUrl:Deno.env.get('SUPABASE_URL'),origin,deadline,bindings})){
  const anon=Deno.env.get('SUPABASE_ANON_KEY')??'';
  const raw=Deno.env.get('CS_TRIAL_DB_URL')??'';
  const cert=Deno.env.get('CS_TRIAL_DB_CA')??'';
  const dsn=new URL(raw);
  if(!anon||!cert.includes('BEGIN CERTIFICATE')||!['postgres:','postgresql:'].includes(dsn.protocol)||dsn.hostname!=='db.ldivswlhtgmznzwhzsoi.supabase.co'||(dsn.port&&dsn.port!=='5432')||dsn.pathname!=='/postgres'||decodeURIComponent(dsn.username)!=='cs_v012_trial_connection'||!dsn.password||dsn.search||dsn.hash)throw Error('invalid trial connection');
  // No default SUPABASE_DB_URL fallback, no service-role key, no disabled TLS.
  const pool=postgres(raw,{max:1,prepare:false,connect_timeout:8,idle_timeout:10,max_lifetime:120,ssl:{rejectUnauthorized:true,ca:cert}});
  const auth=createClient(projectUrl,anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth;
  if(typeof auth.getClaims!=='function')throw Error('SDK incompatible');
  const endpoint=restrictMinimumEndpoint(createTrialEndpoint({enabled:true,origin,auth,bindings,execute:createRestrictedExecutor(pool)}),bindings);
  handler=createHttpAdapter({enabled:true,origin,deadline,endpoint});
 }
}catch{/* fail closed without logging configuration, token or database details */}
Deno.serve(handler);
