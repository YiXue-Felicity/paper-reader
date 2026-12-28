// 首次打开时把整个程序存到本机，之后没有网络也能用
const NAME = 'paper-reader-9ec46ba186d2';
const FILES = ["./", "backup.js", "db.js", "icons/180.png", "icons/192.png", "icons/512.png", "importers.js", "manifest.webmanifest", "marks.js", "motif/bamboo.webp", "motif/cloud.webp", "motif/ginkgo.webp", "motif/lotus.webp", "motif/mum.webp", "motif/orchid.webp", "motif/pine.webp", "motif/plum.webp", "pdfview.js", "prefs.js", "reader.css", "reader.js", "sanitize.js", "tex/cotton.webp", "tex/dowling.webp", "tex/wood.webp", "tex/xuan.webp", "vendor/data.bin", "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs"];
addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(NAME);
  for (let i = 0; i < FILES.length; i += 12) await c.addAll(FILES.slice(i, i + 12).map(f => new Request(f, { cache: 'reload' })));
  await skipWaiting();
})()));
addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('paper-reader-') && k !== NAME) await caches.delete(k);
  await clients.claim();
})()));
addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(NAME);
    return await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || fetch(e.request);
  })());
});
