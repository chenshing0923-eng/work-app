# 工作整理區（work-app）— 給 Claude 的說明

使用者：Rowan（瀚軒客服工程師），用繁體中文溝通；希望 Claude 能做的直接做，只告訴他非他不可的步驟。

## 架構
- `index.html`：工作整理區 App（GitHub Pages：https://chenshing0923-eng.github.io/work-app/）
- `money.html`：快速記帳頁；`go.html`、`sw.js`、`gear/` 等
- `apps-script/Code.gs`、`apps-script/App.html`：Google Apps Script 後台（資料在 Google 試算表，ID 在 `CONFIG`）
- LINE 官方帳號「專屬祕書」由後台推播／回覆

## 發版
- 改了 App（index.html 等前端）：`sw.js` 的 `CACHE = 'work-app-vN'` 和 `index.html` 的 `APPV='vN'` 都要 +1（兩個要一樣）。
- 改了 `apps-script/Code.gs` 或 `App.html`：重算 `apps-script/VERSION`（見下）。

## 後台自動更新（改 Code.gs 或 App.html 一定要做）
- 後台會從 GitHub 拿 `apps-script/Code.gs`、`App.html` 自動換新並部署（`autoUpdate`）。
- **每次改這兩個檔案，都要重算 `apps-script/VERSION`**：
  `sha256(Code.gs 內容 + "\n" + App.html 內容)` 的前 12 個 hex，後面加換行。
  ```
  python3 -c "import hashlib;c=open('apps-script/Code.gs',encoding='utf-8').read();a=open('apps-script/App.html',encoding='utf-8').read();print(hashlib.sha256((c+'\n'+a).encode()).hexdigest()[:12])" > apps-script/VERSION
  ```
- 直接推到 `main`（GitHub Pages 從 main 發布）。App 打開時（每 10 分鐘最多一次）會叫後台更新；
  **Claude 自己觸發更新**：推完、GitHub Pages 的 `apps-script/VERSION` 變新之後，`curl -sL "<WEBAPP_URL>?api=upd"`（不用金鑰；`updated:1`＝換好了，`same:1`＝已是最新，`wait:1`＝GitHub 還沒更新完，等一下再叫）。
  WEBAPP_URL 在 `Code.gs` 的 `CONFIG`。連線環境「work-app」允許 script.google.com／script.googleusercontent.com／github.io。
  不用再請使用者執行 `testAutoUpdate`（只有這條路壞掉時才請他）。
- 自動更新只會換掉含 `doGet` 的那個 .gs 和 `App.html`，**其他 .gs 檔（例如 信件.gs、選單圖片.gs）會保留**。

## 公司信箱 AI 祕書（2026/12/8 上線）
- ⚠️ 2026/12/9 13:00 起 Make 連 mail.hpc.com.tw（IMAP）一直逾時（Outlook POP 正常 → 疑似只擋國外 IP），12/11 主情境 7359455 被 Make 自動停用、7361638 也關了。融不想問 IT，沒有網頁信箱、出門時電腦不開。12/14 排了一次重測；恢復時要放溫和（少跑幾次、少抓幾封），不要再整批讀舊信。
- Make（情境「公司信箱 AI 祕書」）每天 9～23 點每 2 小時讀公司信箱（IMAP）→ Gemini 整理成 JSON →
  POST 到後台 `?api=mail&key=…`。
- `Code.gs` 的 `doPost` 裡 `api === 'mail'` 那段**一定要保留**。
- 「信件.gs」（Apps Script，**不放 GitHub**）只需要留 `const MAIL_KEY`；處理程式是 `Code.gs` 的 `mailHandle`（會自動更新）。
  `doPost` 有 MAIL_KEY 就走 `mailHandle`，沒有才退回舊的 `mailPost`。
  - 收件匣：Gemini 的 JSON 有 customer／model／sn → `mailWhere` 對機台清單 → 事項直接掛到機台（K 欄）＋廠區（I 欄）。
  - Rowan 用**電腦版 Outlook（POP）**回信，寄出的信**不會**在伺服器的寄件備份。做法：Outlook 規則「寄出都副本給自己」
    → 副本進收件匣 → Gemini 放進 `sent` 陣列（不推 LINE、不建事項）→ `mailSentApply` 用主旨對信件事項，寫「已回信」＋球改「對方」。
  - 聯絡人記憶：試算表「聯絡人記憶」分頁（信箱｜名字｜公司｜職位｜常談的事｜常問的問題｜相關機台｜來信數｜最近一次｜備註）。
    Make 問 Gemini 前先 GET `?api=mailctx&key=` 拿重點；Gemini 回 `contacts` → `contactLearn` 累積。
  - Make 情境 7361638 現在是「補跑信件祕書」（on-demand，輸入 folder／since／before／max／after）：主情境失敗、信被跳過時，用日期把那幾天的信重跑一次（同一套 Gemini 規則）。
    （試算表「信件庫」分頁＋`ARCH\n…` 路由還在，只是現在沒有情境在送。）
  - ⚠️ Make HTTP 模組 GET 且 followRedirect:true 時一定要有 `followAllRedirects: false`，不然執行時報「Validation failed for 1 parameter」。
    mailctx 用 `&fmt=json` ＋ parseResponse，Gemini 用 `{{5.data.ctx}}`；Gemini 3.6+ 不要設 temperature。
    注意：Make 免費傳輸量每月約 500MB，一週信約 50MB（含附件），盡量用 Outlook 匯出的 CSV 代替。
- Gemini JSON 另有 `items`（每封信 level high/mid/low）→ `mailCard` 推 LINE Flex 卡片（🔴／🟡／⚪ 三段；測試期連 ⚪ 也推，`mailQuotaLow` 額度快不夠時只推 🔴）。
  tasks 的 `reply`／`reply_zh` 存進備註「✏️ …」「💬 中譯：…」（換行存成 ` ⏎ `）→ App 信件卡片顯示「建議回覆＋📋 複製」（融在電腦 Outlook 回信）。
- 等太久的事項：App「✉️ 催問信」照寄件人＋主旨寫好中／英文（`nudgeText`，不用 AI），複製後按「寄了」。
- 晚安卡（23:30，App 打開時 `ensureEveTrigger` 自動換排程）第一張是「明天要做的事」（`tomorrowBubble`：急件、明天排的、信件未處理、換我、等太久）；融習慣睡前看明天，早安卡只留天氣＋英文＋一行數字。
- 💤 擱置（事項 J 欄＝「擱置」，B 欄＝回顧日）：球交給客戶、要等很久、不一定有下文但不想結案。`listOpenTasks()` 不含擱置（所有提醒、等太久、晚安卡都看不到）；`listParked()` 另外列。
  snap 有 `parked` 陣列；App 總覽底下「💤 擱置到期」（問一下／再擱 1 個月／結案）＋「擱置中 N 件」；事項按鈕「💤 擱置」選 1～3 個月。
  新信 `parkedMatch`（同客戶＋主旨相似度，或同一台機台）對到擱置的事 → 不新建事項，寫進那件備註並拿回來（球＝我）。晚安卡有「💤 擱置到期」段。
- 🏠 App（v120 起）：🏠首頁／💼工作／💰記帳／🏙️城市（手機底部列 4 個；電腦側欄分「工作」「記帳・生活」，董事會在側欄底部，手機在首頁底部）。暖色主題（米色底、奶油白卡片、淺色標頭，CSS 在 `</style>` 前「暖色主題」段）。
  **一個功能只放一個地方**（融的要求）：每天要填的在首頁，事項處理在工作頁，週期性的在工作頁「週報・報帳」格。新功能加之前先確認沒有重複入口。
  首頁 `homeHtml`：工作區＝換我處理／等待中／今天去哪／新增事項（只顯示數字，點了到工作頁）；記帳區＝今天／本月＋三餐列 `mealsRow`（只在首頁）＋ `moneyTips`。
  💼 工作頁 `workPage`＝看板（v122，融選的）：① 📍今天去哪（`U.hx='dest'` 展開 `todayBar(false)`）② ＋新增事項（廠商／機台／問題＝`openNew`）＋「今天新增」③ 👆換我處理（急件、球在我或沒設、新信、好像做完了、擱置到期）④ ⏳等待中（球＝對方，等太久標黃、催問信只在電腦版顯示）；③④ 依客戶分組（`wkData`/`wkCard`/`wkGroups`），上面客戶篩選列 `U.cf`。手機 ③④ 用切換（`U.wcol`）。右上小鈕：🔍搜尋、🌳全部事項（樹狀圖・依日期・日曆）、🗓️週報・報帳（電腦）。
  融**不需要**看「今天做了什麼」，也不想手動記工作紀錄：工作頁不再有「今天做了」，「記一下」quickBox 也沒入口了。工作紀錄分頁（Log）保留，結案時後台自動寫，週報和城市會用到。
  🗓️ 週報・報帳：週報 → claude.ai 週報對話 `WR_CHAT`；BPM 油資／代墊・其他 → `BPM` 兩個 claude.ai 對話（Claude in Chrome 看著公司 BPM 網頁填，這個雲端環境碰不到）。按過記 localStorage `wa_tl`（`tlMark`/`tlDone`），`toolsDue`：週報週五～日、BPM 12～25 號沒開過才亮。App 內 `openWr`/`wrBuild` 沒有入口了（融不在 App 看週報）。
  💰 記帳頁上方「記一筆／分析」切換；`meals()`：早餐 11 點後、晚餐 20 點後沒記才標，午餐不標。
- 晚安卡記帳列顯示三餐 ✓/○；早餐、晚餐沒記 → quick reply 常吃金額（近 45 天中位數／偏高）postback `mq|項目|金額|日期`，「今天就這樣」= `mq|ok`；記了附「刪掉」。
- 事項總覽三段：👆 待你按（今天去哪→按了才寫油資、新信回覆、好像做完了 `looksDone`、該催、擱置到期；每張卡一句話＋最多三鈕）→ 📋 今天要做（急件＋今天排＋換我）→ ⏳ 等別人（收起來）。
  事項詳細頁：球在我／對方／急件一排，五個動作，其他（機台、廠區、合併、刪除）收在「⋯ 更多」。
- LINE 講一句話就辦好（`lineMoney`／`lineWork`／`lineDoPostback`）：「午餐 120」直接記帳（附刪掉）；「菱生 Z軸換好了」或講機台編號 → 找最像的事項 → quick reply 按「結案／記進度／不是這件／新增」才寫（postback，cache 6 小時）。
- 🧠 關於我：試算表「關於我」分頁；LINE「記住：…」新增、「關於我」查看；`contactBrief`（mailctx）會帶給 Gemini。
- 晚安卡：報帳前（12～25 號）列油資發票缺口＋代墊（`fuelSummary`）；週五多一顆「週報整理好了」按鈕（`appUrl('wr')` → App 開週報）。
- LINE carousel 卡片大小要一樣：`lineApi` 會自動統一（之前混 mega/kilo 會整張被擋）。
- 🧚 靈兒頭像：`ling.svg`（原稿）、`ling.jpg`、`ling-face.jpg/png`。App 首頁最上面「靈兒說」（`lingSay`：頭像＋一句話）；LINE 每則訊息由 `lineApi` 加 `sender`（名字靈兒＋頭像），LINE 不收時自動拿掉重送。
- 💰 記帳同步（v121）：記帳寫入（App／快速記帳 money.html／LINE）後 `snapMoneyNow()` 只重算記帳那塊換進快取（`s.mat`），`dsnap_mw` 標「只有記帳寫入、已換好」→ 讀的時候不整份重算；其他部分照舊 5 分鐘排程。LINE 記帳要呼叫 `moneyWrote()`。App 端 `SYNC.wtn`＝最後一次非記帳寫入時間。Scriptable 小工具的更新頻率是 iOS 決定的（約 15 分鐘以上），後台改不了。
- `?api=quota` 回 LINE 推播用量（只有數字）。
- App：信件事項還沒點開過就標 NEW（`isNew`，localStorage `wa_seen`，每台裝置各自記）。
- Make 免費方案每月 1000 次操作、最多 2 個情境（現在 2 個都用了）。

## 限制
- repo 是公開的：不要放任何金鑰、密碼、token。
- LINE 免費推播每月 200 則（早安卡、晚安卡、股票卡、錯誤通知、信件整理共用）。加新的定時推播前先算總量。
- Apps Script 免費帳號：觸發器每天總共約 90 分鐘執行時間；版本數上限 200（`autoUpdate` 在 185 時會提醒）。

## 🌏 每日主題（v127）
- `theme.js`（GitHub Pages）是 App／快速記帳 money.html／Scriptable 共用的主題：10 個地方（台灣合歡山、京都櫻花、冰島極光、瑞士少女峰、聖托里尼、普羅旺斯、紐西蘭、撒哈拉、加拿大楓葉、峇里島梯田）依日期每天輪一個；依時間換 早晨 5–9／白天 9–16／傍晚 16–19／晚上 19–5。`THEME.now(date)`、`THEME.svg(info)`。不用排程，三邊用同一份算法自然同步。
- App：`#scene` 固定背景＋`paintScene()`（render 時、每 5 分鐘檢查換時段）；卡片一律半透明毛玻璃（v127 CSS 段）。晚上直接寫在背景上的字（標題、客戶分組）變白。
- 靈兒新圖：`ling2.jpg`（全身，融自創）、`ling2-face3.jpg`（頭像 `LING_IMG`，臉置中）；首頁 `lingHero()` 上半身＋漂浮、蓮花發光、光點動畫。
- 分類格子 `catTiles(desk)`：工作（藍）／記帳（綠）／城市（紫）。電腦側欄＝首頁鈕＋三格＋董事會＋今日主題卡；工作格下面有快捷狀態（今天去哪／急件／等太久）和第二階（週報、油資報帳、代墊報帳＝原「週報・報帳」，工作頁不再另外放）。
- **記帳只列今天記了哪些，不寫「還沒記」**（融不一定每天花錢）：側欄／首頁記帳格、記帳頁、money.html 都拿掉「還沒記」提醒（城市遊戲本身的台詞沒動）。
- Scriptable 小工具：`scriptable/融的小秘書-記帳.js`（融貼到 Scriptable；第一次執行時貼 App ⚙️ 連線設定那整條連結（含 k=），存 iPhone 鑰匙圈；連不上會再問一次）。
- 工作頁客戶篩選列右邊「🌳 樹狀圖」是藍色大按鈕。
- v128：融要「一頁看完、太多再往下」＋格子要有質感：卡片一律 .9 不透明白（晚上 .94，不要灰灰的）；電腦首頁不重複放工作／記帳／城市格子（側欄已有），只放靈兒＋今天去哪＋新增＋今日主題＋記帳建議（收起來，點了才展開）；手機首頁縮小靈兒與間距。注意 class 不要撞到舊的（`.dn` 是舊的甜甜圈圖）。
- v129：側欄週報／油資報帳／代墊報帳做成按鍵（`.ckm`，下排小字是狀態）；週報該做時右邊另一顆「✓ 完成」（`.ckd`）＝標記這週打完；沒急件時不顯示任何「都在掌握中」之類的字。頭像換正 `ling2-face2.jpg`。

- v130：首頁＝數據（`statWork` 工作件數／本週結案／近 7 天／各客戶；`statMoneyTot` 本月總花費＝固定 vs 生活＋近 7 天；`statMoneyCat` 花在哪＝**不含固定**）。分類格子標題只是標題，進去用 `.cgo`「進入工作頁／進入記帳頁」；首頁鈕 `.nhm.hm` 橘色圖示。週報／報帳「打開不算做完」，只有按 ✓ 完成（`.ckd`，週報週五～日、報帳 12～25 號出現）才記 `wa_tl`；報帳不寫日期、週報寫「每週五」。工作頁上面兩格改用 `destBox(on)`／`addBox(on)`（不再是灰色 📍）；換我處理／等待中標題用 `BALL_IC` 會動的圖示。樹狀圖底透明、詳細頁毛玻璃。後台 `catSum` 改成不含固定（`isFixedSpend`，另有 `catAll`、`fixOut`），Scriptable／LINE 本月卡跟著變。
- v131：工作頁卡片（`wkCard`）不再有客戶分組標題，改成標題前面的廠商小標籤 `.wcu`（客戶色）；「等 N 天」（5 天琥珀、10 天紅）、日期（今天藍、逾期紅）放卡片右邊 `.wkrs`。
- v132：同一個廠商用一個框（`.wkbox`，半透明＋左邊客戶色）框起來，廠商標籤只在框的左上寫一次（框內卡片隱藏 `.wcu`）。
- v133：側欄記帳格（融選的）多兩顆按鍵：「本月生活花費」＝`monStats().vtot`（不含固定）→ 分析頁；「股票今日」＝持股 q×(p−y) 合計，漲紅▲跌綠▼（台股習慣）→ 資產頁。
- v134：晚上主題的白字（`.lbl` 等）在視窗／詳細頁／卡片裡改回深灰；晚上詳細頁 .9 白。進度歷程每行「✏️ 改」（`histEdit`/`histSave`）→ 後台 `histedit`：hist 每行帶 `o`（`N`＝待辦履歷 H 欄備註那一行原文，換掉文字、日期不動；`L`＝連到的工作紀錄 C 欄內容）。
- v135：週報／報帳「✓ 完成」改存後台（`act:tl` → Script Property `TOOLS_DONE`，snapshot `tl`；`tlFin` 可復原），每台裝置同步。修掉舊 bug：`tlMark` 以前用 `lsSet(JSON.stringify())` 存成兩層字串，讀回來永遠是「沒做」（`tlLocal` 會解開舊格式）。進度歷程沒有 `o` 的舊資料也能改（`hO`：N＝備註行、W＝工作紀錄用開頭比對）。側欄「進入工作頁／記帳頁」白底彩字＋圓形箭頭，跟彩色標題分開。
- v136：📥 貼上 Claude 紀錄（首頁 `.nimpb` → `impOpen`/`impParse`/`impRun`）：融用 Claude Duet 看截圖整理成「APP匯入」JSON（格式見 `claude-duet-提示.md`：money／stock_buy／stock_sell（net＝實收，App 用持股成本算損益）／task_new／task_update（find 關鍵字，App 找最像的 3 件讓他選，或新增／跳過）），App 先預覽勾選、確認才送現有的 act。
- v137：Claude 直接送件：`?api=inbox&ik=…&d=<JSON>`（GET 或 POST）→ 記帳本分頁「Claude待確認」（`inboxPut`）。送件金鑰 `INBOX_KEY`（Script Property，第一次自動產生，snapshot `ikey`）跟 App 金鑰分開，只能放進待確認。snapshot `inbox` → 首頁「📥 Claude 送來 N 筆」→ 同一套預覽（`impInbox`），寫進去後 `inbox_done` 標已處理（沒勾的＝略過）。送件連結在匯入面板「🔗 複製給 Claude 的送件連結」。
- v138：送件連結／待確認不等快照：`?page=api&inbox=1&k=` 回 `ikey`＋`inbox`（`inboxFetch`：開 App 4 秒後、回首頁、每 5 分鐘、按複製時）。
- v139：Claude Duet 不能連網址送件 → 用貼上匯入碼（提示檔已改成只給匯入碼；送件 API 還在）。匯入的股票買賣在 App 先改持股／現金（跟手動買賣同一套），不用等後台重算；沒有 price 用（扣款−手續費）÷股數。
- v140：Claude Duet 用 **Google Sheets 連接器**直接寫「Claude 收件匣」（獨立試算表，`inboxBook` 第一次自動建、ID 存 `INBOX_BOOK`；分頁「待確認」A 時間｜B JSON 陣列｜C 狀態）。App `?page=api&inbox=1` 回 `url`，匯入面板「📄 複製 Claude 收件匣網址」。一列可以多筆（同 row），看不懂的列成 bad 讓融丟掉。
- v141：`inboxBook` 建檔加鎖（v140 同時幾個請求各建了一份，融的雲端硬碟多了 3 份收件匣）；快照不再觸發建檔。匯入面板多「打開收件匣 ↗」。
- v142：收件匣改成工作紀錄試算表（SPREADSHEET_ID，瀚軒-工作紀錄）的「Claude待確認」分頁（融指定），不再另建檔；`INBOX_BOOK` 不用了。
- v143：記帳分頁一打開＝📊 花費（monTop：今天花費／本月生活花費／股票今日漲跌，不露總資產與股票總額）；分頁順序 花費｜資產｜記一筆。go('rec')=花費數據、go('add')=記一筆表單、go('asset')=資產。impRun 先關面板＋busy 防連按、每筆 try/catch（失敗的列出來，其他照寫）、賣股寫入時重找持股。
- v144：夜間主題卡片內 .lbl 一律深灰（加 .mcard/.k/.mtk 等）；.anav 月份改白底膠囊；wb 徽章白底。花費頁「每天花多少」點日期（U.aday）顯示那天明細。收尾卡「之前的工作」＝上班日沒工作紀錄或油資目的地空白（逐日寫原因，跟三餐無關）；三餐提醒只在缺 2 餐以上才出現。
- 後台（v164）：融不寫「每天做了什麼」。那天的工作紀錄＝新增事項＋事項進度更新（待辦履歷 F 完成／G 建立時間、H 備註裡「M/D …」行）＋Log。workActiveDays() 統一判斷；收尾卡「今天的事項」、「之前的上班日」都用它。
- v145：花費頁日明細可改／刪（dayEdit＝moneydel 舊＋money 新、dayDel；U.aedit）。側欄週報／油資／代墊改一行三格（.ktl/.kt），下方膠囊：按完成→tlFin，✓完成了→tlUndo（確認後 act tl undo）。舊 kb 已刪。
- v146：花費頁加「📌 本月固定」（fixBills/fixCard：近 2 個月固定項目＋金額，這個月記到就 ✓；到期日 FIX_DUE 停車月租 20、房租 25、Claude 27，其他 1 號）。anaPage 全改成只算生活花費（lr）：KPI 生活花費／跟上個月同期比、月曆、三餐統計、各類別跟上個月同期比、大筆支出 ≥500、花最多項目、趨勢都不含固定；日明細仍列固定（標「固定」）。
- v147：城市分頁加 🍱常客店（PAT 項目→店，照真的記帳累積 PLV 攤車→旗艦；patBuy 裝修 5 級，全城 +店等級% 每級，上限 150%）、🏗️大工程（MEGA 4 個×5 期，每期 +1%、落成 +5%）、🎁收藏圖鑑（COL 4 套×8，colDraw 抽，一件 +0.2%、集滿 +3%、重複退 30%）。價格＝cBaseRate()×小時數（城市越大越貴）；花掉的記在 s.pinv 算進身價。加成接在 cBonus 尾巴。
- v148：薪水 SALARY=49773（App 常數）。monBudget＝薪水−本月固定清單合計−本月生活花費，÷ 剩幾天（含今天）＝每天還能花；monTop 第二格「本月還能花」、首頁本月總花費旁也顯示。本月固定改放下面那排（跟三餐、大筆支出並排），到期日或過期沒記才在最上面出現黃色提醒（fixDue）。拿掉所有「跟上個月比」（KPI、類別比較卡、小發現、首頁膠囊）。後台 fixDueToday()：早安卡加「📌 今天要繳」，放假日到期那天單獨傳一句。
- v149：money.html 快速記帳送出改 push(x)：帶 cid（go_dev）＋seq，後台 6 小時內同一筆不重寫；25 秒沒回應算沒送到，畫面 chip 顯示 ⟳（虛線），開頁、回到前景、每 20 秒自動重送；後台回錯誤顯示 ⚠️，點了可刪或重送。原因：iOS 切走時 fetch 卡住永遠不回，早餐那筆一直是暗的沒寫進去。go.html（舊的快捷頁）還是舊寫法。
- v151：城市改成「存款模式」（`cReal()`，`s.rmode=0`＝舊玩法，⋯ 更多可切換）：城市只靠每月真實存下的錢（薪水 − 當月全部支出）長大。`rTick` 結算過去的月份到 `s.rmon[ym]`：存到 `rGoal()`（預設 1 萬，`s.rgoal`）蓋一棟地標（`rNextMark`，排隊 `s.rq` → `rPlace` 用 cCityPlan 擺），多存每 `rStep()` 一間店升一級；沒到就停工不扣。分頁 城市／本月（`rMonCard`）／收藏（`rAlbum`）；首頁 1～10 號月報 `rReportHtml`（看過記 localStorage `wa_rseen`）。存款模式關掉：掛機收入、領取、失火、靈兒投資、任務送店、舊的預算 ×10 結算。LINE 晚安卡還沒帶月報。
- v152：📈 股票分頁（記帳頁 花費｜股票｜資產｜記一筆，`go('stock')`，`stockPage`）：今天漲跌／帳面損益／今年已實現、🆚 跟 0050 比（`stkBench`：資產-歷程的股票市值＋期間買賣的錢都換成當天 0050，後台 `px0050` Yahoo 日線快取 3 小時，snapshot `asset.b50`）、持股（抱幾天、占比、賠超過 2 成紅條、每檔「賣」）、頁內買賣表單（`U.sform`，不跳視窗）、🧠 操作分析（`stkStats` 勝率、平均賺賠、賺／賠抱幾天、手續費＋稅、賣後漲跌＋靈兒觀察）、🧾 交易紀錄（買賣同一條時間線）。賣出改成填股數＋賣價，手續費 floor(0.1425%)、稅 ETF 0.1%／個股 0.3%／黃金 0 自動算，實收可改；資產-賣股 多 I 賣價 J 手續費 K 交易稅 L 理由，資產-買股 多 J 理由（舊賣出沒賣價 → `stkSellInfo` 用入帳反推，標「約」）。`stockRefresh` 也抓賣掉的股票＋0050 存 Script Property `STK_EXTRA`（snapshot `asset.sq`）。資產頁股票只留一行。
- v153：持股每檔下面一行公司資料（`stkInfoHtml`：營收年增、本益比、殖利率、📰 新聞數，點了展開營收細節＋新聞連結）；後台 `stockInfoRefresh`（15:40、按 ⟳ 股價）抓證交所／櫃買月營收（t187ap05_L／mopsfin_t187ap05_O，單位千元）＋本益比（BWIBBU_ALL／tpex peratio）＋Google 新聞 RSS（7 天），JSON 存「資產-公司資料」A2，snapshot `asset.info`。操作分析評論分好壞（綠 ✓／紅 ✗）。🧚 靈兒的分析（`stkLing`：集中度、自家股瀚軒、深套要漲多少才回本、營收年增減、本益比偏高、ETF 比重、交易太頻繁；口氣親切可開玩笑，好的綠、要注意的紅，不給買賣建議）。
- v154：📱 LINE 下方選單 v2＝📊 花費｜📈 股票｜💼 工作（融記帳改用 iPhone 動作按鍵，選單全拿來看數據；按了回卡片＝回覆訊息，不算推播額度）。
  花費：本月還能花 `cardLeft`／今天花費／近 7 天／花在哪 `cardMonthSpend`／本月固定 `cardFixed`／存款進度 `cardSave`（目標＝城市 rgoal）。股票：今天漲跌 `stockCard`／我的持股 `cardHold`／跟 0050 比 `cardBench`／操作分析 `cardStkStats`（評語好的綠、不好的紅）／最近交易 `cardTrades`／打開股票頁。工作：換我處理 `cardMine`／等待中 `cardWaiting`／今天行程／本週結案 `cardWeekDone`／機台狀況／打開工作頁。
  選單圖片在 `line-menu/{money,stock,work}.jpg`（2500×1686，上 250 是分頁列，下面 2×3 格）；**改選單要把 `MENU_VER` +1**，後台 5 分鐘排程或 `?api=upd` 時 `menuEnsure()` 自己重設，不用再貼「選單圖片.gs」（那個檔沒用了）。App 網址 `#tab=rec|stock|city|work` 會直接開那頁。
- v156：電腦版首頁＝居家辦公儀表板（`dashHtml`，class 前綴 `wfh`；`.dk`／`.hq` 是舊的別用）：上面一條 時間 `wfhClock`＋靈兒一句 `wfhSay`＋今天去哪＋新增；下面三欄 `wfhWork`（換我處理前 5 件＋結案／記進度、等最久 3 件）、`wfhMoney`（今天花費、本月還能花、今天記了、快速記一筆 `wfhAdd`、花在哪前 4）、`wfhStock`（今天漲跌、帳面損益、每檔持股今天漲跌、這個月跟 0050 比）。手機首頁不動。v157：視窗 1200～1500（融的電腦有縮放）也維持三欄，只把格子縮小、按鈕換行。
- v158：🚬 菸錢預留（`SMOKE_MON`=4000、`SMOKE_START`='2026-12'，App `smokeFund`／後台 `smokeFund`）：每月先撥 4,000，本月可花＝薪水−固定−預留；項目含「菸」的支出從預留扣，不算生活花費／花在哪（`isOff`、`isSmokeSpend`），預留不夠的差額才算進當月生活花費；只在本月固定卡底下小字顯示餘額。**月薪不顯示**：App、LINE 卡片（cardLeft／cardSave）都只顯示「本月可花」，`SALARY` 只拿來算；記帳收入的「薪資」格不顯示金額。
- v161：🪄 AI 幫我整理（`aiBar`/`aiGo`/`aiApply`）：新增事項、寫進度、今天處理、結案、改標題旁邊一顆按鈕，融隨口講（語音）→ 後台 `?api=ai`（`aiPost`/`aiTidy`）用 Gemini **免費額度**整理成標題＋內容，新增時還猜客戶／機台／日期／急件；「↩ 用回我講的」可復原。金鑰 Script Property `GEMINI_KEY`（App ⚙️ 設定貼，存之前先試一次；模型用 `gemini-flash-lite-latest` 等別名，可用 `GEMINI_MODEL` 指定）。沒金鑰／連不上 → `ruleTidy` 簡單規則。新增事項表單多「內容／細節」（送 `note`）。v165：`ruleTidy` 用融的真實事項調過（語音空格當斷句、型號／SN／廠區不算標題字數、標題 ≤20 字其他進內容、過去日期如「8/20 送修」不當排程、「週五前」）。融不想貼 API 金鑰 → 截圖信件請他在 claude.ai 這個專案貼圖，Claude 用 Google Sheets 連接器寫「Claude待確認」，App 📥 確認。另外 v159 不小心把 `sw.js` 清空了，v161 補回來。

- v162：**不給花錢壓力**（融：想花就花、本來就省）：App／LINE 都不預估「月底存下／月底會花」、不說「超過額度／少存／沒到目標／停工」、還能花不用紅字、不再比上個月。LINE「存款進度」改成 `cardSave`＝只列過完的月份存下多少（沒存到顯示 —）。城市月報只在有新地標時出現。每晚花費小結（Claude 排程）也改成不警告。新功能別再加這類字。

- v166：🚗 **我的里程**取代城市分頁（`go('city')` → `miPage`，底部列／側欄改叫「里程」；舊城市留著，頁尾「🏙️ 以前的城市」＝`G2.oldCity`）。後台 `milesData()`（Script Cache `miles_v1` 6 小時，寫油資／加油、`fuelViewRefresh` 時 `milesDirty()`）讀全部油資月分頁 → snapshot `miles`：`per` 每期 {km,can,own,oth,rate}、`pl` 地點 [名,次,km,第一次,最近]（`瀚軒>美光` 拆開各算一次，`其他` 不算）、`home`、`work`、`wd`、`max`、`streak`、`pmax`。多賺＝可領油資 − 本人加油（**車補不算**，融指定；6～8 月沒車補所以每公里 6.5，9 月起 4）。畫面：里程表、📍我去過哪裡（前三名小格＋小標籤，只去一次＝✦稀有，靈兒一句觀察 `miFacts` 點了換）、💰多賺＋跑 1 公里賺多少（依費率分段）、📅每期多賺。首頁城市月報關掉了。

## 融的偏好（一直有效）
- 🎨 設計（v124）：顏色要少——一個重點色焦糖橘 `--acc:#B5652B`（主要按鈕、目前頁、還沒做的提醒），紅只給急件／逾期，琥珀只給等太久，其他米白暖灰；客戶色只剩小圓點。**功能標題要最大**（今天去哪、換我處理、等待中、有新的事要做？），內容／數值較小、淡色。CSS 在 `</style>` 前「簡潔設計」段。
- 🚦 語意色（v125，只套工作／首頁；記帳、城市維持原本彩色＝`body.mm` 還原）：🟢綠＝處理好・完成（結案／不用回實心，回了／寄了淡綠）、🟡琥珀＝快拖了、🔴紅＝急件・逾期・拖太久・上班日今天去哪沒填、🔵藍＝複製去寄信、白框＝延後（還沒／擱置／再擱）。不要用灰色表示狀態。**v126 質感版：融要「質感不花」——卡片／格子一律米白底不整片染色，狀態只用左邊細色條＋文字色；按鈕只有完成類一顆實心墨綠，其餘細框；徽章是純文字；客戶圓點降飽和；不放圖例。**`lingJudge(t,col)` 是靈兒判斷：換我處理 放 4 天琥珀、7 天紅；等待中 等 5 天琥珀、10 天紅；逾期／急件紅；卡片左邊框＋一句「🧚 …」。上班日（`D.work[today].w`）沒填今天去哪→`.alarm` 紅框。週報卡在週五～日沒標記時有「✓ 已經在 Claude 打完了」。
- 畫面（v127 起）：每日自然／國家主題背景＋毛玻璃卡片，分類用顏色格子（工作藍、記帳綠、城市紫），標題大；今天去哪沒填用「有質感的紅」（淡紅漸層＋紅框）。不要可愛 Q 版。以 iPhone 操作為主。
- 文字：短句、重點先講，細節收起來點開才看，不要一整面字。
- 不要彈出視窗：功能在 App 裡做成一整頁。按了要有明顯回饋（toast），處理過的卡片留在原位。
- 不用付費 AI 或 API（Claude 訂閱可以；信件祕書用的 Gemini 是他自己儲值的）。
- 錢要算對：買股票從現金扣款，含手續費。
- 油資表要填任何東西之前先問他。
- 董事會「改系統清單」：採納的提案只排進清單，等融說「做董事會的改系統清單」才動手。
- 董事會頁面是 Claude artifact（不在這個 repo），要改先讀最新版。
- v167：工作頁同一家客戶裡再依「原廠・機型」分組（`wkMk`：機台清單的 brand＋`baseModel`，GIGA-690／GIGA690 當同一種，沒設機台的放最後「沒指定機台」；電腦版換我處理｜等待中依機型對齊同一列，v168 起左右兩邊各自標機型（有卡片那邊才標），卡片小字只留編號 `wkMachSmall`）。寫進度／今天處理／結案上面有 💬 快捷片語（`phrBar`：固定片語 `PHR_DEF`，{客}＝這件的客戶；「對象」＝從紀錄裡「詢問／給／請…」後面的人名自動抓 `phrNames`；「已詢問」＋人名會接成「已詢問Jan」；「＋ 把我寫的存成片語」存 localStorage `wa_phr`，每台裝置各自記）。
- v169：🏷️ 卡到誰（`wkStage`/`wkStageTag`）：看最新一行進度，最後提到的是公司／原廠／客戶（`STG_WHO` 關鍵字＋人名：Jasmine/Stephanie/Eason（主管）＝公司；Jan/April/SEC/Mason/Timo/Anson＝原廠；Kim/Kenny/林崑章＋這件的客戶名＝客戶；阿喆（馬達供應商）＝🔧 供應商；v196 加 Jolie＝公司業務・MUSASHI），卡片狀態列前面標彩色小標籤（等待中＝「等原廠」，換我處理＝「→ 原廠」）；有付款／請款／發票字眼＝💰 款項。客戶篩選列下面「卡在：」篩選（`U.sf`）。新認識的人名要加進 `STG_WHO`。
- v170：廠商改成一條橫的標題列（電腦 `.wkbda .wktc` 跨兩欄、手機 `.wkbox .wkbh`），往下捲會黏在最上面（sticky；手機黏在 header 下面，`wkTopSet` 量 header 高度設 `--wkTop`），電腦版標題列寫「換我 N／等待 N」。
- v172：💲 報價流程（`QSTEP` 7 步：問原廠報價→收到報價→問前購價格→定價→請公司開報價單→傳給客戶→客戶回覆／下單；`isQuote` 標題或進度有「報價」才出現；`qStep` 看全部進度找最後走到哪步；詳細頁 `quoteBar` 有「▶ 下一步」＋每一步可點、卡片 `qPill`「💲 3/7」）。🎾 寫進度順便換球（`ballAuto`：看最後一句，發信／傳給／詢問／請…開＝等對方，收到／客戶詢問＝換我，「要／明早…」不動；擱置的不動）。📨 一起催（`wkWho` 等待中最後一行提到同一個人 ≥2 件 → 等待中上面「一起催 Kim（N 件）」複製一封信＋✓寄了＝每件記「再次詢問進度」）。🗂️ 機台履歷：後台結案（done 或 今天處理選完成）時 `machHistAdd` 把「M/D 標題：結果」接到機台清單 G 欄（；分隔）＋H 欄日期，只認 K 欄是某一台的（機種:／- 不寫）；snapshot logs 帶 `tid`、多 `tmach`（事項→機台），App `machHistory` 也用 tid 對機台。
- v173：`ballAuto` 修正：「已詢問SEC」以前被當成對方詢問（換我），現在＝等對方；「原廠已回信／SEC已回覆／Kim已回傳／Kenny已傳檔案給我」＝換我（前面有人名或原廠／客戶／公司＝對方做的動作）；沒主詞的「已回覆／已回信」＝我回的＝等對方。
- v174：👀 旁觀追蹤（事項 J 欄＝「旁觀」）：不是融的主要工作、只想跟進度（例：美光 SEC 的信）。後台 `listOpenTasks()` 不含旁觀（提醒、等太久、晚安卡都看不到），`listWatch()` → snapshot `watch`（ball='watch'）。App 工作頁最下面 `watchFold()`「👀 旁觀追蹤 N 件」預設收起（`U.open.wa`），點開每件一行＝標題＋最後一行進度；詳細頁有旁觀橫幅，按「我／對方」就回看板（`watchMove`），⋯ 更多可「👀 改成旁觀追蹤」。寫進度不會自動換球。
- 快照（dsnap）記下算的時候的後台版本 `dsnap_cv`（＝Script Property `CODE_VER`）；後台自動更新換了版本 → `dashSnapGet`／`dashSnapTick` 會丟掉舊快照重算（v174 新欄位 `watch` 之前要等 60 分鐘才出現）。Claude 直接用 Sheets 寫 Tasks 分頁不會標髒，App 要按手動更新（fresh=1）或等排程。
- v175：進度歷程按「✏️ 改」後多一顆「🗑 刪掉」（按兩下才刪，`histDel`）→ 後台 `histdel`：N＝待辦履歷 H 欄拿掉那一行；L/W＝刪掉連到的工作紀錄那一列。
- v176：🧚 **首頁＝靈兒晨報**（融從 3 案選 B）：`homeHtml` 手機、電腦都改成 `lingBrief()`＝靈兒幾句話（📥 待確認、新信、今天去哪、最該先做的一件、今天排的、一起催／等太久、擱置到期、傍晚後明天排的、週報／報帳、固定到期、今天花費＋本月還能花；底線字 `.lbu` 可點）＋「接下來」最多 4 個動作＋三個數字（換我／等待中／本週結案）＋新增事項／貼上紀錄／董事會小鈕。舊的 `dashHtml`／`wfh*`／`stat*`／`lingHero` 沒入口了（留著沒刪）。數據圖表、股票表、主題卡、分類格子都拿掉（記帳頁、股票頁、側欄、LINE 都有）。
- v177：📦 等料中（事項 J 欄＝「等料」，B 欄＝回來的日子）：客戶下單等料這種要等幾週的事（擱置＝沒有後續，等料＝有後續）。事項按鈕「📦 等料」選 1/2/3/4/6/8 週（`matBox`/`doMat`，act `mat`）。後台 `listMat()`＝還沒到日子的 → snapshot `wmat`，工作頁最下面 `matFold()`「📦 等料中 N 件・最近 M/D 回來」；到日子 `listOpenTasks()` 自動當成球在我（`mat` 欄，卡片標「📦 料該到了」），晚安卡前一天列「📦 料該到了」。按「我／對方」離開等料時後台清掉 B 欄。寫進度不會自動換球。
- v178（v181 起放在動作按鈕下面，步驟一直顯示成小膠囊可直接點；流程選擇平常收起來，「換流程 ▾」`U.flx` 才出現，沒選流程時直接顯示）：☑️ **流程改成手動打勾**（融：不要自動判斷的報價流程）：詳細頁 `flowBar`「這件現在是 💲報價／🔧機台問題／📄文件・交辦／🔁借・還」（`FLOWS`，可隨時換、再點一次取消），選了列出那個流程的步驟，點一下打勾＋記日期、再點取消（`flowTick`）。每個流程各自記勾選，換來換去不會不見。存待辦履歷 **L 欄** JSON `{f,c:{流程:{步驟序號:日期}}}`（act `flow`，snapshot 事項 `fl`）。卡片 `qPill` 改成「💲 6/8」＝打勾數。舊的 `quoteBar`/`qStep`/`QSTEP` 沒入口了。
- v179：📬 讀信按鈕（首頁 `.lbft` 第一顆＋靈兒晨報一句，`mreq`/`mrState`/`mrCard`）：按了 act `mreq` → 工作紀錄試算表「讀信」分頁 A2＝要讀時間（`mreadSheet`/`mreadGet`，snapshot 和 `?page=api&inbox=1` 都帶 `mread`）。Claude 排程每小時（台北 8～22 點）用 Sheets 看 A2>B2 就用 computer use 讀電腦版 Outlook，寫 B2 讀完時間、C2 摘要 JSON `[{t:'M/D HH:mm',who,sub,s,to}]`、D2 狀態（例：電腦沒開），事項變動照舊寫「Claude待確認」讓融 📥 確認。8:00／19:00 後還沒讀過 → 按鈕和晨報標「該讀信了」（不推 LINE）。摘要卡依收信時間排（舊→新），只顯示最後 6 封，其他點開。
- v183：讀信改成**融自己在 Claude 送出**（排程「讀信按鈕檢查」已停用；網頁叫不醒 Claude、金鑰不能放公開 repo）：`mreq` 複製「讀信」＋打開 Claude 對話（網址存 localStorage `wa_mchat`，第一次在首頁 `U.hx='mrurl'` 貼），同時寫「讀信」分頁 A2＝按的時間。Claude 收到「讀信」→ 讀 Outlook → 寫 B2 讀完、C2 摘要、D2 狀態（A2 不要清）。摘要卡標「HH:mm 按・HH:mm 讀完」，還沒讀＝「等你在 Claude 送出」。
- v184：寫入遇到後台「鎖定逾時」（別的程序佔著 script lock，`dashActCore` 的 waitLock 20 秒）→ 那筆還沒寫，`flush` 把它留在 OUT、6 秒後自動重送（每筆最多 5 次，`o.lr`），不再跳「有 1 筆沒寫進去」。
- v185：💻 **電腦版工作頁＝一家客戶一格**（融從樣子圖選 B6）：`wkBoxes` 取代 `wkAlign`（舊的留著沒入口）。上面「▶ 換我處理 N／⏳ 等待中 N」兩顆膠囊＋一起催；下面客戶格排兩欄（CSS columns，`.wkx`），公司名置中大字＋客戶色短線、上緣客戶色；格內淡橘色帶「換我處理」（含擱置到期）、淡藍灰色帶「等待中」，裡面照機型分組；等料（`D.wmat`）／擱置收在各家最下面一行「📦 等料中 N 💤 擱置 N 點開看」（`U.open['cx_'+客戶]`）。電腦版不再顯示全域 `matFold`；手機版不變。
- v186：融說催問信寫得不好、不用了：`nudgeBox`／`wkNudgeBar`（一起催）回空字串，卡片和待你按卡拿掉「📋 複製催問信」，只留「✓ 催過了」（記一行「再次詢問進度」）。`nudgeText` 留著沒入口。
- v187：電腦版一家客戶一格裡，同機型的卡片包成淡色框（`.wkfr`），框線正中寫「原廠 機型」＋廠區小標籤（`.wkfl`；融選 B 分隔線＋C 框＋廠區寫在框上）。分組＝廠區＋機型（`wkSite`：事項 I 欄廠區，沒有就用掛的機台的廠區，去掉「廠」字），同廠區排一起、沒指定機台放最後。手機版不變。
- v188：工作頁卡片「今天填過」不再整張變綠（拿掉 `.wkc.upd`），改右邊綠字「✓ 今天填過」；其他寫「N 天沒更新」（`wkUpN`，換我 4／7 天、等待 5／10 天變琥珀／紅，取代「等 N 天」）；排的日子是藍框膠囊「📅 M/D」（今天實心藍、逾期紅框）。
- v189：電腦版工作頁拿掉客戶篩選列和「卡在：」篩選（融用不到，只留 🔍／樹狀圖）；每家的「⏳ 等待中」色帶點了收起／打開（localStorage `wa_wtc`，每家各自記，收起時有等太久會標「N 件等太久」），上面「⏳ 等待中」膠囊＝全部收起／打開。
- v190：🏷️ 卡在可以自己選（融要的）：事項詳細頁動作按鈕下面一排「卡在 自動（現在判斷）／🏢公司／🏭原廠／👤客戶／🔧供應商／💰款項」（`stgPick`/`stageSet`），選了存在待辦履歷 L 欄 JSON 的 `s`（跟流程同一格，act `flow`，後台不用改），`wkStage` 先看 `s`，沒選才走 `wkStageAuto`。再點一次或點「自動」＝回到自動判斷。⚠️ `stageBar` 是舊城市的函式名，別再用。
- v191：電腦版 🔍／🌳 樹狀圖移到「換我處理／等待中」那一行右邊（`.wkxbt`，不再多一排）；客戶格 `.wkx` 半透明（.6＋模糊）、裡面卡片 .74、機型框更淡，看得到每日主題背景（CSS 在 </style> 前「v191」段）。
- v192：📰 **首頁＝今天新知**（融從樣子圖選 C，取代 v176 靈兒晨報；融：首頁不要告訴他該做什麼，只看新的東西和 AI 整理的內容）：`newsHome()`＝✦ AI 一句話（`nwOne`：讀信分頁 **E2**＝Claude 寫的一句話，snapshot `mread.d`；沒有就用摘要拼）＋三格（電腦三欄、手機直排）：📬 新信件 `nwMail`（新→舊，每封粗體「寄件人：AI 一句」，美光 SEC／`to` 對到旁觀事項／`w:1` 的放下面「👀 旁觀」，直接寫事情不寫「旁觀追蹤」）、✦ AI 建議記進事項 `nwInbox`（`D.inbox`＝Claude待確認，按「審查 ›」走 `impInbox`，**融確認才寫進工作板**）、📈 持股新聞 `nwStock`（`asset.info` 新聞＋營收年增）。`lingBrief`／`mrCard` 摘要卡沒入口了（`mrCard` 只剩設定網址用）。
- **讀信時 Claude 要寫**：B2 讀完時間、C2 摘要 JSON `[{t,who,sub,s,to,w}]`（`s`＝一句話講事情；SEC 等旁觀的信 `w:1`，`to` 不要寫「旁觀追蹤」）、D2 狀態、**E2 AI 一句話**（這次信裡有什麼新消息、不寫叫融做什麼；融說要**看得懂的完整句子**：哪家客戶／誰、哪台機台或哪件事、發生什麼，例：「GIS 那台 SN0013 的 EEF 對方收到了，1 月測試、2027 年第 2 週回報」；C2 的 `s` 也要寫完整，不要只寫「有新進度」）。v193：沒有 E2 時 `nwOne` 用「誰 的「主旨」，摘要」接成句子；每封信改成粗體「誰・主旨」＋下一行摘要。事項變動只寫「Claude待確認」，不直接改 Tasks。
- v194：AI 一句話用 `nwLines` 依「；」和句號拆成一行一點；每封信右邊「收到 M/D HH:mm」（`.nwdt`，⚠️ `.nwd` 是舊城市的 class 別用）。C2 的 `t` 要寫完整收信時間「M/D HH:mm」，融拿來在 Outlook 找信。
- v195：讀信摘要／📥 會「跳回舊的」：快照（最多舊 60 分鐘）套用時蓋掉 `inboxFetch` 拿到的新 `mread`／`inbox`。現在 `inboxFetch` 結果存 `IFR`，套快照前 `keepFresh(snap)` 用 30 分鐘內的 IFR 蓋回去；確認 📥、按讀信時 IFR 跟著改。
- 後台（v195 後）：`?page=api` 回快照前現讀 `mread`／`inbox`（`mreadGet`/`inboxList`），Claude 寫試算表後 App 一更新就看得到，不會被舊快照蓋回去。
- v197：👣 **操作紀錄**（學習融的使用習慣）：App `UL`/`ulSend`/`ulTick`/`ulPage` 記點擊（頁、按了什麼＝按鈕字＋onclick 函式、x/y%、捲到）、每頁停留秒數、捲動（次數／px／最深%），**不記打的字**；每 2 分鐘有點擊、切走（hidden/pagehide）、點滿 40 下時送 `?api=ulog` → 後台 `ulogPost` 一段一列 appendRow 到工作紀錄試算表「操作紀錄」分頁（不碰快照、不用 script lock）。切走超過 5 分鐘再回來＝新的工作階段。Claude 每晚排程讀這分頁學習，寫進專案記憶；每週整理建議，融同意才改正式版。
- v198：💵 **接下來的股利**（每天找點子排程提的，融選）：後台 `stockInfoRefresh` 多抓證交所 `TWT48U_ALL`／櫃買 `tpex_exright_prepost` 除權息預告，只留持股 → `asset.info.div` [{c,n,d,cash,q}]（`divMerge`：舊的留 60 天，除息日過了股數凍結）。App 股票頁持股下面 `divCard`（約領多少＝每股×股數、今年已領＝記帳收入「股利…」）；除息過了還沒記 → 「✓ 領到了，記成收入」（`divRec`，act money 收入「股利 名稱」）／「不用記」（localStorage `wa_divx`）；首頁今天新知「持股新聞」也列（14 天內除息＋待確認入帳）；除息當天持股行標「今天除息」（`divToday`）。🔁 **機台同部位重複**（`rpOf`/`rpTag`/`repBox`）：事項掛了機台 → 比對機台清單 G 欄履歷＋近 4 個月工作紀錄，跟這件講到同一部位（`RP_PARTS`）才標；卡片徽章「🔁 這台 M/D 也是 Z軸」，詳細頁球那排下面列歷次＋靈兒一句＋「📋 複製這段給原廠」（`rpText`）。
- v199：🎙️ **一次講很多件**（每天找點子排程提的，參考 Todoist Multi-task capture，融選）：新增事項視窗最上面「🎙️ 一次講很多件」（`multiOpen`，U.modal='multi'）→ 一段話 `multiGo`：有 Gemini 金鑰走 `?api=ai` kind `multi`（帶現有事項 id／客戶／標題，回 `{items:[{id,customer,title,note,done,ball,due,urgent}]}` → `multiFromAi`），沒有就 `multiRule`（句號／換行切，逗號小句講到另一家客戶或另一台機台就切新的一件；`ML_DONE` 結案、`ML_WAIT` 球→對方、`ML_ME` 球→我；`impCands` 對到現有事項＝task_update，否則 task_new）。拆好丟進 📥 審查那套（`U.imp.multi`：impPrep/impLine/impRun，可改對哪件、取消），寫完關視窗。
- v200：✍️ **回信改寫**（原本 claude.ai 的「我的 AI 改寫器」搬進 App）：首頁今天新知每封信「✍️ 回這封」（`RWL`/`rwOpen`）→ 首頁上方 `rwHtml`：寫想回的意思＋改寫方式（`RW_MODES`，多選記 localStorage `wa_rwm`）＋我的風格（`wa_rwst`）→ `rwGo` 複製 `rwPrompt()` 完整指示（開頭「回信」）並打開讀信那個 Claude 對話（`wa_mchat`）。Claude 收到「回信」→ 改寫 → 電腦版 Outlook 找那封信、按「全部回覆」、貼在最上面，**不按傳送**（融自己寄）。App 沒有 AI 金鑰，所以改寫由 Claude 做。
- v201：✉️ **事項也能回信／催問**：事項詳細頁進度歷程上面 `rwTaskBar`（「✉️ 寫催問信」球在對方時是橘框、「✍️ 回信」＋「對到：誰・主旨」），工作頁等太久的卡片和待你按卡多「✉️ 寫催問信」（`rwTask(id,'nudge')`）。同一個 `rwHtml` 面板（事項模式在詳細頁裡，催問／回信可切換，催問可以不打字），`rwPrompt` 帶事項 ID／客戶／機台／最近 4 行進度／等幾天＋對到的信；按過交給 Claude 後出現「✓ 我寄出了」（`rwDone`：催問＝`ovNudge`、回信＝進度「已回信：主旨」）。對信：後台 `mlinkGet()` 讀工作紀錄試算表「**信件紀錄**」分頁（A 收信時間 YYYY-MM-DD HH:mm｜B 寄件人｜C 信箱｜D 主旨｜E 對方講了什麼｜F 事項 ID｜G 事項標題｜H 讀信時間｜I 資料夾；讀信的 Claude 每封 append），`?page=api` 每次現讀放 `snap.mlink`＝{id:{事項ID:{t,who,from,sub}},ti:{標題:…}}（**E 欄內容不送到 App**，留後台給 Claude 寫信用）；App `rwMail(t)` 先對 ID、再對標題、再退回舊的 📧 `mailOf`。對不到時 Claude 自己查「信件紀錄」＋Outlook，找到先問融。
- v202：⏳ **天數只算工作日**（融：週五傳的到週一＝1 天）：App `wdDays(a,b)`（a 隔天到 b，`D.work[k].w` 有就照它＝國定假日／補班，沒有看週一～五）用在 `waitDays`／`idleDays`／`wkUpN`／`wkUp`（「N 天沒更新」「等 N 天」、靈兒判斷 4/7、5/10 天、等太久 `WAIT_LIMIT`）；週末還沒過工作日就不顯示天數（不是「今天填過」）。後台 `wdSince(last)` 用台灣行事曆 `isWorkday`（`holidayInfo` 這次執行內記住解析結果 `TWCAL_MEMO`），LINE 工作卡、等太久、晚安卡同步。擱置天數、逾期天數、「N 天前」履歷照日曆天。
- v203：💡 **同機型別台也遇過**（每天找點子排程提的，參考 Zendesk 相似工單，融選）：事項詳細頁 🔁 下面 `smBox`（`smOf`）：同機型（`smKey`＝baseModel 去 -_. 大寫，GIGA-690＝GIGA690）的**其他台**，機台清單 G 欄履歷＋近 4 個月工作紀錄，跟這件講到同一部位（`RP_PARTS`）才列；每筆「客戶 #SN・M/D 標題 → 解法」（履歷行冒號後面＝結果；工作紀錄用換的零件）；2 次以上靈兒一句；「📋 複製給原廠」（`smText`）、「看 … 履歷 ›」。有才出現。
- v204：👁️ **偷看最新進度**（每天找點子排程提的，參考 Linear Peek，融選）：工作頁卡片 `wkCard` 帶 `data-pk`；電腦滑過 0.3 秒 → 卡片旁邊浮出 `#peek`（`pkShow`/`pkHtml`/`pkHide`，不走 render）：客戶＋標題、卡在＋流程＋機台、最新 4 行進度（新→舊）、等幾個工作日、「💬 寫進度」（開詳細頁＋setAct progress）／「✓ 催過了」（等待中）／「打開全部 ›」。滑鼠移開、捲動、點別處就收。手機長按卡片 0.5 秒＝底部浮出同一塊（吃掉放開那下 click）。
- v205：🎨 **新版面**（Rowan 看過試用版後同意上線；`body.nx`，localStorage `wa_nx='0'` 回舊版面，CSS 變數 `--pg --sf --ik --mu --ln --ac --rd --am`；`.k .hb .in .hd` 這類短 class 容易撞名，新的先 grep）：`scene3d.js`＋`three.min.js` 上方立體風景帶、窄側欄、白底實色卡。首頁左邊信件依日期→客戶（含收信時間），右邊 AI 建議逐筆加入（加過標「✓ 已加入」，`wa_inad`）。工作板預設精簡（日期＋短句，`briefH`；「詳細」看全文，`wa_full`），按週報會複製近 7 天完整進度。滑過卡片開兩個小視窗（同一側）：進度＋依事情種類的整句快捷（數字鍵 1～9 直接記）、最近兩封信。右邊欄沒點東西＝整月日曆 `zCal`（`miles.day` 去過哪、排的事、卡片可拖到日期）＋等最久前 3 件；點事項＝詳細＋🧚靈兒分析 `lingBox`。
  - 🧚 靈兒分析／機台資料：工作紀錄試算表「靈兒分析」（A 事項ID｜B 標題｜C JSON {at,say,do,ask,fact:[[內容,來源,網址]],no,m,one,hb}｜D 時間）、「機台資料」（A 機型｜B JSON {n,b,img,url,ul,spec}｜C 時間），後台 `lingRead` 只讀，Claude 排程寫。`one`＝一句現況，`hb`＝{'M/D|原文前10字':'短句'}：不能加原文沒有的意思。
  - 📈 股票 `vkStock`／資產 `vkAsset`（前綴 `vk`）：版圖、個股細節、每天賺賠日曆、跟 0050 走勢、賺賠來源、遮住金額；買賣紀錄只寫幾股、不寫花多少錢。**興櫃（瀚軒、達輝）現價＝當天均價，漲跌＝今天均價−前一天均價**（融指定，不看最後成交）：後台 `esbQuotes`（櫃買 Average／PreviousAveragePrice），最後成交存 資產-股票 J 欄（`h.l`）只拿來顯示；`esbHistFix`（15:40）把 資產-歷程 還沒用均價記的日子補成均價；F 欄 空的＝還沒補、「均價」＝記的時候就是均價、數字＝補過（原值）。15:40 櫃買還沒出均價 → `h.l` 空、先用最後成交，23:50 `assetSnap` 再抓一次。
- v206：💤 **等料併進擱置**（融要的）：事項按鈕只剩 今天處理／進度・日期／擱置／結案。擱置用禮拜選（`PARK_OPT` 1/2/3/4/6/8/12 週，`parkBox`/`doPark`，act `park` 帶 days＝週×7），卡片上的「💤 擱置」「再擱幾週」走 `askPark`＝打開那件直接選；時間到或客戶來信 → 換我處理的「擱置到期」。舊的等料（J 欄＝等料）App 端 `matToPark()` 一律當擱置看，後台 `mat` 沒動、沒入口。「寫進度」＋「排日期」同一個表單 `saveProg`：只寫字＝progress、只選日期＝move、兩個都有＝progress 帶 due，「不排日期」＝清掉。日曆上也看得到擱置回來的日子。
- v207：⬇️ **時間順序一律由上到下＝舊到新，最新的在最下面**（融的習慣，首頁、進度、信、買賣紀錄、機台履歷、新聞都改了；記一筆上面左右滑的那條不是上下清單，維持新的在左邊；新做的清單也照這樣；清單太長就只列最近幾筆，「看更早的」放上面）。
  - 快捷鍵短字按鈕＋橘色猜下一步：融說不準，v209 改掉了。
  - 首頁信件只留 24 小時內＋這次讀到的（`nxNews`）。讀信 C2 每封多兩欄：`r`＝哪一次讀到的（跟 B2 一樣＝這次新增，橘底＋「新」）、`n:1`＝不重要（公告、BPM 通知，收在「其他不重要的信 N 封」點開才看）。讀信的 Claude 要把上次 C2 裡 24 小時內的信留著一起寫回去，最多 30 封（後台 `mreadGet` 只讀 30）。沒有 `r`＝當成這次新增。
  - AI 建議區＝靈兒＋便利貼（`inBox`/`inCard`）：「貼上去」，貼過的留在原位蓋「貼好了 ✓」。⚠️ class `.nw` 是舊的別用（這裡用 `.nyw`）。
- v208：📎 **附件存放**（讀信的 Claude 把附件存到融電腦 `C:\Users\rowan_yu\Desktop\瀚軒文件\`，客戶\01_報價單…09_其他、原廠文件\廠牌\…、瀚軒\…）：讀信 C2 每封 `f:[相對路徑]`、「信件紀錄」**J 欄**＝相對路徑（；分隔，F 欄事項 ID）。後台 `mlinkGet` 多回 `fl:{事項ID:[路徑]}`；App `attHtml(L)`（`ATT_ROOT`）在首頁每封信、事項詳細頁 `rwTaskBar` 列「📎 檔名＋資料夾＋複製路徑」（網頁打不開本機檔案），工作頁卡片徽章「📎 N」。
- v209：快捷鍵回到**整句**（融：整句才找得到真正貼切的，但不要雜；不要短字、不要猜）。`pqList` 每句 [排, 整句]，`*…*`＝加粗的重點字，分三排「發出去／收到了／到現場」，數字鍵 1～9 直接記；記過的句子收進「記過的 N 句」（「再次…」不收）。
