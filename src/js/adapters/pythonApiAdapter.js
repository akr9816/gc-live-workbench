(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GCPythonApiAdapter = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /**
   * Phase 2 Upgrade Adapter (Option A: Local Python FastAPI Backend).
   * Conforms to docs/backend_upgrade_contract.md.
   * Note: Per W3C Secure Context specification, HTTPS pages (GitHub Pages)
   * can fetch http://127.0.0.1:<port> when the local backend enables CORS.
   */
  function PythonApiAdapter(apiBaseUrl) {
    this.mode = "python_api";
    this.baseUrl = String(apiBaseUrl || "http://127.0.0.1:8765").replace(/\/+$/, "");
  }

  PythonApiAdapter.prototype._request = async function (path, options) {
    const url = `${this.baseUrl}${path}`;
    const opts = Object.assign(
      {
        headers: { "Content-Type": "application/json" },
      },
      options || {}
    );
    const res = await fetch(url, opts);
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        detail = body.detail || body.root_cause || detail;
      } catch (_) {
        // ignore JSON parse error
      }
      throw new Error(`Python 後端回應錯誤 (${path}): ${detail}`);
    }
    return res.json();
  };

  PythonApiAdapter.prototype.healthCheck = async function () {
    const data = await this._request("/api/health", { method: "GET" });
    return {
      ok: Boolean(data && data.status === "OK"),
      mode: this.mode,
      version: data.version || "2.0",
      message: data.message || `已連線本機 Python 後端 (${this.baseUrl})`,
      workspaceRoot: data.workspace_root || null,
    };
  };

  PythonApiAdapter.prototype.listCalibrations = async function () {
    const data = await this._request("/api/calibrations", { method: "GET" });
    return data.calibrations || [];
  };

  PythonApiAdapter.prototype.saveCalibration = async function (calibObj) {
    return this._request("/api/calibrations", {
      method: "POST",
      body: JSON.stringify(calibObj),
    });
  };

  PythonApiAdapter.prototype.listRuns = async function () {
    const data = await this._request("/api/runs", { method: "GET" });
    return data.runs || [];
  };

  PythonApiAdapter.prototype.loadRun = async function (runId) {
    return this._request(`/api/runs/${encodeURIComponent(runId)}`, { method: "GET" });
  };

  PythonApiAdapter.prototype.saveRun = async function (runObj) {
    const id = runObj.run_id || `run_${Date.now()}`;
    return this._request(`/api/runs/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(runObj),
    });
  };

  PythonApiAdapter.prototype.deleteRun = async function (runId) {
    return this._request(`/api/runs/${encodeURIComponent(runId)}`, { method: "DELETE" });
  };

  PythonApiAdapter.prototype.getRtProfile = async function () {
    return this._request("/api/rt-profile", { method: "GET" });
  };

  PythonApiAdapter.prototype.saveRtProfile = async function (profileObj) {
    return this._request("/api/rt-profile", {
      method: "PUT",
      body: JSON.stringify(profileObj),
    });
  };

  PythonApiAdapter.prototype.exportBundle = async function (runObj, calibObj, calcResult, options) {
    return this._request("/api/export", {
      method: "POST",
      body: JSON.stringify({
        run: runObj,
        calibration: calibObj,
        options: options || {},
      }),
    });
  };

  return PythonApiAdapter;
});
