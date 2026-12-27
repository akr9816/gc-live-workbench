(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GCGoogleDriveConfig = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Public OAuth 2.0 Web Client ID only (GIS SPA flow; NEVER include client_secret).
  return {
    defaultClientId: "18933689944-j7u5au39h13qug0tsl5hsc4v8uqqe3ho.apps.googleusercontent.com",
    scope: "https://www.googleapis.com/auth/drive.file",
    rootFolderName: "GC_Live_Sync",
  };
});
