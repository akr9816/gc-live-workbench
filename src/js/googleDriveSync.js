(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../assets/googleDriveConfig.js"),
      require("./exportEngine.js")
    );
  } else {
    root.GCGoogleDriveSync = factory(root.GCGoogleDriveConfig, root.GCExportEngine);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (DriveConfig, ExportEngine) {
  "use strict";

  const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
  const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
  const FOLDER_MIME = "application/vnd.google-apps.folder";
  const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";

  const KEY_CLIENT_ID = "gc_live_gdrive_client_id_v1";
  const KEY_SYNC_META = "gc_live_gdrive_sync_meta_v1";

  function readStorageJson(key, fallback) {
    try {
      if (typeof localStorage === "undefined") return fallback;
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeStorageJson(key, value) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(key, JSON.stringify(value));
      }
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function getConfiguredClientId() {
    try {
      if (typeof localStorage !== "undefined") {
        const override = localStorage.getItem(KEY_CLIENT_ID);
        if (override && override.trim()) return override.trim();
      }
    } catch (_) {
      // ignore
    }
    return (DriveConfig && DriveConfig.defaultClientId) || "";
  }

  function setConfiguredClientId(clientId) {
    try {
      if (typeof localStorage !== "undefined") {
        const cleaned = String(clientId || "").trim();
        if (!cleaned) {
          localStorage.removeItem(KEY_CLIENT_ID);
        } else {
          localStorage.setItem(KEY_CLIENT_ID, cleaned);
        }
      }
    } catch (_) {
      // ignore
    }
  }

  function canonicalRunFingerprint(run) {
    if (!run) return "";
    return JSON.stringify({
      sample_name: run.sample_name || "",
      run_date: run.run_date || "",
      calibration_id: run.calibration_id || "",
      feed: run.feed || {},
      bypass: run.bypass || [],
      points: (run.points || []).map(function (p) {
        return {
          note: p.note || "",
          temp_c: p.temp_c ?? null,
          tos_min: p.tos_min ?? null,
          a_n2: p.a_n2 ?? null,
          a_co2: p.a_co2 ?? null,
          a_co: p.a_co ?? 0,
          a_ch4: p.a_ch4 ?? 0,
          a_meoh: p.a_meoh ?? 0,
        };
      }),
    });
  }

  function loadGisScript() {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return Promise.reject(new Error("僅支援於瀏覽器環境載入 Google 登入元件"));
    }
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      return Promise.resolve(window.google.accounts.oauth2);
    }
    return new Promise(function (resolve, reject) {
      const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
      if (existing) {
        existing.addEventListener("load", function () {
          if (window.google && window.google.accounts && window.google.accounts.oauth2) {
            resolve(window.google.accounts.oauth2);
          } else {
            reject(new Error("Google 登入元件載入失敗"));
          }
        });
        existing.addEventListener("error", function () {
          reject(new Error("無法載入 Google 登入元件（請確認網路連線）"));
        });
        return;
      }
      const script = document.createElement("script");
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = function () {
        if (window.google && window.google.accounts && window.google.accounts.oauth2) {
          resolve(window.google.accounts.oauth2);
        } else {
          reject(new Error("Google 登入元件載入失敗"));
        }
      };
      script.onerror = function () {
        reject(new Error("無法載入 Google 登入元件（目前可能處於離線狀態）"));
      };
      document.head.appendChild(script);
    });
  }

  function escapeDriveQuery(val) {
    return String(val || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  }

  function buildMultipartBody(metadata, contentBytes, contentType) {
    const boundary = "gc_live_boundary_" + Math.random().toString(16).slice(2);
    const enc = new TextEncoder();
    const part1 = enc.encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
        metadata
      )}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`
    );
    const bodyBytes =
      contentBytes instanceof Uint8Array
        ? contentBytes
        : typeof contentBytes === "string"
        ? enc.encode(contentBytes)
        : new Uint8Array(contentBytes);
    const part3 = enc.encode(`\r\n--${boundary}--`);

    const merged = new Uint8Array(part1.length + bodyBytes.length + part3.length);
    merged.set(part1, 0);
    merged.set(bodyBytes, part1.length);
    merged.set(part3, part1.length + bodyBytes.length);

    return {
      contentType: `multipart/related; boundary=${boundary}`,
      body: merged,
    };
  }

  function GoogleDriveSyncClient(options) {
    const opts = options || {};
    this.fetchImpl = opts.fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
    this.accessToken = opts.accessToken || null;
    this.tokenExpiresAt = opts.tokenExpiresAt || 0;
    this.userInfo = opts.userInfo || null;
    this.folderCache = null;
    this.rootFolderName = (DriveConfig && DriveConfig.rootFolderName) || "GC_Live_Sync";
    this.scope = (DriveConfig && DriveConfig.scope) || "https://www.googleapis.com/auth/drive.file";
  }

  GoogleDriveSyncClient.prototype.isSignedIn = function () {
    return Boolean(this.accessToken) && Date.now() < this.tokenExpiresAt - 15000;
  };

  GoogleDriveSyncClient.prototype.signOut = function () {
    const token = this.accessToken;
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.userInfo = null;
    this.folderCache = null;
    if (
      token &&
      typeof window !== "undefined" &&
      window.google &&
      window.google.accounts &&
      window.google.accounts.oauth2
    ) {
      try {
        window.google.accounts.oauth2.revoke(token, function () {});
      } catch (_) {
        // ignore revoke error
      }
    }
  };

  GoogleDriveSyncClient.prototype.signIn = async function (promptMode) {
    const clientId = getConfiguredClientId();
    if (!clientId) {
      throw new Error("尚未設定 Google OAuth Client ID，請至「設定」頁面填入。");
    }
    const oauth2 = await loadGisScript();
    const self = this;

    const tokenResp = await new Promise(function (resolve, reject) {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: self.scope,
        callback: function (resp) {
          if (resp && resp.error) {
            reject(new Error(`Google 授權失敗：${resp.error_description || resp.error}`));
            return;
          }
          if (!resp || !resp.access_token) {
            reject(new Error("未取得有效 Google 存取權杖"));
            return;
          }
          resolve(resp);
        },
        error_callback: function (err) {
          reject(new Error(`Google 登入視窗已關閉或失敗：${(err && err.type) || "unknown"}`));
        },
      });
      client.requestAccessToken({ prompt: promptMode || "" });
    });

    this.accessToken = tokenResp.access_token;
    const expiresInSec = Number(tokenResp.expires_in) || 3500;
    this.tokenExpiresAt = Date.now() + expiresInSec * 1000;
    this.folderCache = null;

    // Fetch display info gracefully
    try {
      const about = await this._apiJson(`${DRIVE_API_BASE}/about?fields=user(displayName,emailAddress)`);
      this.userInfo = (about && about.user) || null;
    } catch (_) {
      this.userInfo = { displayName: "Google 帳號", emailAddress: "" };
    }

    return {
      signedIn: true,
      user: this.userInfo,
      expiresAt: this.tokenExpiresAt,
    };
  };

  GoogleDriveSyncClient.prototype._ensureAuth = async function () {
    if (!this.isSignedIn()) {
      throw new Error("請先點擊「登入 Google」完成授權（或權杖已逾時需重新登入）。");
    }
  };

  GoogleDriveSyncClient.prototype._apiFetch = async function (url, options) {
    await this._ensureAuth();
    if (!this.fetchImpl) {
      throw new Error("目前執行環境缺少 fetch API");
    }
    const headers = Object.assign(
      { Authorization: `Bearer ${this.accessToken}` },
      (options && options.headers) || {}
    );
    const res = await this.fetchImpl(url, Object.assign({}, options || {}, { headers }));
    if (res.status === 401) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
      throw new Error("Google 授權權杖已過期，請重新點擊「登入 Google」。");
    }
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        detail = (errJson && errJson.error && errJson.error.message) || detail;
      } catch (_) {
        // ignore
      }
      throw new Error(`Google Drive API 錯誤：${detail}`);
    }
    return res;
  };

  GoogleDriveSyncClient.prototype._apiJson = async function (url, options) {
    const res = await this._apiFetch(url, options);
    return res.json();
  };

  GoogleDriveSyncClient.prototype.listFiles = async function (query, fields) {
    const f = fields || "files(id,name,mimeType,modifiedTime,appProperties)";
    const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(query)}&fields=${encodeURIComponent(
      f
    )}&pageSize=200&spaces=drive`;
    const data = await this._apiJson(url, { method: "GET" });
    return (data && data.files) || [];
  };

  GoogleDriveSyncClient.prototype.findOrCreateFolder = async function (name, parentId, roleTag) {
    let files = [];
    if (roleTag && !parentId) {
      const roleQ = `mimeType='${FOLDER_MIME}' and trashed=false and appProperties has { key='gc_live_role' and value='${escapeDriveQuery(
        roleTag
      )}' }`;
      files = await this.listFiles(roleQ);
    }
    if (files.length === 0) {
      let q = `mimeType='${FOLDER_MIME}' and trashed=false and name='${escapeDriveQuery(name)}'`;
      if (parentId) {
        q += ` and '${escapeDriveQuery(parentId)}' in parents`;
      }
      files = await this.listFiles(q);
    }
    if (files.length > 0) {
      return files[0].id;
    }

    const meta = {
      name,
      mimeType: FOLDER_MIME,
    };
    if (parentId) meta.parents = [parentId];
    if (roleTag) meta.appProperties = { gc_live_role: roleTag };

    const created = await this._apiJson(`${DRIVE_API_BASE}/files?fields=id,name`, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify(meta),
    });
    return created.id;
  };

  GoogleDriveSyncClient.prototype.ensureWorkspaceFolders = async function () {
    if (this.folderCache) return this.folderCache;
    const rootId = await this.findOrCreateFolder(this.rootFolderName, null, "root");
    const runsId = await this.findOrCreateFolder("runs", rootId, null);
    const configId = await this.findOrCreateFolder("config", rootId, null);
    const exportsId = await this.findOrCreateFolder("exports", rootId, null);
    this.folderCache = { rootId, runsId, configId, exportsId };
    return this.folderCache;
  };

  GoogleDriveSyncClient.prototype.downloadJsonFile = async function (fileId) {
    const res = await this._apiFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`, {
      method: "GET",
    });
    return res.json();
  };

  GoogleDriveSyncClient.prototype.upsertFile = async function (
    folderId,
    filename,
    contentBytes,
    contentType,
    existingFileId
  ) {
    const metadata = existingFileId ? { name: filename } : { name: filename, parents: [folderId] };
    const mp = buildMultipartBody(metadata, contentBytes, contentType);
    const url = existingFileId
      ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(
          existingFileId
        )}?uploadType=multipart&fields=id,name,modifiedTime`
      : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,modifiedTime`;

    return this._apiJson(url, {
      method: existingFileId ? "PATCH" : "POST",
      headers: { "Content-Type": mp.contentType },
      body: mp.body,
    });
  };

  GoogleDriveSyncClient.prototype.pushAll = async function (localSnapshot) {
    const folders = await this.ensureWorkspaceFolders();
    const syncMeta = readStorageJson(KEY_SYNC_META, { runs: {} });
    syncMeta.runs = syncMeta.runs || {};

    // List existing remote run files
    const remoteRunFiles = await this.listFiles(
      `'${escapeDriveQuery(folders.runsId)}' in parents and trashed=false`
    );
    const remoteRunMap = new Map();
    remoteRunFiles.forEach(function (f) {
      remoteRunMap.set(f.name, f);
    });

    const uploadedRuns = [];
    const skippedConflicts = [];
    const localRuns = (localSnapshot && localSnapshot.runs) || [];

    for (let i = 0; i < localRuns.length; i += 1) {
      const run = localRuns[i];
      if (!run || !run.run_id) continue;
      const filename = `${ExportEngine.sanitizeStem(run.run_id, "run")}.gcrun.json`;
      const existing = remoteRunMap.get(filename);
      const localFp = canonicalRunFingerprint(run);

      if (existing) {
        const lastSynced = syncMeta.runs[run.run_id] || null;
        // Check remote content before overwriting if remote modifiedTime changed since last sync
        if (!lastSynced || existing.modifiedTime !== lastSynced.remoteModifiedTime) {
          try {
            const remoteObj = await this.downloadJsonFile(existing.id);
            const remoteFp = canonicalRunFingerprint(remoteObj);
            if (remoteFp === localFp) {
              syncMeta.runs[run.run_id] = {
                fingerprint: localFp,
                localUpdatedAt: run.updated_at || "",
                remoteModifiedTime: existing.modifiedTime,
              };
              continue;
            }
            const remoteNewer =
              remoteObj &&
              remoteObj.updated_at &&
              lastSynced &&
              remoteObj.updated_at > (lastSynced.remoteUpdatedAt || "");
            if (remoteNewer && (!lastSynced || lastSynced.fingerprint !== remoteFp)) {
              skippedConflicts.push({
                run_id: run.run_id,
                sample_name: run.sample_name || run.run_id,
                reason: "雲端已有較新修改，已略過覆寫（請先點「從雲端拉取」合併）",
              });
              continue;
            }
          } catch (_) {
            // If remote JSON is unreadable, proceed to upload local valid copy
          }
        } else if (lastSynced && lastSynced.fingerprint === localFp) {
          // Unchanged since last sync
          continue;
        }
      }

      const saved = await this.upsertFile(
        folders.runsId,
        filename,
        JSON.stringify(run, null, 2),
        "application/json",
        existing ? existing.id : null
      );
      syncMeta.runs[run.run_id] = {
        fingerprint: localFp,
        localUpdatedAt: run.updated_at || "",
        remoteUpdatedAt: run.updated_at || "",
        remoteModifiedTime: saved.modifiedTime,
      };
      uploadedRuns.push(run.sample_name || run.run_id);
    }

    // Push custom calibrations & RT profile
    const remoteCfgFiles = await this.listFiles(
      `'${escapeDriveQuery(folders.configId)}' in parents and trashed=false`
    );
    const cfgMap = new Map();
    remoteCfgFiles.forEach(function (f) {
      cfgMap.set(f.name, f);
    });

    const customCalibs = ((localSnapshot && localSnapshot.calibrations) || []).filter(function (c) {
      return c && !c.locked;
    });
    const calibFile = cfgMap.get("calibrations.json");
    await this.upsertFile(
      folders.configId,
      "calibrations.json",
      JSON.stringify({ updated_at: new Date().toISOString(), calibrations: customCalibs }, null, 2),
      "application/json",
      calibFile ? calibFile.id : null
    );

    const rtFile = cfgMap.get("rt_profiles.json");
    await this.upsertFile(
      folders.configId,
      "rt_profiles.json",
      JSON.stringify(
        { updated_at: new Date().toISOString(), rt_profile: (localSnapshot && localSnapshot.rtProfile) || {} },
        null,
        2
      ),
      "application/json",
      rtFile ? rtFile.id : null
    );

    writeStorageJson(KEY_SYNC_META, syncMeta);

    return {
      uploadedRuns,
      skippedConflicts,
      customCalibCount: customCalibs.length,
      folderName: this.rootFolderName,
    };
  };

  GoogleDriveSyncClient.prototype.pullAll = async function (localSnapshot) {
    const folders = await this.ensureWorkspaceFolders();
    const syncMeta = readStorageJson(KEY_SYNC_META, { runs: {} });
    syncMeta.runs = syncMeta.runs || {};

    const localRunsMap = new Map();
    ((localSnapshot && localSnapshot.runs) || []).forEach(function (r) {
      if (r && r.run_id) localRunsMap.set(r.run_id, r);
    });

    const remoteRunFiles = await this.listFiles(
      `'${escapeDriveQuery(folders.runsId)}' in parents and trashed=false`
    );

    const addedRuns = [];
    const updatedRuns = [];
    const conflictCopies = [];
    const runsToSave = [];

    for (let i = 0; i < remoteRunFiles.length; i += 1) {
      const rf = remoteRunFiles[i];
      if (!rf.name || !rf.name.endsWith(".gcrun.json")) continue;

      let remoteRun;
      try {
        remoteRun = await this.downloadJsonFile(rf.id);
      } catch (_) {
        continue;
      }
      if (!remoteRun || !remoteRun.run_id) continue;

      const remoteFp = canonicalRunFingerprint(remoteRun);
      const localRun = localRunsMap.get(remoteRun.run_id);

      if (!localRun) {
        runsToSave.push(remoteRun);
        addedRuns.push(remoteRun.sample_name || remoteRun.run_id);
        syncMeta.runs[remoteRun.run_id] = {
          fingerprint: remoteFp,
          localUpdatedAt: remoteRun.updated_at || "",
          remoteUpdatedAt: remoteRun.updated_at || "",
          remoteModifiedTime: rf.modifiedTime,
        };
        continue;
      }

      const localFp = canonicalRunFingerprint(localRun);
      if (localFp === remoteFp) {
        syncMeta.runs[remoteRun.run_id] = {
          fingerprint: remoteFp,
          localUpdatedAt: localRun.updated_at || "",
          remoteUpdatedAt: remoteRun.updated_at || "",
          remoteModifiedTime: rf.modifiedTime,
        };
        continue;
      }

      const lastSynced = syncMeta.runs[remoteRun.run_id] || null;
      const localUnchanged = Boolean(lastSynced && lastSynced.fingerprint === localFp);
      const remoteUnchanged = Boolean(lastSynced && lastSynced.fingerprint === remoteFp);

      if (localUnchanged) {
        runsToSave.push(remoteRun);
        updatedRuns.push(remoteRun.sample_name || remoteRun.run_id);
        syncMeta.runs[remoteRun.run_id] = {
          fingerprint: remoteFp,
          localUpdatedAt: remoteRun.updated_at || "",
          remoteUpdatedAt: remoteRun.updated_at || "",
          remoteModifiedTime: rf.modifiedTime,
        };
      } else if (remoteUnchanged) {
        // Local has newer unpushed edits; do not overwrite local
        continue;
      } else {
        // True conflict: both local and remote changed divergently -> preserve cloud copy as _conflict
        const conflictCopy = Object.assign({}, remoteRun, {
          run_id: `${remoteRun.run_id}_conflict_${Date.now()}_${i}`,
          sample_name: `${remoteRun.sample_name || "Run"}_cloud_conflict`,
        });
        runsToSave.push(conflictCopy);
        conflictCopies.push(conflictCopy.sample_name);
      }
    }

    // Pull config files
    const remoteCfgFiles = await this.listFiles(
      `'${escapeDriveQuery(folders.configId)}' in parents and trashed=false`
    );
    const cfgMap = new Map();
    remoteCfgFiles.forEach(function (f) {
      cfgMap.set(f.name, f);
    });

    let pulledCalibrations = [];
    const calibFile = cfgMap.get("calibrations.json");
    if (calibFile) {
      try {
        const data = await this.downloadJsonFile(calibFile.id);
        if (data && Array.isArray(data.calibrations)) {
          pulledCalibrations = data.calibrations.filter(function (c) {
            return c && c.calibration_id && !c.locked;
          });
        }
      } catch (_) {
        // ignore
      }
    }

    let pulledRtProfile = null;
    const rtFile = cfgMap.get("rt_profiles.json");
    if (rtFile) {
      try {
        const data = await this.downloadJsonFile(rtFile.id);
        if (data && data.rt_profile && typeof data.rt_profile === "object") {
          pulledRtProfile = data.rt_profile;
        }
      } catch (_) {
        // ignore
      }
    }

    writeStorageJson(KEY_SYNC_META, syncMeta);

    return {
      runsToSave,
      addedRuns,
      updatedRuns,
      conflictCopies,
      pulledCalibrations,
      pulledRtProfile,
    };
  };

  GoogleDriveSyncClient.prototype.exportBundleToDrive = async function (
    runObj,
    calibObj,
    calcResult,
    options
  ) {
    const opts = options || {};
    const folders = await this.ensureWorkspaceFolders();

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

    const existingSubfolders = await this.listFiles(
      `mimeType='${FOLDER_MIME}' and trashed=false and name='${escapeDriveQuery(
        baseName
      )}' and '${escapeDriveQuery(folders.exportsId)}' in parents`
    );
    let bundleFolderId = existingSubfolders.length > 0 ? existingSubfolders[0].id : null;

    const existingMap = new Map();
    if (bundleFolderId) {
      const existingExports = await this.listFiles(
        `'${escapeDriveQuery(bundleFolderId)}' in parents and trashed=false`
      );
      existingExports.forEach(function (f) {
        existingMap.set(f.name, f);
      });
    }

    const bundlePath = `${this.rootFolderName}/exports/${baseName}`;

    if (targets.xlsx && existingMap.has(excelFilename)) {
      const err = new Error(
        `防覆寫保護：Google Drive ${bundlePath}/${excelFilename} 已存在。請於「版本後綴」填入 v2 等標記再匯出，避免覆寫既定實驗紀錄。`
      );
      err.code = "FILE_EXISTS_PROTECTED";
      throw err;
    }

    if (!bundleFolderId && (targets.xlsx || targets.csv || targets.md)) {
      bundleFolderId = await this.findOrCreateFolder(baseName, folders.exportsId, null);
    }

    const uploadedFiles = [];

    if (targets.xlsx) {
      const excelBytes = await ExportEngine.buildExcelBuffer(runObj, calibObj, calcResult);
      await this.upsertFile(
        bundleFolderId,
        excelFilename,
        excelBytes,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        null
      );
      uploadedFiles.push(`${bundlePath}/${excelFilename}`);
    }

    if (targets.csv) {
      const csvText = ExportEngine.buildOriginCsv(calcResult);
      const exCsv = existingMap.get(csvFilename);
      await this.upsertFile(
        bundleFolderId,
        csvFilename,
        csvText,
        "text/csv",
        exCsv ? exCsv.id : null
      );
      uploadedFiles.push(`${bundlePath}/${csvFilename}`);
    }

    if (targets.md) {
      const mdText = ExportEngine.buildMarkdownReport(runObj, calibObj, calcResult);
      const exMd = existingMap.get(mdFilename);
      await this.upsertFile(
        bundleFolderId,
        mdFilename,
        mdText,
        "text/markdown",
        exMd ? exMd.id : null
      );
      uploadedFiles.push(`${bundlePath}/${mdFilename}`);
    }

    return {
      destination: "google_drive",
      folder: bundlePath,
      files: uploadedFiles,
    };
  };

  return {
    GoogleDriveSyncClient,
    getConfiguredClientId,
    setConfiguredClientId,
    canonicalRunFingerprint,
  };
});
