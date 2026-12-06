// Funciona sem internet: guarda os arquivos do app no aparelho. Os dados ficam no IndexedDB, nao aqui.
const VERSAO = 'financas-v1';
const ARQUIVOS = ['./', 'index.html', 'css/app.css', 'js/logic.js', 'js/db.js', 'js/app.js', 'manifest.webmanifest'];
const ICONES = ['icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png']; // opcionais: a falta de um icone nao impede o modo offline
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS).then(() => Promise.allSettled(ICONES.map(i => c.add(i))))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // Rede primeiro (pega versao nova quando ha internet), cache quando offline.
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSAO).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
