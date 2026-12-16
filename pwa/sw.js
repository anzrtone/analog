// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 The Analog contributors
/* eslint-disable */
/**
 * Analog's service worker (the web PWA only). The build (vite.config.ts, pwaPlugin) puts the list of files above this
 * line as PRECACHE and a hash of them as VERSION.
 *
 * - Offline: every file of the app is cached on install, so it opens and works with no network at all.
 * - Updates: a new build is a new VERSION. It installs in the background and takes over; the page reloads itself the
 *   next time it is in the background (src/pwa.ts), so a workout on screen is never interrupted.
 * - Notification buttons (−15 / +15 / Skip, Stop, +15 s / +30 s after rest): queued in IndexedDB for a page that is
 *   asleep, and posted to a page that is awake. The page applies each once (src/platform/web.ts).
 */

const CACHE = `analog-${VERSION}`;
const SCOPE = self.registration.scope;
const INDEX = new URL('./index.html', SCOPE).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // `reload`: never fill the new cache from the browser's HTTP cache, which may still hold the old build.
      await cache.addAll(PRECACHE.map((u) => new Request(new URL(u, SCOPE).href, { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith('analog-') && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // The relay, GitHub and anything else on another host go straight to the network, untouched.
  if (url.origin !== self.location.origin || !req.url.startsWith(SCOPE)) return;

  if (req.mode === 'navigate') {
    // The app is one page; the program links (#d=…) and any path under the scope open it. Other pages the site
    // ships (privacy/) are served as themselves, from the cache when they're in it.
    event.respondWith(
      (async () => {
        const path = url.pathname.slice(new URL(SCOPE).pathname.length);
        if (path && path !== 'index.html') {
          // A folder without its slash (privacy) goes to privacy/, so the page's relative links resolve as on the server.
          if (!path.endsWith('/') && PRECACHE.includes(`${path}/index.html`)) return Response.redirect(new URL(`${path}/`, SCOPE).href, 301);
          for (const name of [path, `${path.replace(/\/?$/, '/')}index.html`]) {
            if (!PRECACHE.includes(name)) continue;
            const page = await caches.match(new URL(name, SCOPE).href, { cacheName: CACHE, ignoreVary: true });
            if (page) return page;
          }
          if (/\.html?$|\/$/.test(path) || PRECACHE.some((f) => f.startsWith(`${path}/`))) {
            try {
              return await fetch(req);
            } catch {
              /* offline: open the app instead */
            }
          }
        }
        const cached = await caches.match(INDEX, { cacheName: CACHE, ignoreVary: true });
        if (cached) return cached;
        try {
          return await fetch(req);
        } catch {
          return (await caches.match(INDEX, { ignoreVary: true })) ?? Response.error();
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      // ignoreVary: the module script and stylesheet are fetched with crossorigin (an Origin header), and a server's
      // `Vary: Origin` would otherwise make the copy cached at install miss.
      const cached = await caches.match(req, { cacheName: CACHE, ignoreSearch: true, ignoreVary: true });
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
      }
      return res;
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'analog-skip-waiting') self.skipWaiting();
});

/* ---------------------------------------------------------------- notification buttons */

const DB = 'analog-web';
const DB_VERSION = 1;
const STORES = ['backups', 'kv', 'actions'];

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function queueAction(id, value) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const t = db.transaction('actions', 'readwrite');
    t.objectStore('actions').put(value, id);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
  db.close();
}

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

/** Show the rest the button left behind, so the notification is right even while the page sleeps. */
async function showRest(r) {
  await self.registration.showNotification(r.title || 'Rest', {
    tag: 'analog-rest',
    body: `Until ${clock(r.endsAt)}${r.next ? ` · Next: ${r.next}` : ''}`,
    silent: true,
    timestamp: r.endsAt,
    data: { kind: 'rest', endsAt: r.endsAt, title: r.title, next: r.next, sound: r.sound },
    actions: [
      { action: 'minus15', title: '−15 s' },
      { action: 'plus15', title: '+15 s' },
      { action: 'skip', title: 'Skip' },
    ],
  });
}

async function focusApp() {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const mine = all.find((c) => c.url.startsWith(SCOPE));
  if (mine) return mine.focus();
  return self.clients.openWindow(SCOPE);
}

self.addEventListener('notificationclick', (event) => {
  const n = event.notification;
  const action = event.action;
  const data = n.data || {};
  n.close();
  event.waitUntil(
    (async () => {
      if (!action) return focusApp();
      const at = Date.now();
      const id = `${at}-${Math.random().toString(36).slice(2)}`;
      await queueAction(id, { action, at });
      for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) c.postMessage({ type: 'analog-action', id, action, at });
      if (action === 'plus15' && data.endsAt) await showRest({ ...data, endsAt: data.endsAt + 15000 });
      else if (action === 'minus15' && data.endsAt) await showRest({ ...data, endsAt: Math.max(at, data.endsAt - 15000) });
      else if (action === 'over15' || action === 'over30') await showRest({ ...data, endsAt: at + (action === 'over15' ? 15000 : 30000) });
    })(),
  );
});
