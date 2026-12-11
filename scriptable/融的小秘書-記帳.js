// 融的小秘書・記帳小工具（Scriptable）
// 背景主題和 App／快速記帳用同一份 theme.js → 每天換地方、依時間換早晨／白天／傍晚／晚上，三邊同步。
// 第一次在 Scriptable 裡按 ▶ 執行：貼上 App ⚙️ 連線設定裡那整條連結（存在 iPhone 鑰匙圈，不會放到網路上）。
// 之後在主畫面加 Scriptable 小工具（中或小），Script 選這支。點小工具會打開快速記帳。
const BASE = 'https://chenshing0923-eng.github.io/work-app/';
const KC = 'wa_widget_cfg';
const fm = FileManager.local();
const dir = fm.joinPath(fm.documentsDirectory(), 'wa_widget');
if (!fm.fileExists(dir)) fm.createDirectory(dir);
const P = n => fm.joinPath(dir, n);

function parseLink(v) {
  // 支援兩種：…/exec?page=dash&k=…（App 連線設定那條）或 github.io/work-app/#u=…&k=…
  v = String(v || '').trim();
  let m = v.match(/[#&]u=([^&]+)/), k = v.match(/[?&#]k=([^&#]+)/);
  if (m && k) return { url: decodeURIComponent(m[1]), k: decodeURIComponent(k[1]) };
  const base = v.split(/[?#]/)[0];
  if (/^https:\/\/script\.google(usercontent)?\.com\//.test(base) && k) return { url: base, k: decodeURIComponent(k[1]) };
  return null;
}
async function askCfg(msg) {
  const a = new Alert();
  a.title = '連線設定';
  a.message = (msg ? msg + '\n\n' : '') + '打開 App 右上角 ⚙️，把框框裡那整條連結複製，貼到下面（同一條，不用分開）';
  a.addTextField('https://script.google.com/macros/s/…/exec?page=dash&k=…');
  a.addAction('存起來'); a.addCancelAction('取消');
  if (await a.present() === -1) return null;
  const c = parseLink(a.textFieldValue(0));
  if (!c) return askCfg('這條看起來不對，要整條連結（裡面有 k=）');
  Keychain.set(KC, JSON.stringify(c));
  return c;
}
async function getCfg() {
  if (Keychain.contains(KC)) return JSON.parse(Keychain.get(KC));
  if (config.runsInWidget) return null;
  return askCfg();
}
async function getTheme() {
  let src = null;
  try { src = await new Request(BASE + 'theme.js?d=' + new Date().toISOString().slice(0, 10)).loadString(); fm.writeString(P('theme.js'), src); }
  catch (e) { if (fm.fileExists(P('theme.js'))) src = fm.readString(P('theme.js')); }
  if (!src) return null;
  const G = {}; new Function('window', src)(G); return G.THEME;
}
async function getSnap(c) {
  try {
    const r = await new Request(c.url + '?page=api&lite=1&k=' + encodeURIComponent(c.k)).loadJSON();
    if (r && r.ok && r.snap) { fm.writeString(P('snap.json'), JSON.stringify(r.snap)); return r.snap; }
    if (!config.runsInWidget) { const n = await askCfg('連不上後台（連結可能貼錯），再貼一次'); if (n) return getSnap(n); }
  } catch (e) {}
  return fm.fileExists(P('snap.json')) ? JSON.parse(fm.readString(P('snap.json'))) : null;
}
const hex = (h, a) => { const c = new Color(h, a == null ? 1 : a); return c; };
function mix(a, b, t) { const p = c => [1, 3, 5].map(i => parseInt(c.substr(i, 2), 16)); const x = p(a), y = p(b);
  return '#' + x.map((v, i) => ('0' + Math.round(v + (y[i] - v) * t).toString(16)).slice(-2)).join(''); }
// 用主題顏色畫背景：天空漸層＋太陽／月亮＋三層山丘
function drawBg(T, w, h) {
  const d = new DrawContext(); d.size = new Size(w, h); d.opaque = true; d.respectScreenScale = true;
  for (let y = 0; y < h; y += 2) { d.setFillColor(hex(mix(T.sky[0], T.sky[1], y / h))); d.fillRect(new Rect(0, y, w, 2)); }
  if (T.night) {
    d.setFillColor(hex('#ffffff', .8));
    for (let i = 0; i < 40; i++) d.fillEllipse(new Rect((i * 137) % w, (i * 53) % (h * .5), i % 3 ? 1.5 : 2.5, i % 3 ? 1.5 : 2.5));
    d.setFillColor(hex('#F4F1DE')); d.fillEllipse(new Rect(w * .78, h * .08, 26, 26));
    d.setFillColor(hex(T.sky[0])); d.fillEllipse(new Rect(w * .78 + 8, h * .08 - 4, 24, 24));
  } else {
    d.setFillColor(hex(T.sun, .35)); d.fillEllipse(new Rect(w * .72, h * .02, 70, 70));
    d.setFillColor(hex(T.sun)); d.fillEllipse(new Rect(w * .72 + 17, h * .02 + 17, 36, 36));
  }
  const hill = (base, amp, col, ph) => { const p = new Path(); p.move(new Point(0, h));
    p.addLine(new Point(0, base)); for (let x = 0; x <= w; x += 12) p.addLine(new Point(x, base - Math.sin(x / w * Math.PI * 2 + ph) * amp)); p.addLine(new Point(w, h)); p.closeSubpath();
    d.addPath(p); d.setFillColor(hex(col)); d.fillPath(); };
  hill(h * .58, h * .06, T.land[0], 0.4); hill(h * .72, h * .05, T.land[1], 2.2); hill(h * .86, h * .04, T.land[2], 4.1);
  return d.getImage();
}
const money = n => '$' + Math.round(n || 0).toLocaleString();

async function build() {
  const fam = config.widgetFamily || 'medium';
  const c = await getCfg(), T = await getTheme(), S = c ? await getSnap(c) : null;
  const w = new ListWidget(); w.url = BASE + 'money.html';
  const W = fam === 'small' ? 170 : 360, H = 170;
  if (T) w.backgroundImage = drawBg(T.now(new Date()), W, H); else w.backgroundColor = new Color('#E4F5FF');
  const t = T ? T.now(new Date()) : null;
  w.setPadding(10, 10, 10, 10);
  const card = w.addStack(); card.layoutVertically(); card.backgroundColor = new Color('#ffffff', .8); card.cornerRadius = 16; card.setPadding(9, 12, 9, 12);
  const top = card.addStack(); top.centerAlignContent();
  const now = new Date(), wk = '日一二三四五六'[now.getDay()];
  const d1 = top.addText(now.getDate() + ''); d1.font = Font.heavySystemFont(20); d1.textColor = new Color('#16202A');
  top.addSpacer(5);
  const d2 = top.addText('週' + wk + (t && fam !== 'small' ? '・' + t.place + '・' + t.phaseName : '')); d2.font = Font.semiboldSystemFont(11); d2.textColor = new Color('#5A6672'); d2.lineLimit = 1;
  card.addSpacer(4);
  const ymd = now.getFullYear() + '-' + ('0' + (now.getMonth() + 1)).slice(-2) + '-' + ('0' + now.getDate()).slice(-2);
  const fresh = S && S.today === ymd, m = fresh ? (S.money || {}) : {}, L = (m.list || []).filter(e => e.io !== '收入');
  const tot = card.addStack(); tot.bottomAlignContent();
  const a = tot.addText('今天 '); a.font = Font.semiboldSystemFont(12); a.textColor = new Color('#1F9461');
  const b = tot.addText(money(m.dayOut)); b.font = Font.heavySystemFont(22); b.textColor = new Color('#16202A');
  const n = fam === 'small' ? 2 : 3;
  if (L.length) { card.addSpacer(3);
    L.slice(-n).reverse().forEach(e => { const r = card.addStack(); const x = r.addText('• ' + (e.item || '花費')); x.font = Font.mediumSystemFont(12); x.textColor = new Color('#3A4652'); x.lineLimit = 1;
      r.addSpacer(); const y = r.addText(money(e.amount)); y.font = Font.boldSystemFont(12); y.textColor = new Color('#16202A'); });
    if (L.length > n) { const more = card.addText('還有 ' + (L.length - n) + ' 筆'); more.font = Font.systemFont(10); more.textColor = new Color('#8A95A1'); }
  }
  if (t && fam !== 'small') { card.addSpacer(4); const q = card.addText('「' + t.quote + '」'); q.font = Font.semiboldSystemFont(11); q.textColor = new Color('#1F5E8C'); q.lineLimit = 2; }
  w.addSpacer();
  // 下一次更新：30 分鐘後（iOS 會自己決定實際時間）
  w.refreshAfterDate = new Date(Date.now() + 30 * 60000);
  return w;
}
const widget = await build();
if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
Script.complete();
