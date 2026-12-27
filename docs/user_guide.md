# 操作手冊（GC Live Catalysis Workbench）

## 一、 實驗室現場操作流程

1. **填寫 A1 反應條件**：展開左側 `A1. 觸媒與進料條件`，輸入樣品代碼、實驗日期、觸媒重 `m_cat (mg)` 與 `H2 / CO2 / N2` 流量（sccm）。系統即時計算總流量、`H2:CO2` 與 `GHSV`。
2. **填寫 A3 室溫 Bypass 空白**：進樣 1 至 3 針室溫 Bypass 後，填入 `TCD A_N2`、`TCD A_CO2` 與 `FID A_CH4`（無甲烷背景可留空或填 `0`）。系統自動計算平均基準比值。
3. **每跑完一個溫度點即刻輸入**：
   - **手動快打**：於 `B. 新增溫度點積分面積` 輸入溫度與 5 項面積，每格按 `Enter` 自動跳至下一格，最後一格按 `Enter` 即新增並即時更新雙圖與 QC 狀態。
   - **Agilent 報告剪貼簿解析**：展開 `剪貼簿貼上 Agilent GC 報告`，直接 `Ctrl+V` 貼上 ChemStation 積分表（支援 `Signal 1: TCD` + `Signal 2: FID` 雙通道），或貼上 5 欄數值（Tab / 逗號 / 空白分隔）。
   - 首次使用不含物種名稱的報告時，於解析結果下拉選單指派各峰對應物種並維持勾選「自動記憶 RT 窗口（±0.15 min）」，下一針起即可全自動對應填入。
4. **即時 QC 判讀**：
   - `PASS`：碳平衡落於 `95–105%`、`N2` 飄移在 `±5%` 內，且差減法與加總法轉換率落差 `<= 2%`。
   - 若出現紅／黃警示徽章，頂部警示橫幅與圖 2 紅圈將即時標示異常點與排查建議。
5. **匯出實驗檔**：
   - 桌面 Chrome / Edge 可點選 `綁定本機專案資料夾`，選定目標課題根目錄後一鍵直存 `.xlsx`（`01_RawData/GC/`，防覆寫保護）、Origin CSV 與 Markdown 報告（`02_Analysis/GC_Live/`）。
   - 手機或未綁定資料夾時，點擊 `一鍵匯出實驗包` 即自動由瀏覽器下載對應檔案。

## 二、 Google Drive 跨裝置手動同步（`GC_Live_Sync`）

1. **登入授權**：點擊頁面頂部同步列的「`登入 Google`」，以加入 Google Cloud 測試白名單之個人 Gmail 完成最小權限（`drive.file`）授權。
2. **上傳至雲端**：於手機或實驗室電腦完成輸入後，點擊「`上傳至雲端`」，將所有實驗草稿（`runs/`）、自訂校正檔（`config/calibrations.json`）與 Agilent RT 窗口（`config/rt_profiles.json`）寫入您個人 Google Drive 的 `GC_Live_Sync/` 資料夾。
3. **從雲端拉取**：切換至另一台裝置開啟網頁並點「`從雲端拉取`」，即可同步所有草稿與設定；若兩台裝置皆修改了同一筆實驗，系統會自動另存 `_cloud_conflict` 副本，絕不覆蓋遺失點位。
4. **雲端匯出成品**：點擊底部「`匯出至 Google Drive (exports)`」，系統會自動於 `GC_Live_Sync/exports/<日期>_<樣品名>/` 建立專屬子資料夾，將保留活公式的 `.xlsx`（防覆寫保護）、16 欄 Origin CSV 與 Markdown 報告整組打包上傳，電腦端 Google Drive 桌面版會自動同步為本機實體資料夾。

## 三、 手機安裝為離線 PWA

- **iOS Safari**：開啟 GitHub Pages 網址 -> 點擊底部「分享」->「加入主畫面」。
- **Android Chrome / Desktop Edge & Chrome**：開啟網址後點擊頂部列「安裝 App」按鈕或瀏覽器網址列右側安裝圖示。
