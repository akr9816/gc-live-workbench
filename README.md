# GC Live Catalysis Workbench（PWA）

專為 CO2 熱催化加氫製甲醇實驗設計的即時 GC 定量分析與繪圖工作台（階段一：零安裝離線 PWA；架構已完整預留階段二本機 Python FastAPI 後端升級介面）。

## 一、 專案目的與核心功能

1. **單溫度點即時計算與出圖**：於實驗台每完成一個溫度點之 GC 進樣，輸入 5 項峰面積（`TCD A_N2`、`TCD A_CO2`、`TCD A_CO`、`FID A_CH4`、`FID A_MeOH`）即刻算出流率、主轉換率（差減法 `X_CO2_diff`）、輔助轉換率（加總法 `X_CO2_sum`）、產物選擇率（`S_MeOH`、`S_CO`、`S_CH4`）、`MeOH STY`、碳平衡 `CB (%)` 與 `N2` 內標飄移。
2. **雙軸堆疊長條與品管監控雙圖**：
   - **圖 1**：左軸 `0–100%` 產物選擇率堆疊長條圖（`S_MeOH` + `S_CO` + `S_CH4`）＋右軸 `X_CO2_diff (%)` 折線圖（可切換疊加 `X_CO2_sum`）。
   - **圖 2**：左軸 `MeOH STY (mg/g_cat/h)`＋右軸 `Carbon Balance (%)`（附 `95–105%` 品管合格帶與超標紅框警示）。
   - 支援橫軸切換 `Temp (°C)`、`TOS (min)`、`進樣序號`，並提供高解析 PNG（3×）與向量 SVG 一鍵下載。
3. **Agilent GC 積分報告剪貼簿自動解析**：支援貼上 Agilent ChemStation / OpenLAB 雙通道文字報告（`TCD` / `FID`）、命名峰清單與 5 欄數值快貼，並可自訂及記憶各物種 RT 滯留時間窗口。
4. **多組校正檔管理**：內建唯讀鎖定之基準校正因子（`2026-12-01`），支援複製建立、新增、匯入與匯出 `.json` 校正檔。
5. **100% 相容既有工作流匯出與安全防護**：
   - 純前端透過離線內嵌 `ExcelJS` 產出保留完整活公式與格式之 `GC_Run_Template_Lite.xlsx`，同步支援 Origin 16 欄 CSV 與 Markdown QC 報告。
   - 桌面 Chrome / Edge 可透過 File System Access API 綁定本機專案資料夾直存，於 `01_RawData/GC/` 強制防覆寫保護；手機瀏覽器自動降級為標準下載。
   - 支援選配 Google Drive API 最小權限（`drive.file`）手動跨裝置同步至個人雲端 `GC_Live_Sync/`（含 `runs/`、`config/`、`exports/`、雙端 `_cloud_conflict` 衝突副本與雲端 `.xlsx` 防覆寫保護）；未登入時所有資料僅存於瀏覽器本機。

---

## 二、 專案目錄結構

```text
gc_live_pwa/
├── README.md                              # 專案說明、啟動與測試方式
├── CHANGELOG.md                           # 語意化版本迭代紀錄
├── AGENTS.md                              # 開發與發布檢查規範（去敏公開版）
├── start_pwa_server.bat                   # Windows 一鍵本機靜態伺服器（零安裝）
├── scripts/check_release.mjs              # 發布前檢查（4 處版本一致、去敏掃描、單元測試）
├── scripts/deploy_gh_pages.ps1            # GitHub Pages 一鍵發布腳本（內含發布前檢查卡關）
├── src/                                   # 靜態 PWA 原始碼與離線內嵌套件
│   ├── index.html
│   ├── manifest.json
│   ├── sw.js
│   ├── styles/main.css
│   ├── vendor/                            # 離線 Plotly.js 與 ExcelJS
│   ├── assets/                            # 去敏預設校正檔、Excel 範本 Base64 與 Google OAuth 公開 Client ID
│   └── js/
│       ├── calcEngine.js
│       ├── agilentParser.js
│       ├── exportEngine.js
│       ├── chartRenderer.js
│       ├── googleDriveSync.js             # 最小權限 Google Drive 手動雙向同步與雲端匯出
│       ├── adapters/                      # Phase 1 BrowserLocalAdapter & Phase 2 PythonApiAdapter
│       └── app.js
├── scripts/                               # 靜態伺服器與同步維護腳本
├── docs/                                  # 操作手冊與階段二後端 REST API 契約
└── tests/                                 # Node.js 單元測試與 Python 交叉相容驗證
```

---

## 三、 安裝與執行方式

### 方式 1：GitHub Pages 線上版（推薦，手機／電腦免安裝並可加入主畫面離線使用）

直接於 Chrome、Edge 或 iOS Safari 開啟部署完成之 GitHub Pages 網址：

`https://akr9816.github.io/gc-live-workbench/`

初次開啟後 Service Worker 會自動快取所有程式與繪圖套件，後續即使實驗室斷網仍可離線完整操作。

### 方式 2：本機直接雙擊離線開啟（零伺服器）

於檔案總管雙擊 `src\index.html` 即可在瀏覽器離線執行計算、繪圖、剪貼簿解析與 Excel/CSV 匯出。

### 方式 3：本機靜態伺服器（啟用區域網路手機連線與本機 PWA 安裝）

雙擊 `start_pwa_server.bat`（需已安裝 Node.js，不需 `npm install`），自動於 `http://127.0.0.1:8765/` 開啟瀏覽器，並於終端顯示同 Wi-Fi 區網 IP 供手機連入。

---

## 四、 自動化測試與發布前檢查

```powershell
# 執行 Node.js 單元與匯出測試（Node 18+ 內建 test runner，免安裝套件）
node --test tests/*.test.js

# 執行完整發布前檢查（版本一致核對 + 去敏掃描 + 單元測試）
node scripts/check_release.mjs
```

版本迭代歷史請參閱 [CHANGELOG.md](./CHANGELOG.md)；開發與發布規範請參閱 [AGENTS.md](./AGENTS.md)；詳細操作指南請參閱 [docs/user_guide.md](./docs/user_guide.md)；階段二 Python FastAPI 後端升級介面契約請參閱 [docs/backend_upgrade_contract.md](./docs/backend_upgrade_contract.md)。
