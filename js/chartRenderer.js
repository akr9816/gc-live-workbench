(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(null);
  } else {
    root.GCChartRenderer = factory(root.Plotly);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (PlotlyLib) {
  "use strict";

  function buildXAxisSeries(rows, xMode) {
    const valid = rows.filter(function (r) {
      return r.valid;
    });

    if (xMode === "tos") {
      const allTos = valid.every(function (r) {
        return r.tos_min !== null;
      });
      const vals = valid.map(function (r, idx) {
        return allTos ? r.tos_min : idx + 1;
      });
      const unique = new Set(vals).size === vals.length;
      if (unique && allTos) {
        return {
          mode: "numeric",
          x: vals,
          title: "Time on Stream (min)",
          labels: vals.map(function (v) { return `${v} min`; }),
        };
      }
      return {
        mode: "category",
        x: valid.map(function (r, idx) {
          return r.tos_min !== null ? `#${idx + 1} (${r.tos_min}m)` : `#${idx + 1}`;
        }),
        title: "Time on Stream (min)",
        labels: valid.map(function (r) { return r.note; }),
      };
    }

    if (xMode === "index") {
      return {
        mode: "category",
        x: valid.map(function (r, idx) {
          return r.temp_c !== null ? `#${idx + 1} (${r.temp_c}°C)` : `#${idx + 1}`;
        }),
        title: "Injection Sequence",
        labels: valid.map(function (r) { return r.note; }),
      };
    }

    // Default: temperature
    const allTemp = valid.every(function (r) {
      return r.temp_c !== null;
    });
    const temps = valid.map(function (r) {
      return r.temp_c;
    });
    const uniqueTemps = new Set(temps).size === temps.length;

    if (allTemp && uniqueTemps && valid.length > 0) {
      return {
        mode: "numeric",
        x: temps,
        title: "Reaction Temperature (°C)",
        labels: temps.map(function (t) { return `${t} °C`; }),
      };
    }

    return {
      mode: "category",
      x: valid.map(function (r, idx) {
        if (r.temp_c !== null) return `${r.temp_c}°C (#${idx + 1})`;
        return r.note || `#${idx + 1}`;
      }),
      title: allTemp ? "Reaction Temperature (°C) / Injection" : "Injection Point",
      labels: valid.map(function (r) { return r.note; }),
    };
  }

  function computeNumericBarWidth(xs) {
    if (!xs || xs.length <= 1) return 10;
    const sorted = xs.slice().sort(function (a, b) { return a - b; });
    let minGap = Infinity;
    for (let i = 1; i < sorted.length; i += 1) {
      const gap = sorted[i] - sorted[i - 1];
      if (gap > 0 && gap < minGap) minGap = gap;
    }
    if (!Number.isFinite(minGap)) return 10;
    return Math.max(2, minGap * 0.56);
  }

  function renderCharts(calcResult, options) {
    const Plotly = PlotlyLib || (typeof window !== "undefined" ? window.Plotly : null);
    if (!Plotly) return;

    const opts = options || {};
    const div1 = opts.chart1Id || "chart-activity";
    const div2 = opts.chart2Id || "chart-sty-qc";
    const xMode = opts.xMode || "temp";
    const showXSum = Boolean(opts.showXSum);
    const sampleTitle = opts.sampleName || "Untitled Run";

    const valid = (calcResult && calcResult.rows ? calcResult.rows : []).filter(function (r) {
      return r.valid;
    });

    const el1 = document.getElementById(div1);
    const el2 = document.getElementById(div2);
    if (!el1 || !el2) return;

    if (valid.length === 0) {
      const emptyLayout1 = {
        paper_bgcolor: "#ffffff",
        plot_bgcolor: "#f8fafc",
        margin: { l: 55, r: 55, t: 48, b: 48 },
        title: { text: `轉換率與產物選擇率堆疊圖 (${sampleTitle})`, font: { size: 14, color: "#0f172a" } },
        annotations: [
          {
            text: "輸入第一個溫度點面積後，即時生成堆疊選擇率長條與轉換率折線圖",
            x: 0.5,
            y: 0.5,
            xref: "paper",
            yref: "paper",
            showarrow: false,
            font: { size: 13, color: "#64748b" },
          },
        ],
        xaxis: { visible: false },
        yaxis: { visible: false },
      };
      const emptyLayout2 = {
        paper_bgcolor: "#ffffff",
        plot_bgcolor: "#f8fafc",
        margin: { l: 55, r: 55, t: 48, b: 48 },
        title: { text: "MeOH STY 與碳平衡品管圖 (95–105%)", font: { size: 14, color: "#0f172a" } },
        annotations: [
          {
            text: "等待輸入溫度點數據...",
            x: 0.5,
            y: 0.5,
            xref: "paper",
            yref: "paper",
            showarrow: false,
            font: { size: 13, color: "#64748b" },
          },
        ],
        xaxis: { visible: false },
        yaxis: { visible: false },
      };
      Plotly.react(el1, [], emptyLayout1, { responsive: true, displaylogo: false });
      Plotly.react(el2, [], emptyLayout2, { responsive: true, displaylogo: false });
      return;
    }

    const xSeries = buildXAxisSeries(valid, xMode);
    const barWidth = xSeries.mode === "numeric" ? computeNumericBarWidth(xSeries.x) : undefined;

    const sMeoh = valid.map(function (r) { return r.s_meoh_pct; });
    const sCo = valid.map(function (r) { return r.s_co_pct; });
    const sCh4 = valid.map(function (r) { return r.s_ch4_pct; });
    const xDiff = valid.map(function (r) { return r.x_co2_diff_pct; });
    const xSum = valid.map(function (r) { return r.x_co2_sum_pct; });
    const sty = valid.map(function (r) { return r.meoh_sty; });
    const cb = valid.map(function (r) { return r.cb_pct; });

    const textLabel = function (vals) {
      return vals.map(function (v) {
        return v >= 7.5 ? `${v.toFixed(1)}%` : "";
      });
    };

    const traces1 = [
      {
        type: "bar",
        name: "S_MeOH (%)",
        x: xSeries.x,
        y: sMeoh,
        width: barWidth,
        marker: { color: "#2563eb", line: { color: "#ffffff", width: 1 } },
        text: textLabel(sMeoh),
        textposition: "inside",
        insidetextanchor: "middle",
        textfont: { color: "#ffffff", size: 11, family: "Segoe UI, Arial, sans-serif" },
        hovertemplate: "<b>%{x}</b><br>S_MeOH: %{y:.2f}%<extra></extra>",
        yaxis: "y",
      },
      {
        type: "bar",
        name: "S_CO (%)",
        x: xSeries.x,
        y: sCo,
        width: barWidth,
        marker: { color: "#dc2626", line: { color: "#ffffff", width: 1 } },
        text: textLabel(sCo),
        textposition: "inside",
        insidetextanchor: "middle",
        textfont: { color: "#ffffff", size: 11, family: "Segoe UI, Arial, sans-serif" },
        hovertemplate: "<b>%{x}</b><br>S_CO: %{y:.2f}%<extra></extra>",
        yaxis: "y",
      },
      {
        type: "bar",
        name: "S_CH4 (%)",
        x: xSeries.x,
        y: sCh4,
        width: barWidth,
        marker: { color: "#f59e0b", line: { color: "#ffffff", width: 1 } },
        text: textLabel(sCh4),
        textposition: "inside",
        insidetextanchor: "middle",
        textfont: { color: "#0f172a", size: 11, family: "Segoe UI, Arial, sans-serif" },
        hovertemplate: "<b>%{x}</b><br>S_CH4: %{y:.2f}%<extra></extra>",
        yaxis: "y",
      },
    ];

    const hasDiff = xDiff.some(function (v) { return v !== null; });
    if (hasDiff) {
      traces1.push({
        type: "scatter",
        mode: "lines+markers",
        name: "X_CO2_diff (%)",
        x: xSeries.x,
        y: xDiff,
        yaxis: "y2",
        line: { color: "#0f172a", width: 3 },
        marker: {
          size: 9,
          color: "#0f172a",
          line: { color: "#ffffff", width: 2 },
        },
        hovertemplate: "<b>%{x}</b><br>X_CO2 (差減法): %{y:.2f}%<extra></extra>",
      });
    }

    if (showXSum || !hasDiff) {
      traces1.push({
        type: "scatter",
        mode: "lines+markers",
        name: "X_CO2_sum (%)",
        x: xSeries.x,
        y: xSum,
        yaxis: "y2",
        line: { color: "#334155", width: 2, dash: "dash" },
        marker: {
          size: 7,
          symbol: "diamond",
          color: "#ffffff",
          line: { color: "#334155", width: 2 },
        },
        hovertemplate: "<b>%{x}</b><br>X_CO2 (加總法): %{y:.2f}%<extra></extra>",
      });
    }

    const maxConv = Math.max(
      10,
      ...xDiff.filter(function (v) { return v !== null; }),
      ...(showXSum || !hasDiff ? xSum : [0])
    );

    const layout1 = {
      barmode: "stack",
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: "Segoe UI, Microsoft JhengHei, Arial, sans-serif", color: "#0f172a", size: 12 },
      margin: { l: 60, r: 62, t: 54, b: 56 },
      title: {
        text: `產物選擇率（堆疊）與 CO2 轉換率 — ${sampleTitle}`,
        font: { size: 14, color: "#0f172a" },
        x: 0.02,
        xanchor: "left",
      },
      legend: {
        orientation: "h",
        y: 1.09,
        x: 0,
        bgcolor: "rgba(255,255,255,0.8)",
        font: { size: 11 },
      },
      xaxis: {
        title: { text: xSeries.title, standoff: 10 },
        type: xSeries.mode === "category" ? "category" : "linear",
        tickvals: xSeries.mode === "numeric" ? xSeries.x : undefined,
        gridcolor: "#e2e8f0",
        zeroline: false,
      },
      yaxis: {
        title: { text: "Product Selectivity (%)" },
        range: [0, 105],
        tickvals: [0, 20, 40, 60, 80, 100],
        gridcolor: "#f1f5f9",
        zerolinecolor: "#94a3b8",
      },
      yaxis2: {
        title: { text: "CO2 Conversion (%)", font: { color: "#0f172a" } },
        overlaying: "y",
        side: "right",
        range: [0, Math.ceil((maxConv * 1.25) / 5) * 5],
        showgrid: false,
        zeroline: false,
      },
      hovermode: "x unified",
    };

    // Chart 2: MeOH STY & Carbon Balance QC
    const qcWarnX = [];
    const qcWarnY = [];
    const qcWarnText = [];
    for (let i = 0; i < valid.length; i += 1) {
      if (valid[i].qc_status !== "PASS") {
        qcWarnX.push(xSeries.x[i]);
        qcWarnY.push(valid[i].cb_pct);
        qcWarnText.push(valid[i].qc_status);
      }
    }

    const traces2 = [
      {
        type: "scatter",
        mode: "lines+markers",
        name: "MeOH STY (mg/g_cat/h)",
        x: xSeries.x,
        y: sty,
        yaxis: "y",
        line: { color: "#059669", width: 2.8 },
        marker: { size: 9, color: "#059669", line: { color: "#ffffff", width: 1.8 } },
        hovertemplate: "<b>%{x}</b><br>MeOH STY: %{y:.2f} mg/g_cat/h<extra></extra>",
      },
      {
        type: "scatter",
        mode: "lines+markers",
        name: "Carbon Balance (%)",
        x: xSeries.x,
        y: cb,
        yaxis: "y2",
        line: { color: "#7c3aed", width: 2, dash: "dot" },
        marker: { size: 8, symbol: "diamond", color: "#7c3aed" },
        hovertemplate: "<b>%{x}</b><br>Carbon Balance: %{y:.2f}%<extra></extra>",
      },
    ];

    if (qcWarnX.length > 0) {
      traces2.push({
        type: "scatter",
        mode: "markers",
        name: "QC Warning",
        x: qcWarnX,
        y: qcWarnY,
        yaxis: "y2",
        text: qcWarnText,
        marker: {
          size: 14,
          symbol: "circle-open",
          color: "#ef4444",
          line: { color: "#ef4444", width: 3 },
        },
        hovertemplate: "<b>QC 警示</b><br>%{text}<br>CB: %{y:.2f}%<extra></extra>",
      });
    }

    const cbMin = Math.min(90, ...cb) - 3;
    const cbMax = Math.max(110, ...cb) + 3;

    const layout2 = {
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: "Segoe UI, Microsoft JhengHei, Arial, sans-serif", color: "#0f172a", size: 12 },
      margin: { l: 64, r: 62, t: 54, b: 56 },
      title: {
        text: "MeOH STY 與碳平衡品管監控 (95–105% 合格帶)",
        font: { size: 14, color: "#0f172a" },
        x: 0.02,
        xanchor: "left",
      },
      legend: {
        orientation: "h",
        y: 1.09,
        x: 0,
        bgcolor: "rgba(255,255,255,0.8)",
        font: { size: 11 },
      },
      xaxis: {
        title: { text: xSeries.title, standoff: 10 },
        type: xSeries.mode === "category" ? "category" : "linear",
        tickvals: xSeries.mode === "numeric" ? xSeries.x : undefined,
        gridcolor: "#e2e8f0",
        zeroline: false,
      },
      yaxis: {
        title: { text: "MeOH STY (mg/g_cat/h)", font: { color: "#059669" } },
        rangemode: "tozero",
        gridcolor: "#f1f5f9",
      },
      yaxis2: {
        title: { text: "Carbon Balance (%)", font: { color: "#7c3aed" } },
        overlaying: "y",
        side: "right",
        range: [Math.floor(cbMin), Math.ceil(cbMax)],
        showgrid: false,
      },
      shapes: [
        {
          type: "rect",
          xref: "paper",
          x0: 0,
          x1: 1,
          yref: "y2",
          y0: 95,
          y1: 105,
          fillcolor: "rgba(16, 185, 129, 0.13)",
          line: { width: 0 },
          layer: "below",
        },
        {
          type: "line",
          xref: "paper",
          x0: 0,
          x1: 1,
          yref: "y2",
          y0: 95,
          y1: 95,
          line: { color: "rgba(16, 185, 129, 0.55)", width: 1, dash: "dash" },
        },
        {
          type: "line",
          xref: "paper",
          x0: 0,
          x1: 1,
          yref: "y2",
          y0: 105,
          y1: 105,
          line: { color: "rgba(16, 185, 129, 0.55)", width: 1, dash: "dash" },
        },
      ],
      hovermode: "x unified",
    };

    const config = {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ["lasso2d", "select2d"],
    };

    Plotly.react(el1, traces1, layout1, config);
    Plotly.react(el2, traces2, layout2, config);
  }

  async function downloadChartImage(divId, format, filename, scale) {
    const Plotly = PlotlyLib || (typeof window !== "undefined" ? window.Plotly : null);
    const el = document.getElementById(divId);
    if (!Plotly || !el) return null;

    const dataUrl = await Plotly.toImage(el, {
      format: format || "png",
      width: 960,
      height: 540,
      scale: format === "svg" ? 1 : scale || 3,
    });

    if (filename) {
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    return dataUrl;
  }

  return {
    buildXAxisSeries,
    renderCharts,
    downloadChartImage,
  };
});
