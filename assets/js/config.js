/* ==========================================================================
   MiThinkBot — site configuration (edit this file, no build needed)
   ========================================================================== */
window.YP_CONFIG = {
  /* ---------------------------------------------------------------------
     BACKEND (accounts + data collection into a spreadsheet)
       "auto"  → on localhost uses the Python dev server's /api
                 (writes data/MiThinkBot-Data.xlsx); elsewhere uses SHEETS_URL
                 if set, otherwise falls back to "local" (browser only).
       "sheets"→ always use the Google Apps Script web app in SHEETS_URL
       "api"   → always use API_URL (e.g. a hosted copy of server.py)
       "local" → no server; accounts live only in this browser
     See backend/SETUP.md.
     --------------------------------------------------------------------- */
  BACKEND: "auto",
  SHEETS_URL: "https://script.google.com/macros/s/AKfycbyTj9SwEuf3EzDuuHO-cf81wtz_9QcFq8FxOnN-BfMA5smoq44-S2rZU3xcQUpEDoF3Mg/exec",
  API_URL: "/api",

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
