/******************************************************************************
 * 小祕書（瀚軒客服工程師用）— Google Apps Script
 *
 * 你在哪裡做什麼：
 *   ・工作整理區 App（主要）：事項、今日工作紀錄、油資、加油、代墊、記帳 → 都在這裡改
 *   ・快速記帳頁：iPhone 動作按鈕用
 *   ・LINE：只看不改（三頁選單的圖表卡＋早安卡、晚安卡、週四週末好去處）
 *
 * 資料都在試算表：瀚軒-工作紀錄（工作紀錄、待辦履歷、機台清單、油資各月、代墊報帳）、融の記帳
 * 不用 AI、不用行事曆、不用滴答清單 → 沒有任何額外費用
 *
 * 指令碼屬性：LINE_TOKEN、WEBHOOK_KEY（DAILY_KEY 會自動產生）
 * 部署後執行一次 setupTriggers()（會順便清掉舊的垃圾設定）
 ******************************************************************************/

const CONFIG = {
  OWNER_USER_ID: 'U7ea7ff84c2e0f010c488ceb464c1b20a', // 只回應這個 LINE 帳號（你自己）
  SPREADSHEET_ID: '1nmBA7xeNv-DQr377je5F6wb9571u6iBHFnHmLEbgGxg',
  FUEL_SHEET_ID: '1nmBA7xeNv-DQr377je5F6wb9571u6iBHFnHmLEbgGxg',
  FUEL_VIEW_SHEET: '油資查看',
  MACHINE_SHEET: '機台清單',
  LOG_SHEET: '工作紀錄 (Log)',
  TASK_SHEET: '待辦與任務履歷 (Tasks)',
  ADVANCE_SHEET: '代墊報帳',
  FUEL_LOOKBACK_DAYS: 7,
  FUEL_GUESS: { '菱生': '潭子菱生' },
  LEDGER_ID: '1KKx-RS_bd2Vk6hje14VRDPji6XrJw4iPhM_KulEbnC8', // 融の記帳
  LEDGER_SHEET: '每日紀錄',
  WEBAPP_URL: 'https://script.google.com/macros/s/AKfycbwk1vxv5yzHSyVKkim2Ne5gs7PE_2rZPHcmyAtjEsX_DWUksgEwKAB2UAp2T7XKArvS/exec',
  APP_URL: 'https://chenshing0923-eng.github.io/work-app/', // App（GitHub Pages）；改成空白就改用 Apps Script 開
  TZ: 'Asia/Taipei',
};


/* ============================== 網頁入口 ============================== */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.page === 'api') return apiGet(p);      // App 讀資料（JSON）
  if (p.page === 'app') return appPage(p);     // App（還沒放 GitHub 時用這個開）
  if (p.page === 'quick') return quickPage(p); // 快速記帳
  if (p.page === 'dash' || p.page === 'daily' || p.page === 'money') return appPage(p); // 舊連結 → App
  return ContentService.createTextOutput('小祕書運作中 ✅');
}

function doPost(e) {
  if (e && e.parameter && e.parameter.api === '1') return apiPost(e); // App 寫資料
  const ok = ContentService.createTextOutput('OK');
  try {
    if (((e && e.parameter) || {}).key !== prop('WEBHOOK_KEY')) return ok;
    const body = JSON.parse((e.postData && e.postData.contents) || '{}');
    (body.events || []).forEach(function (ev) {
      try { handleLineEvent(ev); } catch (err) { console.error(err && err.stack ? err.stack : err); alertMe('處理 LINE 訊息', err); }
    });
  } catch (err) { console.error(err); }
  return ok;
}

/* App 的網址：LINE 點進去就自動連好後台（#u=…&k=…），第一次也不用貼連結 */
function appUrl(tab) {
  const cfg = 'u=' + encodeURIComponent(CONFIG.WEBAPP_URL) + '&k=' + dailyKey() + (tab ? '&tab=' + tab : '');
  return CONFIG.APP_URL ? CONFIG.APP_URL + '#' + cfg : CONFIG.WEBAPP_URL + '?page=app&k=' + dailyKey() + (tab ? '&tab=' + tab : '');
}
function appPage(p) {
  if (String(p.k || '') !== dailyKey()) return HtmlService.createHtmlOutput('<p style="font-family:sans-serif;padding:24px">連結已失效，請在 LINE 傳「工作整理區」重新取得 🙏</p>');
  const cfg = { url: CONFIG.WEBAPP_URL, k: dailyKey(), tab: p.tab || '' };
  const html = HtmlService.createHtmlOutputFromFile('App').getContent().replace('/*BOOT_CFG*/', 'window.BOOT_CFG=' + JSON.stringify(cfg) + ';');
  return HtmlService.createHtmlOutput(html).setTitle('工作整理區').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
function quickUrl(d) { return CONFIG.WEBAPP_URL + '?page=quick&k=' + dailyKey() + (d ? '&d=' + d : ''); }

/* ============================== LINE：只看不改 ============================== */
function handleLineEvent(ev) {
  if (ev.type !== 'message' || alreadySeen(ev.webhookEventId)) return;
  if (CONFIG.OWNER_USER_ID && (ev.source && ev.source.userId) !== CONFIG.OWNER_USER_ID) return;
  const text = ev.message.type === 'text' ? String(ev.message.text || '').replace(/[\s，。！!？?]/g, '') : '';
  if (/^(記帳|記帳本|帳本)$/.test(text)) return replyMessages(ev, [moneyCard(parseYmd(logDate()))]);
  if (/^(快速記帳|記帳捷徑|記帳連結|動作按鈕)$/.test(text)) return reply(ev, '⚡ 快速記帳（iPhone 動作按鈕用）\n\n' + quickUrl());
  if (/^(說明|幫助|help|功能|指令)$/i.test(text)) return reply(ev, helpText());
  const card = menuCard(text);
  if (card) return replyMessages(ev, [card]);
  reply(ev, dashHint());
}
function dashHint() {
  return '📊 新增、修改都在工作整理區\n' + appUrl() + '\n\n在這裡可以按下面的選單看圖表，或傳「說明」看我會什麼';
}
function helpText() {
  return '🙋 LINE 這邊只負責「看」\n\n' +
    '可以傳（或按選單）：\n・今天行程／本週行程\n・待辦清單／機台狀況／本週工作\n・今天花費／本月開銷／近7天／本月明細／預算進度\n・週末好去處\n・快速記帳（拿動作按鈕的連結）\n\n' +
    '新增、修改 → 工作整理區\n' + appUrl();
}


/* ============================== 客戶名稱 ============================== */
const CUSTOMER_ALIASES = {
  // 後面幾個是語音辨識常見的同音錯字
  '美光': ['美光', 'micron', '每光', '美广', '妹光'],
  '力成': ['力成', 'pti', 'powertech', '立成', '利成', '力城'],
  'GIS': ['gis', '業成', '葉成', '頁成'],
  '矽品': ['矽品', 'spil', '吸品', '錫品', '西品'],
  '菱生': ['菱生', 'lingsen', '零聲', '凌生', '菱聲', '鈴生', '靈生'],
};

/* 把各種寫法統一成標準客戶名 */
function normCustomer(c) {
  const s = String(c || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  for (const k in CUSTOMER_ALIASES) {
    if (CUSTOMER_ALIASES[k].some(function (a) { return low.indexOf(a) >= 0; })) return k;
  }
  return s;
}

/* 從文字猜客戶 */
function guessCustomer(text) {
  const low = String(text || '').toLowerCase();
  for (const k in CUSTOMER_ALIASES) {
    if (CUSTOMER_ALIASES[k].some(function (a) { return new RegExp('(^|[^a-z])' + a + '([^a-z]|$)').test(low); })) return k;
  }
  return '';
}

/* 標題裡已經有的客戶名拿掉，避免「[GIS] 開立 GIS 維修報告」 */
function stripCustomer(title, customer) {
  let t = String(title || '').replace(/^\s*(?:🔴\s*)?(?:\[[^\]]*\]\s*)?/, '');
  if (customer) {
    (CUSTOMER_ALIASES[customer] || [customer]).forEach(function (a) {
      t = t.replace(new RegExp('(給|去|到|跟|和|向|對)?\\s*' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(的)?', 'ig'), function (m0, pre, de) {
        return de ? (pre || '') : ''; // 「跟 GIS 的 Kim」留「跟」；「給 GIS 開報價」「去 GIS」整段拿掉
      });
    });
  }
  return t.replace(/\s{2,}/g, ' ').replace(/^(給|去|到|跟|和|向|對)\s*$/, '').trim() || String(title || '').trim();
}

/* 組出「🔴 [客戶] 動作」 */
function withCustomer(customer, title, urgent) {
  const c = normCustomer(customer);
  const core = stripCustomer(title, c);
  return (urgent ? '🔴 ' : '') + (c ? '[' + c + '] ' : '') + core;
}

/* ============================== 待辦（存在試算表「待辦與任務履歷」） ==============================
 * A ID｜B 期限｜C 內容｜D 優先權｜E 狀態｜F 完成時間｜G 建立時間｜H 備註（進度歷程，一行一筆）
 * 待辦物件：{ id, title, notes, due:'YYYY-MM-DDT00:00:00.000Z', status:'needsAction'|'completed' }
 */
const TS = {
  rows: function () {
    const sh = taskSheet(), n = sh.getLastRow();
    return n > 1 ? sh.getRange(2, 1, n - 1, 8).getValues() : [];
  },
  norm: function (r) {
    const done = /完成/.test(String(r[4] || ''));
    const due = anyYmd(r[1]);
    return { id: String(r[0]), title: String(r[2] || ''), notes: String(r[7] || ''), due: due ? due + 'T00:00:00.000Z' : '', status: done ? 'completed' : 'needsAction' };
  },
  // 未完成清單快取 90 秒；有新增／修改就清掉
  listOpen: function () {
    const c = CacheService.getScriptCache();
    const hit = c.get('ts_open');
    if (hit) return JSON.parse(hit);
    const list = this.rows().filter(function (r) { return r[0] && r[2] && !/完成|刪除|取消|合併|封存/.test(String(r[4] || '')); }).map(this.norm);
    try { c.put('ts_open', JSON.stringify(list), 90); } catch (e) { /* ignore */ }
    return list;
  },
  bust: function () { try { CacheService.getScriptCache().remove('ts_open'); } catch (e) { /* ignore */ } },
  insert: function (t) {
    this.bust();
    const id = 'S' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    const due = String(t.due || '').slice(0, 10);
    taskSheet().appendRow([id, due, t.title, /^🔴/.test(t.title) ? '高' : '中', '進行中', '', nowStr(), t.notes || '']);
    return { id: id, title: t.title };
  },
  /* 進度（備註）由 syncTaskRow 往 H 欄附加，這裡不動 */
  patch: function (id, p) {
    this.bust();
    const row = findTaskRow(id);
    if (!row) return;
    const sh = taskSheet();
    if ('title' in p) { sh.getRange(row, 3).setValue(p.title); sh.getRange(row, 4).setValue(/^🔴/.test(p.title) ? '高' : '中'); }
    if ('due' in p) sh.getRange(row, 2).setValue(String(p.due || '').slice(0, 10));
    if (p.status === 'completed') { sh.getRange(row, 5).setValue('已完成'); sh.getRange(row, 6).setValue(nowStr()); }
    if (p.status === 'deleted') { sh.getRange(row, 5).setValue('刪除'); sh.getRange(row, 6).setValue(nowStr()); }
    if (p.status === 'needsAction') { sh.getRange(row, 5).setValue('進行中'); sh.getRange(row, 6).setValue(''); }
  },
};
function listOpenTasks() { return TS.listOpen(); }
function taskDue(tk) { return tk.due ? String(tk.due).slice(0, 10) : ''; }
function shortTitle(title) { return String(title || '').replace(/^\s*(?:🔴\s*)?(?:[\[［][^\]］]*[\]］]\s*)?/, ''); }
function titleCustomer(title) { return ((/^\s*(?:🔴\s*)?[\[［]([^\]］]+)[\]］]/.exec(title || '') || [])[1]) || ''; }

function taskSheet() {
  return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(CONFIG.TASK_SHEET);
}

/* 待辦履歷表欄位：A Task_ID｜B 期限｜C 任務內容｜D 優先權｜E 狀態｜F 完成時間｜G 建立時間｜H 備註 */
function findTaskRow(id) {
  const sh = taskSheet();
  const last = sh.getLastRow();
  if (last <= 1) return 0;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return 0;
}

/* 待辦有變動時同步更新履歷表；表上沒有這件（例如在 Google Tasks 直接新增的）就補一列 */
function syncTaskRow(tk, upd) {
  try {
    const sh = taskSheet();
    let row = findTaskRow(tk.id);
    if (!row) {
      sh.appendRow([tk.id, taskDue(tk), tk.title, tk.title.indexOf('🔴') === 0 ? '高' : '中', '進行中', '', '']);
      row = sh.getLastRow();
    }
    if (upd.status) sh.getRange(row, 5).setValue(upd.status);
    if (upd.done) sh.getRange(row, 6).setValue(nowStr());
    if (upd.undone) sh.getRange(row, 6).setValue('');
    if (upd.due) sh.getRange(row, 2).setValue(upd.due);
    if (upd.title) sh.getRange(row, 3).setValue(upd.title);
    if (upd.priority) sh.getRange(row, 4).setValue(upd.priority);
    if (upd.note) {
      const cell = sh.getRange(row, 8); // H 備註
      const old = String(cell.getValue() || '');
      cell.setValue(old ? old + '\n' + upd.note : upd.note);
    }
  } catch (err) {
    console.warn('更新待辦履歷失敗：' + err);
  }
}

/* 手機看的短標題：「[客戶] 動作」，太長就取第一句、去掉「請」、超過 14 字截斷 */
function taskTitle(customer, text) {
  let t = stripCustomer(String(text || '').trim().split(/[，,；;。\n]/)[0].trim().replace(/^請/, ''), customer);
  if (t.length > 14) t = t.slice(0, 13) + '…';
  return (customer ? '[' + customer + '] ' : '') + t;
}

/* 備註只放一行：日期＋做了什麼＋完整的待追蹤 */
function taskNotes(row) {
  const d = parseYmd(cellYmd(row[0]));
  return (d ? fmt(d, 'M/d') + ' ' : '') + row[2] + (row[6] ? '\n→ ' + row[6] : '');
}

/* 工作紀錄是「進行中／卡關」且有待追蹤，而且還沒建過 → 建 Task，Task_ID 記在 M 欄 */
function followUpTask(row, sheetRow, shortTitle, due) {
  try {
    const open = row[5] === '進行中' || row[5] === '卡關';
    const next = String(row[6] || '').trim();
    if (!open || !next) return '';
    const sh = logSheet();
    if (sh.getRange(sheetRow, LOG_TASK_COL).getValue()) return '';
    const created = TS.insert({
      title: taskTitle(row[1], shortTitle || next),
      notes: taskNotes(row),
      due: due || '',
    });
    sh.getRange(sheetRow, LOG_TASK_COL).setValue(created.id);
    return created.id;
  } catch (err) {
    console.warn('建立追蹤事項失敗：' + err);
    return '';
  }
}

/* 事項的進度歷程：建立 → 工作紀錄 → 滴答清單備註（M/d 開頭的每一行）→ 待辦履歷備註，去重後依日期排 */
function caseHistory(tk, created, logs) {
  const out = [];
  const seen = {};
  const kindOf = function (t) { return /^進度/.test(t) ? 'progress' : /還在等/.test(t) ? 'wait' : /^改期/.test(t) ? 'move' : /^處理/.test(t) ? 'work' : 'note'; };
  const add = function (dk, t, k) {
    t = String(t || '').trim();
    if (!t) return;
    const sig = dk + '|' + t.replace(/^(處理|進度)[：:]/, '').replace(/\s+/g, '').slice(0, 10);
    if (seen[sig]) return;
    seen[sig] = 1;
    out.push({ d: dk || '', t: t, k: k });
  };
  const cy = anyYmd(created);
  if (cy) out.push({ d: cy, t: '建立事項', k: 'new' });
  arr(logs).forEach(function (l) {
    add(l.d, l.t + (l.st && l.st !== '完成' ? '（' + l.st + '）' : '') + (l.next && l.st !== '完成' ? '\n→ ' + l.next : ''), 'work');
  });
  String(tk.notes || '').split('\n').forEach(function (line) {
    line = line.trim();
    if (!line || /^來自\s*\d/.test(line) || /^→/.test(line) || /^(日報|儀表板|待追蹤|LINE|AI)$/.test(line)) return;
    const m = /^(\d{1,2})\/(\d{1,2})\s*(.*)$/.exec(line);
    if (!m) { add('', line, 'note'); return; }
    add(mdYmd(+m[1], +m[2]), m[3], kindOf(m[3]));
  });
  out.sort(function (a, b) { return (a.d || '0') < (b.d || '0') ? -1 : (a.d || '0') > (b.d || '0') ? 1 : 0; });
  return out.slice(-15);
}

/* 事項加一行進度（寫在待辦履歷的備註欄） */
function caseNote(id, title, line) {
  syncTaskRow({ id: id, title: title }, { note: line });
}

/* 追蹤事項打勾 → 連到的那筆工作紀錄也改成「完成」 */
function dailyCloseLinkedLog(id) {
  const sh = logSheet();
  const n = sh.getLastRow();
  if (n < LOG_TOP) return;
  const ids = sh.getRange(LOG_TOP, LOG_TASK_COL, n - LOG_TOP + 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) sh.getRange(LOG_TOP + i, 6).setValue('完成');
  }
}

/* ============================== 工作紀錄 ============================== */
function logSheet() {
  return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(CONFIG.LOG_SHEET);
}

function logRows() {
  const sh = logSheet();
  const last = sh.getLastRow();
  if (last <= 1) return [];
  // 試算表是新的在上；這裡反轉成舊→新，週報、查詢都照時間順序
  return sh.getRange(2, 1, last - 1, 12).getValues().reverse(); // A~I 原欄位，J 原廠、K 機型、L 負責
}

/* 工作紀錄一律插在最上面（標題下的第 2 列），打開就看到最新的 */
const LOG_TOP = 2;

function addLogRow(row) {
  const sh = logSheet();
  const full = row.slice(0, 12);
  while (full.length < 12) full.push('');
  sh.insertRowBefore(LOG_TOP);
  if (sh.getLastRow() > LOG_TOP) {
    // 格式和下拉選單都跟下面那列一樣
    const src = sh.getRange(LOG_TOP + 1, 1, 1, 12);
    const dst = sh.getRange(LOG_TOP, 1, 1, 12);
    src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_DATA_VALIDATION, false);
  }
  sh.getRange(LOG_TOP, 1, 1, 12).setValues([full]);
  fitRowHeight(sh, LOG_TOP, full);
}

/* 依文字長度調整列高，讓換行後的字完整顯示，不會被切掉 */
function fitRowHeight(sh, row, values) {
  try {
    let lines = 1;
    for (let c = 0; c < values.length; c++) {
      const text = String(values[c] || '');
      if (!text) continue;
      let px = 0;
      for (let i = 0; i < text.length; i++) px += text.charCodeAt(i) > 0x2e80 ? 13.5 : 6.8;
      const width = sh.getColumnWidth(c + 1) - 10;
      lines = Math.max(lines, Math.ceil(px / width), text.split('\n').length);
    }
    sh.setRowHeight(row, 21 + (lines - 1) * 17);
  } catch (err) {
    console.warn('調整列高失敗：' + err);
  }
}

/* ============================== 機台清單 ============================== */
function machineSheet() { return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(CONFIG.MACHINE_SHEET); }

function machineRows() {
  try {
    const sh = machineSheet();
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, 8).getDisplayValues().filter(function (r) { return r[0] || r[3]; });
  } catch (err) { return []; }
}

function machineLabel(m) {
  const model = String(m[2] || '').replace(/\s+/g, '');
  const sn = String(m[3] || '');
  if (!sn || /無/.test(sn)) return model;
  return model + ' ' + sn.replace(/^\d+-/, '');
}

/* ============================== 工作整理區 App：資料＋寫入 ==============================
 * 讀：GET  ?page=api&k=KEY（&fresh=1 強制重算）→ 快照（平常拿快取，1 秒內回來；每 10 分鐘自動重算）
 * 寫：POST ?api=1  body={k, ops:[...]}（text/plain）→ 依序寫入，回 { ok, results, snap }
 */
const LOG_TASK_COL = 13;            // 工作紀錄 M 欄：連到哪件待辦
const DASH_SRC = '儀表板';
const DAILY_TYPES = ['維修', '保養', '安裝／調機', '會議／討論', '行政／報告', '其他'];

function dailyKey() {
  let k = prop('DAILY_KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, '').slice(0, 16); PropertiesService.getScriptProperties().setProperty('DAILY_KEY', k); }
  return k;
}
function dailyCheckKey(k) { if (String(k || '') !== dailyKey()) throw new Error('連結已失效，請在 LINE 傳「工作整理區」重新取得'); }

function dashData() {
  const t0 = parseYmd(logDate()), key = ymd(t0);
  // 油資：今天的目的地、加油金額、本期合計
  const destList = fuelDests();
  const loc = fuelRow(t0, fuelPeriods());
  let curDest = '', fuel = null;
  const gas = {};
  if (loc) {
    const sh = loc.sheet;
    curDest = normDest(sh.getRange(loc.row, 2).getValue());
    const v = sh.getRange(loc.row, 5, 1, 4).getValues()[0];
    Object.keys(FUEL_PAYER_COL).forEach(function (p) { gas[p] = Number(v[FUEL_PAYER_COL[p] - 5]) || 0; });
    fuel = { name: sh.getName(), amount: sh.getRange('B4').getDisplayValue(), km: sh.getRange('D4').getDisplayValue(), gas: sh.getRange('B5').getDisplayValue(),
      from: ymd(sh.getRange('F4').getValue()), to: ymd(sh.getRange('F5').getValue()) };
  }
  // 機台（含列號，可以直接改狀態）
  const custs = Object.keys(CUSTOMER_ALIASES);
  const machines = [];
  try {
    const msh = machineSheet();
    if (msh && msh.getLastRow() > 1) {
      msh.getRange(2, 1, msh.getLastRow() - 1, 8).getDisplayValues().forEach(function (m, i) {
        if (!m[0] && !m[3]) return;
        const c = normCustomer(m[0]);
        if (c && custs.indexOf(c) < 0) custs.push(c);
        machines.push({ row: i + 2, c: c, raw: m[0], label: machineLabel(m), brand: String(m[1] || ''), model: String(m[2] || ''), sn: String(m[3] || ''), loc: String(m[4] || ''), status: String(m[5] || ''), note: String(m[6] || '') });
      });
    }
  } catch (e) { /* ignore */ }
  // 工作紀錄（近 120 天）＋ 每件待辦連到的紀錄
  const since = ymd(addDays(t0, -120));
  const logs = [], linked = {};
  const sh = logSheet(), n = sh.getLastRow();
  const vals = n > 1 ? sh.getRange(2, 1, n - 1, LOG_TASK_COL).getValues() : [];
  vals.forEach(function (r, i) {
    const d = cellYmd(r[0]);
    if (!d || !String(r[2] || '').trim()) return;
    const tid = String(r[LOG_TASK_COL - 1] || '');
    if (tid) (linked[tid] = linked[tid] || []).push({ d: d, t: String(r[2]), st: String(r[5] || ''), next: String(r[6] || '') });
    if (d >= since) logs.push({ row: i + 2, d: d, c: normCustomer(String(r[1] || '')), t: String(r[2]), parts: String(r[4] || ''), st: String(r[5] || ''), next: String(r[6] || ''), type: String(r[7] || ''), src: String(r[8] || '') });
  });
  logs.reverse(); // 舊 → 新
  // 追蹤中的事項
  const created = {};
  TS.rows().forEach(function (r) { if (r[0]) created[String(r[0])] = r[6]; });
  const tracking = listOpenTasks().map(function (tk) {
    const due = taskDue(tk), c = created[tk.id];
    const since2 = c ? parseYmd(anyYmd(c)) : null;
    return {
      id: tk.id, title: tk.title, due: due, customer: titleCustomer(tk.title), short: shortTitle(tk.title), red: /^🔴/.test(tk.title),
      age: since2 ? Math.max(0, Math.round((t0 - since2) / 86400000)) + 1 : 0,
      hist: caseHistory(tk, c, (linked[tk.id] || []).reverse()),
    };
  }).sort(function (a, b) { return (a.due || '9999') < (b.due || '9999') ? -1 : 1; });
  // 記帳（今天＋本月摘要）
  let money = null, game = null;
  try {
    const m = moneyData(key);
    money = { dayOut: m.dayOut, monthOut: m.monthOut, catSum: m.catSum, streak: m.streak, budget: m.budget, top: m.top, cats: m.cats, list: m.list,
      week: m.week, recorded: m.recorded, zero: m.zero, rows: m.rows };
    game = gameInfo(m.recList);
  } catch (e) { /* ignore */ }
  return {
    today: key, now: nowStr(), tracking: tracking, customers: custs.concat(['其他']), cal: [], machines: machines, logs: logs, types: DAILY_TYPES,
    fuel: fuel, fuelReady: !!loc, curDest: curDest, guess: curDest || (isWorkday(t0) ? fuelGuess(t0, destList) : ''),
    dests: destList.map(function (x) { return x.name; }), destKm: destList.reduce(function (o, x) { o[x.name] = x.km; return o; }, {}),
    gas: gas, payers: Object.keys(FUEL_PAYER_COL), advance: advanceInfo(key), money: money, game: game,
    links: { quick: quickUrl() },
  };
}

/* 實際寫入（App 的批次寫入也用這個）；回傳 { id }（新增事項時） */
function dashActCore(a) {
  let res = {};
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const dmd = fmt(parseYmd(logDate()), 'M/d');
    const due = String(a.due || '').slice(0, 10);
    const note = String(a.note || '').trim();
    if (a.act === 'fuel') {
      const d = parseYmd(String(a.date || logDate()).slice(0, 10));
      const loc = fuelRow(d, fuelPeriods());
      if (!loc) throw new Error(md(d) + ' 不在油資月分頁的期間內');
      const dest = normDest(a.dest);
      if (dest && !fuelDests().some(function (x) { return x.name === dest; })) throw new Error('「' + dest + '」不在目的地清單（設定分頁）');
      loc.sheet.getRange(loc.row, 2).setValue(dest);
      SpreadsheetApp.flush();
      try { fuelViewRefresh(); } catch (e) { /* ignore */ }
    } else if (a.act === 'machine') {
      const sh = machineSheet();
      const row = Number(a.row);
      if (!sh || !(row >= 2)) throw new Error('找不到這台機台');
      if (String(sh.getRange(row, 4).getDisplayValue()) !== String(a.sn || '') || String(sh.getRange(row, 1).getDisplayValue()) !== String(a.raw || '')) throw new Error('機台清單有變動，重新整理後再改');
      sh.getRange(row, 6, 1, 3).setValues([[String(a.status || '').trim(), String(a.note || '').trim(), logDate()]]);
    } else if (a.act === 'machine_new') {
      const sh = machineSheet();
      const cust = normCustomer(a.customer) || String(a.customer || '').trim();
      if (!sh || !cust || !String(a.model || '').trim()) throw new Error('要有公司和機種');
      sh.appendRow([cust, String(a.brand || '').trim().toUpperCase(), String(a.model).trim(), String(a.sn || '').trim(), String(a.loc || '').trim(), String(a.status || '').trim(), '', logDate()]);
    } else if (a.act === 'log') {
      const content = String(a.content || '').trim();
      if (!content) throw new Error('要寫做了什麼');
      const key = String(a.date || logDate()).slice(0, 10);
      const customer = normCustomer(!a.customer || a.customer === '其他' ? '' : a.customer);
      const m = machineRows().filter(function (x) { return machineLabel(x) === a.machine; })[0];
      const brand = m ? String(m[1] || '').toUpperCase() : '';
      const status = ['完成', '進行中', '卡關'].indexOf(a.status) >= 0 ? a.status : '完成';
      const next = status === '完成' ? '' : String(a.next || '').trim();
      const row = [key, customer, normalizeNo((a.machine ? a.machine + ' ' : '') + content), '', String(a.parts || '').trim(), status, next,
        DAILY_TYPES.indexOf(a.type) >= 0 ? a.type : '其他', DASH_SRC,
        brand, m ? String(m[2] || '').replace(/（.*?）|\(.*?\)/g, '').trim() : '', brand === 'SEC' ? '協助' : (brand ? '主責' : '')];
      addLogRow(row);
      if (status !== '完成') {
        const tRow = row.slice();
        if (!next) tRow[6] = content;
        followUpTask(tRow, LOG_TOP, next || content, String(a.due || '').slice(0, 10));
      }
    } else if (a.act === 'logdel') {
      const sh = logSheet();
      const n = sh.getLastRow();
      const vals = n >= 2 ? sh.getRange(2, 1, n - 1, LOG_TASK_COL).getValues() : [];
      let idx = -1;
      const want = String(a.t || '');
      for (let i = 0; i < vals.length; i++) {
        if (cellYmd(vals[i][0]) === a.d && String(vals[i][2]) === want) { idx = i; if (i + 2 === Number(a.row)) break; }
      }
      if (idx < 0 && want) { // App 剛新增、還沒拿到列號的：用內容比對
        const w = want.replace(/\s+/g, '');
        for (let i = 0; i < vals.length; i++) {
          if (cellYmd(vals[i][0]) === a.d && String(vals[i][2]).replace(/\s+/g, '').indexOf(w) >= 0) { idx = i; break; }
        }
      }
      if (idx < 0) throw new Error('找不到這筆紀錄（可能已經刪了）');
      sh.deleteRow(idx + 2);
    } else if (a.act === 'money') {
      ledgerAdd([{ date: a.date || logDate(), io: a.cat === '收入' ? '收入' : '支出', cat: a.cat, item: a.item, amount: a.amount, note: a.note, src: MONEY_SRC }]);
      moneyUnzero(String(a.date || logDate()));
    } else if (a.act === 'moneydel') {
      const dk = String(a.date || logDate());
      const rows = ledgerRows();
      let r = rows.filter(function (x) { return x.row === Number(a.row) && x.date === dk; })[0];
      if (!r && a.item) r = rows.filter(function (x) { return x.date === dk && x.item === a.item && x.amount === Number(a.amount); }).slice(-1)[0];
      if (r) ledgerClear([r.row]);
    } else if (a.act === 'gas') {
      const d = parseYmd(String(a.date || logDate()).slice(0, 10));
      const loc = fuelRow(d, fuelPeriods());
      if (!loc) throw new Error(md(d) + ' 不在油資月分頁的期間內');
      const payer = FUEL_PAYER_COL[a.payer] ? a.payer : '本人';
      const amt = Math.round(Number(String(a.amount || '').replace(/[^\d.]/g, ''))) || 0;
      loc.sheet.getRange(loc.row, FUEL_PAYER_COL[payer]).setValue(amt || '');
      SpreadsheetApp.flush();
      try { fuelViewRefresh(); } catch (e) { /* ignore */ }
    } else if (a.act === 'advance') {
      advanceSave(String(a.date || logDate()).slice(0, 10), arr(a.list));
    } else if (a.act === 'zero') {
      const zd = String(a.date || logDate()).slice(0, 10);
      const z = moneyZeroDays().filter(function (x) { return x !== zd && x >= ymd(addDays(today(), -400)); });
      if (a.on !== false) z.push(zd);
      PropertiesService.getScriptProperties().setProperty('LEDGER_ZERO', JSON.stringify(z));
    } else if (a.act === 'game') {
      const st = JSON.stringify(a.state || {});
      if (st.length > 8500) throw new Error('城市資料太大了');
      const ps = PropertiesService.getScriptProperties();
      ps.setProperty('GAME', st);
      if (typeof a.hist === 'string') ps.setProperty('GAMEH', a.hist.slice(-8500));
    } else if (a.act === 'budget') {
      const n = Math.round(Number(a.amount) || 0);
      if (n < 0) throw new Error('預算要是正數');
      PropertiesService.getScriptProperties().setProperty('LEDGER_BUDGET', String(n));
    } else if (a.act === 'restore') {
      TS.patch(String(a.id || ''), { status: 'needsAction' });
    } else if (a.act === 'new') {
      const title = String(a.title || '').trim();
      if (!title) throw new Error('要寫事項內容');
      const cust = !a.customer || a.customer === '其他' ? '' : normCustomer(a.customer);
      const full = withCustomer(cust || (a.customer === '其他' ? '' : guessCustomer(title)), title, !!a.urgent);
      const c = TS.insert({ title: full, due: due, notes: dmd + ' 從儀表板建立' + (note ? '\n' + dmd + ' ' + note : '') });
      res = { id: c.id };
    } else {
      const id = String(a.id || '');
      const tk = listOpenTasks().filter(function (x) { return x.id === id; })[0];
      if (!tk) throw new Error('找不到這件事（可能已經結案了），重新整理看看');
      const title = tk.title;
      if (a.act === 'done') {
        TS.patch(id, { status: 'completed' });
        syncTaskRow({ id: id, title: title }, { status: '已完成', done: true });
        dailyCloseLinkedLog(id);
        // 結案也算今天的工作 → 記一筆工作紀錄（連到這件）
        addLogRow([logDate(), normCustomer(titleCustomer(title)), normalizeNo(shortTitle(title) + (note ? '：' + note : '')), '', '', '完成', '', '其他', DASH_SRC]);
        logSheet().getRange(LOG_TOP, LOG_TASK_COL).setValue(id);
        try { caseNote(id, title, dmd + ' 完成結案' + (note ? '：' + note : '')); } catch (e) { /* 已完成的也許不能改備註 */ }
      } else if (a.act === 'progress') {
        if (!note) throw new Error('要寫一下進度');
        caseNote(id, title, dmd + ' 進度：' + note + (due ? '，下次 ' + fmt(parseYmd(due), 'M/d') : ''));
        if (due) { TS.patch(id, { due: due }); syncTaskRow({ id: id, title: title }, { due: due }); }
      } else if (a.act === 'move') {
        if (!due && !a.clear) throw new Error('要選日期');
        TS.patch(id, { due: due });
        syncTaskRow({ id: id, title: title }, { due: due });
        caseNote(id, title, dmd + (due ? ' 改期 → ' + fmt(parseYmd(due), 'M/d') : ' 改成不排日期') + (note ? '（' + note + '）' : ''));
      } else if (a.act === 'merge') {
        // 兩件重複的合成一件：進度搬過去、工作紀錄改連過去、被併的那件刪掉
        const into = listOpenTasks().filter(function (x) { return x.id === String(a.into || ''); })[0];
        if (!into || into.id === id) throw new Error('要合併過去的那件找不到，重新整理看看');
        const moved = String(tk.notes || '').split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l && !/^(日報|儀表板|待追蹤|LINE|AI)$/.test(l); });
        syncTaskRow({ id: into.id, title: into.title }, { note: [dmd + ' 合併：' + shortTitle(title)].concat(moved).join('\n') });
        const lsh = logSheet(), ln = lsh.getLastRow();
        if (ln >= 2) {
          const ids = lsh.getRange(2, LOG_TASK_COL, ln - 1, 1).getValues();
          ids.forEach(function (r, i) { if (String(r[0]) === id) lsh.getRange(i + 2, LOG_TASK_COL).setValue(into.id); });
        }
        if (!taskDue(into) && taskDue(tk)) { TS.patch(into.id, { due: taskDue(tk) }); }
        TS.patch(id, { status: 'deleted' });
        syncTaskRow({ id: id, title: title }, { note: dmd + ' 合併到「' + shortTitle(into.title) + '」' });
      } else if (a.act === 'rename') {
        // 改標題：保留 🔴 和 [客戶]，只換後面的內容
        const nt = String(a.title || '').replace(/^\s*(?:🔴\s*)?(?:[\[［][^\]］]*[\]］]\s*)?/, '').trim();
        if (!nt) throw new Error('標題不能空白');
        const cu = titleCustomer(title);
        const full = (/^\s*🔴/.test(title) ? '🔴 ' : '') + (cu ? '[' + cu + '] ' : '') + nt;
        if (full !== title) {
          TS.patch(id, { title: full });
          caseNote(id, full, dmd + ' 改標題（原本：' + shortTitle(title) + '）');
        }
      } else if (a.act === 'urgent') {
        // 急不急由自己決定：標題前面加／拿掉 🔴（優先權跟著變高／中）
        const full = (a.on ? '🔴 ' : '') + String(title).replace(/^\s*🔴\s*/, '');
        if (full !== title) {
          TS.patch(id, { title: full });
          caseNote(id, full, dmd + (a.on ? ' 標成急件' : ' 取消急件'));
        }
      } else if (a.act === 'delete') {
        TS.patch(id, { status: 'deleted' });
        syncTaskRow({ id: id, title: title }, { note: dmd + ' 刪除（重複／不用做）' });
      } else if (a.act === 'assign') {
        // 拖到別的客戶／機台：改標題的 [客戶] 和機台編號
        let core = String(title).replace(/^\s*(?:🔴\s*)?(?:[\[［][^\]］]*[\]］]\s*)?/, '');
        const oldM = String(a.oldMachine || '').trim();
        const newM = String(a.machine || '').trim();
        if (oldM && oldM !== newM) {
          const oldSn = oldM.split(' ').slice(1).join(' ');
          core = core.replace(oldM, '').replace(oldSn || '\u0000', '').replace(/^\s+|\s+$/g, '').replace(/\s{2,}/g, ' ');
        }
        const newSn = newM.split(' ').slice(1).join(' ');
        if (newM && core.indexOf(newSn || newM) < 0) core = newM + ' ' + core;
        const cust = !a.customer || a.customer === '未分類' ? '' : normCustomer(a.customer);
        const full = (/^\s*🔴/.test(title) ? '🔴 ' : '') + (cust ? '[' + cust + '] ' : '') + core.trim();
        if (full !== title) {
          TS.patch(id, { title: full });
          syncTaskRow({ id: id, title: full }, { title: full });
          caseNote(id, full, dmd + ' 移到 ' + (cust || '未分類') + (newM ? '／' + newM : ''));
        }
      } else if (a.act === 'work') {
        const content = String(a.content || '').trim();
        if (!content) throw new Error('要寫今天做了什麼');
        const status = ['完成', '進行中', '卡關'].indexOf(a.status) >= 0 ? a.status : '進行中';
        const nx = status === '完成' ? '' : String(a.next || '').trim();
        const cust = normCustomer((/^\s*(?:🔴\s*)?[\[［]([^\]］]+)[\]］]/.exec(title) || [])[1] || '');
        addLogRow([logDate(), cust, normalizeNo(content), '', String(a.parts || '').trim(), status, nx, DAILY_TYPES.indexOf(a.type) >= 0 ? a.type : '其他', DASH_SRC]);
        logSheet().getRange(LOG_TOP, LOG_TASK_COL).setValue(id);
        caseNote(id, title, dmd + ' 處理：' + content + (status !== '完成' ? '（' + status + '）' : '') + (nx ? ' → ' + nx : '') + (due ? '，下次 ' + fmt(parseYmd(due), 'M/d') : ''));
        if (status === '完成') {
          TS.patch(id, { status: 'completed' });
          syncTaskRow({ id: id, title: title }, { status: '已完成', done: true });
          dailyCloseLinkedLog(id);
        } else if (due) { TS.patch(id, { due: due }); syncTaskRow({ id: id, title: title }, { due: due }); }
      } else throw new Error('不認得的動作');
    }
  } finally { lock.releaseLock(); }
  TS.bust();
  return res;
}

function apiJson(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function apiGet(p) {
  try {
    dailyCheckKey(p.k);
    const snap = p.fresh === '1' ? dashSnapRefresh() : (dashSnapGet() || dashSnapRefresh());
    return apiJson({ ok: true, snap: snap });
  } catch (err) { return apiJson({ ok: false, error: String(err && err.message || err) }); }
}

function apiPost(e) {
  try {
    const body = JSON.parse((e.postData && e.postData.contents) || '{}');
    dailyCheckKey(body.k);
    const idMap = {};
    const results = arr(body.ops).map(function (op) {
      try {
        if (op.id && idMap[op.id]) op.id = idMap[op.id];
        if (String(op.id || '').indexOf('tmp') === 0) return { seq: op.seq, ok: false, error: '事項還沒建立成功' };
        const r = dashActCore(op) || {};
        if (op.act === 'new' && op.tmp && r.id) idMap[op.tmp] = r.id;
        return { seq: op.seq, ok: true, id: r.id || '', tmp: op.tmp || '' };
      } catch (err) { return { seq: op.seq, ok: false, error: String(err && err.message || err) }; }
    });
    return apiJson({ ok: true, results: results, snap: dashSnapRefresh() });
  } catch (err) { return apiJson({ ok: false, error: String(err && err.message || err) }); }
}

/* 快照存在 CacheService（每塊 90KB，最多 6 小時） */
function dashSnapGet() {
  try {
    const c = CacheService.getScriptCache();
    const n = Number(c.get('dsnap_n') || 0);
    if (!n) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push('dsnap_' + i);
    const parts = c.getAll(keys);
    let s = '';
    for (let i = 0; i < n; i++) { if (parts['dsnap_' + i] == null) return null; s += parts['dsnap_' + i]; }
    const snap = JSON.parse(s);
    if (snap.today !== logDate()) return null; // 過了半夜就重算
    return snap;
  } catch (e) { return null; }
}

function dashSnapRefresh() {
  TS.bust();
  const snap = dashData();
  try {
    const s = JSON.stringify(snap), size = 90000, put = {};
    let n = 0;
    for (let i = 0; i < s.length; i += size) put['dsnap_' + (n++)] = s.slice(i, i + size);
    put.dsnap_n = String(n);
    CacheService.getScriptCache().putAll(put, 21600);
  } catch (e) { console.warn('快照存不進快取：' + e); }
  return snap;
}

/* ============================== 油資 ============================== */
const FUEL_PAYER_COL = { '本人': 5, 'family': 6, '得凱努力加': 7, '靖惠family': 8 };

function fuelBook() { return SpreadsheetApp.openById(CONFIG.FUEL_SHEET_ID); }

/* 所有月分頁的期間（範本、設定、查看頁不算） */
function fuelPeriods() {
  const cache = CacheService.getScriptCache();
  const book = fuelBook();
  const hit = cache.get('fuel_periods');
  if (hit) {
    const list = JSON.parse(hit).map(function (p) { return { sheet: book.getSheetByName(p.n), name: p.n, start: parseYmd(p.s), end: parseYmd(p.e) }; });
    if (list.every(function (p) { return p.sheet; })) return list;
  }
  const out = _fuelPeriods();
  try { cache.put('fuel_periods', JSON.stringify(out.map(function (p) { return { n: p.name, s: ymd(p.start), e: ymd(p.end) }; })), 21600); } catch (e) { /* ignore */ }
  return out;
}

function _fuelPeriods() {
  const out = [];
  const skip = ['設定', '月', '油資-範本', CONFIG.FUEL_VIEW_SHEET];
  fuelBook().getSheets().forEach(function (sh) {
    const name = sh.getName();
    if (skip.indexOf(name) >= 0) return;
    if (!/油資報帳/.test(String(sh.getRange('A2').getValue()))) return;
    const a = sh.getRange('F4').getValue();
    const b = sh.getRange('F5').getValue();
    if (!(a instanceof Date) || !(b instanceof Date)) return;
    out.push({ sheet: sh, name: name, start: parseYmd(ymd(a)), end: parseYmd(ymd(b)) });
  });
  return out;
}

/* 找到某一天在哪個分頁的第幾列；找不到或日期對不上就回 null */
function fuelRow(date, periods, retried) {
  const r = _fuelRow(date, periods);
  if (r || retried) return r;
  // 月分頁剛新增或改了期間（快取還是舊的）→ 重抓一次
  try { CacheService.getScriptCache().remove('fuel_periods'); } catch (e) { /* ignore */ }
  return _fuelRow(date, _fuelPeriods());
}

function _fuelRow(date, periods) {
  const key = ymd(date);
  const hits = (periods || fuelPeriods()).filter(function (p) { return key >= ymd(p.start) && key <= ymd(p.end); });
  if (!hits.length) return null;
  hits.sort(function (a, b) { return b.start - a.start; });
  const p = hits[0];
  const row = 8 + Math.round((parseYmd(key) - p.start) / 86400000);
  if (row > 42) return null;
  const shown = String(p.sheet.getRange(row, 1).getDisplayValue());
  if (shown.indexOf(Utilities.formatDate(parseYmd(key), CONFIG.TZ, 'yyyy/MM/dd')) !== 0) return null; // 安全檢查：那列的日期要對
  return { sheet: p.sheet, name: p.name, row: row };
}

/* 油資特殊目的地：🌴🌴🌴＝假日／沒出門（系統自動填），🏖️ 請假、🏠 居家辦公（設定分頁裡，0 km） */
const FUEL_REST = '🌴🌴🌴';

const FUEL_LEAVE = '🏖️ 請假';

const FUEL_HOME = '🏠 居家辦公';

function isRest(v) { return String(v || '').trim() === FUEL_REST; }

function normDest(v) {
  v = String(v || '').trim();
  if (/^(🌴+|沒出門|放假|假日)$/u.test(v)) return FUEL_REST;
  if (/^(請假|休假|🏖️?\s*請假)$/u.test(v)) return FUEL_LEAVE;
  if (/^(WFH|居家|居家辦公|在家辦公|在家工作|🏠\s*居家辦公)$/iu.test(v)) return FUEL_HOME;
  return v;
}

/* 設定分頁的目的地和里程（公司在上，居家辦公、請假、🌴🌴🌴 在最下面） */
function fuelDests() {
  const sh = fuelBook().getSheetByName('設定');
  const n = sh.getLastRow();
  const list = n > 1 ? sh.getRange(2, 1, n - 1, 2).getValues().filter(function (r) { return r[0]; })
    .map(function (r) { return { name: String(r[0]).trim(), km: Number(r[1]) || 0 }; }) : [];
  const rank = function (d) { return d.name === FUEL_HOME ? 1 : d.name === FUEL_LEAVE ? 2 : 0; };
  const sorted = list.map(function (d, i) { return { d: d, i: i }; })
    .sort(function (a, b) { return rank(a.d) - rank(b.d) || a.i - b.i; }).map(function (x) { return x.d; });
  sorted.push({ name: FUEL_REST, km: 0 });
  return sorted;
}

/* 從工作紀錄、行事曆猜那天去哪；猜不到回空字串 */
function fuelGuess(date, dests) {
  const key = ymd(date);
  const names = dests.map(function (d) { return d.name; });
  const custs = [];
  logRows().forEach(function (r) { if (cellYmd(r[0]) === key && r[1]) custs.push(normCustomer(r[1])); });
  for (let i = custs.length - 1; i >= 0; i--) {
    const c = custs[i];
    if (names.indexOf(c) >= 0) return c;
    if (CONFIG.FUEL_GUESS[c] && names.indexOf(CONFIG.FUEL_GUESS[c]) >= 0) return CONFIG.FUEL_GUESS[c];
    const sites = names.filter(function (n) { return n.indexOf(c) >= 0 && n.indexOf('>') < 0; });
    if (sites.length === 1) return sites[0];
  }
  return '';
}

/* 把月分頁清單寫進「油資查看」的下拉選單來源（新到舊），新增月份後不用手動加 */
function fuelSyncViewer(periods) {
  const sh = fuelBook().getSheetByName(CONFIG.FUEL_VIEW_SHEET);
  if (!sh) return;
  const names = periods.slice().sort(function (a, b) { return b.start - a.start; })
    .map(function (p) { return [p.name]; }).slice(0, 29);
  sh.getRange('N2:N30').clearContent();
  if (names.length) sh.getRange(2, 14, names.length, 1).setValues(names);
}

const FV_FIRST = 8, FV_LAST = 42, FV_EDIT_COLS = [2, 5, 6, 7, 8];

function fuelViewSheet() { return fuelBook().getSheetByName(CONFIG.FUEL_VIEW_SHEET); }

function fuelViewRefresh(e) {
  // 打開試算表時（e 有值）：重抓月分頁清單，新開的月分頁先把假日填好 🌴🌴🌴
  if (e) {
    try { CacheService.getScriptCache().remove('fuel_periods'); fuelPrefillRest(fuelPeriods()); } catch (err) { console.warn('預填假日失敗：' + err); }
  }
  try { fuelViewLoad(); } catch (err) { console.warn('油資查看重新載入失敗：' + err); }
}

/* 新的月分頁：整期的週末＋國定假日（補班日除外）一次先填 🌴🌴🌴
 * 每個分頁只做一次（記在 FUEL_PREFILL_分頁名），之後你清掉或改成別的都不會被蓋回來 */
function fuelPrefillRest(periods) {
  const props = PropertiesService.getScriptProperties();
  const t = today();
  const done = [];
  (periods || fuelPeriods()).forEach(function (p) {
    if (p.end < addDays(t, -3)) return;                    // 已經結束的舊月份不動
    const flag = 'FUEL_PREFILL_' + p.name + '_' + ymd(p.start);
    if (props.getProperty(flag)) return;
    const days = Math.round((p.end - p.start) / 86400000) + 1;
    if (days < 1 || days > 35) return;
    const rng = p.sheet.getRange(8, 1, days, 2);
    const vals = rng.getValues();
    const shown = rng.getDisplayValues();
    let n = 0;
    for (let i = 0; i < days; i++) {
      const d = addDays(p.start, i);
      if (String(shown[i][0]).indexOf(fmt(d, 'yyyy/MM/dd')) !== 0) continue; // 那列日期要對
      if (String(vals[i][1]).trim()) continue;              // 已經有填的不動
      if (isWorkday(d)) continue;
      p.sheet.getRange(8 + i, 2).setValue(FUEL_REST);
      n++;
    }
    props.setProperty(flag, nowStr());
    if (n) done.push(p.name + ' ' + n + ' 天');
  });
  return done;
}

function fuelViewLoad() {
  const v = fuelViewSheet();
  if (!v) return;
  SpreadsheetApp.flush();
  const name = String(v.getRange('Q1').getDisplayValue()).trim();
  const src = name ? fuelBook().getSheetByName(name) : null;
  const n = FV_LAST - FV_FIRST + 1;
  if (!src) {
    v.getRange(FV_FIRST, 2, n, 1).clearContent();
    v.getRange(FV_FIRST, 5, n, 4).clearContent();
  } else {
    v.getRange(FV_FIRST, 2, n, 1).setValues(src.getRange(FV_FIRST, 2, n, 1).getValues());
    v.getRange(FV_FIRST, 5, n, 4).setValues(src.getRange(FV_FIRST, 5, n, 4).getValues());
  }
  PropertiesService.getScriptProperties().setProperty('FUEL_VIEW_SHOWN', name);
}

/* 試算表編輯觸發：查看頁改了 → 寫回月分頁 */
function onFuelViewEdit(e) {
  const r = e && e.range;
  if (!r || r.getSheet().getName() !== CONFIG.FUEL_VIEW_SHEET) return;
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const v = r.getSheet();
    if (r.getRow() === 1) { fuelViewLoad(); return; } // 換月份
    const name = String(v.getRange('Q1').getDisplayValue()).trim();
    const src = name ? fuelBook().getSheetByName(name) : null;
    if (!src) return;
    const vals = r.getValues();
    let wrote = false;
    for (let i = 0; i < vals.length; i++) {
      const row = r.getRow() + i;
      if (row < FV_FIRST || row > FV_LAST) continue;
      for (let j = 0; j < vals[i].length; j++) {
        const col = r.getColumn() + j;
        if (FV_EDIT_COLS.indexOf(col) < 0) continue;
        src.getRange(row, col).setValue(vals[i][j]);
        wrote = true;
      }
    }
    // 跨月（例如本期換了）時，畫面上其他格可能還是舊月份的 → 重新載入
    if (wrote && prop('FUEL_VIEW_SHOWN') !== name) fuelViewLoad();
  } catch (err) {
    alertMe('油資查看寫回月分頁', err);
  } finally {
    try { lock.releaseLock(); } catch (e2) { /* ignore */ }
  }
}

/* 週末、國定假日還空著 → 自動填 🌴🌴🌴（補班日不會填）；回傳有填到的國定假日 */
function fuelAutoRest(periods) {
  const holidays = [];
  const t = today();
  for (let i = CONFIG.FUEL_LOOKBACK_DAYS - 1; i >= 0; i--) {
    const d = addDays(t, -i);
    if (isWorkday(d)) continue;
    const loc = fuelRow(d, periods);
    if (!loc) continue;
    const cell = loc.sheet.getRange(loc.row, 2);
    if (String(cell.getValue()).trim()) continue;
    cell.setValue(FUEL_REST);
    const h = holidayInfo(d);
    if (h && h.description) holidays.push(md(d) + ' ' + h.description);
  }
  return holidays;
}

function holidayInfo(d) {
  const y = fmt(d, 'yyyy');
  const cache = CacheService.getScriptCache();
  let json = cache.get('twcal_' + y);
  if (!json) {
    try {
      const res = UrlFetchApp.fetch('https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/' + y + '.json', { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        json = res.getContentText();
        cache.put('twcal_' + y, json, 21600);
      }
    } catch (err) {
      console.warn('讀取台灣行事曆失敗：' + err);
    }
  }
  if (!json) return null;
  const key = fmt(d, 'yyyyMMdd');
  return JSON.parse(json).filter(function (x) { return x.date === key; })[0] || null;
}

function isWorkday(d) {
  const h = holidayInfo(d);
  if (h) return !h.isHoliday;
  const w = dow(d);
  return w >= 1 && w <= 5;
}

/* ============================== 公司代墊（報帳用，不進個人記帳） ============================== */
function advanceSheet() { return SpreadsheetApp.openById(CONFIG.FUEL_SHEET_ID).getSheetByName(CONFIG.ADVANCE_SHEET); }

function advanceRows() {
  const sh = advanceSheet();
  if (!sh) return [];
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, 5).getValues().map(function (r, i) {
    return { row: i + 2, date: cellYmd(r[0]), use: String(r[1]), item: String(r[2]), amount: Number(r[3]) || 0, why: String(r[4]) };
  }).filter(function (x) { return x.date && (x.item || x.amount); });
}

function advanceMonth(key, all) {
  const m = all.filter(function (x) { return x.date.slice(0, 7) === key.slice(0, 7); });
  return { n: m.length, amt: m.reduce(function (a, x) { return a + x.amount; }, 0) };
}

/* 日報用：這天記過的（可修改）＋本月合計 */
function advanceInfo(key) {
  try {
    const all = advanceRows();
    const mon = advanceMonth(key, all);
    return {
      mine: all.filter(function (x) { return x.date === key; }).map(function (x) { return { use: x.use, item: x.item, amount: x.amount, why: x.why }; }),
      monthN: mon.n, monthAmt: mon.amt,
    };
  } catch (e) { return null; }
}

function advanceSave(key, list) {
  const sh = advanceSheet();
  if (!sh) throw new Error('找不到「' + CONFIG.ADVANCE_SHEET + '」分頁');
  const old = advanceRows().filter(function (x) { return x.date === key; });
  for (let i = old.length - 1; i >= 0; i--) sh.deleteRow(old[i].row);
  const d = parseYmd(key);
  const clean = list.map(function (a) {
    return { use: String(a.use || '公司').trim(), item: String(a.item || '').trim(), amount: Math.round(Number(String(a.amount || '').replace(/[^\d.]/g, ''))) || 0, why: String(a.why || '').trim() };
  }).filter(function (a) { return a.item && a.amount > 0; });
  clean.forEach(function (a) { sh.appendRow([d, a.use, a.item, a.amount, a.why]); });
  const mon = advanceMonth(key, advanceRows());
  return {
    lines: clean.map(function (a) { return '・[' + a.use + '] ' + a.item + ' $' + a.amount.toLocaleString() + (a.why ? '\n　用途：' + a.why : ''); }),
    monthN: mon.n, monthAmt: mon.amt, changed: old.length > 0 || clean.length > 0,
  };
}

/* ============================== 記帳（融の記帳） ============================== */
const LEDGER_FIRST = 8;

const LEDGER_FUEL_SRC = '油資同步';

function ledgerBook() { return SpreadsheetApp.openById(CONFIG.LEDGER_ID); }

function ledgerSheet() { return ledgerBook().getSheetByName(CONFIG.LEDGER_SHEET); }

/* { 飲食: ['早餐', …], …, 收入: ['薪資', …] }（快取 10 分鐘） */
function ledgerCats() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('ledger_cats');
  if (hit) return JSON.parse(hit);
  const v = ledgerBook().getSheetByName('後台設定').getRange('C1:N20').getDisplayValues();
  const out = {};
  for (let c = 0; c < v[0].length; c++) {
    const name = String(v[0][c]).trim();
    if (!name) continue;
    out[name] = [];
    for (let r = 1; r < v.length; r++) { const x = String(v[r][c]).trim(); if (x) out[name].push(x); }
  }
  try { cache.put('ledger_cats', JSON.stringify(out), 600); } catch (e) { /* ignore */ }
  return out;
}

/* 讀全部（含列號）：[{row, date, io, cat, item, amount, note, src}] */
function ledgerRows() {
  const sh = ledgerSheet();
  const n = sh.getLastRow();
  if (n < LEDGER_FIRST) return [];
  const v = sh.getRange(LEDGER_FIRST, 2, n - LEDGER_FIRST + 1, 9).getValues();
  const out = [];
  v.forEach(function (r, i) {
    if (!r[0] && r[4] === '') return;
    out.push({ row: LEDGER_FIRST + i, date: cellYmd(r[0]), io: String(r[1]), cat: String(r[2]), item: String(r[3]), amount: Number(r[4]) || 0, note: String(r[5]), src: String(r[8]) });
  });
  return out;
}

/* 找空列（中間被清掉的也會重複利用） */
function ledgerFreeRows(count) {
  const sh = ledgerSheet();
  const n = Math.max(sh.getLastRow(), LEDGER_FIRST);
  const v = sh.getRange(LEDGER_FIRST, 2, n - LEDGER_FIRST + 1, 5).getValues();
  const free = [];
  for (let i = 0; i < v.length && free.length < count; i++) if (!v[i][0] && v[i][4] === '') free.push(LEDGER_FIRST + i);
  let next = n + 1;
  while (free.length < count) free.push(next++);
  return free;
}

/* 寫入：e = {date, io, cat, item, amount, note, src}；回傳列號 */
function ledgerAdd(list) {
  const cats = ledgerCats();
  const clean = list.map(function (e) {
    let cat = String(e.cat || '').trim();
    if (!cats[cat]) cat = Object.keys(cats).filter(function (k) { return cats[k].indexOf(e.item) >= 0; })[0] || (e.io === '收入' ? '收入' : '購物');
    const io = cat === '收入' ? '收入' : (e.io === '收入' ? '收入' : '支出');
    return { date: parseYmd(String(e.date || '').slice(0, 10)) || parseYmd(logDate()), io: io, cat: cat, item: String(e.item || '其他').trim(),
      amount: Math.round(Number(String(e.amount).replace(/[^\d.]/g, ''))) || 0, note: String(e.note || '').trim(), src: e.src || 'LINE' };
  }).filter(function (e) { return e.amount > 0; });
  if (!clean.length) return [];
  const sh = ledgerSheet();
  const rows = ledgerFreeRows(clean.length);
  clean.forEach(function (e, i) {
    sh.getRange(rows[i], 2, 1, 6).setValues([[e.date, e.io, e.cat, e.item, e.amount, e.note]]);
    sh.getRange(rows[i], 10).setValue(e.src);
    e.row = rows[i];
  });
  return clean;
}

function ledgerClear(rows) {
  const sh = ledgerSheet();
  rows.forEach(function (r) {
    if (r < LEDGER_FIRST) return;
    sh.getRange(r, 2, 1, 6).clearContent();
    sh.getRange(r, 10).clearContent();
  });
}

const MONEY_SRC = '記帳本';

const MONEY_DEFAULT_TOP = [['飲食', '早餐'], ['飲食', '午餐'], ['飲食', '晚餐'], ['飲食', '飲料'], ['飲食', '點心'], ['交通', '停車'], ['購物', '日用品'], ['娛樂', '訂閱']];

function moneyZeroDays() {
  try { return JSON.parse(prop('LEDGER_ZERO') || '[]'); } catch (e) { return []; }
}

function moneyData(dateStr) {
  const d = parseYmd(String(dateStr || '').slice(0, 10)) || parseYmd(logDate());
  const key = ymd(d);
  const all = ledgerRows();
  const cats = ledgerCats();
  const mon = key.slice(0, 7);
  // 常用項目：最近 60 天用最多的 8 個
  const since = ymd(addDays(d, -60));
  const cnt = {};
  all.forEach(function (e) {
    if (e.date < since || e.src === LEDGER_FUEL_SRC || e.io === '收入') return;
    const k2 = e.cat + '｜' + e.item;
    cnt[k2] = (cnt[k2] || 0) + 1;
  });
  let top = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; }).slice(0, 8).map(function (x) { return x.split('｜'); });
  MONEY_DEFAULT_TOP.forEach(function (x) {
    if (top.length < 8 && (cats[x[0]] || []).indexOf(x[1]) >= 0 && !top.some(function (y) { return y[0] === x[0] && y[1] === x[1]; })) top.push(x);
  });
  try { CacheService.getScriptCache().put('money_top', JSON.stringify(top), 21600); } catch (e) { /* ignore */ }
  // 連續記帳天數：今天還沒記不算斷
  const days = {};
  all.forEach(function (e) { if (e.src !== LEDGER_FUEL_SRC) days[e.date] = true; });
  moneyZeroDays().forEach(function (z) { days[z] = true; });
  const today0 = parseYmd(logDate());
  let streak = 0;
  let c = days[ymd(today0)] ? today0 : addDays(today0, -1);
  while (days[ymd(c)] && streak < 999) { streak++; c = addDays(c, -1); }
  const list = all.filter(function (e) { return e.date === key; });
  const monRows = all.filter(function (e) { return e.date.slice(0, 7) === mon; });
  // 本週一～日：哪幾天有記（打勾用）
  const wk = mondayOf(today0);
  const week = [];
  for (let i = 0; i < 7; i++) {
    const x = addDays(wk, i);
    week.push({ d: '一二三四五六日'.charAt(i), done: !!days[ymd(x)], today: ymd(x) === ymd(today0), future: x > today0 });
  }
  // 本月各類別、上個月同期
  const catSum = {};
  monRows.forEach(function (e) { if (e.io === '支出') catSum[e.cat] = (catSum[e.cat] || 0) + e.amount; });
  const lm = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  const lmKey = fmt(lm, 'yyyy-MM');
  const lastSame = all.filter(function (e) { return e.date.slice(0, 7) === lmKey && Number(e.date.slice(8)) <= d.getDate() && e.io === '支出'; })
    .reduce(function (a, e) { return a + e.amount; }, 0);
  const total = Object.keys(days).length;
  const recent = [];
  for (let i = 1; i <= 7; i++) {
    const x = addDays(today0, -i), xk = ymd(x);
    recent.push({ date: xk, label: md(x), done: !!days[xk], out: all.filter(function (e) { return e.date === xk && e.io === '支出'; }).reduce(function (a, e) { return a + e.amount; }, 0) });
  }
  return {
    recent: recent,
    week: week, catSum: catSum, lastSame: lastSame, totalDays: total,
    date: key, label: md(d), isToday: key === logDate(),
    prev: ymd(addDays(d, -1)), next: key < logDate() ? ymd(addDays(d, 1)) : '',
    cats: cats, top: top,
    list: list.map(function (e) { return { row: e.row, io: e.io, cat: e.cat, item: e.item, amount: e.amount, note: e.note, src: e.src }; }),
    dayOut: list.filter(function (e) { return e.io === '支出'; }).reduce(function (a, e) { return a + e.amount; }, 0),
    monthOut: monRows.filter(function (e) { return e.io === '支出'; }).reduce(function (a, e) { return a + e.amount; }, 0),
    monthIn: monRows.filter(function (e) { return e.io === '收入'; }).reduce(function (a, e) { return a + e.amount; }, 0),
    budget: Number(prop('LEDGER_BUDGET')) || 0,
    daysInMonth: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), dayOfMonth: d.getDate(),
    streak: streak, zero: moneyZeroDays().indexOf(key) >= 0, recorded: !!days[key],
    recList: Object.keys(days).sort(),
    // 花費分析用：近 400 天每一筆（不含油資同步）[日期, 收入?1:0, 類別, 項目, 金額]
    rows: all.filter(function (e) { return e.src !== LEDGER_FUEL_SRC && e.date >= ymd(addDays(d, -400)) && e.amount; })
      .map(function (e) { return [e.date, e.io === '收入' ? 1 : 0, e.cat, e.item, e.amount]; }),
  };
}

/* 記帳小鎮：金幣照記帳紀錄算（每天 +10，連續 3/7/30 天再加碼，一週 7 天全記 +30）；蓋了什麼存在 GAME */
function gameInfo(recList) {
  let earned = 0, run = 0, best = 0, prev = null;
  const wk = {};
  arr(recList).forEach(function (k) {
    const d = parseYmd(k);
    if (!d) return;
    run = prev && Math.round((d - prev) / 86400000) === 1 ? run + 1 : 1;
    prev = d;
    if (run > best) best = run;
    earned += 10 + (run >= 3 ? 5 : 0) + (run >= 7 ? 5 : 0) + (run >= 30 ? 10 : 0);
    const m = ymd(mondayOf(d));
    wk[m] = (wk[m] || 0) + 1;
  });
  let full = 0;
  Object.keys(wk).forEach(function (m) { if (wk[m] >= 7) full++; });
  earned += full * 30;
  let state = {};
  try { state = JSON.parse(prop('GAME') || '{}'); } catch (e) { /* ignore */ }
  return { earned: earned, days: arr(recList).length, best: best, full: full, state: state, hist: prop('GAMEH') || '' };
}

function moneyUnzero(dateStr) {
  const z = moneyZeroDays().filter(function (x) { return x !== dateStr; });
  PropertiesService.getScriptProperties().setProperty('LEDGER_ZERO', JSON.stringify(z));
}

function quickPage(p) {
  if (String(p.k || '') !== dailyKey()) return HtmlService.createHtmlOutput('<p style="font-family:sans-serif;padding:24px">連結已失效，請在 LINE 傳「快速記帳」重新取得 🙏</p>');
  const cats = ledgerCats();                       // 有快取（10 分鐘）
  let top = null;
  try { top = JSON.parse(CacheService.getScriptCache().get('money_top') || 'null'); } catch (e) { /* ignore */ }
  if (!top) top = MONEY_DEFAULT_TOP.filter(function (x) { return (cats[x[0]] || []).indexOf(x[1]) >= 0; });
  const t = HtmlService.createTemplateFromFile('Quick');
  t.k = String(p.k);
  t.boot = { cats: cats, top: top, today: logDate(), yday: ymd(addDays(parseYmd(logDate()), -1)), start: p.d === 'y' ? 'y' : p.d === 'pick' ? 'pick' : '' };
  return t.evaluate().setTitle('記一筆').addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1');
}

/* 快速記一筆：寫入後只回傳那天合計 */
function quickAdd(k, e) {
  dailyCheckKey(k);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let added;
  try {
    added = ledgerAdd([{ date: e.date, io: e.cat === '收入' ? '收入' : '支出', cat: e.cat, item: e.item, amount: e.amount, note: e.note, src: MONEY_SRC }]);
    moneyUnzero(e.date);
  } finally { lock.releaseLock(); }
  const key = String(e.date || '').slice(0, 10);
  const dayOut = ledgerRows().filter(function (x) { return x.date === key && x.io === '支出'; }).reduce(function (a, x) { return a + x.amount; }, 0);
  return { row: added && added[0] ? added[0].row : 0, dayOut: dayOut };
}

function quickDel(k, row, dateStr) {
  dailyCheckKey(k);
  const r = ledgerRows().filter(function (x) { return x.row === Number(row) && x.date === dateStr; })[0];
  if (r) ledgerClear([r.row]);
  return true;
}

/* LINE「記帳」→ 記帳本按鈕 */
function moneyCard(d, headline) {
  const m = moneyData(ymd(d));
  return {
    type: 'flex', altText: '🧾 記帳本：' + (headline || '今天 $' + m.dayOut.toLocaleString()),
    contents: {
      type: 'bubble', size: 'kilo',
      header: { type: 'box', layout: 'vertical', backgroundColor: '#2F6B4F', paddingAll: '16px', contents: [
        { type: 'text', text: '🧾 PERSONAL・融の記帳', size: 'xxs', color: '#BBF7D0', weight: 'bold' },
        { type: 'text', text: m.streak ? '🔥 連續 ' + m.streak + ' 天' : '今天開始記帳吧', size: 'xl', color: '#FFFFFF', weight: 'bold', margin: 'sm' },
        { type: 'text', text: headline || '今天 $' + m.dayOut.toLocaleString() + '・本月 $' + m.monthOut.toLocaleString(), size: 'xs', color: '#D1FAE5', margin: 'sm', wrap: true },
      ] },
      body: { type: 'box', layout: 'horizontal', paddingAll: '14px', spacing: 'xs', contents: m.week.map(function (w) {
        return { type: 'box', layout: 'vertical', alignItems: 'center', contents: [
          { type: 'text', text: w.done ? '●' : '○', size: 'md', align: 'center', color: w.done ? '#16A34A' : (w.future ? '#E2E8F0' : '#CBD5E1') },
          { type: 'text', text: w.d, size: 'xxs', align: 'center', color: w.today ? '#2F6B4F' : '#94A3B8', weight: w.today ? 'bold' : 'regular' },
        ] };
      }) },
      footer: { type: 'box', layout: 'vertical', paddingAll: '12px', contents: [
        { type: 'button', style: 'primary', color: '#2F6B4F', height: 'sm', action: { type: 'uri', label: '記一筆', uri: quickUrl() } },
      ] },
    },
  };
}

/* ============================== LINE 圖表卡＋圖文選單 ============================== */
const C = { navy: '#0F2240', cyan: '#06B6D4', green: '#2F6B4F', mint: '#E8F3EC', gray: '#64748B', light: '#94A3B8', line: '#E2E8F0', red: '#DC2626', amber: '#D97706', blue: '#2563EB' };

const CAT_COLOR = { '飲食': '#F59E0B', '交通': '#3B82F6', '購物': '#EC4899', '娛樂': '#8B5CF6', '居家': '#2F6B4F', '個人': '#14B8A6', '副業': '#6366F1', '收入': '#10B981' };

function fx(text, o) { return Object.assign({ type: 'text', text: String(text == null || text === '' ? ' ' : text), wrap: true }, o || {}); }

function fbox(layout, contents, o) { return Object.assign({ type: 'box', layout: layout, contents: contents }, o || {}); }

function fsep() { return { type: 'separator', margin: 'md', color: C.line }; }

/* 共用卡片：上方色塊標題 + 內容 + 底部按鈕 */
function fcard(o) {
  const b = {
    type: 'bubble', size: 'mega',
    header: fbox('vertical', [
      fx(o.eyebrow, { size: 'xxs', color: o.money ? '#BBF7D0' : '#67E8F9', weight: 'bold' }),
      fx(o.title, { size: 'xl', color: '#FFFFFF', weight: 'bold', margin: 'sm' }),
    ].concat(o.sub ? [fx(o.sub, { size: 'xs', color: o.money ? '#D1FAE5' : '#CBD5E1', margin: 'sm' })] : []),
    { backgroundColor: o.money ? C.green : C.navy, paddingAll: '16px' }),
    body: fbox('vertical', o.body, { paddingAll: '16px', spacing: 'sm' }),
  };
  if (o.hero) b.hero = o.hero;
  if (o.button) b.footer = fbox('vertical', [{ type: 'button', style: 'primary', height: 'sm', color: o.money ? C.green : C.navy, action: o.button }], { paddingAll: '12px' });
  return { type: 'flex', altText: o.alt || o.title, contents: b };
}

/* 一段比例條：parts = [{w, color}] */
function fstack(parts, h) {
  const ok = parts.filter(function (p) { return p.w > 0; });
  if (!ok.length) return fbox('vertical', [], { height: h || '10px', backgroundColor: C.line, cornerRadius: '5px' });
  return fbox('horizontal', ok.map(function (p) {
    return fbox('vertical', [], { flex: Math.max(1, Math.round(p.w)), backgroundColor: p.color, height: h || '10px' });
  }), { cornerRadius: '5px', spacing: 'none', margin: 'md' });
}

function fpill(text, color, bg) {
  return fbox('vertical', [fx(text, { size: 'xxs', color: color, weight: 'bold', align: 'center', wrap: false })],
    { backgroundColor: bg, cornerRadius: '10px', paddingStart: '8px', paddingEnd: '8px', paddingTop: '2px', paddingBottom: '2px', flex: 0 });
}

function fempty(t) { return fx(t, { size: 'sm', color: C.gray }); }

/* ---------- 💼 待辦清單 ---------- */
function cardTodo() {
  const key = ymd(today());
  const groups = { urg: [], today: [], later: [], none: [] };
  listOpenTasks().forEach(function (tk) {
    const due = taskDue(tk);
    // 日期＝排那天去，不是期限；急不急由自己標 🔴
    (/^\s*🔴/.test(tk.title) ? groups.urg : due === key ? groups.today : due > key ? groups.later : groups.none).push({ tk: tk, due: due });
  });
  groups.later.sort(function (a, b) { return a.due < b.due ? -1 : 1; });
  const meta = [['urg', '急件', C.red], ['today', '今天排的', C.cyan], ['later', '之後排的', C.blue], ['none', '沒排／排過', C.light]];
  const total = meta.reduce(function (a, m) { return a + groups[m[0]].length; }, 0);
  const body = [
    fbox('horizontal', meta.map(function (m) {
      return fbox('vertical', [fx(groups[m[0]].length, { size: 'xl', weight: 'bold', color: m[2], align: 'center' }), fx(m[1], { size: 'xxs', color: C.gray, align: 'center' })]);
    })),
    fstack(meta.map(function (m) { return { w: groups[m[0]].length, color: m[2] }; })),
  ];
  let shown = 0;
  meta.forEach(function (m) {
    const list = groups[m[0]];
    if (!list.length) return;
    body.push(fsep());
    body.push(fx(m[1], { size: 'xs', color: m[2], weight: 'bold', margin: 'md' }));
    list.forEach(function (x) {
      if (shown >= 14) return;
      shown++;
      const mm = /^\s*(🔴\s*)?\[([^\]]+)\]\s*(.*)$/.exec(x.tk.title);
      const cust = mm ? mm[2] : '';
      const title = mm ? (mm[1] ? '🔴 ' : '') + mm[3] : x.tk.title;
      body.push(fbox('horizontal', [
        fbox('vertical', [], { width: '6px', height: '6px', cornerRadius: '3px', backgroundColor: m[2], offsetTop: '7px', flex: 0 }),
        fbox('vertical', [fx(title, { size: 'sm', color: C.navy })].concat(cust ? [fx(cust, { size: 'xxs', color: C.gray })] : []), { flex: 1 }),
        fx(x.due ? fmt(parseYmd(x.due), 'M/d') : '', { size: 'xs', color: C.gray, align: 'end', flex: 0 }),
      ], { spacing: 'md', margin: 'sm' }));
    });
  });
  if (shown < total) body.push(fx('…還有 ' + (total - shown) + ' 件，到工作整理區看全部', { size: 'xs', color: C.gray, margin: 'md' }));
  if (!total) body.push(fempty('目前沒有未完成的待辦 🎉'));
  return fcard({ eyebrow: 'TODO・待辦', button: { type: 'uri', label: '到工作整理區', uri: appUrl() }, title: '待辦 ' + total + ' 件', sub: '更新 ' + fmt(new Date(), 'M/d HH:mm'), body: body, alt: '待辦清單 ' + total + ' 件' });
}

/* ---------- 💼 機台狀況 ---------- */
function machineTone(st) {
  if (/故障|壞|停機|卡關/.test(st)) return [C.red, '#FEE2E2'];
  if (/測試|待確認|等|調/.test(st)) return [C.amber, '#FEF3C7'];
  if (/閒置|倉庫|還/.test(st)) return [C.gray, '#F1F5F9'];
  return ['#047857', '#D1FAE5'];
}

function cardMachines() {
  const rows = machineRows();
  const byCust = {};
  rows.forEach(function (m) { (byCust[m[0]] = byCust[m[0]] || []).push(m); });
  const body = [];
  Object.keys(byCust).forEach(function (c, i) {
    if (i) body.push(fsep());
    body.push(fx(c + '　' + byCust[c].length + ' 台', { size: 'sm', weight: 'bold', color: C.navy, margin: i ? 'md' : 'none' }));
    byCust[c].forEach(function (m) {
      const tone = machineTone(m[5]);
      const short = String(m[5]).replace(/（.*?）|\(.*?\)/g, '') || '—';
      body.push(fbox('horizontal', [
        fbox('vertical', [fx(machineLabel(m), { size: 'sm', color: C.navy }), fx(m[4] + (m[6] ? '・' + m[6] : ''), { size: 'xxs', color: C.gray })], { flex: 1 }),
        fpill(short, tone[0], tone[1]),
      ], { spacing: 'md', margin: 'sm', alignItems: 'center' }));
    });
  });
  if (!rows.length) body.push(fempty('機台清單是空的'));
  return fcard({ eyebrow: 'MACHINES・機台狀況', title: rows.length + ' 台機台', sub: '資料來自試算表「機台清單」', body: body, alt: '機台狀況' });
}

/* ---------- 💼 本週工作 ---------- */
function vbars(vals, labels, color, hiIdx, fmtVal) {
  const max = Math.max.apply(null, vals.concat([1]));
  return fbox('horizontal', vals.map(function (v, i) {
    const h = Math.max(4, Math.round(v / max * 90));
    return fbox('vertical', [
      fx(v ? fmtVal(v) : '', { size: 'xxs', color: C.gray, align: 'center', wrap: false }),
      fbox('vertical', [], { height: h + 'px', backgroundColor: v ? (i === hiIdx ? color : color + '99') : C.line, cornerRadius: '4px', margin: 'xs' }),
      fx(labels[i], { size: 'xxs', color: i === hiIdx ? C.navy : C.gray, align: 'center', weight: i === hiIdx ? 'bold' : 'regular', margin: 'xs' }),
    ], { justifyContent: 'flex-end', flex: 1 });
  }), { height: '140px', spacing: 'sm', alignItems: 'flex-end' });
}

function cardWeekWork() {
  const t = today();
  const mon = mondayOf(t);
  const rows = logRows().filter(function (r) { const d = cellYmd(r[0]); return r[2] && d >= ymd(mon) && d <= ymd(addDays(mon, 6)); });
  const per = [0, 0, 0, 0, 0, 0, 0];
  const types = {};
  const custs = {};
  rows.forEach(function (r) {
    per[Math.round((parseYmd(cellYmd(r[0])) - mon) / 86400000)]++;
    const ty = r[7] || '其他'; types[ty] = (types[ty] || 0) + 1;
    if (r[1]) custs[r[1]] = (custs[r[1]] || 0) + 1;
  });
  const TC = { '維修': C.red, '保養': '#047857', '安裝／調機': C.blue, '會議／討論': '#8B5CF6', '行政／報告': C.light, '其他': '#CBD5E1' };
  const tk = Object.keys(types).sort(function (a, b) { return types[b] - types[a]; });
  const body = [
    vbars(per, ['一', '二', '三', '四', '五', '六', '日'], C.cyan, (dow(t) + 6) % 7, function (v) { return v; }),
    fsep(),
    fx('工作類型', { size: 'xs', color: C.gray, weight: 'bold', margin: 'md' }),
    fstack(tk.map(function (k) { return { w: types[k], color: TC[k] || '#CBD5E1' }; })),
  ].concat(tk.map(function (k) {
    return fbox('horizontal', [
      fbox('vertical', [], { width: '8px', height: '8px', cornerRadius: '4px', backgroundColor: TC[k] || '#CBD5E1', offsetTop: '5px', flex: 0 }),
      fx(k, { size: 'sm', color: C.navy, flex: 1 }), fx(types[k] + ' 筆', { size: 'sm', color: C.gray, align: 'end', flex: 0 }),
    ], { spacing: 'md' });
  }));
  if (Object.keys(custs).length) {
    body.push(fsep());
    body.push(fx('客戶：' + Object.keys(custs).sort(function (a, b) { return custs[b] - custs[a]; }).map(function (c) { return c + ' ' + custs[c]; }).join('・'), { size: 'xs', color: C.gray, margin: 'md' }));
  }
  if (!rows.length) body.push(fempty('這週還沒有工作紀錄'));
  return fcard({ eyebrow: 'WEEKLY・本週工作', title: rows.length + ' 筆紀錄', sub: md(mon) + '～' + md(addDays(mon, 6)), body: body, alt: '本週工作 ' + rows.length + ' 筆', button: { type: 'uri', label: '打開工作整理區', uri: appUrl('today') } });
}

/* ---------- 🧾 本月開銷（圓餅圖） ---------- */
function pieUrl(vals, colors, center) {
  const conf = "{type:'doughnut',data:{datasets:[{data:[" + vals.join(',') + "],backgroundColor:['" + colors.join("','") + "'],borderWidth:3,borderColor:'#fff'}]}," +
    "options:{cutoutPercentage:58,legend:{display:false},plugins:{datalabels:{color:'#fff',font:{size:22,weight:'bold'},formatter:(v,c)=>{const s=c.dataset.data.reduce((a,b)=>a+b,0);return v/s<0.06?'':Math.round(v/s*100)+'%'}}," +
    "doughnutlabel:{labels:[{text:'" + center + "',font:{size:34,weight:'bold'},color:'#1F2D24'},{text:'TOTAL',font:{size:14},color:'#667267'}]}}}}";
  return 'https://quickchart.io/chart?w=500&h=500&bkg=white&devicePixelRatio=2&c=' + encodeURIComponent(conf);
}

function cardMonthSpend() {
  const t = parseYmd(logDate());
  const m = moneyData(ymd(t));
  const cats = Object.keys(m.catSum).sort(function (a, b) { return m.catSum[b] - m.catSum[a]; });
  const total = m.monthOut;
  const body = [
    fbox('horizontal', [
      fbox('vertical', [fx('本月支出', { size: 'xs', color: C.gray }), fx('$' + total.toLocaleString(), { size: 'xxl', weight: 'bold', color: '#1F2D24' })]),
      m.lastSame ? fbox('vertical', [fpill((total >= m.lastSame ? '比上月同期 +' : '比上月同期 −') + Math.abs(Math.round((total - m.lastSame) / m.lastSame * 100)) + '%',
        total >= m.lastSame ? '#92400E' : C.green, total >= m.lastSame ? '#FEF3C7' : C.mint)], { justifyContent: 'center', flex: 0 }) : fbox('vertical', [], { flex: 0 }),
    ]),
  ];
  cats.forEach(function (c) {
    const pct = total ? Math.round(m.catSum[c] / total * 100) : 0;
    body.push(fbox('horizontal', [
      fbox('vertical', [], { width: '10px', height: '10px', cornerRadius: '5px', backgroundColor: CAT_COLOR[c] || '#94A3B8', offsetTop: '4px', flex: 0 }),
      fx(c, { size: 'sm', color: '#1F2D24', flex: 2 }),
      fx(pct + '%', { size: 'sm', color: C.gray, align: 'end', flex: 1 }),
      fx('$' + m.catSum[c].toLocaleString(), { size: 'sm', weight: 'bold', color: '#1F2D24', align: 'end', flex: 2 }),
    ], { spacing: 'md', margin: 'md' }));
  });
  if (m.budget) {
    const left = m.budget - total;
    body.push(fsep());
    body.push(fstack([{ w: Math.min(total, m.budget), color: left < 0 ? C.amber : C.green }, { w: Math.max(0, left), color: C.line }]));
    body.push(fx('預算 $' + m.budget.toLocaleString() + '・' + (left >= 0 ? '剩 $' + left.toLocaleString() : '超出 $' + (-left).toLocaleString()), { size: 'xs', color: C.gray, margin: 'sm' }));
  }
  if (!cats.length) body.push(fempty('這個月還沒有支出紀錄'));
  const hero = cats.length ? { type: 'image', url: pieUrl(cats.map(function (c) { return m.catSum[c]; }), cats.map(function (c) { return CAT_COLOR[c] || '#94A3B8'; }), '$' + total.toLocaleString()), size: 'full', aspectRatio: '1:1', aspectMode: 'fit', backgroundColor: '#FFFFFF' } : null;
  return fcard({ money: true, eyebrow: 'MONTHLY・本月開銷', title: (t.getMonth() + 1) + ' 月花在哪', sub: '截至 ' + md(t) + '・🔥 連續 ' + m.streak + ' 天', hero: hero, body: body, alt: (t.getMonth() + 1) + ' 月支出 $' + total.toLocaleString(), button: { type: 'uri', label: '記一筆', uri: quickUrl() } });
}

/* ---------- 🧾 今天花費 ---------- */
function cardTodaySpend() {
  const m = moneyData(logDate());
  const body = m.list.length ? m.list.map(function (e) {
    return fbox('horizontal', [
      fbox('vertical', [], { width: '8px', height: '8px', cornerRadius: '4px', backgroundColor: CAT_COLOR[e.cat] || '#94A3B8', offsetTop: '6px', flex: 0 }),
      fbox('vertical', [fx(e.item, { size: 'sm', color: '#1F2D24' })].concat(e.note ? [fx(e.note, { size: 'xxs', color: C.gray })] : []), { flex: 1 }),
      fx((e.io === '收入' ? '+' : '') + '$' + e.amount.toLocaleString(), { size: 'sm', weight: 'bold', color: e.io === '收入' ? '#047857' : '#1F2D24', align: 'end', flex: 0 }),
    ], { spacing: 'md', margin: 'sm' });
  }) : [fempty(m.zero ? '今天標記沒花錢 👍' : '今天還沒記帳')];
  return fcard({ money: true, eyebrow: 'TODAY・今天花費', title: '$' + m.dayOut.toLocaleString(), sub: m.list.length + ' 筆・本月 $' + m.monthOut.toLocaleString(), body: body, alt: '今天花費 $' + m.dayOut, button: { type: 'uri', label: '記一筆', uri: quickUrl() } });
}

/* ---------- 🧾 近 7 天 ---------- */
function card7Days() {
  const t = parseYmd(logDate());
  const all = ledgerRows();
  const vals = [], labels = [];
  for (let i = 6; i >= 0; i--) {
    const k = ymd(addDays(t, -i));
    vals.push(all.filter(function (e) { return e.date === k && e.io === '支出'; }).reduce(function (a, e) { return a + e.amount; }, 0));
    labels.push(i === 0 ? '今天' : fmt(addDays(t, -i), 'M/d'));
  }
  const sum = vals.reduce(function (a, b) { return a + b; }, 0);
  const body = [
    vbars(vals, labels, C.green, 6, function (v) { return v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v; }),
    fsep(),
    fbox('horizontal', [fx('7 天合計', { size: 'sm', color: C.gray }), fx('$' + sum.toLocaleString(), { size: 'sm', weight: 'bold', align: 'end' })], { margin: 'md' }),
    fbox('horizontal', [fx('平均每天', { size: 'sm', color: C.gray }), fx('$' + Math.round(sum / 7).toLocaleString(), { size: 'sm', weight: 'bold', align: 'end' })]),
  ];
  return fcard({ money: true, eyebrow: 'LAST 7 DAYS・近 7 天', title: '$' + sum.toLocaleString(), sub: md(addDays(t, -6)) + '～' + md(t), body: body, alt: '近 7 天支出 $' + sum });
}

/* ---------- 🧾 預算進度 ---------- */
function cardBudget() {
  const t = parseYmd(logDate());
  const m = moneyData(ymd(t));
  if (!m.budget) {
    return fcard({ money: true, eyebrow: 'BUDGET・預算', title: '還沒設定預算', sub: '在「融の記帳」試算表設定每月預算（或跟我說）', body: [fempty('設定之後，這裡會顯示用了多少、每天還能花多少、月底預估')], button: { type: 'uri', label: '記一筆', uri: quickUrl() } });
  }
  const left = m.budget - m.monthOut;
  const daysLeft = m.daysInMonth - m.dayOfMonth + 1;
  const proj = Math.round(m.monthOut / m.dayOfMonth * m.daysInMonth);
  const pct = Math.round(m.monthOut / m.budget * 100);
  const body = [
    fbox('horizontal', [fx(pct + '%', { size: '3xl', weight: 'bold', color: left < 0 ? C.amber : C.green }), fx('已用 $' + m.monthOut.toLocaleString() + '\n預算 $' + m.budget.toLocaleString(), { size: 'xs', color: C.gray, align: 'end', gravity: 'center' })]),
    fstack([{ w: Math.min(m.monthOut, m.budget), color: left < 0 ? C.amber : C.green }, { w: Math.max(0, left), color: C.line }], '14px'),
    fsep(),
    fbox('horizontal', [fx('每天還能花', { size: 'sm', color: C.gray }), fx(left > 0 ? '$' + Math.floor(left / daysLeft).toLocaleString() : '$0', { size: 'sm', weight: 'bold', align: 'end' })], { margin: 'md' }),
    fbox('horizontal', [fx('剩下天數', { size: 'sm', color: C.gray }), fx(daysLeft + ' 天', { size: 'sm', weight: 'bold', align: 'end' })]),
    fbox('horizontal', [fx('照這速度月底會花', { size: 'sm', color: C.gray }), fx('$' + proj.toLocaleString(), { size: 'sm', weight: 'bold', align: 'end', color: proj > m.budget ? C.amber : '#1F2D24' })]),
    fx(proj > m.budget ? '⚠️ 會超出約 $' + (proj - m.budget).toLocaleString() + '，後面幾天收斂一點' : '👍 照這樣會在預算內', { size: 'xs', color: proj > m.budget ? '#92400E' : C.green, margin: 'md' }),
  ];
  return fcard({ money: true, eyebrow: 'BUDGET・預算進度', title: left >= 0 ? '還剩 $' + left.toLocaleString() : '超出 $' + (-left).toLocaleString(), sub: (t.getMonth() + 1) + ' 月・第 ' + m.dayOfMonth + ' 天', body: body, alt: '預算進度 ' + pct + '%' });
}

/* ---------- 💼 行程（今天／本週）＝ 事項的到期日＋油資表上的目的地 ---------- */
function cardSchedule(week) {
  const t = today();
  const s = week ? mondayOf(t) : t;
  const e = week ? addDays(s, 6) : t;
  const periods = fuelPeriods();
  const body = [];
  let count = 0;
  for (let d = s; d <= e; d = addDays(d, 1)) {
    const k = ymd(d);
    const tasks = listOpenTasks().filter(function (tk) { return taskDue(tk) === k; });
    let dest = '';
    try { const loc = fuelRow(d, periods); if (loc) dest = normDest(loc.sheet.getRange(loc.row, 2).getValue()); } catch (err) { /* ignore */ }
    if (isRest(dest)) dest = '';
    if (!tasks.length && !dest) continue;
    if (week) body.push(fx(md(d) + (k === ymd(t) ? '　今天' : ''), { size: 'xs', weight: 'bold', color: k === ymd(t) ? C.cyan : C.gray, margin: body.length ? 'lg' : 'none' }));
    if (dest) body.push(fbox('horizontal', [fx('📍', { size: 'sm', flex: 0 }), fx(dest, { size: 'sm', color: C.navy, weight: 'bold' })], { spacing: 'md', margin: 'sm' }));
    tasks.forEach(function (tk) {
      count++;
      body.push(fbox('horizontal', [fx('•', { size: 'xs', color: C.cyan, weight: 'bold', flex: 0, wrap: false }), fx(tk.title, { size: 'sm', color: C.navy })], { spacing: 'md', margin: 'sm' }));
    });
  }
  if (!body.length) body.push(fempty(week ? '這週沒有排事項' : '今天沒有排事項'));
  return fcard({ eyebrow: week ? 'THIS WEEK・本週行程' : 'TODAY・今天行程', title: week ? md(s) + '～' + md(e) : md(t), sub: count + ' 件事項', body: body,
    alt: (week ? '本週' : '今天') + '行程', button: { type: 'uri', label: '到工作整理區排', uri: appUrl() } });
}

/* ---------- 🧾 本月明細 ---------- */
function cardMonthDetail() {
  const key = logDate();
  const rows = ledgerRows().filter(function (e) { return e.date.slice(0, 7) === key.slice(0, 7) && e.src !== LEDGER_FUEL_SRC; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  const body = rows.slice(0, 20).map(function (e) {
    return fbox('horizontal', [
      fx(fmt(parseYmd(e.date), 'M/d'), { size: 'xs', color: C.gray, flex: 0, wrap: false }),
      fx(e.item + (e.note ? '・' + e.note : ''), { size: 'sm', color: '#1F2D24', flex: 1 }),
      fx((e.io === '收入' ? '+' : '') + '$' + e.amount.toLocaleString(), { size: 'sm', weight: 'bold', color: e.io === '收入' ? '#047857' : '#1F2D24', align: 'end', flex: 0 }),
    ], { spacing: 'md', margin: 'sm' });
  });
  if (rows.length > 20) body.push(fx('…還有 ' + (rows.length - 20) + ' 筆，在「融の記帳」試算表看全部', { size: 'xs', color: C.gray, margin: 'md' }));
  if (!rows.length) body.push(fempty('這個月還沒有紀錄'));
  const out = rows.filter(function (e) { return e.io === '支出'; }).reduce(function (a, e) { return a + e.amount; }, 0);
  return fcard({ money: true, eyebrow: 'DETAIL・本月明細', title: '$' + out.toLocaleString(), sub: rows.length + ' 筆', body: body, alt: '本月明細', button: { type: 'uri', label: '補記一筆', uri: quickUrl('pick') } });
}

const MENU_CARDS = {
  '待辦清單': cardTodo, '待辦': cardTodo, '今天行程': function () { return cardSchedule(false); }, '本週行程': function () { return cardSchedule(true); },
  '機台狀況': cardMachines, '本週工作': cardWeekWork, '週末去哪': weekendCard, '週末好去處': weekendCard,
  '本月開銷': cardMonthSpend, '今天花費': cardTodaySpend, '近7天花費': card7Days, '近7天': card7Days, '預算進度': cardBudget, '本月明細': cardMonthDetail, '明細統計': cardMonthDetail,
};
function menuCard(text) {
  const fn = MENU_CARDS[String(text || '').replace(/[\s？?！!。・]/g, '')];
  if (!fn) return null;
  try { return fn(); } catch (err) { console.warn('圖表卡片失敗：' + err); return null; }
}

/* ---------- 圖文選單：先新增「選單圖片.gs」，再執行一次 setupRichMenu ---------- */
function setupRichMenu() {
  const api = function (method, path, body, host) {
    const res = UrlFetchApp.fetch((host || 'https://api.line.me') + path, {
      method: method, contentType: 'application/json', headers: { Authorization: 'Bearer ' + prop('LINE_TOKEN') },
      payload: body ? JSON.stringify(body) : undefined, muteHttpExceptions: true,
    });
    if (res.getResponseCode() >= 300 && method !== 'delete') throw new Error(path + ' → ' + res.getResponseCode() + ' ' + res.getContentText());
    return res.getContentText() ? JSON.parse(res.getContentText()) : {};
  };
  // 圖片放在「選單圖片.gs」（1250×843 JPG），不需要雲端硬碟
  if (typeof RICHMENU_IMG === 'undefined') throw new Error('找不到「選單圖片.gs」，請先新增那個檔案');
  const SC = 0.5; // 版面用 2500×1686 計算，實際圖片是一半大小
  const scaleAreas = function (areas) {
    return areas.map(function (a) {
      const b = a.bounds;
      const x = Math.round(b.x * SC), y = Math.round(b.y * SC);
      return { bounds: { x: x, y: y, width: Math.min(1250, Math.round((b.x + b.width) * SC)) - x, height: Math.min(843, Math.round((b.y + b.height) * SC)) - y }, action: a.action };
    });
  };
  // 清掉舊的
  ['today', 'work', 'money'].forEach(function (a) { api('delete', '/v2/bot/richmenu/alias/' + a); });
  (api('get', '/v2/bot/richmenu/list').richmenus || []).forEach(function (m) { api('delete', '/v2/bot/richmenu/' + m.richMenuId); });

  // 三頁：今日（每天必用）｜記帳｜工作。版面要和選單圖片一致
  const W = 2500, H = 1686, TAB = 250;
  const tabs = ['today', 'money', 'work'].map(function (a, i) {
    const x = Math.round(i * W / 3);
    return { bounds: { x: x, y: 0, width: Math.round((i + 1) * W / 3) - x, height: TAB }, action: { type: 'richmenuswitch', richMenuAliasId: a, data: 'tab=' + a } };
  });
  const cell = function (x0, y0, x1, y1, a) { return { bounds: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, action: a }; };
  const grid = function (acts) { // 2 排 × 3 格
    const bh = Math.floor((H - TAB) / 2);
    return acts.map(function (a, i) {
      const c = i % 3, r = Math.floor(i / 3);
      return cell(Math.round(c * W / 3), TAB + r * bh, Math.round((c + 1) * W / 3), r ? H : TAB + bh, a);
    });
  };
  const msg = function (t) { return { type: 'message', text: t }; };
  const BIG = 1150; // 今日頁：上面兩個大按鈕到 y=1150，下面一排三個小按鈕
  const menus = {
    today: { name: '今日', chatBarText: '⭐ 今日', areas: tabs.concat([
      cell(0, TAB, W / 2, BIG, { type: 'uri', uri: quickUrl() }),
      cell(W / 2, TAB, W, BIG, { type: 'uri', uri: appUrl('today') }),
      cell(0, BIG, Math.round(W / 3), H, msg('今天花費')),
      cell(Math.round(W / 3), BIG, Math.round(2 * W / 3), H, msg('待辦清單')),
      cell(Math.round(2 * W / 3), BIG, W, H, msg('今天行程')),
    ]) },
    money: { name: '記帳', chatBarText: '🧾 記帳', areas: tabs.concat(grid([
      msg('本月開銷'), msg('近7天花費'), msg('今天花費'),
      { type: 'uri', uri: quickUrl('y') }, { type: 'uri', uri: quickUrl('pick') }, msg('本月明細')])) },
    work: { name: '工作', chatBarText: '💼 工作', areas: tabs.concat(grid([
      msg('今天行程'), msg('本週行程'), msg('待辦清單'), msg('機台狀況'), msg('本週工作'), { type: 'uri', uri: appUrl('today') }])) },
  };
  const ids = {};
  Object.keys(menus).forEach(function (k) {
    const m = menus[k];
    const id = api('post', '/v2/bot/richmenu', { size: { width: 1250, height: 843 }, selected: true, name: m.name, chatBarText: m.chatBarText, areas: scaleAreas(m.areas) }).richMenuId;
    const up = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/richmenu/' + id + '/content', {
      method: 'post', contentType: 'image/jpeg', headers: { Authorization: 'Bearer ' + prop('LINE_TOKEN') }, payload: Utilities.base64Decode(RICHMENU_IMG[k]), muteHttpExceptions: true,
    });
    if (up.getResponseCode() !== 200) throw new Error('上傳選單圖片失敗：' + up.getContentText());
    api('post', '/v2/bot/richmenu/alias', { richMenuAliasId: k, richMenuId: id });
    ids[k] = id;
  });
  api('post', '/v2/bot/user/all/richmenu/' + ids.today);
  console.log('圖文選單完成 ✅ 今日／記帳／工作 三頁');
}

/* ============================== 推播：08:00 早安卡、20:30 晚安卡、週四週末好去處 ============================== */
const PLACES = { // 天氣用的座標（約略位置，不對可以改）
  '台中': [24.1477, 120.6736], '美光': [24.31, 120.71], '菱生': [24.21, 120.70], '矽品': [24.21, 120.69],
  '力成': [24.90, 121.04], 'GIS': [24.70, 120.88],
};

/* ---------- 天氣（open-meteo，免費免金鑰） ---------- */
const WX = { 0: ['☀️', '晴'], 1: ['🌤', '晴時多雲'], 2: ['⛅', '多雲'], 3: ['☁️', '陰'], 45: ['🌫', '霧'], 48: ['🌫', '霧'], 51: ['🌦', '毛毛雨'], 53: ['🌦', '毛毛雨'], 55: ['🌧', '小雨'],
  61: ['🌧', '小雨'], 63: ['🌧', '中雨'], 65: ['🌧', '大雨'], 80: ['🌦', '陣雨'], 81: ['🌧', '陣雨'], 82: ['⛈', '大陣雨'], 95: ['⛈', '雷雨'], 96: ['⛈', '雷雨'], 99: ['⛈', '雷雨'] };

function weatherFor(names, dayOffset) {
  const reqs = names.map(function (n) {
    const p = PLACES[n];
    return { url: 'https://api.open-meteo.com/v1/forecast?latitude=' + p[0] + '&longitude=' + p[1] +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTaipei&forecast_days=3', muteHttpExceptions: true };
  });
  return UrlFetchApp.fetchAll(reqs).map(function (r, i) {
    try {
      const d = JSON.parse(r.getContentText()).daily;
      const k = dayOffset || 0;
      const w = WX[d.weather_code[k]] || ['🌡', ''];
      return { name: names[i], icon: w[0], text: w[1], hi: Math.round(d.temperature_2m_max[k]), lo: Math.round(d.temperature_2m_min[k]), rain: d.precipitation_probability_max[k] || 0 };
    } catch (e) { return null; }
  }).filter(Boolean);
}

/* ---------- 新聞（Google 新聞 RSS） ---------- */
function newsItems(query, hours, max) {
  const url = query ? 'https://news.google.com/rss/search?q=' + encodeURIComponent(query) + '&hl=zh-TW&gl=TW&ceid=TW:zh-Hant'
    : 'https://news.google.com/rss?hl=zh-TW&gl=TW&ceid=TW:zh-Hant'; // 沒給關鍵字＝Google 新聞台灣頭條
  try {
    const xml = XmlService.parse(UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText());
    const since = Date.now() - (hours || 16) * 3600000;
    return xml.getRootElement().getChild('channel').getChildren('item').map(function (it) {
      return { t: it.getChildText('title'), d: new Date(it.getChildText('pubDate')).getTime(), s: it.getChildText('source') || '', u: it.getChildText('link') || '' };
    }).filter(function (x) { return x.d >= since; }).slice(0, max || 15);
  } catch (e) { console.warn('新聞抓取失敗：' + e); return []; }
}

/* ---------- 每日一句工作英文（不花 token） ---------- */
const ENGLISH = [
  ['Could you please advise the lead time?', '請問交期多久？', 'advise = 告知（比 tell 正式）', '問原廠零件多久到'],
  ['We are still waiting for the spare part.', '我們還在等備品。', 'still waiting = 還在等，催貨萬用', '催 TEPLA 補件'],
  ['Please find attached the service report.', '附件是服務報告。', 'Please find attached = 附件請查收', '寄報告給客戶、主管'],
  ['The issue has been resolved.', '問題已經解決了。', 'resolved = 解決（比 fixed 正式）', '回報維修結果'],
  ['Could you check the root cause?', '可以幫忙查根本原因嗎？', 'root cause = 根本原因', '請原廠分析故障'],
  ['The machine is down.', '機台停機了。', 'down = 當機／停機', '緊急通報'],
  ['We need your support on site.', '我們需要你到現場支援。', 'on site = 在現場', '請原廠工程師來台'],
  ['Please expedite the shipment.', '請加快出貨。', 'expedite = 加速處理，催貨必備', '客戶在催的時候'],
  ['Let me double-check and get back to you.', '我再確認一下回覆你。', 'get back to you = 之後回覆你', '不確定答案時先回'],
  ['Could you share the latest software version?', '可以提供最新軟體版本嗎？', 'latest = 最新的', '問 Jan 軟體更新'],
  ['The customer is pushing for an update.', '客戶在催進度。', 'push for = 催促、施壓要求', '跟原廠說客戶很急'],
  ['Is it covered under warranty?', '這在保固範圍內嗎？', 'covered under warranty = 保固涵蓋', '判斷要不要報價'],
  ['Please confirm the part number.', '請確認料號。', 'part number (P/N) = 料號', '訂零件前確認'],
  ['We replaced the vacuum pump.', '我們更換了真空泵。', 'replace = 更換', '寫服務報告'],
  ['The error occurs intermittently.', '錯誤是間歇性發生的。', 'intermittently = 時有時無', '描述難抓的故障'],
  ['Could we schedule a call this week?', '這週可以約個電話會議嗎？', 'schedule a call = 約通話', '約德國原廠開會'],
  ['Sorry for the late reply.', '抱歉晚回覆了。', '最常用開頭，自然不卑微', '隔幾天才回信時'],
  ['As discussed, …', '如同我們討論的…', 'As discussed = 承上次討論', '會後寄 email 開頭'],
  ['Please let me know if you need anything else.', '還需要什麼再跟我說。', 'email 結尾萬用句', '結束一封信'],
  ['The parameters have been adjusted.', '參數已經調整好了。', 'parameter = 參數', '調機後回報'],
  ['We are running a test now.', '我們正在跑測試。', 'run a test = 跑測試', '回報目前進度'],
  ['Could you send us a quotation?', '可以給我們報價嗎？', 'quotation = 報價單', '跟原廠要報價'],
  ['The delivery has been delayed.', '交貨延遲了。', 'delayed = 延遲', '通知客戶延後'],
  ['What is the estimated arrival date?', '預計幾號到？', 'ETA = estimated time of arrival', '追零件到貨日'],
  ['We need to escalate this issue.', '這個問題需要往上呈報。', 'escalate = 升級處理（找主管）', '卡太久要找上層'],
  ['The machine passed the acceptance test.', '機台通過驗收測試了。', 'acceptance test = 驗收', '新機安裝完成'],
  ['Please refer to the attached photos.', '請參考附件照片。', 'refer to = 參考', '描述故障時附圖'],
  ['Could you clarify this point?', '這一點可以說明清楚一點嗎？', 'clarify = 釐清', '看不懂原廠回覆時'],
  ['We will arrange a visit next week.', '我們下週安排拜訪。', 'arrange = 安排', '約客戶到廠'],
  ['Thank you for your quick response.', '謝謝你這麼快回覆。', 'quick response = 快速回覆', '感謝原廠／客戶'],
];

function englishOfDay() {
  const n = Math.floor((today().getTime() / 86400000)) % ENGLISH.length;
  return ENGLISH[n];
}

/* ---------- 早安卡 ---------- */
function bubble(color, eyebrow, title, sub, contents, eyeColor) {
  return { type: 'bubble', size: 'kilo',
    header: fbox('vertical', [fx(eyebrow, { size: 'xxs', color: eyeColor || '#CBD5E1', weight: 'bold' }), fx(title, { size: 'lg', color: '#FFFFFF', weight: 'bold', margin: 'xs' })]
      .concat(sub ? [fx(sub, { size: 'xxs', color: '#CBD5E1', margin: 'xs' })] : []), { backgroundColor: color, paddingAll: '14px' }),
    body: fbox('vertical', contents, { paddingAll: '14px', spacing: 'sm' }) };
}

function morningCard() {
  const t = today();
  const bubbles = [];
  // 1. 今天：天氣＋行程＋待辦
  const places = todayPlaces();
  const wx = weatherFor(places, 0);
  const main = wx[0];
  const rows = [];
  if (main) {
    rows.push(fbox('horizontal', [
      fx(main.icon, { size: '3xl', flex: 0, wrap: false }),
      fbox('vertical', [fx(main.lo + '°–' + main.hi + '°', { size: 'xl', weight: 'bold', color: C.navy }), fx(main.text + '・降雨 ' + main.rain + '%', { size: 'xs', color: C.gray })], { justifyContent: 'center' }),
    ], { spacing: 'md' }));
    wx.slice(1).forEach(function (w) {
      rows.push(fbox('horizontal', [fx(w.name, { size: 'xs', color: C.gray, flex: 2 }), fx(w.icon + ' ' + w.lo + '–' + w.hi + '°', { size: 'xs', flex: 3 }), fx('☔ ' + w.rain + '%', { size: 'xs', color: w.rain >= 50 ? C.blue : C.gray, align: 'end', flex: 2 })]));
    });
    const rainy = wx.some(function (w) { return w.rain >= 50; });
    rows.push(fx(rainy ? '☂️ 記得帶傘，車上放一把' : main.hi >= 30 ? '🥵 很熱，多喝水' : main.lo <= 15 ? '🧥 有點冷，帶件外套' : '👍 適合出門', { size: 'xs', color: rainy ? C.blue : C.gray, margin: 'sm' }));
  } else rows.push(fempty('天氣暫時讀不到'));
  rows.push(fsep());
  let todo = [];
  try {
    const k = ymd(t);
    todo = listOpenTasks().filter(function (tk) { return taskDue(tk) === k || /^\s*🔴/.test(tk.title); })
      .sort(function (a, b) { return (/^\s*🔴/.test(a.title) ? 0 : 1) - (/^\s*🔴/.test(b.title) ? 0 : 1); });
  } catch (e) { /* ignore */ }
  todo.slice(0, 4).forEach(function (tk) {
    const urg = /^\s*🔴/.test(tk.title);
    rows.push(fbox('horizontal', [fx(urg ? '急件' : '今天', { size: 'xs', color: urg ? C.red : C.cyan, weight: 'bold', flex: 0, wrap: false }), fx(tk.title.replace(/^\s*🔴\s*/, ''), { size: 'xs', color: C.navy })], { spacing: 'md', margin: 'sm' }));
  });
  if (todo.length > 4) rows.push(fx('…還有 ' + (todo.length - 4) + ' 件，到工作整理區看', { size: 'xxs', color: C.gray, margin: 'sm' }));
  if (!todo.length) rows.push(fx('今天沒有排事項，也沒有急件 👍', { size: 'xs', color: C.gray, margin: 'sm' }));
  const miss = morningMissing();
  if (miss) rows.push(fx('📝 ' + miss, { size: 'xs', color: C.amber }));
  bubbles.push(bubble(C.navy, 'GOOD MORNING', md(t) + ' 早安', places.length > 1 ? '今天會去 ' + places.slice(1).join('、') : '', rows, '#FDE68A'));

  // 3. 每日一句英文
  const e = englishOfDay();
  bubbles.push(bubble(C.green, 'DAILY ENGLISH', '今天這句學起來', '', [
    fx(e[0], { size: 'lg', weight: 'bold', color: '#1F2D24' }),
    fx(e[1], { size: 'sm', color: C.gray }),
    fsep(),
    fbox('horizontal', [fx('🔑', { size: 'sm', flex: 0 }), fx(e[2], { size: 'xs', color: '#1F2D24' })], { spacing: 'sm', margin: 'md' }),
    fbox('horizontal', [fx('📩', { size: 'sm', flex: 0 }), fx('用在：' + e[3], { size: 'xs', color: C.gray })], { spacing: 'sm' }),
  ], '#BBF7D0'));

  return { type: 'flex', altText: '☀️ ' + md(t) + ' 早安：天氣、行程、今日英文', contents: { type: 'carousel', contents: bubbles } };
}

function morningBrief() { guard('08:00 早安播報', function () { if (isWorkday(today())) pushMessages([morningCard()]); }); }

/* 台灣要聞卡：Google 新聞台灣頭條前 5 則，點標題直接開新聞（免費、不用 AI） */
function newsBubble(sub) {
  const news = newsItems('', 14, 5);
  if (!news.length) return null;
  const nrows = news.map(function (n, i) {
    const m = /^(.*) - ([^-]+)$/.exec(n.t);
    const box = fbox('horizontal', [
      fx(String(i + 1), { size: 'sm', weight: 'bold', color: '#B91C1C', flex: 0 }),
      fbox('vertical', [fx(m ? m[1] : n.t, { size: 'sm', color: C.navy, maxLines: 3 }), fx((m ? m[2] : n.s) + '　›', { size: 'xxs', color: C.gray })], { flex: 1 }),
    ], { spacing: 'md', margin: i ? 'lg' : 'none' });
    if (/^https:\/\//.test(n.u) && n.u.length < 1000) box.action = { type: 'uri', label: '看新聞', uri: n.u };
    return box;
  });
  return bubble('#7F1D1D', 'TAIWAN NEWS', '今日台灣要聞', sub || '點標題看全文', nrows, '#FECACA');
}

/* ---------- 20:30 晚間卡：今天收尾（該記的有沒有記）＋台灣要聞 ---------- */
function careLine() {
  const t = today();
  try {
    const tmr = weatherFor(['台中'], 1)[0];
    const busy = logRows().filter(function (r) { return r[2] && cellYmd(r[0]) >= ymd(mondayOf(t)); }).length;
    if (tmr && tmr.rain >= 60 && isWorkday(addDays(t, 1))) return '明天降雨 ' + tmr.rain + '%，傘記得放車上 ☔';
    if (tmr && tmr.lo <= 14) return '明天早上只有 ' + tmr.lo + '°，出門帶件外套 🧥';
    if (busy >= 8 && dow(t) >= 3) return '這週已經記了 ' + busy + ' 筆工作，今晚早點休息 🌙';
    if (dow(t) === 5) return '這週辛苦了，週末好好放鬆 ☺️';
    if (tmr) return '明天 ' + tmr.icon + ' ' + tmr.lo + '–' + tmr.hi + '°・' + pick(['今天也辛苦了', '早點休息', '記得多喝水', '有好好吃飯嗎？']);
  } catch (e) { /* ignore */ }
  return '今天也辛苦了 ☺️';
}

function eveningCard() {
  const t = today();
  const key = logDate();
  const rows = [];
  const check = function (done, label, detail, uri, color) {
    return fbox('horizontal', [
      fx(done ? '✓' : '○', { size: 'lg', weight: 'bold', color: done ? '#16A34A' : '#CBD5E1', flex: 0 }),
      fbox('vertical', [fx(label, { size: 'sm', weight: 'bold', color: C.navy }), fx(detail, { size: 'xxs', color: done ? C.gray : C.amber })], { flex: 1 }),
      done ? fbox('vertical', [], { flex: 0 }) : { type: 'button', style: 'primary', height: 'sm', color: color, flex: 0, action: { type: 'uri', label: '去填', uri: uri } },
    ], { spacing: 'md', alignItems: 'center', margin: 'md' });
  };
  if (isWorkday(t)) {
    const n = logRows().filter(function (r) { return r[2] && cellYmd(r[0]) === key; }).length;
    rows.push(check(n > 0, '今天工作紀錄', n ? '記了 ' + n + ' 筆' : '今天還沒記', appUrl('today'), C.navy));
  }
  const m = moneyData(key);
  rows.push(check(m.recorded, '記帳', m.recorded ? (m.zero ? '今天沒花錢 👍' : '今天 $' + m.dayOut.toLocaleString() + '・🔥 ' + m.streak + ' 天') : (m.streak ? '還沒記，別斷了 ' + m.streak + ' 天' : '今天還沒記'), quickUrl(), C.green));
  rows.push(fsep());
  rows.push(fx('💌 ' + careLine(), { size: 'xs', color: '#475569', margin: 'md' }));
  const bubbles = [bubble('#312E81', 'GOOD EVENING', md(t) + ' 收尾', '', rows, '#C7D2FE')];
  const nb = newsBubble();
  if (nb) bubbles.push(nb);
  return { type: 'flex', altText: '🌙 ' + md(t) + ' 晚安：今天收尾＋台灣要聞', contents: { type: 'carousel', contents: bubbles } };
}

function eveningBrief() { guard('20:30 晚間卡', function () { pushMessages([eveningCard()]); }); }

function weekendPicks() {
  const wk = ymd(mondayOf(today()));
  try { const c = JSON.parse(prop('EVENTS_CACHE') || 'null'); if (c && c.wk === wk) return c.picks; } catch (e) { /* ignore */ }
  const pool = [];
  ['週末 市集 OR 祭 OR 音樂節 OR 燈會 OR 花海 when:7d', '台中 週末 活動 when:7d', '展覽 開幕 OR 特展 when:7d', '彰化 OR 南投 OR 苗栗 週末 活動 when:7d']
    .forEach(function (q) { newsItems(q, 168, 15).forEach(function (n) { if (!pool.some(function (p) { return p.t === n.t; })) pool.push(n); }); });
  let picks = [];
  // 直接列最新的幾則活動新聞（不用 AI）
  picks = pool.slice(0, 4).map(function (n) { const m = /^(.*) - ([^-]+)$/.exec(n.t); return { name: m ? m[1] : n.t, where: m ? m[2] : '', u: n.u || '' }; });
  PropertiesService.getScriptProperties().setProperty('EVENTS_CACHE', JSON.stringify({ wk: wk, picks: picks }));
  return picks;
}

function eventsBubble() {
  const picks = weekendPicks();
  if (!picks.length) return null; // 沒有夠有趣的就不推
  const rows = [];
  picks.forEach(function (p, i) {
    const box = fbox('vertical', [
      fx(p.name, { size: 'sm', weight: 'bold', color: C.navy, wrap: true }),
      fx((p.where ? ('') + p.where : ''), { size: 'xxs', color: C.gray }),
    ], { margin: i ? 'lg' : 'none', spacing: 'xs' });
    if (/^https:\/\//.test(p.u) && p.u.length < 1000) box.action = { type: 'uri', label: '看介紹', uri: p.u };
    rows.push(box);
    if (i < picks.length - 1) rows.push(fsep());
  });
  return bubble('#9A3412', 'WEEKEND PICKS', '週末好去處', '這週的活動新聞・點標題看介紹', rows, '#FED7AA');
}

/* 每週四 12:30 單獨傳（沒挑到夠好的也會說一聲） */
function weekendBrief() {
  guard('週四週末好去處', function () {
    if (dow(today()) !== 4) return;
    pushMessages([weekendCard()]); // 沒挑到也會說一聲
  });
}

function weekendCard() {
  const b = eventsBubble();
  return b ? { type: 'flex', altText: '🎡 週末好去處', contents: b } : { type: 'text', text: '🎡 週末好去處\n\n這週我看過了，沒有特別值得專程去的活動。\n週末就好好休息，或去常去的地方走走也很好 ☺️' };
}

/* 早安卡天氣：台中＋今天油資表上要去的地方 */
function todayPlaces() {
  const out = ['台中'];
  try {
    const loc = fuelRow(today(), fuelPeriods());
    const c = loc ? guessCustomer(String(loc.sheet.getRange(loc.row, 2).getValue())) : '';
    if (c && PLACES[c]) out.push(c);
  } catch (e) { /* ignore */ }
  return out;
}

/* 早報裡順便提：最近有沒有漏記（上班日卻沒有工作紀錄、或油資目的地空白） */
function morningMissing() {
  try {
    const t = today();
    const periods = fuelPeriods();
    const logged = {};
    logRows().forEach(function (r) { if (r[2]) logged[cellYmd(r[0])] = true; });
    const miss = [];
    for (let i = CONFIG.FUEL_LOOKBACK_DAYS; i >= 1; i--) {
      const d = addDays(t, -i);
      if (!isWorkday(d)) continue;
      const loc = fuelRow(d, periods);
      const noFuel = loc && !String(loc.sheet.getRange(loc.row, 2).getValue()).trim();
      if (noFuel || !logged[ymd(d)]) miss.push(fmt(d, 'M/d'));
    }
    return !miss.length ? '' : miss.length <= 2 ? miss.join('、') + ' 還沒記完' : '有 ' + miss.length + ' 天還沒記完（最近 ' + miss[miss.length - 1] + '）';
  } catch (e) { return ''; }
}


/* ============================== 排程＋整理 ============================== */
function setupTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  const retry = function (fn) { for (let i = 0; i < 3; i++) { try { return fn(); } catch (e) { if (i === 2) throw e; Utilities.sleep(1500); } } };
  const at = function (fn, h, m) { retry(function () { ScriptApp.newTrigger(fn).timeBased().everyDays(1).atHour(h).nearMinute(m).create(); }); };
  at('dailyMorning', 7, 30);  // 整理油資表（假日 🌴、新月份預填）＋清垃圾，不傳訊息
  at('morningBrief', 8, 0);   // 早安卡（上班日）
  at('weekendBrief', 12, 30); // 週末好去處（只有週四會傳）
  at('eveningBrief', 20, 30); // 晚安卡
  at('fuelViewRefresh', 0, 15);
  retry(function () { ScriptApp.newTrigger('dashSnapRefresh').timeBased().everyMinutes(10).create(); }); // App 快照
  retry(function () { ScriptApp.newTrigger('onFuelViewEdit').forSpreadsheet(CONFIG.FUEL_SHEET_ID).onEdit().create(); });
  retry(function () { ScriptApp.newTrigger('fuelViewRefresh').forSpreadsheet(CONFIG.FUEL_SHEET_ID).onOpen().create(); });
  cleanupProps();
  dashSnapRefresh();
  console.log('✅ 排程設定完成，舊的設定也清乾淨了');
}

function dailyMorning() { guard('07:30 整理', _dailyMorning); }
function _dailyMorning() {
  CacheService.getScriptCache().remove('fuel_periods'); // 每天重抓一次（新增月分頁才看得到）
  const periods = fuelPeriods();
  try { fuelSyncViewer(periods); } catch (e) { console.log('fuelSyncViewer: ' + e); }
  try { fuelPrefillRest(periods); } catch (e) { console.log('fuelPrefillRest: ' + e); }
  try { fuelAutoRest(periods); } catch (e) { console.log('fuelAutoRest: ' + e); }
  try { fuelViewRefresh(); } catch (e) { /* ignore */ }
  cleanupProps();
}

/* 清掉不再使用的指令碼屬性（舊的日報暫存、滴答清單、AI、對話記憶…），避免越堆越多 */
function cleanupProps() {
  const KEEP = ['LINE_TOKEN', 'WEBHOOK_KEY', 'DAILY_KEY', 'LEDGER_ZERO', 'LEDGER_BUDGET', 'EVENTS_CACHE', 'GAME', 'GAMEH'];
  const store = PropertiesService.getScriptProperties();
  const all = store.getProperties();
  let n = 0;
  Object.keys(all).forEach(function (k) {
    if (KEEP.indexOf(k) >= 0 || /^FUEL_PREFILL_/.test(k)) return;
    store.deleteProperty(k); n++;
  });
  // 預填旗標只留最近 3 個月
  Object.keys(store.getProperties()).forEach(function (k) {
    const m = /_(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (/^FUEL_PREFILL_/.test(k) && m && m[1] < ymd(addDays(today(), -100))) { store.deleteProperty(k); n++; }
  });
  if (n) console.log('清掉 ' + n + ' 個舊設定');
}

function testSetup() {
  ['LINE_TOKEN', 'WEBHOOK_KEY'].forEach(function (k) { console.log((prop(k) ? '✅ ' : '⚠️ 未設定 ') + k); });
  const check = function (name, fn) { try { console.log('✅ ' + name + '：' + fn()); } catch (err) { console.log('❌ ' + name + '：' + err); } };
  check('待辦', function () { return listOpenTasks().length + ' 件未完成'; });
  check('工作紀錄表', function () { return logSheet().getLastRow() + ' 列'; });
  check('油資月分頁', function () { return fuelPeriods().map(function (p) { return p.name; }).join('、'); });
  check('記帳', function () { return '本月 $' + moneyData(logDate()).monthOut; });
  check('台灣行事曆', function () { return '明天' + (isWorkday(addDays(today(), 1)) ? '上班' : '放假'); });
  check('App 連結', function () { return appUrl(); });
}
function testMorning() { pushMessages([morningCard()]); }
function testEvening() { pushMessages([eveningCard()]); }
function testWeekend() { pushMessages([weekendCard()]); }


/* ============================== LINE 傳訊＋通知 ============================== */
function lineApi(path, payload) {
  return UrlFetchApp.fetch('https://api.line.me/v2/bot/message/' + path, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + prop('LINE_TOKEN') },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
}

/* 用 reply（不佔免費推播額度），失敗才改用 push */
function reply(ev, text) {
  const t = clip(text);
  const res = lineApi('reply', { replyToken: ev.replyToken, messages: [{ type: 'text', text: t }] });
  if (res.getResponseCode() !== 200) {
    console.warn('reply 失敗，改用 push：' + res.getContentText());
    push(t, ev.source && ev.source.userId);
  }
}

function push(text, to) {
  const res = lineApi('push', { to: to || CONFIG.OWNER_USER_ID, messages: [{ type: 'text', text: clip(text) }] });
  if (res.getResponseCode() !== 200) {
    console.error('push 失敗：' + res.getContentText());
    alertMe('LINE 推播', 'HTTP ' + res.getResponseCode() + '：' + res.getContentText());
  }
}

function pushMessages(messages) {
  const res = lineApi('push', { to: CONFIG.OWNER_USER_ID, messages: messages });
  if (res.getResponseCode() !== 200) {
    console.error('push 失敗：' + res.getContentText());
    alertMe('LINE 推播', 'HTTP ' + res.getResponseCode() + '：' + res.getContentText());
  }
}

function replyMessages(ev, messages) {
  const res = lineApi('reply', { replyToken: ev.replyToken, messages: messages });
  if (res.getResponseCode() !== 200) pushMessages(messages);
}

function alreadySeen(id) {
  if (!id) return false;
  const c = CacheService.getScriptCache();
  if (c.get('ev_' + id)) return true;
  c.put('ev_' + id, '1', 3600);
  return false;
}

/* 排程推播出錯時寄信通知，避免默默壞掉 */
function guard(label, fn) {
  try {
    fn();
  } catch (err) {
    console.error(label + ' 失敗：' + (err && err.stack ? err.stack : err));
    alertMe(label, err);
  }
}

/* 寄一封 Gmail 給自己；同一種錯誤 6 小時內只寄一次 */
function alertMe(where, err) {
  try {
    const msg = String((err && err.message) || err || '未知錯誤');
    const cache = CacheService.getScriptCache();
    const key = 'alert_' + Utilities.base64Encode(where + msg.slice(0, 60)).slice(0, 200);
    if (cache.get(key)) return;
    cache.put(key, '1', 6 * 3600);
    const body = '小祕書在「' + where + '」出錯了。\n\n' +
      '時間：' + nowStr() + '\n錯誤訊息：\n' + msg.slice(0, 1500) + '\n\n' +
      '可能的原因和處理方式：\n' + alertHint(msg) + '\n\n' +
      '查看詳細紀錄：Apps Script → 左邊「執行項目」。';
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '⚠️ 小祕書出錯：' + where, body);
  } catch (e) {
    console.error('寄送失敗通知也失敗了：' + e);
  }
}

function alertHint(msg) {
  const m = msg.toLowerCase();
  if (/monthly limit|exceeded|quota.*message/.test(m)) return '・LINE 這個月的免費推播額度用完了。回覆訊息還是可以用，推播要等下個月重置，或到 LINE Official Account Manager 升級方案。';
  if (/401|invalid.*token|authentication/.test(m) && /line|bot/.test(m + ' line')) return '・LINE_TOKEN 失效或錯誤。到 LINE Developers 的 Messaging API 分頁複製新的 Channel access token，更新到 Apps Script 的指令碼屬性。';
  if (/authoriz|授權|permission|權限/.test(m)) return '・Google 授權過期或缺少權限。打開 Apps Script，手動執行一次 testSetup，跳出授權畫面按允許。';
  if (/ticktick/.test(m) && /401|授權|unauthorized/.test(m)) return '・滴答清單授權過期了。打開 Apps Script 執行 ticktickLogin，LINE 會收到授權連結，點開按「允許」就好。';
  if (/tasks is not defined/.test(m)) return '・Google Tasks 服務沒開。Apps Script 左邊「服務」按 ＋，加入 Google Tasks API。';
  if (/429|resource_exhausted|rate/.test(m)) return '・AI 額度用完（Gemini 免費版每天有上限）。等明天重置，或設定 Claude 的 API key 當主要大腦。';
  if (/timed out|timeout|逾時|service invoked too many/.test(m)) return '・Google 服務暫時忙碌或逾時，通常下一次就會恢復，不用處理。';
  return '・把這封信的錯誤訊息貼給 Claude，請它幫忙看。';
}

/* ============================== 小工具 ============================== */
function prop(k) {
  return PropertiesService.getScriptProperties().getProperty(k);
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

function fmt(d, f) { return Utilities.formatDate(d, CONFIG.TZ, f); }

function ymd(d) { return fmt(d, 'yyyy-MM-dd'); }

function dow(d) { return Number(fmt(d, 'u')) % 7; } // 0=日 … 6=六

function md(d) { return fmt(d, 'M/d') + '(' + WEEK[dow(d)] + ')'; }

function parseYmd(s) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(s || '').trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function today() { return parseYmd(ymd(new Date())); }

function addDays(d, n) { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }

function mondayOf(d) { const w = dow(d); return addDays(d, w === 0 ? -6 : 1 - w); }

function logDate() { return ymd(new Date(Date.now() - 4 * 3600 * 1000)); } // 凌晨 4 點前算前一天

function nowStr() { return fmt(new Date(), 'yyyy-MM-dd HH:mm'); }

function cellYmd(v) { return v instanceof Date ? ymd(v) : String(v || '').slice(0, 10); }

/* 任何日期格式（Date、2026/11/20 10:33、2026-11-20）→ yyyy-MM-dd */
function anyYmd(v) {
  if (v instanceof Date) return ymd(v);
  const m = /(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/.exec(String(v || ''));
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}

/* 「11/20」→ 2026-11-20（超過今天 2 個月就算去年） */
function mdYmd(mo, da) {
  const t = today();
  let y = Number(fmt(t, 'yyyy'));
  let dt = new Date(y, mo - 1, da);
  if (dt - t > 60 * 86400000) dt = new Date(y - 1, mo - 1, da);
  return ymd(dt);
}

/* 機台編號統一成「#9」：9號機、9 號機台、No.9、NO 9、9號（前面接機型或客戶時）；A300 例外，用 SN0009 */
function normalizeNo(s) {
  return String(s || '')
    .replace(/\bno\.?\s*(\d{1,3})\b/gi, '#$1')
    .replace(/(\d{1,3})\s*號機台?/g, '#$1')
    .replace(/([A-Za-z0-9+\-]{3,}|美光|力成|矽品|菱生|GIS)\s*(\d{1,3})\s*號(?!機)/g, '$1 #$2')
    .replace(/#\s+(\d)/g, '#$1')
    // TEPLA A300 用序號：A300 #9／A300 9號／A300 SN9 → A300 SN0009（SEC 的 #9 不動）
    .replace(/A300\s*(?:SN|#)\s*0*(\d{1,4})(?!\d)/gi, function (m0, n) { return 'A300 SN' + ('000' + n).slice(-4); })
    .replace(/(A300 SN\d{4})((?:\s*[、,，和及跟]\s*#\d{1,4})+)/g, function (m0, head, rest) {
      return head + rest.replace(/#(\d{1,4})/g, function (x, n) { return 'SN' + ('000' + n).slice(-4); });
    })
    .replace(/SN0011\b/g, 'SN0013'); // 美光 A300 沒有 SN0011，是 SN0013
}

function arr(x) { return Array.isArray(x) ? x : []; }

function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

function clip(t) { t = String(t || ''); return t.length > 4900 ? t.slice(0, 4900) + '…' : t; }
