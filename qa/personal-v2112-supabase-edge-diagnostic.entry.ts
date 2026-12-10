// Candidate bundle entrypoint, not deployed. Keep verify_jwt=true.
// Do not expose an endpoint until quota, exact test roles, TLS CA and cleanup
// have separate approval. Missing project-scoped QA config is fail closed.
import pg from 'npm:pg@8.17.0';
import {createEdgeDiagnostic} from './personal-v2112-supabase-edge-diagnostic.mjs';
Deno.serve(createEdgeDiagnostic({
 Client:pg.Client,
 readConfig:()=>Deno.env.get('MMH_V2112_EDGE_QA_CONFIG'),
 projectUrl:()=>Deno.env.get('SUPABASE_URL')
}));
