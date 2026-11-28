import { CONFIG } from '../config.js';

/**
 * 失敗次數記憶：同一主機連續失敗後短時間內不再嘗試，
 * 避免每次輸入都重試死掉的端點（例如被限流或 DNS 不存在的 API）。
 */
const FAIL_AT = new Map();
const COOLDOWN_MS = () => CONFIG.sourceFailureCooldownMs ?? 5 * 60 * 1000;

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return String(url);
  }
}

function isCooling(url) {
  const at = FAIL_AT.get(hostOf(url));
  return !!at && Date.now() - at < COOLDOWN_MS();
}

function markFailed(url) {
  FAIL_AT.set(hostOf(url), Date.now());
}

function clearFailed(url) {
  FAIL_AT.delete(hostOf(url));
}

export function isHostCooling(url) {
  return isCooling(url);
}

/**
 * 處理外部 API 請求：
 * 1) 先嘗試直連（如 MTR、OSM、OSRM 支援 CORS）
 * 2) 若遇到 CORS 阻擋或網路失敗，自動輪替公開 CORS 代理，避免瀏覽器報錯中斷規劃
 */
export async function fetchJsonWithCorsFallback(url, { timeoutMs = 4500 } = {}) {
  const tryFetch = async (targetUrl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(targetUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      clearTimeout(timer);
      throw e;
    }
  };

  if (isCooling(url)) throw new Error('source cooling down');

  try {
    const out = await tryFetch(url);
    clearFailed(url);
    return out;
  } catch (directErr) {
    markFailed(url);
    const proxies = CONFIG.corsProxyEnabled ? (CONFIG.corsProxies ?? []) : [];
    for (const prefix of proxies) {
      try {
        return await tryFetch(`${prefix}${encodeURIComponent(url)}`);
      } catch {
        // 繼續嘗試下一個代理
      }
    }
    throw directErr;
  }
}

/** 取得純文字／XML（ALS 地址查詢回傳 XML），同樣有 CORS 代理備援 */
export async function fetchTextWithCorsFallback(url, { timeoutMs = 4500 } = {}) {
  const tryFetch = async (targetUrl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      // ALS 依 Accept-Language 決定回中文還是英文地址，這裡明確要繁中
      const res = await fetch(targetUrl, {
        signal: controller.signal,
        headers: { 'Accept-Language': 'zh-HK,zh-TW;q=0.9,zh;q=0.8,en;q=0.6' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  };

  if (isCooling(url)) throw new Error('source cooling down');

  try {
    const out = await tryFetch(url);
    clearFailed(url);
    return out;
  } catch (directErr) {
    markFailed(url);
    for (const prefix of CONFIG.corsProxyEnabled ? (CONFIG.corsProxies ?? []) : []) {
      try {
        return await tryFetch(`${prefix}${encodeURIComponent(url)}`);
      } catch {
        /* 下一個代理 */
      }
    }
    throw directErr;
  }
}
