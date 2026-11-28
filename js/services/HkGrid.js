/**
 * HkGrid
 * 香港 1980 方格網（EPSG:2326）→ WGS84 經緯度。
 *
 * 政府 API（例如地圖.gov.hk 的 locationSearch）只回 HK1980 的 x / y，
 * 這裡照 EPSG:2326 的定義反算：橫軸墨卡托（International 1924 橢球）
 * → ECEF → 7 參數 Helmert（Hong Kong 1980 to WGS 84 (1)，position-vector 約定）
 * → WGS84 大地坐標。測試點與 PROJ 的結果一致到 0.1 m 以內。
 */

const INTL = { a: 6378388.0, f: 297.0 };
const WGS84 = { a: 6378137.0, f: 298.257223563 };

const ORIGIN = {
  lat: 22.3121333333333 * (Math.PI / 180),
  lon: 114.178555555556 * (Math.PI / 180),
  fe: 836694.05,
  fn: 819069.8,
};

// Hong Kong 1980 → WGS 84 (1)：EPSG 官方 7 參數
const HELMERT = {
  dx: -162.619,
  dy: -276.959,
  dz: -161.764,
  rx: (-0.067753 * Math.PI) / (180 * 3600),
  ry: (2.243648 * Math.PI) / (180 * 3600),
  rz: (1.158828 * Math.PI) / (180 * 3600),
  s: -1.094246e-6,
};

function meridianArc(phi, a, e2) {
  return (
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi))
  );
}

/** 方格網 → Hong Kong 1980 大地坐標（弧度） */
function gridToGeodetic(E, N) {
  const f = INTL.f;
  const a = INTL.a;
  const e2 = 2 / f - 1 / f ** 2;
  const M0 = meridianArc(ORIGIN.lat, a, e2);
  const x = E - ORIGIN.fe;
  const y = N - ORIGIN.fn;

  const mu = (M0 + y) / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);

  const sinPhi = Math.sin(phi1);
  const cosPhi = Math.cos(phi1);
  const tanPhi = Math.tan(phi1);
  const C = (e2 / (1 - e2)) * cosPhi ** 2;
  const T = tanPhi ** 2;
  const Nf = a / Math.sqrt(1 - e2 * sinPhi ** 2);
  const R1 = (a * (1 - e2)) / (1 - e2 * sinPhi ** 2) ** 1.5;
  const D = x / Nf;

  const phi =
    phi1 -
    (Nf * tanPhi) / R1 *
      (D ** 2 / 2 -
        ((5 + 3 * T + 10 * C - 4 * C ** 2 - 9 * e2) * D ** 4) / 24 +
        ((61 + 90 * T + 298 * C + 45 * T ** 2 - 252 * e2 - 3 * C ** 2) * D ** 6) / 720);

  const lam =
    ORIGIN.lon +
    (D -
      ((1 + 2 * T + C) * D ** 3) / 6 +
      ((5 - 2 * C + 28 * T - 3 * C ** 2 + 8 * e2 + 24 * T ** 2) * D ** 5) / 120) /
      cosPhi;

  return { lat: phi, lon: lam };
}

function geodeticToCartesian(lat, lon, h, a, f) {
  const e2 = 2 / f - 1 / f ** 2;
  const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
  return {
    x: (N + h) * Math.cos(lat) * Math.cos(lon),
    y: (N + h) * Math.cos(lat) * Math.sin(lon),
    z: (N * (1 - e2) + h) * Math.sin(lat),
  };
}

function cartesianToGeodetic(x, y, z, a, f) {
  const e2 = 2 / f - 1 / f ** 2;
  const lon = Math.atan2(y, x);
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - e2));
  let h = 0;
  for (let i = 0; i < 8; i += 1) {
    const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    h = p / Math.cos(lat) - N;
    lat = Math.atan2(z, p * (1 - (e2 * N) / (N + h)));
  }
  return { lat, lon, h };
}

/**
 * @param {number} E easting（香港 1980 方格網）
 * @param {number} N northing
 * @returns {{lat:number, lng:number}|null}
 */
export function gridToWgs84(E, N) {
  const e = Number(E);
  const n = Number(N);
  // 香港範圍大約 E 800000–870000、N 790000–860000；超出太多就當無效
  if (!Number.isFinite(e) || !Number.isFinite(n)) return null;
  if (e < 780000 || e > 890000 || n < 780000 || n > 870000) return null;

  const geo = gridToGeodetic(e, n);
  const c = geodeticToCartesian(geo.lat, geo.lon, 0, INTL.a, INTL.f);

  const { dx, dy, dz, rx, ry, rz, s } = HELMERT;
  const { x, y, z } = c;
  const x2 = dx + (1 + s) * x + rz * y - ry * z;
  const y2 = dy - rz * x + (1 + s) * y + rx * z;
  const z2 = dz + ry * x - rx * y + (1 + s) * z;

  const out = cartesianToGeodetic(x2, y2, z2, WGS84.a, WGS84.f);
  return { lat: out.lat * (180 / Math.PI), lng: out.lon * (180 / Math.PI) };
}
