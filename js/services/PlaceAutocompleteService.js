import { Location } from '../models/Location.js';
import { CONFIG } from '../config.js';
import { HK_MTR_STATIONS, HK_LANDMARKS, HK_KMB_ROUTES_DATA } from '../data/hkStations.js';
import { HK_PLACES_DB } from '../data/hkPlacesDb.js';
import { gridToWgs84 } from './HkGrid.js';
import { fetchJsonWithCorsFallback, fetchTextWithCorsFallback } from './CorsFetchService.js';

/**
 * 香港地點搜尋服務（多源合併 + 相關度排序）
 *
 * 資料來源：
 *  1) 本地庫（零延遲）：港鐵站、地標、內建地點庫、九巴／小巴站
 *  2) 地政總署 ALS 地址查詢服務（www.als.gov.hk）——全港門牌／大廈的官方地址庫，
 *     回傳官方地址 + 座標 + 比對分數（Score），免 key、支援 CORS
 *  3) 地政總署 GeoData Store（geodata.gov.hk）——政府場所／設施
 *  4) Photon（photon.komoot.io，OSM）——POI／街道／商場名，免 key、支援 CORS
 *  5) Nominatim（OSM）——備援
 *
 * 合併規則：同名或相距 < 35 m 視為重複，保留分數較高者；
 * 相關度 = 名稱吻合度 + 來源權重 + 官方比對分數，避免「搜車站卻先出街名」。
 */

const HK = { w: 113.82, s: 22.13, e: 114.46, n: 22.57 };

const SOURCE_LABEL = {
  als: '地政總署地址',
  hkgeo: '政府 GeoData',
  photon: 'OSM POI',
  osm: 'OSM',
};

// 中英對照：本地庫（港鐵站／地點庫）自動產生，另外補常見地區／地標，
// 讓「旺角」也能命中只有英文名的 OSM 結果（Mong Kok），反之亦然。
const DISTRICT_PAIRS = [
  ['中環', 'Central'], ['上環', 'Sheung Wan'], ['西環', 'Sai Wan'], ['堅尼地城', 'Kennedy Town'],
  ['金鐘', 'Admiralty'], ['灣仔', 'Wan Chai'], ['銅鑼灣', 'Causeway Bay'], ['跑馬地', 'Happy Valley'],
  ['北角', 'North Point'], ['鰂魚涌', 'Quarry Bay'], ['太古', 'Tai Koo'], ['筲箕灣', 'Shau Kei Wan'],
  ['柴灣', 'Chai Wan'], ['香港仔', 'Aberdeen'], ['鴨脷洲', 'Ap Lei Chau'], ['赤柱', 'Stanley'],
  ['淺水灣', 'Repulse Bay'], ['薄扶林', 'Pok Fu Lam'], ['山頂', 'The Peak'],
  ['尖沙咀', 'Tsim Sha Tsui'], ['佐敦', 'Jordan'], ['油麻地', 'Yau Ma Tei'], ['旺角', 'Mong Kok'],
  ['太子', 'Prince Edward'], ['深水埗', 'Sham Shui Po'], ['長沙灣', 'Cheung Sha Wan'],
  ['荔枝角', 'Lai Chi Kok'], ['美孚', 'Mei Foo'], ['九龍塘', 'Kowloon Tong'],
  ['樂富', 'Lok Fu'], ['黃大仙', 'W Wong Tai Sin'], ['黃大仙區', 'W Wong Tai Sin'],
  ['鑽石山', 'Diamond Hill'], ['九龍灣', 'Kowloon Bay'], ['牛頭角', 'Ngau Tau Kok'],
  ['觀塘', 'Kwun Tong'], ['藍田', 'Lam Tin'], ['油塘', 'Yau Tong'], ['將軍澳', 'Tseung Kwan O'],
  ['調景嶺', 'Tiu Keng Leng'], ['西貢', 'Sai Kung'], ['沙田', 'Sha Tin'], ['大圍', 'Tai Wai'],
  ['馬鞍山', 'Ma On Shan'], ['大埔', 'Tai Po'], ['粉嶺', 'Fanling'], ['上水', 'Sheung Shui'],
  ['元朗', 'Yuen Long'], ['天水圍', 'Tin Shui Wai'], ['屯門', 'Tuen Mun'], ['荃灣', 'Tsuen Wan'],
  ['葵涌', 'Kwai Chung'], ['青衣', 'Tsing Yi'], ['東涌', 'Tung Chung'], ['機場', 'Airport'],
  ['赤鱲角', 'Chek Lap Kok'], ['大嶼山', 'Lantau'], ['長洲', 'Cheung Chau'], ['南丫島', 'Lamma Island'],
  ['坪洲', 'Peng Chau'], ['西灣河', 'Sai Wan Ho'], ['石硤尾', 'Shek Kip Mei'], ['火炭', 'Fo Tan'],
  ['科學園', 'Science Park'], ['數碼港', 'Cyberport'], ['啟德', 'Kai Tak'], ['何文田', 'Ho Man Tin'],
  ['土瓜灣', 'To Kwa Wan'], ['紅磡', 'Hung Hom'], ['尖東', 'Tsim Sha Tsui East'],
];

const SOURCE_WEIGHT = {
  mtr: 26,
  landmark: 24,
  hkdb: 22,
  kmb: 16,
  als: 20,
  hkgeo: 15,
  photon: 12,
  osm: 6,
};

/** 全形轉半形、去多餘空白、統一大小寫 */
function norm(s) {
  return String(s ?? '')
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** 只留字母數字與中日韓字，用於比對（「旺角站」與「旺角」視為相近） */
function keyOf(s) {
  return norm(s)
    .replace(/(巴士總站|總站|station|terminus|站)$/gu, '')
    .replace(/[\s\-·,，。.()（）'"]/g, '');
}

function isInHK(lat, lng) {
  return lat >= HK.s && lat <= HK.n && lng >= HK.w && lng <= HK.e;
}

/** 名稱吻合度 0–100：完全相同 > 前綴 > 包含 > 逐字覆蓋 */
function nameScore(query, ...candidates) {
  const qk = keyOf(query);
  if (!qk) return 0;
  let best = 0;
  for (const cand of candidates) {
    if (!cand) continue;
    const whole = norm(cand);
    const ck = keyOf(cand);
    if (!ck) continue;
    let s = 0;
    if (ck === qk) s = 100;
    else if (ck.startsWith(qk)) {
      // 前綴相符但要扣「多餘字數」：短名（旺角朗豪坊）比長名（MONG KOK ROAD REFUSE…）更貼題
      s = 86 - Math.min(22, (ck.length - qk.length) * 0.9);
    } else if (ck.includes(qk)) {
      s = 62 - Math.min(12, (ck.length - qk.length) * 0.3);
    } else if (whole.startsWith(norm(query))) s = 72;
    else if (qk.length >= 2 && ck.length >= 2) {
      // 逐字覆蓋率（例如「尖沙咀碼頭」對「尖沙咀天星碼頭」）
      let hit = 0;
      for (const ch of qk) if (ck.includes(ch)) hit += 1;
      s = Math.round((hit / qk.length) * 52);
    }
    if (s > best) best = s;
  }
  return best;
}

function distM(a, b) {
  if (!a || !b) return null;
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export class PlaceAutocompleteService {
  constructor() {
    this._cache = new Map(); // q -> { at, results }
    this._failAt = new Map(); // 資料源 -> 最後失敗時間
    this._pairs = null; // key -> Set(其他語言寫法)
    this._tile = 0;
  }

  /** 建立中英對照（本地庫自動 + DISTRICT_PAIRS 手動），雙向索引 */
  _buildPairs() {
    const map = new Map();
    const add = (a, b) => {
      const ka = keyOf(a);
      const kb = keyOf(b);
      if (!ka || !kb || ka === kb) return;
      if (!map.has(ka)) map.set(ka, new Set());
      if (!map.has(kb)) map.set(kb, new Set());
      map.get(ka).add(b);
      map.get(kb).add(a);
    };
    HK_MTR_STATIONS.forEach((st) => add(st.name, st.en));
    HK_PLACES_DB.forEach((p) => add(p.name, p.en));
    DISTRICT_PAIRS.forEach(([zh, en]) => add(zh, en));
    return map;
  }

  /** 查詢擴展：把「旺角」加上 "Mong Kok"，把 "mong kok" 加上「旺角」 */
  _expandQuery(q) {
    if (!this._pairs) this._pairs = this._buildPairs();
    const out = [q];
    const k = keyOf(q);
    if (!k) return out;
    for (const [key, alts] of this._pairs) {
      // 完全相同，或查詢是該名的前綴（長度 ≥2）時才擴展，避免過度放大
      if (key === k || (k.length >= 2 && key.startsWith(k)) || (key.length >= 3 && k.startsWith(key))) {
        for (const alt of alts) out.push(alt);
      }
    }
    return out.slice(0, 12);
  }

  /** 只查本地庫（同步、零延遲）：輸入時先有反應，網路結果再補上 */
  searchLocal(query, { limit = 8 } = {}) {
    const q = String(query ?? '').trim();
    if (!q) return [];
    const raw = [
      ...this._searchMtrStations(q, 4),
      ...this._searchLandmarks(q, 4),
      ...this._searchBuiltInBusStops(q, 3),
    ];
    return this._rankAndMerge(raw, q, limit, null);
  }

  /**
   * @param {string} query
   * @param {{ limit?: number, bias?: {lat:number,lng:number} }} [opts]
   *   bias = 目前地圖中心／使用者位置，用來把近處結果排前
   */
  async search(query, { limit = 12, bias = null, onUpdate = null } = {}) {
    const q = String(query ?? '').trim();
    if (q.length < 1) return [];

    const cacheKey = `${norm(q)}|${limit}`;
    const hit = this._cache.get(cacheKey);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000 && !bias) return hit.results.slice(0, limit);

    const local = [
      ...this._searchMtrStations(q, 4),
      ...this._searchLandmarks(q, 4),
      ...this._searchBuiltInBusStops(q, 4),
    ];

    // 各路並行；誰先回來就先更新畫面（onUpdate），慢的（或超時的）不阻塞
    const items = [...local];
    const emit = () => {
      if (!onUpdate) return;
      try {
        onUpdate(this._rankAndMerge(items, q, limit, bias));
      } catch {
        /* 畫面更新失敗不影響搜尋 */
      }
    };

    emit();
    const sources = [
      this._guarded('als', () => this._searchAls(q, 6)),
      this._guarded('hkgeo', () => this._searchHkGeoData(q, 5)),
      this._guarded('photon', () => this._searchPhoton(q, 6, bias)),
      this._guarded('nominatim', () => this._searchOpenStreetMap(q, 4)),
    ];
    // 硬上限 2.8 s：ALS 通常 300–600 ms 就回來，其餘慢慢補
    await Promise.race([
      Promise.all(
        sources.map((pro) =>
          pro
            .then((list) => {
              if (list?.length) {
                items.push(...list);
                emit();
              }
            })
            .catch(() => {})
        )
      ),
      new Promise((r) => setTimeout(r, 2800)),
    ]);

    const results = this._rankAndMerge(items, q, limit, bias);

    if (!bias) {
      if (this._cache.size > 60) this._cache.clear();
      this._cache.set(cacheKey, { at: Date.now(), results });
    }
    return results;
  }

  /** 資料源失敗冷卻：失敗過的源在 cooldown 內直接跳過，避免重複請求＋console 噴錯 */
  _isCooling(name) {
    const at = this._failAt.get(name);
    return !!at && Date.now() - at < (CONFIG.sourceFailureCooldownMs ?? 5 * 60 * 1000);
  }

  async _guarded(name, fn) {
    if (this._isCooling(name)) return [];
    try {
      const out = await fn();
      if (Array.isArray(out) && out.length) this._failAt.delete(name);
      return out;
    } catch (e) {
      this._failAt.set(name, Date.now());
      console.warn(`[search] ${name} unavailable:`, e?.message ?? e);
      return [];
    }
  }

  /** 依吻合度＋來源權重排序，並去除同地點重複（同名或 <35 m） */
  _rankAndMerge(items, query, limit, bias) {
    const queries = this._expandQuery(query);
    // 門牌號碼：查詢含數字時，地址裡有同一號碼的排前面，號碼不符的往後
    const qNums = (String(query).match(/\d+/g) ?? []).map(Number);
    // 街道核心字（去掉號碼與「號」）：讓「德輔道中 188 號」優先命中德輔道中，而不是德輔道西
    const qStreet = String(query).replace(/[0-9０-９\s號號室樓層座]/g, '');
    const scored = items
      .filter((loc) => loc && loc.name && loc.hasCoords && isInHK(loc.lat, loc.lng))
      .map((loc) => {
        let nameBest = 0;
        let aliasBest = 0;
        for (const qq of queries) {
          const n = nameScore(qq, loc.name);
          if (n > nameBest) nameBest = n;
          const a = nameScore(qq, loc.address, ...(loc.aliases ?? []));
          if (a > aliasBest) aliasBest = a;
        }
        const haystack = `${loc.name} ${loc.address ?? ''} ${(loc.aliases ?? []).join(' ')}`;
        const weight = SOURCE_WEIGHT[loc.source] ?? 8;

        // 含門牌的查詢（「德輔道中 188 號」）以「街道＋號碼」為主：
        // 大廈名本身（金龍中心）沒法從查詢推出來，只能靠地址比對。
        if (qNums.length && qStreet.length >= 2) {
          const hasStreet = haystack.includes(qStreet);
          const hasNum = (`${loc.name} ${loc.address ?? ''}`.match(/\d+/g) ?? [])
            .map(Number)
            .includes(qNums[0]);
          const addrScore = hasStreet && hasNum ? 100 : hasStreet ? 56 : hasNum ? 36 : 0;
          return { loc, score: addrScore * 0.8 + nameBest * 0.2 + weight };
        }

        // 名稱吻合最重要；街道／別名命中只加分（上限 14），避免「旺角道 6 號」因街道含「旺角」壓過旺角本身
        let score = nameBest + Math.min(14, aliasBest * 0.32) + weight;
        if (String(query).match(/[\u4e00-\u9fff]/) && qStreet.length >= 2) {
          if (haystack.includes(qStreet)) score += 9;
        }
        if (bias) {
          const d = distM(bias, loc);
          if (d != null) score -= Math.min(30, d / 800); // 8 km 外最多扣 10 分
        }
        if (loc.score != null) score += Math.min(10, (Number(loc.score) || 0) / 10); // ALS 官方比對分數
        return { loc, score };
      })
      .filter((x) => x.score >= 34 || String(query).length <= 1);

    scored.sort((a, b) => b.score - a.score);
    const out = [];
    for (const { loc } of scored) {
      const dup = out.some((existing) => {
        if (keyOf(existing.name) === keyOf(loc.name)) return true;
        const d = existing.distanceTo(loc);
        return d != null && d < 35;
      });
      if (dup) continue;
      out.push(loc);
      if (out.length >= limit) break;
    }

    // 命中太少（例如只輸入區名、或只有英文名稱的 POI）→ 放寬門檻補到 5 個，
    // 排後面不會蓋過高相關度的結果
    if (out.length < Math.min(5, limit)) {
      const taken = new Set(out.map((l) => keyOf(l.name)));
      const extra = scored
        .filter((x) => x.score >= 16)
        .map((x) => x.loc)
        .filter((loc) => !taken.has(keyOf(loc.name)));
      for (const loc of extra) {
        const dup = out.some((e) => {
          const d = e.distanceTo(loc);
          return d != null && d < 35;
        });
        if (dup) continue;
        out.push(loc);
        if (out.length >= Math.min(limit, 6)) break;
      }
    }
    return out;
  }

  async getCurrentLocation() {
    if (!('geolocation' in navigator)) {
      throw new Error('瀏覽器不支援定位功能');
    }

    const pos = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      });
    });

    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    let name = `目前位置 (${lat.toFixed(4)}, ${lng.toFixed(4)})`;


    if (name.startsWith('目前位置')) {
      try {
        const data = await fetchJsonWithCorsFallback(
          `${CONFIG.photonReverseApi}?lat=${lat}&lon=${lng}&limit=1`,
          { timeoutMs: 2500 }
        );
        const p = data?.features?.[0]?.properties;
        const shortName = p?.name || p?.street || p?.locality || p?.district;
        if (shortName) name = shortName;
      } catch {
        /* 忽略 */
      }
    }

    return new Location({
      name,
      lat,
      lng,
      address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      source: 'gps',
    });
  }

  /* ------------------------------------------------------------------ */
  /* 地政總署 ALS 地址查詢（XML）                                          */
  /* ------------------------------------------------------------------ */

  async _searchAls(q, limit) {
    const params = new URLSearchParams({ q, n: String(Math.max(2, Math.min(10, limit))) });
    const xml = await fetchTextWithCorsFallback(`${CONFIG.alsLookupApi}?${params}`, {
      timeoutMs: 2400,
    });
    if (!xml || !xml.includes('<SuggestedAddress')) return [];

    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const rows = [...doc.querySelectorAll('SuggestedAddress')];
    const txt = (root, sel) => root?.querySelector(sel)?.textContent?.trim() ?? '';
    const out = [];

    for (const row of rows) {
      const prem = row.querySelector('PremisesAddress');
      if (!prem) continue;
      const chi = prem.querySelector('ChiPremisesAddress');
      const eng = prem.querySelector('EngPremisesAddress');
      const lat = Number(txt(prem, 'GeospatialInformation > Latitude'));
      const lng = Number(txt(prem, 'GeospatialInformation > Longitude'));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const chiBuilding = txt(chi, 'BuildingName');
      const chiEstate = txt(chi, 'ChiEstate > EstateName');
      const chiStreet = txt(chi, 'ChiStreet > StreetName');
      const chiNo = txt(chi, 'ChiStreet > BuildingNoFrom');
      const chiBlock = txt(chi, 'ChiBlock > BlockNo');
      const district = txt(chi, 'ChiDistrict > DcDistrict') || txt(eng, 'EngDistrict > DcDistrict');
      const region = txt(chi, 'Region') || txt(eng, 'Region');

      const engBuilding = txt(eng, 'BuildingName');
      const engEstate = txt(eng, 'EngEstate > EstateName');
      const engNo = txt(eng, 'EngStreet > BuildingNoFrom');
      const engStreet = txt(eng, 'EngStreet > StreetName');

      const name =
        chiBuilding ||
        [chiEstate, chiBlock ? `${chiBlock} 座` : ''].filter(Boolean).join(' ') ||
        engBuilding ||
        [engEstate, engStreet].filter(Boolean).join(' · ') ||
        chiStreet;
      if (!name) continue;

      const addressParts = [
        region && region !== name ? region : '',
        district,
        chiStreet ? `${chiStreet}${chiNo ? ` ${chiNo} 號` : ''}` : engStreet && `${engStreet} ${engNo}`,
        engBuilding && chiBuilding && engBuilding !== chiBuilding ? engBuilding : '',
      ].filter(Boolean);

      out.push(
        new Location({
          name,
          lat,
          lng,
          address: addressParts.join(' · ') || SOURCE_LABEL.als,
          source: 'als',
          score: Number(txt(row, 'ValidationInformation > Score')) || null,
          aliases: [engBuilding, engEstate, engStreet, chiStreet, chiEstate].filter(Boolean),
        })
      );
      if (out.length >= limit) break;
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* 地政總署 GeoData Store                                              */
  /* ------------------------------------------------------------------ */

  async _searchHkGeoData(q, limit) {
    // 地圖.gov.hk locationSearch：名稱＋地址＋HK1980 方格網座標（要自己換算成 WGS84）
    const params = new URLSearchParams({ q, n: String(Math.max(3, limit)) });
    const data = await fetchJsonWithCorsFallback(`${CONFIG.hkGeoDataSearchApi}?${params}`, {
      timeoutMs: 3200,
    });

    const list = Array.isArray(data) ? data : (data?.results ?? data?.features ?? []);
    const out = [];

    for (const item of list) {
      const name = item?.nameZH || item?.nameEN;
      if (!name) continue;
      // x / y 是 HK1980 方格網，換算成 WGS84；超出香港範圍會回 null
      const pt = gridToWgs84(item?.x, item?.y);
      if (!pt) continue;

      const address = [item?.districtZH || item?.districtEN, item?.addressZH || item?.addressEN]
        .filter(Boolean)
        .join(' · ');

      out.push(
        new Location({
          name,
          lat: pt.lat,
          lng: pt.lng,
          address: address || SOURCE_LABEL.hkgeo,
          source: 'hkgeo',
          aliases: [item?.nameEN, item?.addressZH, item?.addressEN, item?.districtZH, item?.districtEN].filter(Boolean),
        })
      );
      if (out.length >= limit) break;
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Photon (OSM)                                                        */
  /* ------------------------------------------------------------------ */

  async _searchPhoton(q, limit, bias) {
    const [w, s, e, n] = CONFIG.hkBBox ?? [HK.w, HK.s, HK.e, HK.n];
    const params = new URLSearchParams({
      q,
      limit: String(limit),
      bbox: `${w},${s},${e},${n}`,
    });
    if (bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lng)) {
      params.set('lat', bias.lat.toFixed(5));
      params.set('lon', bias.lng.toFixed(5));
    }
    const data = await fetchJsonWithCorsFallback(`${CONFIG.photonApi}/api/?${params}`, {
      timeoutMs: 3000,
    });

    return (data?.features ?? []).slice(0, limit).map((f) => {
      const p = f.properties ?? {};
      const lng = Number(f.geometry?.coordinates?.[0]);
      const lat = Number(f.geometry?.coordinates?.[1]);
      const name = p.name || p.street || p.locality || '';
      const address = [p.housenumber ? `${p.housenumber} 號` : '', p.street, p.district || p.locality]
        .filter(Boolean)
        .join(' · ');
      return new Location({
        name,
        lat,
        lng,
        address: address || SOURCE_LABEL.photon,
        source: 'photon',
        aliases: [p.name, p.street, p.locality, p.district].filter(Boolean),
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* 本地庫                                                              */
  /* ------------------------------------------------------------------ */

  _searchLandmarks(q, limit) {
    const lower = norm(q);
    const combined = [
      ...HK_PLACES_DB.map((p) => ({
        name: p.name,
        lat: p.lat,
        lng: p.lng,
        address: `${p.district} · ${p.category} · ${p.address}`,
        searchText: norm(`${p.name} ${p.en ?? ''} ${p.district} ${p.category} ${p.address}`),
        source: 'hkdb',
      })),
      ...HK_LANDMARKS.map((item) => ({
        name: item.name,
        lat: item.lat,
        lng: item.lng,
        address: item.address,
        searchText: norm(`${item.name} ${item.address}`),
        source: 'landmark',
      })),
    ];

    return combined
      .filter((item) => item.searchText.includes(lower))
      .slice(0, limit)
      .map(
        (item) =>
          new Location({
            name: item.name,
            lat: item.lat,
            lng: item.lng,
            address: item.address,
            source: item.source,
          })
      );
  }

  _searchMtrStations(q, limit) {
    const lower = norm(q);
    return HK_MTR_STATIONS.filter((s) => norm(s.name).includes(lower) || norm(s.en).includes(lower))
      .slice(0, limit)
      .map(
        (s) =>
          new Location({
            name: s.name,
            lat: s.lat,
            lng: s.lng,
            address: s.line,
            source: 'mtr',
          })
      );
  }

  _searchBuiltInBusStops(q, limit) {
    const lower = norm(q);
    const seen = new Set();
    const out = [];
    for (const r of HK_KMB_ROUTES_DATA) {
      if (!r || !Array.isArray(r.stops)) continue;
      for (const st of r.stops) {
        const k = norm(st.name);
        if (seen.has(k)) continue;
        if (k.includes(lower)) {
          seen.add(k);
          out.push(
            new Location({
              name: st.name,
              lat: st.lat,
              lng: st.lng,
              stopId: st.id,
              address: `${r.mode === 'minibus' ? '專線小巴' : '九巴'} ${r.route} 站點`,
              source: 'kmb',
            })
          );
          if (out.length >= limit) return out;
        }
      }
    }
    return out;
  }

  async _searchOpenStreetMap(q, limit) {
    const params = new URLSearchParams({
      q,
      format: 'jsonv2',
      countrycodes: 'hk',
      limit: String(limit),
      addressdetails: '1',
      'accept-language': 'zh-HK,zh-TW,en',
    });
    const data = await fetchJsonWithCorsFallback(`${CONFIG.nominatimApi}?${params}`, { timeoutMs: 3000 });

    return (data ?? []).map((item) => {
      const displayParts = String(item.display_name || '').split(',').map((x) => x.trim());
      const name = item.name || displayParts[0] || q;
      const address = displayParts.slice(1, 4).join(' · ');
      return new Location({
        name,
        lat: Number(item.lat),
        lng: Number(item.lon),
        address,
        source: 'osm',
      });
    });
  }
}
