"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const DefaultCalib = require("../src/assets/defaultCalibration.js");
const CalcEngine = require("../src/js/calcEngine.js");
const { GoogleDriveSyncClient } = require("../src/js/googleDriveSync.js");

function createMockDriveServer() {
  let seq = 1;
  const files = new Map(); // id -> { id, name, mimeType, parents, appProperties, modifiedTime, body }

  function parseMultipart(bodyBytes, contentType) {
    const m = /boundary=([^;\s]+)/.exec(contentType || "");
    assert.ok(m, "Expected multipart boundary");
    const boundary = m[1];
    const text = Buffer.from(bodyBytes).toString("latin1");
    const parts = text.split(`--${boundary}`).slice(1, -1);
    const metaPart = parts[0].split("\r\n\r\n")[1].trim();
    const rawPart = parts[1].split("\r\n\r\n").slice(1).join("\r\n\r\n");
    const trimmedRaw = rawPart.endsWith("\r\n") ? rawPart.slice(0, -2) : rawPart;
    return {
      metadata: JSON.parse(metaPart),
      bytes: Buffer.from(trimmedRaw, "latin1"),
    };
  }

  async function mockFetch(url, opts) {
    const method = (opts && opts.method) || "GET";
    assert.equal(opts.headers.Authorization, "Bearer test_token");

    // List files
    if (method === "GET" && url.includes("/drive/v3/files?")) {
      const qMatch = /[?&]q=([^&]+)/.exec(url);
      const q = qMatch ? decodeURIComponent(qMatch[1]) : "";
      const matched = [];
      for (const f of files.values()) {
        if (q.includes("mimeType='application/vnd.google-apps.folder'") && f.mimeType !== "application/vnd.google-apps.folder") {
          continue;
        }
        const roleM = /value='([^']+)'/.exec(q);
        if (roleM && (!f.appProperties || f.appProperties.gc_live_role !== roleM[1])) {
          continue;
        }
        const nameM = /name='([^']+)'/.exec(q);
        if (nameM && f.name !== nameM[1]) {
          continue;
        }
        const parentM = /'([^']+)' in parents/.exec(q);
        if (parentM && (!f.parents || !f.parents.includes(parentM[1]))) {
          continue;
        }
        matched.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          modifiedTime: f.modifiedTime,
          appProperties: f.appProperties,
        });
      }
      return { ok: true, status: 200, json: async () => ({ files: matched }) };
    }

    // Download media
    if (method === "GET" && url.includes("alt=media")) {
      const idM = /\/files\/([^?]+)/.exec(url);
      const f = files.get(decodeURIComponent(idM[1]));
      assert.ok(f, "File must exist for download");
      return { ok: true, status: 200, json: async () => JSON.parse(f.body.toString("utf8")) };
    }

    // Create folder
    if (method === "POST" && url.includes("/drive/v3/files?") && !url.includes("/upload/")) {
      const meta = JSON.parse(opts.body);
      const id = `id_${seq++}`;
      const rec = {
        id,
        name: meta.name,
        mimeType: meta.mimeType,
        parents: meta.parents || [],
        appProperties: meta.appProperties || {},
        modifiedTime: new Date(1700000000000 + seq * 1000).toISOString(),
        body: Buffer.alloc(0),
      };
      files.set(id, rec);
      return { ok: true, status: 200, json: async () => ({ id, name: rec.name }) };
    }

    // Multipart upload POST (new) or PATCH (update)
    if ((method === "POST" || method === "PATCH") && url.includes("/upload/drive/v3/files")) {
      const parsed = parseMultipart(opts.body, opts.headers["Content-Type"]);
      let id;
      if (method === "PATCH") {
        const idM = /\/files\/([^?]+)/.exec(url);
        id = decodeURIComponent(idM[1]);
        const prev = files.get(id);
        assert.ok(prev, "PATCH target must exist");
        prev.name = parsed.metadata.name || prev.name;
        prev.body = parsed.bytes;
        prev.modifiedTime = new Date(1700000000000 + seq++ * 1000).toISOString();
        return {
          ok: true,
          status: 200,
          json: async () => ({ id, name: prev.name, modifiedTime: prev.modifiedTime }),
        };
      }
      id = `id_${seq++}`;
      const rec = {
        id,
        name: parsed.metadata.name,
        mimeType: "application/octet-stream",
        parents: parsed.metadata.parents || [],
        appProperties: {},
        modifiedTime: new Date(1700000000000 + seq * 1000).toISOString(),
        body: parsed.bytes,
      };
      files.set(id, rec);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id, name: rec.name, modifiedTime: rec.modifiedTime }),
      };
    }

    throw new Error(`Unhandled mockFetch call: ${method} ${url}`);
  }

  return { files, mockFetch };
}

test("pushAll and pullAll sync runs, custom calibrations, RT profile, and preserve conflict copies", async () => {
  const srv = createMockDriveServer();
  const deviceA = new GoogleDriveSyncClient({
    fetchImpl: srv.mockFetch,
    accessToken: "test_token",
    tokenExpiresAt: Date.now() + 3600_000,
  });

  const run1 = {
    run_id: "run_001",
    sample_name: "Cat_A",
    run_date: "2026-12-27",
    calibration_id: "2026-12-01",
    feed: { m_cat_mg: 100, h2_sccm: 15, co2_sccm: 5, n2_sccm: 2 },
    bypass: [{ a_n2: 12000, a_co2: 27680, a_ch4: 18 }],
    points: [{ id: "p1", note: "240C", temp_c: 240, tos_min: 60, a_n2: 12010, a_co2: 25000, a_co: 400, a_ch4: 30, a_meoh: 12000 }],
    updated_at: "2026-12-27T08:00:00.000Z",
  };

  const customCalib = Object.assign({}, DefaultCalib, { calibration_id: "2027-01-10", locked: false });
  const rtProfile = { a_n2: { channel: "TCD", rt_min: 1.425, tol_min: 0.15 } };

  const pushRes = await deviceA.pushAll({
    runs: [run1],
    calibrations: [DefaultCalib, customCalib],
    rtProfile,
  });
  assert.deepEqual(pushRes.uploadedRuns, ["Cat_A"]);
  assert.equal(pushRes.customCalibCount, 1);

  // Device B (empty) pulls everything cleanly
  const deviceB = new GoogleDriveSyncClient({
    fetchImpl: srv.mockFetch,
    accessToken: "test_token",
    tokenExpiresAt: Date.now() + 3600_000,
  });
  const pullClean = await deviceB.pullAll({ runs: [], calibrations: [DefaultCalib], rtProfile: {} });
  assert.deepEqual(pullClean.addedRuns, ["Cat_A"]);
  assert.equal(pullClean.pulledCalibrations.length, 1);
  assert.equal(pullClean.pulledCalibrations[0].calibration_id, "2027-01-10");
  assert.equal(pullClean.pulledRtProfile.a_n2.rt_min, 1.425);

  // Conflict test: Device B has divergent local edit on run_001 -> pullAll creates _cloud_conflict copy without overwriting local
  const divergentLocal = Object.assign({}, run1, {
    points: [
      ...run1.points,
      { id: "p2", note: "260C_local", temp_c: 260, tos_min: 120, a_n2: 12020, a_co2: 23000, a_co: 800, a_ch4: 50, a_meoh: 14000 },
    ],
    updated_at: "2026-12-27T08:15:00.000Z",
  });
  const pullConflict = await deviceB.pullAll({ runs: [divergentLocal] });
  assert.equal(pullConflict.conflictCopies.length, 1);
  assert.equal(pullConflict.conflictCopies[0], "Cat_A_cloud_conflict");
  assert.ok(pullConflict.runsToSave[0].run_id.includes("_conflict_"));
});

test("exportBundleToDrive packages Excel/CSV/MD into per-run subfolder and blocks overwriting existing .xlsx", async () => {
  const srv = createMockDriveServer();
  const client = new GoogleDriveSyncClient({
    fetchImpl: srv.mockFetch,
    accessToken: "test_token",
    tokenExpiresAt: Date.now() + 3600_000,
  });

  const run = {
    run_id: "run_exp_1",
    sample_name: "DriveExport_Cat",
    run_date: "2026-12-27",
    calibration_id: DefaultCalib.calibration_id,
    feed: { m_cat_mg: 100, h2_sccm: 15, co2_sccm: 5, n2_sccm: 2 },
    bypass: [{ a_n2: 12000, a_co2: 27680, a_ch4: 18 }],
    points: [{ id: "p1", note: "240C", temp_c: 240, tos_min: 60, a_n2: 12010, a_co2: 25000, a_co: 400, a_ch4: 30, a_meoh: 12000 }],
  };
  const calc = CalcEngine.evaluateRun(run, DefaultCalib);

  const res1 = await client.exportBundleToDrive(run, DefaultCalib, calc, {
    targets: { xlsx: true, csv: true, md: true },
  });
  assert.equal(res1.destination, "google_drive");
  assert.equal(res1.folder, "GC_Live_Sync/exports/2026-12-27_DriveExport_Cat");
  assert.equal(res1.files.length, 3);
  assert.equal(
    res1.files[0],
    "GC_Live_Sync/exports/2026-12-27_DriveExport_Cat/2026-12-27_DriveExport_Cat.xlsx"
  );
  assert.equal(
    res1.files[1],
    "GC_Live_Sync/exports/2026-12-27_DriveExport_Cat/2026-12-27_DriveExport_Cat_gc_origin.csv"
  );
  assert.equal(
    res1.files[2],
    "GC_Live_Sync/exports/2026-12-27_DriveExport_Cat/2026-12-27_DriveExport_Cat_gc_report.md"
  );

  // Verify the subfolder exists under exports and all 3 files share its parent id
  const allRecs = Array.from(srv.files.values());
  const exportsFolder = allRecs.find((f) => f.name === "exports");
  const runFolder = allRecs.find(
    (f) => f.name === "2026-12-27_DriveExport_Cat" && f.parents.includes(exportsFolder.id)
  );
  assert.ok(runFolder, "Expected per-run subfolder under exports/");
  const bundledFiles = allRecs.filter((f) => f.parents.includes(runFolder.id));
  assert.equal(bundledFiles.length, 3);

  // Second export with same filename must be blocked by overwrite guard
  await assert.rejects(
    async () => {
      await client.exportBundleToDrive(run, DefaultCalib, calc, {
        targets: { xlsx: true, csv: true, md: true },
      });
    },
    (err) => err && err.code === "FILE_EXISTS_PROTECTED"
  );

  // Export with versionSuffix v2 creates its own dedicated v2 subfolder
  const res2 = await client.exportBundleToDrive(run, DefaultCalib, calc, {
    targets: { xlsx: true, csv: false, md: false },
    versionSuffix: "v2",
  });
  assert.equal(res2.folder, "GC_Live_Sync/exports/2026-12-27_DriveExport_Cat_v2");
  assert.equal(res2.files.length, 1);
  assert.equal(
    res2.files[0],
    "GC_Live_Sync/exports/2026-12-27_DriveExport_Cat_v2/2026-12-27_DriveExport_Cat_v2.xlsx"
  );
});
