(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../../assets/defaultCalibration.js"),
      require("../agilentParser.js"),
      require("../exportEngine.js")
    );
  } else {
    root.GCBrowserLocalAdapter = factory(
      root.GCDefaultCalibration,
      root.GCAgilentParser,
      root.GCExportEngine
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (DefaultCalib, AgilentParser, ExportEngine) {
  "use strict";

  const KEY_CALIBS = "gc_live_calibrations_v1";
  const KEY_RUNS = "gc_live_runs_v1";
  const KEY_RT_PROFILE = "gc_live_rt_profile_v1";

  function readJson(key, fallback) {
    try {
      if (typeof localStorage === "undefined") return fallback;
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(key, JSON.stringify(value));
  }

  function triggerDownload(blobOrBytes, mime, filename) {
    const blob =
      blobOrBytes instanceof Blob ? blobOrBytes : new Blob([blobOrBytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  async function writeFileToSubdir(rootDirHandle, pathSegments, filename, content, protectOverwrite) {
    let dir = rootDirHandle;
    for (let i = 0; i < pathSegments.length; i += 1) {
      dir = await dir.getDirectoryHandle(pathSegments[i], { create: true });
    }

    if (protectOverwrite) {
      let exists = false;
      try {
        await dir.getFileHandle(filename, { create: false });
        exists = true;
      } catch (_) {
        exists = false;
      }
      if (exists) {
        const err = new Error(
          `防覆寫保護：${pathSegments.join("/")}/${filename} 已存在，禁止覆寫原始實驗檔。請改名（例如加上 _v2）或改存至 02_Analysis/GC_Live。`
        );
        err.code = "FILE_EXISTS_PROTECTED";
        throw err;
      }
    }

    const fileHandle = await dir.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    return `${pathSegments.join("/")}/${filename}`;
  }

  function BrowserLocalAdapter() {
    this.mode = "browser_local";
    this.projectDirHandle = null;
    this.projectDirName = null;
  }

  BrowserLocalAdapter.prototype.healthCheck = async function () {
    return {
      ok: true,
      mode: this.mode,
      message: "階段一：純前端離線 PWA 模式（瀏覽器本機儲存）",
      supportsFsAccess: typeof window !== "undefined" && typeof window.showDirectoryPicker === "function",
      boundFolderName: this.projectDirName,
    };
  };

  BrowserLocalAdapter.prototype.bindProjectDirectory = async function () {
    if (typeof window === "undefined" || typeof window.showDirectoryPicker !== "function") {
      throw new Error("目前瀏覽器不支援 File System Access API，將自動使用標準檔案下載。");
    }
    const handle = await window.showDirectoryPicker({ mode: "readwrite" });
    this.projectDirHandle = handle;
    this.projectDirName = handle.name;
    return { name: handle.name };
  };

  BrowserLocalAdapter.prototype.unbindProjectDirectory = function () {
    this.projectDirHandle = null;
    this.projectDirName = null;
  };

  BrowserLocalAdapter.prototype.listCalibrations = async function () {
    const custom = readJson(KEY_CALIBS, []);
    const base = Object.assign({}, DefaultCalib, { locked: true });
    const map = new Map();
    map.set(base.calibration_id, base);
    for (let i = 0; i < custom.length; i += 1) {
      const c = custom[i];
      if (!c || !c.calibration_id || c.calibration_id === base.calibration_id) continue;
      map.set(c.calibration_id, Object.assign({}, c, { locked: false }));
    }
    return Array.from(map.values());
  };

  BrowserLocalAdapter.prototype.saveCalibration = async function (calibObj) {
    const id = String((calibObj && calibObj.calibration_id) || "").trim();
    if (!id) throw new Error("校正檔 ID 不可為空");
    if (id === DefaultCalib.calibration_id) {
      throw new Error(
        `基準校正檔 ${DefaultCalib.calibration_id} 已唯讀鎖定，請另存新的校正檔 ID（例如 2027-01-15）。`
      );
    }

    const custom = readJson(KEY_CALIBS, []).filter(function (c) {
      return c && c.calibration_id !== id;
    });
    const sanitized = {
      calibration_id: id,
      instrument: calibObj.instrument || DefaultCalib.instrument,
      internal_standard: calibObj.internal_standard || "N2",
      stp_temp_C: Number(calibObj.stp_temp_C) || 25.0,
      molar_volume_mL_mol: Number(calibObj.molar_volume_mL_mol) || 24465.0,
      formula_mode: "origin_slope_f0",
      locked: false,
      species: calibObj.species,
    };
    custom.push(sanitized);
    writeJson(KEY_CALIBS, custom);
    return sanitized;
  };

  BrowserLocalAdapter.prototype.deleteCalibration = async function (calibId) {
    if (calibId === DefaultCalib.calibration_id) {
      throw new Error(`基準校正檔 ${DefaultCalib.calibration_id} 已鎖定，不可刪除。`);
    }
    const custom = readJson(KEY_CALIBS, []).filter(function (c) {
      return c && c.calibration_id !== calibId;
    });
    writeJson(KEY_CALIBS, custom);
    return { deleted: calibId };
  };

  BrowserLocalAdapter.prototype.listRuns = async function () {
    const runsObj = readJson(KEY_RUNS, {});
    return Object.values(runsObj).sort(function (a, b) {
      return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
    });
  };

  BrowserLocalAdapter.prototype.loadRun = async function (runId) {
    const runsObj = readJson(KEY_RUNS, {});
    return runsObj[runId] || null;
  };

  BrowserLocalAdapter.prototype.saveRun = async function (runObj) {
    const runsObj = readJson(KEY_RUNS, {});
    const id = runObj.run_id || `run_${Date.now()}`;
    const saved = Object.assign({}, runObj, {
      run_id: id,
      updated_at: new Date().toISOString(),
    });
    runsObj[id] = saved;
    writeJson(KEY_RUNS, runsObj);
    return saved;
  };

  BrowserLocalAdapter.prototype.deleteRun = async function (runId) {
    const runsObj = readJson(KEY_RUNS, {});
    delete runsObj[runId];
    writeJson(KEY_RUNS, runsObj);
    return { deleted: runId };
  };

  BrowserLocalAdapter.prototype.getRtProfile = async function () {
    const saved = readJson(KEY_RT_PROFILE, null);
    return Object.assign({}, AgilentParser.DEFAULT_RT_PROFILE, saved || {});
  };

  BrowserLocalAdapter.prototype.saveRtProfile = async function (profileObj) {
    writeJson(KEY_RT_PROFILE, profileObj);
    return profileObj;
  };

  BrowserLocalAdapter.prototype.exportBundle = async function (runObj, calibObj, calcResult, options) {
    const opts = options || {};
    const datePrefix = String(runObj.run_date || new Date().toISOString().slice(0, 10)).replace(
      /[^0-9-]/g,
      ""
    );
    const stem = ExportEngine.sanitizeStem(runObj.sample_name, "gc_run");
    const suffix = opts.versionSuffix ? `_${ExportEngine.sanitizeStem(opts.versionSuffix, "v2")}` : "";
    const baseName = `${datePrefix}_${stem}${suffix}`;

    const excelFilename = `${baseName}.xlsx`;
    const csvFilename = `${baseName}_gc_origin.csv`;
    const mdFilename = `${baseName}_gc_report.md`;

    const targets = opts.targets || { xlsx: true, csv: true, md: true };
    const writtenPaths = [];

    const excelBytes = targets.xlsx
      ? await ExportEngine.buildExcelBuffer(runObj, calibObj, calcResult)
      : null;
    const csvText = targets.csv ? ExportEngine.buildOriginCsv(calcResult) : null;
    const mdText = targets.md ? ExportEngine.buildMarkdownReport(runObj, calibObj, calcResult) : null;

    if (opts.useBoundFolder && this.projectDirHandle) {
      if (excelBytes) {
        const sub = opts.saveExcelToAnalysis ? ["02_Analysis", "GC_Live"] : ["01_RawData", "GC"];
        const protect = !opts.saveExcelToAnalysis;
        const p = await writeFileToSubdir(this.projectDirHandle, sub, excelFilename, excelBytes, protect);
        writtenPaths.push(`${this.projectDirName}/${p}`);
      }
      if (csvText) {
        const p = await writeFileToSubdir(
          this.projectDirHandle,
          ["02_Analysis", "GC_Live"],
          csvFilename,
          csvText,
          false
        );
        writtenPaths.push(`${this.projectDirName}/${p}`);
      }
      if (mdText) {
        const p = await writeFileToSubdir(
          this.projectDirHandle,
          ["02_Analysis", "GC_Live"],
          mdFilename,
          mdText,
          false
        );
        writtenPaths.push(`${this.projectDirName}/${p}`);
      }
      return { destination: "folder", files: writtenPaths };
    }

    // Standard browser downloads
    if (excelBytes) {
      triggerDownload(
        excelBytes,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        excelFilename
      );
      writtenPaths.push(excelFilename);
    }
    if (csvText) {
      triggerDownload(csvText, "text/csv;charset=utf-8", csvFilename);
      writtenPaths.push(csvFilename);
    }
    if (mdText) {
      triggerDownload(mdText, "text/markdown;charset=utf-8", mdFilename);
      writtenPaths.push(mdFilename);
    }

    return { destination: "download", files: writtenPaths };
  };

  return BrowserLocalAdapter;
});
