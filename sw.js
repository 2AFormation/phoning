// Garde l'interface en cache pour un démarrage rapide ; les données passent toujours par le réseau.
// v29 : la bibliothèque Supabase est servie par le site (plus de CDN) pour que l'appli démarre sans réseau (émargement sur le terrain).
// v30 : copies fraîches à l'installation ; sans réseau, un fichier demandé avec « ?v=… » est retrouvé dans le cache.
// v31 : terrain.js demande le PDF de clôture dès l'envoi de la file.
// v33 : bilans.js (lot B) dit « suppression demandée à Brevo » au lieu de « journal Brevo supprimé ».
const CACHE = 'phoning-v33';
const FILES = ['./', './index.html', './app.js', './config.js', './departements.txt', './manifest.webmanifest', './icone-192.png', './icone-512.png', './emargement.js', './questionnaire.js', './bilans.js', './convocations.js', './deroule.js', './supabase-2.45.4.js', './hl_noyau.js', './terrain.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return; // Supabase : jamais en cache
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; })
    .catch(async () => (await caches.match(e.request)) || (await caches.match(e.request, { ignoreSearch: true }))
      || (e.request.mode === 'navigate' ? caches.match('./index.html') : undefined)));
});

// Notifications : affichage et ouverture de l'appli au bon onglet
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { titre: '2A Travail', texte: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.titre || '2A Travail', { body: d.texte || '', icon: './icone-192.png', badge: './icone-192.png', data: { url: d.url || './' }, tag: 'tache', renotify: true }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { for (const c of l) { if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); } } return clients.openWindow(url); }));
});
