(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GCAgilentParser = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SPECIES_KEYS = ["a_n2", "a_co2", "a_co", "a_ch4", "a_meoh"];

  const DEFAULT_RT_PROFILE = {
    a_n2: { label: "TCD A_N2", channel: "TCD", rt_min: null, tol_min: 0.15 },
    a_co2: { label: "TCD A_CO2", channel: "TCD", rt_min: null, tol_min: 0.15 },
    a_co: { label: "TCD A_CO", channel: "TCD", rt_min: null, tol_min: 0.15 },
    a_ch4: { label: "FID A_CH4", channel: "FID", rt_min: null, tol_min: 0.15 },
    a_meoh: { label: "FID A_MeOH", channel: "FID", rt_min: null, tol_min: 0.15 },
  };

  function normalizeSpeciesName(raw) {
    if (!raw) return null;
    const s = String(raw).trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!s) return null;
    if (s === "N2" || s === "NITROGEN" || s === "AN2") return "a_n2";
    if (s === "CO2" || s === "CARBONDIOXIDE" || s === "ACO2") return "a_co2";
    if (s === "CO" || s === "CARBONMONOXIDE" || s === "ACO") return "a_co";
    if (s === "CH4" || s === "METHANE" || s === "ACH4") return "a_ch4";
    if (s === "MEOH" || s === "CH3OH" || s === "METHANOL" || s === "AMEOH") return "a_meoh";
    return null;
  }

  function detectChannelHeader(line) {
    const upper = line.toUpperCase();
    if (!/SIGNAL|DETECTOR|CHANNEL|FRONT|BACK|TCD|FID/.test(upper)) return null;
    if (/TCD|FRONT/.test(upper) && !/FID/.test(upper)) return "TCD";
    if (/FID|BACK/.test(upper) && !/TCD/.test(upper)) return "FID";
    if (/SIGNAL\s*1/.test(upper) && /TCD/.test(upper)) return "TCD";
    if (/SIGNAL\s*2/.test(upper) && /FID/.test(upper)) return "FID";
    return null;
  }

  function parseNumericToken(token) {
    if (token === null || token === undefined) return null;
    const cleaned = String(token).replace(/,/g, "").trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function tryParseKeyValues(text) {
    const lines = text
      .split(/\r?\n/)
      .map(function (l) {
        return l.trim();
      })
      .filter(Boolean);
    const matched = {};
    const matchedMeta = {};
    let hits = 0;

    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(
        /^(TCD[_\s-]*)?(FID[_\s-]*)?(A[_\s-]*)?(N2|CO2|CO|CH4|MeOH|CH3OH|Methanol)\s*[:=\t, ]+\s*([+-]?\d+(?:,\d{3})*(?:\.\d+)?(?:[eE][+-]?\d+)?)$/i
      );
      if (m) {
        const key = normalizeSpeciesName(m[4]);
        const val = parseNumericToken(m[5]);
        if (key && val !== null) {
          matched[key] = val;
          matchedMeta[key] = { source: "key_value", raw: lines[i] };
          hits += 1;
        }
      }
    }
    if (hits >= 2) {
      return {
        format: "key_value",
        peaks: [],
        matched,
        matchedMeta,
        unmatchedPeaks: [],
        warnings: [],
      };
    }
    return null;
  }

  function tryParseQuickFive(text) {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const tokens = trimmed.split(/[\t,;\s]+/).filter(Boolean);
    if (tokens.length !== 5) return null;
    const nums = tokens.map(parseNumericToken);
    if (nums.some(function (n) { return n === null; })) return null;

    const matched = {};
    const matchedMeta = {};
    for (let i = 0; i < SPECIES_KEYS.length; i += 1) {
      matched[SPECIES_KEYS[i]] = nums[i];
      matchedMeta[SPECIES_KEYS[i]] = { source: "quick_5col", order: i + 1 };
    }
    return {
      format: "quick_5col",
      peaks: [],
      matched,
      matchedMeta,
      unmatchedPeaks: [],
      warnings: ["已依序對應 5 欄數值：A_N2, A_CO2, A_CO, A_CH4, A_MeOH（請確認欄位順序）"],
    };
  }

  function parseChemStationPeaks(text) {
    const lines = text.split(/\r?\n/);
    let currentChannel = "UNKNOWN";
    const peaks = [];

    // Standard Agilent ChemStation row:
    // Peak#  RetTime  Type  Width  Area  Height  [Area%]  [Name]
    // Or 6-column / 5-column variants (Peak# RetTime Type Width Area [Area%] [Name])
    const peakRegex =
      /^\s*(\d+)\s+(\d+\.\d+)\s+([A-Z]{1,3}(?:\s+[A-Z]{1,2})?|\+{1,2}|-)\s+([0-9.eE+-]+)\s+([0-9.eE+-]+)(?:\s+([0-9.eE+-]+))?(?:\s+([0-9.eE+-]+))?(?:\s+(.+?))?\s*$/;

    // Alternate tab-delimited or space-delimited named row:
    // Peak#  RetTime  Area  Name   OR   Name  RetTime  Area
    const simpleNamedRegex =
      /^\s*(N2|CO2|CO|CH4|MeOH|CH3OH|Methanol)\s+(\d+\.\d+)\s+([0-9.,eE+-]+)/i;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line || !line.trim()) continue;

      const ch = detectChannelHeader(line);
      if (ch) {
        currentChannel = ch;
        continue;
      }

      if (/^[\s\-=|]+$/.test(line) || /Totals\s*:/i.test(line)) {
        continue;
      }

      const sm = line.match(simpleNamedRegex);
      if (sm) {
        const rt = parseNumericToken(sm[2]);
        const area = parseNumericToken(sm[3]);
        if (rt !== null && area !== null) {
          peaks.push({
            id: `pk_${peaks.length + 1}`,
            peak_no: peaks.length + 1,
            channel: currentChannel,
            rt_min: rt,
            type: "",
            width_min: null,
            area,
            height: null,
            area_pct: null,
            name: sm[1].trim(),
          });
          continue;
        }
      }

      const m = line.match(peakRegex);
      if (m) {
        const peakNo = Number(m[1]);
        const rt = parseNumericToken(m[2]);
        const peakType = m[3].trim();
        const width = parseNumericToken(m[4]);
        const area = parseNumericToken(m[5]);
        const col6 = parseNumericToken(m[6]);
        const col7 = parseNumericToken(m[7]);
        const tail = m[8] ? m[8].trim() : "";

        // Guard against matching header/metadata numbers (RT should be reasonable positive)
        if (rt === null || area === null || area < 0) continue;

        let height = null;
        let areaPct = null;
        let name = tail;

        if (col6 !== null && col7 !== null) {
          height = col6;
          areaPct = col7;
        } else if (col6 !== null) {
          // Could be Area% or Height
          areaPct = col6;
        }

        // Sometimes ChemStation prints trailing text right after Area when Height is absent
        if (!name && m[6] && parseNumericToken(m[6]) === null) {
          name = m[6].trim();
        }

        peaks.push({
          id: `pk_${peaks.length + 1}`,
          peak_no: peakNo,
          channel: currentChannel,
          rt_min: rt,
          type: peakType,
          width_min: width,
          area,
          height,
          area_pct: areaPct,
          name: name || "",
        });
      }
    }

    return peaks;
  }

  function parseAgilentClipboard(rawText, rtProfile) {
    const text = String(rawText || "").trim();
    if (!text) {
      return {
        format: "empty",
        peaks: [],
        matched: {},
        matchedMeta: {},
        unmatchedPeaks: [],
        warnings: ["剪貼簿內容為空"],
      };
    }

    const kv = tryParseKeyValues(text);
    if (kv) return kv;

    const q5 = tryParseQuickFive(text);
    if (q5) return q5;

    const peaks = parseChemStationPeaks(text);
    if (peaks.length === 0) {
      return {
        format: "unrecognized",
        peaks: [],
        matched: {},
        matchedMeta: {},
        unmatchedPeaks: [],
        warnings: [
          "無法辨識為 Agilent ChemStation 報告、鍵值對或 5 欄數值，請確認已完整複製積分表格列",
        ],
      };
    }

    const profile = Object.assign({}, DEFAULT_RT_PROFILE, rtProfile || {});
    const matched = {};
    const matchedMeta = {};
    const usedPeakIds = new Set();

    // Pass 1: Explicit compound name match
    for (let i = 0; i < peaks.length; i += 1) {
      const pk = peaks[i];
      const key = normalizeSpeciesName(pk.name);
      if (key && matched[key] === undefined) {
        matched[key] = pk.area;
        matchedMeta[key] = {
          source: "name",
          peak_id: pk.id,
          channel: pk.channel,
          rt_min: pk.rt_min,
        };
        usedPeakIds.add(pk.id);
      }
    }

    // Pass 2: RT window match for remaining species
    for (let k = 0; k < SPECIES_KEYS.length; k += 1) {
      const key = SPECIES_KEYS[k];
      if (matched[key] !== undefined) continue;
      const rule = profile[key];
      if (!rule || rule.rt_min === null || rule.rt_min === undefined || rule.rt_min === "") {
        continue;
      }
      const targetRt = Number(rule.rt_min);
      const tol = Number(rule.tol_min) > 0 ? Number(rule.tol_min) : 0.15;
      const expectedChannel = rule.channel ? String(rule.channel).toUpperCase() : "ANY";
      if (!Number.isFinite(targetRt)) continue;

      let bestPeak = null;
      let bestDelta = Infinity;

      for (let i = 0; i < peaks.length; i += 1) {
        const pk = peaks[i];
        if (usedPeakIds.has(pk.id)) continue;
        if (
          expectedChannel !== "ANY" &&
          pk.channel !== "UNKNOWN" &&
          pk.channel !== expectedChannel
        ) {
          continue;
        }
        const delta = Math.abs(pk.rt_min - targetRt);
        if (delta <= tol && delta < bestDelta) {
          bestDelta = delta;
          bestPeak = pk;
        }
      }

      if (bestPeak) {
        matched[key] = bestPeak.area;
        matchedMeta[key] = {
          source: "rt_window",
          peak_id: bestPeak.id,
          channel: bestPeak.channel,
          rt_min: bestPeak.rt_min,
          delta_min: bestDelta,
        };
        usedPeakIds.add(bestPeak.id);
      }
    }

    const unmatchedPeaks = peaks.filter(function (pk) {
      return !usedPeakIds.has(pk.id);
    });

    const warnings = [];
    if (Object.keys(matched).length === 0) {
      warnings.push(
        `已解析出 ${peaks.length} 個積分峰，但尚未設定 RT 窗口或名稱。請於下方點擊指派物種，並勾選「記憶 RT 窗口」供後續自動帶入。`
      );
    }

    return {
      format: "agilent_report",
      peaks,
      matched,
      matchedMeta,
      unmatchedPeaks,
      warnings,
    };
  }

  return {
    SPECIES_KEYS,
    DEFAULT_RT_PROFILE,
    normalizeSpeciesName,
    parseAgilentClipboard,
  };
});
