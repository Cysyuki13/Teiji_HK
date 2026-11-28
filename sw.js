const CACHE = 'teiji-hk-v61';

// 3D 圖磚（地政總署）另存一個 cache：看過的路段第二次開 3D 預覽幾乎即時貼地，
// 不用重新下載 2–8 MB。上限約 1,800 個圖磚，超出時清掉最舊的一批。
const TILE_CACHE = 'teiji-3d-tiles-v1';
const TILE_MAX = 1800;
const TILE_HOST = 'data.map.gov.hk';
let tileWrites = 0;

async function trimTileCache() {
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  if (keys.length <= TILE_MAX) return;
  const drop = keys.length - TILE_MAX;
  await Promise.all(keys.slice(0, drop).map((k) => cache.delete(k)));
}
const ASSETS = [
  './',
  './index.html',
  './manifest.json?v=61',
  './css/main.css?v=61',
  './css/components.css?v=61',
  './css/route3d.css?v=61',
  './js/app.js?v=61',
  './js/config.js?v=61',
  './js/ui/Route3DPreview.js?v=61',
  './assets/models/avatar-stick.glb',
  './js/services/RouteGeometryService.js?v=61',
  './js/services/RoutePlanningService.js?v=61',
  './js/services/PlaceAutocompleteService.js?v=61',
  './js/services/HkGrid.js?v=61',
  './js/services/KmbStopSeqService.js?v=61',
  './js/services/CorsFetchService.js?v=61',
  './js/data/hkStations.js?v=61',
  './icons/icon-192.png?v=61',
  './icons/icon-512.png?v=61',
  './icons/icon-192-maskable.png?v=61',
  './icons/icon-512-maskable.png?v=61',
  './icons/modes/mtr.svg',
  './icons/modes/kmb.svg',
  './icons/modes/walk.svg',
  './icons/modes/taxi.svg',
  './icons/modes/minibus.svg',
  './icons/modes/lrt.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
          keys
            .filter((k) => k !== CACHE && k !== TILE_CACHE)
            .map((k) => caches.delete(k))
        )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;

  const url = new URL(e.request.url);

  // 3D 圖磚走獨立快取（跨域資源，必須由 SW 主動存）
  if (url.hostname === TILE_HOST && url.pathname.startsWith('/api/3d-data/')) {
    e.respondWith(
      (async () => {
        const cache = await caches.open(TILE_CACHE);
        const hit = await cache.match(e.request);
        if (hit) return hit;
        const res = await fetch(e.request).catch(() => null);
        if (!res || !res.ok) {
          return res || new Response('Offline', { status: 503, statusText: 'Offline' });
        }
        cache.put(e.request, res.clone());
        tileWrites += 1;
        if (tileWrites % 120 === 0) trimTileCache();
        return res;
      })()
    );
    return;
  }

  // 僅處理同源靜態資源；其他外部 API 交由瀏覽器原生 fetch 處理
  if (url.origin !== self.location.origin) return;

  // 程式碼／頁面走 network-first：保證每次改版都拿到新檔（避免桌機版一直用舊 UI）
  const isCode =
    e.request.mode === 'navigate' || /\.(html|js|css|json)$/i.test(url.pathname);

  if (isCode) {
    e.respondWith(
      (async () => {
        try {
          const res = await fetch(e.request);
          if (res && res.ok) {
            const cache = await caches.open(CACHE);
            cache.put(e.request, res.clone());
          }
          return res;
        } catch {
          const cached = await caches.match(e.request);
          return cached || new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  // 圖示、模型等資源走 cache-first
  e.respondWith(
    caches.match(e.request).then((cached) => {
      if (cached) return cached;
      return fetch(e.request).catch(() => new Response('Offline', { status: 503, statusText: 'Offline' }));
    })
  );
});

// 設定頁用：清除 3D 圖磚快取 / 立即套用新版本
self.addEventListener('message', (e) => {
  const type = e.data && e.data.type;
  if (type === 'CLEAR_TILE_CACHE') {
    e.waitUntil(caches.delete(TILE_CACHE));
  }
  if (type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
