(function () {
  "use strict";

  const APP_VERSION = "v1.1.3";

  const CalcEngine = window.GCCalcEngine;
  const AgilentParser = window.GCAgilentParser;
  const ExportEngine = window.GCExportEngine;
  const ChartRenderer = window.GCChartRenderer;
  const AdapterInterface = window.GCAdapterInterface;
  const BrowserLocalAdapter = window.GCBrowserLocalAdapter;
  const PythonApiAdapter = window.GCPythonApiAdapter;
  const GoogleDriveSync = window.GCGoogleDriveSync;

  const state = {
    adapterConfig: AdapterInterface.loadAdapterConfig(),
    adapter: null,
    gdrive: GoogleDriveSync ? new GoogleDriveSync.GoogleDriveSyncClient() : null,
    calibrations: [],
    runs: [],
    currentRun: null,
    rtProfile: Object.assign({}, AgilentParser.DEFAULT_RT_PROFILE),
    editingPointId: null,
    lastCalc: null,
    lastParse: null,
    deferredInstallPrompt: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, 3200);
  }

  function createEmptyRun(calibId) {
    const today = new Date().toISOString().slice(0, 10);
    return {
      run_id: `run_${Date.now()}`,
      sample_name: "New_Catalyst",
      run_date: today,
      calibration_id: calibId || "2026-12-01",
      feed: {
        m_cat_mg: 100,
        h2_sccm: 15,
        co2_sccm: 5,
        n2_sccm: 2,
      },
      bypass: [
        { a_n2: null, a_co2: null, a_ch4: null },
        { a_n2: null, a_co2: null, a_ch4: null },
        { a_n2: null, a_co2: null, a_ch4: null },
      ],
      points: [],
      updated_at: new Date().toISOString(),
    };
  }

  function getActiveCalibration() {
    const targetId = state.currentRun && state.currentRun.calibration_id;
    const found = state.calibrations.find(function (c) {
      return c.calibration_id === targetId;
    });
    return found || state.calibrations[0] || window.GCDefaultCalibration;
  }

  function formatNum(v, digits) {
    if (v === null || v === undefined || !Number.isFinite(v)) return "-";
    return Number(v).toFixed(digits);
  }

  function updateAutosaveLabel() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    $("autosave-status").textContent = `已自動暫存 ${hh}:${mm}:${ss}`;
  }

  async function persistCurrentRun() {
    if (!state.currentRun) return;
    const saved = await state.adapter.saveRun(state.currentRun);
    state.currentRun = saved;
    state.runs = await state.adapter.listRuns();
    renderRunSelector();
    updateAutosaveLabel();
  }

  function renderModeBadge() {
    const badge = $("mode-badge");
    if (state.adapter.mode === AdapterInterface.MODE_PYTHON) {
      badge.textContent = "階段二：本機 Python 後端";
      badge.className = "badge badge-python";
    } else {
      badge.textContent = "階段一：離線 PWA";
      badge.className = "badge badge-info";
    }
  }

  function renderGDriveStatus(customMsg) {
    if (!state.gdrive) return;
    const pill = $("gdrive-status-pill");
    const msgEl = $("gdrive-sync-msg");
    const btnIn = $("btn-gdrive-signin");
    const btnOut = $("btn-gdrive-signout");

    if (state.gdrive.isSignedIn()) {
      const email =
        (state.gdrive.userInfo && (state.gdrive.userInfo.emailAddress || state.gdrive.userInfo.displayName)) ||
        "已登入";
      pill.textContent = `Google Drive：${email}`;
      pill.className = "pill pill-ok";
      btnIn.textContent = "重新授權";
      btnIn.className = "btn btn-ghost btn-xs";
      btnOut.hidden = false;
    } else {
      pill.textContent = "Google Drive：未登入";
      pill.className = "pill";
      btnIn.textContent = "登入 Google";
      btnIn.className = "btn btn-primary btn-xs";
      btnOut.hidden = true;
    }
    if (customMsg) msgEl.textContent = customMsg;
  }

  async function ensureGDriveSignedIn() {
    if (!state.gdrive) throw new Error("Google Drive 同步模組未載入");
    if (!state.gdrive.isSignedIn()) {
      await state.gdrive.signIn("");
      renderGDriveStatus("已完成 Google 授權，可手動上傳、拉取或匯出至 GC_Live_Sync");
    }
  }

  function renderRunSelector() {
    const sel = $("run-select");
    sel.innerHTML = "";
    state.runs.forEach(function (r) {
      const opt = document.createElement("option");
      opt.value = r.run_id;
      const pts = Array.isArray(r.points) ? r.points.length : 0;
      opt.textContent = `${r.run_date || ""} ${r.sample_name || "Untitled"} (${pts}點)`;
      if (state.currentRun && r.run_id === state.currentRun.run_id) {
        opt.selected = true;
      }
      sel.appendChild(opt);
    });
  }

  function renderCalibSelector() {
    const sel = $("calib-select");
    sel.innerHTML = "";
    const activeId = state.currentRun ? state.currentRun.calibration_id : "2026-12-01";
    state.calibrations.forEach(function (c) {
      const opt = document.createElement("option");
      opt.value = c.calibration_id;
      opt.textContent = c.locked ? `${c.calibration_id} (基準鎖定)` : c.calibration_id;
      if (c.calibration_id === activeId) opt.selected = true;
      sel.appendChild(opt);
    });
  }

  function syncFormFromCurrentRun() {
    const r = state.currentRun;
    if (!r) return;
    $("sample-name").value = r.sample_name || "";
    $("run-date").value = r.run_date || new Date().toISOString().slice(0, 10);
    $("m-cat").value = r.feed.m_cat_mg ?? 100;
    $("h2-flow").value = r.feed.h2_sccm ?? 15;
    $("co2-flow").value = r.feed.co2_sccm ?? 5;
    $("n2-flow").value = r.feed.n2_sccm ?? 2;

    const rows = document.querySelectorAll("#bypass-tbody tr");
    rows.forEach(function (tr, idx) {
      const b = (r.bypass && r.bypass[idx]) || {};
      tr.querySelector('[data-bfield="a_n2"]').value = b.a_n2 ?? "";
      tr.querySelector('[data-bfield="a_co2"]').value = b.a_co2 ?? "";
      tr.querySelector('[data-bfield="a_ch4"]').value = b.a_ch4 ?? "";
    });

    renderCalibSelector();
  }

  function recalculateAndRender() {
    if (!state.currentRun) return;
    const calib = getActiveCalibration();
    const res = CalcEngine.evaluateRun(state.currentRun, calib);
    state.lastCalc = res;

    // Feed metrics
    $("feed-summary-pill").textContent = `GHSV ${formatNum(res.feed.ghsv_ml_g_h, 0)} mL/g/h`;
    $("m-total-flow").textContent = formatNum(res.feed.total_flow_sccm, 2);
    $("m-h2-co2").textContent = formatNum(res.feed.h2_co2_ratio, 2);
    $("m-f-co2-in").textContent = formatNum(res.feed.f_co2_in_umol_min, 2);
    $("m-f-n2-in").textContent = formatNum(res.feed.f_n2_in_umol_min, 2);

    // Bypass metrics
    const bRows = document.querySelectorAll("#bypass-tbody tr");
    res.bypass.rows.forEach(function (br, idx) {
      if (bRows[idx]) {
        const cell = bRows[idx].querySelector('[data-bratio="co2"]');
        cell.textContent = br.ratio_co2_n2 !== null ? br.ratio_co2_n2.toFixed(4) : "-";
      }
    });
    $("b-avg-n2").textContent = formatNum(res.bypass.avg_bypass_n2, 1);
    $("b-avg-co2-n2").textContent = formatNum(res.bypass.avg_bypass_co2_n2, 4);
    $("b-avg-ch4-n2").textContent = formatNum(res.bypass.avg_bypass_ch4_n2, 5);

    const bPill = $("bypass-status-pill");
    if (res.bypass.has_valid_bypass) {
      bPill.textContent = `有效 ${res.bypass.valid_count} 針`;
      bPill.className = "pill pill-ok";
    } else {
      bPill.textContent = "尚未填寫";
      bPill.className = "pill pill-warn";
    }

    // KPIs (latest valid point)
    const validRows = res.rows.filter(function (r) {
      return r.valid;
    });
    const latest = validRows.length > 0 ? validRows[validRows.length - 1] : null;
    $("kpi-pt-count").textContent = `總計 ${validRows.length} 點（警示 ${res.qc_warning_count} 點）`;

    if (latest) {
      $("kpi-x-diff").textContent =
        latest.x_co2_diff_pct !== null ? `${latest.x_co2_diff_pct.toFixed(2)}%` : "待補 Bypass";
      $("kpi-x-sum").textContent = `加總法: ${latest.x_co2_sum_pct.toFixed(2)}%`;
      $("kpi-s-meoh").textContent = `${latest.s_meoh_pct.toFixed(2)}%`;
      $("kpi-s-others").textContent = `CO: ${latest.s_co_pct.toFixed(1)}% | CH4: ${latest.s_ch4_pct.toFixed(1)}%`;
      $("kpi-sty").textContent = latest.meoh_sty.toFixed(2);
      $("kpi-cb").textContent = `${latest.cb_pct.toFixed(2)}%`;
      $("kpi-cb").style.color =
        latest.cb_pct >= 95 && latest.cb_pct <= 105 ? "#059669" : "#dc2626";
      $("kpi-n2-drift").textContent =
        latest.n2_drift_pct !== null
          ? `N2 飄移: ${latest.n2_drift_pct >= 0 ? "+" : ""}${latest.n2_drift_pct.toFixed(2)}%`
          : "N2 飄移: -";

      if (latest.qc_status === "PASS") {
        $("kpi-qc").innerHTML = '<span class="pill pill-ok">PASS</span>';
      } else {
        $("kpi-qc").innerHTML = `<span class="pill pill-err">${latest.qc_flags.join(" / ")}</span>`;
      }
    } else {
      $("kpi-x-diff").textContent = "-";
      $("kpi-x-sum").textContent = "加總法: -";
      $("kpi-s-meoh").textContent = "-";
      $("kpi-s-others").textContent = "CO: - | CH4: -";
      $("kpi-sty").textContent = "-";
      $("kpi-cb").textContent = "-";
      $("kpi-cb").style.color = "";
      $("kpi-n2-drift").textContent = "N2 飄移: -";
      $("kpi-qc").textContent = "-";
    }

    // QC Alert Banner
    const warnRows = res.rows.filter(function (r) {
      return r.qc_messages && r.qc_messages.length > 0;
    });
    const banner = $("qc-alert-banner");
    if (warnRows.length > 0) {
      const items = warnRows
        .map(function (r) {
          const tLabel = r.temp_c !== null ? `${r.temp_c}°C` : r.note;
          return `<li><strong>#${r.index} (${tLabel})</strong>：${r.qc_messages.join("；")}</li>`;
        })
        .join("");
      banner.innerHTML = `<strong>即時 QC 警示（共 ${warnRows.length} 點異常）</strong><ul>${items}</ul>`;
      banner.hidden = false;
    } else {
      banner.hidden = true;
    }

    // Table
    renderResultsTable(res.rows);

    // Charts
    ChartRenderer.renderCharts(res, {
      chart1Id: "chart-activity",
      chart2Id: "chart-sty-qc",
      xMode: $("chart-x-mode").value,
      showXSum: $("chk-show-xsum").checked,
      sampleName: state.currentRun.sample_name || "Untitled",
    });
  }

  function renderResultsTable(rows) {
    const tbody = $("results-tbody");
    if (!rows || rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="14" class="empty-cell">尚未輸入任何溫度點</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map(function (r, idx) {
        const trClasses = [];
        if (state.editingPointId === r.id) trClasses.push("row-editing");
        else if (r.qc_status !== "PASS") trClasses.push("row-warn");

        const qcBadge =
          r.qc_status === "PASS"
            ? '<span class="pill pill-ok">PASS</span>'
            : `<span class="pill pill-err" title="${(r.qc_messages || []).join("\n")}">${r.qc_status}</span>`;

        const driftStr =
          r.n2_drift_pct !== null
            ? `${r.n2_drift_pct >= 0 ? "+" : ""}${r.n2_drift_pct.toFixed(2)}%`
            : "-";

        return `
          <tr class="${trClasses.join(" ")}" data-pt-id="${r.id}">
            <td>${r.index}</td>
            <td>${escapeHtml(r.note)}</td>
            <td>${formatNum(r.temp_c, 1)}</td>
            <td>${formatNum(r.tos_min, 0)}</td>
            <td><strong>${formatNum(r.x_co2_diff_pct, 2)}</strong></td>
            <td>${formatNum(r.x_co2_sum_pct, 2)}</td>
            <td>${formatNum(r.s_meoh_pct, 2)}</td>
            <td>${formatNum(r.s_co_pct, 2)}</td>
            <td>${formatNum(r.s_ch4_pct, 2)}</td>
            <td><strong>${formatNum(r.meoh_sty, 2)}</strong></td>
            <td>${formatNum(r.cb_pct, 2)}</td>
            <td>${driftStr}</td>
            <td>${qcBadge}</td>
            <td>
              <div class="row-actions">
                <button class="btn btn-secondary btn-xs" type="button" data-action="edit" data-idx="${idx}">編輯</button>
                <button class="btn btn-ghost btn-xs" type="button" data-action="up" data-idx="${idx}" ${idx === 0 ? "disabled" : ""}>↑</button>
                <button class="btn btn-ghost btn-xs" type="button" data-action="down" data-idx="${idx}" ${idx === rows.length - 1 ? "disabled" : ""}>↓</button>
                <button class="btn btn-danger btn-xs" type="button" data-action="delete" data-idx="${idx}">刪</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function resetPointForm(suggestNextTemp) {
    state.editingPointId = null;
    $("point-form-title").textContent = "B. 新增溫度點積分面積";
    $("btn-submit-point").textContent = "新增溫度點並即時更新圖表 (Enter)";
    $("btn-cancel-edit").hidden = true;

    const prevTemp = CalcEngine.toNumber($("pt-temp").value);
    $("pt-note").value = "";
    $("pt-an2").value = "";
    $("pt-aco2").value = "";
    $("pt-aco").value = "";
    $("pt-ach4").value = "";
    $("pt-ameoh").value = "";

    if (suggestNextTemp && prevTemp !== null) {
      $("pt-temp").value = prevTemp + 20;
    } else if (!suggestNextTemp) {
      $("pt-temp").value = "";
      $("pt-tos").value = "";
    }
    $("pt-temp").focus();
  }

  function loadPointIntoForm(idx) {
    const pt = state.currentRun.points[idx];
    if (!pt) return;
    state.editingPointId = pt.id;
    $("point-form-title").textContent = `B. 編輯點位 #${idx + 1}`;
    $("btn-submit-point").textContent = "更新此溫度點並重繪圖表";
    $("btn-cancel-edit").hidden = false;

    $("pt-temp").value = pt.temp_c ?? "";
    $("pt-tos").value = pt.tos_min ?? "";
    $("pt-note").value = pt.note ?? "";
    $("pt-an2").value = pt.a_n2 ?? "";
    $("pt-aco2").value = pt.a_co2 ?? "";
    $("pt-aco").value = pt.a_co ?? "";
    $("pt-ach4").value = pt.a_ch4 ?? "";
    $("pt-ameoh").value = pt.a_meoh ?? "";
    recalculateAndRender();
    $("pt-an2").focus();
  }

  function renderAgilentParseResult(parsed) {
    const box = $("agilent-parse-result");
    box.hidden = false;
    state.lastParse = parsed;

    const parts = [];
    if (parsed.warnings && parsed.warnings.length > 0) {
      parts.push(`<div class="meta-text" style="color:#92400e;margin-bottom:6px;">${parsed.warnings.map(escapeHtml).join("<br/>")}</div>`);
    }

    const matchedKeys = Object.keys(parsed.matched || {});
    if (matchedKeys.length > 0) {
      const summary = matchedKeys
        .map(function (k) {
          const meta = parsed.matchedMeta[k] || {};
          const rtInfo = meta.rt_min !== undefined ? ` (RT ${meta.rt_min}m)` : "";
          return `<strong>${k.toUpperCase()}</strong>: ${parsed.matched[k]}${rtInfo}`;
        })
        .join(" | ");
      parts.push(`<div style="margin-bottom:8px;">已自動對應：${summary}</div>`);
      parts.push(
        '<button id="btn-apply-parsed" class="btn btn-primary btn-xs" type="button" style="margin-bottom:8px;">一鍵填入下方面積欄位</button>'
      );
    }

    if (parsed.peaks && parsed.peaks.length > 0) {
      parts.push('<div style="font-weight:600;margin:4px 0;">解析出的積分峰清單（可手動指派物種）：</div>');
      parsed.peaks.forEach(function (pk) {
        let assignedKey = "";
        Object.keys(parsed.matchedMeta || {}).forEach(function (k) {
          if (parsed.matchedMeta[k] && parsed.matchedMeta[k].peak_id === pk.id) assignedKey = k;
        });
        parts.push(`
          <div class="peak-assign-row">
            <span class="pill">${escapeHtml(pk.channel)}</span>
            <span class="num">${pk.rt_min.toFixed(3)}m</span>
            <span class="num">Area: <strong>${pk.area}</strong> ${pk.name ? `(${escapeHtml(pk.name)})` : ""}</span>
            <select data-assign-peak="${pk.id}" data-peak-rt="${pk.rt_min}" data-peak-ch="${pk.channel}" data-peak-area="${pk.area}">
              <option value="">-- 未指派 --</option>
              <option value="a_n2" ${assignedKey === "a_n2" ? "selected" : ""}>TCD A_N2</option>
              <option value="a_co2" ${assignedKey === "a_co2" ? "selected" : ""}>TCD A_CO2</option>
              <option value="a_co" ${assignedKey === "a_co" ? "selected" : ""}>TCD A_CO</option>
              <option value="a_ch4" ${assignedKey === "a_ch4" ? "selected" : ""}>FID A_CH4</option>
              <option value="a_meoh" ${assignedKey === "a_meoh" ? "selected" : ""}>FID A_MeOH</option>
            </select>
          </div>
        `);
      });
    }

    box.innerHTML = parts.join("");

    const applyBtn = $("btn-apply-parsed");
    if (applyBtn) {
      applyBtn.addEventListener("click", function () {
        applyMatchedAreas(parsed.matched);
      });
    }

    box.querySelectorAll("select[data-assign-peak]").forEach(function (sel) {
      sel.addEventListener("change", async function () {
        const spKey = sel.value;
        if (!spKey) return;
        const area = Number(sel.dataset.peakArea);
        const rt = Number(sel.dataset.peakRt);
        const ch = sel.dataset.peakCh;

        parsed.matched[spKey] = area;
        applyMatchedAreas({ [spKey]: area });

        if ($("chk-save-rt").checked && Number.isFinite(rt)) {
          const prev = state.rtProfile[spKey] || AgilentParser.DEFAULT_RT_PROFILE[spKey];
          state.rtProfile[spKey] = Object.assign({}, prev, {
            channel: ch && ch !== "UNKNOWN" ? ch : prev.channel,
            rt_min: Number(rt.toFixed(3)),
            tol_min: prev.tol_min || 0.15,
          });
          await state.adapter.saveRtProfile(state.rtProfile);
          showToast(`已填入 ${spKey.toUpperCase()} 並記憶 RT = ${rt.toFixed(3)} min`);
        } else {
          showToast(`已填入 ${spKey.toUpperCase()} = ${area}`);
        }
      });
    });
  }

  function applyMatchedAreas(matched) {
    const fieldMap = {
      a_n2: "pt-an2",
      a_co2: "pt-aco2",
      a_co: "pt-aco",
      a_ch4: "pt-ach4",
      a_meoh: "pt-ameoh",
    };
    let count = 0;
    Object.keys(fieldMap).forEach(function (k) {
      if (matched[k] !== undefined && matched[k] !== null) {
        $(fieldMap[k]).value = matched[k];
        count += 1;
      }
    });
    if (count > 0) showToast(`已套用 ${count} 項積分面積至欄位`);
  }

  function renderCalibModal() {
    const container = $("calib-list-container");
    container.innerHTML = state.calibrations
      .map(function (c) {
        const lockTag = c.locked
          ? '<span class="pill">唯讀鎖定</span>'
          : `<button class="btn btn-danger btn-xs" type="button" data-del-cal="${escapeHtml(c.calibration_id)}">刪除</button>`;
        return `
          <div class="calib-item">
            <div>
              <strong>${escapeHtml(c.calibration_id)}</strong>
              <span class="meta-text"> | V_m=${c.molar_volume_mL_mol} | CO2=${Number(c.species.CO2.f_0).toFixed(4)} | CO=${Number(c.species.CO.f_0).toFixed(4)} | CH4=${Number(c.species.CH4.f_0).toFixed(5)} | MeOH=${Number(c.species.CH3OH.f_0).toFixed(5)}</span>
            </div>
            <div>${lockTag}</div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll("button[data-del-cal]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const id = btn.dataset.delCal;
        try {
          await state.adapter.deleteCalibration(id);
          state.calibrations = await state.adapter.listCalibrations();
          if (state.currentRun.calibration_id === id) {
            state.currentRun.calibration_id = state.calibrations[0].calibration_id;
            await persistCurrentRun();
          }
          renderCalibSelector();
          renderCalibModal();
          recalculateAndRender();
          showToast(`已刪除校正檔 ${id}`);
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  function renderRtProfileTable() {
    const tbody = $("rt-profile-tbody");
    tbody.innerHTML = AgilentParser.SPECIES_KEYS.map(function (key) {
      const rule = state.rtProfile[key] || AgilentParser.DEFAULT_RT_PROFILE[key];
      return `
        <tr data-rt-key="${key}">
          <td><strong>${escapeHtml(rule.label || key)}</strong></td>
          <td>
            <select data-rt-field="channel">
              <option value="TCD" ${rule.channel === "TCD" ? "selected" : ""}>TCD</option>
              <option value="FID" ${rule.channel === "FID" ? "selected" : ""}>FID</option>
              <option value="ANY" ${rule.channel === "ANY" ? "selected" : ""}>不限</option>
            </select>
          </td>
          <td><input type="number" step="0.001" data-rt-field="rt_min" value="${rule.rt_min ?? ""}" placeholder="未設定" /></td>
          <td><input type="number" step="0.01" data-rt-field="tol_min" value="${rule.tol_min ?? 0.15}" /></td>
        </tr>
      `;
    }).join("");
  }

  async function loadDemoData() {
    const calib = getActiveCalibration();
    const demoRun = createEmptyRun(calib.calibration_id);
    demoRun.sample_name = "Demo_Catalyst_Run";

    const v_m = Number(calib.molar_volume_mL_mol) || 24465.0;
    const f0_co2 = Number(calib.species.CO2.f_0);
    const f0_co = Number(calib.species.CO.f_0);
    const f0_ch4 = Number(calib.species.CH4.f_0);
    const f0_meoh = Number(calib.species.CH3OH.f_0);
    const f_co2_in = (5 / v_m) * 1e6;
    const f_n2_in = (2 / v_m) * 1e6;
    const ratio_co2_blank = f_co2_in / (f_n2_in * f0_co2);
    const blank_ch4_ratio = 0.0015;

    demoRun.bypass = [
      { a_n2: 12000, a_co2: Number((12000 * ratio_co2_blank).toFixed(1)), a_ch4: 18 },
      { a_n2: 12030, a_co2: Number((12030 * ratio_co2_blank * 1.001).toFixed(1)), a_ch4: 18 },
      { a_n2: 11970, a_co2: Number((11970 * ratio_co2_blank * 0.999).toFixed(1)), a_ch4: 18 },
    ];

    const specs = [
      { temp: 220, tos: 60, conv: 0.052, sMeoh: 0.81, sCo: 0.18, sCh4: 0.01, n2: 12010 },
      { temp: 240, tos: 120, conv: 0.105, sMeoh: 0.69, sCo: 0.29, sCh4: 0.02, n2: 12040 },
      { temp: 260, tos: 180, conv: 0.162, sMeoh: 0.51, sCo: 0.45, sCh4: 0.04, n2: 11960 },
      { temp: 280, tos: 240, conv: 0.218, sMeoh: 0.31, sCo: 0.61, sCh4: 0.08, n2: 12090 },
    ];

    demoRun.points = specs.map(function (sp, idx) {
      const f_co2_out = f_co2_in * (1 - sp.conv);
      const prod = f_co2_in * sp.conv;
      return {
        id: `demo_${idx + 1}`,
        note: `${sp.temp}C`,
        temp_c: sp.temp,
        tos_min: sp.tos,
        a_n2: sp.n2,
        a_co2: Number(((f_co2_out / (f_n2_in * f0_co2)) * sp.n2).toFixed(1)),
        a_co: Number((((prod * sp.sCo) / (f_n2_in * f0_co)) * sp.n2).toFixed(1)),
        a_ch4: Number(((((prod * sp.sCh4) / (f_n2_in * f0_ch4)) + blank_ch4_ratio) * sp.n2).toFixed(1)),
        a_meoh: Number((((prod * sp.sMeoh) / (f_n2_in * f0_meoh)) * sp.n2).toFixed(1)),
      };
    });

    state.currentRun = demoRun;
    await persistCurrentRun();
    syncFormFromCurrentRun();
    recalculateAndRender();
    showToast("已建立示範催化數據（220–280°C，全點質量平衡 PASS）");
  }

  function bindEvents() {
    // Run selector & actions
    $("run-select").addEventListener("change", async function () {
      const loaded = await state.adapter.loadRun($("run-select").value);
      if (loaded) {
        state.currentRun = loaded;
        resetPointForm(false);
        syncFormFromCurrentRun();
        recalculateAndRender();
      }
    });

    $("btn-new-run").addEventListener("click", async function () {
      state.currentRun = createEmptyRun(getActiveCalibration().calibration_id);
      await persistCurrentRun();
      resetPointForm(false);
      syncFormFromCurrentRun();
      recalculateAndRender();
      showToast("已建立空白實驗草稿");
    });

    $("btn-delete-run").addEventListener("click", async function () {
      if (!state.currentRun) return;
      if (!window.confirm(`確定刪除草稿「${state.currentRun.sample_name}」？`)) return;
      await state.adapter.deleteRun(state.currentRun.run_id);
      state.runs = await state.adapter.listRuns();
      state.currentRun = state.runs[0] || createEmptyRun(getActiveCalibration().calibration_id);
      await persistCurrentRun();
      syncFormFromCurrentRun();
      recalculateAndRender();
      showToast("草稿已刪除");
    });

    $("calib-select").addEventListener("change", async function () {
      state.currentRun.calibration_id = $("calib-select").value;
      await persistCurrentRun();
      recalculateAndRender();
      showToast(`已切換校正檔：${state.currentRun.calibration_id}`);
    });

    // A1 feed bindings
    const onMetaChange = async function () {
      state.currentRun.sample_name = $("sample-name").value.trim();
      state.currentRun.run_date = $("run-date").value;
      state.currentRun.feed = {
        m_cat_mg: CalcEngine.toNumber($("m-cat").value) ?? 100,
        h2_sccm: CalcEngine.toNumber($("h2-flow").value) ?? 0,
        co2_sccm: CalcEngine.toNumber($("co2-flow").value) ?? 0,
        n2_sccm: CalcEngine.toNumber($("n2-flow").value) ?? 0,
      };
      recalculateAndRender();
      await persistCurrentRun();
    };
    ["sample-name", "run-date", "m-cat", "h2-flow", "co2-flow", "n2-flow"].forEach(function (id) {
      $(id).addEventListener("input", onMetaChange);
    });

    // A3 bypass bindings
    document.querySelectorAll("#bypass-tbody input").forEach(function (inp) {
      inp.addEventListener("input", async function () {
        const tr = inp.closest("tr");
        const idx = Number(tr.dataset.bypassIdx);
        const field = inp.dataset.bfield;
        while (state.currentRun.bypass.length <= idx) {
          state.currentRun.bypass.push({ a_n2: null, a_co2: null, a_ch4: null });
        }
        state.currentRun.bypass[idx][field] = CalcEngine.toNumber(inp.value);
        recalculateAndRender();
        await persistCurrentRun();
      });
    });

    // Keyboard rapid Enter flow inside point form
    $("point-form").addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      const target = e.target;
      if (target && target.dataset && target.dataset.enterNext) {
        e.preventDefault();
        const nextEl = $(target.dataset.enterNext);
        if (nextEl) nextEl.focus();
      }
    });

    // Submit temperature point
    $("point-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const a_n2 = CalcEngine.toNumber($("pt-an2").value);
      const a_co2 = CalcEngine.toNumber($("pt-aco2").value);
      if (a_n2 === null || a_n2 <= 0 || a_co2 === null) {
        showToast("請輸入有效的 TCD A_N2 (> 0) 與 TCD A_CO2 面積");
        return;
      }

      const temp_c = CalcEngine.toNumber($("pt-temp").value);
      const tos_min = CalcEngine.toNumber($("pt-tos").value);
      const note =
        $("pt-note").value.trim() ||
        (temp_c !== null ? `${temp_c}C` : `Pt_${state.currentRun.points.length + 1}`);

      const ptPayload = {
        id: state.editingPointId || `pt_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        note,
        temp_c,
        tos_min,
        a_n2,
        a_co2,
        a_co: CalcEngine.toNumber($("pt-aco").value) || 0,
        a_ch4: CalcEngine.toNumber($("pt-ach4").value) || 0,
        a_meoh: CalcEngine.toNumber($("pt-ameoh").value) || 0,
      };

      const wasEditing = Boolean(state.editingPointId);
      if (wasEditing) {
        const idx = state.currentRun.points.findIndex(function (p) {
          return p.id === state.editingPointId;
        });
        if (idx >= 0) state.currentRun.points[idx] = ptPayload;
      } else {
        state.currentRun.points.push(ptPayload);
      }

      await persistCurrentRun();
      resetPointForm(!wasEditing);
      recalculateAndRender();
      showToast(wasEditing ? `已更新溫度點 ${note}` : `已新增溫度點 ${note} 並更新圖表`);
    });

    $("btn-cancel-edit").addEventListener("click", function () {
      resetPointForm(false);
      recalculateAndRender();
    });

    $("btn-load-demo").addEventListener("click", loadDemoData);

    // Table actions
    $("results-tbody").addEventListener("click", async function (e) {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;
      const idx = Number(btn.dataset.idx);
      const pts = state.currentRun.points;
      if (action === "edit") {
        loadPointIntoForm(idx);
      } else if (action === "delete") {
        const removed = pts.splice(idx, 1);
        if (removed[0] && removed[0].id === state.editingPointId) resetPointForm(false);
        await persistCurrentRun();
        recalculateAndRender();
        showToast("已刪除該溫度點");
      } else if (action === "up" && idx > 0) {
        const tmp = pts[idx - 1];
        pts[idx - 1] = pts[idx];
        pts[idx] = tmp;
        await persistCurrentRun();
        recalculateAndRender();
      } else if (action === "down" && idx < pts.length - 1) {
        const tmp = pts[idx + 1];
        pts[idx + 1] = pts[idx];
        pts[idx] = tmp;
        await persistCurrentRun();
        recalculateAndRender();
      }
    });

    // Agilent parser controls
    const doParse = function () {
      const parsed = AgilentParser.parseAgilentClipboard($("agilent-raw-text").value, state.rtProfile);
      renderAgilentParseResult(parsed);
    };
    $("btn-parse-agilent").addEventListener("click", doParse);
    $("agilent-raw-text").addEventListener("paste", function () {
      setTimeout(doParse, 30);
    });
    $("btn-clear-agilent").addEventListener("click", function () {
      $("agilent-raw-text").value = "";
      $("agilent-parse-result").hidden = true;
    });

    // Chart controls
    $("chart-x-mode").addEventListener("change", recalculateAndRender);
    $("chk-show-xsum").addEventListener("change", recalculateAndRender);

    const chartStem = function () {
      return ExportEngine.sanitizeStem(state.currentRun && state.currentRun.sample_name, "gc_run");
    };
    $("btn-dl-c1-png").addEventListener("click", function () {
      ChartRenderer.downloadChartImage("chart-activity", "png", `${chartStem()}_selectivity_conv.png`, 3);
    });
    $("btn-dl-c1-svg").addEventListener("click", function () {
      ChartRenderer.downloadChartImage("chart-activity", "svg", `${chartStem()}_selectivity_conv.svg`, 1);
    });
    $("btn-dl-c2-png").addEventListener("click", function () {
      ChartRenderer.downloadChartImage("chart-sty-qc", "png", `${chartStem()}_sty_cb_qc.png`, 3);
    });
    $("btn-dl-c2-svg").addEventListener("click", function () {
      ChartRenderer.downloadChartImage("chart-sty-qc", "svg", `${chartStem()}_sty_cb_qc.svg`, 1);
    });

    // Export bundle & folder binding
    $("btn-bind-folder").addEventListener("click", async function () {
      if (state.adapter.mode !== AdapterInterface.MODE_BROWSER) {
        showToast("階段二後端模式由伺服器直接存取專案資料夾");
        return;
      }
      try {
        const res = await state.adapter.bindProjectDirectory();
        $("folder-bind-status").textContent = `已綁定：${res.name}（01_RawData 防覆寫啟用）`;
        $("folder-bind-status").className = "pill pill-ok";
        $("btn-unbind-folder").hidden = false;
        showToast(`已綁定專案資料夾：${res.name}`);
      } catch (err) {
        if (err.name !== "AbortError") showToast(err.message);
      }
    });

    $("btn-unbind-folder").addEventListener("click", function () {
      if (state.adapter.unbindProjectDirectory) state.adapter.unbindProjectDirectory();
      $("folder-bind-status").textContent = "標準瀏覽器下載模式";
      $("folder-bind-status").className = "pill";
      $("btn-unbind-folder").hidden = true;
    });

    $("btn-export-bundle").addEventListener("click", async function () {
      const fb = $("export-feedback");
      fb.hidden = true;
      fb.className = "feedback-msg";
      try {
        const calib = getActiveCalibration();
        const result = await state.adapter.exportBundle(state.currentRun, calib, state.lastCalc, {
          targets: {
            xlsx: $("exp-xlsx").checked,
            csv: $("exp-csv").checked,
            md: $("exp-md").checked,
          },
          versionSuffix: $("exp-suffix").value.trim(),
          useBoundFolder: Boolean(state.adapter.projectDirHandle),
          saveExcelToAnalysis: $("exp-excel-analysis").checked,
        });
        fb.textContent = `匯出完成 (${result.destination})：${(result.files || []).join("、")}`;
        fb.hidden = false;
        showToast("實驗檔案匯出完成");
      } catch (err) {
        fb.textContent = err.message;
        fb.className = "feedback-msg error";
        fb.hidden = false;
        showToast("匯出失敗，請檢查提示訊息");
      }
    });

    // Draft backup JSON & Excel import
    $("btn-export-draft-json").addEventListener("click", function () {
      const stem = ExportEngine.sanitizeStem(state.currentRun.sample_name, "gc_run");
      const blob = new Blob([JSON.stringify(state.currentRun, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${state.currentRun.run_date || "draft"}_${stem}.gcrun.json`;
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });

    $("btn-import-draft-json").addEventListener("click", function () {
      $("input-import-draft").click();
    });

    $("input-import-draft").addEventListener("change", async function (e) {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const obj = JSON.parse(text);
        if (!obj || !obj.feed) throw new Error("非有效 .gcrun.json 草稿檔");
        obj.run_id = `run_${Date.now()}`;
        state.currentRun = obj;
        await persistCurrentRun();
        syncFormFromCurrentRun();
        recalculateAndRender();
        showToast(`已還原草稿：${obj.sample_name}`);
      } catch (err) {
        showToast(`還原失敗：${err.message}`);
      }
      e.target.value = "";
    });

    $("btn-import-xlsx").addEventListener("click", function () {
      $("input-import-xlsx").click();
    });

    $("input-import-xlsx").addEventListener("change", async function (e) {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const buf = await file.arrayBuffer();
        const parsed = await ExportEngine.parseExcelBuffer(buf, file.name.replace(/\.xlsx$/i, ""));
        parsed.run.run_id = `run_${Date.now()}`;
        state.currentRun = parsed.run;
        await persistCurrentRun();
        syncFormFromCurrentRun();
        recalculateAndRender();
        showToast(`已唯讀匯入 ${file.name}（${parsed.run.points.length} 個溫度點）`);
      } catch (err) {
        showToast(`匯入 Excel 失敗：${err.message}`);
      }
      e.target.value = "";
    });

    // Modals close
    document.querySelectorAll("[data-close-modal]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        $(btn.dataset.closeModal).close();
      });
    });

    // Calibration modal
    $("btn-open-calib").addEventListener("click", function () {
      const active = getActiveCalibration();
      $("cal-id").value = "";
      $("cal-vm").value = active.molar_volume_mL_mol;
      $("cal-inst").value = active.instrument || "Agilent 6890 Dual-Channel";
      $("cal-f0-co2").value = active.species.CO2.f_0;
      $("cal-f0-co").value = active.species.CO.f_0;
      $("cal-f0-ch4").value = active.species.CH4.f_0;
      $("cal-f0-meoh").value = active.species.CH3OH.f_0;
      $("calib-feedback").textContent = "";
      renderCalibModal();
      $("modal-calib").showModal();
    });

    $("btn-clone-calib").addEventListener("click", function () {
      const active = getActiveCalibration();
      $("cal-id").value = `${new Date().toISOString().slice(0, 10)}_custom`;
      $("cal-vm").value = active.molar_volume_mL_mol;
      $("cal-f0-co2").value = active.species.CO2.f_0;
      $("cal-f0-co").value = active.species.CO.f_0;
      $("cal-f0-ch4").value = active.species.CH4.f_0;
      $("cal-f0-meoh").value = active.species.CH3OH.f_0;
      $("cal-id").focus();
    });

    $("calib-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      try {
        const calibObj = {
          calibration_id: $("cal-id").value.trim(),
          instrument: $("cal-inst").value.trim() || "Agilent 6890 Dual-Channel",
          internal_standard: "N2",
          stp_temp_C: 25.0,
          molar_volume_mL_mol: Number($("cal-vm").value),
          formula_mode: "origin_slope_f0",
          species: {
            CO2: { channel: "Front TCD", f_0: Number($("cal-f0-co2").value) },
            CO: { channel: "Front TCD", f_0: Number($("cal-f0-co").value) },
            CH4: { channel: "Back FID", f_0: Number($("cal-f0-ch4").value) },
            CH3OH: { channel: "Back FID", f_0: Number($("cal-f0-meoh").value) },
          },
        };
        const saved = await state.adapter.saveCalibration(calibObj);
        state.calibrations = await state.adapter.listCalibrations();
        state.currentRun.calibration_id = saved.calibration_id;
        await persistCurrentRun();
        renderCalibSelector();
        renderCalibModal();
        recalculateAndRender();
        $("calib-feedback").textContent = `已儲存並切換至 ${saved.calibration_id}`;
      } catch (err) {
        $("calib-feedback").textContent = err.message;
      }
    });

    $("btn-export-calib-json").addEventListener("click", function () {
      const active = getActiveCalibration();
      const copy = Object.assign({}, active);
      delete copy.locked;
      const blob = new Blob([JSON.stringify(copy, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `calibration_${ExportEngine.sanitizeStem(active.calibration_id, "custom")}.json`;
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });

    $("btn-import-calib-json").addEventListener("click", function () {
      $("input-import-calib").click();
    });

    $("input-import-calib").addEventListener("change", async function (e) {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const obj = JSON.parse(await file.text());
        if (!obj.calibration_id || !obj.species || !obj.species.CO2) {
          throw new Error("校正檔缺少 calibration_id 或 species 欄位");
        }
        if (obj.calibration_id === window.GCDefaultCalibration.calibration_id) {
          obj.calibration_id = `${obj.calibration_id}_imported`;
        }
        await state.adapter.saveCalibration(obj);
        state.calibrations = await state.adapter.listCalibrations();
        state.currentRun.calibration_id = obj.calibration_id;
        await persistCurrentRun();
        renderCalibSelector();
        renderCalibModal();
        recalculateAndRender();
        showToast(`已匯入校正檔：${obj.calibration_id}`);
      } catch (err) {
        showToast(`匯入校正檔失敗：${err.message}`);
      }
      e.target.value = "";
    });

    // Settings Modal (Phase 2 backend + RT profile + Google Drive Client ID)
    $("btn-open-settings").addEventListener("click", function () {
      $("adapter-mode-select").value = state.adapterConfig.mode;
      $("adapter-api-url").value = state.adapterConfig.apiBaseUrl;
      $("backend-status-msg").textContent = "";
      if (GoogleDriveSync && $("gdrive-client-id")) {
        $("gdrive-client-id").value = GoogleDriveSync.getConfiguredClientId();
        $("gdrive-cfg-msg").textContent = "";
      }
      renderRtProfileTable();
      $("modal-settings").showModal();
    });

    if ($("btn-save-gdrive-cfg")) {
      $("btn-save-gdrive-cfg").addEventListener("click", function () {
        GoogleDriveSync.setConfiguredClientId($("gdrive-client-id").value);
        $("gdrive-cfg-msg").textContent = "已儲存 Google OAuth Client ID";
        showToast("已更新 Google OAuth Client ID");
      });
    }

    if ($("btn-reset-gdrive-cfg")) {
      $("btn-reset-gdrive-cfg").addEventListener("click", function () {
        GoogleDriveSync.setConfiguredClientId("");
        $("gdrive-client-id").value = GoogleDriveSync.getConfiguredClientId();
        $("gdrive-cfg-msg").textContent = "已還原內建預設 Client ID";
      });
    }

    // Google Drive Manual Sync Controls
    $("btn-gdrive-signin").addEventListener("click", async function () {
      try {
        $("btn-gdrive-signin").disabled = true;
        await state.gdrive.signIn("select_account");
        renderGDriveStatus("已完成 Google 授權，可手動點擊「上傳至雲端」或「從雲端拉取」");
        showToast("Google Drive 登入成功");
      } catch (err) {
        renderGDriveStatus(`授權失敗：${err.message}`);
        showToast(err.message);
      } finally {
        $("btn-gdrive-signin").disabled = false;
      }
    });

    $("btn-gdrive-signout").addEventListener("click", function () {
      state.gdrive.signOut();
      renderGDriveStatus("已登出 Google Drive（本機草稿仍保留於瀏覽器）");
      showToast("已登出 Google Drive");
    });

    $("btn-gdrive-push").addEventListener("click", async function () {
      const btn = $("btn-gdrive-push");
      try {
        btn.disabled = true;
        btn.textContent = "上傳中...";
        await ensureGDriveSignedIn();
        await persistCurrentRun();
        const res = await state.gdrive.pushAll({
          runs: state.runs,
          calibrations: state.calibrations,
          rtProfile: state.rtProfile,
        });
        const nowStr = new Date().toTimeString().slice(0, 8);
        const conflictNote =
          res.skippedConflicts.length > 0
            ? `；略過 ${res.skippedConflicts.length} 筆雲端較新衝突（請先拉取）`
            : "";
        const summary = `已於 ${nowStr} 上傳 ${res.uploadedRuns.length} 筆草稿與 ${res.customCalibCount} 組校正檔至 ${res.folderName}${conflictNote}`;
        renderGDriveStatus(summary);
        showToast(res.skippedConflicts.length > 0 ? "上傳完成（偵測到雲端衝突，請先拉取）" : "已上傳至 Google Drive");
      } catch (err) {
        renderGDriveStatus(`上傳失敗：${err.message}`);
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "上傳至雲端";
      }
    });

    $("btn-gdrive-pull").addEventListener("click", async function () {
      const btn = $("btn-gdrive-pull");
      try {
        btn.disabled = true;
        btn.textContent = "拉取中...";
        await ensureGDriveSignedIn();
        const res = await state.gdrive.pullAll({
          runs: state.runs,
          calibrations: state.calibrations,
          rtProfile: state.rtProfile,
        });

        for (let i = 0; i < res.runsToSave.length; i += 1) {
          await state.adapter.saveRun(res.runsToSave[i]);
        }
        for (let i = 0; i < res.pulledCalibrations.length; i += 1) {
          try {
            await state.adapter.saveCalibration(res.pulledCalibrations[i]);
          } catch (_) {
            // Skip locked baseline if encountered
          }
        }
        if (res.pulledRtProfile) {
          state.rtProfile = await state.adapter.saveRtProfile(
            Object.assign({}, AgilentParser.DEFAULT_RT_PROFILE, state.rtProfile, res.pulledRtProfile)
          );
        }

        state.calibrations = await state.adapter.listCalibrations();
        state.runs = await state.adapter.listRuns();
        const refreshedCurrent = state.runs.find(function (r) {
          return state.currentRun && r.run_id === state.currentRun.run_id;
        });
        state.currentRun = refreshedCurrent || state.runs[0] || createEmptyRun(state.calibrations[0].calibration_id);

        renderRunSelector();
        syncFormFromCurrentRun();
        recalculateAndRender();

        const nowStr = new Date().toTimeString().slice(0, 8);
        const conflictNote =
          res.conflictCopies.length > 0
            ? `；偵測 ${res.conflictCopies.length} 筆衝突已另存 _cloud_conflict 副本`
            : "";
        const summary = `已於 ${nowStr} 拉取完成：新增 ${res.addedRuns.length} 筆、更新 ${res.updatedRuns.length} 筆、校正檔 ${res.pulledCalibrations.length} 組${conflictNote}`;
        renderGDriveStatus(summary);
        showToast("已從 Google Drive 拉取最新數據");
      } catch (err) {
        renderGDriveStatus(`拉取失敗：${err.message}`);
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "從雲端拉取";
      }
    });

    $("btn-export-gdrive").addEventListener("click", async function () {
      const btn = $("btn-export-gdrive");
      const fb = $("export-feedback");
      fb.hidden = true;
      fb.className = "feedback-msg";
      try {
        btn.disabled = true;
        btn.textContent = "匯出至雲端中...";
        await ensureGDriveSignedIn();
        const calib = getActiveCalibration();
        const result = await state.gdrive.exportBundleToDrive(state.currentRun, calib, state.lastCalc, {
          targets: {
            xlsx: $("exp-xlsx").checked,
            csv: $("exp-csv").checked,
            md: $("exp-md").checked,
          },
          versionSuffix: $("exp-suffix").value.trim(),
        });
        const shortNames = (result.files || []).map(function (p) {
          return String(p).split("/").pop();
        });
        fb.textContent = `已打包匯出至 Google Drive（${result.folder}/）：${shortNames.join("、")}`;
        fb.hidden = false;
        renderGDriveStatus(`成品已匯出至 ${result.folder}/（${shortNames.length} 個檔案）`);
        showToast("已匯出實驗包至 Google Drive 專屬資料夾");
      } catch (err) {
        fb.textContent = err.message;
        fb.className = "feedback-msg error";
        fb.hidden = false;
        showToast("雲端匯出失敗，請查看下方訊息");
      } finally {
        btn.disabled = false;
        btn.textContent = "匯出至 Google Drive (exports)";
      }
    });

    $("btn-test-backend").addEventListener("click", async function () {
      const url = $("adapter-api-url").value.trim().replace(/\/+$/, "");
      $("backend-status-msg").textContent = "連線檢測中...";
      try {
        const probe = new PythonApiAdapter(url);
        const res = await probe.healthCheck();
        $("backend-status-msg").textContent = res.ok ? `連線成功：${res.message}` : "後端未就緒";
      } catch (err) {
        $("backend-status-msg").textContent = `無法連線（階段二本機後端尚未啟動）：${err.message}`;
      }
    });

    $("btn-save-adapter-mode").addEventListener("click", async function () {
      const nextCfg = {
        mode: $("adapter-mode-select").value,
        apiBaseUrl: $("adapter-api-url").value.trim().replace(/\/+$/, "") || "http://127.0.0.1:8765",
      };
      if (nextCfg.mode === AdapterInterface.MODE_PYTHON) {
        try {
          const probe = new PythonApiAdapter(nextCfg.apiBaseUrl);
          await probe.healthCheck();
        } catch (err) {
          $("backend-status-msg").textContent = `切換失敗（無法連線後端）：${err.message}`;
          return;
        }
      }
      state.adapterConfig = nextCfg;
      AdapterInterface.saveAdapterConfig(nextCfg);
      await initializeWithAdapter();
      $("modal-settings").close();
      showToast("已切換執行模式");
    });

    $("btn-save-rt-profile").addEventListener("click", async function () {
      const nextProfile = {};
      document.querySelectorAll("#rt-profile-tbody tr").forEach(function (tr) {
        const key = tr.dataset.rtKey;
        const base = AgilentParser.DEFAULT_RT_PROFILE[key];
        nextProfile[key] = {
          label: base.label,
          channel: tr.querySelector('[data-rt-field="channel"]').value,
          rt_min: CalcEngine.toNumber(tr.querySelector('[data-rt-field="rt_min"]').value),
          tol_min: CalcEngine.toNumber(tr.querySelector('[data-rt-field="tol_min"]').value) || 0.15,
        };
      });
      state.rtProfile = await state.adapter.saveRtProfile(nextProfile);
      showToast("已儲存 Agilent RT 窗口設定");
    });

    $("btn-export-rt-profile").addEventListener("click", function () {
      const blob = new Blob([JSON.stringify(state.rtProfile, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "rt_profiles.json";
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });

    $("btn-import-rt-profile").addEventListener("click", function () {
      $("input-import-rt").click();
    });

    $("input-import-rt").addEventListener("change", async function (e) {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        state.rtProfile = await state.adapter.saveRtProfile(
          Object.assign({}, AgilentParser.DEFAULT_RT_PROFILE, parsed)
        );
        renderRtProfileTable();
        showToast("已匯入 RT 窗口設定檔");
      } catch (err) {
        showToast(`匯入失敗：${err.message}`);
      }
      e.target.value = "";
    });

    // PWA Install Prompt
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      $("btn-install-pwa").hidden = false;
    });

    $("btn-install-pwa").addEventListener("click", async function () {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      $("btn-install-pwa").hidden = true;
    });
  }

  async function initializeWithAdapter() {
    try {
      state.adapter = AdapterInterface.createAdapter(state.adapterConfig, {
        BrowserLocalAdapter,
        PythonApiAdapter,
      });
      await state.adapter.healthCheck();
    } catch (_) {
      // Graceful fallback to Phase 1 BrowserLocalAdapter if saved Phase 2 backend is offline
      state.adapterConfig.mode = AdapterInterface.MODE_BROWSER;
      state.adapter = AdapterInterface.createAdapter(state.adapterConfig, {
        BrowserLocalAdapter,
        PythonApiAdapter,
      });
      showToast("本機後端未啟動，已自動切回階段一離線 PWA 模式");
    }

    renderModeBadge();
    renderGDriveStatus();
    state.calibrations = await state.adapter.listCalibrations();
    state.rtProfile = await state.adapter.getRtProfile();
    state.runs = await state.adapter.listRuns();

    if (state.runs.length > 0) {
      state.currentRun = state.runs[0];
    } else {
      state.currentRun = createEmptyRun(state.calibrations[0].calibration_id);
      await persistCurrentRun();
    }

    renderRunSelector();
    syncFormFromCurrentRun();
    recalculateAndRender();
  }

  function registerServiceWorker() {
    if (
      "serviceWorker" in navigator &&
      (window.location.protocol === "https:" || window.location.protocol === "http:")
    ) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener("controllerchange", function () {
        if (hadController) {
          showToast("偵測到新版 App，請重新整理頁面套用更新");
        }
      });
      navigator.serviceWorker.register("./sw.js").catch(function () {
        // Ignore registration error in restricted preview contexts
      });
    }
  }

  window.addEventListener("DOMContentLoaded", async function () {
    const verEl = $("app-version-badge");
    if (verEl) {
      verEl.textContent = APP_VERSION;
      verEl.title = `目前前端版本：${APP_VERSION}`;
    }
    bindEvents();
    await initializeWithAdapter();
    registerServiceWorker();
  });
})();
