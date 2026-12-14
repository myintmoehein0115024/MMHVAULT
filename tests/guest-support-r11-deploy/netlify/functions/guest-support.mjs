// Intentionally closed deployment. No request body, cookie, contact, network or database access.
// The live handler must be separately reviewed and explicitly installed; a flag alone cannot open this endpoint.
export const config={path:["/api/guest-support","/api/guest-support/*"]};
export default async function handler(){
 return new Response(JSON.stringify({ok:false,error:"guest_support_unavailable"}),{status:503,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","Content-Security-Policy":"default-src 'none'; sandbox","Cross-Origin-Resource-Policy":"same-origin"}});
}
