"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const CalcEngine = require("../src/js/calcEngine.js");
const DefaultCalib = require("../src/assets/defaultCalibration.js");

test("computeFeedMetrics matches GC_Run_Template_Lite.xlsx defaults", () => {
  const feed = CalcEngine.computeFeedMetrics(
    { m_cat_mg: 100, h2_sccm: 15, co2_sccm: 5, n2_sccm: 2 },
    DefaultCalib
  );
  assert.ok(Math.abs(feed.f_h2_in_umol_min - 613.1207848) < 1e-4);
  assert.ok(Math.abs(feed.f_co2_in_umol_min - 204.3735949) < 1e-4);
  assert.ok(Math.abs(feed.f_n2_in_umol_min - 81.749438) < 1e-4);
  assert.equal(feed.total_flow_sccm, 22);
  assert.equal(feed.h2_co2_ratio, 3);
  assert.equal(feed.ghsv_ml_g_h, 13200);
});

test("evaluateRun calculates conversion, stacked selectivity sum=100%, STY, CB and PASS QC", () => {
  const f0_co2 = DefaultCalib.species.CO2.f_0;
  const f0_co = DefaultCalib.species.CO.f_0;
  const f0_ch4 = DefaultCalib.species.CH4.f_0;
  const f0_meoh = DefaultCalib.species.CH3OH.f_0;

  // Construct an exact mass-balanced point: 10% CO2 conversion -> 70% MeOH, 25% CO, 5% CH4
  const a_n2_blank = 10000;
  const ratio_co2_blank = 2.5 / f0_co2; // F_CO2_in / F_N2_in = 5/2 = 2.5
  const a_co2_blank = a_n2_blank * ratio_co2_blank;
  const a_ch4_blank = 50; // blank CH4 background

  const f_co2_in = (5 / 24465) * 1e6;
  const f_n2_in = (2 / 24465) * 1e6;
  const conv = 0.1;
  const f_co2_out_target = f_co2_in * (1 - conv);
  const f_meoh_target = f_co2_in * conv * 0.7;
  const f_co_target = f_co2_in * conv * 0.25;
  const f_ch4_target = f_co2_in * conv * 0.05;

  const a_n2 = 10100; // +1% drift (within +/-5%)
  const a_co2 = (f_co2_out_target / (f_n2_in * f0_co2)) * a_n2;
  const a_co = (f_co_target / (f_n2_in * f0_co)) * a_n2;
  const a_meoh = (f_meoh_target / (f_n2_in * f0_meoh)) * a_n2;
  const a_ch4 = (f_ch4_target / (f_n2_in * f0_ch4) + a_ch4_blank / a_n2_blank) * a_n2;

  const run = {
    sample_name: "UnitTest_Cat",
    feed: { m_cat_mg: 100, h2_sccm: 15, co2_sccm: 5, n2_sccm: 2 },
    bypass: [{ a_n2: a_n2_blank, a_co2: a_co2_blank, a_ch4: a_ch4_blank }],
    points: [{ id: "p1", note: "240C", temp_c: 240, tos_min: 60, a_n2, a_co2, a_co, a_ch4, a_meoh }],
  };

  const res = CalcEngine.evaluateRun(run, DefaultCalib);
  assert.equal(res.qc_warning_count, 0);
  const r = res.rows[0];
  assert.equal(r.qc_status, "PASS");
  assert.ok(Math.abs(r.x_co2_diff_pct - 10.0) < 1e-6);
  assert.ok(Math.abs(r.x_co2_sum_pct - 10.0) < 1e-6);
  assert.ok(Math.abs(r.s_meoh_pct - 70.0) < 1e-6);
  assert.ok(Math.abs(r.s_co_pct - 25.0) < 1e-6);
  assert.ok(Math.abs(r.s_ch4_pct - 5.0) < 1e-6);
  assert.ok(Math.abs(r.s_meoh_pct + r.s_co_pct + r.s_ch4_pct - 100.0) < 1e-9);
  assert.ok(Math.abs(r.cb_pct - 100.0) < 1e-6);
  assert.ok(Math.abs(r.n2_drift_pct - 1.0) < 1e-6);
  const expectedSty = (f_meoh_target * 32.04 * 60) / 100;
  assert.ok(Math.abs(r.meoh_sty - expectedSty) < 1e-6);
});

test("evaluateRun clamps negative CH4 after blank subtraction and flags all 3 QC warnings", () => {
  const run = {
    sample_name: "QC_Fail_Test",
    feed: { m_cat_mg: 100, h2_sccm: 15, co2_sccm: 5, n2_sccm: 2 },
    bypass: [{ a_n2: 10000, a_co2: 23000, a_ch4: 200 }],
    points: [
      {
        id: "bad1",
        note: "260C_leak",
        temp_c: 260,
        tos_min: 120,
        a_n2: 10800, // +8% N2 drift -> N2_DRIFT_HIGH
        a_co2: 20000, // much lower CO2/N2 without matching products -> CB_OUT_OF_RANGE & CONV_MISMATCH
        a_co: 50,
        a_ch4: 50, // lower than blank ratio -> clamped to 0
        a_meoh: 100,
      },
    ],
  };

  const res = CalcEngine.evaluateRun(run, DefaultCalib);
  const r = res.rows[0];
  assert.equal(r.f_ch4_out, 0);
  assert.ok(r.qc_flags.includes("CB_OUT_OF_RANGE"));
  assert.ok(r.qc_flags.includes("N2_DRIFT_HIGH"));
  assert.ok(r.qc_flags.includes("CONV_MISMATCH"));
  assert.equal(res.qc_warning_count, 1);
});

test("evaluateRun degrades gracefully when bypass blank is missing", () => {
  const run = {
    sample_name: "NoBypass",
    feed: { m_cat_mg: 100, h2_sccm: 15, co2_sccm: 5, n2_sccm: 2 },
    bypass: [],
    points: [{ id: "p1", note: "220C", temp_c: 220, a_n2: 10000, a_co2: 22000, a_co: 300, a_ch4: 20, a_meoh: 10000 }],
  };
  const res = CalcEngine.evaluateRun(run, DefaultCalib);
  const r = res.rows[0];
  assert.equal(r.x_co2_diff_pct, null);
  assert.equal(r.n2_drift_pct, null);
  assert.ok(r.x_co2_sum_pct > 0);
  assert.ok(r.meoh_sty > 0);
  assert.ok(r.qc_flags.includes("NO_BYPASS"));
});
