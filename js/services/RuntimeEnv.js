/**
 * 執行環境判斷：靜態托管（GitHub Pages）與本機開發（node server.js）的行為差異。
 * 只有在本機開發時才嘗試 /api/* 代理，避免正式站每次先打 404。
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1', '']);

export const IS_LOCAL_DEV = (() => {
  try {
    if (typeof location === 'undefined') return true;
    if (location.protocol === 'file:') return true;
    return LOCAL_HOSTS.has(location.hostname);
  } catch {
    return false;
  }
})();
