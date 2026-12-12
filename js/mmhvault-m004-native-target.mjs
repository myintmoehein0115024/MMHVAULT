/* Exact build-target pairing. This is a routing guard, not authorization.
 * RLS, server guards and database activation are independent prerequisites.
 * No runtime setting, hostname suffix match, or automatic production fallback. */
export function isM004NativeTarget(target,origin,dbUrl){
 if(target==='staging')return origin==='https://maintenance-m004-save-integr.mmhvault-app-v117-staging.pages.dev'&&dbUrl==='https://ldivswlhtgmznzwhzsoi.supabase.co';
 if(target==='production')return origin==='https://mmhvault.com'&&dbUrl==='https://vrypucmyrztxgiqhjspd.supabase.co';
 return false;
}
