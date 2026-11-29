export const CONFIG = {
  // 應用版本：設定頁會顯示，並與 index.html 的 ?v= / sw.js 的 CACHE 保持一致
  appVersion: 'v66',
  appVersionDate: '2026-11-29',
  // 快取名稱（sw.js 內為字面值，兩邊要保持一致；設定頁用它算 3D 圖磚快取大小）
  cacheNames: { app: 'teiji-hk-v66', tiles: 'teiji-3d-tiles-v1' },

  // true = 啟用多模式動態最短時間規劃；false = 透過後端代理調用 Wheels Router
  useRealTransitApi: true,

  // 步行速度（米/分鐘）
  walkingSpeed: 80,

  // 合理步行上限（米）：超過此距離不建議純步行或步行接駁，改搭巴士／小巴／港鐵
  maxReasonableWalkMeters: 950,

  // 生成最遲出發前的提醒（分鐘）
  notificationLeads: [10, 5, 0],

  // 預設起點（當無法獲取 GPS 時使用）
  defaultOrigin: { name: '油塘', lat: 22.2977, lng: 114.2372 },

  // 九巴靜態路網快取有效期（毫秒，預設 24 小時）
  kmbStaticCacheTtlMs: 24 * 60 * 60 * 1000,

  // 香港官方 API 與開源地圖端點
  // 地圖.gov.hk（地政總署 GeoInfo Map）位置搜尋：免 key、CORS *、回傳 HK1980 x/y
  // 注意：主機是 www.map.gov.hk，不是 geodata.gov.hk（後者根本解析不到）
  hkGeoDataSearchApi: 'https://www.map.gov.hk/gs/api/v1.0.0/locationSearch',
  // 地政總署「地址查詢服務」(ALS)：全港門牌／大廈官方地址庫，免 key、支援 CORS（XML）
  alsLookupApi: 'https://www.als.gov.hk/lookup',
  // Photon（komoot，基於 OSM）：POI／街道名稱，免 key、支援 CORS（JSON）
  photonApi: 'https://photon.komoot.io',
  photonReverseApi: 'https://photon.komoot.io/reverse',
  // 只查香港範圍（west,south,east,north）
  hkBBox: [113.82, 22.13, 114.46, 22.57],
  // 地圖.gov.hk 沒有公開的逆地理端點（locationReverse 回 404），逆地理只用 Photon
  hkGeoDataRevApi: null,
  mtrApi: 'https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php',
  kmbApi: 'https://data.etabus.gov.hk/v1/transport/kmb',
  // Local dev proxy (server.js). Browser calls this to avoid KMB CORS.
  kmbProxyBase: '/api/kmb',
  lrtScheduleApi: 'https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule',
  lrtProxyBase: '/api/lrt',
  lrtRoutesCsv: 'data/lrt/light_rail_routes_and_stops.csv',
  lrtGraphJson: 'data/lrt/graph.json',
  nominatimApi: 'https://nominatim.openstreetmap.org/search',
  osrmWalkApi: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
  // 公開 CORS 代理（多數已失效：corsproxy.io 要 key、allorigins 對雙重編碼回 400）
  corsProxies: ['https://api.allorigins.win/raw?url='],
  // 搜尋／規劃用的資料源全部自帶 CORS，預設不再經代理，免得每次失敗都在 console 噴錯
  corsProxyEnabled: false,
  // 某資料源連續失敗後，暫時跳過（毫秒）
  sourceFailureCooldownMs: 5 * 60 * 1000,

  // ── 3D 沿路預覽（地政總署「可視化三維地圖」+ Cesium 3D Tiles）────────────
  // 圖磚服務由 Lands Department 提供，僅在按下「3D 沿路預覽」時才載入。
  // 公開示範 key 有 100 併發使用者上限，正式上線前請以電郵向 3dmap@landsd.gov.hk
  // 申請專用 key，並填入 apiKey。
  hk3d: {
    cesiumBaseUrl: 'https://cdn.jsdelivr.net/npm/cesium@1.128.0/Build/Cesium/',
    tilesetUrl: 'https://data.map.gov.hk/api/3d-data/3dtiles/f2/tileset.json',
    // 地政總署 API 文件中的示範 key（僅供開發測試）
    demoTilesetKey: '3967f8f365694e0798af3e7678509421',
    // 你的專用 key；設定後會覆蓋 demoTilesetKey
    apiKey: null,
    attribution: '© 地政總署 Lands Department, HKSARG',
    // 3D 人物模型：null = 使用內建 assets/models/avatar-stick.glb
    avatarUrl: null,
    avatarHeightMeters: 1.75,
    // 內建模型以米建模，原始高度 1.75 m
    avatarNativeHeight: 1.75,
    // 相機是否跟著行進方向轉（false = 鎖定正北，畫面不會一路旋轉）
    cameraFollowHeading: false,
    // 貼地補正（米）：地政總署 3D 圖磚不含車道路面，直接貼圖磚表面看起來
    // 會浮在景物上方，略為下壓可以貼回畫面上的路邊
    pathOffset: 0.85,
    // 完全取不到地形高度時的懸浮高度（避免整條線埋進地底）
    floatingPathOffset: 26,
    // 播放速度滑桿：0–100 以指數映射 speedMin → speedMax
    speedMin: 0.02,
    speedMax: 1,
    speedDefault: 0.35,
  },
};
