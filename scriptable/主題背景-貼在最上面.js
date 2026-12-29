// ===== 🌏 每日主題背景（跟 App、快速記帳同一份 theme.js，同步換）=====
// 用法：整段貼在你原本小工具程式的「最上面第一行」，下面原本的程式一個字都不用改。
// 它只換背景圖，排版、資料都照舊。抓不到主題時就維持原本的背景。
const __THBG = await (async () => {
  try {
    const fm = FileManager.local(), dir = fm.joinPath(fm.documentsDirectory(), 'wa_theme');
    if (!fm.fileExists(dir)) fm.createDirectory(dir);
    const fp = fm.joinPath(dir, 'theme.js');
    let src = null;
    try { src = await new Request('https://chenshing0923-eng.github.io/work-app/theme.js?d=' + new Date().toISOString().slice(0, 10)).loadString(); fm.writeString(fp, src); }
    catch (e) { if (fm.fileExists(fp)) src = fm.readString(fp); }
    if (!src) return null;
    const G = {}; new Function('window', src)(G);
    const T = G.THEME.now(new Date());
    const fam = config.widgetFamily || 'large';
    const W = fam === 'small' ? 170 : 364, H = fam === 'large' || fam === 'extraLarge' ? 382 : 170;
    const mix = (a, b, t) => { const p = c => [1, 3, 5].map(i => parseInt(c.substr(i, 2), 16)); const x = p(a), y = p(b);
      return '#' + x.map((v, i) => ('0' + Math.round(v + (y[i] - v) * t).toString(16)).slice(-2)).join(''); };
    const C = (h, a) => new Color(h, a == null ? 1 : a);
    const d = new DrawContext(); d.size = new Size(W, H); d.opaque = true; d.respectScreenScale = true;
    for (let y = 0; y < H; y += 2) { d.setFillColor(C(mix(T.sky[0], T.sky[1], y / H))); d.fillRect(new Rect(0, y, W, 2)); }
    if (T.night) {
      for (let i = 0; i < 70; i++) { const s = i % 4 ? 1.4 : 2.4; d.setFillColor(C('#ffffff', .5 + (i % 3) * .2)); d.fillEllipse(new Rect((i * 137) % W, (i * 53) % (H * .6), s, s)); }
      if (T.kind === 'aurora') for (let k = 0; k < 3; k++) { const p = new Path(); p.move(new Point(0, H * (.22 + k * .06)));
        for (let x = 0; x <= W; x += 8) p.addLine(new Point(x, H * (.22 + k * .06) + Math.sin(x / W * 6 + k) * 14)); for (let x = W; x >= 0; x -= 8) p.addLine(new Point(x, H * (.27 + k * .06) + Math.sin(x / W * 6 + k) * 14));
        p.closeSubpath(); d.addPath(p); d.setFillColor(C('#5CFFC8', .16)); d.fillPath(); }
      d.setFillColor(C('#F4F1DE')); d.fillEllipse(new Rect(W * .8, H * .05, 30, 30)); d.setFillColor(C(T.sky[0])); d.fillEllipse(new Rect(W * .8 + 9, H * .05 - 5, 28, 28));
    } else {
      const sx = T.phase === 'morning' ? W * .12 : W * .72, sy = T.phase === 'day' ? H * .03 : H * .12;
      d.setFillColor(C(T.sun, .25)); d.fillEllipse(new Rect(sx - 20, sy - 20, 110, 110)); d.setFillColor(C(T.sun, .45)); d.fillEllipse(new Rect(sx, sy, 70, 70));
      d.setFillColor(C(T.sun)); d.fillEllipse(new Rect(sx + 17, sy + 17, 36, 36));
      d.setFillColor(C('#ffffff', .75)); d.fillEllipse(new Rect(W * .18, H * .1, 70, 18)); d.fillEllipse(new Rect(W * .24, H * .07, 40, 20));
    }
    const hill = (base, amp, col, ph, f) => { const p = new Path(); p.move(new Point(0, H)); p.addLine(new Point(0, base));
      for (let x = 0; x <= W; x += 8) p.addLine(new Point(x, base - Math.sin(x / W * Math.PI * (f || 2) + ph) * amp)); p.addLine(new Point(W, H)); p.closeSubpath(); d.addPath(p); d.setFillColor(C(col)); d.fillPath(); };
    if (/snow|pine|aurora/.test(T.kind)) { const p = new Path(); p.move(new Point(0, H)); [[0, .62], [.14, .44], [.27, .55], [.43, .36], [.58, .52], [.74, .4], [.88, .53], [1, .47]].forEach(q => p.addLine(new Point(q[0] * W, q[1] * H))); p.addLine(new Point(W, H)); p.closeSubpath(); d.addPath(p); d.setFillColor(C(T.land[0])); d.fillPath(); }
    else hill(H * .55, H * .05, T.land[0], .4, 2);
    if (T.kind === 'sea') { d.setFillColor(C(T.land[2])); d.fillRect(new Rect(0, H * .66, W, H)); }
    else { hill(H * .7, H * .045, T.land[1], 2.2, 2.5); hill(H * .84, H * .035, T.land[2], 4.1, 3); }
    if (/snow|pine|aurora/.test(T.kind)) for (let i = 0; i < 14; i++) { const x = (i * 61 + 12) % W, y = H * (.86 + (i % 3) * .03), s = 9 + (i % 3) * 4; const p = new Path(); p.move(new Point(x, y - s * 2.2)); p.addLine(new Point(x - s * .6, y)); p.addLine(new Point(x + s * .6, y)); p.closeSubpath(); d.addPath(p); d.setFillColor(C(T.land[3])); d.fillPath(); }
    if (T.kind === 'sakura' || T.kind === 'maple') for (let i = 0; i < 6; i++) { const x = (i * 71 + 20) % W, y = H * .8; d.setFillColor(C(T.kind === 'sakura' ? '#F7B6CB' : '#E0663A', .95)); d.fillEllipse(new Rect(x - 16, y - 22, 34, 30)); }
    // 上下各一層淡白，讓原本小工具最上面的日期、最下面的更新時間在晚上也看得清楚
    for (let i = 0; i < 20; i++) { d.setFillColor(C('#ffffff', (T.night ? .62 : .45) * (1 - i / 20))); d.fillRect(new Rect(0, i * H * .011, W, H * .011 + 1)); }
    for (let i = 0; i < 12; i++) { d.setFillColor(C('#ffffff', (T.night ? .6 : .4) * (i / 12))); d.fillRect(new Rect(0, H * .88 + i * H * .01, W, H * .01 + 1)); }
    return d.getImage();
  } catch (e) { return null; }
})();
if (__THBG) {
  const __set = Script.setWidget.bind(Script);
  Script.setWidget = w => { try { w.backgroundImage = __THBG; } catch (e) {} __set(w); };
  ['presentSmall', 'presentMedium', 'presentLarge', 'presentExtraLarge'].forEach(k => { const o = ListWidget.prototype[k]; if (o) ListWidget.prototype[k] = function () { try { this.backgroundImage = __THBG; } catch (e) {} return o.apply(this, arguments); }; });
}
// ===== 主題背景到這裡結束，下面是你原本的程式 =====
