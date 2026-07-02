/**
 * Trace SVG Icon System
 * 基于 Lucide Icons (MIT) — 2px 线宽，圆角端点
 * 颜色使用 currentColor，由父元素 color 属性控制
 */
(function () {
  'use strict';

  const SVG_WRAP = (inner) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ` +
    `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ` +
    `stroke-linejoin="round">${inner}</svg>`;

  const ICONS = {
    /* ===== 品牌 ===== */
    logo: SVG_WRAP(
      '<circle cx="12" cy="12" r="3"/>' +
      '<path d="M12 1v6m0 10v6"/>' +
      '<path d="M4.22 4.22l4.24 4.24m7.08 7.08l4.24 4.24"/>' +
      '<path d="M1 12h6m10 0h6"/>' +
      '<path d="M4.22 19.78l4.24-4.24m7.08-7.08l4.24-4.24"/>'
    ),

    /* ===== 操作 ===== */
    sun: SVG_WRAP(
      '<circle cx="12" cy="12" r="4"/>' +
      '<path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/>'
    ),
    moon: SVG_WRAP(
      '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'
    ),
    settings: SVG_WRAP(
      '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>' +
      '<circle cx="12" cy="12" r="3"/>'
    ),
    expand: SVG_WRAP(
      '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3"/>'
    ),

    /* ===== 导航 ===== */
    calendar: SVG_WRAP(
      '<rect width="18" height="18" x="3" y="4" rx="2"/>' +
      '<line x1="16" x2="16" y1="2" y2="6"/>' +
      '<line x1="8" x2="8" y1="2" y2="6"/>' +
      '<line x1="3" x2="21" y1="10" y2="10"/>'
    ),
    chart: SVG_WRAP(
      '<path d="M3 3v18h18"/>' +
      '<path d="M18 17V9m-5 8V5M7 17v-3"/>'
    ),
    network: SVG_WRAP(
      '<rect x="16" y="16" width="6" height="6" rx="1"/>' +
      '<rect x="2" y="16" width="6" height="6" rx="1"/>' +
      '<rect x="9" y="2" width="6" height="6" rx="1"/>' +
      '<path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/>' +
      '<path d="M12 12V8"/>'
    ),
    lightbulb: SVG_WRAP(
      '<path d="M15 14c.2-1 .7-2.5 1.5-3.5C18 9 18.5 8 18.5 6.5a6.5 6.5 0 1 0-13 0C5.5 8 6 9 7 10.5c.8 1 1.3 2.5 1.5 3.5"/>' +
      '<path d="M9 18h6"/>' +
      '<path d="M10 22h4"/>'
    ),
    tag: SVG_WRAP(
      '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/>' +
      '<circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>'
    ),
    bot: SVG_WRAP(
      '<path d="M12 8V4H8"/>' +
      '<rect width="16" height="12" x="4" y="8" rx="2"/>' +
      '<path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>' +
      '<circle cx="9" cy="13" r="1"/>' +
      '<circle cx="15" cy="13" r="1"/>'
    ),
    book: SVG_WRAP(
      '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/>' +
      '<path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>'
    ),

    /* ===== 功能 ===== */
    upload: SVG_WRAP(
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>' +
      '<polyline points="17 8 12 3 7 8"/>' +
      '<line x1="12" x2="12" y1="3" y2="15"/>'
    ),
    download: SVG_WRAP(
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>' +
      '<polyline points="7 10 12 15 17 10"/>' +
      '<line x1="12" x2="12" y1="15" y2="3"/>'
    ),
    trash: SVG_WRAP(
      '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>' +
      '<line x1="10" x2="10" y1="11" y2="17"/>' +
      '<line x1="14" x2="14" y1="11" y2="17"/>'
    ),
    sparkles: SVG_WRAP(
      '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .962 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.962 0z"/>' +
      '<path d="M20 3v4M22 5h-4M4 17v2M5 18H3"/>'
    ),
    camera: SVG_WRAP(
      '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/>' +
      '<circle cx="12" cy="13" r="3"/>'
    ),
    waves: SVG_WRAP(
      '<path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>' +
      '<path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>' +
      '<path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>'
    ),
    search: SVG_WRAP(
      '<circle cx="11" cy="11" r="8"/>' +
      '<path d="m21 21-4.3-4.3"/>'
    ),

    /* ===== 控制 ===== */
    x: SVG_WRAP(
      '<path d="M18 6 6 18M6 6l12 12"/>'
    ),
    chevronLeft: SVG_WRAP(
      '<path d="m15 18-6-6 6-6"/>'
    ),
    chevronRight: SVG_WRAP(
      '<path d="m9 18 6-6-6-6"/>'
    ),
    chevronDown: SVG_WRAP(
      '<path d="m6 9 6 6 6-6"/>'
    ),
    chevronUp: SVG_WRAP(
      '<path d="m18 15-6-6-6 6"/>'
    ),
    plus: SVG_WRAP(
      '<path d="M5 12h14M12 5v14"/>'
    ),
    minus: SVG_WRAP(
      '<path d="M5 12h14"/>'
    ),
    refresh: SVG_WRAP(
      '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>' +
      '<path d="M21 3v5h-5"/>' +
      '<path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>' +
      '<path d="M8 16H3v5"/>'
    ),
    pause: SVG_WRAP(
      '<rect x="6" y="4" width="4" height="16" rx="1"/>' +
      '<rect x="14" y="4" width="4" height="16" rx="1"/>'
    ),
    play: SVG_WRAP(
      '<polygon points="6 3 20 12 6 21 6 3"/>'
    ),
    focus: SVG_WRAP(
      '<path d="M12 3a9 9 0 1 0 9 9"/>' +
      '<path d="M16 3h5v5"/>' +
      '<circle cx="12" cy="12" r="2"/>'
    ),
    arrowUp: SVG_WRAP(
      '<path d="m5 12 7-7 7 7M12 19V5"/>'
    ),
    arrowDown: SVG_WRAP(
      '<path d="M12 5v14M19 12l-7 7-7-7"/>'
    ),
    copy: SVG_WRAP(
      '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>' +
      '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'
    ),
    share: SVG_WRAP(
      '<circle cx="18" cy="5" r="3"/>' +
      '<circle cx="6" cy="12" r="3"/>' +
      '<circle cx="18" cy="19" r="3"/>' +
      '<line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/>' +
      '<line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>'
    ),
    check: SVG_WRAP(
      '<path d="M20 6 9 17l-5-5"/>'
    ),
    alert: SVG_WRAP(
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>' +
      '<line x1="12" x2="12" y1="9" y2="13"/>' +
      '<line x1="12" x2="12.01" y1="17" y2="17"/>'
    ),
    info: SVG_WRAP(
      '<circle cx="12" cy="12" r="10"/>' +
      '<path d="M12 16v-4M12 8h.01"/>'
    ),
    menu: SVG_WRAP(
      '<line x1="4" x2="20" y1="6" y2="6"/>' +
      '<line x1="4" x2="20" y1="12" y2="12"/>' +
      '<line x1="4" x2="20" y1="18" y2="18"/>'
    ),
    externalLink: SVG_WRAP(
      '<path d="M15 3h6v6"/>' +
      '<path d="M10 14 21 3"/>' +
      '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'
    ),
    clock: SVG_WRAP(
      '<circle cx="12" cy="12" r="10"/>' +
      '<polyline points="12 6 12 12 16 14"/>'
    ),
    eye: SVG_WRAP(
      '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/>' +
      '<circle cx="12" cy="12" r="3"/>'
    ),
    filter: SVG_WRAP(
      '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>'
    ),
    edit: SVG_WRAP(
      '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>' +
      '<path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z"/>'
    ),
    save: SVG_WRAP(
      '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>' +
      '<path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/>' +
      '<path d="M7 3v4a1 1 0 0 0 1 1h7"/>'
    ),
    gripVertical: SVG_WRAP(
      '<circle cx="9" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="18" r="1"/>' +
      '<circle cx="15" cy="6" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="18" r="1"/>'
    ),

    /* ===== 设置页 ===== */
    palette: SVG_WRAP(
      '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/>' +
      '<circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/>' +
      '<circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/>' +
      '<circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/>' +
      '<path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.555C21.965 6.012 17.461 2 12 2z"/>'
    ),
    activity: SVG_WRAP(
      '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.5.5 0 0 1-.96 0L9.24 2.18a.5.5 0 0 0-.96 0l-2.35 8.36A2 2 0 0 1 4 12H2"/>'
    ),
    database: SVG_WRAP(
      '<ellipse cx="12" cy="5" rx="9" ry="3"/>' +
      '<path d="M3 5v14a9 3 0 0 0 18 0V5"/>' +
      '<path d="M3 12a9 3 0 0 0 18 0"/>'
    ),
  };

  /**
   * 注入 SVG 图标到目标元素
   * @param {string} name - 图标名称
   * @param {number} size - 图标尺寸 (px)，默认 18
   * @returns {string} SVG HTML 字符串
   */
  function iconHTML(name, size) {
    const svg = ICONS[name];
    if (!svg) {
      console.warn(`[Trace Icons] Unknown icon: ${name}`);
      return '';
    }
    const s = size || 18;
    return svg.replace(/width="24"/g, `width="${s}"`)
              .replace(/height="24"/g, `height="${s}"`);
  }

  /**
   * 将目标元素的 innerHTML 替换为 SVG 图标
   * @param {Element|string} el - DOM 元素或选择器
   * @param {string} name - 图标名称
   * @param {number} size - 图标尺寸
   */
  function setIcon(el, name, size) {
    const target = typeof el === 'string' ? document.querySelector(el) : el;
    if (target) {
      target.innerHTML = iconHTML(name, size);
    }
  }

  /**
   * 批量替换页面中带有 data-icon 属性的元素
   * <span data-icon="settings" data-size="16"></span>
   */
  function renderAll() {
    document.querySelectorAll('[data-icon]').forEach(el => {
      const name = el.getAttribute('data-icon');
      const size = parseInt(el.getAttribute('data-size'), 10) || 18;
      el.innerHTML = iconHTML(name, size);
    });
  }

  // 暴露全局 API
  window.TraceIcons = {
    ICONS,
    iconHTML,
    setIcon,
    renderAll,
  };

  // DOM Ready 时自动渲染
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderAll);
  } else {
    renderAll();
  }
})();
