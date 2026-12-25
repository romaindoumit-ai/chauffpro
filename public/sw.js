// Service worker Ouvrago : rend l'appli installable, la fait démarrer vite et affiche les notifications.
// Les pages de l'espace artisan (données des clients) ne sont jamais gardées en cache :
// seuls les fichiers communs (style, script, police, icônes) le sont.
const VERSION = 'ouvrago-v8';
const SHELL = ['/style.css?v=10', '/app.js?v=6', '/fonts/inter.woff2', '/icons/icon-192.png', '/icons/badge-96.png', '/offline.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const isAsset = (url) => url.origin === self.location.origin && /^\/(fonts|icons|screenshots)\/|^\/(style\.css|app\.js)$/.test(url.pathname);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // Pages : toujours le réseau (données à jour). Sans réseau : page « Pas de connexion ».
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/offline.html').then((r) => r || new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;padding:40px;text-align:center"><h1>Pas de connexion</h1><p>Vérifiez votre réseau puis réessayez.</p><button onclick="location.reload()" style="padding:12px 20px;font-size:16px">Réessayer</button></body>',
      { headers: { 'content-type': 'text/html; charset=utf-8' } }))));
    return;
  }
  // Fichiers communs : réponse immédiate depuis le cache, mise à jour en arrière-plan.
  const url = new URL(req.url);
  if (!isAsset(url)) return;
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(req);
    const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
    if (hit) { e.waitUntil(net); return hit; }
    return net;
  }));
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'Ouvrago', body: e.data ? e.data.text() : '' }; }
  const url = d.url || '/app';
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'Ouvrago', {
      body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', lang: 'fr',
      data: { url }, tag: d.tag || url, renotify: true,
    }),
    // Pastille sur l'icône de l'appli (iPhone et Android), effacée à l'ouverture.
    self.navigator && self.navigator.setAppBadge ? self.navigator.setAppBadge().catch(() => {}) : null,
  ]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/app', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list.find((w) => w.url.startsWith(self.location.origin) && 'focus' in w);
    if (c) return c.focus().then(() => c.navigate(url)).catch(() => self.clients.openWindow(url));
    return self.clients.openWindow(url);
  }));
});

// Le navigateur renouvelle parfois l'abonnement aux notifications : on prévient le serveur.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    try {
      const key = await (await fetch('/app/push/cle', { credentials: 'same-origin' })).text();
      const pad = '='.repeat((4 - (key.length % 4)) % 4);
      const raw = atob((key + pad).replace(/-/g, '+').replace(/_/g, '/'));
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
      await fetch('/app/push/abonner', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
    } catch { /* l'artisan réactivera depuis « Appli & notifications » */ }
  })());
});
