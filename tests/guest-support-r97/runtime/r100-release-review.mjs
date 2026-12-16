// Immutable source review, not environment-controlled. Keep all gates closed in R100.
// Do not copy a test approval into production. A later reviewed release must pin
// the target site/project, package-lock digest and actual native/audit evidence.
export const RELEASE_REVIEW=Object.freeze({
 approved:false, reviewedIsolation:false, reviewedCredentials:false,
 reviewedTurnstile:false, reviewedLock:false, nativeTestPassed:false,
 securityReviewed:false, expectedSiteId:'', expectedProjectRef:''
});
