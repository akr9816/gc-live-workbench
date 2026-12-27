# AGENTS.md（GC Live Catalysis Workbench 開發與發布規範）

本文件定義 `gc-live-workbench` 公開倉庫之架構邊界、版本治理、資料相容與發布前檢查規範，供開發人員與 AI Agent 於修改程式碼時強制遵循。

## 一、 專案架構與執行相容約束

1. **三環境相容（UMD 模組規範）**：`src/js/` 與 `src/assets/` 內所有模組必須維持 UMD 封裝，確保同時相容以下三種執行模式：
   * 直接雙擊 `src/index.html`（`file://` 協定，無伺服器）。
   * GitHub Pages / 本機靜態伺服器之離線 PWA（HTTPS / HTTP + Service Worker）。
   * Node.js 自動化測試（`node --test tests/*.test.js`）。
2. **離線零外部相依**：繪圖（`src/vendor/plotly-basic.min.js`）與 Excel 匯出（`src/vendor/exceljs.min.js`）必須維持離線內嵌；除選配 Google Identity Services 登入外，核心計算、繪圖與匯出不可依賴外部 CDN。
3. **階段二升級契約**：修改資料結構或儲存層時，必須維持 `src/js/adapters/interface.js` 與 `docs/backend_upgrade_contract.md` 所定義之 `AdapterContract` 相容性。

## 二、 版本號與 `CHANGELOG.md` 強制更新規範

1. **四處版本號一致原則**：凡涉及 `src/` 執行檔異動，下列四處版本號必須完全一致（採語意化版本 `X.Y.Z`）：
   * `src/sw.js`：`CACHE_NAME = "gc-live-pwa-vX.Y.Z"`
   * `src/index.html`：`#app-version-badge` 顯示文字 `vX.Y.Z`
   * `src/js/app.js`：`APP_VERSION = "vX.Y.Z"`
   * `CHANGELOG.md`：最上方正式版本標頭 `## [X.Y.Z] - YYYY-MM-DD`
2. **升版分流規則**：
   * 異動涵蓋 `src/` 程式碼、校正係數、內嵌範本或樣式：必須遞增版本號、同步更新上述四處，並於 `CHANGELOG.md` 建立對應版本區塊。
   * 僅異動 `docs/`、`tests/`、`scripts/` 或開發文件：記錄於 `CHANGELOG.md` 頂部之 `## [Unreleased]`，不強制觸發 `src/sw.js` 快取升版。
3. **變更日誌格式**：遵循 Keep a Changelog 格式，依 `Added`、`Changed`、`Fixed`、`Security` 分類條列變更重點與必要之驗證摘要，嚴禁遺漏 `src/` 更新內容。

## 三、 科學計算、檢量線與資料向後相容原則

1. **定量公式與品管門檻**：所有核心公式（差減法主轉換率 `X_CO2_diff_pct`、加總法 `X_CO2_sum_pct`、選擇率、`MeOH STY`、碳平衡 `95–105%`、`N2` 飄移 `±5%`）必須與後端驗證腳本保持 100% 數值一致。
2. **歷史檢量線不可覆寫**：
   * 內建基準校正檔（如 `2026-12-01`）維持唯讀鎖定。
   * 未來重新建立新檢量線時，必須新增新的 `calibration_id`（例如 `YYYY-MM-DD`）並保留歷史基準為唯讀，確保過往實驗紀錄重新開啟時仍可精確重現原始數據。
3. **JSON 草稿向後相容**：
   * `runs/*.json`、`config/calibrations.json` 與 `config/rt_profiles.json` 之結構演進，只允許**新增可選欄位並提供安全預設值**；禁止直接刪除或更改既有欄位語意，避免舊草稿自本機或 Google Drive 載入時發生解析失敗。
4. **防覆寫護欄**：`01_RawData/GC/` 本機直存與 Google Drive `exports/` 匯出皆必須維持既有 `.xlsx` 防覆寫檢查。

## 四、 公開倉庫去敏紅線

本倉庫為公開 GitHub 專案，所有納入 Git 追蹤之檔案**嚴禁包含**下列資訊：

1. 任何私密金鑰或 OAuth `client_secret`（僅允許公開之 Web OAuth Client ID）。
2. 本機實體目錄路徑、同步磁碟本機掛載路徑或個人帳號／電子郵件。
3. 未公開實驗數據、特定實驗室課題代號或未經去敏之範本路徑。
4. 本機專屬設定檔（如 `scripts/sync_target.local.txt`）一律透過 `.gitignore` 排除，不可提交。

## 五、 發布前標準作業流程（Release Checklist）

每次完成開發並準備發布時，必須依序完成以下步驟：

1. 若更新基準校正檔或 Excel 範本，先執行 `node scripts/sync_assets.mjs <calibration_dir>` 重新產生去敏內嵌資產。
2. 依第二節規則同步四處版本號並補齊 `CHANGELOG.md`。
3. 執行自動化發布前檢查（驗證四處版本一致、去敏掃描 0 外洩、單元測試全數通過）：
   ```powershell
   node scripts/check_release.mjs
   ```
4. 若涉及定量公式或 Excel 匯出改動，額外執行 Python 交叉相容測試（`tests/verify_cross_compat.py`）確認最大誤差為 `0.00e+00`。
5. 提交並推送至 `main` 分支，再執行 `scripts/deploy_gh_pages.ps1` 部署至 GitHub Pages（腳本預設會再次強制執行 `check_release.mjs`）。
6. 執行 `scripts/sync_to_research_hub.ps1` 同步無 `.git` 離線靜態副本；若本次變更影響專案架構、待辦狀態或維護流程，同步更新對應之本機私有專案清單。
