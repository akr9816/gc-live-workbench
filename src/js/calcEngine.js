(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GCCalcEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MEOH_MW = 32.04;

  function toNumber(val) {
    if (val === null || val === undefined || val === "") {
      return null;
    }
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function mean(arr) {
    if (!arr || arr.length === 0) return null;
    let sum = 0;
    for (let i = 0; i < arr.length; i += 1) sum += arr[i];
    return sum / arr.length;
  }

  function getFactor(calib, speciesKey, fallback) {
    const sp = calib && calib.species && calib.species[speciesKey];
    const f0 = sp ? toNumber(sp.f_0) : null;
    return f0 !== null ? f0 : fallback;
  }

  function computeFeedMetrics(feed, calib) {
    const v_m = toNumber(calib && calib.molar_volume_mL_mol) || 24465.0;
    const m_cat_mg = toNumber(feed && feed.m_cat_mg) || 0.0;
    const h2_sccm = toNumber(feed && feed.h2_sccm) || 0.0;
    const co2_sccm = toNumber(feed && feed.co2_sccm) || 0.0;
    const n2_sccm = toNumber(feed && feed.n2_sccm) || 0.0;

    const total_flow_sccm = h2_sccm + co2_sccm + n2_sccm;
    const f_h2_in_umol_min = v_m > 0 ? (h2_sccm / v_m) * 1e6 : 0.0;
    const f_co2_in_umol_min = v_m > 0 ? (co2_sccm / v_m) * 1e6 : 0.0;
    const f_n2_in_umol_min = v_m > 0 ? (n2_sccm / v_m) * 1e6 : 0.0;
    const h2_co2_ratio = co2_sccm > 0 ? h2_sccm / co2_sccm : 0.0;
    const ghsv_ml_g_h = m_cat_mg > 0 ? (total_flow_sccm * 60.0) / (m_cat_mg / 1000.0) : 0.0;

    return {
      v_m,
      m_cat_mg,
      h2_sccm,
      co2_sccm,
      n2_sccm,
      total_flow_sccm,
      f_h2_in_umol_min,
      f_co2_in_umol_min,
      f_n2_in_umol_min,
      h2_co2_ratio,
      ghsv_ml_g_h,
    };
  }

  function computeBypassMetrics(bypassRows) {
    const rows = Array.isArray(bypassRows) ? bypassRows : [];
    const n2List = [];
    const co2List = [];
    const ch4List = [];
    const ratioCo2List = [];
    const ratioCh4List = [];

    const rowDetails = rows.map(function (row, idx) {
      const a_n2 = toNumber(row && row.a_n2);
      const a_co2 = toNumber(row && row.a_co2);
      const a_ch4 = toNumber(row && row.a_ch4);
      let ratio_co2_n2 = null;
      let ratio_ch4_n2 = null;

      if (a_n2 !== null && a_n2 > 0) {
        n2List.push(a_n2);
        if (a_co2 !== null) {
          co2List.push(a_co2);
          ratio_co2_n2 = a_co2 / a_n2;
          ratioCo2List.push(ratio_co2_n2);
        }
        if (a_ch4 !== null) {
          ch4List.push(a_ch4);
          ratio_ch4_n2 = a_ch4 / a_n2;
          ratioCh4List.push(ratio_ch4_n2);
        }
      }

      return {
        index: idx + 1,
        a_n2,
        a_co2,
        a_ch4,
        ratio_co2_n2,
        ratio_ch4_n2,
      };
    });

    const avg_bypass_n2 = mean(n2List);
    const avg_bypass_co2 = mean(co2List);
    const avg_bypass_ch4 = mean(ch4List);
    const avg_bypass_co2_n2 = mean(ratioCo2List);
    const avg_bypass_ch4_n2 = ratioCh4List.length > 0 ? mean(ratioCh4List) : 0.0;
    const has_valid_bypass =
      avg_bypass_n2 !== null &&
      avg_bypass_n2 > 0 &&
      avg_bypass_co2_n2 !== null &&
      avg_bypass_co2_n2 > 0;

    return {
      rows: rowDetails,
      valid_count: ratioCo2List.length,
      has_valid_bypass,
      avg_bypass_n2,
      avg_bypass_co2,
      avg_bypass_ch4,
      avg_bypass_co2_n2,
      avg_bypass_ch4_n2,
    };
  }

  function evaluateRun(run, calib) {
    const feed = computeFeedMetrics(run && run.feed, calib);
    const bypass = computeBypassMetrics(run && run.bypass);

    const f0_co2 = getFactor(calib, "CO2", 1.0836732478389015);
    const f0_co = getFactor(calib, "CO", 1.0380609214827436);
    const f0_ch4 = getFactor(calib, "CH4", 0.0981958604480682);
    const f0_meoh = getFactor(calib, "CH3OH", 0.07974729251755812);

    const points = Array.isArray(run && run.points) ? run.points : [];
    const evaluatedRows = [];
    let qcWarningCount = 0;

    for (let i = 0; i < points.length; i += 1) {
      const pt = points[i] || {};
      const a_n2 = toNumber(pt.a_n2);
      const a_co2 = toNumber(pt.a_co2);
      const a_co = toNumber(pt.a_co) || 0.0;
      const a_ch4 = toNumber(pt.a_ch4) || 0.0;
      const a_meoh = toNumber(pt.a_meoh) || 0.0;
      const temp_c = toNumber(pt.temp_c);
      const tos_min = toNumber(pt.tos_min);
      const note = String(pt.note || "").trim() || `Pt_${i + 1}`;

      if (a_n2 === null || a_n2 <= 0 || a_co2 === null) {
        evaluatedRows.push({
          id: pt.id || `pt_${i + 1}`,
          index: i + 1,
          note,
          temp_c,
          tos_min,
          a_n2,
          a_co2,
          a_co,
          a_ch4,
          a_meoh,
          valid: false,
          qc_flags: ["INVALID_INPUT"],
          qc_status: "INVALID_INPUT",
          qc_messages: ["缺少有效 TCD A_N2 (> 0) 或 TCD A_CO2 面積"],
        });
        qcWarningCount += 1;
        continue;
      }

      const f_co2_out = feed.f_n2_in_umol_min * f0_co2 * (a_co2 / a_n2);
      const f_co_out = feed.f_n2_in_umol_min * f0_co * (a_co / a_n2);
      const f_ch4_out =
        feed.f_n2_in_umol_min * f0_ch4 * Math.max(0.0, a_ch4 / a_n2 - bypass.avg_bypass_ch4_n2);
      const f_meoh_out = feed.f_n2_in_umol_min * f0_meoh * (a_meoh / a_n2);

      const prod_sum = f_co_out + f_ch4_out + f_meoh_out;
      const x_co2_diff_pct = bypass.has_valid_bypass
        ? (1.0 - (a_co2 / a_n2) / bypass.avg_bypass_co2_n2) * 100.0
        : null;
      const x_co2_sum_pct =
        feed.f_co2_in_umol_min > 0 ? (prod_sum / feed.f_co2_in_umol_min) * 100.0 : 0.0;

      const s_meoh_pct = prod_sum > 0 ? (f_meoh_out / prod_sum) * 100.0 : 0.0;
      const s_co_pct = prod_sum > 0 ? (f_co_out / prod_sum) * 100.0 : 0.0;
      const s_ch4_pct = prod_sum > 0 ? (f_ch4_out / prod_sum) * 100.0 : 0.0;

      const cb_pct =
        feed.f_co2_in_umol_min > 0
          ? ((f_co2_out + prod_sum) / feed.f_co2_in_umol_min) * 100.0
          : 0.0;
      const n2_drift_pct = bypass.has_valid_bypass
        ? ((a_n2 - bypass.avg_bypass_n2) / bypass.avg_bypass_n2) * 100.0
        : null;
      const meoh_sty = feed.m_cat_mg > 0 ? (f_meoh_out * MEOH_MW * 60.0) / feed.m_cat_mg : 0.0;

      const qc_flags = [];
      const qc_messages = [];

      if (!bypass.has_valid_bypass) {
        qc_flags.push("NO_BYPASS");
        qc_messages.push("尚未填寫室溫 Bypass 空白（A_N2 與 A_CO2），暫無法計算差減轉換率與 N2 飄移");
      }
      if (cb_pct < 95.0 || cb_pct > 105.0) {
        qc_flags.push("CB_OUT_OF_RANGE");
        qc_messages.push(
          `碳平衡 ${cb_pct.toFixed(2)}% 超出 95–105% 門檻（檢查冷凝漏液、管路氣密或峰積分）`
        );
      }
      if (n2_drift_pct !== null && Math.abs(n2_drift_pct) > 5.0) {
        qc_flags.push("N2_DRIFT_HIGH");
        qc_messages.push(
          `N2 內標面積飄移 ${n2_drift_pct >= 0 ? "+" : ""}${n2_drift_pct.toFixed(2)}% 超過 ±5%（檢查六通閥壓力或 MFC 穩定度）`
        );
      }
      if (
        x_co2_diff_pct !== null &&
        (Math.abs(x_co2_diff_pct - x_co2_sum_pct) > 2.0 || x_co2_diff_pct < 0.0)
      ) {
        qc_flags.push("CONV_MISMATCH");
        qc_messages.push(
          `差減轉換率 (${x_co2_diff_pct.toFixed(2)}%) 與產物加總轉換率 (${x_co2_sum_pct.toFixed(2)}%) 落差超過 2% 或為負值`
        );
      }

      const qc_status = qc_flags.length === 0 ? "PASS" : qc_flags.join(",");
      if (qc_flags.length > 0) qcWarningCount += 1;

      evaluatedRows.push({
        id: pt.id || `pt_${i + 1}`,
        index: i + 1,
        note,
        temp_c,
        tos_min,
        a_n2,
        a_co2,
        a_co,
        a_ch4,
        a_meoh,
        valid: true,
        f_co2_out,
        f_co_out,
        f_ch4_out,
        f_meoh_out,
        prod_sum,
        x_co2_diff_pct,
        x_co2_sum_pct,
        s_meoh_pct,
        s_co_pct,
        s_ch4_pct,
        cb_pct,
        n2_drift_pct,
        meoh_sty,
        qc_flags,
        qc_status,
        qc_messages,
      });
    }

    return {
      calibration_id: (calib && calib.calibration_id) || "custom",
      factors: { f0_co2, f0_co, f0_ch4, f0_meoh },
      feed,
      bypass,
      rows: evaluatedRows,
      valid_point_count: evaluatedRows.filter(function (r) {
        return r.valid;
      }).length,
      qc_warning_count: qcWarningCount,
    };
  }

  return {
    MEOH_MW,
    toNumber,
    computeFeedMetrics,
    computeBypassMetrics,
    evaluateRun,
  };
});
