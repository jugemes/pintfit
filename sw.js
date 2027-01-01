// 電波がなくても Pintfit を開けるように、画面のファイルを端末に残す
// 記録のデータ（Supabase）はここでは扱わない
const CACHE = 'pintfit-v2';
const WAIT_MS = 4000;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.add('./')).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 同じファイルの古い版（?v= が違うもの）を消す
async function keepLatest(cache, url) {
  if (!url.searchParams.has('v')) return;
  const keys = await cache.keys();
  await Promise.all(keys.filter((k) => {
    const u = new URL(k.url);
    return u.origin === url.origin && u.pathname === url.pathname && u.search !== url.search;
  }).map((k) => cache.delete(k)));
}

function put(req, res) {
  if (!res || !(res.ok || res.type === 'opaque')) return;
  const copy = res.clone();
  caches.open(CACHE).then((c) => c.put(req, copy).then(() => keepLatest(c, new URL(req.url))));
}

// 通知を受け取ったら出す
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  const url = d.url || './';
  // 翌朝の体調の通知には「なし」ボタン（押すとそのまま記録、ボタンが出ない端末は押すと入力が開く）
  const cond = /[?&]open=cond\b/.test(url);
  e.waitUntil(self.registration.showNotification(d.title || 'Pintfit', {
    body: d.body || '',
    tag: d.tag || undefined,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { url },
    ...(cond ? { actions: [{ action: 'lv0', title: 'なし' }, { action: 'pick', title: 'あった' }] } : {}),
  }));
});

// 通知を押したら、開いている Pintfit を前に出す（なければ開く）
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  let link = (e.notification.data && e.notification.data.url) || './';
  if (e.action === 'lv0' && /[?&]open=cond\b/.test(link)) link += '&lv=0';
  const url = new URL(link, self.registration.scope).href;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
        await c.focus();
        c.postMessage({ type: 'open', url });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  const cdn = url.hostname === 'cdn.jsdelivr.net';
  if (!same && !cdn) return;
  // 紹介ページ（about/）はアプリとは別なので、ここでは扱わない
  if (same && url.pathname.startsWith(new URL('about/', self.registration.scope).pathname)) return;

  // 画面そのもの：まず新しいものを取りに行き、だめなら（または遅ければ）残しておいたもの
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      // 画面はブラウザの控えを使わず、毎回新しいかを確かめる（古い画面と新しいプログラムが組み合わさらないように）
      const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); } return res; });
      const slow = new Promise((r) => setTimeout(r, WAIT_MS));
      try {
        const first = await Promise.race([net, slow.then(() => null)]);
        if (first) return first;
        const hit = await caches.match('./');
        return hit || await net;
      } catch (_) {
        const hit = await caches.match('./');
        if (hit) return hit;
        throw _;
      }
    })());
    return;
  }

  // supabase-js（版の番号が URL にない）：残しておいたものを使いつつ、裏で新しくする
  if (cdn) {
    e.respondWith(caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => { put(req, res); return res; });
      return hit || net;
    }));
    return;
  }

  // CSS・JS・アイコン：?v= で版が変わるので、残しておいたものを先に使う
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req, { cache: 'no-cache' }).then((res) => { put(req, res); return res; })));
});
