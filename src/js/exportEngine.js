(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../vendor/exceljs.min.js"),
      require("../assets/excelTemplateB64.js"),
      require("./calcEngine.js")
    );
  } else {
    root.GCExportEngine = factory(root.ExcelJS, root.GCExcelTemplateB64, root.GCCalcEngine);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (ExcelJS, templateB64, CalcEngine) {
  "use strict";

  function base64ToUint8Array(b64) {
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(b64, "base64"));
    }
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function sanitizeStem(name, fallback) {
    const cleaned = String(name || "")
      .trim()
      .replace(/[^A-Za-z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "");
    return cleaned || fallback || "gc_run";
  }

  function formatFixed(val, digits) {
    if (val === null || val === undefined || !Number.isFinite(val)) return "";
    return Number(val).toFixed(digits);
  }

  function csvEscape(v) {
    const s = String(v === null || v === undefined ? "" : v);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function buildRowFormulas(r) {
    return {
      I: `IF(OR(D${r}="",E${r}=""),"",$E$7*$I$6*(E${r}/D${r}))`,
      J: `IF(OR(D${r}="",F${r}=""),"",$E$7*$I$7*(F${r}/D${r}))`,
      K: `IF(OR(D${r}="",G${r}=""),"",$E$7*$I$8*MAX(0,G${r}/D${r}-IF($R$9="",0,$R$9)))`,
      L: `IF(OR(D${r}="",H${r}=""),"",$E$7*$I$9*(H${r}/D${r}))`,
      M: `IF(OR(D${r}="",E${r}="",$Q$9=""),"",1-(E${r}/D${r})/$Q$9)`,
      N: `IF(D${r}="","",IFERROR((IF(J${r}="",0,J${r})+IF(K${r}="",0,K${r})+IF(L${r}="",0,L${r}))/$E$6,""))`,
      O: `IF(D${r}="","",IFERROR(IF(L${r}="",0,L${r})/SUM(J${r}:L${r}),""))`,
      P: `IF(D${r}="","",IFERROR(IF(J${r}="",0,J${r})/SUM(J${r}:L${r}),""))`,
      Q: `IF(D${r}="","",IFERROR(IF(K${r}="",0,K${r})/SUM(J${r}:L${r}),""))`,
      R: `IF(D${r}="","",IFERROR(SUM(I${r}:L${r})/$E$6,""))`,
      S: `IF(OR(D${r}="",$N$9=""),"",(D${r}-$N$9)/$N$9)`,
      T: `IF(L${r}="","",IFERROR(L${r}*32.04*60/$B$6,""))`,
    };
  }

  function cloneRowStyle(ws, srcRowIdx, dstRowIdx) {
    const srcRow = ws.getRow(srcRowIdx);
    const dstRow = ws.getRow(dstRowIdx);
    if (srcRow.height) dstRow.height = srcRow.height;
    for (let col = 1; col <= 20; col += 1) {
      const sCell = srcRow.getCell(col);
      const dCell = dstRow.getCell(col);
      if (sCell.style) {
        dCell.style = JSON.parse(JSON.stringify(sCell.style));
      }
    }
  }

  async function buildExcelBuffer(run, calib, calcResult) {
    if (!ExcelJS) {
      throw new Error("ExcelJS library is not loaded.");
    }
    const evaluated = calcResult || CalcEngine.evaluateRun(run, calib);
    const wb = new ExcelJS.Workbook();
    const bytes = base64ToUint8Array(templateB64);
    await wb.xlsx.load(bytes);

    wb.calcProperties = wb.calcProperties || {};
    wb.calcProperties.fullCalcOnLoad = true;

    const ws = wb.getWorksheet("Catalysis_Run");
    if (!ws) {
      throw new Error("Template worksheet 'Catalysis_Run' not found.");
    }

    const feed = evaluated.feed;
    const bypass = evaluated.bypass;

    // A1: Catalyst & Feed Parameters
    ws.getCell("B5").value = (run && run.sample_name) || "";
    ws.getCell("B6").value = feed.m_cat_mg;
    ws.getCell("B7").value = feed.h2_sccm;
    ws.getCell("B8").value = feed.co2_sccm;
    ws.getCell("B9").value = feed.n2_sccm;
    ws.getCell("B10").value = (run && run.run_date) || "";

    // Update cached results on A1 formula cells
    ws.getCell("E5").value = { formula: "IFERROR(B7/$I$5*1000000,0)", result: feed.f_h2_in_umol_min };
    ws.getCell("E6").value = { formula: "IFERROR(B8/$I$5*1000000,0)", result: feed.f_co2_in_umol_min };
    ws.getCell("E7").value = { formula: "IFERROR(B9/$I$5*1000000,0)", result: feed.f_n2_in_umol_min };
    ws.getCell("E8").value = { formula: "SUM(B7:B9)", result: feed.total_flow_sccm };
    ws.getCell("E9").value = { formula: "IFERROR(B7/B8,0)", result: feed.h2_co2_ratio };
    ws.getCell("E10").value = {
      formula: "IFERROR(SUM(B7:B9)*60/(B6/1000),0)",
      result: feed.ghsv_ml_g_h,
    };

    // A2: Calibration Factors
    ws.getCell("I5").value = feed.v_m;
    ws.getCell("I6").value = evaluated.factors.f0_co2;
    ws.getCell("I7").value = evaluated.factors.f0_co;
    ws.getCell("I8").value = evaluated.factors.f0_ch4;
    ws.getCell("I9").value = evaluated.factors.f0_meoh;
    ws.getCell("I10").value = String(evaluated.calibration_id || "custom");

    // A3: Room-Temp Bypass Blank (3 Injections)
    const bypassRows = Array.isArray(run && run.bypass) ? run.bypass : [];
    for (let i = 0; i < 3; i += 1) {
      const r = 6 + i;
      const b = bypassRows[i] || {};
      const bn2 = CalcEngine.toNumber(b.a_n2);
      const bco2 = CalcEngine.toNumber(b.a_co2);
      const bch4 = CalcEngine.toNumber(b.a_ch4);
      ws.getCell(`N${r}`).value = bn2;
      ws.getCell(`O${r}`).value = bco2;
      ws.getCell(`P${r}`).value = bch4;
      ws.getCell(`Q${r}`).value = {
        formula: `IF(OR(N${r}="",O${r}=""),"",O${r}/N${r})`,
        result: bn2 && bco2 !== null ? bco2 / bn2 : "",
      };
      ws.getCell(`R${r}`).value = {
        formula: `IF(OR(N${r}="",P${r}=""),"",P${r}/N${r})`,
        result: bn2 && bch4 !== null ? bch4 / bn2 : "",
      };
    }
    ws.getCell("N9").value = {
      formula: 'IFERROR(AVERAGE(N6:N8),"")',
      result: bypass.avg_bypass_n2 !== null ? bypass.avg_bypass_n2 : "",
    };
    ws.getCell("O9").value = {
      formula: 'IFERROR(AVERAGE(O6:O8),"")',
      result: bypass.avg_bypass_co2 !== null ? bypass.avg_bypass_co2 : "",
    };
    ws.getCell("P9").value = {
      formula: 'IFERROR(AVERAGE(P6:P8),"")',
      result: bypass.avg_bypass_ch4 !== null ? bypass.avg_bypass_ch4 : "",
    };
    ws.getCell("Q9").value = {
      formula: 'IFERROR(AVERAGE(Q6:Q8),"")',
      result: bypass.avg_bypass_co2_n2 !== null ? bypass.avg_bypass_co2_n2 : "",
    };
    ws.getCell("R9").value = {
      formula: 'IFERROR(AVERAGE(R6:R8),"")',
      result: bypass.avg_bypass_ch4 !== null ? bypass.avg_bypass_ch4_n2 : "",
    };

    // B: Catalytic Performance Data (starts at row 15; template has rows 15..39)
    const rows = evaluated.rows || [];
    const totalRows = Math.max(25, rows.length);

    for (let idx = 0; idx < totalRows; idx += 1) {
      const r = 15 + idx;
      if (r > 39) {
        cloneRowStyle(ws, 39, r);
      }

      const formulas = buildRowFormulas(r);
      if (idx < rows.length) {
        const pt = rows[idx];
        ws.getCell(`A${r}`).value = pt.note;
        ws.getCell(`B${r}`).value = pt.temp_c;
        ws.getCell(`C${r}`).value = pt.tos_min;
        ws.getCell(`D${r}`).value = pt.a_n2;
        ws.getCell(`E${r}`).value = pt.a_co2;
        ws.getCell(`F${r}`).value = pt.a_co;
        ws.getCell(`G${r}`).value = pt.a_ch4;
        ws.getCell(`H${r}`).value = pt.a_meoh;

        ws.getCell(`I${r}`).value = { formula: formulas.I, result: pt.valid ? pt.f_co2_out : "" };
        ws.getCell(`J${r}`).value = { formula: formulas.J, result: pt.valid ? pt.f_co_out : "" };
        ws.getCell(`K${r}`).value = { formula: formulas.K, result: pt.valid ? pt.f_ch4_out : "" };
        ws.getCell(`L${r}`).value = { formula: formulas.L, result: pt.valid ? pt.f_meoh_out : "" };
        ws.getCell(`M${r}`).value = {
          formula: formulas.M,
          result: pt.valid && pt.x_co2_diff_pct !== null ? pt.x_co2_diff_pct / 100.0 : "",
        };
        ws.getCell(`N${r}`).value = {
          formula: formulas.N,
          result: pt.valid ? pt.x_co2_sum_pct / 100.0 : "",
        };
        ws.getCell(`O${r}`).value = {
          formula: formulas.O,
          result: pt.valid ? pt.s_meoh_pct / 100.0 : "",
        };
        ws.getCell(`P${r}`).value = {
          formula: formulas.P,
          result: pt.valid ? pt.s_co_pct / 100.0 : "",
        };
        ws.getCell(`Q${r}`).value = {
          formula: formulas.Q,
          result: pt.valid ? pt.s_ch4_pct / 100.0 : "",
        };
        ws.getCell(`R${r}`).value = {
          formula: formulas.R,
          result: pt.valid ? pt.cb_pct / 100.0 : "",
        };
        ws.getCell(`S${r}`).value = {
          formula: formulas.S,
          result: pt.valid && pt.n2_drift_pct !== null ? pt.n2_drift_pct / 100.0 : "",
        };
        ws.getCell(`T${r}`).value = { formula: formulas.T, result: pt.valid ? pt.meoh_sty : "" };
      } else {
        ws.getCell(`A${r}`).value = null;
        ws.getCell(`B${r}`).value = null;
        ws.getCell(`C${r}`).value = null;
        ws.getCell(`D${r}`).value = null;
        ws.getCell(`E${r}`).value = null;
        ws.getCell(`F${r}`).value = null;
        ws.getCell(`G${r}`).value = null;
        ws.getCell(`H${r}`).value = null;
        Object.keys(formulas).forEach(function (col) {
          ws.getCell(`${col}${r}`).value = { formula: formulas[col], result: "" };
        });
      }
    }

    const outBuf = await wb.xlsx.writeBuffer();
    return new Uint8Array(outBuf);
  }

  function cellScalar(cell) {
    if (!cell) return null;
    const v = cell.value;
    if (v === null || v === undefined) return null;
    if (typeof v === "object" && "result" in v) return v.result;
    if (typeof v === "object" && "richText" in v) {
      return v.richText.map(function (t) { return t.text; }).join("");
    }
    return v;
  }

  async function parseExcelBuffer(arrayBuffer, fallbackName) {
    if (!ExcelJS) throw new Error("ExcelJS library is not loaded.");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrayBuffer);

    const ws = wb.getWorksheet("Catalysis_Run");
    if (!ws) {
      throw new Error("僅支援匯入 GC_Run_Template_Lite.xlsx 格式（缺少 Catalysis_Run 分頁）。");
    }

    const sample_name = String(cellScalar(ws.getCell("B5")) || fallbackName || "Imported_Run").trim();
    const run_date = String(cellScalar(ws.getCell("B10")) || "").trim() || new Date().toISOString().slice(0, 10);
    const feed = {
      m_cat_mg: CalcEngine.toNumber(cellScalar(ws.getCell("B6"))) || 100,
      h2_sccm: CalcEngine.toNumber(cellScalar(ws.getCell("B7"))) || 15,
      co2_sccm: CalcEngine.toNumber(cellScalar(ws.getCell("B8"))) || 5,
      n2_sccm: CalcEngine.toNumber(cellScalar(ws.getCell("B9"))) || 2,
    };

    const calibration_snapshot = {
      calibration_id: String(cellScalar(ws.getCell("I10")) || "imported").trim(),
      molar_volume_mL_mol: CalcEngine.toNumber(cellScalar(ws.getCell("I5"))) || 24465.0,
      species: {
        CO2: { channel: "Front TCD", f_0: CalcEngine.toNumber(cellScalar(ws.getCell("I6"))) || 1.083673 },
        CO: { channel: "Front TCD", f_0: CalcEngine.toNumber(cellScalar(ws.getCell("I7"))) || 1.038061 },
        CH4: { channel: "Back FID", f_0: CalcEngine.toNumber(cellScalar(ws.getCell("I8"))) || 0.098196 },
        CH3OH: { channel: "Back FID", f_0: CalcEngine.toNumber(cellScalar(ws.getCell("I9"))) || 0.079747 },
      },
    };

    const bypass = [];
    for (let r = 6; r <= 8; r += 1) {
      bypass.push({
        a_n2: CalcEngine.toNumber(cellScalar(ws.getCell(`N${r}`))),
        a_co2: CalcEngine.toNumber(cellScalar(ws.getCell(`O${r}`))),
        a_ch4: CalcEngine.toNumber(cellScalar(ws.getCell(`P${r}`))),
      });
    }

    const points = [];
    for (let r = 15; r <= ws.rowCount; r += 1) {
      const a_n2 = CalcEngine.toNumber(cellScalar(ws.getCell(`D${r}`)));
      const a_co2 = CalcEngine.toNumber(cellScalar(ws.getCell(`E${r}`)));
      if (a_n2 === null || a_n2 <= 0 || a_co2 === null) continue;
      points.push({
        id: `imp_${r}_${Date.now()}`,
        note: String(cellScalar(ws.getCell(`A${r}`)) || `Row_${r}`).trim(),
        temp_c: CalcEngine.toNumber(cellScalar(ws.getCell(`B${r}`))),
        tos_min: CalcEngine.toNumber(cellScalar(ws.getCell(`C${r}`))),
        a_n2,
        a_co2,
        a_co: CalcEngine.toNumber(cellScalar(ws.getCell(`F${r}`))) || 0,
        a_ch4: CalcEngine.toNumber(cellScalar(ws.getCell(`G${r}`))) || 0,
        a_meoh: CalcEngine.toNumber(cellScalar(ws.getCell(`H${r}`))) || 0,
      });
    }

    return {
      run: {
        sample_name,
        run_date,
        calibration_id: calibration_snapshot.calibration_id,
        feed,
        bypass,
        points,
      },
      calibration_snapshot,
    };
  }

  function buildOriginCsv(calcResult) {
    const header = [
      "Sample_Note",
      "Temp_C",
      "TOS_min",
      "X_CO2_diff_pct",
      "X_CO2_sum_pct",
      "S_MeOH_pct",
      "S_CO_pct",
      "S_CH4_pct",
      "MeOH_STY_mg_gcat_h",
      "CB_pct",
      "A_N2_Drift_pct",
      "F_CO2_out_umol_min",
      "F_CO_out_umol_min",
      "F_CH4_out_umol_min",
      "F_MeOH_out_umol_min",
      "QC_Status",
    ];
    const lines = [header.join(",")];
    const rows = (calcResult && calcResult.rows) || [];

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if (!r.valid) continue;
      const cols = [
        csvEscape(r.note),
        formatFixed(r.temp_c, 1),
        formatFixed(r.tos_min, 1),
        formatFixed(r.x_co2_diff_pct, 4),
        formatFixed(r.x_co2_sum_pct, 4),
        formatFixed(r.s_meoh_pct, 4),
        formatFixed(r.s_co_pct, 4),
        formatFixed(r.s_ch4_pct, 4),
        formatFixed(r.meoh_sty, 4),
        formatFixed(r.cb_pct, 4),
        formatFixed(r.n2_drift_pct, 4),
        formatFixed(r.f_co2_out, 4),
        formatFixed(r.f_co_out, 4),
        formatFixed(r.f_ch4_out, 4),
        formatFixed(r.f_meoh_out, 4),
        csvEscape(r.qc_status),
      ];
      lines.push(cols.join(","));
    }
    return lines.join("\r\n") + "\r\n";
  }

  function buildMarkdownReport(run, calib, calcResult) {
    const stem = sanitizeStem(run && run.sample_name, "gc_run");
    const validRows = (calcResult.rows || []).filter(function (r) {
      return r.valid;
    });
    const lines = [
      `# GC Catalytic Performance Report: ${stem}`,
      "",
      `- Run Date: ${(run && run.run_date) || "N/A"}`,
      `- Calibration ID: ${(calib && calib.calibration_id) || calcResult.calibration_id}`,
      "- Primary Conversion Metric: Subtraction Method (`X_CO2_diff_pct`)",
      `- Catalyst Weight: ${calcResult.feed.m_cat_mg.toFixed(1)} mg | GHSV: ${calcResult.feed.ghsv_ml_g_h.toFixed(0)} mL/g/h | H2:CO2 = ${calcResult.feed.h2_co2_ratio.toFixed(2)}`,
      `- QC Warnings: ${calcResult.qc_warning_count} / ${validRows.length} points`,
      "",
      "| Sample/Note | T (°C) | TOS (min) | X_CO2_diff (%) | X_CO2_sum (%) | S_MeOH (%) | S_CO (%) | S_CH4 (%) | MeOH STY (mg/g_cat/h) | CB (%) | N2 Drift (%) | QC |",
      "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |",
    ];

    for (let i = 0; i < validRows.length; i += 1) {
      const r = validRows[i];
      const tStr = r.temp_c !== null ? r.temp_c.toFixed(0) : "N/A";
      const tosStr = r.tos_min !== null ? r.tos_min.toFixed(0) : "N/A";
      const xDiffStr = r.x_co2_diff_pct !== null ? r.x_co2_diff_pct.toFixed(2) : "N/A";
      const driftStr =
        r.n2_drift_pct !== null
          ? `${r.n2_drift_pct >= 0 ? "+" : ""}${r.n2_drift_pct.toFixed(2)}`
          : "N/A";
      lines.push(
        `| ${r.note} | ${tStr} | ${tosStr} | ${xDiffStr} | ${r.x_co2_sum_pct.toFixed(2)} | ${r.s_meoh_pct.toFixed(2)} | ${r.s_co_pct.toFixed(2)} | ${r.s_ch4_pct.toFixed(2)} | ${r.meoh_sty.toFixed(2)} | ${r.cb_pct.toFixed(2)} | ${driftStr} | ${r.qc_status} |`
      );
    }

    return lines.join("\n") + "\n";
  }

  return {
    sanitizeStem,
    buildExcelBuffer,
    parseExcelBuffer,
    buildOriginCsv,
    buildMarkdownReport,
  };
});
