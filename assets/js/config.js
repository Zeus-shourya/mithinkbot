/* ==========================================================================
   MiThinkBot — site configuration (edit this file, no build needed)
   ========================================================================== */
window.YP_CONFIG = {
  /* ---------------------------------------------------------------------
     BACKEND (accounts, messages and the document counter)
       "auto"  → on localhost the dev server's /api (server.py); elsewhere
                 ONLINE_URL if set, otherwise "local" (this browser only)
       "online"→ always ONLINE_URL
       "api"   → always API_URL (e.g. a hosted copy of server.py)
       "local" → no server; accounts live only in this browser
     --------------------------------------------------------------------- */
  BACKEND: "auto",
  ONLINE_URL: "https://script.google.com/macros/s/AKfycbyTj9SwEuf3EzDuuHO-cf81wtz_9QcFq8FxOnN-BfMA5smoq44-S2rZU3xcQUpEDoF3Mg/exec",
  API_URL: "/api",

  /* "Continue with Google" on the login page: this website's number at Google
     (Google Cloud › Google Auth Platform › Clients). Public, not a secret.
     Leave blank to hide the button. */
  GOOGLE_CLIENT_ID: "731641082446-0va8t7udrl49nt0ns274c1540bgt9i72.apps.googleusercontent.com",

  /* Anonymous tool-usage events (tool name, file count, sizes, duration).
     File names and contents are never sent. */
  LOG_TOOL_USAGE: true,

  /* ---------------------------------------------------------------------
     ANALYTICS — leave blank to disable. Counts on the real domain only and
     follows the visitor's cookie choice (YP.cookies in core.js).
     --------------------------------------------------------------------- */
  ANALYTICS: {
    GA4_ID: "G-N8FXZHSNH4",  // property "mithinkbot.com" in mithinkbot@gmail.com; "" switches it off
    GTM_ID: ""             // "GTM-XXXXXXX"
  },

  /* ---------------------------------------------------------------------
     ADS — disabled by default. When enabled, slots marked
     <div class="ad-slot" data-ad="..."> render AdSense units.
     --------------------------------------------------------------------- */
  ADS: {
    ENABLED: false,
    ADSENSE_CLIENT: "",    // "ca-pub-XXXXXXXXXXXXXXXX"
    SLOTS: { "home-mid": "", "tool-below": "" }   // ad unit ids
  },

  /* Per-visit limits (nothing is uploaded; these only protect the visitor's device memory) */
  LIMITS: { maxFileMB: 250, maxFiles: 50 },

  CONTACT_EMAIL: "mithinkbot@gmail.com"
};
