# Changelog

本文件依據 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/) 規範，記錄 `GC Live Catalysis Workbench` 所有重要版本迭代、功能新增、問題修正與驗證狀態。

## [Unreleased]

### Added
- 建立公開倉庫開發與發布規範 `AGENTS.md`，明確定義 UMD 相容、四處版本一致、檢量線不可覆寫、JSON 向後相容與去敏紅線。
- 新增 `scripts/check_release.mjs` 發布前自動檢查腳本，統一驗證四處版本號一致、公開倉庫去敏掃描與全部 Node.js 單元測試。

### Changed
- `scripts/deploy_gh_pages.ps1` 預設串接 `scripts/check_release.mjs` 作為推送前硬卡關門檻（支援 `-SkipChecks` 緊急略過）。
- `scripts/sync_to_research_hub.ps1` 新增同步 `CHANGELOG.md` 至離線靜態副本（刻意排除 `AGENTS.md` 以隔離開發規範與私有工作區）。
- 更新 `README.md` 補齊 `CHANGELOG.md` 連結與發布檢查說明。

### Planned（階段二預留）
- 本機 Python FastAPI 後端服務（對接 `docs/backend_upgrade_contract.md`），提供免選資料夾直存與 Matplotlib 600 DPI 出版級靜態圖表產出。

---

## [1.1.3] - 2026-12-27

### Added
- 頁面頂部列新增應用程式版本徽章（`#app-version-badge`），即時顯示目前載入之 PWA 版本。
- 新增 Service Worker 更新完成通知機制，確保線上版更新後能即時提示使用者。

### Changed
- Service Worker 快取升級至 `gc-live-pwa-v1.1.3`。

---

## [1.1.2] - 2026-12-27

### Changed
- Google Drive 雲端匯出（`exports/`）改為依每次實驗獨立建立子資料夾打包 `.xlsx`、16 欄 Origin CSV 與 Markdown QC 報告，提升多批次整理可讀性並維持既有 `.xlsx` 防覆寫保護。
- 更新 `docs/user_guide.md` 與 `tests/test_google_drive_sync.test.js` 對應測試案例。
- Service Worker 快取升級至 `gc-live-pwa-v1.1.2`。

---

## [1.1.1] - 2026-12-27

### Changed
- 由最新校正範本重新同步內嵌 Base64 Excel 範本（`src/assets/excelTemplateB64.js`），確保範本儲存格 `I9`（`f0_MeOH`）與校正基準 `0.15949458503511624` 完全一致。
- `scripts/sync_to_research_hub.ps1` 支援透過環境變數 `GC_LIVE_SYNC_TARGET` 或本機忽略檔 `scripts/sync_target.local.txt` 指定目標路徑，免去每次手動輸入長路徑。
- Service Worker 快取升級至 `gc-live-pwa-v1.1.1`。

---

## [1.1.0] - 2026-12-27

### Added
- 導入 Google Drive API 最小權限（`drive.file`）手動跨裝置同步功能（`src/js/googleDriveSync.js`、`src/assets/googleDriveConfig.js`），僅使用公開 Web OAuth Client ID、零 `client_secret`。
- 頂部新增手動同步工具列（登入 Google、上傳至雲端、從雲端拉取、登出），自動於個人雲端建立並追蹤 `GC_Live_Sync/`（含 `runs/`、`config/`、`exports/`，透過 `appProperties` 支援資料夾安全搬移）。
- 實作雙端衝突保護（自動另存 `_cloud_conflict` 副本，不覆蓋遺失點位）與雲端 `exports/` 既有 `.xlsx` 防覆寫檢查。
- 新增 `tests/test_google_drive_sync.test.js` 同步單元測試（Node.js 測試全數通過 12 / 12）。

### Changed
- Service Worker 快取升級至 `gc-live-pwa-v1.1.0`，並放行非同源請求以避免攔截 Google API。

---

## [1.0.1] - 2026-12-27

### Fixed
- 依修正後之校正基準更新 `CH3OH`（Back FID）校正係數（過原點因子 `f_0 = 0.15949458503511624`、`f_i = 0.1567826596840882`、`b_i = 0.0010493668100397396`）至 `src/assets/defaultCalibration.js`、`src/js/calcEngine.js` 與 `src/js/exportEngine.js`。

### Changed
- Service Worker 快取升級至 `gc-live-pwa-v1.0.1`。

---

## [1.0.0] - 2026-12-25

### Added
- 建置階段一純前端離線 PWA 工作台並部署至 GitHub Pages：
  - 定量與品管引擎（`src/js/calcEngine.js`）：進料流率、GHSV、Bypass 平均、`CH4` 空白扣除截斷、差減主轉換率 `X_CO2_diff_pct`、加總輔助轉換率 `X_CO2_sum_pct`、選擇率、`MeOH STY`、碳平衡 `CB_pct`、`A_N2_Drift_pct` 及三項即時 QC 警示。
  - 互動雙軸圖表（`src/js/chartRenderer.js`）：離線內嵌 Plotly.js，繪製產物選擇率堆疊長條＋轉換率折線雙軸圖與 MeOH STY＋碳平衡 95–105% 品管帶，支援 PNG（3x）與 SVG 匯出。
  - Agilent 6890 雙通道（Front TCD / Back FID）ChemStation 報告與 5 欄 TSV / CSV 快貼解析器（`src/js/agilentParser.js`），支援自訂與記憶 RT 滯留時間窗口。
  - 匯出與匯入引擎（`src/js/exportEngine.js`）：離線內嵌 ExcelJS，產出保留活公式之 `.xlsx`（超過 25 列自動延伸）、16 欄 Origin CSV 與 Markdown QC 報告，支援既有 `.xlsx` 唯讀匯入與 `01_RawData/GC/` 防覆寫保護。
  - 預留階段二本機 Python FastAPI 後端對接介面（`src/js/adapters/pythonApiAdapter.js`、`docs/backend_upgrade_contract.md`）。
- 通過 Node.js 單元測試與 Python 交叉相容驗證（4 點全指標最大誤差 `0.00e+00`）。
