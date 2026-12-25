"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Parser = require("../src/js/agilentParser.js");

const SAMPLE_CHEMSTATION_REPORT = `
Signal 1: TCD1 A, Front Signal

Peak  RetTime Type  Width     Area        Height      Area
  #    [min]        [min]  [25 uV*s]    [25 uV]        %
----|-------|----|-------|----------|----------|--------|
   1   1.425 BB    0.0421  1.20500e4  4521.1234  15.2345
   2   2.180 BB    0.0510   780.5000   220.1100   1.0100
   3   3.812 BB    0.0815 24650.0000 12890.5432  83.7555

Signal 2: FID2 B, Back Signal

Peak  RetTime Type  Width     Area        Height      Area
  #    [min]        [min]   [pA*s]       [pA]          %
----|-------|----|-------|----------|----------|--------|
   1   1.210 BB    0.0210   110.2500    80.1000   0.4300
   2   4.560 BB    0.0650 25600.5000  9120.4000  99.5700
`;

test("parses Agilent dual-channel ChemStation report with RT windows and scientific notation", () => {
  const rtProfile = {
    a_n2: { channel: "TCD", rt_min: 1.43, tol_min: 0.15 },
    a_co: { channel: "TCD", rt_min: 2.2, tol_min: 0.15 },
    a_co2: { channel: "TCD", rt_min: 3.8, tol_min: 0.15 },
    a_ch4: { channel: "FID", rt_min: 1.2, tol_min: 0.15 },
    a_meoh: { channel: "FID", rt_min: 4.55, tol_min: 0.15 },
  };

  const res = Parser.parseAgilentClipboard(SAMPLE_CHEMSTATION_REPORT, rtProfile);
  assert.equal(res.format, "agilent_report");
  assert.equal(res.peaks.length, 5);
  assert.equal(res.matched.a_n2, 12050);
  assert.equal(res.matched.a_co, 780.5);
  assert.equal(res.matched.a_co2, 24650);
  assert.equal(res.matched.a_ch4, 110.25);
  assert.equal(res.matched.a_meoh, 25600.5);
  assert.equal(res.unmatchedPeaks.length, 0);
});

test("returns all candidate peaks when RT profile is not configured yet", () => {
  const res = Parser.parseAgilentClipboard(SAMPLE_CHEMSTATION_REPORT, Parser.DEFAULT_RT_PROFILE);
  assert.equal(res.format, "agilent_report");
  assert.equal(res.peaks.length, 5);
  assert.equal(Object.keys(res.matched).length, 0);
  assert.equal(res.unmatchedPeaks.length, 5);
  assert.ok(res.warnings.length > 0);
});

test("parses 5-column TSV quick paste", () => {
  const res = Parser.parseAgilentClipboard("12010\t26300\t280\t45\t15800", {});
  assert.equal(res.format, "quick_5col");
  assert.deepEqual(res.matched, {
    a_n2: 12010,
    a_co2: 26300,
    a_co: 280,
    a_ch4: 45,
    a_meoh: 15800,
  });
});

test("parses key-value lines with mixed aliases", () => {
  const res = Parser.parseAgilentClipboard(
    "N2: 12000\nCO2 = 24000\nCO: 500\nCH4: 90\nCH3OH: 18500",
    {}
  );
  assert.equal(res.format, "key_value");
  assert.equal(res.matched.a_n2, 12000);
  assert.equal(res.matched.a_meoh, 18500);
});
