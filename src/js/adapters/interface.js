(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GCAdapterInterface = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MODE_BROWSER = "browser_local";
  const MODE_PYTHON = "python_api";
  const CONFIG_STORAGE_KEY = "gc_live_adapter_config_v1";

  const REQUIRED_METHODS = [
    "healthCheck",
    "listCalibrations",
    "saveCalibration",
    "listRuns",
    "loadRun",
    "saveRun",
    "deleteRun",
    "getRtProfile",
    "saveRtProfile",
    "exportBundle",
  ];

  function validateAdapter(adapter) {
    for (let i = 0; i < REQUIRED_METHODS.length; i += 1) {
      const m = REQUIRED_METHODS[i];
      if (typeof adapter[m] !== "function") {
        throw new Error(`Adapter missing required method: ${m}`);
      }
    }
    return adapter;
  }

  function loadAdapterConfig() {
    const fallback = { mode: MODE_BROWSER, apiBaseUrl: "http://127.0.0.1:8765" };
    try {
      if (typeof localStorage === "undefined") return fallback;
      const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        mode: parsed.mode === MODE_PYTHON ? MODE_PYTHON : MODE_BROWSER,
        apiBaseUrl: String(parsed.apiBaseUrl || fallback.apiBaseUrl).replace(/\/+$/, ""),
      };
    } catch (_) {
      return fallback;
    }
  }

  function saveAdapterConfig(cfg) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
      }
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function createAdapter(config, deps) {
    const cfg = config || loadAdapterConfig();
    if (cfg.mode === MODE_PYTHON && deps && deps.PythonApiAdapter) {
      return validateAdapter(new deps.PythonApiAdapter(cfg.apiBaseUrl));
    }
    return validateAdapter(new deps.BrowserLocalAdapter());
  }

  return {
    MODE_BROWSER,
    MODE_PYTHON,
    REQUIRED_METHODS,
    validateAdapter,
    loadAdapterConfig,
    saveAdapterConfig,
    createAdapter,
  };
});
