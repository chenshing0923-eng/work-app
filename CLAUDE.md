# 工作整理區（work-app）— 給 Claude 的說明

使用者：Rowan（瀚軒客服工程師），用繁體中文溝通；希望 Claude 能做的直接做，只告訴他非他不可的步驟。

## 架構
- `index.html`：工作整理區 App（GitHub Pages：https://chenshing0923-eng.github.io/work-app/）
- `money.html`：快速記帳頁；`go.html`、`sw.js`、`gear/` 等
- `apps-script/Code.gs`、`apps-script/App.html`：Google Apps Script 後台（資料在 Google 試算表，ID 在 `CONFIG`）
- LINE 官方帳號「專屬祕書」由後台推播／回覆

## 後台自動更新（改 Code.gs 或 App.html 一定要做）
- 後台會從 GitHub 拿 `apps-script/Code.gs`、`App.html` 自動換新並部署（`autoUpdate`）。
- **每次改這兩個檔案，都要重算 `apps-script/VERSION`**：
  `sha256(Code.gs 內容 + "\n" + App.html 內容)` 的前 12 個 hex，後面加換行。
  ```
  python3 -c "import hashlib;c=open('apps-script/Code.gs',encoding='utf-8').read();a=open('apps-script/App.html',encoding='utf-8').read();print(hashlib.sha256((c+'\n'+a).encode()).hexdigest()[:12])" > apps-script/VERSION
  ```
- 直接推到 `main`（GitHub Pages 從 main 發布）。App 打開時（每 10 分鐘最多一次）會叫後台更新；
  急的話請使用者在 Apps Script 執行 `testAutoUpdate`，或在 LINE 傳「版本」確認版本號。
- 自動更新只會換掉含 `doGet` 的那個 .gs 和 `App.html`，**其他 .gs 檔（例如 信件.gs、選單圖片.gs）會保留**。

## 公司信箱 AI 祕書（2026/12/8 上線）
- Make（情境「公司信箱 AI 祕書」）每天 9～23 點每 2 小時讀公司信箱（IMAP）→ Gemini 整理成 JSON →
  POST 到後台 `?api=mail&key=…`。
- `Code.gs` 的 `doPost` 裡 `api === 'mail'` 那段**一定要保留**。
- 處理程式 `mailPost` 在 Apps Script 的「信件.gs」，**不放 GitHub**（裡面有 Make 用的金鑰，這個 repo 是公開的）。
  它會：需要 Rowan 處理的信 → `TS.insert` 建事項；有 🔴／🟡 才推 LINE。

## 限制
- repo 是公開的：不要放任何金鑰、密碼、token。
- LINE 免費推播每月 200 則（早安卡、晚安卡、股票卡、錯誤通知、信件整理共用）。加新的定時推播前先算總量。
- Apps Script 免費帳號：觸發器每天總共約 90 分鐘執行時間；版本數上限 200（`autoUpdate` 在 185 時會提醒）。
