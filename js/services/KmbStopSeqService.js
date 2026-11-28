import { gridToWgs84 } from './HkGrid.js';

/**
 * 九巴官網（search.kmb.hk）的站序接口。
 *
 * 為什麼要用它：data.etabus.gov.hk 只給車站 GUID，沒有站牌代號、沒有分段收費，
 * 而且一次要拉 3 MB 的 route-stop 全量表；這支接口一次只回一條路線，
 * 每站直接帶「油塘巴士總站 (LT960)」這種站牌代號與 AirFare（分段收費）。
 * CORS 是 *，瀏覽器可直接呼叫，無需代理。
 *
 * 回傳座標是 HK1980 方格網（X/Y），用 HkGrid 換算成 WGS84。
 */

const ENDPOINT = 'https://search.kmb.hk/KMBWebSite/Function/FunctionRequest.ashx';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 小時
const STORE_PREFIX = 'kmbseq:v2:';

const mem = new Map();
const inflight = new Map();

function cleanName(cname, cLocation) {
  const raw = String(cname ?? '').trim();
  const stripped = raw.replace(/\s*\([A-Za-z0-9]{4,8}\)\s*$/, '').trim();
  return stripped || String(cLocation ?? '').trim() || raw;
}

function codeOf(cname) {
  const m = String(cname ?? '').match(/\(([A-Za-z0-9]{4,8})\)\s*$/);
  return m ? m[1].toUpperCase() : '';
}

function parseStops(payload) {
  const rows = payload?.data?.routeStops;
  if (!Array.isArray(rows) || !rows.length) return null;

  const out = [];
  for (const r of rows) {
    const x = Number(r?.X);
    const y = Number(r?.Y);
    const pt = gridToWgs84(x, y);
    if (!pt) continue;
    const name = cleanName(r?.CName, r?.CLocation);
    if (!name) continue;
    const fare = Number(r?.AirFare) || 0;
    out.push({
      id: codeOf(r?.CName) || String(r?.BSICode ?? '') || name,
      code: codeOf(r?.CName),
      name,
      lat: pt.lat,
      lng: pt.lng,
      fare: fare > 0 ? fare : 0,
      seq: Number(r?.Seq) || 0,
    });
  }
  if (out.length < 2) return null;

  out.sort((a, b) => a.seq - b.seq);
  // 去重（同一個站牌偶爾會重覆出現在終點前後）
  const dedup = [];
  for (const s of out) {
    const last = dedup[dedup.length - 1];
    if (last && last.id === s.id) continue;
    dedup.push(s);
  }
  return dedup;
}

function readCache(key) {
  try {
    const raw = globalThis.localStorage?.getItem(STORE_PREFIX + key);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj?.at || Date.now() - obj.at > CACHE_TTL_MS) return null;
    return Array.isArray(obj.stops) && obj.stops.length >= 2 ? obj.stops : null;
  } catch {
    return null;
  }
}

function writeCache(key, stops) {
  try {
    globalThis.localStorage?.setItem(STORE_PREFIX + key, JSON.stringify({ at: Date.now(), stops }));
  } catch {
    /* 配額不足就只用記憶體快取 */
  }
}

export class KmbStopSeqService {
  /** @param {{timeoutMs?: number}} [opts] */
  constructor({ timeoutMs = 12000 } = {}) {
    this.timeoutMs = timeoutMs;
  }

  /**
   * 取一條路線（指定方向）的完整站序。
   * @param {string} route 例如 '214'
   * @param {'1'|'2'|1|2} bound 1=去程（O），2=回程（I）
   * @param {string|number} [serviceType] 預設 '1'
   * @returns {Promise<Array<{id:string,code:string,name:string,lat:number,lng:number,fare:number}>>}
   */
  async get(route, bound, serviceType = '1') {
    const r = String(route ?? '').trim();
    if (!r) return [];
    const b = String(bound ?? '1').replace('O', '1').replace('I', '2');
    const st = String(serviceType ?? '1');
    const key = `${r}|${b}|${st}`;

    if (mem.has(key)) return mem.get(key);
    const cached = readCache(key);
    if (cached) {
      mem.set(key, cached);
      return cached;
    }
    if (inflight.has(key)) return inflight.get(key);

    const job = (async () => {
      const url = `${ENDPOINT}?action=getstops&route=${encodeURIComponent(r)}&bound=${b}&serviceType=${encodeURIComponent(st)}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      try {
        const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        // 這個舊接口有時會包一層 JSONP/HTML，寬鬆取 JSON 主體
        const json = JSON.parse(text);
        const stops = parseStops(json);
        if (!stops) throw new Error('no routeStops');
        mem.set(key, stops);
        writeCache(key, stops);
        return stops;
      } catch (e) {
        console.warn('[KmbSeq] failed', key, e?.message ?? e);
        mem.set(key, []);
        return [];
      } finally {
        clearTimeout(timer);
        inflight.delete(key);
      }
    })();

    inflight.set(key, job);
    return job;
  }

  /* ------------------------------------------------------------------ */
  /* 由「上車站／落車站」找出實際乘車區間的站序                          */
  /* ------------------------------------------------------------------ */

  /**
   * @param {{route:string, serviceType?:string|number,
   *   boardName?:string|null, alightName?:string|null,
   *   boardLoc?:{lat:number,lng:number}|null, alightLoc?:{lat:number,lng:number}|null}} p
   * @returns {Promise<Array|null>} 上車站→落車站（含頭尾）的站序；對不上回 null
   */
  async ride({ route, serviceType, boardName, boardLoc, alightName, alightLoc }) {
    const routeCode = normalizeRoute(route);
    if (!routeCode) return null;
    try {
      const [b1, b2] = await Promise.all([
        this.get(routeCode, '1', serviceType ?? '1'),
        this.get(routeCode, '2', serviceType ?? '1'),
      ]);

      let best = null;
      for (const seq of [b1, b2]) {
        if (!Array.isArray(seq) || seq.length < 2) continue;
        const board = findStop(seq, boardName, boardLoc);
        const alight = findStop(seq, alightName, alightLoc);
        let score = 0;
        if (board.index >= 0) score += board.byName ? 2 : 1;
        if (alight.index >= 0) score += alight.byName ? 2 : 1;
        if (board.index >= 0 && alight.index > board.index) score += 4;
        // 同名（例如「坑口站」在兩個方向都有）時，用座標距離再分高下
        score -= Math.min(2, (board.dist + alight.dist) / 2000);
        if (!best || score > best.score) best = { score, seq, board: board.index, alight: alight.index };
      }

      if (!best || best.board < 0 || best.alight <= best.board) return null;
      const span = best.seq.slice(best.board, best.alight + 1).map((st) => ({ ...st }));
      if (span.length < 2) return null;

      // 分段收費只在「收費分界站」出現，跟九巴官網的列表一致
      let prevFare = -1;
      for (const st of span) {
        if (st.fare === prevFare) st.fare = 0;
        prevFare = st.fare || prevFare;
      }
      return span;
    } catch {
      return null;
    }
  }
}

/**
 * 站名比對的三層退讓：
 *  1. 去掉括號（中英括號都算）與空白的完全相等
 *  2. 一邊是另一邊的前綴／包含（例如「香港科技大學」對「香港科技大學(南)」）
 *  3. 座標最近（3 km 內），處理站名整個被改寫的情況
 */
function findStop(seq, name, loc) {
  const target = normName(name);
  if (target) {
    let hit = -1;
    seq.forEach((st, i) => {
      if (hit < 0 && normName(st.name) === target) hit = i;
    });
    if (hit >= 0) return { index: hit, byName: true, dist: 0 };

    const loose = [];
    seq.forEach((st, i) => {
      const m = normName(st.name);
      if (!m) return;
      if (m.length >= 2 && target.length >= 2 && (m.startsWith(target) || target.startsWith(m) || m.includes(target) || target.includes(m))) {
        loose.push(i);
      }
    });
    if (loose.length) {
      const pick = nearestOf(seq, loose, loc);
      return { index: pick.index, byName: true, dist: pick.dist };
    }
  }
  const near = nearestOf(seq, seq.map((_, i) => i), loc);
  return { index: near.dist <= 3000 ? near.index : -1, byName: false, dist: near.dist };
}

function nearestOf(seq, idxs, loc) {
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) {
    return { index: idxs[0] ?? -1, dist: Infinity };
  }
  const rad = (d) => (d * Math.PI) / 180;
  let index = -1;
  let dist = Infinity;
  for (const i of idxs) {
    const st = seq[i];
    const dy = (st.lat - loc.lat) * 111320;
    const dx = (st.lng - loc.lng) * 111320 * Math.cos(rad(loc.lat));
    const d = Math.hypot(dx, dy);
    if (d < dist) {
      dist = d;
      index = i;
    }
  }
  return { index, dist };
}

function normName(v) {
  return String(v ?? '')
    .replace(/[（(][^()（）]*[)）]/g, '')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[·\-–—]/g, '')
    .trim()
    .toUpperCase();
}

function normalizeRoute(v) {
  return String(v ?? '')
    .replace(/號巴士/gi, '')
    .replace(/\s+/g, '')
    .replace(/^巴士|^九巴|^小巴/gi, '')
    .trim();
}
