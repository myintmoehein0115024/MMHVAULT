// R45: candidate image release gate; not imported by the hard-closed HTTP endpoint.
// Only accept the exact reviewed package target after separate native install and audit.
// This version guard is not a substitute for validating the dependency lock or runtime.
import {createPhotoNormalizer} from './guest-support-r22-image-normalizer.mjs';
export const TARGET_SHARP='0.35.6';
export function createReviewedImageAdapter({sharp,reviewedLock=false,nativeTestPassed=false,securityReviewed=false}={}){
 if(reviewedLock!==true||nativeTestPassed!==true||securityReviewed!==true||typeof sharp!=='function'||sharp.versions?.sharp!==TARGET_SHARP)throw Error('image_dependency_not_approved');
 const v=String(sharp.versions?.vips||'').match(/^(\d+)\.(\d+)\.(\d+)$/);
 if(!v||Number(v[1])<8||(Number(v[1])===8&&(Number(v[2])<18||(Number(v[2])===18&&Number(v[3])<8))))throw Error('image_dependency_not_approved');
 return createPhotoNormalizer({enabled:true,sharp});
}
