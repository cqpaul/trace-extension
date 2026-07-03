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

  function resolveAutoMode() {
    // 'auto' → 根据系统偏好解析为 'light' / 'dark'
    try {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    } catch (e) {
      return DEFAULT_THEME;
    }
  }

  function applyTheme(mode) {
    // auto 模式不写 data-theme，交给 CSS 媒体查询；其余显式设置
    if (mode === 'auto') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', mode);
    }
  }

  function setTheme(mode) {
    applyTheme(mode);
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch (e) {}
    // 同步到 chrome.storage（供其他页面同步）
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: 'setSetting', key: STORAGE_KEY, value: mode }).catch(() => {});
    }
  }

  function toggleTheme() {
    const current = getSavedTheme();
    // 在 dark/auto 之间切换时都回到 light，反之回到 dark
    const next = (current === 'dark' || current === 'auto') ? 'light' : 'dark';
    setTheme(next);
    return next;
  }

  async function initTheme() {
    // 先从 localStorage 读取（避免闪烁），auto 在首屏即解析
    let mode = getSavedTheme();
    applyTheme(mode);

    // 监听系统主题变化（仅 auto 模式生效）
    try {
      const mql = window.matchMedia('(prefers-color-scheme: light)');
      mql.onchange = () => {
        if (getSavedTheme() === 'auto') applyTheme('auto');
      };
    } catch (e) {}

    // 然后从 chrome.storage 同步
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        const result = await chrome.runtime.sendMessage({ type: 'getSetting', key: STORAGE_KEY });
        if (result && result.value && result.value !== mode) {
          mode = result.value;
          applyTheme(mode);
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
