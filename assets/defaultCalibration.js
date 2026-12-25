(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GCDefaultCalibration = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  return {
  "calibration_id": "2026-12-01",
  "instrument": "Agilent 6890 Dual-Channel (Front TCD: ShinCarbon, Back FID: DB-WAX)",
  "internal_standard": "N2",
  "stp_temp_C": 25,
  "molar_volume_mL_mol": 24465,
  "back_inlet_split_ratio": "2.0:1",
  "formula_mode": "origin_slope_f0",
  "locked": true,
  "species": {
    "CO2": {
      "channel": "Front TCD",
      "f_i": 1.0975223977328377,
      "b_i": -0.028708841549149433,
      "f_0": 1.0836732478389015,
      "r2": 0.9998277693200487
    },
    "CO": {
      "channel": "Front TCD",
      "f_i": 1.0626138289669842,
      "b_i": -0.0032107826747739265,
      "f_0": 1.0380609214827436,
      "r2": 0.9991852241938122
    },
    "CH4": {
      "channel": "Back FID",
      "f_i": 0.09857704684460042,
      "b_i": -0.0016049864777869238,
      "f_0": 0.0981958604480682,
      "r2": 0.9998987550517868
    },
    "CH3OH": {
      "channel": "Back FID",
      "f_i": 0.0783913298420441,
      "b_i": 0.0005246834050198698,
      "f_0": 0.07974729251755812,
      "r2": 0.9952158704932024
    }
  }
};
});
