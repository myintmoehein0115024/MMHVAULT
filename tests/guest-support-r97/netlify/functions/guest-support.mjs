// R100: production entry is connected to the reviewed runtime but hard-closed
// by the source-level release record. No environment access or native load while closed.
import {RELEASE_REVIEW} from '../../runtime/r100-release-review.mjs';
import {createReviewedEntry} from '../../runtime/r100-entry.mjs';
export const config={path:['/api/guest-support','/api/guest-support/*']};
export default createReviewedEntry({
 review:RELEASE_REVIEW,
 read:name=>Netlify.env.get(name),
 loadSharp:async()=>{const module=await import('sharp');return module.default},
 writeLog:line=>console.warn(line)
});
