/* First-party analytics loader. This is the site's only analytics.

   It adds the cookieless analytics script, served from this site's own files
   (/assets/analytics-tracker.js). Measurements go back to this site's address
   (/_ah/c, passed through by Netlify; see _redirects), so analytics and fonts
   (self-hosted in /assets/fonts) involve no other website. The only remaining
   third-party requests are the YouTube thumbnails and the click-to-play video
   embeds on the homepage.

   Provenance: assets/analytics-tracker.js is a byte-for-byte copy of the
   reviewed tracker served by DecisionPlay (public/analytics-tracker.js),
   sha256 50cc015279f33b5f7f00072f6e243063234fb6b38961761219151a1632cfe941.
   It is minified and carries no comment, so the pin lives here and in
   scripts/site-audit.mjs, which fails if the file changes. To update it,
   review the new copy, then change the file and the pin together.
   No cookies, no IP addresses, no form contents are stored.

   Nothing is added and nothing is sent when the browser sends Global Privacy
   Control or Do Not Track, or when localStorage holds cu_analytics_off = "1"
   or ah_optout = "1". */
(function () {
  "use strict";
  var nav = navigator;
  if (nav.globalPrivacyControl === true || nav.doNotTrack === "1" || window.doNotTrack === "1") return;
  try {
    if (localStorage.getItem("cu_analytics_off") === "1" || localStorage.getItem("ah_optout") === "1") return;
  } catch (e) {
    /* storage blocked: no stored opt-out can exist, continue */
  }
  var tag = document.createElement("script");
  tag.defer = true;
  tag.src = "/assets/analytics-tracker.js";
  tag.setAttribute("data-endpoint", "/_ah/c");
  tag.setAttribute("data-optout-key", "cu_analytics_off");
  (document.head || document.documentElement).appendChild(tag);
})();
