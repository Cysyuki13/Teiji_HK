const CACHE = 'teiji-hk-v66';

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
  './manifest.json',
  'css/components.css',
  'css/main.css',
  'css/route3d.css',
  'js/app.js',
  'js/config.js',
  'js/controllers/AppController.js',
  'js/core/EventEmitter.js',
  'js/data/hkMapGeometry.js',
  'js/data/hkPlacesDb.js',
  'js/data/hkStations.js',
  'js/models/CalendarEvent.js',
  'js/models/Itinerary.js',
  'js/models/Location.js',
  'js/models/RouteSegment.js',
  'js/models/TransportMode.js',
  'js/services/CorsFetchService.js',
  'js/services/DepartureCalculator.js',
  'js/services/EtaService.js',
  'js/services/EventService.js',
  'js/services/HkGrid.js',
  'js/services/KmbEtaService.js',
  'js/services/KmbStopSeqService.js',
  'js/services/LrtEtaService.js',
  'js/services/MtrEtaService.js',
  'js/services/NotificationService.js',
  'js/services/PlaceAutocompleteService.js',
  'js/services/RouteGeometryService.js',
  'js/services/RoutePlanningService.js',
  'js/services/RuntimeEnv.js',
  'js/services/SettingsService.js',
  'js/services/StorageService.js',
  'js/services/UnifiedTransitEtaService.js',
  'js/ui/EventDetailView.js',
  'js/ui/EventFormView.js',
  'js/ui/EventListView.js',
  'js/ui/HKMapView.js',
  'js/ui/LoadingView.js',
  'js/ui/LocationAutocompleteView.js',
  'js/ui/Route3DPreview.js',
  'js/ui/SettingsView.js',
  './assets/models/avatar-stick.glb',
  './icons/app-icon-source.png',
  './icons/favicon-32.png',
  './icons/icon-180.png',
  './icons/icon-192-maskable.png',
  './icons/icon-192.png',
  './icons/icon-512-maskable.png',
  './icons/icon-512.png',
  './icons/modes/kmb.svg',
  './icons/modes/lrt.svg',
  './icons/modes/minibus.svg',
  './icons/modes/mtr.svg',
  './icons/modes/taxi.svg',
  './icons/modes/walk.svg'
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
