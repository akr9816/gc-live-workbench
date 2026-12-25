"""End-to-end cross-compatibility check:
Generates an .xlsx using the frontend JS ExportEngine + CalcEngine via Node.js,
feeds that .xlsx into existing C:\\Dev\\MCP_Servers\\scripts\\process_gc_run.py,
and asserts all calculated metrics match within < 1e-6 tolerance.
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import os

REPO_ROOT = Path(__file__).resolve().parent.parent
PROCESS_GC_SCRIPT = Path(
    sys.argv[1]
    if len(sys.argv) > 1
    else os.environ.get("GC_PROCESS_SCRIPT", "")
)


def main() -> int:
    if not str(PROCESS_GC_SCRIPT) or not PROCESS_GC_SCRIPT.exists():
        print("SKIP: Pass process_gc_run.py path as argv[1] or GC_PROCESS_SCRIPT env var.")
        return 0

    with tempfile.TemporaryDirectory(prefix="gc_pwa_compat_") as tmp:
        tmp_dir = Path(tmp)
        xlsx_out = tmp_dir / "2026-12-25_CrossCompat.xlsx"
        js_json_out = tmp_dir / "js_calc.json"
        py_out_dir = tmp_dir / "py_out"
        py_out_dir.mkdir()

        node_script = f"""
const fs = require('node:fs');
const DefaultCalib = require({json.dumps(str(REPO_ROOT / 'src/assets/defaultCalibration.js'))});
const CalcEngine = require({json.dumps(str(REPO_ROOT / 'src/js/calcEngine.js'))});
const ExportEngine = require({json.dumps(str(REPO_ROOT / 'src/js/exportEngine.js'))});

const run = {{
  sample_name: 'CrossCompat_Cat',
  run_date: '2026-12-25',
  calibration_id: DefaultCalib.calibration_id,
  feed: {{ m_cat_mg: 100, h2_sccm: 15, co2_sccm: 5, n2_sccm: 2 }},
  bypass: [
    {{ a_n2: 12000, a_co2: 27680, a_ch4: 18 }},
    {{ a_n2: 12040, a_co2: 27760, a_ch4: 20 }},
    {{ a_n2: 11980, a_co2: 27650, a_ch4: 19 }},
  ],
  points: [
    {{ id: 'p1', note: '220C', temp_c: 220, tos_min: 60, a_n2: 12010, a_co2: 26300, a_co: 280, a_ch4: 45, a_meoh: 15800 }},
    {{ id: 'p2', note: '240C', temp_c: 240, tos_min: 120, a_n2: 12050, a_co2: 24650, a_co: 780, a_ch4: 110, a_meoh: 25600 }},
    {{ id: 'p3', note: '260C', temp_c: 260, tos_min: 180, a_n2: 11960, a_co2: 22950, a_co: 1750, a_ch4: 280, a_meoh: 26200 }},
    {{ id: 'p4', note: '280C', temp_c: 280, tos_min: 240, a_n2: 12120, a_co2: 21500, a_co: 3250, a_ch4: 720, a_meoh: 17500 }},
  ],
}};

(async () => {{
  const calc = CalcEngine.evaluateRun(run, DefaultCalib);
  const bytes = await ExportEngine.buildExcelBuffer(run, DefaultCalib, calc);
  fs.writeFileSync({json.dumps(str(xlsx_out))}, bytes);
  fs.writeFileSync({json.dumps(str(js_json_out))}, JSON.stringify(calc, null, 2));
}})();
"""
        r_node = subprocess.run(["node", "-e", node_script], capture_output=True, text=True, check=False)
        if r_node.returncode != 0:
            print("Node export failed:", r_node.stderr)
            return 1

        r_py = subprocess.run(
            [
                sys.executable,
                str(PROCESS_GC_SCRIPT),
                "single",
                "--xlsx",
                str(xlsx_out),
                "--output-dir",
                str(py_out_dir),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if r_py.returncode != 0:
            print("process_gc_run.py failed:", r_py.stdout, r_py.stderr)
            return 1

        py_res = json.loads(r_py.stdout)
        assert py_res["status"] == "OK", f"Unexpected status: {py_res}"
        js_calc = json.loads(js_json_out.read_text(encoding="utf-8"))

        py_rows = py_res["summary"]["rows"]
        js_rows = js_calc["rows"]
        assert len(py_rows) == len(js_rows) == 4

        keys = [
            "f_co2_out",
            "f_co_out",
            "f_ch4_out",
            "f_meoh_out",
            "x_co2_diff_pct",
            "x_co2_sum_pct",
            "s_meoh_pct",
            "s_co_pct",
            "s_ch4_pct",
            "cb_pct",
            "n2_drift_pct",
            "meoh_sty",
        ]
        max_err = 0.0
        for jr, pr in zip(js_rows, py_rows):
            assert jr["qc_status"] == pr["qc_status"], f"QC mismatch: {jr['qc_status']} vs {pr['qc_status']}"
            for k in keys:
                err = abs(jr[k] - pr[k])
                max_err = max(max_err, err)
                assert err < 1e-6, f"Metric {k} mismatch at {jr['note']}: JS={jr[k]} vs PY={pr[k]}"

        print(f"PASS: 100% cross-compatible with process_gc_run.py (4 points, max diff = {max_err:.2e})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
