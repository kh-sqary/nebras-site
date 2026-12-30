// نبراس: بيخزّن صفحات الموقع اللي اتفتحت علشان تفتح من غير نت. بيانات المستخدم (Supabase) مش بتتخزن هنا.
const VERSION = 'nebras-pwa-v2';
const ROOT = new URL('./', self.location).pathname;
const SHELL = ['./', './journal/', './manifest.webmanifest', './icons/icon-192.png'];
// ملفات التحميل والتحديث كبيرة ولازم تيجي من النت دايمًا
const SKIP = ['download/', 'desktop/', 'app/', 'video/'].map((p) => ROOT + p);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function save(request, response) {
  if (response.status === 200) {
    const copy = response.clone();
    caches.open(VERSION).then((c) => c.put(request, copy));
  }
  return response;
}

// الأبلكيشن المتثبّت بيطلب تنزيل كل ملفاته (القايمة بتتعمل وقت النشر)
async function precacheAll() {
  const res = await fetch('./precache.json', { cache: 'no-store' });
  if (!res.ok) return;
  const list = (await res.json()).map((p) => new URL(p, self.location).href);
  const cache = await caches.open(VERSION);
  const keep = new Set(list);
  for (const k of await cache.keys()) if (k.url.includes('/_next/static/') && !keep.has(k.url)) await cache.delete(k);
  for (const url of list) {
    // ملفات Next والصوت والخطوط مابتتغيرش: لو موجودة سيبها
    if (/\/(_next\/static|sounds|fonts)\//.test(url) && await cache.match(url)) continue;
    try { const r = await fetch(url, { cache: 'no-cache' }); if (r.ok) await cache.put(url, r); } catch { return; }
  }
}
let precaching = null;
self.addEventListener('message', (e) => {
  if (e.data === 'precache') e.waitUntil(precaching ||= precacheAll().finally(() => { precaching = null; }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => (all[0] ? all[0].focus() : self.clients.openWindow('./journal/'))));
});

// المشغّل بيطلب الصوت أجزاء؛ من المخزن لازم نرد بنفس الجزء
async function ranged(req) {
  const hit = await caches.match(req.url);
  if (!hit) return fetch(req);
  const buf = await hit.arrayBuffer();
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.get('range')) || [];
  const start = Number(m[1] || 0), end = Math.min(m[2] ? Number(m[2]) : buf.byteLength - 1, buf.byteLength - 1);
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': hit.headers.get('Content-Type') || 'audio/mpeg',
    'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes',
  } });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (SKIP.some((p) => url.pathname.startsWith(p)) || url.pathname.endsWith('version.json')) return;
  if (req.headers.has('range')) { e.respondWith(ranged(req)); return; }
  // ملفات Next الثابتة اسمها بيتغير مع كل نسخة: من المخزن الأول
  if (url.pathname.startsWith(ROOT + '_next/static/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => save(req, res))));
    return;
  }
  // الباقي من النت الأول، ولو مفيش نت من المخزن
  e.respondWith(fetch(req).then((res) => save(req, res)).catch(async () => {
    const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' || url.pathname.endsWith('.txt') });
    if (hit) return hit;
    return req.mode === 'navigate' ? caches.match('./') : Response.error();
  }));
});
