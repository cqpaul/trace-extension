/**
 * Trace Extension - 主题切换共享逻辑
 * 支持 dark / light 主题切换
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'themeMode';
  const DEFAULT_THEME = 'dark';

  function getSavedTheme() {
    try {
      return localStorage.getItem(STORAGE_KEY) || DEFAULT_THEME;
    } catch (e) {
      return DEFAULT_THEME;
    }
  }

  function setTheme(mode) {
    document.documentElement.setAttribute('data-theme', mode);
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch (e) {}
    // 同步到 chrome.storage（供其他页面同步）
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: 'setSetting', key: STORAGE_KEY, value: mode }).catch(() => {});
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || DEFAULT_THEME;
    const next = current === 'dark' ? 'light' : 'dark';
    setTheme(next);
    return next;
  }

  async function initTheme() {
    // 先从 localStorage 读取（避免闪烁）
    let mode = getSavedTheme();
    document.documentElement.setAttribute('data-theme', mode);

    // 然后从 chrome.storage 同步
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        const result = await chrome.runtime.sendMessage({ type: 'getSetting', key: STORAGE_KEY });
        if (result && result.value && result.value !== mode) {
          mode = result.value;
          document.documentElement.setAttribute('data-theme', mode);
          try {
            localStorage.setItem(STORAGE_KEY, mode);
          } catch (e) {}
        }
      } catch (e) {}
    }
  }

  // 暴露全局 API
  window.TraceTheme = {
    setTheme,
    toggleTheme,
    initTheme,
    getTheme: () => document.documentElement.getAttribute('data-theme') || DEFAULT_THEME
  };
})();
