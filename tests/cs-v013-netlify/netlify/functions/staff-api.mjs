// Closed compatibility entry. Never reads credentials, user data or request body.
// No outbound fetch, IP authorization or database access is permitted in this build.
const paths = Object.freeze(['login','mfa','status','logout','threads','history','send','read'].map(p=>'/staff/api/'+p));
export const config = {path: [...paths]};
export default async function handler(request) {
  const u = new URL(request.url);
  const known = paths.includes(u.pathname) && !u.search && !u.hash;
  const status = !known ? 404 : request.method !== 'POST' ? 405 : 503;
  const error = status === 404 ? 'not_found' : status === 405 ? 'method_not_allowed' : 'service_unavailable';
  return new Response(JSON.stringify({error}), {status, headers: {
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer',
    'X-Robots-Tag':'noindex, nofollow, noarchive'
  }});
}
