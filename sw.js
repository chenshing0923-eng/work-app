// 工作整理區：網頁本體先抓最新版（2.5 秒內抓不到才用存好的），其他檔案用存好的
const CACHE = 'work-app-v218';
const SHELL = ['./', './index.html', './go.html', './money.html', './theme.js', './three.min.js', './scene3d.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return; // 後台 API 不經過這裡
  const page = e.request.mode === 'navigate' || /\/(index\.html)?$/.test(u.pathname);
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true }).then(hit => {
    const net = fetch(e.request, page ? { cache: 'no-store' } : undefined).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (!page) return hit || net.catch(() => hit);
    // 網頁本體：先試網路，慢或離線就用存好的
    return Promise.race([net, new Promise(res => setTimeout(() => res(null), 900))]).then(r => r || hit || net).catch(() => hit);
  })));
});
