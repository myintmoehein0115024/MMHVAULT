(()=>{"use strict";
 const clean=location.pathname==="/business";
 const trackingOnly=!location.search||location.search.slice(1).split("&").every(part=>/^utm_[a-z0-9_]+=/i.test(part));
 // Keep explicit legacy callbacks and unknown query/fragment cases on the existing workspace.
 // Never forward query values or fragments to either destination.
 location.replace(clean&&trackingOnly&&!location.hash?"/business-v2/":"/business-legacy.html");
})();
