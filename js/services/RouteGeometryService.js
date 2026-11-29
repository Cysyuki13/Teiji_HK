/**
 * RouteGeometryService
 * 將 Itinerary（只含站點與時長）還原成可供 3D 沿路動畫使用的連續折線。
 *
 * 幾何來源優先次序：
 *  1. 港鐵／輕鐵：用 hkStations.js 的路段圖（BFS）重建逐站折線
 *  2. 步行：OSRM foot（已在本專案使用，支援 CORS）
 *  3. 巴士／小巴：OSRM driving，途經「上車站 → 下車站」作約束，避免直線切過海港
 *  4. 全部失敗：以帶弧度的二次曲線作視覺替代（不會中斷預覽）
 *
 * 幾何只用作視覺呈現，班次與時間仍以 Itinerary 的 segment 為準。
 */
import {
  HK_MTR_STATIONS,
  HK_MTR_LINE_EDGES,
  HK_LRT_STOPS,
  HK_LRT_EDGES,
} from '../data/hkStations.js';
import { HK_PLACES_DB } from '../data/hkPlacesDb.js';

export const ROUTE_MODE_COLORS = {
  walk: '#c8c9cb',
  mtr: '#d8a24a',
  bus: '#d0834f',
  minibus: '#86a06f',
  lrt: '#c45c26',
  taxi: '#8b8d90',
};

// 行車與步行用不同的路由服務：
// - project-osrm.org 的「foot」其實是汽車 profile（4.3 km 的步行回 48 km/h），
//   所以步行改走 routing.openstreetmap.de 的 routed-foot，兩者 CORS 都是 *
const OSRM_BASES = {
  driving: 'https://router.project-osrm.org/route/v1/driving',
  foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
};
const VALHALLA_URL = 'https://valhalla1.openstreetmap.de/route';
const CACHE = new Map(); // key -> Promise<coords>
const MAX_POINTS_PER_LEG = 380;

/** 繞路上限：實走距離 / 站與站直線總和，超過就視為引擎繞了一大圈 */
const DETOUR_MAX = 1.6;
const FOOT_DETOUR_MAX = 2.6;

const norm = (name) =>
  String(name ?? '')
    .replace(/\s+/g, '')
    .replace(/[（(].*?[)）]/g, '')
    .replace(/站$/, '')
    .trim();

/* ------------------------------------------------------------------ */
/* Lookups                                                             */
/* ------------------------------------------------------------------ */

let _lookup = null;

function lookup() {
  if (_lookup) return _lookup;

  const mtrByCode = new Map();
  const mtrByName = new Map();
  for (const s of HK_MTR_STATIONS) {
    mtrByCode.set(s.code, s);
    if (!mtrByName.has(norm(s.name))) mtrByName.set(norm(s.name), s);
  }

  const lrtByCode = new Map();
  const lrtByName = new Map();
  for (const s of HK_LRT_STOPS) {
    lrtByCode.set(s.code, s);
    if (!lrtByName.has(norm(s.name))) lrtByName.set(norm(s.name), s);
  }

  const placeByName = new Map();
  for (const p of HK_PLACES_DB) {
    const key = norm(p.name);
    if (key && !placeByName.has(key)) placeByName.set(key, p);
  }

  _lookup = { mtrByCode, mtrByName, lrtByCode, lrtByName, placeByName };
  return _lookup;
}

/** 以名稱或代碼解析一個座標點（港鐵站／輕鐵站／地點庫） */
export function resolvePoint(name, { isLrt = false } = {}) {
  if (!name) return null;
  const L = lookup();
  const key = norm(name);

  if (isLrt) {
    const hit = L.lrtByName.get(key);
    if (hit) return { lat: hit.lat, lng: hit.lng, name: hit.name };
  }
  const mtr = L.mtrByName.get(key);
  if (mtr) return { lat: mtr.lat, lng: mtr.lng, name: mtr.name };

  const place = L.placeByName.get(key);
  if (place) return { lat: place.lat, lng: place.lng, name: place.name };

  // 後備：包含式比對（例如「旺角（朗豪坊）」→「旺角」）
  for (const [k, v] of L.mtrByName) {
    if (key.includes(k) || k.includes(key)) return { lat: v.lat, lng: v.lng, name: v.name };
  }
  return null;
}

function codeOf(name, isLrt) {
  if (!name) return null;
  const L = lookup();
  const key = norm(name);
  const hit = isLrt ? L.lrtByName.get(key) : L.mtrByName.get(key);
  return hit?.code ?? null;
}

function coordOfCode(code, isLrt) {
  const L = lookup();
  const s = isLrt ? L.lrtByCode.get(code) : L.mtrByCode.get(code);
  return s ? { lat: s.lat, lng: s.lng } : null;
}

/* ------------------------------------------------------------------ */
/* Rail chain (BFS on the segment graph)                               */
/* ------------------------------------------------------------------ */

const GRAPH_CACHE = new Map();

function railAdjacency(lineCode) {
  const cacheKey = lineCode || '__all__';
  if (GRAPH_CACHE.has(cacheKey)) return GRAPH_CACHE.get(cacheKey);

  const edges = lineCode
    ? HK_MTR_LINE_EDGES.filter((e) => e.lineCode === lineCode)
    : HK_MTR_LINE_EDGES;

  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.from)) adj.set(e.from, []);
    if (!adj.has(e.to)) adj.set(e.to, []);
    adj.get(e.from).push(e.to);
    adj.get(e.to).push(e.from);
  }
  GRAPH_CACHE.set(cacheKey, adj);
  return adj;
}

function lrtAdjacency() {
  if (GRAPH_CACHE.has('LRT')) return GRAPH_CACHE.get('LRT');
  const adj = new Map();
  for (const e of HK_LRT_EDGES) {
    if (!adj.has(e.from)) adj.set(e.from, []);
    if (!adj.has(e.to)) adj.set(e.to, []);
    adj.get(e.from).push(e.to);
    adj.get(e.to).push(e.from);
  }
  GRAPH_CACHE.set('LRT', adj);
  return adj;
}

function bfs(adj, start, goal) {
  if (!start || !goal) return null;
  if (start === goal) return [start];
  const prev = new Map([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    if (cur === goal) break;
    for (const next of adj.get(cur) ?? []) {
      if (prev.has(next)) continue;
      prev.set(next, cur);
      queue.push(next);
    }
  }
  if (!prev.has(goal)) return null;
  const chain = [];
  let cur = goal;
  while (cur != null) {
    chain.push(cur);
    cur = prev.get(cur);
  }
  return chain.reverse();
}

function railChain(segment) {
  const isLrt = segment.mode === 'lrt';
  const fromCode = codeOf(segment.from?.name, isLrt);
  const toCode = codeOf(segment.to?.name, isLrt);
  if (!fromCode || !toCode) return null;

  const adj = isLrt ? lrtAdjacency() : railAdjacency(segment.lineCode);
  let chain = bfs(adj, fromCode, toCode);
  if (!chain && !isLrt && segment.lineCode) chain = bfs(railAdjacency(null), fromCode, toCode);
  if (!chain) return null;

  const coords = chain.map((c) => coordOfCode(c, isLrt)).filter(Boolean);
  return coords.length >= 2 ? coords : null;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export function haversine(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function pathDistance(coords) {
  let d = 0;
  for (let i = 1; i < coords.length; i += 1) d += haversine(coords[i - 1], coords[i]);
  return d;
}

/** 帶垂度的一次性替代線（OSRM 不可用時仍可預覽） */
function arcBetween(a, b, bow = 0.16) {
  const dLat = b.lat - a.lat;
  const dLng = b.lng - a.lng;
  const ctrl = {
    lat: (a.lat + b.lat) / 2 - dLng * bow,
    lng: (a.lng + b.lng) / 2 + dLat * bow,
  };
  const out = [];
  const N = 24;
  for (let i = 0; i <= N; i += 1) {
    const t = i / N;
    const u = 1 - t;
    out.push({
      lat: u * u * a.lat + 2 * u * t * ctrl.lat + t * t * b.lat,
      lng: u * u * a.lng + 2 * u * t * ctrl.lng + t * t * b.lng,
    });
  }
  return out;
}

function chaikin(coords, iterations = 2) {
  let pts = coords;
  for (let k = 0; k < iterations; k += 1) {
    if (pts.length < 3) break;
    if (pts.length < 3) break;
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p = pts[i];
      const q = pts[i + 1];
      out.push({ lat: 0.75 * p.lat + 0.25 * q.lat, lng: 0.75 * p.lng + 0.25 * q.lng });
      out.push({ lat: 0.25 * p.lat + 0.75 * q.lat, lng: 0.25 * p.lng + 0.75 * q.lng });
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

/** 依距離重採樣，控制每一段的點數（3D 幾何與貼地取樣成本） */
function resample(coords, maxPoints = MAX_POINTS_PER_LEG) {
  if (coords.length < 2) return coords;
  const total = pathDistance(coords);
  const n = Math.max(2, Math.min(maxPoints, Math.ceil(total / 12) + 2));

  const out = [coords[0]];
  let segIdx = 1;
  let acc = 0;
  let target = total / (n - 1);
  let prev = coords[0];

  while (target < total - 1e-6 && segIdx < coords.length) {
    const a = coords[segIdx - 1];
    const b = coords[segIdx];
    const segLen = haversine(a, b);
    if (acc + segLen >= target) {
      const t = segLen > 0 ? (target - acc) / segLen : 0;
      const p = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
      if (haversine(prev, p) > 1) out.push(p);
      prev = p;
      target += total / (n - 1);
    } else {
      acc += segLen;
      segIdx += 1;
    }
  }
  const last = coords[coords.length - 1];
  if (haversine(out[out.length - 1], last) > 1) out.push(last);
  return out;
}

/* ------------------------------------------------------------------ */
/* OSRM                                                                */
/* ------------------------------------------------------------------ */

function uniqPoints(points) {
  const out = [];
  for (const p of points) {
    if (!p) continue;
    if (out.length && haversine(out[out.length - 1], p) < 35) continue;
    out.push(p);
  }
  return out;
}

async function osrmRoute(profile, points, timeoutMs = 7000) {
  const pts = uniqPoints(points);
  if (pts.length < 2) return null;

  const key = `${profile}|${pts.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|')}`;
  if (CACHE.has(key)) return CACHE.get(key);

  const base = OSRM_BASES[profile] ?? OSRM_BASES.driving;
  const promise = (async () => {
    const path = pts.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
    const url = `${base}/${path}?overview=full&geometries=geojson&continue_straight=false`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
      const json = await res.json();
      const coords = json?.routes?.[0]?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) throw new Error('OSRM empty');
      return coords.map(([lng, lat]) => ({ lat, lng }));
    } finally {
      clearTimeout(timer);
    }
  })();

  CACHE.set(key, promise);
  try {
    return await promise;
  } catch (e) {
    CACHE.delete(key);
    return null;
  }
}

/**
 * 步行幾何：優先 Valhalla 的 pedestrian costing。
 * 它會把「盡量走路面以外的人行道／行人路」寫進成本（use_roads 越低越依賴行人路），
 * 而 OSRM 的 foot 只看最短，常把你放回馬路中線。取不到才退回 routed-foot。
 */
function decodePolyline6(str) {
  const out = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < str.length) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    out.push({ lat: lat / 1e6, lng: lng / 1e6 });
  }
  return out;
}

async function valhallaFootRoute(a, b, timeoutMs = 7000) {
  const key = `valhalla|${a.lat.toFixed(5)},${a.lng.toFixed(5)}|${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;
  if (CACHE.has(key)) return CACHE.get(key);

  const promise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(VALHALLA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          locations: [
            { lat: a.lat, lon: a.lng },
            { lat: b.lat, lon: b.lng },
          ],
          costing: 'pedestrian',
          costing_options: { pedestrian: { use_roads: 0.3, use_ferry: 0, walking_speed: 4.8 } },
          shape_format: 'geojson',
        }),
      });
      if (!res.ok) throw new Error(`valhalla HTTP ${res.status}`);
      const json = await res.json();
      const shapes = (json?.trip?.legs ?? []).map((l) => l.shape).filter(Boolean);
      if (!shapes.length) throw new Error('valhalla empty');
      const out = [];
      for (const sh of shapes) {
        const pts = Array.isArray(sh)
          ? sh.map(([lng, lat]) => ({ lat, lng }))
          : typeof sh === 'string'
            ? decodePolyline6(sh)
            : [];
        for (const pt of pts) {
          if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
          const last = out[out.length - 1];
          if (last && haversine(last, pt) < 2) continue;
          out.push(pt);
        }
      }
      return out.length >= 2 ? out : null;
    } finally {
      clearTimeout(timer);
    }
  })();

  CACHE.set(key, promise);
  try {
    return await promise;
  } catch (e) {
    CACHE.delete(key);
    return null;
  }
}

/**
 * 逐點檢查的替代方案：不再「把所有中途站硬塞給引擎」。
 *
 * 舊做法把上車站→每一個中途站→落車站整串丟給 OSRM，只要其中一站是對面
 * 行車線的巴士站（例如牛池灣轉車站兩邊），引擎就必須繞一大圈去「經過」它，
 * 畫出來就是無故轉圈、走遠再折返。
 *
 * 現在改成：
 *  1. 以 window 個點（預設 4，即 3 段）為一次查詢，先看整段的繞路比；
 *  2. 繞路比合格（<= 1.6）才採用，否則把該視窗拆成逐段查；
 *  3. 逐段仍不合格（對面線、站牌在迴旋處內、單程路盡頭）就改用短弧線接上，
 *     寧可少一段路形，也不要畫出 2 公里的大圈；
 *  4. 最後統一清掉折返形成的閉環（見 trimLoops）。
 * 全程只依賴座標與 API 回傳的距離，不含任何路線號或固定路徑。
 */
function straightSum(pts) {
  let d = 0;
  for (let i = 1; i < pts.length; i += 1) d += haversine(pts[i - 1], pts[i]);
  return d;
}

function detourRatio(coords, pts) {
  const straight = straightSum(pts);
  const routed = pathDistance(coords);
  return straight > 40 ? routed / straight : 1;
}

/**
 * 清掉繞圈：若後面的點回到前面某一點附近（< closeM），而且中間沿線走了
 * 超過 backM，同時整個迴圈都擠在 radiusCap 之內，就判定是「原地兜圈」並剪掉。
 * radiusCap 是關鍵——山上（清水灣道）的髮夾彎兩條車道只隔十幾米，
 * 但整段會不斷向外延伸，不會被誤剪。
 */
function bearing(a, b) {
  const y = Math.sin(((b.lng - a.lng) * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180);
  const x =
    Math.cos((a.lat * Math.PI) / 180) * Math.sin((b.lat * Math.PI) / 180) -
    Math.sin((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) *
      Math.cos(((b.lng - a.lng) * Math.PI) / 180);
  return Math.atan2(y, x);
}

/** 沿線累積轉向角（度）：判斷「兜了一個圈」比判斷單一轉角可靠 */
function cumTurn(coords) {
  let total = 0;
  for (let i = 1; i < coords.length - 1; i += 1) {
    const a = bearing(coords[i - 1], coords[i]);
    const b = bearing(coords[i], coords[i + 1]);
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    total += d;
  }
  return (total * 180) / Math.PI;
}

/**
 * 是否「原地兜圈」：路線走了很長，但起終點幾乎沒前進，而且累積轉向接近一整圈。
 * 真正穿山越嶺的髮夾彎雖然轉向也大，但一路向北推進（net 不會小），所以不會誤判。
 */
function looksLikeLoop(coords) {
  if (coords.length < 6) return false;
  const path = pathDistance(coords);
  const net = haversine(coords[0], coords[coords.length - 1]);
  const turn = Math.abs(cumTurn(coords));
  return path > 260 && turn > 200 && net < path * 0.45;
}

function trimLoops(coords, { closeM = 18, backM = 150, radiusCap = 240 } = {}) {
  if (coords.length < 5) return coords;
  const out = [coords[0]];
  const cum = [0];
  for (let i = 1; i < coords.length; i += 1) {
    const p = coords[i];
    for (let j = out.length - 4; j >= 0; j -= 1) {
      if (haversine(out[j], p) >= closeM) continue;
      const along = cum[cum.length - 1] - cum[j];
      if (along <= backM) continue;
      let spread = 0;
      for (let k = j; k < out.length; k += 1) spread = Math.max(spread, haversine(out[j], out[k]));
      if (spread > radiusCap) continue;
      // 髮夾彎與兜圈的差別：兜圈回到 j 之後仍朝同一個方向走；髮夾彎是掉頭。
      if (j + 1 < out.length) {
        const outBearing = bearing(out[j], out[j + 1]);
        const inBearing = bearing(out[out.length - 2] ?? out[j], p);
        const diff = Math.abs(((outBearing - inBearing + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 180 / Math.PI;
        // diff 是「方向差」：180 表示完全反向（髮夾），0 表示同向（兜圈）
        if (diff > 100) continue;
      }
      out.length = j + 1;
      cum.length = j + 1;
      break;
    }
    const last = out[out.length - 1];
    const step = haversine(last, p);
    if (step > 3) {
      out.push(p);
      cum.push(cum[cum.length - 1] + step);
    } else if (step > 0.5) {
      out[out.length - 1] = p;
    }
  }
  return out;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * @param {'driving'|'foot'} profile
 * @param {{lat:number,lng:number}[]} points 站序／端點座標
 * @param {{maxRatio?:number, window?:number}} [opts]
 */
async function routeValidated(profile, points, opts = {}) {
  const maxRatio = opts.maxRatio ?? DETOUR_MAX;
  const window = Math.max(3, opts.window ?? 4);
  const pts = uniqPoints(points);
  if (pts.length < 2) return null;

  const slices = [];
  if (pts.length <= window) slices.push(pts);
  else {
    for (let i = 0; i < pts.length - 1; i += window - 1) {
      const part = pts.slice(i, Math.min(pts.length, i + window));
      if (part.length >= 2) slices.push(part);
    }
  }

  const parts = await mapLimit(slices, 3, async (sl) => {
    const whole = await osrmRoute(profile, sl);
    if (whole && detourRatio(whole, sl) <= maxRatio && !looksLikeLoop(whole)) return whole;

    // 整個視窗不合格（繞路太遠或原地兜圈）：逐段驗，逐段也不合格就用短弧線
    const rebuilt = [];
    for (let k = 1; k < sl.length; k += 1) {
      const pair = [sl[k - 1], sl[k]];
      const one = await osrmRoute(profile, pair);
      if (one && detourRatio(one, pair) <= maxRatio && !looksLikeLoop(one)) rebuilt.push(one);
      else rebuilt.push(arcBetween(pair[0], pair[1], 0.03));
    }
    return rebuilt.flat();
  });

  const out = [];
  for (const part of parts) {
    if (!part) continue;
    for (const c of part) {
      const last = out[out.length - 1];
      if (last && haversine(last, c) < 2) continue;
      out.push(c);
    }
  }
  if (out.length < 2) return null;
  return trimLoops(out);
}

/* ------------------------------------------------------------------ */
/* Leg building                                                        */
/* ------------------------------------------------------------------ */

function locationPoint(loc) {
  const lat = Number(loc?.lat);
  const lng = Number(loc?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  return resolvePoint(loc?.name);
}

/**
 * 有些路線來源（個別轉乘組合、API 暫時失效）只帶 viaStops 或整批沒有站序，
 * 3D 左側站表就沒東西可顯示。這裡用「上車站 + 中途站 + 落車站」補回一條站序，
 * 至少讓使用者知道現在走到哪一站；補不出來的就只有起訖兩站。
 */
export function fallbackStopList(segment) {
  if (segment.routeStops?.length >= 2) return segment.routeStops;
  if (!['bus', 'minibus', 'mtr', 'lrt'].includes(segment.mode)) return null;

  const pts = [];
  const push = (name, lat, lng, id) => {
    const n = String(name ?? '').trim();
    if (!n) return;
    if (pts.length && pts[pts.length - 1].name === n) return;
    const la = Number(lat);
    const ln = Number(lng);
    pts.push({ name: n, lat: Number.isFinite(la) ? la : NaN, lng: Number.isFinite(ln) ? ln : NaN, id: id ?? null });
  };

  push(segment.boardStop ?? segment.from?.name, segment.from?.lat, segment.from?.lng, segment.boardStopId ?? '__board');
  for (const st of segment.viaStops ?? []) push(st.name, st.lat, st.lng, st.id ?? null);
  push(segment.alightStop ?? segment.to?.name, segment.to?.lat, segment.to?.lng, segment.alightStopId ?? '__alight');

  const usable = pts.filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lng));
  return usable.length >= 2 ? usable : null;
}

async function legCoords(segment) {
  const isLrt = segment.mode === 'lrt';
  const a = locationPoint(segment.from);
  const b = locationPoint(segment.to);
  if (!a || !b) return null;

  if (segment.mode === 'mtr' || isLrt) {
    return railChain(segment) ?? arcBetween(a, b, 0.06);
  }

  if (!segment.isTransit()) {
    const vh = await valhallaFootRoute(a, b);
    if (vh && detourRatio(vh, [a, b]) <= FOOT_DETOUR_MAX && !looksLikeLoop(vh)) {
      return trimLoops(vh);
    }
    const walk = await routeValidated('foot', [a, b], { maxRatio: FOOT_DETOUR_MAX });
    return walk ?? arcBetween(a, b, 0.12);
  }

  const board = resolvePoint(segment.boardStop, { isLrt });
  const alight = resolvePoint(segment.alightStop, { isLrt });

  // 巴士／小巴：把路線的每一個中途站（依站序）都當成途經點，
  // 這樣 214 之類的路線會真的逐站沿路走，而不是上車站→下車站一條直線。
  const midStops = segment.viaStops?.length
    ? segment.viaStops
    : (segment.routeStops ?? []).slice(1, -1);
  const via = (midStops ?? [])
    .map((st) => {
      const lat = Number(st?.lat);
      const lng = Number(st?.lng);
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng, name: st.name } : null;
    })
    .filter(Boolean);
  const chain = [a, ...via, b].filter(Boolean);
  const drive = await routeValidated('driving', chain, { window: 4, maxRatio: DETOUR_MAX });
  if (drive) return drive;

  // 連中途站圖都拿不到時，退化成「逐站連線 + 弧度」的視覺替代
  if (via.length) {
    const fallback = [];
    for (const p of [a, ...via, b]) {
      const seg = arcBetween(fallback[fallback.length - 1] ?? p, p, 0.02);
      for (const c of seg) {
        if (fallback.length && haversine(fallback[fallback.length - 1], c) < 1) continue;
        fallback.push(c);
      }
    }
    if (fallback.length >= 2) return fallback;
  }

  return arcBetween(a, b, 0.1);
}

/**
 * @param {object} itinerary
 * @param {{ originName?: string, destName?: string }} [meta]
 */
export async function buildRouteGeometry(itinerary, meta = {}) {
  const segments = itinerary?.segments ?? [];
  const jobs = segments.map((s) => legCoords(s).catch(() => null));
  const rawCoords = await Promise.all(jobs);

  const legs = [];
  let cursor = 0;
  let totalMinutes = 0;

  segments.forEach((seg, idx) => {
    const coords = rawCoords[idx];
    if (!coords || coords.length < 2) return;

    // 巴士／小巴逐站串接後點數較多，放寬上限以免把站與站之間的轉角削平
    const maxPts = seg.mode === 'bus' || seg.mode === 'minibus' ? 640 : MAX_POINTS_PER_LEG;
    // 引擎回傳的折線本身已夠密，再平滑只會把清水灣道髮夾彎、迴旋處內圈削成捷徑，
    // 看起來就是「路線穿過樹林／切過迴旋處」。所以交通段完全不平滑，步行只平滑一次。
    const smoothed = resample(chaikin(coords, seg.isTransit() ? 0 : 1), maxPts);
    const distance = pathDistance(smoothed);
    if (distance < 20) return;

    const minutes = Math.max(0, Number(seg.duration) || 0);
    const wait = Math.max(0, Number(seg.waitTime) || 0);

    legs.push({
      mode: seg.mode,
      color: ROUTE_MODE_COLORS[seg.mode] ?? '#8b8d90',
      label: legLabel(seg),
      fromName: seg.from?.name ?? '',
      toName: seg.to?.name ?? '',
      route: seg.route ?? null,
      isTransit: !!seg.isTransit?.(),
      routeStops: fallbackStopList(seg),
      viaStops: seg.viaStops ?? null,
      boardStopId: seg.boardStopId ?? null,
      alightStopId: seg.alightStopId ?? null,
      coordinates: smoothed,
      distance,
      minutes,
      waitMinutes: wait,
      startDistance: cursor,
      endDistance: cursor + distance,
      startMinute: totalMinutes,
    });

    cursor += distance;
    totalMinutes += minutes + wait;
  });

  if (!legs.length) {
    throw new Error('路線缺少可用的幾何資料');
  }

  const bbox = legs.reduce(
    (acc, leg) => {
      for (const c of leg.coordinates) {
        acc.minLat = Math.min(acc.minLat, c.lat);
        acc.maxLat = Math.max(acc.maxLat, c.lat);
        acc.minLng = Math.min(acc.minLng, c.lng);
        acc.maxLng = Math.max(acc.maxLng, c.lng);
      }
      return acc;
    },
    { minLat: 90, maxLat: -90, minLng: 180, maxLng: -180 }
  );

  const waypoints = [];
  for (const leg of legs) {
    waypoints.push({ ...leg.coordinates[0], name: leg.fromName, kind: 'via' });
  }
  const lastLeg = legs[legs.length - 1];
  waypoints.push({ ...lastLeg.coordinates[lastLeg.coordinates.length - 1], name: lastLeg.toName, kind: 'end' });
  if (waypoints.length > 1) waypoints[0].kind = 'start';

  return {
    legs,
    waypoints,
    bbox,
    totalDistance: cursor,
    totalMinutes,
    originName: meta.originName ?? legs[0].fromName,
    destName: meta.destName ?? lastLeg.toName,
  };
}

function legLabel(seg) {
  const modeLabel =
    { mtr: '港鐵', bus: '巴士', minibus: '小巴', lrt: '輕鐵', walk: '步行', taxi: '的士' }[seg.mode] ?? seg.mode;
  if (!seg.isTransit?.()) {
    return `${seg.from?.name ?? ''} → ${seg.to?.name ?? ''} · 步行 ${seg.duration ?? 0} 分鐘`.trim();
  }
  const route = seg.route ? `${seg.route} ` : '';
  const stops =
    seg.boardStop && seg.alightStop ? `${seg.boardStop} → ${seg.alightStop}` : `${seg.from?.name ?? ''} → ${seg.to?.name ?? ''}`;
  return `${modeLabel} ${route}${stops} · ${seg.duration ?? 0} 分鐘`.trim();
}
