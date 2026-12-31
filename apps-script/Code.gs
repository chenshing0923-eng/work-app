/******************************************************************************
 * 小祕書— Google Apps Script
 *
 * 你在哪裡做什麼：
 *   ・工作整理區 App（主要）：事項、今日工作紀錄、油資、加油、代墊、記帳 → 都在這裡改
 *   ・快速記帳頁：GitHub 的 money.html（iPhone 動作按鈕用）
 *   ・LINE：只看不改（三頁選單的圖表卡＋早安卡、晚安卡、週四週末好去處）
 *
 * 資料都在試算表：工作紀錄本（工作紀錄、待辦履歷、機台清單、油資各月、代墊報帳）、融の記帳
 * 不用 AI、不用行事曆、不用滴答清單 → 沒有任何額外費用
 * 檔案：Code.gs、App.html（LINE 選單圖片在 GitHub 的 line-menu/，快速記帳在 GitHub 的 money.html）
 *
 * 指令碼屬性：LINE_TOKEN、WEBHOOK_KEY（DAILY_KEY 會自動產生）
 * 部署後執行一次 setupTriggers()（會順便清掉舊的垃圾設定）
 ******************************************************************************/

const CONFIG = {
  // 試算表編號、LINE 帳號、後台網址放在 Script Property「CFG」（JSON），不寫在公開的程式裡
  get OWNER_USER_ID() { return cfgP('OWNER_USER_ID'); }, // 只回應這個 LINE 帳號（你自己）
  get SPREADSHEET_ID() { return cfgP('SPREADSHEET_ID'); },
  get FUEL_SHEET_ID() { return cfgP('FUEL_SHEET_ID'); },
  FUEL_VIEW_SHEET: '油資查看',
  MACHINE_SHEET: '機台清單',
  LOG_SHEET: '工作紀錄 (Log)',
  TASK_SHEET: '待辦與任務履歷 (Tasks)',
  ADVANCE_SHEET: '代墊報帳',
  FUEL_LOOKBACK_DAYS: 7,
  get FUEL_GUESS() { return priv('fuel_guess', {}); }, // 私人設定
  get LEDGER_ID() { return cfgP('LEDGER_ID'); }, // 記帳本
  LEDGER_SHEET: '每日紀錄',
  get WEBAPP_URL() { return cfgP('WEBAPP_URL'); },
  APP_URL: 'https://chenshing0923-eng.github.io/work-app/', // App（GitHub Pages）；改成空白就改用 Apps Script 開
  TZ: 'Asia/Taipei',
  get SITES() { return priv('sites', {}); }, // 各家客戶的廠區：在「私人設定」改
};

/* ============================== 🔒 私人設定 ==============================
 * 這個檔案是公開的：金額、客戶、人名、序號、帳號、試算表編號一律不要寫在程式裡。
 * 放在記帳本試算表的「私人設定」分頁（A 設定｜B 內容｜C 說明），程式用 priv('名稱', 預設) 讀；改了 10 分鐘內生效。
 * 分頁讀不到時用上次讀到的備份（Script Property「PRIV」）。App 從快照的 priv 拿到同一份。
 */
let CFG_MEMO = null;
function cfgP(k) {
  if (!CFG_MEMO) CFG_MEMO = JSON.parse(prop('CFG') || '{}');
  if (!CFG_MEMO[k]) cfgHeal();
  if (!CFG_MEMO[k]) throw new Error('指令碼屬性 CFG 少了 ' + k + '（Apps Script → 專案設定 → 指令碼屬性）');
  return CFG_MEMO[k];
}
/* CFG 不見了就自己補回來：從「掛在試算表上的觸發器」找到工作紀錄試算表，讀它的「連線設定」分頁 */
let CFG_HEAL = 0;
function cfgHeal() {
  if (CFG_HEAL++) return;
  try {
    const seen = {};
    ScriptApp.getProjectTriggers().forEach(function (t) {
      let id = ''; try { id = t.getTriggerSourceId() || ''; } catch (e) { /* 時間觸發器沒有來源 */ }
      if (!id || seen[id] || CFG_MEMO.SPREADSHEET_ID) return;
      seen[id] = 1;
      let sh = null; try { sh = SpreadsheetApp.openById(id).getSheetByName('連線設定'); } catch (e) { /* 不是試算表 */ } if (!sh) return;
      const o = {}; sh.getDataRange().getValues().slice(1).forEach(function (r) { if (r[0] && r[1]) o[String(r[0]).trim()] = String(r[1]).trim(); });
      if (!o.SPREADSHEET_ID || !o.LEDGER_ID) return;
      CFG_MEMO = o; PropertiesService.getScriptProperties().setProperty('CFG', JSON.stringify(o));
    });
  } catch (e) { console.warn('CFG 補不回來：' + e); }
}
let PRIV_MEMO = null;
function privAll() {
  if (PRIV_MEMO) return PRIV_MEMO;
  const c = CacheService.getScriptCache();
  let t = null; try { t = c.get('priv_v1'); } catch (e) { /* ignore */ }
  if (!t) {
    const old = prop('PRIV') || '';
    try {
      const sh = SpreadsheetApp.openById(CONFIG.LEDGER_ID).getSheetByName('私人設定'), o = {};
      sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 2).getValues().forEach(function (r) {
        const k = String(r[0]).trim(), v = r[1]; if (!k || v === '') return;
        if (typeof v !== 'string') { o[k] = v; return; }
        try { o[k] = JSON.parse(v); } catch (e) {
          if (/^\s*[\[{]/.test(v)) { console.warn('私人設定「' + k + '」格式壞了，先用上次的'); try { const p = JSON.parse(old)[k]; if (p != null) o[k] = p; } catch (e2) { /* ignore */ } }
          else o[k] = v;
        }
      });
      if (!Object.keys(o).length) throw new Error('私人設定是空的');
      t = JSON.stringify(o);
      if (t !== old) try { PropertiesService.getScriptProperties().setProperty('PRIV', t); } catch (e) { console.warn('私人設定備份存不進去：' + e); }
    } catch (e) { console.warn('私人設定讀不到，用備份：' + e); t = old || '{}'; }
    try { if (t !== '{}') c.put('priv_v1', t, 600); } catch (e) { /* ignore */ }
  }
  PRIV_MEMO = JSON.parse(t);
  return PRIV_MEMO;
}
function priv(k, d) { const v = privAll()[k]; return v == null ? d : v; }
function custAlias() { return priv('alias', {}); }
function rxEsc(x) { return String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }


/* ============================== 網頁入口 ============================== */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.page === 'api') return apiGet(p);      // App 讀資料（JSON）
  if (p.api === 'mailctx') { // 信件祕書：給 Gemini 的聯絡人記憶（要金鑰）
    if (typeof MAIL_KEY === 'undefined' || String(p.key || '') !== String(MAIL_KEY)) return ContentService.createTextOutput('');
    if (p.fmt === 'json') return apiJson({ ctx: contactBrief() || '（還沒有）' }); // Make 用 JSON 拿，保證是文字
    return ContentService.createTextOutput(contactBrief());
  }
  if (p.api === 'inbox') return inboxPut(p.ik, p.d); // 📥 Claude（Duet 等）送來的紀錄：先放「待確認」，融在 App 確認才寫
  if (p.api === 'quota') { const q = lineQuota(); return apiJson({ used: q.used, limit: q.limit }); } // 只給用量數字
  if (p.api === 'upd') { // 叫後台去 GitHub 拿最新版（不用金鑰：只會換成 GitHub 上公開的那版，已經是最新就什麼都不做）
    const r = autoUpdate('');
    if (r.same) { try { menuEnsure(); } catch (e) { /* ignore */ } }
    let pn = 0; try { pn = Object.keys(privAll()).length; } catch (e) { /* ignore */ }
    return apiJson({ ok: r.ok, updated: r.updated || 0, same: r.same || 0, wait: r.wait || 0, busy: r.busy || 0, ver: r.ver || '', v: r.v || 0, priv: pn, sal: Number(priv('salary', 0)) > 0 ? 1 : 0, cfg: prop('CFG') ? 1 : 0 });
  }
  if (p.page === 'app') return appPage(p);     // App（還沒放 GitHub 時用這個開）
  if (p.page === 'quick') return quickPage(p); // 快速記帳
  if (p.page === 'dash' || p.page === 'daily' || p.page === 'money') return appPage(p); // 舊連結 → App
  return ContentService.createTextOutput('小祕書運作中 ✅');
}

function doPost(e) {
  if (e && e.parameter && e.parameter.api === '1') return apiPost(e); // App 寫資料
  if (e && e.parameter && e.parameter.api === 'err') return errPost(e); // App 出錯回報
  if (e && e.parameter && e.parameter.api === 'ulog') return ulogPost(e); // 👣 操作紀錄（學習使用習慣）
  if (e && e.parameter && e.parameter.api === 'tr') return trPost(e);
  if (e && e.parameter && e.parameter.api === 'ai') return aiPost(e); // 🪄 AI 幫忙整理事項的標題／內容
  if (e && e.parameter && e.parameter.api === 'inbox') return inboxPut(e.parameter.ik, (e.postData && e.postData.contents) || e.parameter.d);   // 週報翻英文（Google 翻譯，免費）
  if (e && e.parameter && e.parameter.api === 'mail') { // 公司信箱 AI 祕書（Make → Gemini → 這裡；程式在 Apps Script 的 信件.gs，不放 GitHub）
    // 金鑰 MAIL_KEY 放在 Apps Script 的 信件.gs（不放 GitHub）；處理程式在下面的 mailHandle（會跟著自動更新）
    if (typeof MAIL_KEY === 'undefined' && typeof mailPost !== 'function') return apiJson({ ok: false, error: '還沒加 信件.gs' });
    const r = typeof MAIL_KEY !== 'undefined' ? mailHandle(e) : mailPost(e);
    snapDirty(); // 新增的事項馬上算進 App 的資料快照（不然要等快照過期才看得到）
    return r;
  }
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
  const cfg = { url: CONFIG.WEBAPP_URL, k: dailyKey(), tab: String(p.tab || '').replace(/[^\w-]/g, ''), app: CONFIG.APP_URL };
  const html = HtmlService.createHtmlOutputFromFile('App').getContent().replace('/*BOOT_CFG*/', 'window.BOOT_CFG=' + JSON.stringify(cfg) + ';');
  return HtmlService.createHtmlOutput(html).setTitle('工作整理區').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
/* 快速記帳：GitHub 上的 money.html（有數字鍵盤、收入、固定支出）；沒設 APP_URL 才用 Apps Script 的舊頁 */
function quickUrl(d) {
  if (CONFIG.APP_URL) return CONFIG.APP_URL + 'money.html#u=' + encodeURIComponent(CONFIG.WEBAPP_URL) + '&k=' + dailyKey() + (d ? '&d=' + d : '');
  return CONFIG.WEBAPP_URL + '?page=quick&k=' + dailyKey() + (d ? '&d=' + d : '');
}

/* ============================== LINE：只看不改 ============================== */
function handleLineEvent(ev) {
  if (ev.type === 'postback') { if (alreadySeen(ev.webhookEventId)) return; if (CONFIG.OWNER_USER_ID && (ev.source && ev.source.userId) !== CONFIG.OWNER_USER_ID) return; return lineDoPostback(ev); }
  if (ev.type !== 'message' || alreadySeen(ev.webhookEventId)) return;
  if (CONFIG.OWNER_USER_ID && (ev.source && ev.source.userId) !== CONFIG.OWNER_USER_ID) return;
  const text = ev.message.type === 'text' ? String(ev.message.text || '').replace(/[\s，。！!？?]/g, '') : '';
  if (/^(記帳|記帳本|帳本)$/.test(text)) return replyMessages(ev, [moneyCard(parseYmd(logDate()))]);
  if (/^(快速記帳|記帳捷徑|記帳連結|動作按鈕)$/.test(text)) return reply(ev, '⚡ 快速記帳（iPhone 動作按鈕用）\n\n' + quickUrl());
  if (/^(工作日誌|記工作|快速記工作|工作捷徑|工作連結|工作日誌連結)$/.test(text)) return reply(ev, '✍️ 快速記工作日誌（iPhone 動作按鈕用）\n打開就直接是「記今天工作」的畫面\n\n' + appUrl('log'));
  if (/^(說明|幫助|help|功能|指令)$/i.test(text)) return reply(ev, helpText());
  if (/^(錯誤紀錄|錯誤|出錯紀錄|bug)$/i.test(text)) return reply(ev, errText());
  const hm = /^(?:機台)?履歷[：:\s]*(.*)$/.exec(String(ev.message.text || '').trim());
  if (hm) return reply(ev, machineHistory(hm[1]));
  if (/^(等太久|等對方|要追的)$/.test(text)) { const w = waitingTooLong(5); return reply(ev, w.length ? '⏳ 等太久（超過 5 天沒動靜）\n\n' + w.map(function (x) { return '・' + x.title + '\n　等 ' + x.days + ' 天（上次 ' + fmt(parseYmd(x.last), 'M/d') + '）' + (x.who ? '\n　找 ' + x.who : ''); }).join('\n\n') : '👍 沒有等太久的事'); }
  if (/^(清除錯誤|清掉錯誤)$/.test(text)) { PropertiesService.getScriptProperties().deleteProperty('ERR_LOG'); return reply(ev, '🧹 錯誤紀錄清掉了'); }
  if (/^(額度|推播額度|推播)$/.test(text)) return reply(ev, quotaText());
  if (/^(版本|後台版本)$/.test(text)) return reply(ev, '🔧 後台第 ' + (prop('CODE_N') || '1') + ' 版（' + (prop('CODE_VER') || '還沒自動更新過') + '）' + (prop('CODE_AT') ? '\n更新時間 ' + prop('CODE_AT') : '') + '\n（從 2026/12/5 自動更新開始算第 1 版）' + snapDiag());
  if (/^(給我)?(連結|網址|工作整理區|app|打開app|開app)(連結)?$/i.test(text)) return reply(ev, dashHint());
  const card = menuCard(text);
  if (card) return replyMessages(ev, [card]);
  // 🗣️ 講一句話就辦好：記住…／記帳「午餐 120」／「客戶 Z軸換好了」（對到事項，按一下確認才寫）
  const raw0 = String(ev.message.text || '').trim();
  const mem = /^(?:記住|記得|幫我記住)[：:\s]*(.+)$/.exec(raw0);
  if (mem) { aboutAdd(mem[1]); return reply(ev, '🧠 記住了：' + mem[1].slice(0, 80) + '\n（信件祕書、董事會之後都會參考。傳「關於我」看全部）'); }
  if (/^(關於我|我的記憶|你記得什麼)$/.test(text)) return reply(ev, aboutText());
  if (lineMoney(ev, raw0)) return;
  if (lineWork(ev, raw0)) return;
  const who = contactLookup(String(ev.message.text || ''));
  if (who) return reply(ev, who);
  if (/是誰|誰|電話|聯絡|分機|手機|信箱|email|mail/i.test(text)) return reply(ev, '📇 找不到「' + String(ev.message.text || '').trim() + '」\n聯絡人和公司同事表裡都沒有，換個關鍵字（公司、品牌、名字的一部分）試試');
  reply(ev, '🤔 看不懂這句\n\n可以這樣用：\n・查人：「原廠 要聯絡誰」「某某 是誰」「某某 電話」\n・看圖表：下面選單，或傳「待辦清單」「本月開銷」\n・要開工作整理區：傳「連結」\n・全部功能：傳「說明」');
}
/* ============================== 🗣️ LINE 講一句話就辦好 ==============================
 * 記帳：「午餐 120」→ 直接記，附「↩️ 刪掉」；「加油 1000」→ 記到油資表今天的「本人」加油，附「↩️ 改回」
 * 工作：「客戶 Z軸換好了」→ 找最像的事項 → 按鈕確認（結案／記進度／換一件／新增），按了才寫
 */
function qr(items) { return { items: items.slice(0, 13).map(function (x) { return { type: 'action', action: { type: 'postback', label: x[0].slice(0, 20), data: x[1], displayText: x[2] || x[0] } }; }) }; }
function lineMoney(ev, raw) {
  const m = /^([^\d$＄]{1,12}?)\s*[$＄]?\s*(\d{1,6})\s*(?:元|塊)?$/.exec(raw);
  if (!m || custAlias()[normCustomer(m[1])]) return false;
  const item = m[1].replace(/^(記帳|花了|買)\s*/, '').trim();
  if (!item || /^(第|共|約)$/.test(item)) return false;
  if (item === '加油') return lineGas(ev, Math.round(Number(m[2])));
  const r = ledgerAdd([{ date: logDate(), io: /薪|收入|獎金|入帳/.test(item) ? '收入' : '支出', cat: /薪|收入|獎金|入帳/.test(item) ? '收入' : '', item: item, amount: m[2], src: 'LINE' }]);
  if (!r.length) return false;
  try { moneyUnzero(logDate()); } catch (e) { /* ignore */ }
  moneyWrote();
  replyMessages(ev, [{ type: 'text', text: '✓ 記帳：' + r[0].item + ' $' + r[0].amount.toLocaleString() + '（' + r[0].cat + '）', quickReply: qr([['↩️ 記錯了，刪掉', 'mu|' + r[0].row, '刪掉剛剛那筆']]) }]);
  return true;
}
/* ⛽ LINE「加油 1000」＝記到油資表今天的「本人」加油，不進記帳表（不然會又算一次花費）。今天已經有金額就加上去，按鈕可以改回 */
function lineGas(ev, amt) {
  const dk = logDate(), lock = LockService.getScriptLock();
  let old = 0;
  if (!(amt > 0)) return false;
  lock.waitLock(20000);
  try {
    const loc = fuelRow(parseYmd(dk), fuelPeriods());
    if (!loc) { reply(ev, '⚠️ 加油沒記到：今天不在油資月分頁的期間內，要先新增月分頁'); return true; }
    old = Number(loc.sheet.getRange(loc.row, FUEL_PAYER_COL['本人']).getValue()) || 0;
    fuelGasSet(dk, '本人', old + amt);
  } finally { lock.releaseLock(); }
  snapDirty();
  const b = [['↩️ 記錯了，改回', 'gu|' + dk + '|' + old, '加油改回原本的']];
  if (old && old !== amt) b.push(['改成 $' + amt.toLocaleString(), 'gu|' + dk + '|' + amt, '加油改成 $' + amt.toLocaleString()]);
  replyMessages(ev, [{ type: 'text', text: '✓ ⛽ 加油 $' + amt.toLocaleString() + '，記到油資' + (old ? '\n今天原本有 $' + old.toLocaleString() + '，現在共 $' + (old + amt).toLocaleString() : ''), quickReply: qr(b) }]);
  return true;
}
/* 油資表某天某人的加油（整格換掉，0＝清掉） */
function fuelGasSet(dk, payer, amt) {
  const d = parseYmd(dk), loc = fuelRow(d, fuelPeriods());
  if (!loc) throw new Error(md(d) + ' 不在油資月分頁的期間內');
  loc.sheet.getRange(loc.row, FUEL_PAYER_COL[payer]).setValue(amt || '');
  SpreadsheetApp.flush();
  milesDirty();
  try { fuelViewRefresh(); } catch (e) { /* ignore */ }
}
function lineWork(ev, raw) {
  let cust = normCustomer(raw), byMach = null;
  if (!custAlias()[cust]) { // 沒講客戶，但講了機台（機型、序號）也算
    const toks = (raw.match(/[A-Za-z]+[\w+-]*\d[\w+-]*/g) || []).map(function (x) { return x.toLowerCase(); });
    if (!toks.length) return false;
    byMach = TS.listOpen().filter(function (tk) { const h = (tk.title + ' ' + (tk.mach || '')).toLowerCase(); return toks.some(function (x) { return h.indexOf(x) >= 0; }); });
    if (!byMach.length) return false;
    cust = normCustomer(titleCustomer(byMach[0].title));
    if (!custAlias()[cust]) return false;
  }
  if (raw.length < 4) return false;
  const body = raw.replace(new RegExp(custAlias()[cust].join('|'), 'ig'), '').trim();
  const list = (byMach || TS.listOpen()).filter(function (tk) { return normCustomer(titleCustomer(tk.title)) === cust; })
    .map(function (tk) { return { tk: tk, s: textSim(body, shortTitle(tk.title) + ' ' + (tk.mach || '')) }; })
    .sort(function (a, b) { return b.s - a.s; });
  const tok = Utilities.getUuid().slice(0, 8);
  CacheService.getScriptCache().put('lw_' + tok, JSON.stringify({ text: raw, cust: cust, ids: list.slice(0, 5).map(function (x) { return x.tk.id; }), i: 0 }), 21600);
  replyMessages(ev, [lineWorkMsg(tok, list.length ? list[0].tk : null, raw, list.length > 1)]);
  return true;
}
function lineWorkMsg(tok, tk, raw, more) {
  const done = /好了|搞定|完成|解決|ok|OK|結案|修好|換好/.test(raw);
  if (!tk) return { type: 'text', text: '📝 「' + raw + '」\n找不到這間客戶未結的事項', quickReply: qr([['＋ 新增成事項', 'lw|' + tok + '|new'], ['✍️ 記成今天工作', 'lw|' + tok + '|log'], ['✗ 不用', 'lw|' + tok + '|no']]) };
  const b = done ? [['✓ 結案', 'lw|' + tok + '|done'], ['💬 只記進度', 'lw|' + tok + '|prog']] : [['💬 記進度', 'lw|' + tok + '|prog'], ['✓ 結案', 'lw|' + tok + '|done']];
  if (more) b.push(['↪ 不是這件', 'lw|' + tok + '|next']);
  b.push(['＋ 新增成事項', 'lw|' + tok + '|new'], ['✗ 不用', 'lw|' + tok + '|no']);
  return { type: 'text', text: '📌 對到：' + tk.title + (tk.ball === '擱置' ? '（擱置中）' : '') + '\n要把「' + raw + '」' + (done ? '記下並結案？' : '記成進度？'), quickReply: qr(b) };
}
function lineDoPostback(ev) {
  const d = String((ev.postback && ev.postback.data) || ''), p = d.split('|');
  if (p[0] === 'mu') { ledgerClear([Number(p[1])]); moneyWrote(); return reply(ev, '↩️ 刪掉了'); }
  if (p[0] === 'gu') { // ⛽ gu|日期|金額：加油改回／改成
    const lock = LockService.getScriptLock(), v = Math.round(Number(p[2])) || 0;
    lock.waitLock(20000);
    try { fuelGasSet(p[1], '本人', v); } finally { lock.releaseLock(); }
    snapDirty();
    return reply(ev, v ? '✓ 今天加油改成 $' + v.toLocaleString() : '↩️ 加油清掉了');
  }
  if (p[0] === 'mq') { // 🌙 晚安卡補記：mq|項目|金額|日期，或 mq|ok
    if (p[1] === 'ok') return reply(ev, '好，今天的帳收好了 🌙 晚安');
    const r = ledgerAdd([{ date: p[3] || logDate(), io: '支出', cat: '飲食', item: p[1], amount: p[2], src: 'LINE' }]);
    if (!r.length) return reply(ev, '沒記到，再試一次');
    try { moneyUnzero(p[3] || logDate()); } catch (e) { /* ignore */ }
    moneyWrote();
    return replyMessages(ev, [{ type: 'text', text: '✓ 補記：' + r[0].item + ' $' + r[0].amount.toLocaleString(), quickReply: qr([['↩️ 記錯了，刪掉', 'mu|' + r[0].row, '刪掉剛剛那筆']]) }]);
  }
  if (p[0] !== 'lw') return;
  const c = CacheService.getScriptCache(), k = 'lw_' + p[1], v = JSON.parse(c.get(k) || 'null');
  if (!v) return reply(ev, '這個按鈕過期了，再傳一次就好');
  const id = v.ids[v.i], tk = id ? TS.listOpen().filter(function (x) { return x.id === id; })[0] : null;
  if (p[2] === 'no') { c.remove(k); return reply(ev, '好，不記'); }
  if (p[2] === 'next') { v.i++; c.put(k, JSON.stringify(v), 21600); const nx = v.ids[v.i] ? TS.listOpen().filter(function (x) { return x.id === v.ids[v.i]; })[0] : null; return replyMessages(ev, [lineWorkMsg(p[1], nx, v.text, v.i < v.ids.length - 1)]); }
  c.remove(k);
  try {
    if (p[2] === 'new') { const r = dashActCore({ act: 'new', title: v.text.replace(new RegExp(custAlias()[v.cust].join('|'), 'ig'), '').trim() || v.text, customer: v.cust, note: 'LINE' }); snapDirty(); return reply(ev, '＋ 新增好了：[' + v.cust + '] ' + v.text + (r && r.id ? '' : '')); }
    if (p[2] === 'log') { addLogRow([logDate(), v.cust, normalizeNo(v.text), '', '', '完成', '', '其他', 'LINE']); snapDirty(); return reply(ev, '✍️ 記進今天的工作紀錄了'); }
    if (!tk) return reply(ev, '那件事找不到了（可能已經結案），再傳一次看看');
    if (tk.ball === '擱置') wakeTask(tk.id, tk.title, '');
    if (p[2] === 'done') { dashActCore({ act: 'done', id: tk.id, note: v.text }); snapDirty(); return reply(ev, '✓ 結案了：' + shortTitle(tk.title) + '\n（也記進今天的工作紀錄）'); }
    if (p[2] === 'prog') { dashActCore({ act: 'progress', id: tk.id, note: v.text }); snapDirty(); return reply(ev, '💬 記好進度：' + shortTitle(tk.title)); }
  } catch (e) { return reply(ev, '⚠️ 沒記到：' + (e && e.message || e)); }
}

/* ============================== 🧠 關於我：記住融的偏好、習慣、在意的事（信件祕書、董事會都讀） ============================== */
function aboutSheet() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  let sh = ss.getSheetByName('關於我');
  if (!sh) { sh = ss.insertSheet('關於我'); sh.appendRow(['日期', '記住的事', '來源']); sh.setFrozenRows(1); sh.setColumnWidth(2, 520); }
  return sh;
}
function aboutAdd(text, src) { aboutSheet().appendRow([fmt(new Date(), 'yyyy-MM-dd'), String(text).trim().slice(0, 300), src || 'LINE']); }
function aboutList() { const sh = aboutSheet(), n = sh.getLastRow(); return n > 1 ? sh.getRange(2, 1, n - 1, 2).getDisplayValues().filter(function (r) { return String(r[1]).trim(); }) : []; }
function aboutText() { const L = aboutList(); return L.length ? '🧠 我記得的你（' + L.length + ' 條）\n\n' + L.slice(-30).map(function (r) { return '・' + r[1]; }).join('\n') + '\n\n要我多記什麼，傳「記住：…」；要刪就到試算表「關於我」分頁刪那一列' : '🧠 還沒有記住什麼\n傳「記住：我週報要先中文再英文」這樣就好'; }

/* ============================== 📇 查聯絡人：傳關鍵字就列出人和電話 ==============================
 * 資料來源：工作紀錄本的「聯絡人」（客戶、原廠、對應業務）和「公司同事」（公司名冊）
 * 例：「原廠 要聯絡誰」「原廠 軟體」「客戶 機型」「財會」「某某 電話」
 */
function contactRows() {
  const book = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID), out = [];
  const read = function (name) { const sh = book.getSheetByName(name); return sh && sh.getLastRow() > 1 ? sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues() : []; };
  const a = read('聯絡人');
  a.slice(1).forEach(function (r) {
    if (!String(r[0]).trim()) return;
    out.push({ src: 'c', name: r[0], org: r[1], note: r[2], kind: r[4], brand: r[5], role: r[6], tel: r[7], mail: r[8], hay: r.join(' ') });
  });
  const b = read('公司同事');
  b.slice(1).forEach(function (r) {
    if (!String(r[0]).trim()) return;
    out.push({ src: 'h', name: r[0] + (r[1] ? ' ' + r[1] : ''), org: priv('org', '公司'), dept: [r[2], r[3]].filter(String).join(' '), role: r[4], site: r[6], ext: r[7], m1: r[8], m2: r[9], mail: r[10], note: r[11], hay: r.join(' ') + ' ' + priv('org', '公司') + ' 同事' });
  });
  return out;
}
const CONTACT_FILLER = /要聯絡誰|聯絡誰|找誰|要找誰|聯絡方式|聯絡資訊|聯絡人|聯絡|的電話|電話|手機|分機|信箱|email|e-mail|mail|資訊|資料|是誰|請問|幫我查|幫我找|幫我|給我|查一下|查詢|查|一下|誰|的|嗎|呢|[？?！!。，,]/gi;
const CONTACT_WORDS = ['軟體', '硬體', '主管', '業務', '秘書', '財會', '會計', '總經理', '董事長', '稽核', '窗口', '原廠', '客戶', '工程師', '採購', '倉管', '人資', '總務', '客服'];
function contactLookup(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 40) return '';
  let rows;
  try { rows = contactRows(); } catch (e) { return ''; }
  if (!rows.length) return '';
  const q = raw.replace(CONTACT_FILLER, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!q) return '';
  // 從問句裡挑出資料裡真的有的字（公司、品牌、名字、部門、職稱…），長的先挑
  const vocab = {};
  const addV = function (v) { String(v || '').split(/[\s｜|／/、,，（）()]+/).forEach(function (w) { w = w.trim().toLowerCase(); if (w.length >= 2) vocab[w] = 1; }); };
  rows.forEach(function (r) { [r.name, r.org, r.brand, r.kind, r.dept, r.role, r.site].forEach(addV); });
  CONTACT_WORDS.forEach(function (w) { vocab[w.toLowerCase()] = 1; });
  let rest = q;
  const terms = [];
  Object.keys(vocab).sort(function (a, b) { return b.length - a.length; }).forEach(function (w) { if (rest.indexOf(w) >= 0) { terms.push(w); rest = rest.split(w).join(' '); } });
  rest.split(' ').forEach(function (w) { if (w.trim().length >= 2) terms.push(w.trim()); });
  if (!terms.length) return '';
  const scored = rows.map(function (r) { const h = r.hay.toLowerCase(); return { r: r, n: terms.filter(function (t) { return h.indexOf(t) >= 0; }).length }; })
    .filter(function (x) { return x.n > 0; });
  if (!scored.length) return '';
  const best = Math.max.apply(null, scored.map(function (x) { return x.n; }));
  const hit = scored.filter(function (x) { return x.n === best; }).map(function (x) { return x.r; });
  if (best < terms.length && terms.length > 1 && hit.length > 12) return '';
  const line = function (r) {
    const L = ['👤 ' + r.name + '｜' + (r.src === 'h' ? priv('org', '公司') + (r.dept ? ' ' + r.dept : '') : r.org)];
    if (r.role) L.push('　' + r.role + (r.brand && r.src === 'c' && String(r.role).toUpperCase().indexOf(String(r.brand).toUpperCase()) < 0 && String(r.org).toUpperCase().indexOf(String(r.brand).toUpperCase()) < 0 ? '（' + r.brand + '）' : '') + (r.site ? '・' + r.site : ''));
    if (r.src === 'h') {
      if (r.ext) L.push('　☎ 分機 ' + r.ext);
      if (r.m1) L.push('　📱 公務 ' + r.m1);
      if (r.m2) L.push('　📱 ' + r.m2);
    } else if (r.tel) L.push('　☎ ' + r.tel);
    if (r.mail) L.push('　✉ ' + r.mail);
    if (r.note && r.src === 'c' && r.note.indexOf(r.role || '\\u0000') < 0) L.push('　📝 ' + r.note);
    else if (r.note && r.src === 'h') L.push('　📝 ' + r.note);
    return L.join('\n');
  };
  const show = hit.slice(0, 10);
  return '📇 ' + terms.join(' ').toUpperCase() + '（' + hit.length + ' 位）\n\n' + show.map(line).join('\n\n') + (hit.length > show.length ? '\n\n…還有 ' + (hit.length - show.length) + ' 位，關鍵字再多打一點' : '');
}

function dashHint() {
  return '📊 工作整理區\n' + appUrl();
}
function helpText() {
  return '🗣️ 講一句話就辦好\n・記帳：「午餐 120」「加油 1000」（記錯按「刪掉」）\n・工作：「客戶 Z軸換好了」「客戶 原廠回覆了」→ 我找到那件事，你按「結案」或「記進度」才寫\n・記住：「記住：週報先中文再英文」→ 信件祕書、董事會都會照做；傳「關於我」看全部\n\n' +
    '也可以查（或按選單）：\n・查人：直接打關鍵字或名字，例「原廠 要聯絡誰」「客戶 機型」「某某 是誰」「某某 電話」\n・今天行程／本週行程\n・待辦清單／機台狀況／本週工作\n・今天花費／本月開銷／近7天／本月明細／預算進度\n・週末好去處\n・快速記帳（拿動作按鈕的連結）\n・工作日誌（拿快速記工作的連結）\n・履歷 SN0001（那台機台做過的全部紀錄）\n・等太久（等對方超過 5 天的事）\n・連結（開工作整理區，新增、修改都在那裡）';
}


/* ============================== 客戶名稱 ============================== */
/* 客戶名稱＋語音辨識常見的同音錯字：在「私人設定」的 alias 改 */

/* 把各種寫法統一成標準客戶名 */
function normCustomer(c) {
  const s = String(c || '').trim();
  if (!s) return '';
  const low = s.toLowerCase(), AL = custAlias();
  for (const k in AL) {
    if (AL[k].some(function (a) { return low.indexOf(a) >= 0; })) return k;
  }
  return s;
}

/* 從文字猜客戶 */
function guessCustomer(text) {
  const low = String(text || '').toLowerCase(), AL = custAlias();
  for (const k in AL) {
    if (AL[k].some(function (a) { return new RegExp('(^|[^a-z])' + a + '([^a-z]|$)').test(low); })) return k;
  }
  return '';
}

/* 標題裡已經有的客戶名拿掉，避免客戶名重複出現 */
function stripCustomer(title, customer) {
  let t = String(title || '').replace(/^\s*(?:🔴\s*)?(?:\[[^\]]*\]\s*)?/, '');
  if (customer) {
    (custAlias()[customer] || [customer]).forEach(function (a) {
      t = t.replace(new RegExp('(給|去|到|跟|和|向|對)?\\s*' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(的)?', 'ig'), function (m0, pre, de) {
        return de ? (pre || '') : ''; // 「跟客戶的某某」留「跟」；「給客戶開報價」「去客戶」整段拿掉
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
 * A ID｜B 期限｜C 內容｜D 優先權｜E 狀態｜F 完成時間｜G 建立時間｜H 備註（進度歷程，一行一筆）｜I 廠區｜J 球在誰
 * K 機台：「機型 序號」＝那一台、「機種:機型」＝只指定機種（零件共用的報價）、「-」＝不指定、空白＝看標題猜
 * 待辦物件：{ id, title, notes, due:'YYYY-MM-DDT00:00:00.000Z', status:'needsAction'|'completed' }
 */
const TS = {
  rows: function () {
    const sh = taskSheet(), n = sh.getLastRow();
    return n > 1 ? sh.getRange(2, 1, n - 1, 12).getValues() : []; // I 欄＝廠區、J 欄＝球在誰（我／對方）、K 欄＝機台、L 欄＝流程勾選（JSON）
  },
  norm: function (r) {
    const done = /完成/.test(String(r[4] || ''));
    const due = anyYmd(r[1]);
    return { id: String(r[0]), title: String(r[2] || ''), notes: String(r[7] || ''), due: due ? due + 'T00:00:00.000Z' : '', status: done ? 'completed' : 'needsAction', site: String(r[8] || ''), ball: String(r[9] || ''), mach: String(r[10] || ''), fl: String(r[11] || '') };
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
    taskSheet().appendRow([id, due, t.title, /^🔴/.test(t.title) ? '高' : '中', '進行中', '', nowStr(), t.notes || '', t.site || '', '', t.mach || '']);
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
/* 💤 擱置（J 欄＝擱置）：沒結案，但不在清單、提醒、等太久裡；B 欄＝回顧日。到回顧日或客戶來信會自動回來 */
function listOpenTasks() {
  const k = ymd(today());
  return TS.listOpen().filter(function (tk) { return tk.ball !== '擱置' && tk.ball !== '旁觀' && !(tk.ball === '等料' && taskDue(tk) > k); })
    .map(function (tk) { return tk.ball === '等料' ? Object.assign({}, tk, { ball: '我', due: '', mat: taskDue(tk) || k }) : tk; });
}
/* 📦 等料中（J 欄＝等料，B 欄＝回來看的日子）：客戶下單、等料一個月這種。時間沒到不在換我／等待中、提醒裡；到了自動回換我處理 */
function listMat() { const k = ymd(today()); return TS.listOpen().filter(function (tk) { return tk.ball === '等料' && taskDue(tk) > k; }); }
/* 👀 旁觀（J 欄＝旁觀）：不是自己的主要工作，只想跟進度；不在換我／等待中、提醒、等太久裡，App 工作頁最下面收起來 */
function listWatch() { return TS.listOpen().filter(function (tk) { return tk.ball === '旁觀'; }); }
function listParked() { return TS.listOpen().filter(function (tk) { return tk.ball === '擱置'; }); }
function bigrams(t) { t = String(t || '').replace(/[\s\[\]［］（）()｜|:：,，、。.\-_0-9🔴📧]/g, '').toLowerCase(); const o = {}; for (let i = 0; i < t.length - 1; i++) o[t.slice(i, i + 2)] = 1; return o; }
function textSim(a, b) { const A = bigrams(a), B = bigrams(b), ka = Object.keys(A), kb = Object.keys(B); if (!ka.length || !kb.length) return 0; let c = 0; ka.forEach(function (k) { if (B[k]) c++; }); return c / Math.min(ka.length, kb.length); }
/* 新信對到擱置中的事項：同客戶＋主旨／標題夠像，或同一台機台 */
function parkedMatch(cust, text, mach) {
  let best = null, bs = 0;
  listParked().forEach(function (tk) {
    const c = normCustomer(titleCustomer(tk.title));
    if (cust && c && c !== cust) return;
    const subj = String(tk.notes || '').split('\n').filter(function (l) { return l.indexOf('📧') >= 0; }).join(' ');
    let sc = Math.max(textSim(text, shortTitle(tk.title)), textSim(text, subj) * 0.9);
    if (mach && tk.mach && mach === tk.mach && !/^機種:/.test(mach)) sc += 0.3;
    if (sc > bs) { bs = sc; best = tk; }
  });
  return bs >= 0.45 ? best : null;
}
function wakeTask(id, title, why) {
  TS.bust();
  const row = findTaskRow(id); if (!row) return;
  const sh = taskSheet(); sh.getRange(row, 10).setValue('我'); sh.getRange(row, 2).setValue('');
  caseNote(id, title, fmt(new Date(), 'M/d') + ' ▶ 從擱置拿回來' + (why ? '：' + why : ''));
}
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
function followUpTask(row, sheetRow, shortTitle, due, opt) {
  opt = opt || {};
  try {
    const open = row[5] === '進行中' || row[5] === '卡關';
    const next = String(row[6] || '').trim();
    if (!open || !next) return '';
    const sh = logSheet();
    if (sh.getRange(sheetRow, LOG_TASK_COL).getValue()) return '';
    const created = TS.insert({
      title: taskTitle(row[1], shortTitle || next),
      notes: opt.notes || taskNotes(row),
      due: due || '',
      site: opt.site || '',
      mach: opt.mach || '',
    });
    sh.getRange(sheetRow, LOG_TASK_COL).setValue(created.id);
    return created.id;
  } catch (err) {
    console.warn('建立追蹤事項失敗：' + err);
    return '';
  }
}

/* 事項的進度歷程：建立 → 工作紀錄 → 待辦履歷備註（M/d 開頭的每一行），去重後依日期排 */
const PAST_NOTE = '排這天處理';
const HIST_OP = /^(改標題|合併|移到|標成急件|取消急件|廠區\s*→|刪除|改期|改成不排日期|從儀表板建立)|已合併/;
function caseHistory(tk, created, logs) {
  const out = [];
  const seen = {};
  const kindOf = function (t) { return /^進度/.test(t) ? 'progress' : /還在等/.test(t) ? 'wait' : /^改期/.test(t) ? 'move' : /^處理/.test(t) ? 'work' : 'note'; };
  const add = function (dk, t, k, o) {
    t = String(t || '').trim();
    if (!t || HIST_OP.test(t)) return; // 改標題、合併、移到、急件、廠區、改期、刪除這些操作不算進度
    const sig = dk + '|' + t.replace(/^(處理|進度)[：:]/, '').replace(/\s+/g, '').slice(0, 10);
    if (seen[sig]) return;
    seen[sig] = 1;
    out.push(o ? { d: dk || '', t: t, k: k, o: o } : { d: dk || '', t: t, k: k });
  };
  const cy = anyYmd(created);
  if (cy) out.push({ d: cy, t: '建立事項', k: 'new' });
  arr(logs).forEach(function (l) {
    add(l.d, l.t + (l.st && l.st !== '完成' ? '（' + l.st + '）' : '') + (l.next && l.st !== '完成' ? '\n→ ' + l.next : ''), 'work', 'L' + l.t);
  });
  String(tk.notes || '').split('\n').forEach(function (line) {
    line = line.trim();
    if (!line || /^來自\s*\d/.test(line) || /^→/.test(line) || /^(日報|儀表板|待追蹤|LINE|AI)$/.test(line)) return;
    const m = /^(\d{1,2})\/(\d{1,2})\s*(.*)$/.exec(line);
    if (!m) { add('', line, 'note', 'N' + line); return; }
    add(mdYmd(+m[1], +m[2]), m[3], kindOf(m[3]), 'N' + line);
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
/* 🗂️ 結案時把結果記到那台機台的備註（G 欄，用「；」接在後面）＋更新日期（H 欄）；只認得到某一台時才寫 */
function machHistAdd(mach, line) {
  mach = String(mach || '').trim();
  if (!mach || mach === '-' || /^機種:/.test(mach)) return;
  const sh = machineSheet();
  if (!sh || sh.getLastRow() < 2) return;
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, 9).getDisplayValues();
  for (let i = 0; i < v.length; i++) {
    if (machineLabel(v[i]) !== mach) continue;
    const cell = sh.getRange(i + 2, 7), old = String(cell.getValue() || '').trim();
    cell.setValue(old ? old + '；' + line : line);
    sh.getRange(i + 2, 8).setValue(ymd(today()));
    return;
  }
}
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
  const custs = Object.keys(custAlias());
  const machines = [];
  try {
    const msh = machineSheet();
    if (msh && msh.getLastRow() > 1) {
      msh.getRange(2, 1, msh.getLastRow() - 1, 9).getDisplayValues().forEach(function (m, i) {
        if (!m[0] && !m[3]) return;
        const c = normCustomer(m[0]);
        if (c && custs.indexOf(c) < 0) custs.push(c);
        machines.push({ row: i + 2, c: c, raw: m[0], label: machineLabel(m), brand: String(m[1] || ''), model: String(m[2] || ''), sn: String(m[3] || ''), loc: String(m[4] || ''), status: String(m[5] || ''), note: String(m[6] || '') , site: String(m[8] || '') });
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
    if (d >= since) logs.push({ row: i + 2, d: d, c: normCustomer(String(r[1] || '')), t: String(r[2]), parts: String(r[4] || ''), st: String(r[5] || ''), next: String(r[6] || ''), type: String(r[7] || ''), src: String(r[8] || ''), tid: tid });
  });
  logs.reverse(); // 舊 → 新
  // 🗂️ 機台履歷：工作紀錄連到的事項掛在哪台機台（含已結案的）
  const tmach = {};
  try { const need = {}; logs.forEach(function (l) { if (l.tid) need[l.tid] = 1; }); TS.rows().forEach(function (r) { const k = String(r[10] || ''); if (r[0] && need[String(r[0])] && k && k !== '-') tmach[String(r[0])] = k; }); } catch (e) { /* ignore */ }
  // 追蹤中的事項
  const created = {};
  TS.rows().forEach(function (r) { if (r[0]) created[String(r[0])] = r[6]; });
  const toCase = function (tk, keepDue) {
    let due = taskDue(tk);
    const c = created[tk.id];
    const since2 = c ? parseYmd(anyYmd(c)) : null;
    if (due && due < key && !keepDue) { // 排的處理日過了：不顯示日期，記在進度歷程（狀態不動）
      tk = Object.assign({}, tk, { notes: String(tk.notes || '') + '\n' + fmt(parseYmd(due), 'M/d') + ' ' + PAST_NOTE });
      due = '';
    }
    return {
      id: tk.id, title: tk.title, due: due, customer: titleCustomer(tk.title), short: shortTitle(tk.title), red: /^🔴/.test(tk.title), site: tk.site || '', mach: tk.mach || '', ball: tk.ball === '我' ? 'me' : tk.ball === '對方' ? 'wait' : '',
      mat: tk.mat || '', fl: tk.fl || '',
      age: since2 ? Math.max(0, Math.round((t0 - since2) / 86400000)) + 1 : 0,
      hist: caseHistory(tk, c, (linked[tk.id] || []).slice().reverse()),
    };
  };
  const tracking = listOpenTasks().map(function (tk) { return toCase(tk); }).sort(function (a, b) { return (a.due || '9999') < (b.due || '9999') ? -1 : 1; });
  const parked = listParked().map(function (tk) { const x = toCase(tk, true); x.ball = 'park'; return x; }).sort(function (a, b) { return (a.due || '9999') < (b.due || '9999') ? -1 : 1; });
  let wmat = []; try { wmat = listMat().map(function (tk) { const x = toCase(tk, true); x.ball = 'mat'; return x; }).sort(function (a, b) { return a.due < b.due ? -1 : 1; }); } catch (e) { /* ignore */ }
  let watch = []; try { watch = listWatch().map(function (tk) { const x = toCase(tk, true); x.ball = 'watch'; return x; }); } catch (e) { /* ignore */ }
  // 記帳（今天＋本月摘要）
  let money = null, game = null;
  try {
    const m = moneyData(key);
    money = { dayOut: m.dayOut, monthOut: m.monthOut, catSum: m.catSum, fixOut: m.fixOut, streak: m.streak, budget: m.budget, top: m.top, cats: m.cats, list: m.list,
      week: m.week, recorded: m.recorded, zero: m.zero, rows: m.rows };
    game = gameInfo(m.recList);
  } catch (e) { /* ignore */ }
  if (!game) { try { game = gameInfo(null); game.partial = 1; } catch (e) { game = { err: String(e), state: null }; } }
  // 工作養城市：近 30 天每天記了幾筆工作、結案幾件（大客戶 vip 幾件）、那天要不要上班（週末、國定假日不算，補班日算）
  const work = {};
  try {
    const since30 = ymd(addDays(t0, -30)), cl = {};
    TS.rows().forEach(function (r) { if (!r[0] || !/完成/.test(String(r[4] || ''))) return; const dk = anyYmd(r[5]); if (dk && dk >= since30) { const o = cl[dk] = cl[dk] || { c: 0, m: 0 }; o.c++; if (priv('vip', '') && String(r[2] || '').indexOf(priv('vip', '')) >= 0) o.m++; } });
    for (let i = 30; i >= 0; i--) { const d = addDays(t0, -i), k = ymd(d); work[k] = { n: 0, c: (cl[k] || {}).c || 0, m: (cl[k] || {}).m || 0, w: isWorkday(d) ? 1 : 0 }; }
    logs.forEach(function (l) { if (work[l.d]) work[l.d].n++; });
  } catch (e) { /* ignore */ }
  return {
    ver: 'gs-1204b', work: work,
    today: key, now: nowStr(), tl: toolsDone(), inbox: inboxList(), mread: mreadGet(), ikey: inboxKey(), tracking: tracking, parked: parked, watch: watch, wmat: wmat, customers: custs.concat(['其他']), cal: [], machines: machines, logs: logs, tmach: tmach, types: DAILY_TYPES,
    fuel: fuel, fuelReady: !!loc, curDest: curDest, guess: curDest || (isWorkday(t0) ? fuelGuess(t0, destList) : ''),
    dests: destList.map(function (x) { return x.name; }), destKm: destList.reduce(function (o, x) { o[x.name] = x.km; return o; }, {}),
    gas: gas, payers: Object.keys(FUEL_PAYER_COL), advance: advanceInfo(key), money: money, game: game,
    miles: (function () { try { return milesData(); } catch (e) { return { err: String(e) }; } })(),
    links: { quick: quickUrl() }, sites: CONFIG.SITES, asset: (function () { try { return assetInfo(); } catch (e) { return { err: String(e) }; } })(),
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
      milesDirty();
      try { fuelViewRefresh(); } catch (e) { /* ignore */ }
    } else if (a.act === 'machine') {
      const sh = machineSheet();
      const row = Number(a.row);
      if (!sh || !(row >= 2)) throw new Error('找不到這台機台');
      if (String(sh.getRange(row, 4).getDisplayValue()) !== String(a.sn || '') || String(sh.getRange(row, 1).getDisplayValue()) !== String(a.raw || '')) throw new Error('機台清單有變動，重新整理後再改');
      sh.getRange(row, 6, 1, 3).setValues([[String(a.status || '').trim(), String(a.note || '').trim(), logDate()]]);
    } else if (a.act === 'msite') {
      const sh = machineSheet();
      const row = Number(a.row);
      if (!sh || !(row >= 2)) throw new Error('找不到這台機台');
      if (String(sh.getRange(row, 4).getDisplayValue()) !== String(a.sn || '') || String(sh.getRange(row, 1).getDisplayValue()) !== String(a.raw || '')) throw new Error('機台清單有變動，重新整理後再改');
      sh.getRange(row, 9).setValue(String(a.site || ''));
    } else if (a.act === 'msn') {
      const sh = machineSheet();
      const row = Number(a.row);
      if (!sh || !(row >= 2)) throw new Error('找不到這台機台');
      if (String(sh.getRange(row, 4).getDisplayValue()) !== String(a.sn || '') || String(sh.getRange(row, 1).getDisplayValue()) !== String(a.raw || '')) throw new Error('機台清單有變動，重新整理後再改');
      const nsn = String(a.newSn || '').trim();
      if (!nsn) throw new Error('要填編號');
      const oldL = machineLabel(sh.getRange(row, 1, 1, 8).getDisplayValues()[0]);
      sh.getRange(row, 4).setValue(nsn);
      const newL = machineLabel(sh.getRange(row, 1, 1, 8).getDisplayValues()[0]);
      const tsh = taskSheet(), tn = tsh.getLastRow();
      if (tn >= 2 && oldL !== newL) {
        const v = tsh.getRange(2, 1, tn - 1, 11).getValues();
        v.forEach(function (r, i) {
          if (String(r[10]) === oldL) tsh.getRange(i + 2, 11).setValue(newL);
          if (String(r[2]).indexOf(oldL) >= 0) tsh.getRange(i + 2, 3).setValue(String(r[2]).replace(oldL, newL));
        });
      }
    } else if (a.act === 'machine_new') {
      const sh = machineSheet();
      const cust = normCustomer(a.customer) || String(a.customer || '').trim();
      if (!sh || !cust || !String(a.model || '').trim()) throw new Error('要有公司和機種');
      sh.appendRow([cust, String(a.brand || '').trim().toUpperCase(), String(a.model).trim(), String(a.sn || '').trim(), String(a.loc || '').trim(), String(a.status || '').trim(), '', logDate(), String(a.site || '').trim()]);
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
        brand, m ? String(m[2] || '').replace(/（.*?）|\(.*?\)/g, '').trim() : '', priv('brands', []).some(function (b) { return b.n === brand && b.help; }) ? '協助' : (brand ? '主責' : '')];
      addLogRow(row);
      if (status !== '完成') {
        // 還沒好 → 建一件事項：標題用「做了什麼」（不是下一步），掛到同一台機台，App 樹狀圖馬上看得到
        const tRow = row.slice();
        if (!next) tRow[6] = content;
        const dmd0 = fmt(parseYmd(key), 'M/d');
        const id = followUpTask(tRow, LOG_TOP, normalizeNo((a.machine ? a.machine + ' ' : '') + content), String(a.due || '').slice(0, 10),
          { mach: a.mach && a.mach !== '-' ? String(a.mach) : (a.machine ? String(a.machine) : ''), site: String(a.site || ''), notes: dmd0 + ' 從儀表板建立\n' + dmd0 + ' 處理：' + content + '（' + status + '）' + (next ? '\n→ ' + next : '') });
        if (id) res = { id: id };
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
      const payer = FUEL_PAYER_COL[a.payer] ? a.payer : '本人';
      const amt = Math.round(Number(String(a.amount || '').replace(/[^\d.]/g, ''))) || 0;
      fuelGasSet(String(a.date || logDate()).slice(0, 10), payer, amt);
    } else if (a.act === 'advance') {
      advanceSave(String(a.date || logDate()).slice(0, 10), arr(a.list));
    } else if (a.act === 'zero') {
      const zd = String(a.date || logDate()).slice(0, 10);
      const z = moneyZeroDays().filter(function (x) { return x !== zd && x >= ymd(addDays(today(), -400)); });
      if (a.on !== false) z.push(zd);
      PropertiesService.getScriptProperties().setProperty('LEDGER_ZERO', JSON.stringify(z));
    } else if (a.act === 'game') {
      res = { rev: gameSave(a.state || {}, a.hist, a.base, a.cid) };
    } else if (a.act === 'game_restore') {
      gameRestoreCore(Number(a.slot));
    } else if (a.act === 'asset_acct') {
      assetSaveAccts(String(a.date || '').slice(0, 10), arr(a.list));
      assetSnap();
    } else if (a.act === 'asset_hold') {
      assetSaveHold(arr(a.list));
      stockRefresh();
      assetSnap();
    } else if (a.act === 'stock_sell') {
      stockSell(a);
      try { stockRefresh(); } catch (e) { /* 抓不到股價也沒關係 */ }
      assetSnap();
    } else if (a.act === 'stock_buy') {
      res = stockBuy(a);
      if (!a.only) { try { stockRefresh(); } catch (e) { /* 抓不到股價也沒關係 */ } }
      assetSnap();
    } else if (a.act === 'stock_buy_del') {
      stockBuyDel(a.row);
      assetSnap();
    } else if (a.act === 'stock_sell_del') {
      stockSellDel(a.row);
      assetSnap();
    } else if (a.act === 'stock_refresh') {
      stockRefresh();
      try { stockInfoRefresh(); } catch (e) { console.warn('公司資料 ' + e); }
      assetSnap();
    } else if (a.act === 'inbox_done') {
      const sh = inboxSheet();
      arr(a.rows).filter(function (r, i, A) { return A.indexOf(r) === i; }).forEach(function (r) { r = Number(r) || 0; if (r >= 2 && r <= sh.getLastRow()) sh.getRange(r, 3).setValue(a.skip ? '略過' : '已處理 ' + nowStr()); });
    } else if (a.act === 'mreq') {
      // 📬 讀信：App 按了 → 記下要讀的時間，Claude 的排程（每小時）看到就去讀電腦上的 Outlook
      mreadSheet().getRange(2, 1).setValue(nowStr());
    } else if (a.act === 'tl') {
      // 週報／BPM 報帳按了「✓ 完成」：存在後台，每台裝置都看得到
      const k = String(a.k || '');
      if (!/^(wr|bpm0|bpm1)$/.test(k)) throw new Error('不認得這個項目');
      const o = toolsDone();
      if (a.undo) delete o[k]; else o[k] = logDate();
      PropertiesService.getScriptProperties().setProperty('TOOLS_DONE', JSON.stringify(o));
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
      const c = TS.insert({ title: full, due: due, site: String(a.site || ''), mach: String(a.mach || ''), notes: dmd + ' 從儀表板建立' + (note ? '\n' + dmd + ' ' + note : '') });
      res = { id: c.id };
    } else {
      const id = String(a.id || '');
      const tk = TS.listOpen().filter(function (x) { return x.id === id; })[0];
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
        try { machHistAdd(tk.mach, dmd + ' ' + shortTitle(title) + (note ? '：' + note : '')); } catch (e) { console.warn('機台履歷 ' + e); }
      } else if (a.act === 'histedit') {
        // ✏️ 改進度歷程的一行：o＝原文（N＝備註那一行／L＝工作紀錄內容），t＝改成的文字（日期不動）
        const o = String(a.o || ''), nt = String(a.t || '').replace(/\s*\n\s*/g, ' ').trim();
        if (!nt) throw new Error('要寫內容');
        if (o.charAt(0) === 'N') {
          const row = findTaskRow(id);
          const cell = taskSheet().getRange(row, 8), lines = String(cell.getValue() || '').split('\n'), old = o.slice(1);
          const i = lines.map(function (x) { return x.trim(); }).indexOf(old);
          if (i < 0) throw new Error('找不到這一行，重新整理看看');
          const pre = (/^(\d{1,2}\/\d{1,2}\s*)/.exec(old) || ['', ''])[1];
          lines[i] = pre + nt;
          cell.setValue(lines.join('\n'));
          TS.bust();
        } else if (o.charAt(0) === 'L') {
          const lsh = logSheet(), ln = lsh.getLastRow(), old = o.slice(1);
          if (ln < LOG_TOP) throw new Error('找不到這一筆');
          const v = lsh.getRange(LOG_TOP, 1, ln - LOG_TOP + 1, LOG_TASK_COL).getValues();
          let hit = -1;
          for (let i = 0; i < v.length; i++) { if (String(v[i][LOG_TASK_COL - 1]) === id && String(v[i][2]) === old && (!a.d || cellYmd(v[i][0]) === a.d)) { hit = i; break; } }
          if (hit < 0) throw new Error('找不到這一筆工作紀錄，重新整理看看');
          lsh.getRange(LOG_TOP + hit, 3).setValue(nt);
        } else if (o.charAt(0) === 'W') {
          const lsh = logSheet(), ln = lsh.getLastRow(), shown = o.slice(1);
          if (ln < LOG_TOP) throw new Error('找不到這一筆');
          const v = lsh.getRange(LOG_TOP, 1, ln - LOG_TOP + 1, LOG_TASK_COL).getValues();
          let hit = -1;
          for (let i = 0; i < v.length; i++) { const c = String(v[i][2] || ''); if (c && String(v[i][LOG_TASK_COL - 1]) === id && shown.indexOf(c) === 0 && (!a.d || cellYmd(v[i][0]) === a.d)) { hit = i; break; } }
          if (hit < 0) throw new Error('找不到這一筆工作紀錄，重新整理看看');
          lsh.getRange(LOG_TOP + hit, 3).setValue(nt);
        } else throw new Error('這一行不能改');
      } else if (a.act === 'histdel') {
        // 🗑 刪掉進度歷程的一行：N＝備註那一行（整行拿掉）／L、W＝連到的工作紀錄（整列刪掉）
        const o = String(a.o || ''), c = o.charAt(0), old = o.slice(1);
        if (c === 'N') {
          const row = findTaskRow(id);
          const cell = taskSheet().getRange(row, 8), lines = String(cell.getValue() || '').split('\n');
          const i = lines.map(function (x) { return x.trim(); }).indexOf(old);
          if (i < 0) throw new Error('找不到這一行，重新整理看看');
          lines.splice(i, 1);
          cell.setValue(lines.join('\n'));
          TS.bust();
        } else if (c === 'L' || c === 'W') {
          const lsh = logSheet(), ln = lsh.getLastRow();
          if (ln < LOG_TOP) throw new Error('找不到這一筆');
          const v = lsh.getRange(LOG_TOP, 1, ln - LOG_TOP + 1, LOG_TASK_COL).getValues();
          let hit = -1;
          for (let i = 0; i < v.length; i++) {
            const cc = String(v[i][2] || '');
            if (!cc || String(v[i][LOG_TASK_COL - 1]) !== id || (a.d && cellYmd(v[i][0]) !== a.d)) continue;
            if (c === 'L' ? cc === old : old.indexOf(cc) === 0) { hit = i; break; }
          }
          if (hit < 0) throw new Error('找不到這一筆工作紀錄，重新整理看看');
          lsh.deleteRow(LOG_TOP + hit);
        } else throw new Error('這一行不能刪');
      } else if (a.act === 'progress') {
        if (!note) throw new Error('要寫一下進度');
        // on＝信件那天的日期（一鍵記進工作板）：進度標「消息是哪天的」，不是按下去那天
        const on = /^\d{4}-\d\d-\d\d$/.test(String(a.on || '')) && String(a.on) <= fmt(new Date(), 'yyyy-MM-dd') ? fmt(parseYmd(a.on), 'M/d') : dmd;
        caseNote(id, title, on + ' 進度：' + note + (due ? '，下次 ' + fmt(parseYmd(due), 'M/d') : ''));
        if (due) { TS.patch(id, { due: due }); syncTaskRow({ id: id, title: title }, { due: due }); }
      } else if (a.act === 'move') {
        if (!due && !a.clear) throw new Error('要選日期');
        TS.patch(id, { due: due });
        syncTaskRow({ id: id, title: title }, { due: due });
        caseNote(id, title, dmd + (due ? ' 改期 → ' + fmt(parseYmd(due), 'M/d') : ' 改成不排日期') + (note ? '（' + note + '）' : ''));
      } else if (a.act === 'merge') {
        // 兩件重複的合成一件：進度搬過去、工作紀錄改連過去、被併的那件刪掉
        const into = TS.listOpen().filter(function (x) { return x.id === String(a.into || ''); })[0];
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
      } else if (a.act === 'tsite') {
        const row = findTaskRow(id);
        if (row) taskSheet().getRange(row, 9).setValue(String(a.site || ''));
        caseNote(id, title, dmd + ' 廠區 → ' + (a.site || '未指定'));
      } else if (a.act === 'tmach') {
        // 事項掛哪台機台：K 欄（不寫進度歷程）
        const row = findTaskRow(id);
        if (row) taskSheet().getRange(row, 11).setValue(String(a.mach || ''));
      } else if (a.act === 'park') {
        // 💤 擱置：球交出去、很久才會有下文，但不想結案 → 回顧日寫進 B 欄
        const days = Math.max(7, Math.min(365, Number(a.days) || 45)), back = ymd(addDays(today(), days));
        const row = findTaskRow(id);
        if (row) { taskSheet().getRange(row, 10).setValue('擱置'); taskSheet().getRange(row, 2).setValue(back); }
        TS.bust();
        caseNote(id, title, dmd + ' 💤 擱置，' + fmt(parseYmd(back), 'M/d') + ' 回顧' + (note ? '（' + note + '）' : ''));
      } else if (a.act === 'flow') {
        // ☑️ 流程勾選：這件現在是哪種流程＋每一步打勾的日期（App 手動勾），存 L 欄 JSON
        const fl = String(a.fl || '');
        if (fl.length > 3000) throw new Error('太長了');
        if (fl) JSON.parse(fl);
        const row = findTaskRow(id), sh = taskSheet();
        if (row) { if (!String(sh.getRange(1, 12).getValue())) sh.getRange(1, 12).setValue('流程勾選'); sh.getRange(row, 12).setValue(fl); }
        TS.bust();
      } else if (a.act === 'mat') {
        // 📦 等料中：選幾週後回來看 → J 欄＝等料、B 欄＝回來的日子
        const wk = Math.max(1, Math.min(26, Number(a.weeks) || 4)), back = ymd(addDays(today(), wk * 7));
        const row = findTaskRow(id);
        if (row) { taskSheet().getRange(row, 10).setValue('等料'); taskSheet().getRange(row, 2).setValue(back); }
        TS.bust();
        caseNote(id, title, dmd + ' 📦 等料中，' + fmt(parseYmd(back), 'M/d') + ' 回來看' + (note ? '（' + note + '）' : ''));
      } else if (a.act === 'wake') {
        wakeTask(id, title, note);
      } else if (a.act === 'ball') {
        // 球在誰手上：換我處理＝我、等對方＝對方（只是標記，不寫進度）
        const row = findTaskRow(id);
        if (row) {
          const sh = taskSheet();
          if (String(sh.getRange(row, 10).getValue()) === '等料' && a.ball !== 'mat') sh.getRange(row, 2).setValue(''); // 料到了，回來日子清掉
          sh.getRange(row, 10).setValue(a.ball === 'me' ? '我' : a.ball === 'wait' ? '對方' : a.ball === 'watch' ? '旁觀' : a.ball === 'mat' ? '等料' : '');
          TS.bust();
        }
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
        const trow = findTaskRow(id);
        if (trow) taskSheet().getRange(trow, 11).setValue(newM);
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
          try { machHistAdd(tk.mach, dmd + ' ' + shortTitle(title) + '：' + content); } catch (e) { console.warn('機台履歷 ' + e); }
        } else if (due) { TS.patch(id, { due: due }); syncTaskRow({ id: id, title: title }, { due: due }); }
      } else throw new Error('不認得的動作');
    }
  } finally { lock.releaseLock(); }
  TS.bust();
  return res;
}

/* ============================== 📧 公司信箱 AI 祕書 ==============================
 * Make 每 2 小時：收件匣 → Gemini 整理成 JSON → 這裡建事項（含客戶、機種／機台、廠區）＋推 LINE
 * Make 寄件備份：融回了信 → 這裡找到那件事項，寫一行「已回信」＋改成等對方
 */
function mailHandle(e) {
  try {
    if (String(((e && e.parameter) || {}).key || '') !== String(MAIL_KEY)) return apiJson({ ok: false });
    const raw = String((e.postData && e.postData.contents) || '').trim();
    const cache = CacheService.getScriptCache();
    const sig = 'mail_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, raw, Utilities.Charset.UTF_8));
    if (cache.get(sig)) return apiJson({ ok: true, dup: true });
    cache.put(sig, '1', 21600);
    if (/^SENT\n/.test(raw)) return apiJson(mailSentApply(raw.slice(5)));
    if (/^ARCH\n/.test(raw)) return apiJson(mailArchive(raw.slice(5)));

    const b = JSON.parse(raw.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
    const made = [], ms = mailMachines(), madeBy = {};
    arr(b.tasks).slice(0, 10).forEach(function (t) {
      let title = String(t.title || '').trim().replace(/^🔴\s*/, '');
      if (!title) return;
      const cust = t.customer ? normCustomer(t.customer) : '';
      if (cust && title.indexOf('[') !== 0) title = '[' + cust + '] ' + title;
      if (title.length > 24) title = title.slice(0, 23) + '…';
      if (t.urgent) title = '🔴 ' + title;
      const due = /^\d{4}-\d{2}-\d{2}$/.test(String(t.due || '')) ? String(t.due) : '';
      const one = function (x) { return String(x || '').replace(/\r/g, '').trim().replace(/\n/g, ' ⏎ '); };
      const notes = fmt(new Date(), 'M/d') + ' 📧 ' + String(t.from || '').slice(0, 40) + '｜' + String(t.subject || '').slice(0, 60) +
        (t.summary ? '\n' + String(t.summary).slice(0, 200) : '') +
        (t.reply ? '\n✏️ ' + one(t.reply).slice(0, 900) : '') + (t.reply_zh ? '\n💬 中譯：' + one(t.reply_zh).replace(/^（?中譯[:：]\s*/, '').replace(/）$/, '').slice(0, 200) : '');
      const where = mailWhere(ms, cust, t.model, t.sn);
      const pk = parkedMatch(cust, String(t.subject || '') + ' ' + title, where.mach);
      if (pk) {
        syncTaskRow({ id: pk.id, title: pk.title }, { note: notes });
        wakeTask(pk.id, pk.title, '客戶來信了');
        made.push('💤→▶ ' + shortTitle(pk.title) + '（擱置的事有下文了）');
        madeBy[String(t.subject || '').trim()] = '擱置的事回來了';
        return;
      }
      TS.insert({ title: title, due: due, notes: notes, mach: where.mach, site: where.site });
      made.push(title + (where.label ? '（' + where.label + '）' : ''));
      madeBy[String(t.subject || '').trim()] = where.label || '已加';
    });
    // 融自己寄出的信（Outlook 規則副本給自己）→ 對到事項記「已回信」
    if (arr(b.sent).length) try { mailSentApply(arr(b.sent).map(function (x) { return [x.to || '', x.subject || '', '', x.gist || ''].join('\t'); }).join('\n')); } catch (e2) { console.warn(e2); }
    // 聯絡人記憶：AI 看完這批信對寄件人的判斷
    if (arr(b.contacts).length) try { contactLearn(arr(b.contacts)); } catch (e3) { console.warn(e3); }
    const text = String(b.line_text || '').trim();
    const card = arr(b.items).length ? mailCard(arr(b.items), madeBy, made.length) : null;
    // 測試期：有別人寄來的信就推卡片（連 ⚪ 也推，讓融看判斷準不準）；卡片失敗才退回純文字
    let sentCard = false;
    // 保險：月額度只剩固定卡片要用的量時，⚪／🟡 的信不推（還是會進 App），只推 🔴
    const hasHigh = arr(b.items).some(function (x) { return /high|高/.test(String(x.level || '')); });
    if (card && !hasHigh && mailQuotaLow()) { console.log('額度快用完，這批信不推'); return apiJson({ ok: true, tasks: made.length, quiet: 1 }); }
    if (card) { const r = lineApi('push', { to: CONFIG.OWNER_USER_ID, messages: [card] }); sentCard = r.getResponseCode() === 200; if (!sentCard) console.warn('信件卡片失敗：' + r.getContentText()); }
    if (!sentCard && text && (b.notify || made.length)) {
      push(text + (made.length ? '\n\n📌 已加到工作整理區 ' + made.length + ' 件：\n' + made.map(function (x) { return '・' + x; }).join('\n') : ''));
    }
    return apiJson({ ok: true, tasks: made.length });
  } catch (err) {
    alertMe('信件祕書', err);
    return apiJson({ ok: false, error: String(err && err.message || err) });
  }
}
function mailQuotaLow() {
  try {
    const c = CacheService.getScriptCache(); let u = c.get('lq_used');
    if (u === null) { const q = lineQuota(); if (q.used < 0) return false; u = String(q.used); c.put('lq_used', u, 3600); c.put('lq_lim', String(q.limit || 200), 3600); }
    const t = today(), y = t.getFullYear(), m = t.getMonth(), days = new Date(y, m + 1, 0).getDate();
    let left = 0; for (let i = t.getDate(); i <= days; i++) { const dd = new Date(y, m, i); left += 1 + (isWorkday(dd) ? 2 : 0) + (dd.getDay() === 4 ? 1 : 0); }
    return Number(u) + left + 10 >= Number(c.get('lq_lim') || 200);
  } catch (e) { return false; }
}
/* 📬 新信卡片：重要／要處理／不用處理分三段（LINE Flex） */
function mailCard(items, madeBy, nMade) {
  const lv = function (x) { const l = String(x.level || '').toLowerCase(); return /high|高|🔴/.test(l) ? 'high' : /low|低|⚪/.test(l) ? 'low' : 'mid'; };
  const g = { high: [], mid: [], low: [] };
  items.slice(0, 20).forEach(function (x) { g[lv(x)].push(x); });
  const rows = [];
  const sec = function (list, color, label, bg) {
    if (!list.length) return;
    if (rows.length) rows.push(fsep());
    rows.push(fbox('horizontal', [fx(label, { size: 'xs', weight: 'bold', color: color, flex: 0 }), fx(String(list.length), { size: 'xs', color: color, align: 'end' })], { margin: rows.length ? 'lg' : 'none' }));
    list.slice(0, 6).forEach(function (x) {
      const tag = madeBy[String(x.subject || '').trim()];
      const parts = [
        fbox('horizontal', [fx(String(x.from || '').slice(0, 30), { size: 'xs', weight: 'bold', color: C.navy, flex: 1, wrap: false }), fx(String(x.cat || ''), { size: 'xxs', color: C.light, flex: 0, wrap: false })], { spacing: 'sm' }),
        fx(String(x.summary || x.subject || '').slice(0, 80), { size: 'sm', color: '#334155', margin: 'xs' }),
      ];
      if (tag) parts.push(fx('📌 已加到工作整理區' + (tag !== '已加' ? '・' + tag : '') + (x.reply ? '・✏️ 有建議回覆' : ''), { size: 'xxs', color: '#0E7490', margin: 'xs' }));
      rows.push(fbox('vertical', parts, { backgroundColor: bg, cornerRadius: '10px', paddingAll: '10px', margin: 'sm' }));
    });
    if (list.length > 6) rows.push(fx('…還有 ' + (list.length - 6) + ' 封', { size: 'xxs', color: C.gray, margin: 'sm' }));
  };
  sec(g.high, C.red, '🔴 重要，先處理', '#FEF2F2');
  sec(g.mid, C.amber, '🟡 要處理，不急', '#FFFBEB');
  if (g.low.length) {
    if (rows.length) rows.push(fsep());
    rows.push(fx('⚪ 不用處理 ' + g.low.length + ' 封', { size: 'xs', weight: 'bold', color: C.light, margin: rows.length ? 'lg' : 'none' }));
    g.low.slice(0, 5).forEach(function (x) { rows.push(fx('・' + String(x.from || '').replace(/[（(].*$/, '').slice(0, 16) + '｜' + String(x.summary || x.subject || '').slice(0, 30), { size: 'xxs', color: C.gray, margin: 'xs', wrap: false })); });
    if (g.low.length > 5) rows.push(fx('…另有 ' + (g.low.length - 5) + ' 封通知／廣告', { size: 'xxs', color: C.light, margin: 'xs' }));
  }
  const n = g.high.length + g.mid.length + g.low.length;
  const head = (g.high.length ? '🔴 ' + g.high.length + '  ' : '') + (g.mid.length ? '🟡 ' + g.mid.length + '  ' : '') + (g.low.length ? '⚪ ' + g.low.length : '');
  const b = bubble(g.high.length ? '#991B1B' : '#0E7490', 'NEW MAIL', '📬 新信 ' + n + ' 封', head.trim(), rows, g.high.length ? '#FECACA' : '#A5F3FC');
  b.size = 'mega';
  b.footer = fbox('vertical', [{ type: 'button', style: 'primary', height: 'sm', color: C.navy, action: { type: 'uri', label: nMade ? '打開看（建議回覆在這）' : '打開工作整理區', uri: appUrl() } }], { paddingAll: '10px' });
  return { type: 'flex', altText: '📬 新信 ' + n + ' 封' + (g.high.length ? '（' + g.high.length + ' 封重要）' : ''), contents: b };
}
/* 📚 信件庫：每封信一列（之後拿來建聯絡人檔案）。Make 送來：每封一行，欄位用 \t 分開 */
const MAIL_ARCH_HEAD = ['資料夾', 'UID', '日期', '寄件人', '寄件信箱', '收件人', '副本', '主旨', '附件', '內容'];
function mailArchSheet() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  let sh = ss.getSheetByName('信件庫');
  if (!sh) { sh = ss.insertSheet('信件庫'); sh.appendRow(MAIL_ARCH_HEAD); sh.setFrozenRows(1); }
  return sh;
}
function mailArchive(body) {
  const sh = mailArchSheet(), n = sh.getLastRow();
  const have = {};
  if (n > 1) sh.getRange(2, 1, n - 1, 2).getValues().forEach(function (r) { have[r[0] + '#' + r[1]] = 1; });
  const rows = [];
  body.split('\n').forEach(function (l) {
    const p = l.split('\t');
    if (p.length < 10 || !p[1]) return;
    const k = p[0] + '#' + p[1];
    if (have[k]) return; have[k] = 1;
    rows.push(p.slice(0, 10).map(function (x, i) { x = String(x || '').trim(); return i === 9 ? x.slice(0, 1500) : x.slice(0, 300); }));
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 10).setNumberFormat('@').setValues(rows);
  return { ok: true, got: body.split('\n').length, added: rows.length, total: sh.getLastRow() - 1 };
}
/* 👥 聯絡人記憶：信箱｜名字｜公司｜職位｜常談的事｜常問的問題｜相關機台｜來信數｜最近一次｜備註 */
const CONTACT_HEAD = ['信箱', '名字', '公司', '職位', '常談的事', '常問的問題', '相關機台', '來信數', '最近一次', '備註'];
function contactSheet() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  let sh = ss.getSheetByName('聯絡人記憶');
  if (!sh) { sh = ss.insertSheet('聯絡人記憶'); sh.appendRow(CONTACT_HEAD); sh.setFrozenRows(1); }
  return sh;
}
function contactLearn(list) {
  const sh = contactSheet(), n = sh.getLastRow();
  const vals = n > 1 ? sh.getRange(2, 1, n - 1, 10).getValues() : [];
  const at = {}; vals.forEach(function (r, i) { at[String(r[0]).toLowerCase()] = i; });
  const today = fmt(new Date(), 'yyyy-MM-dd');
  const merge = function (old, add, max) {
    const a = String(old || '').split('、').concat(String(add || '').split(/[、,，]/)).map(function (x) { return x.trim(); }).filter(Boolean);
    return a.filter(function (x, i) { return a.indexOf(x) === i; }).slice(-max).join('、');
  };
  list.forEach(function (c) {
    const em = String(c.email || '').toLowerCase().trim();
    if (!/@/.test(em) || (priv('me_mail', '') && em.indexOf(priv('me_mail', '') + '@') >= 0)) return;
    let i = at[em];
    if (i === undefined) { vals.push([em, '', '', '', '', '', '', 0, '', '']); i = vals.length - 1; at[em] = i; }
    const r = vals[i];
    if (c.name && !r[1]) r[1] = c.name;
    if (c.company && !r[2]) r[2] = normCustomer(c.company) || c.company;
    if (c.role && !r[3]) r[3] = c.role;
    r[4] = merge(r[4], c.topics, 8); r[5] = merge(r[5], c.asks, 6); r[6] = merge(r[6], c.machines, 8);
    r[7] = (Number(r[7]) || 0) + 1; r[8] = today;
  });
  if (vals.length) sh.getRange(2, 1, vals.length, 10).setValues(vals);
}
/* 給 Gemini 看的聯絡人重點（Make 在問 Gemini 之前先抓這個）：?api=mailctx&key=… */
function contactBrief() {
  const sh = contactSheet(), n = sh.getLastRow();
  let me = ''; try { const L = aboutList(); if (L.length) me = '【關於 ' + priv('me', '使用者') + '（他要你記得的事，寫建議回覆時照做）】\n' + L.slice(-30).map(function (r) { return '・' + r[1]; }).join('\n') + '\n\n【聯絡人】\n'; } catch (e) { /* ignore */ }
  if (n < 2) return me;
  return me + sh.getRange(2, 1, n - 1, 7).getValues().filter(function (r) { return r[0] && (r[2] || r[3]); })
    .map(function (r) { return r[0] + '｜' + r[1] + '｜' + r[2] + (r[3] ? '・' + r[3] : '') + (r[4] ? '｜常談：' + String(r[4]).slice(0, 60) : '') + (r[6] ? '｜機台：' + String(r[6]).slice(0, 40) : ''); })
    .join('\n').slice(0, 12000);
}

/* 機台清單（客戶、機種、序號、廠區） */
function mailMachines() {
  try {
    const sh = machineSheet();
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, 9).getDisplayValues().filter(function (r) { return r[0] || r[3]; })
      .map(function (r) { return { c: normCustomer(r[0]), label: machineLabel(r), model: String(r[2] || ''), base: String(r[2] || '').replace(/（.*?）|\(.*?\)/g, '').replace(/\s+/g, ''), sn: String(r[3] || ''), site: String(r[8] || '') }; });
  } catch (e) { return []; }
}
/* 信裡的機種／序號 → 掛到哪台（對不到就只掛機種） */
function mailWhere(ms, cust, model, sn) {
  const n = function (x) { return String(x || '').toUpperCase().replace(/[\s\-_#]/g, ''); };
  const mine = ms.filter(function (m) { return !cust || m.c === cust; });
  const S = n(sn), M = n(model);
  if (S.length >= 4) {
    const hit = mine.filter(function (m) { const k = n(m.sn); return k.length >= 4 && (k.indexOf(S) >= 0 || S.indexOf(k) >= 0); });
    if (hit.length === 1) return { mach: hit[0].label, site: hit[0].site, label: hit[0].label };
  }
  if (M.length >= 2) {
    const hit = mine.filter(function (m) { const k = n(m.base); return k && (k === M || k.indexOf(M) === 0 || M.indexOf(k) === 0); });
    if (hit.length === 1) return { mach: hit[0].label, site: hit[0].site, label: hit[0].label };
    if (hit.length) {
      const sites = hit.map(function (m) { return m.site; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
      return { mach: '機種:' + hit[0].base, site: sites.length === 1 ? sites[0] : '', label: hit[0].base };
    }
    if (cust) return { mach: '機種:' + String(model).replace(/\s+/g, ''), site: '', label: String(model).trim() };
  }
  return { mach: '', site: '', label: '' };
}
/* 寄件備份：每行「收件人\t主旨\t日期\t開頭幾個字」→ 找主旨對得上的信件事項 */
function mailSubjKey(s) {
  let x = String(s || '').trim();
  for (let i = 0; i < 4; i++) x = x.replace(/^\s*(re|fw|fwd|aw|sv|回覆|回复|答覆|轉寄|转发|轉送)\s*[:：]\s*/i, '');
  return x.replace(/\s+/g, ' ').toLowerCase().slice(0, 40);
}
function mailSentApply(body) {
  const lines = body.split('\n').map(function (l) { return l.split('\t'); }).filter(function (p) { return p.length >= 2 && p[1].trim(); });
  const open = TS.listOpen().filter(function (t) { return t.notes.indexOf('📧') >= 0; });
  const keys = open.map(function (t) {
    const m = /📧[^｜\n]*｜([^\n]*)/.exec(t.notes); return m ? mailSubjKey(m[1]) : '';
  });
  const dmd = fmt(new Date(), 'M/d'), done = {}, hits = [];
  lines.forEach(function (p) {
    const k = mailSubjKey(p[1]);
    if (k.length < 4) return;
    open.forEach(function (t, i) {
      const tk = keys[i];
      if (!tk || done[t.id] || !(tk === k || (tk.length >= 8 && k.indexOf(tk) >= 0) || (k.length >= 8 && tk.indexOf(k) >= 0))) return;
      done[t.id] = 1;
      const tip = String(p[3] || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (t.notes.indexOf(dmd + ' 進度：已回信') >= 0) return; // 今天記過了
      caseNote(t.id, t.title, dmd + ' 進度：已回信' + (tip ? '：' + tip : ''));
      const row = findTaskRow(t.id);
      if (row) taskSheet().getRange(row, 10).setValue('對方');
      hits.push(shortTitle(t.title));
    });
  });
  TS.bust();
  return { ok: true, sent: lines.length, matched: hits.length, tasks: hits };
}

/* ---------- 🪄 AI 整理事項：融隨口講的話（可以用語音打）→ 標題＋內容＋客戶／機台／日期／急件 ----------
   用 Google Gemini 的免費額度（AI Studio 的金鑰，沒開帳單就不會收錢）。金鑰存在 Script Property GEMINI_KEY，
   從 App ⚙️ 設定貼（不放 GitHub）。沒金鑰或連不上時 App 會用自己的簡單規則整理。 */
function aiPost(e) {
  try {
    const b = JSON.parse((e.postData && e.postData.contents) || '{}');
    dailyCheckKey(b.k);
    if (b.setkey !== undefined) {
      const k = String(b.setkey || '').trim();
      if (!k) { PropertiesService.getScriptProperties().deleteProperty('GEMINI_KEY'); return apiJson({ ok: true, has: false }); }
      if (!/^[A-Za-z0-9_\-]{20,80}$/.test(k)) return apiJson({ ok: false, error: '金鑰看起來不對（應該是一串英數字，AIza 開頭）' });
      PropertiesService.getScriptProperties().setProperty('GEMINI_KEY', k);
      const t = aiTidy({ kind: 'title', text: '測試：客戶 Z軸馬達要換' });
      if (!t.ok) { PropertiesService.getScriptProperties().deleteProperty('GEMINI_KEY'); return apiJson({ ok: false, error: '金鑰試不過：' + t.error }); }
      return apiJson({ ok: true, has: true });
    }
    if (b.has) return apiJson({ ok: true, has: !!prop('GEMINI_KEY') });
    return apiJson(aiTidy(b));
  } catch (err) { return apiJson({ ok: false, error: String(err && err.message || err) }); }
}

function aiTidy(b) {
  const key = prop('GEMINI_KEY');
  if (!key) return { ok: false, nokey: 1, error: '還沒設定 AI 金鑰' };
  const kind = String(b.kind || 'new'), text = String(b.text || '').slice(0, 2000).trim();
  if (!text) return { ok: false, error: '沒有內容' };
  const ctx = b.ctx || {}, today = logDate(), wd = WEEK[parseYmd(today).getDay()];
  const head = '你是半導體設備客服工程師融的工作祕書。融用口語（常常是語音輸入，可能有錯字、贅字、重複）講一件工作上的事，' +
    '請幫他整理成乾淨、專業、好讀的繁體中文。機台型號、零件、英文名詞保持原文（例如 Z軸、SN0001、PM）。不要加他沒講的事，不要客套話。' +
    '今天是 ' + today + '（週' + wd + '）。\n';
  let ask;
  if (kind === 'new') {
    ask = '這是要「新增一件事項」。客戶清單：' + JSON.stringify(arr(ctx.customers).slice(0, 60)) + '\n' +
      '機台清單（i｜客戶｜機種｜編號｜廠區）：\n' + arr(ctx.machines).slice(0, 200).map(function (m) { return [m.i, m.c, m.mo, m.sn, m.site].join('｜'); }).join('\n') + '\n' +
      (ctx.cust ? '融已經選了客戶：' + ctx.cust + '\n' : '') +
      '回傳 JSON：{"title":"事項標題，一眼看懂要做什麼，6～18 字，不要含客戶名","note":"細節（原因、現況、要注意的），沒有就空字串，條列用「・」","customer":"客戶清單裡的名字，對不到就空字串","machine":機台清單的 i（數字），對不到就 -1,"due":"他講了哪天要去或要做就填 YYYY-MM-DD，沒講就空字串","urgent":他有講急／趕／馬上就 true，否則 false}';
  } else if (kind === 'multi') {
    ask = '這段話裡融「一次講了好幾件事」（例如跑完現場回來一次交代）。請拆成一件一件，每件先對到他現有的事項。\n客戶清單：' + JSON.stringify(arr(ctx.customers).slice(0, 60)) + '\n' +
      '現有事項（id｜客戶｜標題｜機台）：\n' + arr(ctx.tasks).slice(0, 150).map(function (t) { return [t.id, t.c, t.t, t.m].join('｜'); }).join('\n') + '\n' +
      '回傳 JSON：{"items":[{"id":"對到的現有事項 id，對不到（是新的事）就空字串","customer":"客戶清單裡的名字","title":"這件事的標題，6～18 字，不含客戶名","note":"這次的進度或結果，一兩句","done":他說這件做完了／好了／OK 了就 true,"ball":"wait（他已經詢問／寄出／在等別人回）或 me（別人回了、換他做）或空字串","due":"他講了哪天要做就填 YYYY-MM-DD，否則空字串","urgent":很急就 true}]}。一件事只出現一次，不要編他沒講的事。';
  } else if (kind === 'title') {
    ask = '這是要「改事項標題」' + (ctx.cur ? '（原本的標題：' + ctx.cur + '）' : '') + '。回傳 JSON：{"title":"6～18 字、一眼看懂要做什麼，不要含客戶名"}';
  } else if (kind === 'work') {
    ask = '這是「今天處理了什麼」的紀錄' + (ctx.cur ? '（事項：' + ctx.cur + '）' : '') + '。回傳 JSON：{"content":"今天做了什麼，簡潔完整","next":"下一步／在等什麼，沒有就空字串","due":"他講了下次哪天就填 YYYY-MM-DD，否則空字串","done":他有講做完了／好了／OK 了就 true}';
  } else {
    ask = '這是「' + (kind === 'done' ? '結案結果' : '事項進度') + '」' + (ctx.cur ? '（事項：' + ctx.cur + '）' : '') + '。回傳 JSON：{"note":"整理後的' + (kind === 'done' ? '結果' : '進度') + '，一兩句，重點先講","due":"他講了下次哪天就填 YYYY-MM-DD，否則空字串"}';
  }
  const prompt = head + ask + '\n只回 JSON。\n\n融講的話：\n' + text;
  const cc = CacheService.getScriptCache(), models = [prop('GEMINI_MODEL'), cc.get('ai_model'), 'gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-flash-lite']
    .filter(function (m, i, a) { return m && a.indexOf(m) === i; });
  let last = '';
  for (let i = 0; i < models.length; i++) {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': key },
      payload: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } })
    });
    const code = r.getResponseCode(), body = r.getContentText();
    if (code === 404 || code === 400 && /not found|not supported/i.test(body)) { last = models[i] + ' 不能用'; continue; }
    if (code === 429) return { ok: false, error: '今天的免費額度用完了，明天再試' };
    if (code === 400 && /API key/i.test(body) || code === 403) return { ok: false, error: '金鑰不能用（' + code + '）' };
    if (code !== 200) { last = 'Gemini 回 ' + code; continue; }
    try {
      const j = JSON.parse(body), t = (((j.candidates || [])[0] || {}).content || {}).parts || [];
      const s = t.map(function (p) { return p.text || ''; }).join('').replace(/^```(?:json)?|```$/g, '').trim();
      const out = JSON.parse(s);
      cc.put('ai_model', models[i], 21600);
      return { ok: true, r: Array.isArray(out) ? out[0] || {} : out, model: models[i] };
    } catch (err) { last = '看不懂 AI 回的內容'; }
  }
  return { ok: false, error: last || 'AI 沒回應' };
}

function apiJson(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function apiGet(p) {
  try {
    dailyCheckKey(p.k);
    try { ensureSnapTrigger(); ensureEveTrigger(); } catch (err) { /* ignore */ }
    if (p.update) return apiJson(autoUpdate(String(p.update)));
    if (p.inbox === '1') { let url = ''; try { url = inboxUrl(); } catch (e) { /* ignore */ } return apiJson({ ok: true, ikey: inboxKey(), inbox: inboxList(), url: url, mread: mreadGet() }); } // 📥 送件金鑰＋待確認（不用等快照）
    if (p.board === '1') return apiJson(boardDigest()); // 🏢 董事會：靈兒的每日整理
    if (p.game === 'bak') { let lg = []; try { lg = JSON.parse(prop('GAME_LOG') || '[]').reverse(); } catch (e) { /* ignore */ } return apiJson({ ok: true, ver: 'gs-1204b', list: gameBakList(), log: lg }); }
    if (p.game === '1') {
      const g = gameLoad();
      if (p.rev && Number(p.rev) === (Number(g.rev) || 0)) return apiJson({ ok: true, ver: 'gs-1204b', same: 1, rev: Number(g.rev) || 0 });
      return apiJson({ ok: true, ver: 'gs-1204b', game: { state: g, none: !gameRaw(), hist: prop('GAMEH') || '' } });
    } // 城市：只讀城市（很快）
    // 快取裡的資料「有新寫入還沒算進去」超過 1 分鐘（背景排程沒跑到）→ 當場重算，不讓任何一台看到舊資料
    let snap = p.fresh === '1' ? null : dashSnapGet();
    if (snap) { const c = CacheService.getScriptCache(), w = c.get('dsnap_w') || '', bw = c.get('dsnap_bw'); if (w && bw !== w && c.get('dsnap_mw') !== w && Date.now() - Number(w) > 60000) snap = null; }
    if (!snap) snap = dashSnapRefresh();
    if (p.lite !== '1') { try { snap.mread = mreadGet(); snap.inbox = inboxList(); snap.mlink = mlinkGet(); snap.ling = lingRead('靈兒分析', 2); snap.minfo = lingRead('機台資料', 1); } catch (e) { /* ignore */ } } // 讀信摘要／📥：Claude 直接寫試算表不會讓快照重算 → 每次現讀
    if (p.lite !== '1') snap.priv = privAll();
    return apiJson({ ok: true, snap: p.lite === '1' ? liteSnap(snap) : snap });
  } catch (err) { return apiJson({ ok: false, error: String(err && err.message || err) }); }
}

function apiPost(e) {
  try {
    const body = JSON.parse((e.postData && e.postData.contents) || '{}');
    dailyCheckKey(body.k);
    const w0 = CacheService.getScriptCache().get('dsnap_w') || '', wNow = String(Date.now());
    CacheService.getScriptCache().put('dsnap_w', wNow, 21600); // 有寫入：排程中的舊快照不要蓋過來、快照要重算
    const idMap = {};
    const results = arr(body.ops).map(function (op) {
      try {
        if (op.id && idMap[op.id]) op.id = idMap[op.id];
        if (String(op.id || '').indexOf('tmp') === 0) return { seq: op.seq, ok: false, error: '事項還沒建立成功' };
        const dk = op.cid && op.seq ? 'op_' + op.cid + '_' + op.seq : '', cc = CacheService.getScriptCache();
        if (dk) { const was = cc.get(dk); if (was) { const w = JSON.parse(was); if (op.tmp && w.id) idMap[op.tmp] = w.id; return { seq: op.seq, ok: true, id: w.id || '', tmp: op.tmp || '', rev: w.rev || undefined, dup: 1 }; } }
        const r = dashActCore(op) || {};
        if (dk) cc.put(dk, JSON.stringify({ id: r.id || '', rev: r.rev || 0 }), 21600);
        if (op.tmp && r.id) idMap[op.tmp] = r.id;
        return { seq: op.seq, ok: true, id: r.id || '', tmp: op.tmp || '', rev: r.rev || undefined };
      } catch (err) { const m = String(err && err.message || err); return { seq: op.seq, ok: false, error: m, conflict: /另一台裝置/.test(m) ? 1 : undefined }; }
    });
    // 寫完馬上回（不再當場整份重算，那要 10～30 秒）：
    // 只存城市 → 把快取裡的城市換掉；其他 → 快取標成「有新資料」，每分鐘的排程在背景重算
    const ops = arr(body.ops);
    if (ops.some(function (o) { return o.act === 'game' || o.act === 'game_restore'; })) {
      try { dashSnapPatch(function (s) { const g = s.game = s.game || {}; g.state = gameLoad(); g.none = false; g.hist = prop('GAMEH') || ''; }); } catch (err) { console.warn('快照換城市失敗：' + err); }
    }
    if (ops.some(function (o) { return MONEY_ACTS[o.act]; })) {
      snapMoneyNow();
      if (ops.every(function (o) { return MONEY_ACTS[o.act] || o.act === 'game'; })) moneyMarkFresh(w0, wNow);
    }
    if (ops.every(function (o) { return o.act === 'game'; })) { try { const c = CacheService.getScriptCache(); if (c.get('dsnap_bw') === w0) c.put('dsnap_bw', wNow, 21600); } catch (err) { /* ignore */ } }
    try { ensureSnapTrigger(); ensureEveTrigger(); } catch (err) { /* ignore */ }
    let snapOut = null; // 快速記帳頁（lite）：記完直接帶回最新的今天花費，不用再讀一次
    if (body.lite && ops.some(function (o) { return MONEY_ACTS[o.act]; })) { try { const sn = dashSnapGet(); if (sn) snapOut = liteSnap(sn); } catch (err) { /* ignore */ } }
    return apiJson({ ok: true, results: results, snap: snapOut, light: 1, wt: Number(wNow), ver: 'gs-1204b' });
  } catch (err) { return apiJson({ ok: false, error: String(err && err.message || err) }); }
}

/* 快速記帳只要記帳的部分（小很多，手機打開比較快） */
function liteSnap(s) {
  const m = s.money || {};
  return { lite: 1, at: s.at || 0, mat: s.mat || 0, today: s.today, now: s.now,
    money: { top: m.top, cats: m.cats, list: m.list, dayOut: m.dayOut, rows: arr(m.rows).filter(function (r) { return r[1] === 1; }) },
    asset: { fuel: (s.asset && s.asset.fuel) || [] },
    priv: { inc_def: priv('inc_def', {}), fixq: priv('fixq', []), emo: priv('emo', {}) } };
}

/* 快照存在 CacheService（每塊 90KB，最多 6 小時） */
function dashSnapGet() {
  try {
    const c = CacheService.getScriptCache();
    const n = Number(c.get('dsnap_n') || 0);
    if (!n) return null;
    if ((c.get('dsnap_cv') || '') !== (prop('CODE_VER') || '')) return null; // 後台換了新版：舊快照少了新欄位，重算
    const keys = [];
    for (let i = 0; i < n; i++) keys.push('dsnap_' + i);
    const parts = c.getAll(keys);
    let s = '';
    for (let i = 0; i < n; i++) { if (parts['dsnap_' + i] == null) return null; s += parts['dsnap_' + i]; }
    const snap = JSON.parse(s);
    if (snap.today !== logDate()) return null; // 過了半夜就重算
    if (snap.ver !== 'gs-1204b') return null; // 後台換新版：舊快照不要用
    return snap;
  } catch (e) { return null; }
}

/* 每 10 分鐘的排程（e 有值）算到一半，如果手機或電腦剛好寫了東西，就不要用舊資料蓋掉寫入後的新快照 */
function dashSnapPut(snap) {
  const s = JSON.stringify(snap), size = 90000, put = {};
  let n = 0;
  for (let i = 0; i < s.length; i += size) put['dsnap_' + (n++)] = s.slice(i, i + size);
  put.dsnap_n = String(n);
  CacheService.getScriptCache().putAll(put, 21600);
}
/* 改快取裡的快照一小塊（沒有快取就算了，下次讀會整份重算） */
function dashSnapPatch(fn) { const snap = dashSnapGet(); if (!snap) return; fn(snap); dashSnapPut(snap); }
function dashSnapRefresh(e) {
  const c0 = CacheService.getScriptCache(), w0 = c0.get('dsnap_w') || '', at = Date.now();
  TS.bust();
  const snap = dashData();
  snap.at = at; // 這份快照是什麼時候開始算的（App 用來判斷是不是比自己剛寫的舊）
  if ((c0.get('dsnap_w') || '') !== w0) return snap; // 算的途中又有人寫入：這份不存（下一分鐘會再算）
  try { dashSnapPut(snap); c0.putAll({ dsnap_bw: w0, dsnap_at: String(at), dsnap_day: snap.today, dsnap_cv: prop('CODE_VER') || '' }, 21600); } catch (err) { console.warn('快照存不進快取：' + err); }
  return snap;
}
/* 每 5 分鐘：有新寫入、換日、或快照超過 1 小時才重算，沒事就馬上結束
 * 免費帳號的排程每天總共只能跑 90 分鐘：這樣一天大約只用 20～30 分鐘 */
function dashSnapTick() {
  try { if (!prop('CFG')) cfgP('SPREADSHEET_ID'); } catch (e) { /* ignore */ }
  try { menuEnsure(); } catch (e) { /* ignore */ }
  try { stockNewsTick(); } catch (e) { console.warn('持股新聞 ' + e); }
  const c = CacheService.getScriptCache(), w = c.get('dsnap_w') || '', bw = c.get('dsnap_bw');
  const n = Number(c.get('dsnap_n') || 0), age = Date.now() - Number(c.get('dsnap_at') || 0), day = c.get('dsnap_day');
  if (n && bw !== null && bw === w && age < 60 * 60000 && day === logDate() && (c.get('dsnap_cv') || '') === (prop('CODE_VER') || '')) return;
  dashSnapRefresh({ tick: 1 });
}
/* 第一次用到新版就自己把排程換成每分鐘（不用再手動執行 setupTriggers） */
function ensureSnapTrigger() {
  if (prop('SNAP_TRIG') === '3') return;
  ScriptApp.getProjectTriggers().forEach(function (t) { const h = t.getHandlerFunction(); if (h === 'dashSnapRefresh' || h === 'dashSnapTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dashSnapTick').timeBased().everyMinutes(5).create();
  PropertiesService.getScriptProperties().setProperty('SNAP_TRIG', '3');
}
/* 晚安卡改到 23:30（融 23:30 以後才睡）：第一次用到新版就自己換排程 */
function ensureEveTrigger() {
  if (prop('EVE_AT') === '2330') return;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'eveningBrief') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('eveningBrief').timeBased().everyDays(1).atHour(23).nearMinute(30).create();
  PropertiesService.getScriptProperties().setProperty('EVE_AT', '2330');
}

/* ============================== 🚀 後台自動更新 ==============================
 * 程式放在 GitHub（apps-script/Code.gs、App.html、VERSION）。App 每次打開會問後台「你是不是最新版」，
 * 不是的話後台自己去 GitHub 拿新程式 → 換掉 程式碼.gs 和 App.html → 建新版本 → 把網頁應用程式切到新版本。
 * 不用再手動貼、手動部署。VERSION＝兩個檔案的指紋，抓到的檔案指紋對不上（GitHub 還沒更新完）就不換。
 * 需要：script.google.com/home/usersettings 打開「Google Apps Script API」＋ appsscript.json 加上權限（只要做一次）
 */
const SELF_BASES = ['https://chenshing0923-eng.github.io/work-app/apps-script/', 'https://raw.githubusercontent.com/chenshing0923-eng/work-app/main/apps-script/'];
function sha12(t) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('').slice(0, 12); }
function autoUpdate(want) {
  const cur = prop('CODE_VER') || '';
  if (want && want === cur) return { ok: true, same: 1, ver: cur };
  const c = CacheService.getScriptCache();
  if (c.get('upd_busy')) return { ok: true, busy: 1, ver: cur };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return { ok: true, busy: 1, ver: cur };
  c.put('upd_busy', '1', 120);
  try {
    // 兩個地方都試（GitHub Pages、GitHub 原始檔），抓到「指紋對得上」的那組才用
    let ver = '', code = '', app = '';
    SELF_BASES.some(function (base) {
      try {
        const get = function (f) { const r = UrlFetchApp.fetch(base + f + '?_=' + Date.now(), { muteHttpExceptions: true }); if (r.getResponseCode() !== 200) throw new Error(f + ' HTTP ' + r.getResponseCode()); return r.getContentText('UTF-8'); };
        const v = get('VERSION').trim();
        if (!v || v === cur) { ver = v; return true; }
        const c1 = get('Code.gs'), a1 = get('App.html');
        if (sha12(c1 + '\n' + a1) !== v) return false;
        ver = v; code = c1; app = a1; return true;
      } catch (e) { console.warn('自動更新抓檔失敗：' + base + ' ' + e); return false; }
    });
    if (ver && ver === cur) return { ok: true, same: 1, ver: cur };
    if (!code) return { ok: true, wait: 1, ver: cur }; // GitHub 還沒全部更新好（或抓不到）就等下次
    if (code.indexOf('function doGet(') < 0 || code.indexOf('function autoUpdate(') < 0 || app.indexOf('</html>') < 0) throw new Error('新程式看起來不完整，不更新');
    const dep = (/\/s\/([^/]+)\/exec/.exec(CONFIG.WEBAPP_URL) || [])[1]; // 先確認知道要換哪個部署，才動程式和版本
    if (!dep) throw new Error('不知道後台網址，先不更新');
    const id = ScriptApp.getScriptId(), H = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
    const api = function (method, path, body) {
      const r = UrlFetchApp.fetch('https://script.googleapis.com/v1/projects/' + id + path, { method: method, headers: H, contentType: 'application/json', payload: body ? JSON.stringify(body) : undefined, muteHttpExceptions: true });
      if (r.getResponseCode() >= 300) throw new Error(method + ' ' + path + ' → ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
      return JSON.parse(r.getContentText() || '{}');
    };
    const files = api('get', '/content').files || [];
    let hitCode = false, hitApp = false;
    const out = files.filter(function (f) { return !(f.type === 'HTML' && f.name === 'Quick'); }).map(function (f) {
      if (f.type === 'SERVER_JS' && /function doGet\(/.test(f.source || '')) { hitCode = true; return { name: f.name, type: f.type, source: code }; }
      if (f.type === 'HTML' && f.name === 'App') { hitApp = true; return { name: f.name, type: f.type, source: app }; }
      return { name: f.name, type: f.type, source: f.source };
    });
    if (!hitCode) throw new Error('找不到 程式碼.gs');
    if (!hitApp) out.push({ name: 'App', type: 'HTML', source: app });
    api('put', '/content', { files: out });
    const v = api('post', '/versions', { description: 'auto ' + ver }).versionNumber;
    api('put', '/deployments/' + dep, { deploymentConfig: { scriptId: id, versionNumber: v, manifestFileName: 'appsscript', description: 'auto ' + ver } });
    PropertiesService.getScriptProperties().setProperties({ CODE_VER: ver, CODE_AT: nowStr(), CODE_N: String((Number(prop('CODE_N')) || 1) + 1) });
    try { // 上限 200 算的是「留著的版本」；v 是流水號，刪掉舊的也不會變小，所以要真的數
      const kept = (api('get', '/versions?pageSize=200').versions || []).length;
      if (kept >= 185) alertMe('自動更新', '留著的版本已經有 ' + kept + ' 個（Google 上限 200），請到 Apps Script「專案記錄」刪掉舊版本');
    } catch (e) { console.warn('數版本數失敗（不影響更新）：' + e); }
    return { ok: true, updated: 1, ver: ver, v: v };
  } catch (err) {
    alertMe('自動更新後台', err);
    return { ok: false, error: String(err && err.message || err) };
  } finally { c.remove('upd_busy'); lock.releaseLock(); }
}
/* 第一次設定好之後，在 Apps Script 手動執行一次這個，確認自動更新能用 */
function testAutoUpdate() { PropertiesService.getScriptProperties().deleteProperty('CODE_VER'); console.log(JSON.stringify(autoUpdate(''))); }

/* ============================== 🐞 出錯回報 ==============================
 * App（手機、平板、電腦）或後台出錯 → 記在 ERR_LOG（最近 30 筆）
 * 同一種錯 24 小時內只用 LINE 通知一次、一天最多 3 則、一個月最多 20 則（LINE 免費推播每月 200 則）
 * LINE 傳「錯誤紀錄」看最近的、「清除錯誤」清掉
 */
function trPost(e) {
  try {
    const b = JSON.parse((e.postData && e.postData.contents) || '{}');
    dailyCheckKey(b.k);
    const lines = String(b.text || '').slice(0, 20000).split('\n');
    // 一段一段翻（太長會失敗）；專有名詞（型號、SN）保留
    const out = [], chunk = [];
    const flush = function () { if (!chunk.length) return; out.push(LanguageApp.translate(chunk.join('\n'), 'zh-TW', 'en')); chunk.length = 0; };
    let len = 0;
    lines.forEach(function (l) { if (len + l.length > 3500) { flush(); len = 0; } chunk.push(l); len += l.length + 1; });
    flush();
    return apiJson({ ok: true, text: out.join('\n') });
  } catch (err) { return apiJson({ ok: false, error: String(err && err.message || err) }); }
}
/* 👣 操作紀錄：App 送來點哪裡／捲動／各頁停留，一段一列寫進「操作紀錄」分頁（Claude 每晚看這個學習融的習慣）。不碰快照、不用 script lock */
function ulogSheet() {
  const b = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  let sh = b.getSheetByName('操作紀錄');
  if (sh) return sh;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('忙碌中');
  try {
    sh = b.getSheetByName('操作紀錄');
    if (sh) return sh;
    sh = b.insertSheet('操作紀錄');
    sh.getRange(1, 1, 1, 11).setValues([['時間', '工作階段', '裝置', '視窗', '版本', '開了幾秒', '怎麼打開', '各頁停留秒數 JSON', '點擊 JSON [秒,頁,按了什麼,x%,y%,捲到]', '捲動 JSON {頁:[次,px,最深%]}', '點擊數']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    return sh;
  } finally { lock.releaseLock(); }
}
function ulogPost(e) {
  try {
    const b = JSON.parse((e.postData && e.postData.contents) || '{}');
    dailyCheckKey(b.k);
    const r = b.r || {}, J = function (x, n) { const s = JSON.stringify(x || {}); return s.length > n ? s.slice(0, n) : s; };
    ulogSheet().appendRow([nowStr(), String(r.sid || '').slice(0, 10), String(r.dev || '').slice(0, 20), String(r.wh || '').slice(0, 12), String(r.v || '').slice(0, 8),
      Number(r.sec) || 0, (r.first ? '開啟 ' : '') + String(r.src || '').slice(0, 30), J(r.dw, 3000), J(arr(r.ck).slice(0, 60), 30000), J(r.sc, 3000), arr(r.ck).length]);
    return apiJson({ ok: true });
  } catch (err) { return apiJson({ ok: false }); }
}

function errPost(e) {
  try {
    const b = JSON.parse((e.postData && e.postData.contents) || '{}');
    dailyCheckKey(b.k);
    arr(b.list).slice(0, 5).forEach(function (x) { errLog({ src: String(x.src || 'App').slice(0, 20), w: String(x.w || '').slice(0, 60), m: String(x.m || '').slice(0, 200), at: String(x.at || '').slice(0, 80), v: String(x.v || '').slice(0, 12), d: String(x.d || '').slice(0, 20) }, false); });
    return apiJson({ ok: true });
  } catch (err) { return apiJson({ ok: false }); }
}
function errLog(x, fromServer) {
  x.t = nowStr();
  let l = []; try { l = JSON.parse(prop('ERR_LOG') || '[]'); } catch (e) { /* ignore */ }
  const sig = (x.src + x.m).slice(0, 80), last = l[l.length - 1];
  if (last && (last.src + last.m).slice(0, 80) === sig) { last.n = (last.n || 1) + 1; last.t = x.t; } else l.push(x);
  let s = JSON.stringify(l.slice(-30));
  while (s.length > 8500 && l.length > 1) { l.shift(); s = JSON.stringify(l.slice(-30)); }
  PropertiesService.getScriptProperties().setProperty('ERR_LOG', s);
  if (fromServer) return; // 後台的錯已經寄信，不另外推 LINE
  const c = CacheService.getScriptCache(), key = 'errp_' + sha12(sig), day = logDate();
  if (c.get(key)) return;
  let cnt = {}; try { cnt = JSON.parse(prop('ERR_PUSH') || '{}'); } catch (e) { /* ignore */ }
  if (cnt.m !== day.slice(0, 7)) cnt = { m: day.slice(0, 7), mn: 0 };
  if (cnt.d !== day) { cnt.d = day; cnt.n = 0; }
  if (cnt.n >= 3 || (cnt.mn || 0) >= 20) return; // 一天最多 3 則、一個月最多 20 則（留額度給早安卡、股票卡）
  cnt.n++; cnt.mn = (cnt.mn || 0) + 1; PropertiesService.getScriptProperties().setProperty('ERR_PUSH', JSON.stringify(cnt));
  c.put(key, '1', 86400);
  push('🐞 App 出錯了（' + (x.d || x.src) + '）\n' + x.m + (x.at ? '\n位置：' + x.at : '') + (x.w ? '\n當時在：' + x.w : '') + '\n\n我已經記下來了，傳「錯誤紀錄」可以看全部。截這則給 Claude 就能修。');
}
function errText() {
  let l = []; try { l = JSON.parse(prop('ERR_LOG') || '[]'); } catch (e) { /* ignore */ }
  if (!l.length) return '✅ 最近沒有錯誤紀錄';
  return '🐞 最近的錯誤（新的在上）\n\n' + l.slice(-10).reverse().map(function (x) {
    return '・' + x.t + '｜' + (x.d || x.src) + (x.n > 1 ? '（' + x.n + ' 次）' : '') + '\n' + x.m + (x.at ? '\n　' + x.at : '') + (x.w ? '\n　在：' + x.w : '') + (x.v ? '\n　App ' + x.v : '');
  }).join('\n\n') + '\n\n（截圖給 Claude 就能修；傳「清除錯誤」清掉）';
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

/* 一期最多幾天：結算日會前後移，一月這期（12/22～1/26）有 36 天，以前寫死 35 天整期被跳過 */
const FUEL_MAX_DAYS = 45;
function _fuelRow(date, periods) {
  const key = ymd(date);
  const hits = (periods || fuelPeriods()).filter(function (p) { return key >= ymd(p.start) && key <= ymd(p.end); });
  if (!hits.length) return null;
  hits.sort(function (a, b) { return b.start - a.start; });
  const p = hits[0];
  const row = 8 + Math.round((parseYmd(key) - p.start) / 86400000);
  if (row > 42 && !p.sheet.getRange(row, 4).getFormula()) return null; // 第 43 列以後月分頁可能沒有里程公式，寫了也不會算進去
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
  milesDirty();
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
    if (wrote) { milesDirty(); snapDirty(); } // App 的日曆和里程馬上重算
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

const TWCAL_MEMO = {}; // 這次執行內記住已解析的行事曆（工作日天數會一天一天問）
function holidayInfo(d) {
  const y = fmt(d, 'yyyy'), key0 = fmt(d, 'yyyyMMdd');
  if (TWCAL_MEMO[y]) return TWCAL_MEMO[y][key0] || null;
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
  const map = {};
  try { JSON.parse(json).forEach(function (x) { map[x.date] = x; }); } catch (e) { return null; }
  TWCAL_MEMO[y] = map;
  return map[key0] || null;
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
/* ============================== 💰 資產（融の記帳：資產-帳戶／資產-股票／資產-歷程） ==============================
 * 現金＝帳戶起始金額 ＋ 起算日之後記帳的收入 − 支出（油資同步的不算）
 * 油資：自己加的油（油資表「本人」那欄）和幫公司代墊的錢，都是先從自己口袋出去 → 從現金扣掉；
 *       公司發錢那天記一筆收入「油資＋代墊」就加回來（家人朋友給的發票不是自己花的，不扣）
 * 股票：只填代號、股數、均價；每天 15:40（興櫃、黃金 15:00 收盤後）自動抓價格，App 也可以按「更新股價」
 */
const ASSET_SAVE_ITEMS = []; // 沒有算成存款的項目
function assetSheet(name, head) {
  const book = ledgerBook();
  let sh = book.getSheetByName(name);
  if (!sh) { sh = book.insertSheet(name); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
function acctSheet() { return assetSheet('資產-帳戶', ['帳戶', '金額', '起算日（這天結束時的餘額）']); }
function holdSheet() {
  const sh = assetSheet('資產-股票', ['代號', '名稱', '股數', '均價', '現價', '昨收', '更新時間', '報價日期', '券商', '最後成交（興櫃）']);
  if (!sh.getRange(1, 8).getValue()) sh.getRange(1, 8).setValue('報價日期').setFontWeight('bold');
  if (!sh.getRange(1, 9).getValue()) sh.getRange(1, 9).setValue('券商').setFontWeight('bold');
  if (!sh.getRange(1, 10).getValue()) sh.getRange(1, 10).setValue('最後成交（興櫃）').setFontWeight('bold');
  return sh;
}
/* 賣股票紀錄：自己填賣幾股＋損益（手續費、稅都已經算在損益裡）→ 入帳現金＝股數×均價＋損益 */
function sellSheet() {
  const sh = assetSheet('資產-賣股', ['日期', '券商', '代號', '名稱', '股數', '均價', '損益', '入帳', '賣價', '手續費', '交易稅', '理由']);
  if (!sh.getRange(1, 9).getValue()) sh.getRange(1, 9, 1, 4).setValues([['賣價', '手續費', '交易稅', '理由']]).setFontWeight('bold');
  return sh;
}
function brokerName(v) { const s = String(v || '').trim(), b = priv('brokers', []).filter(function (x) { return new RegExp(x[1], 'i').test(s); }); return b.length ? b[b.length - 1][0] : s; } // 後面的先算
function sellRows() {
  const sh = sellSheet(), n = sh.getLastRow();
  const v = n > 1 ? sh.getRange(2, 1, n - 1, 12).getValues() : [];
  return v.map(function (r, i) { return { row: i + 2, d: cellYmd(r[0]), b: brokerName(r[1]), c: stockCode(r[2]), n: String(r[3] || ''), q: Number(r[4]) || 0, cost: Number(r[5]) || 0, pl: Number(r[6]) || 0, inn: Number(r[7]) || 0,
    price: Number(r[8]) || 0, fee: Number(r[9]) || 0, tax: Number(r[10]) || 0, why: String(r[11] || '') }; })
    .filter(function (x) { return x.d && x.c; });
}
/* 賣股票：扣持股、記一筆入帳 */
function stockSell(a) {
  const c = stockCode(a.c), b = brokerName(a.b), q = Number(a.q) || 0, pl = Math.round(Number(a.pl) || 0);
  const d = String(a.date || logDate()).slice(0, 10);
  if (!c || !(q > 0)) throw new Error('要選股票、填賣幾股');
  const hold = assetHold(), h = hold.filter(function (x) { return x.c === c && x.b === b; })[0] || hold.filter(function (x) { return x.c === c && !b; })[0];
  if (!h) throw new Error('持股裡找不到 ' + c + (b ? '（' + b + '）' : ''));
  if (q > h.q + 1e-9) throw new Error(c + ' 只有 ' + h.q + '，不能賣 ' + q);
  const inn = Math.round(q * h.cost + pl);
  const sh = sellSheet();
  sh.appendRow([parseYmd(d), h.b || b, c, h.n, q, h.cost, pl, inn, Number(a.price) || '', a.price ? Math.round(Number(a.fee) || 0) : '', a.price ? Math.round(Number(a.tax) || 0) : '', String(a.why || '').slice(0, 200)]);
  sh.getRange(sh.getLastRow(), 3).setNumberFormat('@').setValue(c);
  const hs = holdSheet(), left = Math.round((h.q - q) * 10000) / 10000;
  if (left > 0) hs.getRange(h.row, 3).setValue(left); else hs.deleteRow(h.row);
  return { inn: inn };
}
/* 買股票紀錄：扣款（含手續費）從現金扣掉；持股加上去、均價重算（均價含手續費）
 * 「只扣現金」＝持股已經自己加好了，這筆只用來扣現金，不再加股數 */
function buySheet() {
  const sh = assetSheet('資產-買股', ['日期', '券商', '代號', '名稱', '股數', '成交價', '手續費', '扣款', '只扣現金', '理由']);
  if (!sh.getRange(1, 10).getValue()) sh.getRange(1, 10).setValue('理由').setFontWeight('bold');
  return sh;
}
function buyRows() {
  const sh = buySheet(), n = sh.getLastRow();
  const v = n > 1 ? sh.getRange(2, 1, n - 1, 10).getValues() : [];
  return v.map(function (r, i) { return { row: i + 2, d: cellYmd(r[0]), b: brokerName(r[1]), c: stockCode(r[2]), n: String(r[3] || ''), q: Number(r[4]) || 0, price: Number(r[5]) || 0, fee: Number(r[6]) || 0, amt: Number(r[7]) || 0, only: String(r[8] || '') === '是', why: String(r[9] || '') }; })
    .filter(function (x) { return x.d && x.c; });
}
function stockBuy(a) {
  const c = stockCode(a.c), b = brokerName(a.b), q = Number(a.q) || 0, price = Number(a.price) || 0, fee = Math.round(Number(a.fee) || 0);
  const amt = Math.round(Number(a.amt) || (q * price + fee)), only = !!a.only, d = String(a.date || logDate()).slice(0, 10);
  if (!c || !(q > 0) || !(amt > 0)) throw new Error('要填代號、股數和扣款金額');
  const hold = assetHold(), h = hold.filter(function (x) { return x.c === c && x.b === b; })[0];
  if (!only) {
    const hs = holdSheet();
    if (h) {
      const nq = Math.round((h.q + q) * 10000) / 10000, nc = Math.round((h.q * h.cost + amt) / nq * 100) / 100;
      hs.getRange(h.row, 3, 1, 2).setValues([[nq, nc]]);
    } else {
      const r = hs.getLastRow() + 1;
      hs.getRange(r, 1).setNumberFormat('@'); hs.getRange(r, 8).setNumberFormat('@');
      hs.getRange(r, 1, 1, 9).setValues([[c, '', q, Math.round(amt / q * 100) / 100, price || '', price || '', new Date(), '', b]]);
    }
  } else if (!h) throw new Error('持股裡找不到 ' + c + (b ? '（' + b + '）' : '') + '，取消「只扣現金」再存');
  const sh = buySheet();
  sh.appendRow([parseYmd(d), b, c, h ? h.n : '', q, price, fee, amt, only ? '是' : '', String(a.why || '').slice(0, 200)]);
  sh.getRange(sh.getLastRow(), 3).setNumberFormat('@').setValue(c);
  return { amt: amt };
}
/* 刪掉一筆買股（記錯了）：股數扣回、均價還原、現金加回 */
function stockBuyDel(row) {
  const x = buyRows().filter(function (s) { return s.row === Number(row); })[0];
  if (!x) throw new Error('找不到這筆買股紀錄');
  if (!x.only) {
    const h = assetHold().filter(function (y) { return y.c === x.c && y.b === x.b; })[0], hs = holdSheet();
    if (h) {
      const nq = Math.round((h.q - x.q) * 10000) / 10000;
      if (nq > 0) hs.getRange(h.row, 3, 1, 2).setValues([[nq, Math.round((h.q * h.cost - x.amt) / nq * 100) / 100]]); else hs.deleteRow(h.row);
    }
  }
  buySheet().deleteRow(x.row);
}
/* 刪掉一筆賣股（記錯了）：股數加回持股 */
function stockSellDel(row) {
  const x = sellRows().filter(function (s) { return s.row === Number(row); })[0];
  if (!x) throw new Error('找不到這筆賣股紀錄');
  const hold = assetHold(), h = hold.filter(function (y) { return y.c === x.c && y.b === x.b; })[0], hs = holdSheet();
  if (h) hs.getRange(h.row, 3).setValue(h.q + x.q);
  else { const r = hs.getLastRow() + 1; hs.getRange(r, 1).setNumberFormat('@'); hs.getRange(r, 1, 1, 9).setValues([[x.c, x.n, x.q, x.cost, '', '', new Date(), '', x.b]]); }
  sellSheet().deleteRow(x.row);
}
function histSheet() { return assetSheet('資產-歷程', ['日期', '現金', '存起來的', '股票', '總資產']); }
function assetAccts() {
  const sh = acctSheet(), n = sh.getLastRow();
  const v = n > 1 ? sh.getRange(2, 1, n - 1, 3).getValues() : [];
  let start = '';
  const list = v.filter(function (r) { return String(r[0]).trim(); }).map(function (r) { if (!start && r[2]) start = cellYmd(r[2]); return { n: String(r[0]).trim(), a: Number(r[1]) || 0 }; });
  return { start: start, list: list };
}
function assetHold() {
  const sh = holdSheet(), n = sh.getLastRow();
  const v = n > 1 ? sh.getRange(2, 1, n - 1, 10).getValues() : [];
  const now = fmt(new Date(), 'HH:mm'), key = ymd(new Date());
  return v.map(function (r, i) { return [r, i]; }).filter(function (x) { return String(x[0][0]).trim(); }).map(function (x) {
    const r = x[0], i = x[1];
    const qd = r[7] instanceof Date ? ymd(r[7]) : String(r[7] || '').slice(0, 10);
    // 顯示：今天盤中（15:00 前）寫「盤中 HH:mm」，其他寫「M/d 收盤」
    const t = qd ? (qd === key && now < '15:00' && r[6] instanceof Date && ymd(r[6]) === key ? '盤中 ' + fmt(r[6], 'HH:mm') : fmt(parseYmd(qd), 'M/d') + ' 收盤') : (r[6] instanceof Date ? fmt(r[6], 'M/d HH:mm') : String(r[6] || ''));
    return { row: i + 2, c: stockCode(r[0]), n: String(r[1] || ''), q: Number(r[2]) || 0, cost: Number(r[3]) || 0, p: Number(r[4]) || 0, y: Number(r[5]) || 0, t: t, qd: qd, b: brokerName(r[8]), l: Number(r[9]) || 0 };
  });
}
function stockCode(v) { let c = String(v == null ? '' : v).trim().toUpperCase(); if (/^\d{1,3}$/.test(c)) c = ('0000' + c).slice(-4); return c; }
function assetSaveAccts(date, list) {
  const sh = acctSheet(), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, 3).clearContent();
  const d = parseYmd(date) || parseYmd(logDate());
  const rows = list.map(function (x) { return [String(x.n || '').trim(), Math.round(Number(x.a) || 0), d]; }).filter(function (r) { return r[0]; });
  if (rows.length) sh.getRange(2, 1, rows.length, 3).setValues(rows);
}
function assetSaveHold(list) {
  const sh = holdSheet(), old = {};
  assetHold().forEach(function (h) { old[h.c] = h; });
  const n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, 10).clearContent();
  const rows = list.map(function (x) {
    const c = stockCode(x.c), o = old[c] || {}, mp = Number(x.p) || 0;
    return [c, o.n || '', Number(x.q) || 0, Number(x.cost) || 0, mp || o.p || '', mp ? (o.y || mp) : (o.y || ''), mp ? '自己填' : new Date(), mp ? '' : (o.qd || ''), brokerName(x.b), mp ? '' : (o.l || '')];
  }).filter(function (r) { return r[0] && r[2] > 0; });
  sh.getRange(2, 1, Math.max(rows.length, 1) + 20, 1).setNumberFormat('@'); // 代號存成文字
  sh.getRange(2, 8, Math.max(rows.length, 1) + 20, 1).setNumberFormat('@');
  if (rows.length) sh.getRange(2, 1, rows.length, 10).setValues(rows);
}
/* 抓台股價格：每個來源都抓，每檔挑「報價日期最新」的那一筆
 * 為什麼：晚上證交所即時（MIS）有時抓不到，證交所／櫃買的每日收盤檔要到隔天才更新，
 *         以前就會拿到「昨天的收盤」蓋掉今天的 → 現在每筆都帶日期，舊的不會蓋新的
 * 來源：證交所即時 MIS → Yahoo（.TW/.TWO）→ 證交所／櫃買每日收盤 → 興櫃 → 櫃買黃金 */
function rocYmd(v) {
  const s = String(v == null ? '' : v).trim();
  let m = /^(\d{3})(\d{2})(\d{2})$/.exec(s) || /(\d{2,3})\s*[年\/\-.]\s*(\d{1,2})\s*[月\/\-.]\s*(\d{1,2})/.exec(s);
  if (m && Number(m[1]) < 1000) return (Number(m[1]) + 1911) + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s) || /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/.exec(s);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}
/* 興櫃報價：現價一律用「當天均價」（p），漲跌＝今天均價 − 前日均價（y）；最後一筆成交（l）只拿來顯示。興櫃沒有收盤價（融指定看均價）
 * 抓不到時用上次存的（Script Property ESB_AVG）；當天沒成交 → 價格＝前日均價 */
function esbQuotes(codes) {
  const prop = PropertiesService.getScriptProperties(), out = {};
  const num = function (v) { const x = Number(String(v == null ? '' : v).replace(/,/g, '')); return x > 0 ? x : 0; };
  let old = {};
  try { old = JSON.parse(prop.getProperty('ESB_AVG') || '{}'); } catch (e) { /* ignore */ }
  try {
    JSON.parse(UrlFetchApp.fetch('https://www.tpex.org.tw/openapi/v1/tpex_esb_latest_statistics', { muteHttpExceptions: true }).getContentText()).forEach(function (x) {
      const c = String(x.SecuritiesCompanyCode || '').trim().toUpperCase();
      if (codes.indexOf(c) < 0) return;
      const y = num(x.PreviousAveragePrice), l = num(x.LatestPrice), p = num(x.Average) || y || l;
      if (p) out[c] = { n: x.CompanyName || '', p: p, y: y || p, l: l || p, d: rocYmd(x.Date) };
    });
  } catch (e) { console.warn('興櫃報價失敗：' + e); }
  if (Object.keys(out).length) {
    Object.keys(out).forEach(function (c) { old[c] = out[c]; });
    try { prop.setProperty('ESB_AVG', JSON.stringify(old)); } catch (e) { /* ignore */ }
  } else codes.forEach(function (c) { if (old[c]) out[c] = old[c]; });
  return out;
}
function stockQuotes(codes) {
  const out = {};
  if (!codes.length) return out;
  const put = function (c, q) { // 日期新的贏；一樣新就留先抓到的（MIS 最準）
    c = String(c || '').toUpperCase();
    if (codes.indexOf(c) < 0 || !(q.p > 0)) return;
    const o = out[c];
    if (!o || (q.d || '') > (o.d || '')) out[c] = q; else if (o && !o.n && q.n) o.n = q.n;
  };
  const num = function (v) { const x = Number(String(v == null ? '' : v).split('_')[0].replace(/,/g, '')); return x > 0 ? x : 0; };
  // 1. 證交所即時（盤中、收盤後）
  try {
    const ch = codes.filter(function (c) { return !/^AU\d{4}$/.test(c); }).map(function (c) { return 'tse_' + c + '.tw|otc_' + c + '.tw'; }).join('|');
    if (ch) {
      const r = UrlFetchApp.fetch('https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch=' + encodeURIComponent(ch), { muteHttpExceptions: true });
      (JSON.parse(r.getContentText()).msgArray || []).forEach(function (m) {
        const y = num(m.y), p = num(m.z) || num(m.pz); // 沒有成交價就不用 MIS（不要拿買價或昨收充數）
        if (m.c && p) put(m.c, { n: m.n || '', p: p, y: y || p, d: rocYmd(m.d), src: 'MIS' });
      });
    }
  } catch (e) { console.warn('MIS 報價失敗：' + e); }
  // 2. Yahoo 日線（每一根都有日期；昨收＝前一根收盤）
  codes.forEach(function (c) {
    if (/^AU\d{4}$/.test(c)) return;
    ['.TW', '.TWO'].some(function (suf) {
      try {
        const r = UrlFetchApp.fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(c + suf) + '?range=10d&interval=1d', { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (r.getResponseCode() !== 200) return false;
        const m = ((JSON.parse(r.getContentText()).chart || {}).result || [])[0];
        if (!m || !m.meta) return false;
        const ts = m.timestamp || [], cl = (((m.indicators || {}).quote || [])[0] || {}).close || [];
        const bars = [];
        ts.forEach(function (t, i) { if (cl[i] > 0) bars.push({ d: Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'yyyy-MM-dd'), c: cl[i] }); });
        const p = Number(m.meta.regularMarketPrice), d = m.meta.regularMarketTime ? Utilities.formatDate(new Date(m.meta.regularMarketTime * 1000), CONFIG.TZ, 'yyyy-MM-dd') : '';
        if (!(p > 0) || !d) return false;
        const prev = bars.filter(function (b) { return b.d < d; }).pop();
        put(c, { n: '', p: Math.round(p * 100) / 100, y: prev ? Math.round(prev.c * 100) / 100 : p, d: d, src: 'Yahoo' });
        return true;
      } catch (e) { return false; }
    });
  });
  // 3. 證交所／櫃買每日收盤（通常隔天才更新，有日期才用來比）
  const take = function (url, codeK, nameK, closeK, chgK, src) {
    try {
      JSON.parse(UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText()).forEach(function (x) {
        const c = String(x[codeK] || '').toUpperCase();
        if (codes.indexOf(c) < 0) return;
        const p = num(x[closeK]), ch = Number(String(x[chgK] || '0').replace(/[^\d.\-]/g, '')) || 0;
        if (p) put(c, { n: x[nameK] || '', p: p, y: p - ch, d: rocYmd(x.Date), src: src });
      });
    } catch (e) { console.warn('收盤價失敗：' + url + ' ' + e); }
  };
  take('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', 'Code', 'Name', 'ClosingPrice', 'Change', '證交所收盤');
  take('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes', 'SecuritiesCompanyCode', 'CompanyName', 'Close', 'Change', '櫃買收盤');
  // 4. 興櫃：看今天均價、跟前一天均價比 → 櫃買中心的資料優先，蓋掉 Yahoo 的最後成交價
  const E = esbQuotes(codes);
  Object.keys(E).forEach(function (c) {
    const e = E[c], o = out[c];
    if (o && o.d && e.d && o.d > e.d) { o.y = e.p; o.n = o.n || e.n; } // 櫃買檔還停在前一天：那天的均價就是今天的比較基準（不給 l＝這個價還不是均價，晚上再抓一次）
    else if (e.p > 0) out[c] = { n: e.n || (o && o.n) || '', p: e.p, y: e.y, l: e.l, d: e.d || (o && o.d) || '', src: '興櫃' };
  });
  // 5. 櫃買黃金現貨（AU9901 等，每台錢）
  const golds = codes.filter(function (c) { return /^AU\d{4}$/.test(c); });
  if (golds.length) { const g = {}; goldQuotes(golds, g); Object.keys(g).forEach(function (c) { put(c, g[c]); }); }
  return out;
}
/* 櫃買黃金：1. 櫃買中心每日行情（每台錢） 2. 抓不到就用國際金價（Yahoo GC=F × 美元匯率 ÷ 31.1035 × 3.75）估算
 * 櫃買的數字要跟國際金價差 15% 以內才採用，避免抓錯欄位把錢算錯 */
function goldQuotes(codes, out) {
  const yq = function (sym) {
    try {
      const r = UrlFetchApp.fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym) + '?range=5d&interval=1d', { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (r.getResponseCode() !== 200) return null;
      const m = (((JSON.parse(r.getContentText()).chart || {}).result || [])[0] || {}).meta || {};
      const p = Number(m.regularMarketPrice);
      return p > 0 ? { p: p, y: Number(m.chartPreviousClose || m.previousClose) || p } : null;
    } catch (e) { return null; }
  };
  // 取台灣下午 3 點（黃金收盤）那一刻的價：小時線裡 ≤ 最近一個 15:00 的最後一根
  const at15 = function (sym) {
    try {
      const r = UrlFetchApp.fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym) + '?range=5d&interval=60m', { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (r.getResponseCode() !== 200) return null;
      const m = ((JSON.parse(r.getContentText()).chart || {}).result || [])[0];
      const ts = m.timestamp || [], cl = (((m.indicators || {}).quote || [])[0] || {}).close || [];
      const now = Date.now(), d = new Date(now + 8 * 3600000);
      let T = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 7, 0, 0); // 台北 15:00
      if (T > now) T -= 86400000;
      const last = function (lim) { for (let i = ts.length - 1; i >= 0; i--) if (ts[i] * 1000 <= lim && cl[i] > 0) return cl[i]; return 0; };
      const p = last(T), y = last(T - 86400000);
      return p ? { p: p, y: y || p } : null;
    } catch (e) { return null; }
  };
  let est = null;
  const g = at15('GC=F') || yq('GC=F'), fx = at15('TWD=X') || yq('TWD=X');
  if (g && fx) est = { p: Math.round(g.p * fx.p / 31.1035 * 3.75), y: Math.round(g.y * fx.y / 31.1035 * 3.75) };
  const num = function (v) { const x = Number(String(v == null ? '' : v).replace(/[,\s]/g, '')); return x > 0 ? x : 0; };
  const near = function (p) { return p > 0 && (!est || Math.abs(p - est.p) / est.p < 0.15); };
  // 櫃買「黃金現貨當日行情表」：沒有欄位名，照位置取 [0]代號 [2]前一次報價 [3]現在報價 [13]最高 [14]最低 [17]最後成交價
  try {
    const r = UrlFetchApp.fetch('https://www.tpex.org.tw/www/zh-tw/gold/latest?response=json', { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
    const tb = r.getResponseCode() === 200 ? ((JSON.parse(r.getContentText()).tables || [])[0] || {}) : {}, gd = rocYmd(tb.date || '');
    (tb.data || []).forEach(function (row) {
      const c = String(row[0] || '').toUpperCase();
      if (codes.indexOf(c) < 0 || out[c]) return;
      const hi = num(row[13]), lo = num(row[14]);
      let p = num(row[17]) || num(row[3]);
      if (hi && lo && (p > hi * 1.001 || p < lo * 0.999)) p = num(row[3]); // 最後成交價不合理就用報價
      const y = num(row[2]);
      if (near(p)) out[c] = { n: String(row[1] || '櫃買黃金'), p: p, y: near(y) ? y : p, d: gd, src: '櫃買黃金' };
    });
  } catch (e) { console.warn('櫃買黃金當日行情失敗：' + e); }
  const urls = ['https://www.tpex.org.tw/www/zh-tw/gold/dss411?response=json', 'https://www.tpex.org.tw/www/zh-tw/gold/des410?response=json', 'https://www.tpex.org.tw/www/zh-tw/gold/highlight?response=json'];
  urls.some(function (u) {
    if (codes.every(function (c) { return out[c]; })) return true;
    try {
      const r = UrlFetchApp.fetch(u, { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (r.getResponseCode() !== 200) return false;
      const j = JSON.parse(r.getContentText());
      (j.tables || [j]).forEach(function (t) {
        const f = (t.fields || []).map(String), rows = t.data || t.aaData || [];
        const iP = f.findIndex(function (x) { return /收盤|最後成交|成交價/.test(x) && !/克|盎司|價差/.test(x); });
        const iA = f.findIndex(function (x) { return /均價|平均/.test(x) && !/克|盎司|前日|昨/.test(x); });
        const iY = f.findIndex(function (x) { return /前日均價|昨|前一/.test(x) && !/克|盎司/.test(x); });
        const iC = f.findIndex(function (x) { return /漲跌/.test(x) && !/%|％|幅/.test(x); });
        rows.forEach(function (row) {
          const c = codes.filter(function (k) { return String(row).toUpperCase().indexOf(k) >= 0; })[0];
          if (!c || out[c]) return;
          const p = (iP >= 0 && num(row[iP])) || (iA >= 0 && num(row[iA]));
          if (!near(p)) return;
          let y = iY >= 0 ? num(row[iY]) : 0;
          if (!y && iC >= 0) y = p - (Number(String(row[iC]).replace(/[^\d.\-]/g, '')) || 0);
          out[c] = { n: '櫃買黃金', p: p, y: near(y) ? y : p };
        });
      });
    } catch (e) { console.warn('櫃買黃金失敗：' + u + ' ' + e); }
    return false;
  });
  codes.forEach(function (c) { if (!out[c] && est) out[c] = { n: '黃金（國際金價估）', p: est.p, y: est.y, d: '', src: '國際金價估' }; });
}
function testGold() { const o = {}; goldQuotes(['AU9901'], o); console.log(JSON.stringify(o)); }
/* 查櫃買黃金到底能從哪裡抓：把每個網址回什麼印出來，截圖給 Claude */
function testGoldDebug() {
  const d = new Date(Date.now() + 8 * 3600000), roc = (d.getUTCFullYear() - 1911) + '/' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '/' + ('0' + d.getUTCDate()).slice(-2);
  const ad = d.getUTCFullYear() + '/' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '/' + ('0' + d.getUTCDate()).slice(-2);
  ['https://www.tpex.org.tw/www/zh-tw/gold/dss411?response=json',
   'https://www.tpex.org.tw/www/zh-tw/gold/dss411?date=' + ad + '&response=json',
   'https://www.tpex.org.tw/www/zh-tw/gold/des410?response=json',
   'https://www.tpex.org.tw/www/zh-tw/gold/highlight?response=json',
   'https://www.tpex.org.tw/www/zh-tw/gold/latest?response=json',
   'https://www.tpex.org.tw/openapi/swagger.json',
   'https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch=otc_AU9901.tw',
  ].forEach(function (u) {
    try {
      const r = UrlFetchApp.fetch(u, { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
      let t = r.getContentText();
      if (/swagger/.test(u)) t = (t.match(/"\/[^"]*gold[^"]*"/gi) || ['（沒有 gold 的路徑）']).join(' ');
      console.log(r.getResponseCode() + ' ' + u + '\n' + t.slice(0, 600));
    } catch (e) { console.log('ERR ' + u + ' ' + e); }
  });
}

function stockRefresh() {
  const hold = assetHold();
  const own = hold.map(function (h) { return h.c; });
  // 賣掉的股票（近 60 筆）＋ 0050 也抓現價：股票頁「賣掉後又漲跌多少」、跟 0050 比
  let extra = ['0050'];
  try { sellRows().slice(-60).forEach(function (x) { if (extra.indexOf(x.c) < 0) extra.push(x.c); }); } catch (e) { /* ignore */ }
  extra = extra.filter(function (c) { return own.indexOf(c) < 0; });
  if (!hold.length && !extra.length) return 0;
  const q = stockQuotes(own.concat(extra));
  try {
    const ex = {};
    extra.forEach(function (c) { if (q[c]) ex[c] = { p: q[c].p, y: q[c].y, d: q[c].d || '', n: q[c].n || '' }; });
    const old = JSON.parse(PropertiesService.getScriptProperties().getProperty('STK_EXTRA') || '{}');
    Object.keys(ex).forEach(function (c) { old[c] = ex[c]; });
    PropertiesService.getScriptProperties().setProperty('STK_EXTRA', JSON.stringify(old));
  } catch (e) { console.warn('STK_EXTRA ' + e); }
  const sh = holdSheet(), now = new Date();
  let n = 0;
  hold.forEach(function (h) {
    const x = q[h.c];
    if (!x) return;
    if (h.qd && (!x.d || x.d < h.qd)) { console.log(h.c + '：抓到的是 ' + (x.d || '沒日期') + '（' + x.src + '），比表上的 ' + h.qd + ' 舊，不更新'); return; }
    sh.getRange(h.row, 2).setValue(x.n || h.n);
    sh.getRange(h.row, 5, 1, 4).setValues([[x.p, x.y, now, x.d || '']]);
    sh.getRange(h.row, 10).setValue(x.l || '');
    n++;
  });
  return n;
}
function assetInfo() {
  const ac = assetAccts(), hold = assetHold();
  const start = ac.start;
  let cash = ac.list.reduce(function (a, x) { return a + x.a; }, 0);
  const save = {};
  ASSET_SAVE_ITEMS.forEach(function (k) { save[k] = 0; });
  let inSum = 0, outSum = 0;
  if (start) ledgerRows().forEach(function (e) {
    if (!e.date || e.date <= start || e.src === LEDGER_FUEL_SRC) return;
    if (e.io === '收入') { cash += e.amount; inSum += e.amount; return; }
    cash -= e.amount;
    if (ASSET_SAVE_ITEMS.indexOf(e.item) >= 0) save[e.item] += e.amount; else outSum += e.amount;
  });
  const saveSum = Object.keys(save).reduce(function (a, k) { return a + save[k]; }, 0);
  // 自己加油、幫公司代墊：先從口袋出去（公司發錢時記收入「油資＋代墊」再加回來）
  let ownFuel = 0, adv = 0;
  if (start) {
    try { fuelPeriods().forEach(function (p) { ownFuel += fuelOwnSince(p, start); }); } catch (e) { /* ignore */ }
    try { advanceRows().forEach(function (x) { if (x.date > start) adv += x.amount; }); } catch (e) { /* ignore */ }
    cash -= ownFuel + adv;
  }
  // 賣股票：入帳（股數×均價＋損益）加進現金
  let sellIn = 0, plYear = 0;
  const sells = (function () { try { return sellRows(); } catch (e) { return []; } })(), yr = logDate().slice(0, 4);
  sells.forEach(function (x) { if (start && x.d > start) sellIn += x.inn; if (x.d.slice(0, 4) === yr) plYear += x.pl; });
  cash += sellIn;
  // 買股票：扣款（含手續費）從現金扣掉
  let buyOut = 0;
  const buys = (function () { try { return buyRows(); } catch (e) { return []; } })();
  buys.forEach(function (x) { if (start && x.d > start) buyOut += x.amt; });
  cash -= buyOut;
  const stock = hold.reduce(function (a, h) { return a + h.q * (h.p || h.cost); }, 0);
  const sh = histSheet(), n = sh.getLastRow();
  const hist = (n > 1 ? sh.getRange(Math.max(2, n - 399), 1, Math.min(n - 1, 400), 5).getValues() : [])
    .filter(function (r) { return r[0]; }).map(function (r) { return [cellYmd(r[0]), Number(r[4]) || 0, Number(r[1]) || 0, Number(r[3]) || 0, Number(r[2]) || 0]; });
  return { start: start, accts: ac.list, hold: hold, cash: Math.round(cash), save: save, saveSum: saveSum, stock: Math.round(stock),
    total: Math.round(cash + saveSum + stock), inSum: inSum, outSum: outSum, ownFuel: ownFuel, adv: adv, hist: hist, fuel: fuelSummary(),
    sellIn: sellIn, plYear: plYear, sells: sells.slice(-200).reverse(), buyOut: buyOut, buys: buys.slice(-200).reverse(),
    info: stockInfoRead(),
    sq: (function () { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('STK_EXTRA') || '{}'); } catch (e) { return {}; } })(),
    b50: (function () { try { return px0050(hist.length ? hist[0][0] : ''); } catch (e) { return {}; } })() };
}
/* 📰 持股的公司資料（月營收、本益比、殖利率、股價淨值比）＋即時新聞（Google 新聞 RSS）
 * 15:40 和按「⟳ 股價」時更新，存在「資產-公司資料」A1（JSON），快照只讀那一格 */
function stockInfoSheet() { return assetSheet('資產-公司資料', ['JSON（股票頁用，自動更新）']); }
function stockInfoRead() { try { const v = stockInfoSheet().getRange(2, 1).getValue(); return v ? JSON.parse(v) : {}; } catch (e) { return {}; } }
function stockInfoRefresh() {
  const hold = assetHold().filter(function (h) { return !/^AU\d{4}$/.test(h.c); });
  if (!hold.length) return;
  const codes = hold.map(function (h) { return h.c; }), out = { at: nowStr(), s: {} };
  hold.forEach(function (h) { out.s[h.c] = { n: h.n, etf: /^00/.test(h.c) }; });
  const pick = function (o, re, not) { const k = Object.keys(o).filter(function (x) { return re.test(x) && !(not && not.test(x)); })[0]; return k === undefined ? '' : o[k]; };
  const num = function (v) { const x = Number(String(v == null ? '' : v).replace(/,/g, '').trim()); return isFinite(x) && String(v).trim() !== '' ? x : null; };
  const codeOf = function (o) { return String(pick(o, /公司代號|SecuritiesCompanyCode|^Code$/) || '').trim().toUpperCase(); };
  const reqs = [
    { u: 'https://openapi.twse.com.tw/v1/opendata/t187ap05_L', t: 'rev' },
    { u: 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O', t: 'rev' },
    { u: 'https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL', t: 'pe' },
    { u: 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis', t: 'pe' },
    { u: 'https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL', t: 'div' }, // 💵 除權除息預告（上市）
    { u: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost', t: 'div' },  // 💵 除權除息預告（上櫃）
  ];
  const divNew = {};
  const oldS = stockInfoRead().s || {};
  hold.forEach(function (h) {
    if (oldS[h.c] && oldS[h.c].news) out.s[h.c].news = oldS[h.c].news; // 這次抓不到就先留上次的
    reqs.push({ u: stockNewsUrl(h), t: 'news', c: h.c, h: h });
  });
  let res = [];
  try { res = UrlFetchApp.fetchAll(reqs.map(function (r) { return { url: r.u, muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }; })); } catch (e) { console.warn('公司資料抓取 ' + e); return; }
  res.forEach(function (r, i) {
    const R = reqs[i];
    if (!r || r.getResponseCode() !== 200) { console.warn(R.u + ' → ' + (r ? r.getResponseCode() : 'x')); return; }
    try {
      if (R.t === 'news') {
        out.s[R.c].news = stockNewsParse(r.getContentText(), R.h);
        return;
      }
      JSON.parse(r.getContentText()).forEach(function (o) {
        const c = codeOf(o);
        if (codes.indexOf(c) < 0) return;
        const S = out.s[c];
        if (R.t === 'div') {
          const d = divYmd(pick(o, /^Date$|除權除息日|除息日|日期/)), cash = num(pick(o, /CashDividend|現金股利|現金/, /增資/));
          const kind = String(pick(o, /Exdividend|除權息|權息/) || '');
          if (d && (!kind || /息/.test(kind))) divNew[c + '|' + d] = { c: c, n: S.n || String(pick(o, /^Name$|名稱/) || ''), d: d, cash: cash };
          return;
        }
        if (R.t === 'rev') {
          S.rev = { ym: String(pick(o, /資料年月/) || ''), m: num(pick(o, /當月營收/, /累計/)), mom: num(pick(o, /上月比較/)), yoy: num(pick(o, /去年同月/)), cum: num(pick(o, /前期比較/)) };
        } else {
          S.pe = num(pick(o, /PEratio|PriceEarningRatio|本益比/)); S.dy = num(pick(o, /DividendYield|YieldRatio|殖利率/)); S.pb = num(pick(o, /PBratio|PriceBookRatio|淨值比/));
        }
      });
    } catch (e) { console.warn('解析失敗 ' + R.u + ' ' + e); }
  });
  out.div = divFill(divMerge(divNew, hold));
  out.nat = out.at;
  stockInfoSheet().getRange(2, 1).setValue(JSON.stringify(out));
  PropertiesService.getScriptProperties().setProperty('NEWS_AT', String(Date.now()));
  return out;
}
/* 📰 持股新聞：7～23 點每 3 小時抓一次（掛在 5 分鐘的 dashSnapTick 上，不多開觸發器），只換新聞，營收／本益比／股利不動。
 * Google 照相關度排，所以整份拿來：濾掉行情網頁和排行榜、標題要有股票名字或代號，再照時間取最新 5 則 */
const NEWS_JUNK = /委[買賣]前\s*\d+\s*名|個股概覽|持股明細|[-－]\s*持股\s*[-－]|熱門話題|爆料同學會|排行榜|成交量\s*TOP|(即時)?(股價|行情|走勢圖)\s*([-－|｜]|$)/i;
function stockNewsUrl(h) {
  const q = (h.n ? '"' + h.n + '"' : h.c) + ' ' + (/^00/.test(h.c) ? 'ETF' : '股價 OR 營收 OR 股票');
  return 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:7d') + '&hl=zh-TW&gl=TW&ceid=TW:zh-Hant';
}
function stockNewsParse(xml, h) {
  const seen = {}, lim = Date.now() - 7 * 864e5;
  return XmlService.parse(xml).getRootElement().getChild('channel').getChildren('item').map(function (it) {
    const t = it.getChildText('title') || '', src = it.getChildText('source') || '';
    return { t: src && t.slice(-(src.length + 3)) === ' - ' + src ? t.slice(0, -(src.length + 3)) : t, s: src, u: it.getChildText('link') || '', at: new Date(it.getChildText('pubDate') || '').getTime() };
  }).filter(function (x) {
    if (!(x.at >= lim) || NEWS_JUNK.test(x.t) || !((h.n && x.t.indexOf(h.n) >= 0) || x.t.indexOf(h.c) >= 0) || seen[x.t]) return false;
    seen[x.t] = 1; return true;
  }).sort(function (a, b) { return b.at - a.at; }).slice(0, 5)
    .map(function (x) { return { t: x.t, s: x.s, u: x.u, d: fmt(new Date(x.at), 'M/d HH:mm') }; });
}
function stockNewsTick() {
  const last = Number(prop('NEWS_AT')) || 0, now = Date.now(), hr = Number(Utilities.formatDate(new Date(), CONFIG.TZ, 'H'));
  if (last && (hr < 7 || now - last < 3 * 3600000)) return;
  const ps = PropertiesService.getScriptProperties();
  ps.setProperty('NEWS_AT', String(now)); // 先記，抓到一半又被叫也不會重抓
  const hold = assetHold().filter(function (h) { return !/^AU\d{4}$/.test(h.c); });
  if (!hold.length) return;
  const got = {};
  try {
    UrlFetchApp.fetchAll(hold.map(function (h) { return { url: stockNewsUrl(h), muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }; })).forEach(function (r, i) {
      if (r.getResponseCode() === 200) try { got[hold[i].c] = stockNewsParse(r.getContentText(), hold[i]); } catch (e) { console.warn('新聞解析 ' + e); }
    });
  } catch (e) { console.warn('新聞抓取 ' + e); }
  if (!Object.keys(got).length) { ps.setProperty('NEWS_AT', String(now - 2.5 * 3600000)); return; } // 全部沒抓到：半小時後再試
  const o = stockInfoRead(); // 抓完才讀，別的地方剛寫的不會被蓋掉
  o.s = o.s || {};
  hold.forEach(function (h) { if (got[h.c]) { o.s[h.c] = o.s[h.c] || { n: h.n, etf: /^00/.test(h.c) }; o.s[h.c].news = got[h.c]; } });
  o.nat = nowStr();
  stockInfoSheet().getRange(2, 1).setValue(JSON.stringify(o));
  snapDirty();
}
/* 💵 接下來的股利：預告表只列最近的，舊的（除息過了、還沒領）從上次存的留著 60 天；
 * 股數在除息日前照現在持股更新，除息日過了就凍結（之後賣掉也算當時的股數） */
function divYmd(v) {
  const t = String(v == null ? '' : v).replace(/[^\d]/g, '');
  if (t.length === 7) return (1911 + Number(t.slice(0, 3))) + '-' + t.slice(3, 5) + '-' + t.slice(5, 7);
  if (t.length === 8) return t.slice(0, 4) + '-' + t.slice(4, 6) + '-' + t.slice(6, 8);
  return '';
}
function divMerge(divNew, hold) {
  const today = logDate(), lim = add0(today, -60), q = {}, by = {};
  hold.forEach(function (h) { q[h.c] = h.q; });
  ((stockInfoRead().div) || []).forEach(function (x) { if (x.d >= lim) by[x.c + '|' + x.d] = x; });
  Object.keys(divNew).forEach(function (k) {
    const o = by[k] || {}, x = divNew[k];
    by[k] = { c: x.c, n: x.n || o.n, d: x.d, cash: x.cash != null ? x.cash : (o.cash != null ? o.cash : null), q: x.d > today || !o.q ? (q[x.c] || o.q || 0) : o.q };
  });
  Object.keys(by).forEach(function (k) { const x = by[k]; if (x.d > today && q[x.c]) x.q = q[x.c]; if (x.d > today && !q[x.c]) delete by[k]; });
  return Object.keys(by).map(function (k) { return by[k]; }).filter(function (x) { return x.q > 0; }).sort(function (a, b) { return a.d < b.d ? -1 : 1; });
}
/* 📈 填息了沒（v215）：除息過了 60 天內、還沒填息的 → Yahoo 日線找除息前一天收盤（pre）、
 * 之後第一天收盤 ≥ pre 的日子（fd）、除息後第幾個交易日（td）、最新收盤（last，賣掉了也看得到）。pre／fd 算過就留著 */
function divFill(list) {
  const today = logDate(), old = {};
  ((stockInfoRead().div) || []).forEach(function (x) { old[x.c + '|' + x.d] = x; });
  (list || []).forEach(function (x) {
    const o = old[x.c + '|' + x.d] || {};
    ['pre', 'fd', 'td', 'last', 'sx'].forEach(function (k) { if (x[k] == null && o[k] != null) x[k] = o[k]; });
    if (x.d > today || x.fd || /^AU\d{4}$/.test(x.c)) return;
    let m = null;
    (x.sx ? [x.sx] : ['.TW', '.TWO']).some(function (suf) {
      try {
        const r = UrlFetchApp.fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(x.c + suf) + '?range=6mo&interval=1d', { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (r.getResponseCode() !== 200) return false;
        const R = ((JSON.parse(r.getContentText()).chart || {}).result || [])[0] || {};
        if (!(R.timestamp || []).length) return false;
        m = R; x.sx = suf; return true;
      } catch (e) { return false; }
    });
    if (!m) return;
    const cl = (((m.indicators || {}).quote || [])[0] || {}).close || [], rows = [];
    m.timestamp.forEach(function (t, i) { if (cl[i] > 0) rows.push([Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'yyyy-MM-dd'), Math.round(cl[i] * 100) / 100]); });
    const before = rows.filter(function (r) { return r[0] < x.d; }), after = rows.filter(function (r) { return r[0] >= x.d; });
    if (!before.length) return;
    if (x.pre == null) x.pre = before[before.length - 1][1];
    if (after.length) x.last = after[after.length - 1][1];
    let n = 0;
    for (let i = 0; i < after.length; i++) { n++; if (after[i][1] >= x.pre) { x.fd = after[i][0]; break; } }
    x.td = n;
  });
  return list;
}
function testStockInfo() { console.log(JSON.stringify(stockInfoRefresh(), null, 1).slice(0, 3000)); }
/* 0050 每天收盤（Yahoo 日線），股票頁拿來算「同樣的錢都買 0050 會怎樣」；快取 3 小時 */
function px0050(from) {
  if (!from) return {};
  const ch = CacheService.getScriptCache(), k = 'px0050_' + from, hit = ch.get(k);
  if (hit) return JSON.parse(hit);
  const days = Math.round((Date.now() - (parseYmd(from) || new Date()).getTime()) / 86400000) + 10;
  const rng = days <= 85 ? '3mo' : days <= 360 ? '1y' : days <= 1800 ? '5y' : 'max';
  const out = {};
  const r = UrlFetchApp.fetch('https://query1.finance.yahoo.com/v8/finance/chart/0050.TW?range=' + rng + '&interval=1d', { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (r.getResponseCode() === 200) {
    const m = ((JSON.parse(r.getContentText()).chart || {}).result || [])[0] || {};
    const ts = m.timestamp || [], cl = (((m.indicators || {}).quote || [])[0] || {}).close || [];
    ts.forEach(function (t, i) { if (cl[i] > 0) { const d = Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'yyyy-MM-dd'); if (d >= add0(from, -10)) out[d] = Math.round(cl[i] * 100) / 100; } });
  }
  if (Object.keys(out).length) ch.put(k, JSON.stringify(out), 10800);
  return out;
}
function add0(ymdS, n) { const d = parseYmd(ymdS); return d ? ymd(addDays(d, n)) : ymdS; }
/* 某一期油資表裡，起算日之後「本人」加了多少油 */
function fuelOwnSince(p, start) {
  const days = Math.round((p.end - p.start) / 86400000) + 1;
  if (days < 1 || days > FUEL_MAX_DAYS || ymd(p.end) <= start) return 0;
  const v = p.sheet.getRange(8, 5, days, 1).getValues();
  let sum = 0;
  for (let i = 0; i < days; i++) if (ymd(addDays(p.start, i)) > start) sum += Number(v[i][0]) || 0;
  return sum;
}
/* 每一期油資：可報（里程×4）、手上發票、自己加的油、家人朋友的發票、這期多賺、代墊 */
function fuelSummary() {
  const num = function (x) { return Number(String(x || '').replace(/[^\d.\-]/g, '')) || 0; };
  const advs = (function () { try { return advanceRows(); } catch (e) { return []; } })();
  return fuelPeriods().slice().sort(function (a, b) { return b.start - a.start; }).slice(0, 4).map(function (p) {
    const sh = p.sheet, top = sh.getRange(4, 1, 3, 8).getDisplayValues();
    const can = num(top[0][1]), km = num(top[0][3]), inv = num(top[1][1]), own = num(top[2][4]);
    const a0 = ymd(p.start), a1 = ymd(p.end);
    const adv = advs.filter(function (x) { return x.date >= a0 && x.date <= a1; }).reduce(function (a, x) { return a + x.amount; }, 0);
    return { name: p.name, from: a0, to: a1, can: can, km: km, inv: inv, own: own, other: Math.max(0, inv - own), gain: can - own, short: Math.max(0, can - inv), adv: adv, now: logDate() >= a0 && logDate() <= a1 };
  });
}
/* 🚗 我的里程（v166）：讀全部油資月分頁 → 每期摘要＋地點次數＋小觀察。結果放 Script Cache 6 小時（寫油資／加油時清掉）。
   只回摘要，不回每天的明細，跑幾十萬公里資料也很小。多賺＝可領油資 − 本人加油（車補不算，融指定） */
function milesData() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('miles_v3');
  if (hit) { try { return JSON.parse(hit); } catch (e) { /* 重算 */ } }
  const out = milesCalc();
  try { cache.put('miles_v3', JSON.stringify(out), 21600); } catch (e) { /* 太大就不快取 */ }
  return out;
}
function milesDirty() { try { CacheService.getScriptCache().remove('miles_v3'); } catch (e) { /* ignore */ } }
function milesCalc() {
  const num = function (x) { return Number(String(x || '').replace(/[^\d.\-]/g, '')) || 0; };
  const per = [], byDay = {}, day = {}, from = ymd(addDays(today(), -190)); // day＝日曆用：日期 → [目的地, km]，'-'＝標了沒出門
  fuelPeriods().slice().sort(function (a, b) { return a.start - b.start; }).forEach(function (p) {
    const n = Math.round((p.end - p.start) / 86400000) + 1;
    if (n < 1 || n > FUEL_MAX_DAYS) return;
    const top = p.sheet.getRange(4, 1, 3, 8).getDisplayValues(), rows = p.sheet.getRange(8, 1, n, 4).getDisplayValues();
    let oth = 0; for (let c = 5; c < 8; c++) oth += num(top[2][c]);
    per.push({ n: p.name, f: ymd(p.start), t: ymd(p.end), km: num(top[0][3]), can: num(top[0][1]), own: num(top[2][4]), oth: oth, rate: num(top[1][3]) });
    rows.forEach(function (r, i) {
      const d = ymd(addDays(p.start, i)), dest = String(r[1] || '').trim();
      if (dest && d >= from && d <= ymd(today())) day[d] = [isRest(dest) ? '-' : dest, num(r[3])];
      if (!dest || isRest(dest) || dest === FUEL_LEAVE) return;
      byDay[d] = { dest: dest, km: num(r[3]), per: p.name };
    });
  });
  const pl = {}, wd = [0, 0, 0, 0, 0, 0, 0], perTop = {};
  let home = 0, work = 0, max = null, best = { n: 0 }, run = null;
  Object.keys(byDay).sort().forEach(function (d) {
    const x = byDay[d];
    if (x.dest === FUEL_HOME) { home++; run = null; return; }
    work++; wd[parseYmd(d).getDay()]++;
    if (!max || x.km > max.km) max = { d: d, p: x.dest, km: x.km };
    const parts = x.dest.split(/\s*[>➤→＞]\s*/).filter(function (q) { return q; });
    parts.forEach(function (q) {
      if (q === '其他') return;
      const o = pl[q] = pl[q] || { c: 0, km: 0, f: d, l: d };
      o.c++; o.km += x.km / parts.length; o.l = d;
      const pt = perTop[x.per] = perTop[x.per] || {}; pt[q] = (pt[q] || 0) + 1;
    });
    // 連續上班日都在同一個地方（中間只隔週末才算連續）
    const last = parts[parts.length - 1];
    if (run && run.p === last) {
      let ok = true;
      for (let t = addDays(parseYmd(run.t), 1); ymd(t) < d; t = addDays(t, 1)) { const w = t.getDay(); if (w !== 0 && w !== 6) { ok = false; break; } }
      if (ok) { run.n++; run.t = d; } else run = { p: last, n: 1, f: d, t: d };
    } else run = { p: last, n: 1, f: d, t: d };
    if (run.n > best.n) best = { p: run.p, n: run.n, f: run.f, t: run.t };
  });
  let pmax = null;
  per.forEach(function (p) { const pt = perTop[p.n] || {}; Object.keys(pt).forEach(function (q) { if (!pmax || pt[q] > pmax.c) pmax = { per: p.t, p: q, c: pt[q] }; }); });
  return {
    at: nowStr(), day: day, per: per, home: home, work: work, wd: wd, max: max, streak: best, pmax: pmax,
    pl: Object.keys(pl).map(function (q) { const o = pl[q]; return [q, o.c, Math.round(o.km * 10) / 10, o.f, o.l]; }).sort(function (a, b) { return b[1] - a[1] || b[2] - a[2]; }),
  };
}
/* 手上的興櫃代號（ESB_AVG 有記過的） */
function esbHold() {
  let k = {};
  try { k = JSON.parse(PropertiesService.getScriptProperties().getProperty('ESB_AVG') || '{}'); } catch (e) { /* ignore */ }
  return assetHold().filter(function (h) { return k[h.c]; });
}
/* 每日股票市值裡，興櫃還是用「最後成交價」記的那幾天 → 換成「當天均價」
 * 資產-歷程 F 欄：空的＝還沒換；「均價」＝記的時候就是均價；數字＝換過了，這是原本的股票市值
 * 均價＝櫃買中心每日行情檔，最後成交價＝Yahoo 日線；兩個都有、差 15% 以內才換。那天的行情檔還沒出來就留著，隔天再試（最多 7 天） */
function esbHistFix() {
  const hold = esbHold(), sh = histSheet(), n = sh.getLastRow(), T = logDate();
  if (!hold.length || n < 2) return 0;
  const rows = sh.getRange(2, 1, n - 1, 6).getValues(), av = {}, la = {};
  if (!rows.some(function (r) { const d = cellYmd(r[0]); return d && d < T && r[5] === ''; })) return 0;
  const last = {};
  hold.forEach(function (h) {
    if (last[h.c]) return;
    const m = ((JSON.parse(UrlFetchApp.fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + h.c + '.TWO?range=6mo&interval=1d', { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }).getContentText()).chart || {}).result || [])[0] || {};
    const cl = (((m.indicators || {}).quote || [])[0] || {}).close || [], o = last[h.c] = {};
    (m.timestamp || []).forEach(function (t, i) { if (cl[i] > 0) o[Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'yyyy-MM-dd')] = cl[i]; });
  });
  const avgOf = function (d) { // 某一天的均價：{代號: 均價}
    const o = {}, t = UrlFetchApp.fetch('https://www.tpex.org.tw/www/zh-tw/emerging/dailyDl?name=EMdes010.' + d.replace(/-/g, '') + '-C.csv', { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (t.getResponseCode() !== 200) return o;
    Utilities.parseCsv(t.getContentText('Big5')).forEach(function (r) { const p = Number(String(r[5] || '').replace(/,/g, '')); if (r[0] === 'BODY' && p > 0) o[String(r[1]).trim()] = p; });
    return o;
  };
  const buys = buyRows(), sells = sellRows();
  let done = 0;
  rows.forEach(function (r) {
    const d = cellYmd(r[0]); if (!d || d >= T || r[5] !== '') return;
    const wd = parseYmd(d).getDay(), day = wd && wd < 6 ? avgOf(d) : {};
    if (wd && wd < 6 && !Object.keys(day).length && (parseYmd(T) - parseYmd(d)) / 864e5 <= 7) return;
    let diff = 0;
    hold.forEach(function (h) {
      const c = h.c, k = c + '|' + h.b;
      if (last[c][d]) la[c] = last[c][d];
      if (day[c]) av[c] = day[c];
      if (!av[c] || !la[c] || Math.abs(av[c] / la[c] - 1) > 0.15) return;
      let q = h.q; // 那天手上有幾股：現在的往回推
      buys.forEach(function (x) { if (x.d > d && !x.only && x.c + '|' + x.b === k) q -= x.q; });
      sells.forEach(function (x) { if (x.d > d && x.c + '|' + x.b === k) q += x.q; });
      if (q > 0) diff += q * (av[c] - la[c]);
    });
    r[5] = Number(r[3]) || 0; r[3] = Math.round((Number(r[3]) || 0) + diff); r[4] = Math.round((Number(r[4]) || 0) + diff); done++;
  });
  if (!Object.keys(av).length || !Object.keys(la).length) return 0; // 這次都沒抓到，下次再試
  if (!sh.getRange(1, 6).getValue()) sh.getRange(1, 6).setValue('改均價前的股票').setFontWeight('bold');
  if (done) sh.getRange(2, 4, rows.length, 3).setValues(rows.map(function (r) { return [r[3], r[4], r[5]]; }));
  return done;
}
/* 每天記一筆總資產（同一天就覆蓋） */
function assetSnap(e) {
  // 23:50 那次：下午櫃買的均價還沒出來 → 再抓一次
  if (e && e.triggerUid && esbHold().some(function (h) { return !h.l; })) { try { stockRefresh(); snapDirty(); } catch (x) { console.warn('晚上補抓均價 ' + x); } }
  const a = assetInfo();
  if (!a.start && !a.hold.length) return;
  const sh = histSheet(), key = logDate(), n = sh.getLastRow();
  const esb = esbHold(), row = [parseYmd(key), a.cash, a.saveSum, a.stock, a.total, esb.length && esb.every(function (h) { return h.l > 0; }) ? '均價' : ''];
  const last = n > 1 ? cellYmd(sh.getRange(n, 1).getValue()) : '';
  if (last === key) sh.getRange(n, 1, 1, 6).setValues([row]); else sh.appendRow(row);
}
function assetDaily() { guard('15:40 股價', function () { stockRefresh(); try { stockInfoRefresh(); } catch (e) { console.warn('公司資料 ' + e); } try { esbHistFix(); } catch (e) { console.warn('興櫃均價回補 ' + e); } assetSnap(); snapDirty(); if (isWorkday(today())) { const c = stockCard(); if (c) pushMessages([c]); } }); }
/* 今日股票損益卡（台股：漲紅跌綠） */
function stockCard() {
  const a = assetInfo(), hold = a.hold.filter(function (h) { return h.p; });
  if (!hold.length) return null;
  const UP = '#DC2626', DN = '#16A34A', col = function (v) { return v > 0 ? UP : v < 0 ? DN : C.gray; };
  const sg = function (v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + '$' + Math.abs(Math.round(v)).toLocaleString(); };
  const day = hold.reduce(function (s, h) { return s + h.q * (h.p - (h.y || h.p)); }, 0);
  const un = hold.reduce(function (s, h) { return s + (h.cost ? h.q * (h.p - h.cost) : 0); }, 0);
  const mv = hold.reduce(function (s, h) { return s + h.q * h.p; }, 0);
  const rows = [
    fbox('vertical', [fx('今天', { size: 'xs', color: C.gray }), fx(sg(day), { size: '3xl', weight: 'bold', color: col(day) })]),
    fsep(),
  ];
  hold.slice().sort(function (x, y) { return Math.abs(y.q * (y.p - y.y)) - Math.abs(x.q * (x.p - x.y)); }).forEach(function (h) {
    const ch = h.y ? (h.p - h.y) / h.y * 100 : 0, pl = h.q * (h.p - (h.y || h.p));
    rows.push(fbox('horizontal', [
      fbox('vertical', [fx(h.n || h.c, { size: 'sm', weight: 'bold', color: C.navy }), fx(h.c + '・' + h.q.toLocaleString() + (/^AU\d{4}$/.test(h.c) ? ' 台錢' : ' 股'), { size: 'xxs', color: C.gray })], { flex: 5 }),
      fbox('vertical', [fx(String(h.p), { size: 'sm', weight: 'bold', align: 'end', color: col(ch) }), fx((ch > 0 ? '▲' : ch < 0 ? '▼' : '') + Math.abs(ch).toFixed(2) + '%', { size: 'xxs', align: 'end', color: col(ch) })], { flex: 3 }),
      fx(sg(pl), { size: 'sm', weight: 'bold', align: 'end', gravity: 'center', color: col(pl), flex: 4 }),
    ], { margin: 'md', spacing: 'sm' }));
  });
  rows.push(fsep());
  rows.push(fbox('horizontal', [fx('股票市值', { size: 'xs', color: C.gray }), fx('$' + Math.round(mv).toLocaleString(), { size: 'xs', weight: 'bold', align: 'end' })], { margin: 'md' }));
  rows.push(fbox('horizontal', [fx('帳上損益', { size: 'xs', color: C.gray }), fx(sg(un), { size: 'xs', weight: 'bold', align: 'end', color: col(un) })]));
  rows.push(fbox('horizontal', [fx('總資產', { size: 'xs', color: C.gray }), fx('$' + a.total.toLocaleString(), { size: 'xs', weight: 'bold', align: 'end' })]));
  const b = bubble('#7F1D1D', 'STOCKS・今日股票', md(today()) + ' 收盤', '', rows, '#FECACA');
  b.footer = fbox('vertical', [{ type: 'button', style: 'primary', height: 'sm', color: C.navy, action: { type: 'uri', label: '打開股票頁', uri: appUrl('stock') } }], { paddingAll: '10px' });
  return { type: 'flex', altText: '📈 今日股票 ' + sg(day), contents: b };
}
function testQuotes() { const h = assetHold(); console.log(JSON.stringify(stockQuotes(h.map(function (x) { return x.c; })), null, 1)); }
function testStock() { stockRefresh(); const c = stockCard(); if (c) pushMessages([c]); else console.log('沒有持股或抓不到股價'); }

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

/* ============================== 📥 Claude 待確認 ==============================
 * 送件金鑰（INBOX_KEY）跟 App 金鑰分開：只能「放進待確認」，不能讀資料、不能直接改任何東西。
 * 資料在記帳本的「Claude待確認」分頁：時間｜內容(JSON)｜狀態（空白＝待確認、已寫入、略過）
 */
function inboxKey() {
  let k = prop('INBOX_KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, '').slice(0, 20); PropertiesService.getScriptProperties().setProperty('INBOX_KEY', k); }
  return k;
}
/* 收件匣＝工作紀錄試算表（CONFIG.SPREADSHEET_ID）裡的「Claude待確認」分頁（融指定，不另外建檔）。
 * Claude Duet 用 Google Sheets 連接器在這個分頁加一列：A 時間｜B 內容（JSON 陣列）｜C 狀態（留空） */
function inboxBook() { return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID); }
function inboxSheet() {
  const b = inboxBook();
  let sh = b.getSheetByName('Claude待確認');
  if (sh) return sh;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('收件匣忙碌中，等一下再試');
  try {
    sh = b.getSheetByName('Claude待確認');
    if (sh) return sh;
    sh = b.insertSheet('Claude待確認');
    sh.getRange(1, 1, 1, 3).setValues([['時間', '內容（JSON 陣列）', '狀態（留空＝待確認）']]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.setColumnWidth(2, 700);
    return sh;
  } finally { lock.releaseLock(); }
}
function inboxUrl() { const sh = inboxSheet(); return inboxBook().getUrl() + '#gid=' + sh.getSheetId(); }
function inboxParse(data) {
  let t = String(data || '').replace(/```(json)?/gi, '').trim();
  const a = t.indexOf('['), b = t.lastIndexOf(']'), c = t.indexOf('{');
  if (a >= 0 && b > a && (c < 0 || a < c)) t = t.slice(a, b + 1);
  else if (c >= 0) t = t.slice(c, t.lastIndexOf('}') + 1);
  let L = JSON.parse(t);
  if (!Array.isArray(L)) L = [L];
  return L.filter(function (x) { return x && typeof x === 'object' && x.type; });
}
function inboxPut(ik, data) {
  if (!ik || String(ik) !== String(prop('INBOX_KEY') || '')) return apiJson({ ok: false, error: '送件金鑰不對' });
  let L;
  try { L = inboxParse(data).slice(0, 30); } catch (e) { return apiJson({ ok: false, error: '內容不是 JSON：' + String(e).slice(0, 80) }); }
  if (!L.length) return apiJson({ ok: false, error: '沒有可以記的項目' });
  const sh = inboxSheet(), now = nowStr();
  L.forEach(function (x) { sh.appendRow([now, JSON.stringify(x).slice(0, 4000), '']); });
  try { CacheService.getScriptCache().put('dsnap_w', String(Date.now()), 21600); } catch (e) { /* ignore */ }
  return apiJson({ ok: true, n: L.length, msg: '已放進融的 App「待確認」' + L.length + ' 筆' });
}
/* 📬 讀信（Claude 讀電腦版 Outlook）：工作紀錄試算表「讀信」分頁第 2 列
   A 要讀（App 按鈕時間）｜B 讀完（Claude 寫）｜C 摘要 JSON [{t:'M/D HH:mm',who,sub,s,to}]｜D 狀態（例：電腦沒開） */
function mreadSheet() {
  const b = inboxBook();
  let sh = b.getSheetByName('讀信');
  if (sh) return sh;
  sh = b.insertSheet('讀信');
  sh.getRange(1, 1, 1, 5).setValues([['要讀（App 按的時間）', '讀完（Claude 寫）', '摘要 JSON（Claude 寫）', '狀態', 'AI 一句話（Claude 寫）']]).setFontWeight('bold');
  sh.setFrozenRows(1); sh.setColumnWidth(3, 700);
  return sh;
}
function mreadGet() {
  try {
    const v = mreadSheet().getRange(2, 1, 1, 5).getValues()[0];
    const f = function (x) { return x instanceof Date ? fmt(x, 'yyyy-MM-dd HH:mm') : String(x || '').trim(); };
    let sum = [];
    try { sum = JSON.parse(String(v[2] || '[]')); if (!Array.isArray(sum)) sum = []; } catch (e) { sum = []; }
    return { req: f(v[0]), last: f(v[1]), sum: sum.slice(0, 30), st: String(v[3] || '').slice(0, 120), d: String(v[4] || '').slice(0, 300) };
  } catch (e) { return null; }
}
/* ✉️ 信件紀錄（v201，讀信的 Claude 每封信 append 一列）：A 收信時間｜B 寄件人｜C 寄件人信箱｜D 主旨｜E 對方講了什麼｜F 對到的事項 ID｜G 事項標題｜H 讀信時間｜I 資料夾
   App 拿每件事「最近一封信」：時間／寄件人／主旨／c＝E 欄一兩句內容；最後一封是融自己寄的，p＝對方上一封 */
function mlinkGet() {
  try {
    const sh = inboxBook().getSheetByName('信件紀錄');
    if (!sh) return null;
    const n = sh.getLastRow();
    if (n < 2) return { id: {}, ti: {}, fl: {} };
    const k = Math.min(600, n - 1), v = sh.getRange(n - k + 1, 1, k, Math.min(10, sh.getMaxColumns())).getValues(), id = {}, ti = {}, fl = {};
    v.forEach(function (r) {
      const t = r[0] instanceof Date ? fmt(r[0], 'yyyy-MM-dd HH:mm') : String(r[0] || '').trim();
      const sub = String(r[3] || '').trim();
      if (!sub) return;
      const m = { t: t.replace(/^\d{4}-0?(\d+)-0?(\d+)/, '$1/$2'), k: t, who: String(r[1] || '').trim().slice(0, 40), from: String(r[2] || '').trim().slice(0, 80), sub: sub.slice(0, 160), c: String(r[4] || '').trim().slice(0, 220) };
      const a = String(r[5] || '').trim(), g = String(r[6] || '').trim();
      if (a && r[9]) String(r[9]).split(/[；;\n]/).map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (x) { const L = fl[a] || (fl[a] = []); if (L.indexOf(x) < 0 && L.length < 30) L.push(x); }); // 📎 J 欄附件存放（相對路徑）
      const put = function (o, key) {
        const c = o[key] || (o[key] = {}), me = !!priv('me', '') && String(m.who || '').toLowerCase().indexOf(priv('me', '').toLowerCase()) === 0;
        if (!c.last || c.last.k <= t) { c.prev = c.last; c.last = m; } else if (!c.prev || c.prev.k <= t) c.prev = m;
        if (!me && (!c.oth || c.oth.k <= t)) c.oth = m;
      };
      if (a) put(id, a);
      if (g) put(ti, g);
    });
    [id, ti].forEach(function (o) { Object.keys(o).forEach(function (x) { const c = o[x]; o[x] = Object.assign({}, c.last, c.last !== c.oth && c.oth ? { p: c.oth } : {}, c.prev ? { q: c.prev } : {}); }); }); // p＝對方上一封、q＝倒數第二封（預覽右邊的兩封信）
    return { id: id, ti: ti, fl: fl };
  } catch (e) { return null; }
}
/* 🧚 靈兒分析（Claude 排程寫，App 只讀）：「靈兒分析」A 事項ID｜B 標題｜C 分析 JSON｜D 更新時間；「機台資料」A 機型（大寫、去掉 - _ . 空白）｜B 資料 JSON｜C 更新時間 */
function lingRead(name, col) {
  const out = {};
  try {
    const sh = inboxBook().getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) return out;
    sh.getRange(2, 1, Math.min(200, sh.getLastRow() - 1), 4).getValues().forEach(function (r) {
      const id = String(r[0] || '').trim();
      if (!id || !r[col]) return;
      try { const j = JSON.parse(String(r[col])); if (j && typeof j === 'object') out[id] = j; } catch (e) { /* 這列壞了就跳過 */ }
    });
  } catch (e) { /* 沒有分頁就不顯示 */ }
  return out;
}
function inboxList() {
  try {
    const sh = inboxSheet(), n = sh.getLastRow();
    if (n < 2) return [];
    const v = sh.getRange(2, 1, n - 1, 3).getValues(), out = [];
    v.forEach(function (r, i) {
      if (String(r[2] || '').trim() || !String(r[1] || '').trim()) return;
      const at = String(r[0] instanceof Date ? fmt(r[0], 'M/d HH:mm') : r[0] || '').slice(0, 16);
      try { inboxParse(r[1]).forEach(function (x) { out.push({ row: i + 2, at: at, x: x }); }); }
      catch (e) { out.push({ row: i + 2, at: at, x: { type: 'bad', raw: String(r[1]).slice(0, 120) } }); } // 看不懂的也列出來，讓融丟掉
    });
    return out.slice(-40);
  } catch (e) { return []; }
}

function toolsDone() { try { return JSON.parse(prop('TOOLS_DONE') || '{}'); } catch (e) { return {}; } }

function moneyZeroDays() {
  try { return JSON.parse(prop('LEDGER_ZERO') || '[]'); } catch (e) { return []; }
}

/* 固定支出（跟 App 的 isFix 一樣）：固定類、清單裡的項目、停車一筆 $1,000 以上（月租）、訂閱一筆 $550～750（Claude） */
const FIXED_ITEMS = ['房租', '水費', '瓦斯', '網路', '管理費', '車貸', '軟體訂閱', '網域主機']; // 自己的其他固定項目：「私人設定」fixed
function isFixedSpend(e) {
  return e.cat === '固定' || FIXED_ITEMS.indexOf(e.item) >= 0 || priv('fixed', []).indexOf(e.item) >= 0 || (e.item === '停車' && e.amount >= 1000) || (e.item === '訂閱' && e.amount >= 550 && e.amount <= 750);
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
  // catSum＝本月各類別「不含固定支出」（App 首頁、Scriptable、LINE 的「花在哪」都看這個）；catAll＝含固定
  const catSum = {}, catAll = {};
  let fixOut = 0;
  monRows.forEach(function (e) {
    if (e.io !== '支出') return;
    catAll[e.cat] = (catAll[e.cat] || 0) + e.amount;
    if (isFixedSpend(e)) { fixOut += e.amount; return; }
    catSum[e.cat] = (catSum[e.cat] || 0) + e.amount;
  });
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
    week: week, catSum: catSum, catAll: catAll, fixOut: fixOut, lastSame: lastSame, totalDays: total,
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

/* ============================== 🏙️ 城市存檔 ==============================
 * 1. 不限大小：拆成好幾格存（GAME_0、GAME_1…）
 * 2. 版本號 rev：每存一次 +1；拿舊資料的裝置（rev 比較小）存不進來 → 不會再被別台的舊城市蓋掉
 * 3. 自動備份：每 15 分鐘留一份，最多 10 份；Apps Script 執行 gameBackups() 看清單、gameRestore(編號) 還原
 */
function gameRaw() {
  const all = PropertiesService.getScriptProperties().getProperties(), n = Number(all.GAME_N || 0); // 一次讀全部，不會讀到寫一半的
  if (!n) return all.GAME || '';
  let s = '';
  for (let i = 0; i < n; i++) s += all['GAME_' + i] || '';
  return s;
}
function gameLoad() { try { return JSON.parse(gameRaw() || '{}'); } catch (e) { return {}; } }
function gameWriteRaw(st) {
  const ps = PropertiesService.getScriptProperties(), size = 8000, put = {}, old = Number(ps.getProperty('GAME_N') || 0);
  let n = 0;
  for (let i = 0; i < st.length; i += size) put['GAME_' + (n++)] = st.slice(i, i + size);
  put.GAME_N = String(n);
  ps.setProperties(put);
  for (let i = n; i < old; i++) ps.deleteProperty('GAME_' + i);
  ps.deleteProperty('GAME');
}
function gameBackup(raw, force) {
  if (!raw) return;
  const ps = PropertiesService.getScriptProperties();
  let idx = []; try { idx = JSON.parse(ps.getProperty('GAME_BAKI') || '[]'); } catch (e) { /* ignore */ }
  const now = Date.now();
  if (!force && idx.length && now - idx[idx.length - 1].t < 15 * 60000) return;
  // 份數照城市大小調（設定空間總共 500KB，備份最多用 250KB），太多就丟最舊的
  const maxN = Math.max(3, Math.min(10, Math.floor(250000 / Math.max(raw.length, 1))));
  while (idx.length >= maxN) { const o = idx.shift(); for (let i = 0; i < (o.n || 0); i++) ps.deleteProperty('GAME_BAK' + o.s + '_' + i); }
  const used = idx.map(function (x) { return x.s; });
  let slot = 0; while (used.indexOf(slot) >= 0) slot++;
  const size = 8000, put = {};
  let n = 0;
  for (let i = 0; i < raw.length; i += size) put['GAME_BAK' + slot + '_' + (n++)] = raw.slice(i, i + size);
  let st = {}; try { st = JSON.parse(raw); } catch (e) { /* ignore */ }
  idx.push({ s: slot, n: n, t: now, b: Object.keys(st.b || {}).length, rev: st.rev || 0, cash: Math.round(st.cash || 0), nw: gameNW(st) });
  put.GAME_BAKI = JSON.stringify(idx);
  ps.setProperties(put);
}
/* 存城市（比對版本，像 Git 一樣）：
 * App 每次存都帶 base＝「這份城市是從後台第幾版改出來的」
 * ・base 等於後台現在的版本 → 收下，版本 +1
 * ・同一台裝置連續存（上一筆還在路上）→ 新的那筆本來就包含上一筆，也收下
 * ・其他情況＝別台改過了 → 不收（App 會換成最新的，這台的那份留在「這台沒存進後台的版本」）
 * 每一次存（收下或不收）都記在 GAME_LOG，App 的「城市備份」看得到 */
function gameSave(state, hist, base, cid) {
  const raw = gameRaw(); let old = {};
  try { old = JSON.parse(raw || '{}'); } catch (e) { /* ignore */ }
  const cur = Number(old.rev) || 0, nb = Object.keys(state.b || {}).length, ob = Object.keys(old.b || {}).length;
  let meta = {}; try { meta = JSON.parse(prop('GAME_META') || '{}'); } catch (e) { /* ignore */ }
  const hasBase = base !== undefined && base !== null && base !== '';
  let ok = true, why = '';
  if (hasBase) {
    const b = Number(base) || 0;
    ok = b === cur || (!!cid && meta.cid === cid && Number(meta.base) === b && Number(meta.rev) === cur);
    if (!ok) why = '別台改過（這份從第 ' + b + ' 版改的，後台已經第 ' + cur + ' 版）';
  } else if (cur && (Number(state.rev) || 0) <= cur) { ok = false; why = '舊版 App 的舊資料'; }
  if (ok && ob > 3 && nb <= 1) { ok = false; why = '空的城市'; }
  gameLog({ t: Date.now(), cid: cid || '', base: hasBase ? Number(base) : null, cur: cur, ok: ok, nw: gameNW(state), b: nb, why: why });
  if (!ok) throw new Error(why === '空的城市' ? '這份城市資料是空的，為了保護你的城市沒有存' : '城市在另一台裝置改過了，這台的舊資料沒有存，已換成最新的城市');
  const rev = cur + 1;
  state.rev = rev;
  // 身價一下掉超過 10% → 先強制備份舊的，之後可以在 App 換回來
  gameBackup(raw, cur && gameNW(old) > gameNW(state) * 1.1);
  gameWriteRaw(JSON.stringify(state));
  const put = { GAME_META: JSON.stringify({ rev: rev, cid: cid || '', base: hasBase ? Number(base) : null, t: Date.now() }) };
  if (typeof hist === 'string') put.GAMEH = hist.slice(-8500);
  PropertiesService.getScriptProperties().setProperties(put);
  return rev;
}
function gameLog(x) {
  let l = []; try { l = JSON.parse(prop('GAME_LOG') || '[]'); } catch (e) { /* ignore */ }
  l.push(x);
  PropertiesService.getScriptProperties().setProperty('GAME_LOG', JSON.stringify(l.slice(-40)));
}
function gameNW(st) { let v = (Number(st.cash) || 0) + (Number(st.land) || 0); const b = st.b || {}; Object.keys(b).forEach(function (k) { v += Number(b[k].inv) || 0; }); return Math.round(v); }
/* App 用：備份清單（新到舊），含身價 */
function gameBakList() {
  let idx = []; try { idx = JSON.parse(prop('GAME_BAKI') || '[]'); } catch (e) { /* ignore */ }
  return idx.slice().reverse().map(function (x) {
    let nw = x.nw;
    if (nw == null) { try { let raw = ''; for (let i = 0; i < x.n; i++) raw += prop('GAME_BAK' + x.s + '_' + i) || ''; nw = gameNW(JSON.parse(raw)); } catch (e) { nw = 0; } }
    return { s: x.s, t: x.t, b: x.b, cash: x.cash, nw: nw };
  });
}
function gameRestoreCore(slot) {
  let idx = []; try { idx = JSON.parse(prop('GAME_BAKI') || '[]'); } catch (e) { /* ignore */ }
  const x = idx.filter(function (b) { return b.s === Number(slot); })[0];
  if (!x) throw new Error('找不到這份備份');
  let raw = '';
  for (let i = 0; i < x.n; i++) raw += prop('GAME_BAK' + x.s + '_' + i) || '';
  const st = JSON.parse(raw), cur = gameLoad();
  st.rev = (Number(cur.rev) || 0) + 1;
  gameBackup(gameRaw(), true); // 現在的也先留一份，換錯了還能換回來
  gameWriteRaw(JSON.stringify(st));
  PropertiesService.getScriptProperties().setProperty('GAME_META', JSON.stringify({ rev: st.rev, cid: 'restore', base: null, t: Date.now() }));
  gameLog({ t: Date.now(), cid: 'restore', base: null, cur: st.rev - 1, ok: true, nw: gameNW(st), b: Object.keys(st.b || {}).length, why: '換回備份' });
  return st;
}
/* 看備份清單（執行紀錄會列出：編號、時間、幾棟建築、現金） */
function gameBackups() {
  let idx = []; try { idx = JSON.parse(prop('GAME_BAKI') || '[]'); } catch (e) { /* ignore */ }
  const cur = gameLoad();
  console.log('現在：' + Object.keys(cur.b || {}).length + ' 棟、現金 ' + Math.round(cur.cash || 0) + '、版本 ' + (cur.rev || 0));
  idx.slice().reverse().forEach(function (x) { console.log('備份 ' + x.s + '：' + fmt(new Date(x.t), 'M/d HH:mm') + '・' + x.b + ' 棟・現金 ' + x.cash); });
  if (!idx.length) console.log('還沒有備份（新版存過一次城市之後才會開始備份）');
}
/* 還原：gameRestore(3) → 把備份 3 換回來（現在的會先備份起來） */
function gameRestore(slot) {
  let idx = []; try { idx = JSON.parse(prop('GAME_BAKI') || '[]'); } catch (e) { /* ignore */ }
  const x = idx.filter(function (b) { return b.s === Number(slot); })[0];
  if (!x) return console.log('找不到備份 ' + slot + '，先執行 gameBackups 看編號');
  let raw = '';
  for (let i = 0; i < x.n; i++) raw += prop('GAME_BAK' + x.s + '_' + i) || '';
  const st = JSON.parse(raw), cur = gameLoad();
  st.rev = (Number(cur.rev) || 0) + 1;
  gameBackup(gameRaw(), true); // 現在的也先留一份，還原錯了還能換回來
  gameWriteRaw(JSON.stringify(st));
  dashSnapRefresh();
  console.log('✅ 還原成備份 ' + slot + '（' + fmt(new Date(x.t), 'M/d HH:mm') + '・' + x.b + ' 棟），App 重新整理就會看到');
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
  state = gameLoad();
  const none = !gameRaw();
  if (recList === null) return { partial: 1, state: state, none: none, hist: prop('GAMEH') || '' }; // 記帳讀不到：只給城市，不算天數
  return { earned: earned, days: arr(recList).length, best: best, full: full, state: state, none: none, hist: prop('GAMEH') || '' };
}

function moneyUnzero(dateStr) {
  const z = moneyZeroDays().filter(function (x) { return x !== dateStr; });
  PropertiesService.getScriptProperties().setProperty('LEDGER_ZERO', JSON.stringify(z));
}

/* 舊的快速記帳連結（?page=quick）→ 帶去新的快速記帳頁 */
function quickPage(p) {
  if (String(p.k || '') !== dailyKey()) return HtmlService.createHtmlOutput('<p style="font-family:sans-serif;padding:24px">連結已失效，請在 LINE 傳「快速記帳」重新取得 🙏</p>');
  const u = quickUrl(p.d === 'y' ? 'y' : '');
  return HtmlService.createHtmlOutput('<div style="font-family:sans-serif;padding:40px 24px;text-align:center"><p style="font-size:17px;color:#334155">快速記帳搬到新頁面了</p><a href="' + u + '" target="_top" style="display:inline-block;margin-top:12px;padding:14px 28px;border-radius:14px;background:#EA580C;color:#fff;font-size:18px;font-weight:700;text-decoration:none">打開快速記帳</a><p style="font-size:13px;color:#94A3B8;margin-top:18px">iPhone 動作按鈕請改成在 LINE 傳「快速記帳」拿到的新連結</p></div>').setTitle('記一筆').addMetaTag('viewport', 'width=device-width, initial-scale=1');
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
  const meta = [['urg', '急件', C.red], ['today', '今天排的', C.cyan], ['later', '之後排的', C.blue], ['none', '沒排日期', C.light]];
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
    ]),
  ];
  const vTot = cats.reduce(function (a, c) { return a + m.catSum[c]; }, 0);
  if (cats.length) body.push(fx('花在哪（不含固定 $' + vTot.toLocaleString() + '）', { size: 'xs', color: C.gray, margin: 'md' }));
  cats.forEach(function (c) {
    const pct = vTot ? Math.round(m.catSum[c] / vTot * 100) : 0;
    body.push(fbox('horizontal', [
      fbox('vertical', [], { width: '10px', height: '10px', cornerRadius: '5px', backgroundColor: CAT_COLOR[c] || '#94A3B8', offsetTop: '4px', flex: 0 }),
      fx(c, { size: 'sm', color: '#1F2D24', flex: 2 }),
      fx(pct + '%', { size: 'sm', color: C.gray, align: 'end', flex: 1 }),
      fx('$' + m.catSum[c].toLocaleString(), { size: 'sm', weight: 'bold', color: '#1F2D24', align: 'end', flex: 2 }),
    ], { spacing: 'md', margin: 'md' }));
  });
  if (m.fixOut) body.push(fx('另有固定支出 $' + m.fixOut.toLocaleString(), { size: 'xs', color: C.gray, margin: 'md' }));
  if (m.budget) {
    const left = m.budget - total;
    body.push(fsep());
    body.push(fstack([{ w: Math.min(total, m.budget), color: C.green }, { w: Math.max(0, left), color: C.line }]));
    body.push(fx('預算 $' + m.budget.toLocaleString() + '・' + '已用 $' + total.toLocaleString(), { size: 'xs', color: C.gray, margin: 'sm' }));
  }
  if (!cats.length) body.push(fempty('這個月還沒有支出紀錄'));
  const hero = cats.length ? { type: 'image', url: pieUrl(cats.map(function (c) { return m.catSum[c]; }), cats.map(function (c) { return CAT_COLOR[c] || '#94A3B8'; }), '$' + vTot.toLocaleString()), size: 'full', aspectRatio: '1:1', aspectMode: 'fit', backgroundColor: '#FFFFFF' } : null;
  return fcard({ money: true, eyebrow: 'MONTHLY・本月開銷', title: (t.getMonth() + 1) + ' 月花在哪', sub: '截至 ' + md(t) + '・🔥 連續 ' + m.streak + ' 天', hero: hero, body: body, alt: (t.getMonth() + 1) + ' 月支出 $' + total.toLocaleString(), button: goBtn('打開花費頁', 'rec') });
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
  return fcard({ money: true, eyebrow: 'TODAY・今天花費', title: '$' + m.dayOut.toLocaleString(), sub: m.list.length + ' 筆・本月 $' + m.monthOut.toLocaleString(), body: body, alt: '今天花費 $' + m.dayOut, button: goBtn('打開花費頁', 'rec') });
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
  return fcard({ money: true, eyebrow: 'LAST 7 DAYS・近 7 天', title: '$' + sum.toLocaleString(), sub: md(addDays(t, -6)) + '～' + md(t), body: body, alt: '近 7 天支出 $' + sum, button: goBtn('打開花費頁', 'rec') });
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
  // 📱 選單 v2
  '本月還能花': function () { return cardLeft(); }, '還能花': function () { return cardLeft(); }, '花在哪': cardMonthSpend, '本月固定': function () { return cardFixed(); }, '存款進度': function () { return cardSave(); },
  '今天漲跌': function () { return cardStockToday(); }, '我的持股': function () { return cardHold(); }, '持股': function () { return cardHold(); },
  '跟0050比': function () { return cardBench(); }, '操作分析': function () { return cardStkStats(); }, '最近交易': function () { return cardTrades(); },
  '換我處理': function () { return cardMine(); }, '等待中': function () { return cardWaiting(); }, '本週結案': function () { return cardWeekDone(); },
};
function menuCard(text) {
  const fn = MENU_CARDS[String(text || '').replace(/[\s？?！!。・]/g, '')];
  if (!fn) return null;
  try { return fn(); } catch (err) { console.warn('圖表卡片失敗：' + err); return null; }
}

/* ============================== 📱 LINE 選單 v2（花費｜股票｜工作）：按了回卡片＝回覆訊息，不算推播額度 ============================== */
const UPC = function (v) { return v > 0 ? C.red : v < 0 ? '#16A34A' : C.gray; }; // 台股：漲紅跌綠
const sgnM = function (v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + '$' + Math.abs(Math.round(v)).toLocaleString(); };
const kvRow = function (l, v, col, o) { return fbox('horizontal', [fx(l, { size: 'sm', color: C.gray, flex: 5 }), fx(v, { size: 'sm', weight: 'bold', align: 'end', color: col || '#1F2D24', flex: 5 })], o || {}); };
const goBtn = function (label, tab) { return { type: 'uri', label: label, uri: appUrl(tab) }; };

/* 📌 本月固定（跟 App fixBills 一樣：近 2 個月有的項目，金額照上個月；這個月記到就打勾） */
function fixBillsB() {
  const t = logDate(), ym = t.slice(0, 7), y = Number(ym.slice(0, 4)), m = Number(ym.slice(5));
  const p1 = ymd(new Date(y, m - 2, 1)).slice(0, 7), p2 = ymd(new Date(y, m - 3, 1)).slice(0, 7);
  const all = ledgerRows().filter(function (e) { return e.io === '支出' && e.src !== LEDGER_FUEL_SRC && isFixedSpend(e); });
  const exp = {}, paid = {};
  all.filter(function (e) { const k = e.date.slice(0, 7); return k === p1 || k === p2; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (e) { const k = fixName(e); if (!fixOff(k, e.date.slice(0, 7), ym)) exp[k] = e.amount; });
  all.filter(function (e) { return e.date.slice(0, 7) === ym; }).forEach(function (e) { const k = fixName(e); paid[k] = paid[k] || { a: 0, d: e.date }; paid[k].a += e.amount; if (exp[k] === undefined) exp[k] = e.amount; });
  const list = Object.keys(exp).map(function (k) { return { n: k, a: paid[k] ? paid[k].a : exp[k], due: priv('fix_due', {})[k] || 1, paid: !!paid[k], d: paid[k] ? paid[k].d : '' }; })
    .sort(function (a, b) { return a.paid !== b.paid ? (a.paid ? 1 : -1) : a.due - b.due; });
  return { list: list, tot: list.reduce(function (s, x) { return s + x.a; }, 0), left: list.filter(function (x) { return !x.paid; }).reduce(function (s, x) { return s + x.a; }, 0) };
}
/* 本月還能花：薪水 − 固定清單 − 已花的生活花費，÷ 剩幾天（含今天） */
function budgetB() {
  const m = moneyData(logDate()), F = fixBillsB();
  const life = m.monthOut - m.fixOut, can = Number(priv('salary', 0)) - F.tot, left = can - life, dl = m.daysInMonth - m.dayOfMonth + 1;
  return { m: m, F: F, life: life, can: can, left: left, dl: dl, day: Math.floor(left / dl) };
}
function cardLeft() {
  // 融想花就花：只講數字，不警告、不預估月底、不用紅字（2026-12-16）
  const B = budgetB(), m = B.m, t = parseYmd(logDate());
  const body = [
    fbox('vertical', [fx('本月還能花', { size: 'xs', color: C.gray }), fx((B.left < 0 ? '−' : '') + '$' + Math.abs(B.left).toLocaleString(), { size: '3xl', weight: 'bold', color: '#1F2D24' })]),
    fstack([{ w: Math.min(B.life, B.can), color: C.green }, { w: Math.max(0, B.left), color: C.line }], '12px'),
    fsep(),
    kvRow('本月可花', '$' + B.can.toLocaleString(), null, { margin: 'md' }),
    kvRow('已花生活費', '$' + B.life.toLocaleString()),
    kvRow('今天花了', '$' + m.dayOut.toLocaleString()),
    kvRow('平均每天可以用', '$' + Math.max(0, B.day).toLocaleString() + '・剩 ' + B.dl + ' 天'),
    fx('可花＝已扣固定 $' + B.F.tot.toLocaleString(), { size: 'xxs', color: C.gray, margin: 'sm', wrap: true }),
  ];
  return fcard({ money: true, eyebrow: 'BUDGET・本月還能花', title: B.left >= 0 ? '還能花 $' + B.left.toLocaleString() : '已花 $' + B.life.toLocaleString(), sub: (t.getMonth() + 1) + ' 月・剩 ' + B.dl + ' 天（含今天）', body: body, alt: '本月還能花 $' + B.left, button: goBtn('打開花費頁', 'rec') });
}
function cardFixed() {
  const F = fixBillsB(), dd = Number(logDate().slice(8));
  const body = F.list.map(function (x) {
    const late = !x.paid && dd > x.due;
    return fbox('horizontal', [
      fx(x.paid ? '✓' : '○', { size: 'sm', weight: 'bold', color: x.paid ? C.green : late ? C.red : C.light, flex: 0 }),
      fbox('vertical', [fx(x.n, { size: 'sm', color: '#1F2D24' }), fx(x.paid ? fmt(parseYmd(x.d), 'M/d') + ' 繳了' : late ? x.due + ' 號・還沒記' : x.due + ' 號到期', { size: 'xxs', color: late ? C.red : C.gray })], { flex: 1 }),
      fx('$' + x.a.toLocaleString(), { size: 'sm', weight: 'bold', align: 'end', flex: 0, color: x.paid ? C.gray : '#1F2D24' }),
    ], { spacing: 'md', margin: 'md' });
  });
  if (!F.list.length) body.push(fempty('近兩個月沒有固定支出紀錄'));
  else body.push(fx('金額照上個月抓，記帳時用一樣的名字就會自動打勾', { size: 'xxs', color: C.gray, margin: 'lg' }));
  return fcard({ money: true, eyebrow: 'FIXED・本月固定', title: F.left ? '還要繳 $' + F.left.toLocaleString() : '這個月都繳完了 👍', sub: '合計 $' + F.tot.toLocaleString() + '・' + F.list.filter(function (x) { return x.paid; }).length + '/' + F.list.length + ' 繳了', body: body, alt: '本月固定 還要繳 $' + F.left, button: goBtn('打開花費頁', 'rec') });
}
/* 🏙️ 存下的錢：只看已經過完的月份（薪水 − 那個月全部支出），不預估這個月、不設目標、不說差多少（融：不要壓力，2026-12-16） */
function cardSave() {
  const all = ledgerRows(), cur = logDate().slice(0, 7), out = {};
  all.forEach(function (e) { if (e.io !== '支出') return; const k = e.date.slice(0, 7); if (k < cur) out[k] = (out[k] || 0) + e.amount; });
  const ms = Object.keys(out).sort().reverse().slice(0, 6);
  const sv = function (k) { return Math.max(0, Number(priv('salary', 0)) - out[k]); };
  const tot = ms.reduce(function (a, k) { return a + sv(k); }, 0);
  const body = ms.length ? ms.map(function (k) {
    return kvRow(Number(k.slice(0, 4)) + ' 年 ' + Number(k.slice(5)) + ' 月', sv(k) ? '$' + sv(k).toLocaleString() : '—', sv(k) ? C.green : C.gray);
  }) : [fempty('過完一個月就會出現在這裡')];
  body.push(fx('只算過完的月份・這個月想花就花', { size: 'xxs', color: C.gray, margin: 'lg' }));
  return fcard({ money: true, eyebrow: 'SAVING・存下的錢', title: '近 ' + ms.length + ' 個月存下 $' + tot.toLocaleString(), sub: '薪水 − 那個月全部支出', body: body, alt: '近幾個月存下 $' + tot, button: goBtn('打開城市', 'city') });
}

/* ---------- 📈 股票 ---------- */
function stkHoldDaysB(h, buys, first) {
  const b = buys.filter(function (y) { return y.c === h.c && (y.b || '') === (h.b || '') && y.d <= logDate(); }).sort(function (a, c) { return a.d < c.d ? 1 : -1; })[0];
  const d0 = b ? b.d : first;
  return { n: d0 ? Math.round((parseYmd(logDate()) - parseYmd(d0)) / 86400000) : 0, known: !!b };
}
function cardHold() {
  const a = assetInfo(), hold = a.hold.slice().sort(function (x, y) { return y.q * (y.p || y.cost) - x.q * (x.p || x.cost); });
  if (!hold.length) return { type: 'text', text: '目前沒有持股 📭' };
  const mv = hold.reduce(function (s, h) { return s + h.q * (h.p || h.cost); }, 0), cost = hold.reduce(function (s, h) { return s + h.q * h.cost; }, 0);
  const un = hold.reduce(function (s, h) { return s + (h.p && h.cost ? h.q * (h.p - h.cost) : 0); }, 0);
  const first = [].concat(a.buys.map(function (x) { return x.d; }), a.sells.map(function (x) { return x.d; }), a.hist.length ? [a.hist[0][0]] : []).sort()[0] || '';
  const body = [fbox('horizontal', [
    fbox('vertical', [fx('帳面損益', { size: 'xs', color: C.gray }), fx(sgnM(un), { size: 'xxl', weight: 'bold', color: UPC(un) })]),
    fbox('vertical', [fx('市值', { size: 'xs', color: C.gray, align: 'end' }), fx('$' + Math.round(mv).toLocaleString(), { size: 'md', weight: 'bold', align: 'end' }), fx(cost ? (un >= 0 ? '+' : '−') + Math.abs(un / cost * 100).toFixed(1) + '%' : '', { size: 'xs', align: 'end', color: UPC(un) })]),
  ]), fsep()];
  hold.forEach(function (h) {
    const v = h.q * (h.p || h.cost), pl = h.p && h.cost ? h.q * (h.p - h.cost) : 0, pp = h.cost ? ((h.p || h.cost) / h.cost - 1) * 100 : 0, hd = stkHoldDaysB(h, a.buys, first), bad = pp <= -20;
    body.push(fbox('horizontal', [
      fbox('vertical', [fx(h.n || h.c, { size: 'sm', weight: 'bold', color: C.navy }),
        fx(h.c + '・' + h.q.toLocaleString() + (/^AU\d{4}$/.test(h.c) ? ' 台錢' : ' 股') + '・均 ' + h.cost, { size: 'xxs', color: C.gray }),
        fx('抱 ' + hd.n + (hd.known ? '' : '+') + ' 天・占 ' + (mv ? Math.round(v / mv * 100) : 0) + '%' + (bad ? '・賠超過 2 成' : ''), { size: 'xxs', color: bad ? C.red : C.gray })], { flex: 6 }),
      fbox('vertical', [fx(sgnM(pl), { size: 'sm', weight: 'bold', align: 'end', color: UPC(pl) }), fx((pp >= 0 ? '+' : '−') + Math.abs(pp).toFixed(1) + '%・' + (h.p || '—'), { size: 'xxs', align: 'end', color: UPC(pp) })], { flex: 4 }),
    ], { margin: 'md', spacing: 'sm' }));
  });
  return fcard({ eyebrow: 'HOLDINGS・我的持股', title: hold.length + ' 檔・' + sgnM(un), sub: '今年已實現 ' + sgnM(a.plYear || 0), body: body, alt: '我的持股 帳面 ' + sgnM(un), button: goBtn('打開股票頁', 'stock') });
}
/* 跟 0050 比（跟 App stkBench 同一套）：一開始的股票市值＋之後買進、賣出的錢，都換成當天的 0050 */
function benchB(a, rng) {
  const h = a.hist, b = a.b50 || {}, ks = Object.keys(b).sort();
  if (!h.length || !ks.length) return null;
  const ms = logDate().slice(0, 8) + '01';
  const r0 = rng === 'mon' ? (h.filter(function (r) { return r[0] < ms; }).pop() || h.filter(function (r) { return r[0] >= ms; })[0]) : h[0];
  if (!r0) return null;
  const d0 = r0[0], V0 = r0[3];
  const px = function (d) { let p = 0; for (let i = 0; i < ks.length && ks[i] <= d; i++) p = b[ks[i]]; return p || b[ks[0]]; };
  const hh = a.hold.filter(function (x) { return x.c === '0050' && x.p; })[0];
  const pNow = (hh && hh.p) || ((a.sq || {})['0050'] || {}).p || b[ks[ks.length - 1]], p0 = px(d0);
  if (!p0 || !pNow) return null;
  let u = V0 / p0, bo = 0, si = 0;
  a.buys.forEach(function (x) { if (x.d > d0) { u += x.amt / px(x.d); bo += x.amt; } });
  a.sells.forEach(function (x) { if (x.d > d0) { u -= x.inn / px(x.d); si += x.inn; } });
  const cap = V0 + bo, me = a.stock - V0 - bo + si, bm = u * pNow - V0 - bo + si;
  return { d0: d0, me: Math.round(me), bm: Math.round(bm), mp: cap ? me / cap * 100 : 0, bp: cap ? bm / cap * 100 : 0 };
}
function cardBench() {
  const a = assetInfo(), body = [];
  const pc = function (v) { return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) + '%'; };
  let head = '', d0 = '';
  [['mon', '這個月'], ['all', '全部']].forEach(function (r, i) {
    const B = benchB(a, r[0]);
    if (!B || B.d0 === d0) return;
    d0 = B.d0;
    const win = B.me >= B.bm;
    if (!head) head = win ? '這個月贏 0050 💪' : '這個月輸 0050';
    if (i && body.length) body.push(fsep());
    body.push(fx(r[1] + '（' + fmt(parseYmd(B.d0), 'M/d') + ' 起）', { size: 'xs', weight: 'bold', color: C.gray, margin: i ? 'md' : 'none' }));
    body.push(fbox('horizontal', [
      fbox('vertical', [fx('你的股票', { size: 'xxs', color: C.gray }), fx(sgnM(B.me), { size: 'lg', weight: 'bold', color: UPC(B.me) }), fx(pc(B.mp), { size: 'xxs', color: UPC(B.mp) })]),
      fbox('vertical', [fx('全放 0050', { size: 'xxs', color: C.gray, align: 'end' }), fx(sgnM(B.bm), { size: 'lg', weight: 'bold', align: 'end', color: UPC(B.bm) }), fx(pc(B.bp), { size: 'xxs', align: 'end', color: UPC(B.bp) })]),
    ], { margin: 'sm' }));
    body.push(fx((win ? '✅ 贏 ' : '❌ 輸 ') + '$' + Math.abs(B.me - B.bm).toLocaleString(), { size: 'sm', weight: 'bold', color: win ? '#16A34A' : C.red, margin: 'sm' }));
  });
  if (!body.length) return { type: 'text', text: '0050 的價格還沒抓到，晚點再按一次 🙏' };
  body.push(fx('🧚 同樣的錢（一開始的股票、之後買進賣出的錢）都換成當天的 0050 來比', { size: 'xxs', color: C.gray, margin: 'lg' }));
  return fcard({ eyebrow: 'VS 0050・跟大盤比', title: head || '跟 0050 比', body: body, alt: '跟 0050 比', button: goBtn('打開股票頁', 'stock') });
}
/* 🧠 操作分析（跟 App stkStats 同一套）；評語：好的綠、不好的紅 */
function cardStkStats() {
  const a = assetInfo(), S = a.sells, Bs = a.buys;
  if (!S.length) return { type: 'text', text: '還沒有賣出紀錄，賣出一次之後就會開始分析 🧠' };
  const taxR = function (c) { return /^AU\d{4}$/.test(c) ? 0 : /^00/.test(c) ? 0.001 : 0.003; };
  const info = function (x) { if (x.price) return { price: x.price, fee: x.fee, tax: x.tax, est: false }; const r = taxR(x.c), g = x.inn / (1 - 0.001425 - r); return { price: Math.round(g / x.q * 100) / 100, fee: Math.max(1, Math.floor(g * 0.001425)), tax: Math.floor(g * r), est: true }; };
  const px = function (c) { const h = a.hold.filter(function (x) { return x.c === c && x.p; })[0]; return h ? h.p : (((a.sq || {})[c] || {}).p || 0); };
  const buyBefore = function (x) { return Bs.filter(function (y) { return y.c === x.c && (y.b || '') === (x.b || '') && y.d <= x.d; }).sort(function (p, q) { return p.d < q.d ? 1 : -1; })[0]; };
  const days = function (x) { const b = buyBefore(x); return b ? Math.round((parseYmd(x.d) - parseYmd(b.d)) / 86400000) : null; };
  const avg = function (l) { return l.length ? l.reduce(function (s, v) { return s + v; }, 0) / l.length : null; };
  const w = S.filter(function (x) { return x.pl > 0; }), l = S.filter(function (x) { return x.pl <= 0; });
  const wd = avg(w.map(days).filter(function (v) { return v !== null; })), ld = avg(l.map(days).filter(function (v) { return v !== null; }));
  let fee = Bs.reduce(function (s, x) { return s + (x.fee || 0); }, 0), est = false, after = 0, base = 0, an = 0;
  S.forEach(function (x) { const i = info(x); fee += i.fee + i.tax; if (i.est) est = true; const p = px(x.c); if (p && i.price) { after += (p - i.price) * x.q; base += i.price * x.q; an++; } });
  const pl = S.reduce(function (s, x) { return s + x.pl; }, 0), afterP = base ? after / base * 100 : 0, wr = Math.round(w.length / S.length * 100);
  const obs = []; // [文字, 好?]
  obs.push(wr >= 50 ? ['勝率 ' + wr + '%，挑股票的眼光不錯', 1] : ['勝率 ' + wr + '%，賠的比賺的多，進場前多想一下', 0]);
  const big = a.hold.filter(function (x) { return x.cost && x.p && (x.p / x.cost - 1) <= -0.2; });
  if (wd !== null && big.length) obs.push(['賺的平均抱 ' + Math.round(wd) + ' 天就賣，賠的還抱著：' + big.map(function (x) { return (x.n || x.c) + ' ' + Math.round((x.p / x.cost - 1) * 100) + '%'; }).join('、'), 0]);
  else if (wd !== null && ld !== null) obs.push(ld > wd ? ['賠的平均抱 ' + Math.round(ld) + ' 天，賺的只抱 ' + Math.round(wd) + ' 天：賺一點就跑、賠的抱著', 0] : ['賠的比較快停損（' + Math.round(ld) + ' 天），賺的抱比較久，紀律很好', 1]);
  if (pl > 0 && fee / pl >= 0.25) obs.push(['手續費＋稅 $' + Math.round(fee).toLocaleString() + '，吃掉獲利的 ' + Math.round(fee / pl * 100) + '%：來回越多次扣越多', 0]);
  else if (pl > 0) obs.push(['手續費＋稅只占獲利 ' + Math.round(fee / pl * 100) + '%，交易次數控制得好', 1]);
  if (an && Math.abs(afterP) >= 2) obs.push(after > 0 ? ['賣掉的後來又漲了 ' + afterP.toFixed(1) + '%（沒賣會多 $' + Math.round(after).toLocaleString() + '），有點賣太早', 0] : ['賣掉的後來跌了 ' + Math.abs(afterP).toFixed(1) + '%，賣得漂亮', 1]);
  const B = benchB(a, 'all');
  if (B) obs.push(B.me >= B.bm ? ['這段時間操作贏 0050 $' + Math.abs(B.me - B.bm).toLocaleString(), 1] : ['這段時間輸 0050 $' + Math.abs(B.me - B.bm).toLocaleString() + '，什麼都不做放 0050 會比較多', 0]);
  const body = [
    kvRow('勝率', wr + '%（' + w.length + ' 賺 ' + l.length + ' 賠）', wr >= 50 ? '#16A34A' : C.red),
    kvRow('平均賺', '+$' + Math.round(avg(w.map(function (x) { return x.pl; })) || 0).toLocaleString()),
    kvRow('平均賠', l.length ? '−$' + Math.abs(Math.round(avg(l.map(function (x) { return x.pl; })))).toLocaleString() : '—'),
    kvRow('賺的抱幾天', wd === null ? '—' : Math.round(wd) + ' 天'),
    kvRow('賠的抱幾天', ld === null ? '—' : Math.round(ld) + ' 天'),
    kvRow('手續費＋稅' + (est ? '（約）' : ''), '−$' + Math.round(fee).toLocaleString(), C.amber),
    fsep(),
    fx('🧚 靈兒評語', { size: 'xs', weight: 'bold', color: C.gray, margin: 'md' }),
  ].concat(obs.slice(0, 4).map(function (o) {
    return fbox('horizontal', [fx(o[1] ? '👍' : '⚠️', { size: 'sm', flex: 0 }), fx(o[0], { size: 'sm', color: o[1] ? '#16A34A' : C.red, flex: 1 })], { spacing: 'sm', margin: 'sm' });
  }));
  return fcard({ eyebrow: 'ANALYSIS・操作分析', title: '賣出 ' + S.length + ' 次・' + sgnM(pl), sub: '綠＝做得好・紅＝要注意', body: body, alt: '操作分析 勝率 ' + wr + '%', button: goBtn('打開股票頁', 'stock') });
}
function cardTrades() {
  const a = assetInfo();
  const tl = a.buys.map(function (x) { return { t: 'b', x: x }; }).concat(a.sells.map(function (x) { return { t: 's', x: x }; }))
    .sort(function (p, q) { return p.x.d < q.x.d ? 1 : p.x.d > q.x.d ? -1 : (p.t === 's' ? -1 : 1); });
  if (!tl.length) return { type: 'text', text: '還沒有買賣紀錄 🧾' };
  const body = tl.slice(0, 10).map(function (o) {
    const x = o.x, buy = o.t === 'b';
    return fbox('horizontal', [
      fx(fmt(parseYmd(x.d), 'M/d'), { size: 'xs', color: C.gray, flex: 2 }),
      fpill(buy ? '買' : '賣', buy ? C.red : '#16A34A', buy ? '#FEE2E2' : '#DCFCE7'),
      fbox('vertical', [fx(x.n || x.c, { size: 'sm', color: C.navy }), fx((buy ? '' : x.q.toLocaleString() + (/^AU\d{4}$/.test(x.c) ? ' 台錢 ' : ' 股 ')) + (x.price ? '@' + x.price : '') + (x.why ? '・💭 ' + x.why : ''), { size: 'xxs', color: C.gray })], { flex: 6 }),
      fx(buy ? x.q.toLocaleString() + (/^AU\d{4}$/.test(x.c) ? ' 台錢' : ' 股') : sgnM(x.pl), { size: 'sm', weight: 'bold', align: 'end', color: buy ? '#1F2D24' : UPC(x.pl), flex: 4 }),
    ], { spacing: 'sm', margin: 'md' });
  });
  if (tl.length > 10) body.push(fx('…還有 ' + (tl.length - 10) + ' 筆，到股票頁看全部', { size: 'xs', color: C.gray, margin: 'md' }));
  return fcard({ eyebrow: 'TRADES・最近交易', title: '最近 ' + Math.min(10, tl.length) + ' 筆', sub: '賣出的金額＝這筆賺賠', body: body, alt: '最近交易', button: goBtn('打開股票頁', 'stock') });
}
function cardStockToday() { return stockCard() || { type: 'text', text: '目前沒有持股，或還沒抓到股價 📭' }; }

/* ---------- 💼 工作 ---------- */
/* 事項最後一次動：備註裡最新的「M/D …」，沒有就用建立日 */
function taskLastDay(tk, created) {
  let last = '';
  String(tk.notes || '').split('\n').forEach(function (line) { const m = /^(\d{1,2})\/(\d{1,2})\s/.exec(line.trim()); if (m) { const k = mdYmd(+m[1], +m[2]); if (k > last) last = k; } });
  if (!last && created) last = anyYmd(created) || '';
  return last ? wdSince(last) : 0;
}
/* 只算工作日：從 last 隔天算到今天（國定假日、補班照台灣行事曆）。融：週五傳的到週一＝1 天 */
function wdSince(last) {
  const t = today();
  let d = parseYmd(last), n = 0, g = 0;
  if (!d) return 0;
  while (ymd(d) < ymd(t) && g < 400) { d = addDays(d, 1); g++; if (isWorkday(d)) n++; }
  return n;
}
function taskCardB(mine) {
  const created = {};
  TS.rows().forEach(function (r) { if (r[0]) created[String(r[0])] = r[6]; });
  const key = ymd(today());
  const list = listOpenTasks().filter(function (tk) { return mine ? tk.ball !== '對方' : tk.ball === '對方'; }).map(function (tk) {
    const red = /^\s*🔴/.test(tk.title), d = taskLastDay(tk, created[tk.id]), due = taskDue(tk);
    const lv = red || (due && due < key) ? 2 : mine ? (d >= 7 ? 2 : d >= 4 ? 1 : 0) : (d >= 10 ? 2 : d >= 5 ? 1 : 0);
    return { tk: tk, red: red, d: d, due: due, lv: lv };
  }).sort(function (a, b) { return b.lv - a.lv || b.d - a.d; });
  const tone = [C.light, C.amber, C.red];
  const n2 = list.filter(function (x) { return x.lv === 2; }).length, n1 = list.filter(function (x) { return x.lv === 1; }).length;
  const body = [fbox('horizontal', [
    fbox('vertical', [fx(String(list.length), { size: 'xxl', weight: 'bold', color: C.navy, align: 'center' }), fx('全部', { size: 'xxs', color: C.gray, align: 'center' })]),
    fbox('vertical', [fx(String(n2), { size: 'xxl', weight: 'bold', color: C.red, align: 'center' }), fx(mine ? '急件・拖太久' : '等太久', { size: 'xxs', color: C.gray, align: 'center' })]),
    fbox('vertical', [fx(String(n1), { size: 'xxl', weight: 'bold', color: C.amber, align: 'center' }), fx('快拖了', { size: 'xxs', color: C.gray, align: 'center' })]),
  ]), fsep()];
  list.slice(0, 12).forEach(function (x) {
    const cu = titleCustomer(x.tk.title);
    body.push(fbox('horizontal', [
      fbox('vertical', [], { width: '4px', backgroundColor: tone[x.lv], cornerRadius: '2px', flex: 0 }),
      fbox('vertical', [fx((x.red ? '🔴 ' : '') + shortTitle(x.tk.title), { size: 'sm', color: C.navy }), fx([cu, x.tk.mach].filter(String).join('・') || ' ', { size: 'xxs', color: C.gray })], { flex: 1 }),
      fx(mine ? (x.d ? x.d + ' 天沒動' : '今天') : '等 ' + x.d + ' 天', { size: 'xs', color: x.lv ? tone[x.lv] : C.gray, align: 'end', flex: 0, weight: x.lv ? 'bold' : 'regular' }),
    ], { spacing: 'md', margin: 'md' }));
  });
  if (list.length > 12) body.push(fx('…還有 ' + (list.length - 12) + ' 件', { size: 'xs', color: C.gray, margin: 'md' }));
  if (!list.length) body.push(fempty(mine ? '沒有換你處理的事 🎉' : '沒有在等別人的事'));
  return fcard({ eyebrow: mine ? 'MY TURN・換我處理' : 'WAITING・等待中', title: (mine ? '換我處理 ' : '等待中 ') + list.length + ' 件',
    sub: mine ? '放 4 天變黃、7 天變紅' : '等 5 天變黃、10 天變紅（催問信在 App）', body: body, alt: (mine ? '換我處理 ' : '等待中 ') + list.length + ' 件', button: goBtn('打開工作頁', 'work') });
}
function cardMine() { return taskCardB(true); }
function cardWaiting() { return taskCardB(false); }
/* ✅ 本週結案：待辦履歷 E＝已完成、F＝完成時間在這週一～今天 */
function cardWeekDone() {
  const t = today(), mon = mondayOf(t), m0 = ymd(mon), k = ymd(t), p0 = ymd(addDays(mon, -7)), p1 = ymd(addDays(mon, -1));
  const per = [0, 0, 0, 0, 0, 0, 0], cust = {}, done = [];
  let last = 0, newN = 0;
  TS.rows().forEach(function (r) {
    if (!r[0] || !r[2]) return;
    const c = anyYmd(r[6]); if (c && c >= m0 && c <= k) newN++;
    if (!/完成/.test(String(r[4] || ''))) return;
    const d = anyYmd(r[5]);
    if (!d) return;
    if (d >= p0 && d <= p1) last++;
    if (d < m0 || d > k) return;
    per[Math.round((parseYmd(d) - mon) / 86400000)]++;
    const cu = titleCustomer(String(r[2])) || '其他'; cust[cu] = (cust[cu] || 0) + 1;
    done.push({ d: d, t: shortTitle(String(r[2])), c: cu });
  });
  const body = [
    vbars(per, ['一', '二', '三', '四', '五', '六', '日'], C.green, (dow(t) + 6) % 7, function (v) { return v; }),
    fsep(),
    kvRow('這週結案', done.length + ' 件', C.green, { margin: 'md' }),
    kvRow('上週結案', last + ' 件'),
    kvRow('這週新增', newN + ' 件'),
  ];
  const cs = Object.keys(cust).sort(function (a, b) { return cust[b] - cust[a]; });
  if (cs.length) body.push(fx('客戶：' + cs.map(function (c) { return c + ' ' + cust[c]; }).join('・'), { size: 'xs', color: C.gray, margin: 'md' }));
  if (done.length) {
    body.push(fsep());
    done.sort(function (a, b) { return a.d < b.d ? 1 : -1; }).slice(0, 8).forEach(function (x) {
      body.push(fbox('horizontal', [fx('✓', { size: 'sm', color: C.green, flex: 0 }), fx(x.t, { size: 'sm', color: C.navy, flex: 1 }), fx(x.c + ' ' + fmt(parseYmd(x.d), 'M/d'), { size: 'xxs', color: C.gray, align: 'end', flex: 0 })], { spacing: 'sm', margin: 'sm' }));
    });
  } else body.push(fempty('這週還沒有結案'));
  body.push(fx(done.length > last ? '🧚 比上週多結了 ' + (done.length - last) + ' 件，讚 👏' : done.length && done.length === last ? '🧚 跟上週一樣穩' : '🧚 慢慢來，一件一件收', { size: 'xs', color: done.length >= last ? C.green : C.gray, margin: 'md' }));
  return fcard({ eyebrow: 'DONE・本週結案', title: '結案 ' + done.length + ' 件', sub: md(mon) + '～' + md(addDays(mon, 6)), body: body, alt: '本週結案 ' + done.length + ' 件', button: goBtn('打開工作頁', 'work') });
}

/* ---------- 圖文選單 v2：花費｜股票｜工作（圖片在 GitHub Pages 的 line-menu/，不用再貼「選單圖片.gs」）----------
 * 改了選單（格子或圖片）就把 MENU_VER +1：後台下次跑 5 分鐘排程或 ?api=upd 時會自己重設（menuEnsure） */
const MENU_VER = '3';
function menuEnsure() {
  if (prop('MENU_VER') === MENU_VER) return;
  const ps = PropertiesService.getScriptProperties(), tryKey = 'MENU_TRY_' + MENU_VER + '_' + logDate();
  if (Number(ps.getProperty(tryKey) || 0) >= 3) return; // 一天最多試 3 次
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    if (prop('MENU_VER') === MENU_VER) return;
    ps.setProperty(tryKey, String(Number(ps.getProperty(tryKey) || 0) + 1));
    setupRichMenu();
    ps.setProperty('MENU_VER', MENU_VER);
  } catch (e) { console.warn('選單更新失敗：' + e); } finally { lock.releaseLock(); }
}
function setupRichMenu() {
  const api = function (method, path, body) {
    const res = UrlFetchApp.fetch('https://api.line.me' + path, {
      method: method, contentType: 'application/json', headers: { Authorization: 'Bearer ' + prop('LINE_TOKEN') },
      payload: body ? JSON.stringify(body) : undefined, muteHttpExceptions: true,
    });
    if (res.getResponseCode() >= 300 && method !== 'delete') throw new Error(path + ' → ' + res.getResponseCode() + ' ' + res.getContentText());
    return res.getContentText() ? JSON.parse(res.getContentText()) : {};
  };
  const base = (CONFIG.APP_URL || 'https://chenshing0923-eng.github.io/work-app/') + 'line-menu/';
  const imgs = {};
  ['money', 'stock', 'work'].forEach(function (k) { // 先把三張圖都抓到，才動舊選單
    const r = UrlFetchApp.fetch(base + k + '.jpg?v=' + MENU_VER, { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error('抓不到選單圖片 ' + k + '.jpg（' + r.getResponseCode() + '）');
    imgs[k] = r.getBlob().getBytes();
  });
  // 清掉舊的
  ['today', 'work', 'money', 'stock'].forEach(function (a) { api('delete', '/v2/bot/richmenu/alias/' + a); });
  (api('get', '/v2/bot/richmenu/list').richmenus || []).forEach(function (m) { api('delete', '/v2/bot/richmenu/' + m.richMenuId); });

  // 2500×1686：上面一排分頁（高 250），下面 2 排 × 3 格。版面要和 line-menu/*.jpg 一致
  const W = 2500, H = 1686, TAB = 250, ORDER = ['money', 'stock', 'work'];
  const tabs = ORDER.map(function (a, i) {
    const x = Math.round(i * W / 3);
    return { bounds: { x: x, y: 0, width: Math.round((i + 1) * W / 3) - x, height: TAB }, action: { type: 'richmenuswitch', richMenuAliasId: a, data: 'tab=' + a } };
  });
  const grid = function (acts) {
    const bh = Math.floor((H - TAB) / 2);
    return acts.map(function (a, i) {
      const c = i % 3, r = Math.floor(i / 3), x0 = Math.round(c * W / 3), y0 = TAB + r * bh;
      return { bounds: { x: x0, y: y0, width: Math.round((c + 1) * W / 3) - x0, height: (r ? H : TAB + bh) - y0 }, action: a };
    });
  };
  const msg = function (t) { return { type: 'message', text: t }; };
  const menus = {
    money: { name: '花費', chatBarText: '📊 花費', acts: [msg('本月還能花'), msg('今天花費'), msg('近 7 天'), msg('花在哪'), msg('本月固定'), msg('存款進度')] },
    stock: { name: '股票', chatBarText: '📈 股票', acts: [msg('今天漲跌'), msg('我的持股'), msg('跟 0050 比'), msg('操作分析'), msg('最近交易'), { type: 'uri', uri: appUrl('stock') }] },
    work: { name: '工作', chatBarText: '💼 工作', acts: [msg('換我處理'), msg('等待中'), msg('今天行程'), msg('本週結案'), msg('機台狀況'), { type: 'uri', uri: appUrl('work') }] },
  };
  const ids = {};
  ORDER.forEach(function (k) {
    const m = menus[k];
    const id = api('post', '/v2/bot/richmenu', { size: { width: W, height: H }, selected: false, name: m.name, chatBarText: m.chatBarText, areas: tabs.concat(grid(m.acts)) }).richMenuId;
    const up = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/richmenu/' + id + '/content', {
      method: 'post', contentType: 'image/jpeg', headers: { Authorization: 'Bearer ' + prop('LINE_TOKEN') }, payload: imgs[k], muteHttpExceptions: true,
    });
    if (up.getResponseCode() !== 200) throw new Error('上傳選單圖片失敗：' + up.getContentText());
    api('post', '/v2/bot/richmenu/alias', { richMenuAliasId: k, richMenuId: id });
    ids[k] = id;
  });
  api('post', '/v2/bot/user/all/richmenu/' + ids.money);
  console.log('圖文選單完成 ✅ 花費／股票／工作 三頁');
}

/* ============================== 推播：08:00 早安卡、23:30 晚安卡、週四週末好去處 ============================== */
function placesGeo() { return Object.assign({ '台中': [24.1477, 120.6736] }, priv('geo', {})); } // 天氣用的座標（客戶的在「私人設定」geo）

/* ---------- 天氣（open-meteo，免費免金鑰） ---------- */
const WX = { 0: ['☀️', '晴'], 1: ['🌤', '晴時多雲'], 2: ['⛅', '多雲'], 3: ['☁️', '陰'], 45: ['🌫', '霧'], 48: ['🌫', '霧'], 51: ['🌦', '毛毛雨'], 53: ['🌦', '毛毛雨'], 55: ['🌧', '小雨'],
  61: ['🌧', '小雨'], 63: ['🌧', '中雨'], 65: ['🌧', '大雨'], 80: ['🌦', '陣雨'], 81: ['🌧', '陣雨'], 82: ['⛈', '大陣雨'], 95: ['⛈', '雷雨'], 96: ['⛈', '雷雨'], 99: ['⛈', '雷雨'] };

function weatherFor(names, dayOffset) {
  const reqs = names.map(function (n) {
    const p = placesGeo()[n];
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
  ['We are still waiting for the spare part.', '我們還在等備品。', 'still waiting = 還在等，催貨萬用', '催原廠補件'],
  ['Please find attached the service report.', '附件是服務報告。', 'Please find attached = 附件請查收', '寄報告給客戶、主管'],
  ['The issue has been resolved.', '問題已經解決了。', 'resolved = 解決（比 fixed 正式）', '回報維修結果'],
  ['Could you check the root cause?', '可以幫忙查根本原因嗎？', 'root cause = 根本原因', '請原廠分析故障'],
  ['The machine is down.', '機台停機了。', 'down = 當機／停機', '緊急通報'],
  ['We need your support on site.', '我們需要你到現場支援。', 'on site = 在現場', '請原廠工程師來台'],
  ['Please expedite the shipment.', '請加快出貨。', 'expedite = 加速處理，催貨必備', '客戶在催的時候'],
  ['Let me double-check and get back to you.', '我再確認一下回覆你。', 'get back to you = 之後回覆你', '不確定答案時先回'],
  ['Could you share the latest software version?', '可以提供最新軟體版本嗎？', 'latest = 最新的', '問原廠軟體更新'],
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

/* 📌 今天到期的固定支出（到期日在「私人設定」fix_due，沒寫的算 1 號）：近 2 個月有的項目、這個月還沒記 → 早上提醒 */
/* 停掉的固定支出：「私人設定」fix_off {名稱:'YYYY-MM'}＝從那個月起，之前的紀錄不再帶進來；之後又記了一筆就自動恢復（跟 App fixOff 一樣） */
function fixOff(k, m, ym) { const o = priv('fix_off', {})[k]; return !!o && ym >= o && m < o; }
function fixName(e) { return e.item === '停車' ? '停車月租' : e.item === '訂閱' ? 'Claude 訂閱' : e.item; }
function fixDueToday() {
  try {
    const t = ymd(today()), ym = t.slice(0, 7), dd = Number(t.slice(8));
    const p1 = ymd(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 2, 1)).slice(0, 7), p2 = ymd(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 3, 1)).slice(0, 7);
    const fx0 = ledgerRows().filter(function (e) { return e.io !== '收入' && isFixedSpend(e); });
    const exp = {}, paid = {};
    fx0.filter(function (e) { const m = e.date.slice(0, 7); return m === p1 || m === p2; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (e) { const k = fixName(e); if (!fixOff(k, e.date.slice(0, 7), ym)) exp[k] = e.amount; });
    fx0.filter(function (e) { return e.date.slice(0, 7) === ym; }).forEach(function (e) { paid[fixName(e)] = 1; });
    return Object.keys(exp).filter(function (k) { return !paid[k] && (priv('fix_due', {})[k] || 1) === dd; }).map(function (k) { return k + ' $' + exp[k].toLocaleString(); });
  } catch (e) { return []; }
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
  // 事項清單昨晚的晚安卡已經列過（融習慣睡前看明天），早上只留一行數字，點了開總覽
  try {
    const k = ymd(t), open = listOpenTasks();
    const nd = open.filter(function (tk) { return taskDue(tk) === k; }).length, nu = open.filter(function (tk) { return /^\s*🔴/.test(tk.title); }).length;
    rows.push(fsep());
    const line = fx((nd || nu ? '📋 今天排了 ' + nd + ' 件' + (nu ? '・🔴 急件 ' + nu + ' 件' : '') : '📋 今天沒有排事項') + '　打開總覽 ›', { size: 'xs', color: C.navy, weight: 'bold', margin: 'md' });
    line.action = { type: 'uri', label: '打開總覽', uri: appUrl() };
    rows.push(line);
  } catch (e) { /* ignore */ }
  const due = fixDueToday();
  if (due.length) { rows.push(fsep()); rows.push(fx('📌 今天要繳：' + due.join('、'), { size: 'sm', weight: 'bold', color: '#B45309', wrap: true, margin: 'md' })); }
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

function morningBrief() { guard('08:00 早安播報', function () {
  if (isWorkday(today())) { pushMessages([morningCard()]); return; }
  const due = fixDueToday(); // 放假日只在固定支出到期那天傳一句
  if (due.length) pushMessages([{ type: 'text', text: '📌 今天要繳：' + due.join('、') + '\n繳完記一筆就會打勾' }]);
}); }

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

/* ---------- 23:30 晚安卡：今天收尾（該記的有沒有記）＋台灣要聞 ---------- */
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
    const act = !!workActiveDays()[key];
    rows.push(check(act, '今天的事項', act ? '今天有新增或更新進度' : '今天還沒有新增或更新事項', appUrl('today'), C.navy));
  }
  const m = moneyData(key);
  rows.push(check(m.recorded, '記帳', m.recorded ? (m.zero ? '今天沒花錢 👍' : '今天 $' + m.dayOut.toLocaleString() + '・🔥 ' + m.streak + ' 天') : (m.streak ? '還沒記，別斷了 ' + m.streak + ' 天' : '今天還沒記'), quickUrl(), C.green));
  try { // 💵 每晚花費小結（融要 23:30 跟晚安卡一起收）：只講數字，不顯示薪水、不警告
    const B = budgetB();
    rows.push(fx('💵 本月還能花 ' + (B.left < 0 ? '−' : '') + '$' + Math.abs(B.left).toLocaleString() + '・每天 $' + Math.max(0, B.day).toLocaleString() + '（剩 ' + B.dl + ' 天）', { size: 'xs', color: '#475569', margin: 'md', wrap: true }));
  } catch (e) { console.warn('晚安卡花費：' + e); }
  const ml = mealsOf(m);
  rows.push(fx('🍽️ ' + ['早餐', '午餐', '晚餐'].map(function (k) { return k + (ml.got[k] ? ' ✓' : ' ○'); }).join('　') + (ml.other ? '　其他 ' + ml.other + ' 筆' : ''), { size: 'xs', color: '#475569', margin: 'md', wrap: true }));
  if (ml.miss.length >= 2) rows.push(fx('有吃的話，按下面的按鈕補記；買了東西忘記記，直接打「宵夜 80」', { size: 'xxs', color: C.amber, margin: 'sm', wrap: true }));
  const miss = morningMissing();
  if (miss) rows.push(fx('💼 之前的上班日：' + miss + '（那天沒事可以不理）', { size: 'xxs', color: C.amber, margin: 'md', wrap: true }));
  rows.push(fsep());
  rows.push(fx('💌 ' + careLine(), { size: 'xs', color: '#475569', margin: 'md' }));
  const bubbles = [bubble('#312E81', 'GOOD EVENING', md(t) + ' 收尾', '', rows, '#C7D2FE')];
  try { bubbles.unshift(tomorrowBubble()); } catch (e) { console.warn('明天卡：' + e); }
  const nb = newsBubble();
  if (nb) bubbles.push(nb);
  const msg = { type: 'flex', altText: '🌙 ' + md(t) + ' 晚安：明天要做的事＋今天收尾', contents: { type: 'carousel', contents: bubbles } };
  const qi = [];
  ml.miss.forEach(function (k) { ml.amt(k).forEach(function (a) { qi.push([k + ' $' + a, 'mq|' + k + '|' + a + '|' + key, '補記 ' + k + ' $' + a]); }); });
  if (qi.length) { qi.push(['今天就這樣 ✓', 'mq|ok', '今天就這樣']); msg.quickReply = qr(qi); }
  return msg;
}
/* 🍽️ 今天三餐記了哪些（早餐、晚餐沒記才問；午餐常常沒吃，不問）＋常吃的金額（近 45 天中位數、偏高一點的） */
function mealsOf(m) {
  const got = {}; let other = 0;
  (m.list || []).forEach(function (e) { if (e.io === '收入') return; if (/^(早餐|午餐|晚餐)$/.test(e.item)) got[e.item] = 1; else other++; });
  const miss = ['早餐', '晚餐'].filter(function (k) { return !got[k]; });
  const since = ymd(addDays(new Date(), -45));
  const amt = function (k) {
    const v = (m.rows || []).filter(function (r) { return r[3] === k && r[0] >= since && !r[1]; }).map(function (r) { return r[4]; }).sort(function (a, b) { return a - b; });
    if (!v.length) return k === '早餐' ? [65, 100] : [120, 150];
    const q = function (p) { return Math.round(v[Math.min(v.length - 1, Math.floor(v.length * p))] / 5) * 5; };
    const a = q(0.5), b = q(0.8); return b > a ? [a, b] : [a];
  };
  return { got: got, other: other, miss: miss, amt: amt };
}

/* 🗓️ 明天要做的事（晚安卡第一張）：急件、明天排的、換我、等太久（催問信在 App）、還沒處理的新信 */
function tomorrowBubble() {
  const t = today();
  let nx = addDays(t, 1); for (let i = 0; i < 7 && !isWorkday(nx); i++) nx = addDays(nx, 1);
  const k = ymd(nx), open = listOpenTasks(), seen = {};
  const take = function (f) { return open.filter(function (tk) { if (seen[tk.id] || !f(tk)) return false; seen[tk.id] = 1; return true; }); };
  const urg = take(function (tk) { return /^\s*🔴/.test(tk.title); });
  const due = take(function (tk) { const d = taskDue(tk); return d && d <= k; });
  const mail = take(function (tk) { return tk.notes.indexOf('📧') >= 0 && tk.ball !== '對方' && !/(^|\n)\d{1,2}\/\d{1,2}\s*(進度|處理)/.test(tk.notes); });
  const me = take(function (tk) { return tk.ball === '我'; });
  let waits = []; try { waits = waitingTooLong(5); } catch (e) { /* ignore */ }
  let back = []; try { back = listParked().filter(function (tk) { const d = taskDue(tk); return d && d <= k; }); } catch (e) { /* ignore */ }
  let matc = []; try { matc = listMat().filter(function (tk) { return taskDue(tk) <= k; }); } catch (e) { /* ignore */ }
  const rows = [];
  const wx = (function () { try { const off = Math.round((nx - t) / 86400000); return off <= 2 ? weatherFor(['台中'], off)[0] : null; } catch (e) { return null; } })();
  if (wx) rows.push(fx(wx.icon + ' ' + wx.lo + '–' + wx.hi + '°・降雨 ' + wx.rain + '%' + (wx.rain >= 50 ? '・帶傘' : ''), { size: 'xs', color: C.gray }));
  const sec = function (label, color, list, max) {
    if (!list.length) return;
    rows.push(fbox('horizontal', [fx(label, { size: 'xs', weight: 'bold', color: color }), fx(String(list.length), { size: 'xs', color: color, align: 'end', flex: 0 })], { margin: 'lg' }));
    list.slice(0, max).forEach(function (tk) { rows.push(fx('・' + String(tk.title || '').replace(/^\s*🔴\s*/, '') + (tk.mach ? '　' + tk.mach : ''), { size: 'xs', color: C.navy, margin: 'xs', wrap: true })); });
    if (list.length > max) rows.push(fx('　…還有 ' + (list.length - max) + ' 件', { size: 'xxs', color: C.gray }));
  };
  sec('🔴 急件', C.red, urg, 4);
  sec('📅 ' + md(nx).replace(/\(.\)/, '') + ' 排的', C.cyan, due, 5);
  sec('📬 信件還沒處理', '#0E7490', mail, 3);
  sec('▶ 換我處理', C.navy, me, 3);
  sec('📦 料該到了，回來看', '#B5652B', matc, 4);
  if (waits.length) {
    rows.push(fbox('horizontal', [fx('⏳ 等太久，催問信寫好了', { size: 'xs', weight: 'bold', color: C.amber }), fx(String(waits.length), { size: 'xs', color: C.amber, align: 'end', flex: 0 })], { margin: 'lg' }));
    waits.slice(0, 3).forEach(function (w) { rows.push(fx('・' + w.title.replace(/^\s*🔴\s*/, '') + '（' + w.days + ' 天）', { size: 'xs', color: C.navy, margin: 'xs' })); });
  }
  if (back.length) {
    rows.push(fbox('horizontal', [fx('💤 擱置到期：問一下還是結案？', { size: 'xs', weight: 'bold', color: '#6D28D9' }), fx(String(back.length), { size: 'xs', color: '#6D28D9', align: 'end', flex: 0 })], { margin: 'lg' }));
    back.slice(0, 3).forEach(function (tk) { rows.push(fx('・' + String(tk.title || '').replace(/^\s*🔴\s*/, ''), { size: 'xs', color: C.navy, margin: 'xs' })); });
  }
  // 🧾 報帳前（每月 12 號起）：油資發票還差多少、代墊多少，一起報
  try {
    const dd = t.getDate(), f = fuelSummary().filter(function (x) { return x.now; })[0];
    if (f && dd >= 12 && dd <= 25 && (f.short > 0 || f.adv > 0)) {
      rows.push(fbox('horizontal', [fx('🧾 報帳前' + (dd >= 20 ? '（這週要報）' : ''), { size: 'xs', weight: 'bold', color: '#B45309' })], { margin: 'lg' }));
      if (f.short > 0) rows.push(fx('・油資可報 $' + f.can.toLocaleString() + '，發票只有 $' + f.inv.toLocaleString() + '，還差 $' + f.short.toLocaleString() + ' 的加油發票', { size: 'xs', color: C.navy, margin: 'xs' }));
      if (f.adv > 0) rows.push(fx('・代墊 $' + f.adv.toLocaleString() + ' 記得一起報', { size: 'xs', color: C.navy, margin: 'xs' }));
    }
  } catch (e) { /* ignore */ }
  // 📝 週五：週報已經整理好（App 打開直接是週報）
  const isFri = t.getDay() === 5;
  if (rows.length <= 1) rows.push(fx('明天沒有排事項，也沒有該追的 👍', { size: 'sm', color: C.green, margin: 'lg' }));
  const b = bubble('#0F766E', 'TOMORROW', (ymd(nx) === ymd(addDays(t, 1)) ? '明天 ' : '下個上班日 ') + md(nx), '先看一眼，安心睡 🌙', rows, '#99F6E4');
  b.size = 'mega';
  const btns = [{ type: 'button', style: 'primary', height: 'sm', color: '#0F766E', action: { type: 'uri', label: '打開「待你按」', uri: appUrl() } }];
  if (isFri && priv('links', {}).wr) btns.push({ type: 'button', style: 'secondary', height: 'sm', margin: 'sm', action: { type: 'uri', label: '📝 週五了：到 Claude 改週報', uri: priv('links', {}).wr } });
  b.footer = fbox('vertical', btns, { paddingAll: '10px' });
  return b;
}

function eveningBrief() { guard('23:30 晚安卡', function () { pushMessages([eveningCard()]); }); }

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

/* 標成「等對方」、超過 days 天沒有新進度的事項（附上可以找誰：那台機台品牌的原廠聯絡人） */
function waitingTooLong(days) {
  const t = today(), out = [];
  let machines = [], contacts = [];
  try { machines = machineRows(); } catch (e) { /* ignore */ }
  try { contacts = contactRows(); } catch (e) { /* ignore */ }
  listOpenTasks().forEach(function (tk) {
    if (tk.ball !== '對方') return;
    let last = '';
    String(tk.notes || '').split('\n').forEach(function (line) { const m = /^(\d{1,2})\/(\d{1,2})\s/.exec(line.trim()); if (m) { const k = mdYmd(+m[1], +m[2]); if (k > last) last = k; } });
    if (!last) return;
    const d = wdSince(last);
    if (d < days) return;
    const m = machines.filter(function (x) { return machineLabel(x) === tk.mach; })[0], brand = m ? String(m[1] || '').toUpperCase() : '';
    const who = brand ? contacts.filter(function (c) { return c.src === 'c' && String(c.brand || '').toUpperCase() === brand && /原廠/.test(c.kind + c.org); }).slice(0, 2).map(function (c) { return c.name + (c.mail ? ' ' + c.mail : c.tel ? ' ' + c.tel : ''); }).join('、') : '';
    out.push({ title: tk.title, days: d, last: last, who: who });
  });
  return out.sort(function (a, b) { return b.days - a.days; });
}
/* LINE「履歷 SN0001」：那台機台全部的工作紀錄（新的在上） */
function machineHistory(q) {
  q = String(q || '').trim();
  if (!q) return '要打機台，例如「履歷 SN0001」「履歷 機型 編號」';
  const words = q.toUpperCase().split(/\s+/).filter(String);
  const rows = logRows().filter(function (r) { const t = String(r[2] || '').toUpperCase(); return r[2] && words.every(function (w) { return t.indexOf(w) >= 0; }); }).reverse();
  if (!rows.length) return '🗂️ 找不到「' + q + '」的工作紀錄（機台編號要跟紀錄裡寫的一樣，例如 SN0001、#9）';
  const parts = rows.filter(function (r) { return String(r[4] || '').trim(); }).length;
  return '🗂️ ' + q + ' 的履歷（' + rows.length + ' 筆' + (parts ? '・換過零件 ' + parts + ' 次' : '') + '）\n\n' + rows.slice(0, 25).map(function (r) {
    return fmt(parseYmd(cellYmd(r[0])), 'yyyy/M/d') + (r[1] ? ' [' + r[1] + ']' : '') + (r[7] ? '・' + r[7] : '') + '\n' + r[2] + (r[4] ? '\n　🔩 ' + r[4] : '') + (r[5] && r[5] !== '完成' ? '\n　（' + r[5] + (r[6] ? '：' + r[6] : '') + '）' : '');
  }).join('\n\n') + (rows.length > 25 ? '\n\n…還有 ' + (rows.length - 25) + ' 筆比較舊的' : '');
}
/* 早安卡天氣：台中＋今天油資表上要去的地方 */
function todayPlaces() {
  const out = ['台中'];
  try {
    const loc = fuelRow(today(), fuelPeriods());
    const c = loc ? guessCustomer(String(loc.sheet.getRange(loc.row, 2).getValue())) : '';
    if (c && placesGeo()[c]) out.push(c);
  } catch (e) { /* ignore */ }
  return out;
}

/* 那天有沒有「做工作」：新增事項、更新進度、結案、或工作紀錄有寫，任一個就算（融不用另外寫每天做了什麼） */
function workActiveDays() {
  const days = {};
  try { logRows().forEach(function (r) { if (r[2]) days[cellYmd(r[0])] = true; }); } catch (e) { /* ignore */ }
  try {
    const sh = taskSheet(), n = sh.getLastRow();
    if (n > 1) sh.getRange(2, 6, n - 1, 3).getValues().forEach(function (r) {
      [r[0], r[1]].forEach(function (v) { const k = anyYmd(v); if (k) days[k] = true; });
      String(r[2] || '').split('\n').forEach(function (line) {
        const m = /^\s*(\d{1,2})\/(\d{1,2})\s/.exec(line);
        if (m) days[mdYmd(+m[1], +m[2])] = true;
      });
    });
  } catch (e) { /* ignore */ }
  return days;
}
/* 早報裡順便提：最近有沒有漏記（上班日卻沒有工作紀錄、或油資目的地空白） */
function morningMissing() {
  try {
    const t = today();
    const periods = fuelPeriods();
    const logged = workActiveDays();
    const miss = [];
    for (let i = CONFIG.FUEL_LOOKBACK_DAYS; i >= 1; i--) {
      const d = addDays(t, -i);
      if (!isWorkday(d)) continue;
      const loc = fuelRow(d, periods);
      const noFuel = loc && !String(loc.sheet.getRange(loc.row, 2).getValue()).trim();
      const nl = !logged[ymd(d)];
      if (noFuel || nl) miss.push(fmt(d, 'M/d') + (nl && noFuel ? ' 沒有事項動態＋油資目的地空白' : nl ? ' 沒有事項動態' : ' 油資目的地空白'));
    }
    // 只看上班日的「工作紀錄」和「油資表目的地」，跟三餐、記帳無關
    return !miss.length ? '' : miss.length <= 3 ? miss.join('、') + ' 沒填' : '有 ' + miss.length + ' 個上班日沒有事項動態／油資沒填（最近 ' + miss[miss.length - 1] + '）';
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
  at('eveningBrief', 23, 30); // 晚安卡（融 23:30 以後睡）
  at('fuelViewRefresh', 0, 15);
  at('assetDaily', 15, 40);   // 興櫃、櫃買黃金 15:00 才收，等全部收盤後抓股價＋記一筆資產
  at('assetSnap', 23, 50);    // 每天最後再記一次（今天的記帳也算進去）
  retry(function () { ScriptApp.newTrigger('dashSnapTick').timeBased().everyMinutes(5).create(); }); // App 快照：有寫入才重算
  PropertiesService.getScriptProperties().setProperty('SNAP_TRIG', '3');
  PropertiesService.getScriptProperties().setProperty('EVE_AT', '2330');
  retry(function () { ScriptApp.newTrigger('onFuelViewEdit').forSpreadsheet(CONFIG.FUEL_SHEET_ID).onEdit().create(); });
  retry(function () { ScriptApp.newTrigger('fuelViewRefresh').forSpreadsheet(CONFIG.FUEL_SHEET_ID).onOpen().create(); });
  cleanupProps();
  dashSnapRefresh();
  console.log('✅ 排程設定完成，舊的設定也清乾淨了');
}

/* 診斷：App 資料快照多久前算的、背景排程在不在 */
function snapDiag() {
  try {
    const c = CacheService.getScriptCache(), at = Number(c.get('dsnap_at') || 0), w = c.get('dsnap_w') || '', bw = c.get('dsnap_bw');
    const tk = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'dashSnapTick'; }).length;
    return '\n📦 資料快照：' + (at ? Math.round((Date.now() - at) / 60000) + ' 分鐘前算的' : '還沒有') + (w && bw !== w ? '（有新資料等著算）' : '') + '\n⏱ 背景排程：' + (tk ? '有在跑' : '⚠️ 沒有');
  } catch (e) { return ''; }
}
/* 💰 記帳一寫完：只重算「記帳」那塊、直接換進快取（1～2 秒），App／快速記帳／Scriptable 馬上讀得到；其他部分照舊由 5 分鐘排程在背景整份重算 */
const MONEY_ACTS = { money: 1, moneydel: 1, zero: 1, budget: 1 };
function snapMoneyNow() {
  try {
    const m = moneyData(logDate());
    dashSnapPatch(function (s) {
      s.money = { dayOut: m.dayOut, monthOut: m.monthOut, catSum: m.catSum, fixOut: m.fixOut, streak: m.streak, budget: m.budget, top: m.top, cats: m.cats, list: m.list, week: m.week, recorded: m.recorded, zero: m.zero, rows: m.rows };
      s.now = nowStr();
      s.mat = Date.now(); // 記帳這塊是什麼時候換新的（App 用來判斷：自己剛記的帳已經算進去了）
    });
  } catch (e) { console.warn('記帳快照更新失敗：' + e); }
}
/* w0：寫入前的 dsnap_w。之前快取是新的（或之後只有記帳寫入）→ 標成「記帳已是最新」，讀的時候不用整份重算 */
function moneyMarkFresh(w0, wNow) {
  try {
    const c = CacheService.getScriptCache();
    if (c.get('dsnap_bw') === w0 || c.get('dsnap_mw') === w0) c.put('dsnap_mw', wNow, 21600);
  } catch (e) { /* ignore */ }
}
function moneyWrote() {
  try {
    const c = CacheService.getScriptCache(), w0 = c.get('dsnap_w') || '', wNow = String(Date.now());
    c.put('dsnap_w', wNow, 21600);
    snapMoneyNow();
    moneyMarkFresh(w0, wNow);
  } catch (e) { /* ignore */ }
}
function snapDirty() { try { CacheService.getScriptCache().put('dsnap_w', String(Date.now()), 21600); } catch (e) { /* ignore */ } }
function dailyMorning() { guard('07:30 整理', _dailyMorning); snapDirty(); }
function _dailyMorning() {
  try { autoUpdate(''); } catch (e) { console.log('autoUpdate: ' + e); }
  CacheService.getScriptCache().remove('fuel_periods'); // 每天重抓一次（新增月分頁才看得到）
  const periods = fuelPeriods();
  try { fuelSyncViewer(periods); } catch (e) { console.log('fuelSyncViewer: ' + e); }
  try { fuelPrefillRest(periods); } catch (e) { console.log('fuelPrefillRest: ' + e); }
  try { fuelAutoRest(periods); } catch (e) { console.log('fuelAutoRest: ' + e); }
  try { fuelViewRefresh(); } catch (e) { /* ignore */ }
  try { clearPastDue(); } catch (e) { console.log('clearPastDue: ' + e); }
  cleanupProps();
}

/* 事項排的處理日過了 → 不再顯示日期（狀態照舊，結不結案看自己更新），進度歷程留一行「M/d 排這天處理」 */
function clearPastDue() {
  const sh = taskSheet(), n = sh.getLastRow();
  if (n < 2) return 0;
  const key = logDate(), v = sh.getRange(2, 1, n - 1, 8).getValues();
  let cnt = 0;
  v.forEach(function (r, i) {
    const due = anyYmd(r[1]);
    if (!r[0] || !due || due >= key || /完成|刪除|取消|合併|封存/.test(String(r[4] || ''))) return;
    const line = fmt(parseYmd(due), 'M/d') + ' ' + PAST_NOTE, old = String(r[7] || '');
    sh.getRange(i + 2, 2).setValue('');
    if (old.indexOf(line) < 0) sh.getRange(i + 2, 8).setValue(old ? old + '\n' + line : line);
    cnt++;
  });
  if (cnt) TS.bust();
  return cnt;
}

/* 只清舊的預填旗標。以前這裡會把「不在名單上」的指令碼屬性全部刪掉，
 * 新加的設定（CFG、PRIV、GEMINI_KEY、TOOLS_DONE…）隔天早上就不見 → 不要再用白名單刪 */
function cleanupProps() {
  const store = PropertiesService.getScriptProperties();
  let n = 0;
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
  // 保險：同一組 carousel 的卡片大小要一樣（LINE 不准混），一律用最大那張的尺寸
  try { (payload.messages || []).forEach(function (m) { const c = m && m.contents; if (c && c.type === 'carousel' && c.contents) { const sz = c.contents.some(function (b) { return b.size === 'mega' || !b.size; }) ? 'mega' : c.contents[0].size; c.contents.forEach(function (b) { b.size = sz; }); } }); } catch (e) { /* ignore */ }
  // 🧚 每則訊息都以「靈兒」的頭像和名字出現（LINE sender）；萬一 LINE 不收，就拿掉再送一次
  const LING = { name: '靈兒', iconUrl: 'https://chenshing0923-eng.github.io/work-app/ling-face.png' };
  (payload.messages || []).forEach(function (m) { if (m && !m.sender) m.sender = LING; });
  const send = function () {
    return UrlFetchApp.fetch('https://api.line.me/v2/bot/message/' + path, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + prop('LINE_TOKEN') },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });
  };
  let res = send();
  if (res.getResponseCode() === 400 && /sender|iconUrl/i.test(res.getContentText())) {
    (payload.messages || []).forEach(function (m) { if (m && m.sender === LING) delete m.sender; });
    res = send();
  }
  return res;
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

/* LINE 這個月推播用了幾則（官方數字；回覆不算額度） */
function lineQuota() {
  const get = function (path) {
    const r = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/' + path, { headers: { Authorization: 'Bearer ' + prop('LINE_TOKEN') }, muteHttpExceptions: true });
    return r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : null;
  };
  const q = get('quota'), c = get('quota/consumption');
  return { limit: q && q.type === 'limited' ? q.value : 0, used: c ? c.totalUsage : -1 };
}
function quotaText() {
  const x = lineQuota();
  if (x.used < 0) return '查不到 LINE 額度（稍後再試）';
  const t = today(), y = t.getFullYear(), m = t.getMonth(), days = new Date(y, m + 1, 0).getDate(), d = t.getDate();
  let left = 0; for (let i = d; i <= days; i++) { const dd = new Date(y, m, i); left += 1 + (isWorkday(dd) ? 2 : 0) + (dd.getDay() === 4 ? 1 : 0); } // 晚安卡＋（上班日）早安卡、股票卡＋週四週末卡
  const lim = x.limit || 200, free = lim - x.used - left;
  return '📮 LINE 推播額度（' + (m + 1) + ' 月）\n已用 ' + x.used + ' / ' + lim + ' 則\n' +
    '固定卡片到月底還要約 ' + left + ' 則\n' + (free >= 0 ? '信件通知等還能用約 ' + free + ' 則' : '⚠️ 照這樣會超過 ' + (-free) + ' 則') +
    '\n\n（回覆訊息不算額度，傳「額度」隨時查）';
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
  try { errLog({ src: '後台', w: where, m: String((err && err.message) || err || '') }, true); } catch (e) { /* ignore */ }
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
  if (/429|resource_exhausted|rate|too many times/.test(m)) return '・今天呼叫 Google 服務的次數太多（免費額度），明天會自動恢復。';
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

/* 機台編號統一成「#9」：9號機、9 號機台、No.9、NO 9、9號（前面接機型或客戶時）；「私人設定」sn_models 的機型用序號 SN0009 */
function normalizeNo(s) {
  const pad = function (n) { return 'SN' + ('000' + n).slice(-4); };
  let t = String(s || '')
    .replace(/\bno\.?\s*(\d{1,3})\b/gi, '#$1')
    .replace(/(\d{1,3})\s*號機台?/g, '#$1')
    .replace(new RegExp('(' + ['[A-Za-z0-9+\\-]{3,}'].concat(Object.keys(custAlias()).map(rxEsc)).join('|') + ')\\s*(\\d{1,3})\\s*號(?!機)', 'g'), '$1 #$2')
    .replace(/#\s+(\d)/g, '#$1');
  priv('sn_models', []).forEach(function (M) {
    const e = rxEsc(M);
    t = t.replace(new RegExp(e + '\\s*(?:SN|#)\\s*0*(\\d{1,4})(?!\\d)', 'gi'), function (m0, n) { return M + ' ' + pad(n); })
      .replace(new RegExp('(' + e + ' SN\\d{4})((?:\\s*[、,，和及跟]\\s*#\\d{1,4})+)', 'g'), function (m0, head, rest) { return head + rest.replace(/#(\d{1,4})/g, function (x, n) { return pad(n); }); });
  });
  priv('sn_fix', []).forEach(function (x) { t = t.replace(new RegExp(x[0], 'g'), x[1]); });
  return t;
}

function arr(x) { return Array.isArray(x) ? x : []; }

function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

function clip(t) { t = String(t || ''); return t.length > 4900 ? t.slice(0, 4900) + '…' : t; }


/* ============================== 🏢 融氏集團董事會（獨立的試算表，不放在記帳裡） ==============================
 * 第一次用到就自己開一份「融氏集團董事會」試算表，ID 存在後台，也標在工作紀錄試算表的隱藏標記 BOARD_ID（給雲端排程和董事會頁面找）。
 * 分頁：每日簡報（靈兒每天固定時間整理）、巡查（各部門回報的原始資料）、情報（新聞）、部門狀態、老闆回答（董事會頁面寫）
 */
const BOARD_TABS = {
  '每日簡報': ['日期', '時間', '靈兒一句話', '內容', '待處理件數', '董事會網址'],
  '巡查': ['日期', '資料（JSON，給董事會頁面讀）'],
  '情報': ['日期', '類別', '標的', '標題', '重點', '來源網址'],
  '部門狀態': ['代號', '部門', '職責', '個性', '背景', 'KPI', '等級', '已解散', '守則', '停止', '最近記憶', '最近加扣分', '更新時間'],
  '老闆回答': ['日期', '問題', '回答', '提問部門'],
  '改系統清單': ['日期', '部門', '計畫', '內容', '第一步', '狀態', '備註']
};
function boardEnsure(book) { // 之後新加的分頁：舊的董事會試算表也補上
  Object.keys(BOARD_TABS).forEach(function (name) { if (book.getSheetByName(name)) return; const sh = book.insertSheet(name), h = BOARD_TABS[name]; sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold').setBackground('#FFF1E6'); sh.setFrozenRows(1); });
  return book;
}
function boardBook() {
  const id = prop('BOARD_ID');
  if (id) { try { return boardEnsure(SpreadsheetApp.openById(id)); } catch (e) { /* 被刪了就重開 */ } }
  try { // 後台設定被清掉時：從工作紀錄試算表的標記找回來，不重開一份
    const m = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getDeveloperMetadata().filter(function (x) { return x.getKey() === 'BOARD_ID'; })[0];
    if (m) { const b = SpreadsheetApp.openById(m.getValue()); PropertiesService.getScriptProperties().setProperty('BOARD_ID', b.getId()); return boardEnsure(b); }
  } catch (e) { /* 找不到就開新的 */ }
  const book = SpreadsheetApp.create('融氏集團董事會');
  Object.keys(BOARD_TABS).forEach(function (name, i) {
    const sh = i === 0 ? book.getSheets()[0].setName(name) : book.insertSheet(name);
    const h = BOARD_TABS[name];
    sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold').setBackground('#FFF1E6');
    sh.setFrozenRows(1);
  });
  PropertiesService.getScriptProperties().setProperty('BOARD_ID', book.getId());
  try {
    const work = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
    work.getDeveloperMetadata().forEach(function (m) { if (m.getKey() === 'BOARD_ID') m.remove(); });
    work.addDeveloperMetadata('BOARD_ID', book.getId());
  } catch (e) { console.warn('BOARD_ID 標記失敗：' + e); }
  return book;
}
function boardDigest() {
  try {
    const book = boardBook(), sh = book.getSheetByName('每日簡報');
    const n = sh ? sh.getLastRow() : 0;
    const r = n > 1 ? sh.getRange(n, 1, 1, 6).getDisplayValues()[0] : null;
    const ps = book.getSheetByName('巡查'), pn = ps ? ps.getLastRow() : 0;
    const pr = pn > 1 ? ps.getRange(pn, 1, 1, 2).getDisplayValues()[0] : null; // 最新一次巡查（各部門回報的原始資料，App 依部門列出）
    return { ok: true, id: book.getId(), d: r ? { date: r[0], time: r[1], line: r[2], body: r[3], n: r[4], url: r[5] } : null, p: pr ? { date: pr[0], json: pr[1] } : null };
  } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
}
