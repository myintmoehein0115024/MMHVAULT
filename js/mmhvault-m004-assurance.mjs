/* M004 optional enrollment compatibility. Server authorization remains mandatory.
 * Never grant AAL1 when a verified factor exists or enrollment is uncertain.
 * No session mutation, factor enrollment/removal, credentials or token storage.
 */
export async function requireM004Assurance({db,owner,guard,allowUnenrolled=false}){
 const deny=()=>{throw Error('MFA required')};
 const check=()=>guard();
 check();const first=await db.auth.mfa.getAuthenticatorAssuranceLevel();check();
 if(first?.error||!first?.data)deny();
 if(first.data.currentLevel==='aal2'){if(first.data.nextLevel==='aal2')return;deny();}
 const optional=a=>a?.nextLevel==='aal1'&&a.currentLevel==='aal1';
 if(allowUnenrolled!==true||!optional(first.data))deny();
 if(typeof db.auth.mfa.listFactors!=='function'||typeof db.auth.getSession!=='function')deny();
 const user=await db.auth.getUser();check();
 if(user?.error||user?.data?.user?.id!==owner)deny();
 const factors=await db.auth.mfa.listFactors();check();
 if(factors?.error||!Array.isArray(factors?.data?.all)||factors.data.all.some(f=>!f||f.status!=='unverified'))deny();
 const session=await db.auth.getSession();check();
 if(session?.error||session?.data?.session?.user?.id!==owner)deny();
 const again=await db.auth.mfa.getAuthenticatorAssuranceLevel();check();
 if(again?.error||!optional(again?.data))deny();
}
