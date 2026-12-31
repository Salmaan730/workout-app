// Keeps a copy of the app on the phone so it opens without internet.
// Online, the newest version always wins. Pictures are kept: change CACHE when you replace one. Your data never passes through here.
const CACHE = 'workout-v18';
const LIBRARY = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js';
const FILES = ['./', 'style.css', 'app.js', 'streak.js', 'reminders.js', 'manifest.webmanifest', 'privacy.html', 'icons/icon-180.png', 'icons/icon-192.png',
  'supabase/functions/plan/rules.js', 'supabase/functions/plan/ladder.js', 'supabase/functions/plan/planner.js', 'supabase/functions/plan/coach.js', LIBRARY,
  ...['pullups', 'pushups', 'squats', 'leg-raises', 'bridges', 'other', 'welcome', 'rest', 'done'].map((n) => `images/${n}.webp`)];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE)
  .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));

self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const local = request.url.startsWith(self.registration.scope);
  if (request.method === 'GET' && (local || request.url === LIBRARY)) e.respondWith(answer(e, request));
});

async function answer(e, request) {
  const cache = await caches.open(CACHE);
  const key = request.mode === 'navigate' && !request.url.includes('privacy.html') ? './' : request.url.split(/[?#]/)[0];
  const saved = await cache.match(key);
  if (saved && (request.url === LIBRARY || key.includes('/images/'))) return saved; // these do not change
  const fresh = fetch(request.mode === 'navigate' ? request : new Request(request, { cache: 'no-cache' })).then((r) => {
    if (r.ok) cache.put(key, r.clone());
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  if (!saved) return fresh;
  const slow = new Promise((done) => setTimeout(done, 3000, saved));
  return Promise.race([fresh.then((r) => (r.ok ? r : saved), () => saved), slow]);
}

// A reminder from supabase/functions/remind
self.addEventListener('push', (e) => {
  const { title = 'Workout day', body = '' } = e.data?.json() ?? {};
  e.waitUntil(self.registration.showNotification(title, { body, icon: 'icons/icon-192.png', tag: 'workout' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((open) => (open[0] ? open[0].focus() : self.clients.openWindow('./'))));
});
