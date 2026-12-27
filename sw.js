/* Offline app shell and content-addressed subject images. No API calls cached. */
importScripts('./offline-data.js');
importScripts('./study-assets.js');
importScripts('./theory-index.js');
const RELEASE = self.DAPCHIGI_OFFLINE.version;
const SHELL = `dapchigi-shell-${RELEASE}`;
const ASSETS = 'dapchigi-assets-v1';
const base = new URL('./', self.location.href);
self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('SCH library · 판단 필요', {
    body:'자동으로 정정하기 어려운 제보가 있어요. 안내 후 종료하거나 검토 방향을 지정해 주세요.',
    tag:'sch-review',icon:new URL('icons/icon-192.png',base).href
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL('admin.html#reviewQueue',base).href));
});
const files = ['index.html', 'style.css', 'question-bank.js', 'filters.js', 'study-core.js', 'app.js', 'pwa.js',
  'offline-data.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'vendor/firebase.js', 'cloud-config.js', 'sync-core.js', 'cloud-sync.js', 'floating-answers.js',
  'discussion.js', 'activity.js', 'discussion.css', 'talk-media.js', 'ink-store.js', 'handwriting.js', 'handwriting.css', 'study-tools.js', 'vendor/katex.min.js', 'vendor/mhchem.min.js', 'vendor/katex.min.css', 'vendor/katex-LICENSE.txt', 'content-core.js', 'figure-editor.js', 'concept-notebook.js', 'reading-data.js', 'reading-cards.js', 'content-client.js', 'report-ui.js', 'content.css', 'admin.html', 'admin.js', 'subject-groups.js',
  'theory.html', 'theory.css', 'theory.js', 'theory-index.js', 'kmle-links.js', 'ui.js', 'preferences.js', 'image-sizes.js', 'assets/fonts/PretendardVariable.woff2', 'assets/fonts/OFL.txt', 'icons/library.svg'];
const theoryBase = new URL(self.DAPCHIGI_THEORY_INDEX.base, base);
files.push('study-assets.js','sync-pages.js','usage.js','formula-data.js','formula.js');
files.push('tutor-api.js','tutor-images.js','tutor.js');
files.push('reviewed-bank.js', 'proofreading.js');
files.push('bank-editor.html', 'bank-editor.css', 'bank-form.js', 'bank-audit.js', 'bank-editor.js', 'bank-anchors.js');
files.push('exam-editor.html','exam-editor.css','exam-editor.js','exam-autosave.js','exam-cloud.js');
const shellURLs = new Set(files.map(path => new URL(path, base).href));
let assetIndex;
async function cachedImage(cache, key, hash) {
  const direct = await cache.match(key);
  if (direct) return direct;
  // Images deduplicated in a newer release may already exist under an old path.
  // Reuse the identical content hash so existing offline downloads keep working.
  assetIndex ??= cache.keys().then(keys => new Map(keys.map(request => [new URL(request.url).searchParams.get('asset'), request.url])));
  const oldKey = (await assetIndex).get(hash);
  return oldKey ? cache.match(oldKey) : undefined;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const existed = await caches.has(SHELL);
    const cache = await caches.open(SHELL);
    if (existed && (await Promise.all(files.map(path => cache.match(new URL(path, base))))).every(Boolean)) return;
    try { await cache.addAll(files.map(path => new Request(new URL(path, base), {cache: 'reload'}))); }
    catch (error) { if (!existed) await caches.delete(SHELL); throw error; }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('dapchigi-shell-') && name !== SHELL).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data?.type === 'GET_RELEASE') {
    const {version, appVersion, appHash, questionHash} = self.DAPCHIGI_OFFLINE;
    event.ports[0]?.postMessage({version, appVersion, appHash, questionHash});
  }
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== base.origin) return;
  if (url.pathname.startsWith(theoryBase.pathname)) {
    const path = decodeURIComponent(url.pathname.slice(theoryBase.pathname.length));
    const hash = self.DAPCHIGI_THEORY_INDEX.assets[path];
    if (!hash) return;
    event.respondWith((async () => {
      const cache = await caches.open('dapchigi-kmle-v1');
      const key = new URL(path, theoryBase); key.searchParams.set('asset', hash);
      const old = await cache.match(key.href); if (old) return old;
      try {
        const response = await fetch(event.request);
        if (response.status === 200) event.waitUntil(cache.put(key.href, response.clone()).catch(() => {}));
        return response;
      } catch { return new Response('이론을 먼저 오프라인 저장해주세요.', {status:503,headers:{'X-Dapchigi-Offline-Missing':'1'}}); }
    })());
    return;
  }
  const external = SCHAssets.external(url.pathname);
  if (!external && !url.pathname.startsWith(base.pathname)) return;
  const path = decodeURIComponent(external ? SCHAssets.key(url.pathname) : url.pathname.slice(base.pathname.length));
  if (path.toLowerCase().endsWith('.pdf')) return;
  if (event.request.mode === 'navigate' && (path === '' || path === 'index.html' || path === 'theory.html' || path === 'admin.html')) {
    const page = path === 'theory.html' || path === 'admin.html' ? path : 'index.html';
    event.respondWith(caches.open(SHELL).then(cache => cache.match(new URL(page, base))).then(cached => cached || fetch(event.request)));
    return;
  }
  if (shellURLs.has(url.href)) {
    event.respondWith(caches.open(SHELL).then(cache => cache.match(event.request)).then(cached => cached || fetch(event.request)));
    return;
  }
  const hash = self.DAPCHIGI_OFFLINE.assets[path];
  if (!hash) return;
  event.respondWith((async () => {
    const cache = await caches.open(ASSETS);
    const key = new URL(path, base);
    key.searchParams.set('asset', hash);
    const cached = await cachedImage(cache, key.href, hash);
    if (cached) return cached;
    try {
      const mapped = SCHAssets.path(path);
      const response = await fetch(!external && mapped!==path ? mapped : event.request);
      if (response.ok) {
        const saving = cache.put(key.href, response.clone()).catch(() => {});
        event.waitUntil(saving);
        if (assetIndex) assetIndex.then(index => index.set(hash, key.href));
      }
      return response;
    } catch {
      return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="700" height="100"><rect width="100%" height="100%" fill="#f4f5f7"/><text x="20" y="55" font-size="24">오프라인 저장이 필요한 이미지입니다.</text></svg>',
        {status: 200, headers: {'Content-Type': 'image/svg+xml; charset=utf-8', 'X-Dapchigi-Offline-Missing': '1'}});
    }
  })());
});
