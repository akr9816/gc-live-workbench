# 階段二升級介面契約（方案 A：本機 Python FastAPI 後端）

前端所有持久化、校正檔管理、RT 設定與匯出操作均已抽象至 `src/js/adapters/interface.js`，並預建 `src/js/adapters/pythonApiAdapter.js`。實作階段二本機 Python FastAPI 後端時，只需遵守以下 REST API 與 CORS 契約，即可於前端「設定 > 執行模式」直接無縫切換，無需修改任何 UI 或計算模組。

## 一、 CORS 與 HTTPS 跨來源設定

依據 W3C Secure Context 規格，使用者從 GitHub Pages（`https://akr9816.github.io`）開啟頁面時，瀏覽器允許向本機 `http://127.0.0.1:8765` 發出請求。FastAPI 後端須啟用 `CORSMiddleware`：

```python
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://akr9816.github.io",
        "http://127.0.0.1:8765",
        "http://localhost:8765",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)
```

## 二、 端點規格總覽

| Method | Path | 說明 | Response 範例 |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | 連線握手與版本回報 | `{"status": "OK", "version": "2.0", "message": "Ready", "workspace_root": "..."}` |
| `GET` | `/api/calibrations` | 掃描 `_GC_Calibration/*.json` | `{"calibrations": [ { "calibration_id": "2026-12-01", "locked": true, ... } ]}` |
| `POST` | `/api/calibrations` | 儲存新校正檔（禁止覆寫鎖定檔） | 回傳已儲存之校正 JSON 物件 |
| `GET` | `/api/runs` | 列出所有草稿實驗 | `{"runs": [ { "run_id": "...", "sample_name": "...", ... } ]}` |
| `GET` | `/api/runs/{run_id}` | 讀取單一實驗草稿 | 回傳完整 `run` JSON 物件 |
| `PUT` | `/api/runs/{run_id}` | 自動即時儲存實驗草稿 | 回傳更新後 `run` JSON 物件 |
| `DELETE` | `/api/runs/{run_id}` | 刪除實驗草稿 | `{"deleted": "<run_id>"}` |
| `GET` | `/api/rt-profile` | 讀取本機 `rt_profiles.json` | 回傳各物種 `{ channel, rt_min, tol_min }` |
| `PUT` | `/api/rt-profile` | 寫入本機 `rt_profiles.json` | 回傳儲存後物件 |
| `POST` | `/api/export` | 匯出 `.xlsx`、Origin CSV、Matplotlib 600 DPI PNG 與 MD 報告 | `{"destination": "workspace", "files": ["..."]}` |

## 三、 安全邊界要求

- 後端寫入 `01_RawData/GC/<Date>_<Sample>.xlsx` 前必須檢查目標檔案是否已存在；若存在則回傳 `HTTP 409 Conflict` 並附 `{"detail": "FILE_EXISTS_PROTECTED"}`，嚴禁覆寫既有原始實驗紀錄。
- 基準校正檔 `calibration_261201.json` 須強制標記 `locked: true` 並拒絕 `POST` 覆寫。
