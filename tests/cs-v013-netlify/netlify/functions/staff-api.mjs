// Closed cloud bundle candidate. Exercise module loading without activating any service.
// No credentials, environment secrets, body reads, IP reads or outbound requests.
import {createNetlifyStaffGateway} from '../../server/netlify-gateway.mjs';
const gateway = createNetlifyStaffGateway({enabled:false,approvedRuntime:false,reviewedPlatformIp:false});
export const config = {path: [
  '/staff/api/login',
  '/staff/api/mfa',
  '/staff/api/status',
  '/staff/api/logout',
  '/staff/api/threads',
  '/staff/api/history',
  '/staff/api/send',
  '/staff/api/read'
]};
const paths = Object.freeze([...config.path]);
export default async function handler(request, context) {
  const u = new URL(request.url);
  const known = paths.includes(u.pathname) && !u.search && !u.hash;
  const status = !known ? 404 : request.method !== 'POST' ? 405 : 503;
  // Run only the hard-closed gateway. Never relay its body, cookies or headers.
  if (status === 503) {
    try {
      const result = await gateway(request, context);
      if (result.status !== 503) throw Error('closed_gateway_invariant');
    } catch {
      // No retry and no exposure of internal errors. Continue with the fixed 503.
    }
  }
  const error = status === 404 ? 'not_found' : status === 405 ? 'method_not_allowed' : 'service_unavailable';
  return new Response(JSON.stringify({error}), {status, headers: {
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer',
    'X-Robots-Tag':'noindex, nofollow, noarchive'
  }});
}
