// Staging candidate only. No deployment performed.
import { makePrivateFileHandler } from './proxy-core.mjs';
Deno.serve(makePrivateFileHandler({
  baseUrl:Deno.env.get('SUPABASE_URL') ?? '',
  publishableKey:Deno.env.get('SUPABASE_ANON_KEY') ?? '',
  serviceRoleKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
}));
