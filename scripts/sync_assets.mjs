/**
 * Syncs GC_Run_Template_Lite.xlsx and sanitized calibration JSON
 * from a local calibration directory into src/assets/ (strips local paths).
 *
 * Usage:
 *   node scripts/sync_assets.mjs <calibration_dir>
 *   or set GC_CALIB_DIR environment variable.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const calibDir = process.argv[2] || process.env.GC_CALIB_DIR;

if (!calibDir) {
  console.error("Usage: node scripts/sync_assets.mjs <calibration_dir>");
  process.exit(1);
}

const templatePath = path.join(calibDir, "GC_Run_Template_Lite.xlsx");
const calibPath = path.join(calibDir, "calibration_261201.json");

if (!fs.existsSync(templatePath)) {
  console.error("Missing template workbook:", templatePath);
  process.exit(1);
}

const templateBuf = fs.readFileSync(templatePath);
const b64 = templateBuf.toString("base64");
const templateOut = path.join(repoRoot, "src", "assets", "excelTemplateB64.js");
const templateJs = `(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GCExcelTemplateB64 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  return "${b64}";
});
`;
fs.writeFileSync(templateOut, templateJs, "utf8");
console.log("Wrote", templateOut, `(${templateBuf.length} bytes raw -> ${b64.length} chars b64)`);

if (fs.existsSync(calibPath)) {
  const raw = JSON.parse(fs.readFileSync(calibPath, "utf8"));
  const sanitized = {
    calibration_id: raw.calibration_id,
    instrument: raw.instrument,
    internal_standard: raw.internal_standard,
    stp_temp_C: raw.stp_temp_C,
    molar_volume_mL_mol: raw.molar_volume_mL_mol,
    back_inlet_split_ratio: raw.back_inlet_split_ratio,
    formula_mode: raw.formula_mode,
    locked: true,
    species: raw.species,
  };
  const calibOut = path.join(repoRoot, "src", "assets", "defaultCalibration.js");
  const calibJs = `(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GCDefaultCalibration = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  return ${JSON.stringify(sanitized, null, 2)};
});
`;
  fs.writeFileSync(calibOut, calibJs, "utf8");
  console.log("Wrote sanitized", calibOut);
}
