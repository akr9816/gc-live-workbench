"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("../src/vendor/exceljs.min.js");
const DefaultCalib = require("../src/assets/defaultCalibration.js");
const CalcEngine = require("../src/js/calcEngine.js");
const ExportEngine = require("../src/js/exportEngine.js");

test("buildExcelBuffer preserves live formulas, handles >25 rows, and round-trips via parseExcelBuffer", async () => {
  const points = [];
  for (let i = 0; i < 28; i += 1) {
    points.push({
      id: `pt_${i + 1}`,
      note: `T_${200 + i * 5}C`,
      temp_c: 200 + i * 5,
      tos_min: (i + 1) * 30,
      a_n2: 12000 + i * 2,
      a_co2: 26000 - i * 120,
      a_co: 200 + i * 50,
      a_ch4: 30 + i * 8,
      a_meoh: 15000 + i * 200,
    });
  }

  const run = {
    sample_name: "TestCat_LongRun",
    run_date: "2026-12-25",
    calibration_id: DefaultCalib.calibration_id,
    feed: { m_cat_mg: 100, h2_sccm: 15, co2_sccm: 5, n2_sccm: 2 },
    bypass: [
      { a_n2: 12000, a_co2: 27680, a_ch4: 18 },
      { a_n2: 12020, a_co2: 27710, a_ch4: 20 },
      { a_n2: 11990, a_co2: 27660, a_ch4: 19 },
    ],
    points,
  };

  const calc = CalcEngine.evaluateRun(run, DefaultCalib);
  const bytes = await ExportEngine.buildExcelBuffer(run, DefaultCalib, calc);
  assert.ok(bytes.length > 5000);

  // Verify formulas on both template row (15) and extended row (42 = row 15 + 27)
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const ws = wb.getWorksheet("Catalysis_Run");
  assert.ok(ws);
  assert.equal(ws.getCell("B5").value, "TestCat_LongRun");
  assert.equal(ws.getCell("M15").value.formula, 'IF(OR(D15="",E15="",$Q$9=""),"",1-(E15/D15)/$Q$9)');
  assert.equal(ws.getCell("M42").value.formula, 'IF(OR(D42="",E42="",$Q$9=""),"",1-(E42/D42)/$Q$9)');
  assert.equal(ws.getCell("T42").value.formula, 'IF(L42="","",IFERROR(L42*32.04*60/$B$6,""))');

  // Round-trip read-only import
  const imported = await ExportEngine.parseExcelBuffer(bytes, "fallback");
  assert.equal(imported.run.sample_name, "TestCat_LongRun");
  assert.equal(imported.run.points.length, 28);
  assert.equal(imported.run.points[27].temp_c, 200 + 27 * 5);
});

test("buildOriginCsv matches exact 16-column process_gc_run.py schema", () => {
  const run = {
    sample_name: "CSV_Test",
    feed: { m_cat_mg: 100, h2_sccm: 15, co2_sccm: 5, n2_sccm: 2 },
    bypass: [{ a_n2: 12000, a_co2: 27680, a_ch4: 18 }],
    points: [
      { id: "p1", note: "240C", temp_c: 240, tos_min: 60, a_n2: 12050, a_co2: 24650, a_co: 780, a_ch4: 110, a_meoh: 25600 },
    ],
  };
  const calc = CalcEngine.evaluateRun(run, DefaultCalib);
  const csv = ExportEngine.buildOriginCsv(calc);
  const lines = csv.trim().split(/\r?\n/);
  assert.equal(lines.length, 2);
  assert.equal(
    lines[0],
    "Sample_Note,Temp_C,TOS_min,X_CO2_diff_pct,X_CO2_sum_pct,S_MeOH_pct,S_CO_pct,S_CH4_pct,MeOH_STY_mg_gcat_h,CB_pct,A_N2_Drift_pct,F_CO2_out_umol_min,F_CO_out_umol_min,F_CH4_out_umol_min,F_MeOH_out_umol_min,QC_Status"
  );
  assert.equal(lines[1].split(",").length, 16);
});
