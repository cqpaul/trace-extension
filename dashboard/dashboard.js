/**
 * Trace Dashboard 主逻辑
 */

(function () {
  'use strict';

  // ==================== 常量 ====================
  // 分类色 Token 映射（v1.4.0 Token 驱动）
  const CATEGORY_TOKEN_MAP = {
    '工作': '--color-cat-work',
    '学习': '--color-cat-study',
    '开发': '--color-cat-dev',
    '娱乐': '--color-cat-entertain',
    '社交': '--color-cat-social',
    '新闻': '--color-cat-news',
    '购物': '--color-cat-shop',
    '其他': '--color-cat-other',
    '监控': '--color-cat-dev',
    'AI': '--color-cat-social',
    '文档': '--color-cat-work',
  };
  const ALL_CATEGORIES = Object.keys(CATEGORY_TOKEN_MAP);
  let allCategoryNames = [...ALL_CATEGORIES]; // 动态维护所有分类名称（默认 + 自定义）

  // 系统默认分类（仅这 4 个会在界面标识为「系统默认」）
  const SYSTEM_CATEGORIES = ['工作', '学习', '娱乐', '新闻'];
  // 不可改名/删除的固定分类 = 系统默认 + 兜底「其他」
  // 「其他」是全站兜底分类（background classify 的回退值），删除/改名会破坏归类回退逻辑，故一并锁定
  const FIXED_CATEGORIES = [...SYSTEM_CATEGORIES, '其他'];

  // 与 background.js 对齐的时长阈值，确保日视图曲线与周视图热力图口径一致
  const SESSION_CAP_MS = 60 * 60 * 1000;        // 单会话有效时长上限：60分钟
  const MAX_SESSION_DURATION_MS = 12 * 3600 * 1000; // 异常会话过滤：12小时

  // 动态生成分类颜色（自定义颜色优先，其次预设 Token，最后名称哈希）
  function getCategoryColor(category) {
    // 优先读取用户自定义的颜色
    const customColor = currentCategoryRules?.categories?.[category]?.color;
    if (customColor) return customColor;

    const token = CATEGORY_TOKEN_MAP[category];
    if (token) {
      // 读取 CSS 变量的实际值，兼容 Chart.js 需要色值而非 var() 的场景
      const val = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
      if (val) return val;
    }
    let hash = 0;
    for (let i = 0; i < category.length; i++) {
      hash = category.charCodeAt(i) + ((hash << 5) - hash);
    }
    const hue = Math.abs(hash % 360);
    return `hsl(${hue}, 55%, 58%)`;
  }

  /** 将任意 CSS 颜色转为带 alpha 的 rgba */
  function colorToRgba(color, alpha) {
    const d = document.createElement('div');
    d.style.color = color;
    document.body.appendChild(d);
    const c = getComputedStyle(d).color;
    document.body.removeChild(d);
    const m = c.match(/\d+/g);
    return m ? `rgba(${m[0]},${m[1]},${m[2]},${alpha})` : color;
  }

  function normalizeCategory(cat) {
    if (!cat) return '其他';
    cat = String(cat).trim();
    if (!cat || cat === '其它') return '其他';
    return cat;
  }

  // 按域名查最新分类规则（精确 / 后缀匹配），用于同步历史碎片的分类
  function getDomainCategory(domain) {
    if (!domain) return null;
    const cats = currentCategoryRules.categories || {};
    for (const [cat, rule] of Object.entries(cats)) {
      const domains = rule?.domains || [];
      for (const d of domains) {
        if (!d) continue;
        if (d === domain) return cat;
        if (d.startsWith('.') && domain.endsWith(d)) return cat;
        if (d.startsWith('*.')) {
          const s = d.slice(2);
          if (domain === s || domain.endsWith('.' + s)) return cat;
        }
      }
    }
    return null;
  }

  // 将会话时长按小时切分，跨小时会话分配到各小时，确保每小时 ≤ 60 分钟
  function splitDurationByHour(startTime, duration) {
    const result = {};
    const start = new Date(startTime).getTime();
    const dayStart = new Date(new Date(startTime).setHours(0, 0, 0, 0)).getTime();
    const dayEnd = dayStart + 86400000;
    let t = start;
    let remaining = duration;
    while (remaining > 0 && t < dayEnd) {
      const hour = new Date(t).getHours();
      const nextHour = new Date(t).setMinutes(0, 0, 0) + 3600000; // 下一整点（setMinutes 返回 ms）
      const segEnd = Math.min(t + remaining, nextHour, dayEnd);
      const seg = segEnd - t;
      if (seg > 0) result[hour] = (result[hour] || 0) + seg;
      remaining -= seg;
      t = segEnd;
    }
    return result;
  }

  function hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}` : '255, 230, 0';
  }

  function adjustColor(hex, amount) {
    const num = parseInt(hex.replace('#', ''), 16);
    const r = Math.min(255, Math.max(0, (num >> 16) + amount));
    const g = Math.min(255, Math.max(0, ((num >> 8) & 0x00FF) + amount));
    const b = Math.min(255, Math.max(0, (num & 0x0000FF) + amount));
    return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
  }

  let currentThemeColor = '#FFE600';

  function applyThemeColor(color) {
    const root = document.documentElement;
    const isLight = root.getAttribute('data-theme') === 'light';
    // 浅色主题下品牌色调暗一档：黄字/图标在白底才清晰，按钮底用深黄 + 白字
    const effective = isLight ? adjustColor(color, -70) : color;
    root.style.setProperty('--theme-color', effective);
    root.style.setProperty('--color-brand', effective);
    root.style.setProperty('--theme-color-light', adjustColor(effective, 40));
    root.style.setProperty('--theme-color-dark', adjustColor(effective, -30));
    root.style.setProperty('--theme-color-rgb', hexToRgb(effective));
    root.style.setProperty('--color-brand-subtle', `rgba(${hexToRgb(effective)}, 0.14)`);
    // 按亮度决定主题色底上的文字色：亮色（如安永黄）用深字，暗色用白字
    try {
      const rgb = hexToRgb(effective).split(',').map(s => parseInt(s.trim(), 10));
      const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
      root.style.setProperty('--color-brand-on', lum > 0.6 ? '#121212' : '#FFFFFF');
    } catch (e) {
      root.style.setProperty('--color-brand-on', '#121212');
    }
  }

  async function loadThemeColor() {
    try {
      const { value: themeColor } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'themeColor' });
      // 默认安永黄 #FFE600（极客暗色核心高亮色）
      const color = themeColor || '#FFE600';
      currentThemeColor = color;
      applyThemeColor(color);
      return color;
    } catch (err) {
      console.error('[Trace Dashboard] Load theme color failed:', err);
      return '#FFE600';
    }
  }

  // 主题模式切换时重新应用品牌色（浅色/深色需不同调暗档位）
  new MutationObserver(() => applyThemeColor(currentThemeColor))
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // 同步主题色预设的选中态（按当前主题色高亮对应色块）
  function syncThemePresetActive(color) {
    const c = (color || '').toLowerCase();
    document.querySelectorAll('.theme-preset').forEach(b => {
      const bc = (b.dataset.color || '').toLowerCase();
      b.classList.toggle('active', bc === c);
    });
  }

  let aiEnabled = false;

  async function initAIEnabled() {
    try {
      const { value } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiEnabled' });
      aiEnabled = value === true;
      updateAIFeaturesVisibility();
    } catch (err) {
      console.error('[Trace Dashboard] Load AI enabled failed:', err);
    }
  }

  function updateAIFeaturesVisibility() {
    document.querySelectorAll('.ai-feature').forEach(el => {
      el.classList.toggle('ai-feature-hidden', !aiEnabled);
    });
  }

  // 读取 CSS 变量的实际色值（Chart.js 需要色值而非 var()）
  function cssVar(name, fallback = '') {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  // 图表所在卡片的底色，用于堆叠分段 / 饼图切片之间的 2px 表面色间隙
  function chartSurfaceColor() {
    return cssVar('--color-bg-elevated', '#1a2742');
  }

  // 图表基础样式 —— 跟随主题令牌，深 / 浅色自适应
  function getChartBaseOptions() {
    const textSecondary = cssVar('--color-text-secondary', 'rgba(255,255,255,0.62)');
    const textTertiary = cssVar('--color-text-tertiary', 'rgba(148,163,184,0.6)');
    const borderSubtle = cssVar('--color-border-subtle', 'rgba(255,255,255,0.06)');
    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: {
            color: textSecondary,
            font: { size: 12 },
            padding: 16,
            boxWidth: 12,
            boxHeight: 12,
            usePointStyle: true
          }
        },
        tooltip: {
          backgroundColor: cssVar('--color-bg-surface', '#0f1729'),
          titleColor: cssVar('--color-text-primary', '#fff'),
          bodyColor: cssVar('--color-text-secondary', 'rgba(255,255,255,0.8)'),
          borderColor: cssVar('--color-border-default', 'rgba(255,255,255,0.1)'),
          borderWidth: 1,
          padding: 10,
          cornerRadius: 8,
          boxPadding: 4,
          displayColors: true
        }
      },
      scales: {
        x: {
          ticks: { color: textTertiary, font: { size: 11 } },
          grid: { color: borderSubtle },
          border: { display: false }
        },
        y: {
          ticks: { color: textTertiary, font: { size: 11 } },
          grid: { color: borderSubtle },
          border: { display: false }
        }
      }
    };
  }

  // ==================== 状态 ====================
  let currentDate = new Date();
  let weekEndDate = new Date();
  let chartInstances = {};
  let currentTab = 'today'; // 概览页当前时间标签：today|yesterday|week|lastweek|custom
  let dayCalendar = null;
  let weekCalendar = null;

  // ==================== 工具函数 ====================
  function formatDuration(ms) {
    const s = Math.round(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }

  function formatDate(d) {
    // 使用本地时区构造 YYYY-MM-DD，与 background.js 的 getDateString 保持一致
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  // ==================== 数字增长动画 ====================
  function animateNumber(element, target, duration = 800, suffix = '') {
    const start = 0;
    const startTime = performance.now();

    function update(currentTime) {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // easeOutQuart
      const ease = 1 - Math.pow(1 - progress, 4);
      const current = Math.round(start + (target - start) * ease);
      element.textContent = current + suffix;
      if (progress < 1) {
        requestAnimationFrame(update);
      }
    }
    requestAnimationFrame(update);
  }

  function animateDuration(element, targetMs, duration = 800) {
    const startTime = performance.now();

    function update(currentTime) {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 4);
      const currentMs = Math.round(targetMs * ease);
      element.textContent = formatDuration(currentMs);
      if (progress < 1) {
        requestAnimationFrame(update);
      }
    }
    requestAnimationFrame(update);
  }

  function animateFloat(element, target, decimals = 3, duration = 800) {
    const startTime = performance.now();
    function update(currentTime) {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 4);
      const current = (target * ease).toFixed(decimals);
      element.textContent = current;
      if (progress < 1) requestAnimationFrame(update);
    }
    requestAnimationFrame(update);
  }

  // ==================== 指标对比趋势 ====================
  /**
   * 渲染「主要分类 / 最活跃分类」卡片：分类色点 + 名称
   * @param {HTMLElement} el - stat-value 容器
   * @param {[string, number]|null} topCatEntry - [分类名, 时长(ms)]，无数据时传 null
   */
  function renderTopCatCard(el, topCatEntry) {
    if (!el) return;
    if (!topCatEntry) { el.textContent = '-'; return; }
    const catName = topCatEntry[0];
    const color = getCategoryColor(catName);
    el.innerHTML =
      `<span class="top-cat-dot" style="background:${color}"></span>` +
      `<span class="top-cat-name">${catName}</span>`;
  }

  /**
   * 渲染指标对比趋势徽标
   * @param {HTMLElement} el - 趋势徽标容器（.stat-trend）
   * @param {number} current - 当前值
   * @param {number} previous - 对比期值（昨日 / 上周）
   * @param {boolean} isDuration - 是否为时长（毫秒），影响 title 中的绝对增减量展示
   */
  function setStatTrend(el, current, previous, isDuration = false) {
    if (!el) return;
    // 缺少对比基准或数据非法时隐藏
    if (previous == null || isNaN(previous) || current == null || isNaN(current)) {
      el.className = 'stat-trend hidden';
      return;
    }
    const delta = current - previous;
    // 当前与对比期均为 0 时无对比意义，隐藏
    if (current === 0 && previous === 0) {
      el.className = 'stat-trend hidden';
      return;
    }
    let cls, iconName, text;
    if (delta > 0) {
      cls = 'up'; iconName = 'arrowUp';
    } else if (delta < 0) {
      cls = 'down'; iconName = 'arrowDown';
    } else {
      cls = 'flat'; iconName = null; text = '持平';
    }
    if (delta !== 0) {
      if (previous === 0) {
        // 对比期为 0 时百分比无意义，直接标注「新增」
        text = '新增';
      } else {
        const pct = Math.round((delta / previous) * 100);
        text = (pct > 0 ? '+' : '') + pct + '%';
      }
    }
    // 自定义 tooltip 展示对比期与绝对增减量（替代原生 title，样式与指标提示统一）
    const label = el.dataset.trend || '对比期';
    const absTitle = isDuration ? formatDuration(Math.abs(delta)) : String(Math.abs(delta));
    const sign = delta > 0 ? '+' : (delta < 0 ? '-' : '');
    const trendTipText = delta === 0 ? `${label} 持平` : `${label} ${sign}${absTitle}`;
    el.removeAttribute('title');
    el.dataset.tooltip = trendTipText;
    el.setAttribute('aria-label', trendTipText);
    el.className = 'stat-trend ' + cls;
    const iconHTML = iconName ? TraceIcons.iconHTML(iconName, 12) : '';
    el.innerHTML = `${iconHTML}<span class="stat-trend-text">${text}</span>`;
  }

  function formatDateLabel(d) {
    const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `${d.getMonth() + 1}/${d.getDate()} ${days[d.getDay()]}`;
  }

  function addDays(date, days) {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d;
  }

  function destroyChart(id) {
    if (chartInstances[id]) {
      chartInstances[id].destroy();
      delete chartInstances[id];
    }
  }

  // ==================== 导航 ====================
  function switchView(view) {
    if (view === 'ai') view = 'settings'; // AI 配置已移入设置页
    document.querySelectorAll('.nav-item').forEach(el => {
      const isActive = el.dataset.view === view;
      el.classList.toggle('active', isActive);
      el.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('.view-section').forEach(el => el.classList.toggle('active', el.id === 'view-' + view));

    // 时光回溯按钮仅在概览页显示
    const timelineBtn = document.getElementById('btn-timeline-float');
    if (timelineBtn) timelineBtn.classList.toggle('hidden', view !== 'overview');

    // 使用指南导航栏仅在指南页显示
    const guideNav = document.getElementById('guide-nav');
    if (guideNav) guideNav.classList.toggle('hidden', view !== 'guide');

    if (view === 'overview') loadOverviewByTab();
    else if (view === 'snippets') {
      if (snippetCalendar) {
        snippetCalendar.selectedDate = currentSnippetDate;
        snippetCalendar.setDisplayText(currentSnippetDate);
      }
      loadSnippetsView();
    }
    else if (view === 'sites') loadSitesView();
    else if (view === 'graph') loadGraphView();
    else if (view === 'guide') loadGuideView();
    else if (view === 'settings') { loadSettingsView(); loadAiConfigView(); }
    else if (view === 'qa') loadQaView();
  }

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // ==================== 概览时间标签 ====================

  /** 根据 currentTab 加载日或周数据并切换 day-only / week-only 可见性 */
  async function loadOverviewByTab() {
    // 每次进入概览都重新拉取分类规则，确保与域名管理的最新改派/改名同步
    try {
      const { rules } = await chrome.runtime.sendMessage({ type: 'getCategoryRules' });
      currentCategoryRules = rules || { categories: {} };
      const customCats = Object.keys(currentCategoryRules.categories || {});
      allCategoryNames = [...new Set([...Object.keys(CATEGORY_TOKEN_MAP), ...customCats])];
    } catch (err) {
      console.error('[Trace Dashboard] 加载分类规则失败:', err);
    }

    const dayOnly = document.querySelector('#view-overview .day-only');
    const weekOnly = document.querySelector('#view-overview .week-only');
    const customSelector = document.getElementById('custom-date-selector');
    const aiBtn = document.getElementById('btn-ai-overview');
    const timelineBtn = document.getElementById('btn-timeline-float');

    const isWeek = (currentTab === 'week' || currentTab === 'lastweek');

    if (dayOnly) dayOnly.classList.toggle('hidden', isWeek);
    if (weekOnly) weekOnly.classList.toggle('hidden', !isWeek);

    // 时光回溯按钮仅在日标签下显示
    if (timelineBtn) timelineBtn.classList.toggle('hidden', isWeek);

    // 自定义日期选择器仅 custom 标签可见
    if (customSelector) customSelector.classList.toggle('hidden', currentTab !== 'custom');

    // AI 按钮文案：日报 / 周报
    if (aiBtn) {
      aiBtn.title = isWeek ? 'AI 生成周报' : 'AI 生成日报';
      const label = isWeek ? 'AI 周报' : 'AI 日报';
      aiBtn.innerHTML = `<span data-icon="sparkles" data-size="16"></span> ${label}`;
      // 重新渲染图标 SVG
      const iconSpan = aiBtn.querySelector('[data-icon]');
      if (iconSpan && window.TraceIcons) {
        iconSpan.innerHTML = TraceIcons.iconHTML('sparkles', 16);
      }
    }

    if (isWeek) {
      if (currentTab === 'week') {
        weekEndDate = new Date(); // 本周 = 今天
        loadWeekView(formatDate(weekEndDate));
      } else {
        // 上周 = 今天 - 7
        weekEndDate = addDays(new Date(), -7);
        loadWeekView(formatDate(weekEndDate));
      }
    } else {
      if (currentTab === 'today') {
        currentDate = new Date();
        loadDayView(formatDate(currentDate));
      } else if (currentTab === 'yesterday') {
        currentDate = addDays(new Date(), -1);
        loadDayView(formatDate(currentDate));
      } else if (currentTab === 'custom') {
        loadDayView(formatDate(currentDate));
      }
    }
  }

  /** 时间标签点击 */
  document.querySelectorAll('.time-tabs .tab').forEach(tab => {
    tab.addEventListener('click', () => {
      currentTab = tab.dataset.range;
      document.querySelectorAll('.time-tabs .tab').forEach(t => {
        const isActive = t === tab;
        t.classList.toggle('active', isActive);
        t.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
      loadOverviewByTab();
    });
  });

  // ==================== 日视图 ====================
  let currentDaySessions = [];
  let currentDayTopDomains = [];
  let currentDayTotalDuration = 0;
  let currentDayFilterCat = null;
  let currentDayPages = [];        // 页面价值排行（全量，含评分）
  let dayPageSortMode = 'pvs';
  let dayPageLimit = 10;
  let currentWeekPages = [];
  let weekPageSortMode = 'pvs';
  let weekPageLimit = 20;

  async function loadDayView(dateStr) {
    currentDayFilterCat = null;
    document.getElementById('day-filter-bar').classList.add('hidden');

    if (dayCalendar) {
      dayCalendar.selectedDate = dateStr;
      dayCalendar.setDisplayText(dateStr);
    }

    // 同步拉取前一日数据用于对比
    const prevDateStr = formatDate(addDays(new Date(dateStr), -1));
    const [{ stats }, { sessions }, prevRes] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: dateStr }),
      chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr }),
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: prevDateStr })
    ]);
    const prevStats = prevRes?.stats || {};

    currentDaySessions = sessions || [];
    currentDayTopDomains = stats?.topDomains || [];
    currentDayTotalDuration = stats?.totalDuration || 0;

    if (!stats || stats.totalDuration === 0) {
      document.getElementById('day-total').textContent = '0h 0m';
      document.getElementById('day-domains').textContent = '0';
      document.getElementById('day-pages').textContent = '0';
      document.getElementById('day-top-cat').textContent = '-';
      // 当日无数据时隐藏全部趋势徽标
      ['day-total-trend', 'day-domains-trend', 'day-pages-trend'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.className = 'stat-trend hidden';
      });
      destroyChart('day');
      const sumEl = document.getElementById('day-chart-summary');
      if (sumEl) sumEl.textContent = '';
      document.getElementById('day-domain-list').innerHTML = '<div class="empty-tip">当日无数据</div>';
      document.getElementById('day-page-list').innerHTML = '<div class="empty-tip">暂无足够的浏览记录生成页面排名</div>';
      return;
    }

    animateDuration(document.getElementById('day-total'), stats.totalDuration);
    animateNumber(document.getElementById('day-domains'), stats.domainCount || 0);
    animateNumber(document.getElementById('day-pages'), stats.pageCount || 0);

    const topCat = Object.entries(stats.categoryBreakdown || {}).sort((a, b) => b[1] - a[1])[0];
    renderTopCatCard(document.getElementById('day-top-cat'), topCat);

    // 渲染与昨日对比的趋势徽标
    setStatTrend(document.getElementById('day-total-trend'), stats.totalDuration, prevStats.totalDuration, true);
    setStatTrend(document.getElementById('day-domains-trend'), stats.domainCount || 0, prevStats.domainCount || 0, false);
    setStatTrend(document.getElementById('day-pages-trend'), stats.pageCount || 0, prevStats.pageCount || 0, false);

    renderDayChart(currentDaySessions, stats.totalDuration);
    renderDayDomainList(currentDayTopDomains, currentDayTotalDuration);
    renderDayPageRanking();
  }

  let lastLegendClickTime = 0;

  function renderDayChart(sessions, totalDurationMs) {
    destroyChart('day');
    const canvas = document.getElementById('day-chart');
    if (!canvas) return;

    const hourlyByCat = {};
    (sessions || []).forEach(s => {
      // 与后台 dailyStats 口径对齐：排除零/负时长、异常超长会话
      if (!s.duration || s.duration <= 0) return;
      if (s.duration > MAX_SESSION_DURATION_MS) return;
      // 单会话有效时长上限 60min，剔除睡眠/僵尸期间虚增时长
      const effDur = Math.min(s.duration, SESSION_CAP_MS);
      const cat = normalizeCategory(s.category);
      if (!hourlyByCat[cat]) hourlyByCat[cat] = new Array(24).fill(0);
      // 按小时切分：跨小时会话分配到各小时，每小时不超过 60 分钟
      // 存毫秒，最后统一转分钟（避免逐条四舍五入导致与 dailyStats 不一致）
      const byHour = splitDurationByHour(s.startTime, effDur);
      Object.entries(byHour).forEach(([h, ms]) => {
        hourlyByCat[cat][+h] += ms;
      });
    });

    const datasets = Object.keys(hourlyByCat).filter(c => hourlyByCat[c].some(v => v > 0)).map(cat => {
      const color = getCategoryColor(cat);
      return {
        label: cat,
        data: hourlyByCat[cat].map(ms => Math.round(ms / 60000)),
        borderColor: color,
        backgroundColor: colorToRgba(color, 0.15),
        fill: true,
        tension: 0.4,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 5,
        pointHoverBackgroundColor: color,
        pointHoverBorderColor: '#fff',
        pointHoverBorderWidth: 2
      };
    });

    // 汇总虚线（所有分类逐小时总和，先累加毫秒再转分钟，与 popup 口径一致）
    const totalPerHour = new Array(24).fill(0);
    Object.values(hourlyByCat).forEach(arr => {
      arr.forEach((ms, i) => { totalPerHour[i] += ms; });
    });
    const brandColor = cssVar('--color-brand', '#FFE600');
    const brandRgb = getComputedStyle(document.documentElement).getPropertyValue('--theme-color-rgb').trim() || '255, 230, 0';
    datasets.push({
      label: '汇总',
      data: totalPerHour.map(ms => Math.round(ms / 60000)),
      borderColor: brandColor,
      backgroundColor: function(ctx) {
        const chart = ctx.chart;
        const { ctx: canvasCtx, chartArea } = chart;
        if (!chartArea) return 'rgba(' + brandRgb + ', 0.06)';
        const gradient = canvasCtx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
        gradient.addColorStop(0, 'rgba(' + brandRgb + ', 0.10)');
        gradient.addColorStop(1, 'rgba(' + brandRgb + ', 0)');
        return gradient;
      },
      fill: true,
      tension: 0.45,
      borderWidth: 1.5,
      borderDash: [3, 6],
      borderDashOffset: 0,
      pointRadius: 0,
      pointHoverRadius: 5,
      pointHoverBackgroundColor: brandColor,
      pointHoverBorderColor: '#fff',
      pointHoverBorderWidth: 2,
      order: 999,
      z: 10
    });

    chartInstances.day = new Chart(canvas, {
      type: 'line',
      data: {
        labels: Array.from({ length: 24 }, (_, i) => `${i}时`),
        datasets
      },
      options: {
        ...getChartBaseOptions(),
        interaction: { mode: 'index', intersect: false },
        scales: {
          ...getChartBaseOptions().scales,
          y: { ...getChartBaseOptions().scales.y, title: { display: true, text: '分钟', color: cssVar('--color-text-tertiary', 'rgba(148,163,184,0.5)') } }
        },
        plugins: {
          legend: {
            align: 'end',
            labels: {
              filter: function(item) { return item.text !== '汇总'; }
            },
            onClick: (evt, legendItem, legend) => {
              const now = Date.now();
              const isDoubleClick = (now - lastLegendClickTime < 300);
              lastLegendClickTime = now;

              if (isDoubleClick) {
                clearDayCategoryFilter();
              } else {
                applyDayCategoryFilter(legendItem.text);
              }
            }
          },
          tooltip: {
            ...getChartBaseOptions().plugins.tooltip,
            callbacks: {
              label: function(context) {
                return context.dataset.label + ': ' + context.parsed.y + ' 分钟';
              }
            }
          }
        }
      }
    });
  }

  function renderDayDomainList(topDomains, totalDuration) {
    const container = document.getElementById('day-domain-list');
    if (!topDomains.length) {
      container.innerHTML = '<div class="empty-tip">无数据</div>';
      return;
    }
    // 占比分母优先用 totalDuration（含所有域名），否则用列表之和（筛选场景）
    const total = totalDuration || topDomains.reduce((s, x) => s + x.duration, 0);
    container.innerHTML = `
      <div class="table-row table-header">
        <span class="table-cell-rank">排名</span>
        <span class="table-cell-domain">域名</span>
        <span class="table-cell-duration">时长</span>
        <span class="table-cell-bar">占比</span>
        <span class="table-cell-visits">访问</span>
        <span class="table-cell-cat">分类</span>
      </div>
      ${topDomains.map((d, i) => {
        const color = getCategoryColor(d.category || '其他');
        const pct = total > 0 ? (d.duration / total) * 100 : 0;
        const pctStr = pct.toFixed(pct < 10 ? 1 : 0);
        const visits = (d.visits != null && d.visits > 0) ? d.visits : '-';
        return `
          <div class="table-row domain-row" data-domain="${d.domain}" data-pct="${Math.round(pct)}" data-visits="${d.visits || 0}" data-duration="${d.duration || 0}" style="--pct:0%; --bar-color:${color}22;">
            <span class="table-cell-rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="table-cell-domain">${d.domain}</span>
            <span class="table-cell-duration">${formatDuration(d.duration)}</span>
            <span class="table-cell-bar">
              <span class="bar-track"><span class="bar-fill" style="width:0%; background:${color}"></span></span>
              <span class="bar-label">${pctStr}%</span>
            </span>
            <span class="table-cell-visits">${visits}</span>
            <span class="table-cell-cat"><span class="cat-tag" style="background:${color}22;color:${color}">${d.category || '其他'}</span></span>
          </div>
        `;
      }).join('')}
    `;

    container.querySelectorAll('.domain-row').forEach(row => {
      row.addEventListener('click', () => {
        // 复用排行行的 visits/duration，保证与「访问次数」展示完全一致
        openDomainModal(row.dataset.domain, 'overview', {
          visits: parseInt(row.dataset.visits, 10) || 0,
          duration: parseInt(row.dataset.duration, 10) || 0
        });
      });
    });

    // 进度条展开动画：下一帧将 --pct 与 bar-fill width 设为目标值，触发过渡
    requestAnimationFrame(() => requestAnimationFrame(() => {
      container.querySelectorAll('.domain-row[data-pct]').forEach(el => {
        el.style.setProperty('--pct', el.dataset.pct + '%');
      });
      container.querySelectorAll('.bar-fill').forEach(el => {
        const row = el.closest('.domain-row');
        if (row) el.style.width = row.dataset.pct + '%';
      });
    }));
  }

  // ==================== 页面价值排行 ====================

  /**
   * 渲染页面价值排行表（日/周通用）
   * @param {string} containerId - 容器元素 ID
   * @param {Array} pages - 页面数组（已计算 PVS）
   * @param {string} sortMode - 排序模式 pvs/duration/depth
   * @param {number} limit - 显示条数
   */
  function renderPageRankingTable(containerId, pages, sortMode, limit) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!pages || pages.length === 0) {
      container.innerHTML = '<div class="empty-tip">暂无足够的浏览记录生成页面排名</div>';
      return;
    }

    // 排序
    const sorted = [...pages];
    if (sortMode === 'duration') {
      sorted.sort((a, b) => b.totalDuration - a.totalDuration);
    } else if (sortMode === 'depth') {
      sorted.sort((a, b) => b.maxScrollDepth - a.maxScrollDepth);
    } else {
      sorted.sort((a, b) => b.pvs - a.pvs);
    }

    const display = sorted.slice(0, limit);
    const total = sorted.length;

    container.innerHTML = `
      <div class="table-row table-header page-rank-header">
        <span class="table-cell-rank">#</span>
        <span class="page-cell-info">页面</span>
        <span class="page-cell-score">评分</span>
        <span class="page-cell-depth">深度</span>
        <span class="page-cell-duration">时长</span>
        <span class="page-cell-visits">次数</span>
      </div>
      ${display.map((p, i) => {
        const tier = TraceScoring.getScoreTier(p.pvs);
        const color = getCategoryColor(p.category || '其他');
        const faviconHtml = p.favicon
          ? `<img class="page-favicon" src="${escapeAttr(p.favicon)}" alt="" data-favicon>`
          : `<span class="page-favicon-icon" style="color:${color}">${TraceIcons.iconHTML('book', 14)}</span>`;
        const displayTitle = p.title.length > 80 ? p.title.slice(0, 80) + '…' : p.title;
        return `
          <div class="table-row page-rank-row" data-nurl="${escapeAttr(p.normalizedUrl)}" data-pvs="${p.pvs}" style="--pct:0%">
            <span class="table-cell-rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="page-cell-info">
              ${faviconHtml}
              <span class="page-info-text">
                <span class="page-title" title="${escapeAttr(p.title)}">${escapeHtml(displayTitle)}</span>
                <span class="page-domain">${escapeHtml(p.domain)}</span>
              </span>
              <span class="page-tier-tag ${tier.cls}">${tier.label}</span>
            </span>
            <span class="page-cell-score">
              <span class="score-value ${tier.cls}">${p.pvs.toFixed(1)}</span>
              <span class="score-bar-track"><span class="score-bar-fill ${tier.cls}" style="width:0%"></span></span>
            </span>
            <span class="page-cell-depth">
              <span class="depth-label">${p.maxScrollDepth}%</span>
              <span class="depth-bar-track"><span class="depth-bar-fill" style="width:0%"></span></span>
            </span>
            <span class="page-cell-duration">${formatDuration(p.totalDuration)}</span>
            <span class="page-cell-visits">${p.visitCount}</span>
          </div>
          <div class="page-rank-detail hidden" data-nurl="${escapeAttr(p.normalizedUrl)}"></div>
        `;
      }).join('')}
      ${total > limit ? `<div class="page-rank-footer"><button class="btn-text page-rank-showall" data-total="${total}">查看全部 ${total} 个页面 →</button></div>` : ''}
    `;

    // 评分进度条 + 深度条展开动画
    requestAnimationFrame(() => requestAnimationFrame(() => {
      container.querySelectorAll('.page-rank-row[data-pvs]').forEach(row => {
        const pvs = parseFloat(row.dataset.pvs) || 0;
        const scoreFill = row.querySelector('.score-bar-fill');
        if (scoreFill) scoreFill.style.width = Math.min(pvs, 100) + '%';
        const depthFill = row.querySelector('.depth-bar-fill');
        if (depthFill) {
          const depthLabel = row.querySelector('.depth-label');
          const depth = depthLabel ? parseInt(depthLabel.textContent, 10) : 0;
          depthFill.style.width = Math.min(depth, 100) + '%';
        }
      });
    }));

    // favicon 加载失败时替换为默认图标（避免 CSP 拦截内联 onerror）
    container.querySelectorAll('img[data-favicon]').forEach(img => {
      img.addEventListener('error', () => {
        const span = document.createElement('span');
        span.className = 'page-favicon-icon';
        span.innerHTML = TraceIcons.iconHTML('book', 14);
        img.replaceWith(span);
      });
    });

    // 行点击：展开/折叠会话详情
    container.querySelectorAll('.page-rank-row').forEach(row => {
      row.addEventListener('click', () => {
        const nurl = row.dataset.nurl;
        const detail = Array.from(container.querySelectorAll('.page-rank-detail'))
          .find(el => el.dataset.nurl === nurl);
        if (!detail) return;
        if (!detail.classList.contains('hidden')) {
          // 折叠
          detail.classList.add('hidden');
          row.classList.remove('expanded');
          return;
        }
        // 展开
        row.classList.add('expanded');
        detail.classList.remove('hidden');
        if (!detail.innerHTML) {
          const page = pages.find(p => p.normalizedUrl === nurl);
          if (page) detail.innerHTML = buildPageDetailHtml(page);
        }
      });
    });

    // "查看全部"按钮
    const showAllBtn = container.querySelector('.page-rank-showall');
    if (showAllBtn) {
      showAllBtn.addEventListener('click', () => {
        const total = parseInt(showAllBtn.dataset.total, 10) || 0;
        if (containerId === 'day-page-list') {
          dayPageLimit = Math.min(total, 100);
          const select = document.getElementById('day-page-limit');
          if (select) select.value = String(dayPageLimit);
          renderPageRankingTable('day-page-list', currentDayPages, dayPageSortMode, dayPageLimit);
        } else {
          weekPageLimit = Math.min(total, 200);
          const select = document.getElementById('week-page-limit');
          if (select) select.value = String(weekPageLimit);
          renderPageRankingTable('week-page-list', currentWeekPages, weekPageSortMode, weekPageLimit);
        }
      });
    }
  }

  /**
   * 构建行展开的会话详情 HTML
   */
  function buildPageDetailHtml(page) {
    const sessions = (page.sessions || []).slice().sort((a, b) => (b.startTime || 0) - (a.startTime || 0));
    const avgDepth = sessions.length > 0
      ? Math.round(sessions.reduce((s, x) => s + (x.maxScrollDepth || 0), 0) / sessions.length)
      : 0;
    const catColor = getCategoryColor(page.category || '其他');
    const sessionRows = sessions.map(s => {
      const tier = TraceScoring.getScoreTier(TraceScoring.calculatePVS(
        s.visibleDuration, s.duration, s.maxScrollDepth, s.pageType
      ).pvs);
      const time = new Date(s.startTime || 0);
      const timeStr = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
      const dateStr = s.date || '';
      return `
        <div class="page-detail-session">
          <span class="ds-time">${dateStr ? dateStr.slice(5) + ' ' : ''}${timeStr}</span>
          <span class="ds-duration">${formatDuration(s.duration || 0)}</span>
          <span class="ds-depth">深度 ${s.maxScrollDepth || 0}%</span>
          <span class="ds-tier ${tier.cls}">${tier.label}</span>
        </div>
      `;
    }).join('');

    return `
      <div class="page-detail-inner">
        <div class="page-detail-summary">
          <span>分类 <span class="cat-tag" style="background:${catColor}22;color:${catColor}">${page.category || '其他'}</span></span>
          <span>总时长 <strong>${formatDuration(page.totalDuration)}</strong></span>
          <span>最大深度 <strong>${page.maxScrollDepth}%</strong></span>
          <span>平均深度 <strong>${avgDepth}%</strong></span>
          <span>访问 <strong>${page.visitCount} 次</strong></span>
          <a href="${escapeAttr(page.url)}" target="_blank" rel="noopener" class="btn-text page-detail-open">打开页面 ↗</a>
        </div>
        ${sessionRows ? `<div class="page-detail-sessions">${sessionRows}</div>` : ''}
      </div>
    `;
  }

  /**
   * 计算并渲染日视图页面排行
   */
  function renderDayPageRanking() {
    const sessions = currentDayFilterCat
      ? currentDaySessions.filter(s => normalizeCategory(s.category) === currentDayFilterCat)
      : currentDaySessions;
    currentDayPages = TraceScoring.aggregateAndScore(sessions);
    renderPageRankingTable('day-page-list', currentDayPages, dayPageSortMode, dayPageLimit);
  }

  /**
   * 计算并渲染周视图页面排行
   */
  function renderWeekPageRanking(allSessions) {
    const sessions = currentWeekFilterCat
      ? allSessions.filter(s => normalizeCategory(s.category) === currentWeekFilterCat)
      : allSessions;
    currentWeekPages = TraceScoring.aggregateAndScore(sessions);
    renderPageRankingTable('week-page-list', currentWeekPages, weekPageSortMode, weekPageLimit);
  }

  // 域名详情弹窗
  function openDomainModal(domain, context = 'overview', opts = {}) {
    const overlay = document.getElementById('domain-modal-overlay');
    document.getElementById('domain-modal-title').textContent = '域名详情 · ' + domain;
    overlay.classList.remove('hidden');
    renderDomainModal(domain, context, opts);
  }

  function closeDomainModal() {
    document.getElementById('domain-modal-overlay').classList.add('hidden');
  }

  document.getElementById('domain-modal-close').addEventListener('click', closeDomainModal);
  document.getElementById('domain-modal-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeDomainModal();
  });

  function updateDomainModalLabels(scope) {
    const descMap = {
      '今日': ['今日浏览累加', '访问次数', '时长÷次数', '滚动深度平均', '有效浏览时长占比', '深度阅读次数'],
      '近30日': ['近30日累加', '近30日浏览次数', '近30日平均', '近30日平均', '近30日平均', '近30日深度阅读次数']
    };
    const labels = descMap[scope] || descMap['近30日'];
    document.querySelectorAll('#domain-modal-stats .stat-desc').forEach((el, i) => {
      if (labels[i]) el.textContent = labels[i];
    });
    const chartTitle = document.getElementById('domain-modal-chart-title');
    if (chartTitle) chartTitle.textContent = scope === '今日' ? '今日24小时活跃趋势' : '近30日访问趋势';
  }

  async function renderDomainModal(domain, context = 'overview', opts = {}) {
    if (context === 'sites') {
      // 域名管理页面：近30日数据
      const { history, totalDuration, totalVisits, sessions } = await chrome.runtime.sendMessage({ type: 'getDomainHistory', domain, days: 30 });
      const allSessions = (sessions || []).sort((a, b) => b.startTime - a.startTime);
      if (allSessions.length === 0) return;

      const totalMs = totalDuration || 0;
      const avgMs = totalVisits > 0 ? totalMs / totalVisits : 0;

      updateDomainModalLabels('近30日');
      animateDuration(document.getElementById('domain-modal-total'), totalMs);
      animateNumber(document.getElementById('domain-modal-visits'), totalVisits || 0);
      animateDuration(document.getElementById('domain-modal-avg'), avgMs);

      const depthSessions = allSessions.filter(s => (s.maxScrollDepth || 0) > 0);
      if (depthSessions.length > 0) {
        const avgDepth = Math.round(depthSessions.reduce((sum, s) => sum + (s.maxScrollDepth || 0), 0) / depthSessions.length);
        const avgPurity = Math.round(
          depthSessions.reduce((sum, s) => sum + ((s.visibleDuration || 0) / (s.duration || 1)), 0) / depthSessions.length * 100
        );
        const deepCount = depthSessions.filter(s => (s.maxScrollDepth || 0) >= 80).length;
        animateNumber(document.getElementById('domain-modal-depth'), avgDepth, 800, '%');
        animateNumber(document.getElementById('domain-modal-purity'), avgPurity, 800, '%');
        animateNumber(document.getElementById('domain-modal-deep'), deepCount);
      } else {
        document.getElementById('domain-modal-depth').textContent = '-';
        document.getElementById('domain-modal-purity').textContent = '-';
        document.getElementById('domain-modal-deep').textContent = '0';
      }

      renderDomainModalChart(history || []);
      // 域名管理页面不显示时间线
      const timelineWrap = document.getElementById('domain-modal-timeline-wrap');
      if (timelineWrap) timelineWrap.classList.add('hidden');
    } else {
      // 概览页面：单日数据（今日/昨日）
      const dateStr = (dayCalendar ? dayCalendar.selectedDate : null) || formatDate(new Date());
      const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr, limit: 2000 });
      const filtered = (sessions || []).filter(s => matchDomain(s.domain, domain)).sort((a, b) => b.startTime - a.startTime);
      if (filtered.length === 0 && !(opts.visits > 0)) return;

      // visits / totalMs 优先复用排行传入的值，确保与「访问次数」展示一致；
      // 缺失时才回退到 sessions 重算（含 duration>0 过滤，与后台 stats 口径对齐）
      const validFiltered = filtered.filter(s => (s.duration || 0) > 0);
      const totalMs = (opts.duration && opts.duration > 0)
        ? opts.duration
        : validFiltered.reduce((s, x) => s + (x.duration || 0), 0);
      const visits = (opts.visits && opts.visits > 0)
        ? opts.visits
        : validFiltered.length;
      const avgMs = visits > 0 ? totalMs / visits : 0;

      updateDomainModalLabels('今日');
      animateDuration(document.getElementById('domain-modal-total'), totalMs);
      animateNumber(document.getElementById('domain-modal-visits'), visits);
      animateDuration(document.getElementById('domain-modal-avg'), avgMs);

      const depthSessions = filtered.filter(s => (s.maxScrollDepth || 0) > 0);
      if (depthSessions.length > 0) {
        const avgDepth = Math.round(depthSessions.reduce((sum, s) => sum + (s.maxScrollDepth || 0), 0) / depthSessions.length);
        const avgPurity = Math.round(
          depthSessions.reduce((sum, s) => sum + ((s.visibleDuration || 0) / (s.duration || 1)), 0) / depthSessions.length * 100
        );
        const deepCount = depthSessions.filter(s => (s.maxScrollDepth || 0) >= 80).length;
        animateNumber(document.getElementById('domain-modal-depth'), avgDepth, 800, '%');
        animateNumber(document.getElementById('domain-modal-purity'), avgPurity, 800, '%');
        animateNumber(document.getElementById('domain-modal-deep'), deepCount);
      } else {
        document.getElementById('domain-modal-depth').textContent = '-';
        document.getElementById('domain-modal-purity').textContent = '-';
        document.getElementById('domain-modal-deep').textContent = '0';
      }

      renderDomainModalChartHourly(filtered);

      // 概览页面显示浏览时间线
      const timelineWrap = document.getElementById('domain-modal-timeline-wrap');
      if (timelineWrap) timelineWrap.classList.remove('hidden');
      const timelineEl = document.getElementById('domain-modal-timeline');
      if (timelineEl) timelineEl.innerHTML = renderDomainTimelineItems(filtered);
    }
  }

  function renderDomainModalChart(history) {
    destroyChart('domainModal');
    const canvas = document.getElementById('domain-modal-chart');
    if (!canvas) return;

    const labels = history.map(h => {
      const d = new Date(h.date);
      return `${d.getMonth() + 1}/${d.getDate()}`;
    });
    const data = history.map(h => Math.round((h.duration || 0) / 60000));

    const themeColor = getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim() || '#FFE600';
    const themeRgb = getComputedStyle(document.documentElement).getPropertyValue('--theme-color-rgb').trim() || '255,230,0';

    chartInstances.domainModal = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: '分钟',
          data,
          borderColor: themeColor,
          backgroundColor: `rgba(${themeRgb},0.15)`,
          fill: true,
          tension: 0.4,
          pointRadius: 2,
          pointHoverRadius: 5,
          pointBackgroundColor: themeColor,
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: 'rgba(148,163,184,0.4)', font: { size: 10 }, maxTicksLimit: 10 }
          },
          y: {
            beginAtZero: true,
            grid: { color: 'rgba(148,163,184,0.08)' },
            ticks: { color: 'rgba(148,163,184,0.4)', font: { size: 10 } }
          }
        }
      }
    });
  }

  function renderDomainModalChartHourly(sessions) {
    destroyChart('domainModal');
    const canvas = document.getElementById('domain-modal-chart');
    if (!canvas) return;

    const byHour = new Array(24).fill(0);
    sessions.forEach(s => {
      const h = new Date(s.startTime).getHours();
      byHour[h] += (s.duration || 0);
    });

    const labels = byHour.map((_, i) => `${String(i).padStart(2, '0')}:00`);
    const data = byHour.map(ms => Math.round(ms / 60000));

    const themeColor = getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim() || '#FFE600';
    const themeRgb = getComputedStyle(document.documentElement).getPropertyValue('--theme-color-rgb').trim() || '255,230,0';

    chartInstances.domainModal = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: '分钟',
          data,
          borderColor: themeColor,
          backgroundColor: `rgba(${themeRgb},0.15)`,
          fill: true,
          tension: 0.4,
          pointRadius: 3,
          pointHoverRadius: 6,
          pointBackgroundColor: themeColor,
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: 'rgba(148,163,184,0.4)', font: { size: 10 }, maxTicksLimit: 12 }
          },
          y: {
            beginAtZero: true,
            grid: { color: 'rgba(148,163,184,0.08)' },
            ticks: { color: 'rgba(148,163,184,0.4)', font: { size: 10 } }
          }
        }
      }
    });
  }

  function renderDomainTimelineItems(sessions) {
    return sessions.map(s => {
      const date = new Date(s.startTime);
      const timeStr = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      const maxDepth = s.maxScrollDepth || 0;
      const depthClass = maxDepth >= 80 ? 'depth-high' : (maxDepth >= 30 ? 'depth-medium' : 'depth-low');
      const depthHtml = maxDepth > 0 ? `
        <div class="depth-bar">
          <div class="depth-track"><div class="depth-fill ${depthClass}" style="width:${maxDepth}%"></div></div>
          <span class="depth-label">${maxDepth}%</span>
        </div>
      ` : '';
      const url = s.url || '';
      const displayUrl = url.length > 70 ? url.slice(0, 70) + '...' : url;
      const urlHtml = url ? `<div class="timeline-url"><a href="${url}" target="_blank" rel="noopener noreferrer" title="${url}">${displayUrl}</a></div>` : '';
      return `
        <div class="timeline-item">
          <div class="timeline-time">${timeStr}</div>
          <div class="timeline-body">
            <div class="timeline-title">${s.title || s.domain}</div>
            ${urlHtml}
            <div class="timeline-summary">${s.summary || ''}</div>
            ${(s.keywords || []).length ? `<div class="timeline-keywords">${s.keywords.map(k => `<span>${k}</span>`).join('')}</div>` : ''}
            ${depthHtml}
          </div>
          <div style="white-space:nowrap;font-size:12px;color:rgba(148,163,184,0.6)">${formatDuration(s.duration || 0)}</div>
        </div>
      `;
    }).join('');
  }

  function applyDayCategoryFilter(cat) {
    currentDayFilterCat = cat;
    document.getElementById('day-filter-label').textContent = cat;
    document.getElementById('day-filter-bar').classList.remove('hidden');

    const filtered = currentDaySessions.filter(s => (s.category || '其他') === cat);
    const domainMap = {};
    filtered.forEach(s => {
      if (!domainMap[s.domain]) domainMap[s.domain] = { duration: 0, visits: 0 };
      domainMap[s.domain].duration += (s.duration || 0);
      domainMap[s.domain].visits += 1;
    });
    const list = Object.entries(domainMap)
      .map(([domain, v]) => ({ domain, duration: v.duration, visits: v.visits, category: cat }))
      .sort((a, b) => b.duration - a.duration);

    renderDayDomainList(list);
    renderDayPageRanking();

    // 同步曲线图：只显示选中分类和汇总虚线，隐藏其他
    const chart = chartInstances.day;
    if (chart) {
      chart.data.datasets.forEach(ds => {
        ds.hidden = (ds.label !== cat && ds.label !== '汇总');
      });
      chart.update();
    }
  }

  function clearDayCategoryFilter() {
    currentDayFilterCat = null;
    document.getElementById('day-filter-bar').classList.add('hidden');
    renderDayDomainList(currentDayTopDomains, currentDayTotalDuration);
    renderDayPageRanking();

    // 同步曲线图：恢复显示所有分类
    const chart = chartInstances.day;
    if (chart) {
      chart.data.datasets.forEach(ds => {
        ds.hidden = false;
      });
      chart.update();
    }
  }

  // ==================== 周视图 ====================
  let currentWeekFilterCat = null;
  let lastWeekLegendClickTime = 0;
  let currentWeekTopDomains = [];

  async function loadWeekView(endStr) {
    currentWeekFilterCat = null;
    const wfb0 = document.getElementById('week-filter-bar');
    if (wfb0) wfb0.classList.add('hidden');
    const end = new Date(endStr);
    const start = addDays(end, -6);
    if (weekCalendar) {
      weekCalendar.selectedDate = endStr;
      const ws = addDays(end, -6);
      weekCalendar.setDisplayText(`${formatDate(ws)} ~ ${formatDate(end)}`);
    }

    const dates = [];
    for (let i = 0; i < 7; i++) dates.push(formatDate(addDays(start, i)));
    // 上一周日期区间用于对比
    const prevStart = addDays(start, -7);
    const prevDates = [];
    for (let i = 0; i < 7; i++) prevDates.push(formatDate(addDays(prevStart, i)));

    const [statsList, prevStatsList, weekSessionResults] = await Promise.all([
      Promise.all(dates.map(d =>
        chrome.runtime.sendMessage({ type: 'getDailyStats', date: d }).then(r => r.stats)
      )),
      Promise.all(prevDates.map(d =>
        chrome.runtime.sendMessage({ type: 'getDailyStats', date: d }).then(r => r.stats)
      )),
      Promise.all(dates.map(d =>
        chrome.runtime.sendMessage({ type: 'getSessions', date: d }).then(r => r.sessions || [])
      ))
    ]);
    const allWeekSessions = weekSessionResults.flat();

    // 计算统计卡片
    let totalDuration = 0;
    let activeDays = 0;
    const allCategoryBreakdown = {};
    const domainMap = {};

    statsList.forEach(stats => {
      if (!stats) return;
      totalDuration += stats.totalDuration || 0;
      if (stats.totalDuration > 0) activeDays++;
      Object.entries(stats.categoryBreakdown || {}).forEach(([cat, ms]) => {
        allCategoryBreakdown[cat] = (allCategoryBreakdown[cat] || 0) + ms;
      });
      (stats.topDomains || []).forEach(d => {
        const key = d.domain;
        if (!domainMap[key]) {
          domainMap[key] = { duration: 0, visits: 0, category: d.category || '其他' };
        }
        domainMap[key].duration += d.duration;
        domainMap[key].visits += (d.visits || 0);
      });
    });

    // 聚合上一周对比数据
    let prevTotalDuration = 0;
    let prevActiveDays = 0;
    prevStatsList.forEach(stats => {
      if (!stats) return;
      prevTotalDuration += stats.totalDuration || 0;
      if (stats.totalDuration > 0) prevActiveDays++;
    });
    const prevAvgDuration = Math.round(prevTotalDuration / 7);

    const avgDuration = Math.round(totalDuration / 7);
    const topCat = Object.entries(allCategoryBreakdown).sort((a, b) => b[1] - a[1])[0];

    animateDuration(document.getElementById('week-total'), totalDuration);
    animateDuration(document.getElementById('week-avg'), avgDuration);
    animateNumber(document.getElementById('week-active-days'), activeDays, 800, '/7');
    renderTopCatCard(document.getElementById('week-top-cat'), topCat);

    // 渲染与上周对比的趋势徽标
    setStatTrend(document.getElementById('week-total-trend'), totalDuration, prevTotalDuration, true);
    setStatTrend(document.getElementById('week-avg-trend'), avgDuration, prevAvgDuration, true);
    setStatTrend(document.getElementById('week-active-days-trend'), activeDays, prevActiveDays, false);

    currentWeekTopDomains = Object.entries(domainMap)
      .map(([domain, info]) => ({ domain, duration: info.duration, visits: info.visits, category: info.category }))
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 20);

    renderWeekDomainList(currentWeekTopDomains);
    renderWeekChart(statsList, dates);
    renderWeekPie(statsList);
    renderWeekHeatmap(statsList, dates);
    renderWeekPageRanking(allWeekSessions);
  }

  function applyWeekCategoryFilter(cat) {
    currentWeekFilterCat = cat;
    const wfl = document.getElementById('week-filter-label');
    if (wfl) wfl.textContent = cat;
    const wfb = document.getElementById('week-filter-bar');
    if (wfb) wfb.classList.remove('hidden');
    // 同步柱状图
    const barChart = chartInstances.week;
    if (barChart) {
      barChart.data.datasets.forEach(ds => {
        ds.hidden = (ds.label !== cat);
      });
      barChart.update();
    }
    // 同步饼图
    const pieChart = chartInstances.weekPie;
    if (pieChart) {
      const meta = pieChart.getDatasetMeta(0);
      meta.data.forEach((arc, index) => {
        arc.hidden = (pieChart.data.labels[index] !== cat);
      });
      pieChart.update();
    }
    // 周视图已用热力图替代域名排行，此处仅当容器存在时同步
    const filtered = currentWeekTopDomains.filter(d => (d.category || '其他') === cat);
    renderWeekDomainList(filtered);
    // 同步页面排行筛选
    if (currentWeekPages.length > 0) {
      const filteredPages = currentWeekPages.filter(p => normalizeCategory(p.category) === cat);
      renderPageRankingTable('week-page-list', filteredPages, weekPageSortMode, weekPageLimit);
    }
  }

  function clearWeekCategoryFilter() {
    currentWeekFilterCat = null;
    const wfb2 = document.getElementById('week-filter-bar');
    if (wfb2) wfb2.classList.add('hidden');
    // 恢复柱状图
    const barChart = chartInstances.week;
    if (barChart) {
      barChart.data.datasets.forEach(ds => {
        ds.hidden = false;
      });
      barChart.update();
    }
    // 恢复饼图
    const pieChart = chartInstances.weekPie;
    if (pieChart) {
      const meta = pieChart.getDatasetMeta(0);
      meta.data.forEach(arc => {
        arc.hidden = false;
      });
      pieChart.update();
    }
    // 恢复域名排行
    renderWeekDomainList(currentWeekTopDomains);
    // 恢复页面排行
    renderPageRankingTable('week-page-list', currentWeekPages, weekPageSortMode, weekPageLimit);
  }

  function renderWeekChart(statsList, dates) {
    destroyChart('week');
    const canvas = document.getElementById('week-chart');
    if (!canvas) return;

    const dailyByCat = {};
    statsList.forEach((stats, idx) => {
      if (!stats) return;
      Object.entries(stats.categoryBreakdown || {}).forEach(([cat, ms]) => {
        const normalizedCat = normalizeCategory(cat);
        if (!dailyByCat[normalizedCat]) dailyByCat[normalizedCat] = new Array(7).fill(0);
        dailyByCat[normalizedCat][idx] += Math.round(ms / 60000);
      });
    });

    const datasets = Object.keys(dailyByCat).filter(c => dailyByCat[c].some(v => v > 0)).map(cat => ({
      label: cat,
      data: dailyByCat[cat],
      backgroundColor: getCategoryColor(cat),
      borderColor: chartSurfaceColor(),
      borderWidth: 2,
      borderSkipped: false,
      borderRadius: 2,
      barThickness: 'flex',
      maxBarThickness: 24
    }));

    chartInstances.week = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: dates.map(d => formatDateLabel(new Date(d))),
        datasets
      },
      options: {
        ...getChartBaseOptions(),
        onClick: (evt, elements) => {
          if (elements.length > 0) {
            const idx = elements[0].index;
            const dateStr = dates[idx];
            // 按所点日期跳转对应日视图：今日→今日、昨日→昨日、其他→自定义
            const todayStr = formatDate(new Date());
            const yestStr = formatDate(addDays(new Date(), -1));
            let targetTab = 'custom';
            if (dateStr === todayStr) targetTab = 'today';
            else if (dateStr === yestStr) targetTab = 'yesterday';
            switchView('overview');
            if (targetTab === 'custom') {
              currentDate = new Date(dateStr);
              if (dayCalendar) {
                dayCalendar.selectedDate = dateStr;
                dayCalendar.setDisplayText(dateStr);
              }
            }
            const tabBtn = document.querySelector(`.time-tabs .tab[data-range="${targetTab}"]`);
            if (tabBtn) tabBtn.click();
          }
        },
        scales: {
          ...getChartBaseOptions().scales,
          x: { ...getChartBaseOptions().scales.x, stacked: true },
          y: { ...getChartBaseOptions().scales.y, stacked: true, title: { display: true, text: '分钟', color: cssVar('--color-text-tertiary', 'rgba(148,163,184,0.5)') } }
        },
        plugins: {
          legend: {
            onClick: (evt, legendItem, legend) => {
              const now = Date.now();
              const isDoubleClick = (now - lastWeekLegendClickTime < 300);
              lastWeekLegendClickTime = now;

              if (isDoubleClick) {
                clearWeekCategoryFilter();
              } else {
                applyWeekCategoryFilter(legendItem.text);
              }
            }
          },
          tooltip: {
            ...getChartBaseOptions().plugins.tooltip,
            callbacks: {
              label: function(context) {
                return context.dataset.label + ': ' + context.parsed.y + ' 分钟';
              }
            }
          }
        }
      }
    });
  }

  function renderWeekPie(statsList) {
    destroyChart('weekPie');
    const canvas = document.getElementById('week-pie-chart');
    if (!canvas) return;

    const totals = {};
    statsList.forEach(s => {
      if (!s) return;
      Object.entries(s.categoryBreakdown || {}).forEach(([cat, ms]) => {
        const nc = normalizeCategory(cat);
        totals[nc] = (totals[nc] || 0) + ms;
      });
    });

    const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    const labels = entries.map(e => e[0]);

    chartInstances.weekPie = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: '分类时长',
          data: entries.map(e => Math.round(e[1] / 60000)),
          backgroundColor: labels.map(c => getCategoryColor(c)),
          borderRadius: 4,
          borderSkipped: false,
          barThickness: 'flex',
          maxBarThickness: 20
        }]
      },
      options: {
        ...getChartBaseOptions(),
        indexAxis: 'y',
        scales: {
          x: {
            ...getChartBaseOptions().scales.x,
            title: { display: true, text: '分钟', color: cssVar('--color-text-tertiary', 'rgba(148,163,184,0.6)') }
          },
          y: {
            ...getChartBaseOptions().scales.y,
            stacked: false,
            grid: { display: false }
          }
        },
        plugins: {
          ...getChartBaseOptions().plugins,
          // 共用「周趋势对比」柱状图的图例，此处不再单独绘制
          legend: { display: false },
          tooltip: {
            ...getChartBaseOptions().plugins.tooltip,
            callbacks: {
              label: (ctx) => `${ctx.label}: ${ctx.parsed.x} 分钟`
            }
          }
        }
      }
    });
  }



  function renderWeekDomainList(topDomains) {
    const container = document.getElementById('week-domain-list');
    if (!container) return; // 周视图已改用热力图，容器不存在时跳过
    if (!topDomains.length) {
      container.innerHTML = '<div class="empty-tip">本周无数据</div>';
      return;
    }
    const total = topDomains.reduce((s, x) => s + x.duration, 0);
    container.innerHTML = `
      <div class="table-row table-header">
        <span class="table-cell-rank">排名</span>
        <span class="table-cell-domain">域名</span>
        <span class="table-cell-duration">时长</span>
        <span class="table-cell-bar">占比</span>
        <span class="table-cell-visits">访问</span>
        <span class="table-cell-cat">分类</span>
      </div>
      ${topDomains.map((d, i) => {
        const color = getCategoryColor(d.category || '其他');
        const pct = total > 0 ? (d.duration / total) * 100 : 0;
        const pctStr = pct.toFixed(pct < 10 ? 1 : 0);
        const visits = (d.visits != null && d.visits > 0) ? d.visits : '-';
        return `
          <div class="table-row" data-pct="${Math.round(pct)}" style="--pct:0%; --bar-color:${color}22;">
            <span class="table-cell-rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="table-cell-domain">${d.domain}</span>
            <span class="table-cell-duration">${formatDuration(d.duration)}</span>
            <span class="table-cell-bar">
              <span class="bar-track"><span class="bar-fill" style="width:0%; background:${color}"></span></span>
              <span class="bar-label">${pctStr}%</span>
            </span>
            <span class="table-cell-visits">${visits}</span>
            <span class="table-cell-cat"><span class="cat-tag" style="background:${color}22;color:${color}">${d.category || '其他'}</span></span>
          </div>
        `;
      }).join('')}
    `;

    // 进度条展开动画：下一帧将 --pct 与 bar-fill width 设为目标值，触发过渡
    requestAnimationFrame(() => requestAnimationFrame(() => {
      container.querySelectorAll('.table-row[data-pct]').forEach(el => {
        el.style.setProperty('--pct', el.dataset.pct + '%');
      });
      container.querySelectorAll('.bar-fill').forEach(el => {
        const row = el.closest('.table-row[data-pct]');
        if (row) el.style.width = row.dataset.pct + '%';
      });
    }));
  }

  /**
   * 渲染周活跃热力图：7 天（行）× 24 小时（列）
   * @param {Array} statsList - 7 天的 dailyStats（按日期升序）
   * @param {string[]} dates - 对应的 7 个日期字符串
   */
  function renderWeekHeatmap(statsList, dates) {
    const wrap = document.getElementById('week-heatmap');
    if (!wrap) return;

    const matrix = []; // [day][hour] 秒数
    let maxSec = 0;
    for (let i = 0; i < 7; i++) {
      const stats = statsList[i];
      const row = new Array(24).fill(0);
      if (stats && Array.isArray(stats.hourlyDistribution)) {
        for (let h = 0; h < 24; h++) {
          row[h] = stats.hourlyDistribution[h] || 0;
          if (row[h] > maxSec) maxSec = row[h];
        }
      }
      matrix.push(row);
    }

    // 左侧标签：日期「月/日」，从日期字符串 split 提取以规避时区偏移
    const dayLabels = dates.map(d => {
      const p = d.split('-');
      return `${parseInt(p[1], 10)}/${parseInt(p[2], 10)}`;
    });

    // 色阶：0 无数据，1-4 由淡到深（相对最大值）
    const level = sec => {
      if (sec <= 0) return 0;
      const r = sec / (maxSec || 1);
      if (r < 0.25) return 1;
      if (r < 0.5) return 2;
      if (r < 0.75) return 3;
      return 4;
    };

    let html = '<div class="heatmap-scroll"><div class="heatmap">';
    // 表头行：左上角占位 + 24 个小时标签（每 3 小时显示）
    html += '<div class="heatmap-corner"></div>';
    for (let h = 0; h < 24; h++) {
      html += `<div class="heatmap-hlabel">${h % 3 === 0 ? h : ''}</div>`;
    }
    // 7 天数据行：最近一天（今天）在最上，倒序渲染
    const todayStr = formatDate(new Date());
    for (let i = 6; i >= 0; i--) {
      const isToday = dates[i] === todayStr;
      html += `<div class="heatmap-dlabel${isToday ? ' today' : ''}">${dayLabels[i]}</div>`;
      for (let h = 0; h < 24; h++) {
        const sec = matrix[i][h];
        const lv = level(sec);
        const tip = `${dates[i]} ${String(h).padStart(2, '0')}:00 · ${sec > 0 ? formatDuration(sec * 1000) : '无活跃'}`;
        html += `<div class="heatmap-cell lv${lv}${isToday ? ' today' : ''}" data-tooltip="${tip}"></div>`;
      }
    }
    html += '</div></div>'; // .heatmap .heatmap-scroll

    // 图例
    html += '<div class="heatmap-legend"><span>少</span>';
    for (let l = 0; l <= 4; l++) html += `<i class="heatmap-cell lv${l}"></i>`;
    html += '<span>多</span></div>';

    wrap.innerHTML = html;
  }

  // ==================== 域名详情 ====================

  let allDomainNames = [];
  let currentSelectedDomain = null;

  // 域名模糊匹配
  function matchDomain(sessionDomain, query) {
    if (!sessionDomain || !query) return false;
    const q = query.toLowerCase().trim();
    const d = sessionDomain.toLowerCase();
    if (d === q) return true;
    if (d.endsWith('.' + q)) return true;
    if (d.includes(q)) return true;
    return false;
  }

  // ==================== 灵感碎片视图 ====================
  let currentSnippetKeyword = '';
  let currentSnippetDate = formatDate(new Date());
  let currentSnippetCatFilter = null; // 分类筛选（null = 全部）
  let currentSnippets = []; // 最近一次加载的碎片（含 _liveCategory），供分类筛选前端过滤
  let currentSnippetsPage = 1;
  let currentSnippetsPageSize = 5;

  async function loadSnippetsView() {
    try {
      const { snippets } = await chrome.runtime.sendMessage({
        type: 'getSnippets',
        keyword: currentSnippetKeyword || undefined,
        date: currentSnippetDate || undefined,
        limit: 200
      });
      const list = snippets || [];
      // 同步最新分类：优先用当前分类规则按域名匹配，无规则匹配则保留存储时的分类
      list.forEach(s => {
        s._liveCategory = getDomainCategory(s.domain) || normalizeCategory(s.category) || '其他';
      });
      currentSnippets = list;
      currentSnippetCatFilter = null; // 重新加载时重置分类筛选
      currentSnippetsPage = 1;
      renderSnippetCatFilter();
      applySnippetFilters();
    } catch (err) {
      console.error('[Trace Dashboard] loadSnippetsView error:', err);
      const container = document.getElementById('snippet-list');
      container.innerHTML = '<div class="empty-tip">加载失败，请刷新重试</div>';
    }
  }

  // 渲染分类筛选标签条（仅展示当前碎片中出现的分类）
  function renderSnippetCatFilter() {
    const wrap = document.getElementById('snippet-cat-filter');
    if (!wrap) return;
    const counts = {};
    currentSnippets.forEach(s => {
      const c = s._liveCategory || '其他';
      counts[c] = (counts[c] || 0) + 1;
    });
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!currentSnippets.length || entries.length === 0) { wrap.innerHTML = ''; return; }
    const allActive = currentSnippetCatFilter === null;
    let html = `<button class="snippet-cat-chip ${allActive ? 'active' : ''}" data-cat="">全部 <em>${currentSnippets.length}</em></button>`;
    entries.forEach(([cat, n]) => {
      const color = getCategoryColor(cat);
      const active = currentSnippetCatFilter === cat;
      html += `<button class="snippet-cat-chip ${active ? 'active' : ''}" data-cat="${escapeAttr(cat)}" style="--chip-color:${color}"><span class="chip-dot" style="background:${color}"></span>${escapeHtml(cat)} <em>${n}</em></button>`;
    });
    wrap.innerHTML = html;
    wrap.querySelectorAll('.snippet-cat-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        currentSnippetCatFilter = btn.dataset.cat || null;
        currentSnippetsPage = 1;
        renderSnippetCatFilter();
        applySnippetFilters();
      });
    });
  }

  // 前端按分类过滤当前碎片并渲染
  function applySnippetFilters() {
    const filtered = currentSnippetCatFilter
      ? currentSnippets.filter(s => (s._liveCategory || '其他') === currentSnippetCatFilter)
      : currentSnippets;
    renderSnippets(filtered);
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function setBtnIcon(btn, name, size = 16, extraClass = '') {
    btn.innerHTML = `<span data-icon="${name}" data-size="${size}"${extraClass ? ` class="${extraClass}"` : ''}></span>`;
    if (window.TraceIcons) {
      const iconSpan = btn.querySelector('[data-icon]');
      if (iconSpan) iconSpan.innerHTML = TraceIcons.iconHTML(name, size);
    }
  }

  function escapeAttr(text) {
    return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ==================== 撤销管理器 ====================
  const UndoManager = {
    _stack: [],
    _timer: null,
    push(action) {
      const id = Date.now();
      this._stack.push({ id, ...action });
      // 自动清理：10 秒后过期
      clearTimeout(this._timer);
      this._timer = setTimeout(() => { this._stack = []; }, 10000);
      return id;
    },
    pop(id) {
      const idx = this._stack.findIndex(a => a.id === id);
      if (idx === -1) return null;
      return this._stack.splice(idx, 1)[0];
    }
  };

  function showToast(message, type = 'success', undoCallback = null) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    if (undoCallback) {
      toast.classList.add('toast-undo');
      const undoId = UndoManager.push({ undo: undoCallback });
      toast.innerHTML = `<span>${message}</span><button class="toast-undo-btn" data-undo-id="${undoId}">撤销</button>`;
      // 绑定撤销事件
      const undoBtn = toast.querySelector('.toast-undo-btn');
      undoBtn.addEventListener('click', async () => {
        const action = UndoManager.pop(undoId);
        if (action) {
          await action.undo();
          showToast('已撤销', 'info');
        }
        toast.remove();
      });
    } else {
      toast.textContent = message;
    }
    container.appendChild(toast);
    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, undoCallback ? 8000 : 3000);
  }

  function renderSnippets(snippets) {
    const container = document.getElementById('snippet-list');
    const statsBar = document.getElementById('snippet-stats-bar');

    if (!snippets.length) {
      container.innerHTML = '<div class="empty-tip">暂无灵感碎片</div>';
      statsBar.textContent = '';
      renderSnippetPagination(0, 0, 0, 1);
      return;
    }

    const keywordGroups = {};
    snippets.forEach(s => {
      (s.keywords || []).forEach(k => {
        keywordGroups[k] = (keywordGroups[k] || 0) + 1;
      });
    });
    const topKeyword = Object.entries(keywordGroups).sort((a, b) => b[1] - a[1])[0];
    statsBar.textContent = `共 ${snippets.length} 条碎片${topKeyword ? ` · 最热主题：${topKeyword[0]}` : ''}`;

    // 分页截取
    const total = snippets.length;
    const totalPages = Math.max(1, Math.ceil(total / currentSnippetsPageSize));
    if (currentSnippetsPage > totalPages) currentSnippetsPage = 1;
    const startIdx = (currentSnippetsPage - 1) * currentSnippetsPageSize;
    const pageSnippets = snippets.slice(startIdx, startIdx + currentSnippetsPageSize);

    container.innerHTML = pageSnippets.map(s => {
      const date = new Date(s.timestamp);
      const timeStr = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      const liveCat = s._liveCategory || normalizeCategory(s.category) || '其他';
      const color = getCategoryColor(liveCat);
      const isSelected = selectedSnippetIds.has(s.id);
      // favicon 用首字母色块，避免向第三方（如 Google S2）泄露访问域名
      const letter = (s.domain ? s.domain[0] : '?').toUpperCase();
      const faviconHtml = `<span class="snippet-favicon" style="background:${color}22;color:${color};display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:600;border-radius:4px">${escapeHtml(letter)}</span>`;
      const checkboxHtml = aiEnabled
        ? `<input type="checkbox" class="snippet-checkbox" data-id="${s.id}" ${isSelected ? 'checked' : ''}>`
        : '';
      return `
        <div class="snippet-card ${isSelected ? 'selected' : ''}" data-id="${s.id}" data-url="${(s.url || '').replace(/"/g, '&quot;')}">
          <div class="snippet-card-header">
            ${checkboxHtml}
            ${faviconHtml}
            <span class="snippet-source" title="${escapeAttr(s.domain)}">${escapeHtml(s.domain)}</span>
            <span class="cat-tag" style="background:${color}22;color:${color}">${escapeHtml(liveCat)}</span>
          </div>
          <div class="snippet-card-body">
            <div class="snippet-text" data-id="${s.id}">${escapeHtml(s.text)}</div>
            <div class="snippet-meta">
              <span class="snippet-title">${escapeHtml(s.title || '')}</span>
              <span>${window.TraceIcons ? TraceIcons.iconHTML('clock', 12) : ''} ${timeStr}</span>
            </div>
            ${(s.keywords || []).length ? `<div class="snippet-keywords">${s.keywords.map(k => `<span>${escapeHtml(k)}</span>`).join('')}</div>` : ''}
          </div>
          <div class="snippet-actions">
            <button class="btn-copy">${window.TraceIcons ? TraceIcons.iconHTML('copy', 14) : ''} 复制</button>
            <button class="btn-open">${window.TraceIcons ? TraceIcons.iconHTML('externalLink', 14) : ''} 打开原页面</button>
            <button class="btn-delete">${window.TraceIcons ? TraceIcons.iconHTML('trash', 14) : ''} 删除</button>
          </div>
        </div>
      `;
    }).join('');

    renderSnippetPagination(startIdx + 1, startIdx + pageSnippets.length, total, totalPages);
  }

  /** 渲染灵感碎片分页控件 */
  function renderSnippetPagination(from, to, total, totalPages) {
    const wrap = document.getElementById('snippet-pagination');
    if (!wrap) return;
    if (total === 0) { wrap.innerHTML = ''; return; }
    const sizes = [5, 10, 20];
    const sizeOptions = sizes.map(s => `<option value="${s}" ${s === currentSnippetsPageSize ? 'selected' : ''}>${s} / 页</option>`).join('');
    wrap.innerHTML = `
      <span class="page-info">第 ${from}-${to} 条 · 共 ${total} 条</span>
      <span class="page-spacer"></span>
      <button class="page-btn" data-act="prev" ${currentSnippetsPage <= 1 ? 'disabled' : ''}>上一页</button>
      <span class="page-num">第 ${currentSnippetsPage} / ${totalPages} 页</span>
      <button class="page-btn" data-act="next" ${currentSnippetsPage >= totalPages ? 'disabled' : ''}>下一页</button>
      <select class="page-size-select" title="每页显示">${sizeOptions}</select>
    `;
    wrap.querySelectorAll('.page-btn').forEach(b => {
      b.addEventListener('click', () => {
        if (b.dataset.act === 'prev' && currentSnippetsPage > 1) currentSnippetsPage--;
        else if (b.dataset.act === 'next' && currentSnippetsPage < totalPages) currentSnippetsPage++;
        applySnippetFilters();
      });
    });
    const sizeSel = wrap.querySelector('.page-size-select');
    if (sizeSel) sizeSel.addEventListener('change', e => {
      currentSnippetsPageSize = parseInt(e.target.value, 10) || 10;
      currentSnippetsPage = 1;
      applySnippetFilters();
    });
  }

  document.getElementById('snippet-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const card = btn.closest('.snippet-card');
    if (!card) return;
    const id = Number(card.dataset.id);

    if (btn.classList.contains('btn-copy')) {
      const text = (card.querySelector('.snippet-text').textContent || '').replace(/^💬\s*/, '');
      navigator.clipboard.writeText(text)
        .then(() => showToast('已复制成功'))
        .catch(() => showToast('复制失败', 'error'));
    } else if (btn.classList.contains('btn-open')) {
      const url = card.dataset.url;
      // 仅允许 http(s) 打开，避免 javascript:/data: 等被构造的协议
      if (url && /^https?:\/\//i.test(url)) {
        window.open(url, '_blank');
      } else {
        showToast('原页面链接无效', 'error');
      }
    } else if (btn.classList.contains('btn-delete')) {
      const confirmed = await showConfirmDialog('删除灵感碎片', '确定要删除这条灵感碎片吗？');
      if (!confirmed) return;
      await chrome.runtime.sendMessage({ type: 'deleteSnippet', id });
      loadSnippetsView();
    }
  });

  document.getElementById('snippet-keyword-input').addEventListener('input', (e) => {
    currentSnippetKeyword = e.target.value.trim();
    loadSnippetsView();
  });

  // ==================== 灵感碎片导读：折叠 + 不再提示 ====================
  (async function initSnippetInfoBar() {
    const infoBar = document.getElementById('snippet-info-bar');
    const toggleBtn = document.getElementById('btn-toggle-info-bar');
    if (!infoBar || !toggleBtn) return;

    // 读取是否已关闭提示
    const result = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'snippetGuideSeen' });
    if (result?.value) {
      infoBar.classList.add('collapsed');
      infoBar.classList.add('guide-seen');
    }

    // 点击 header 折叠/展开
    toggleBtn.addEventListener('click', () => {
      infoBar.classList.toggle('collapsed');
    });

    // 添加"不再提示"按钮
    const body = document.getElementById('snippet-info-body');
    if (body && !body.querySelector('.guide-dismiss-btn')) {
      const dismissBtn = document.createElement('button');
      dismissBtn.className = 'guide-dismiss-btn btn-text';
      dismissBtn.textContent = '不再提示';
      dismissBtn.style.cssText = 'display:block;margin-top:12px;color:var(--color-text-tertiary);font-size:12px;';
      dismissBtn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: 'setSetting', key: 'snippetGuideSeen', value: true });
        infoBar.classList.add('collapsed');
        infoBar.classList.add('guide-seen');
      });
      body.appendChild(dismissBtn);
    }
  })();

  document.getElementById('btn-export-snippets').addEventListener('click', exportSnippetsToCsv);
  document.getElementById('btn-export-snippets-md').addEventListener('click', exportSnippetsToMarkdown);

  // ==================== 灵感碎片导出 Markdown ====================
  async function exportSnippetsToMarkdown() {
    try {
      const confirmed = await showConfirmDialog('导出 Markdown', '确定要将当前筛选条件下的灵感碎片导出为 Markdown 吗？');
      if (!confirmed) return;

      const { snippets } = await chrome.runtime.sendMessage({
        type: 'getSnippets',
        keyword: currentSnippetKeyword || undefined,
        date: currentSnippetDate || undefined,
        limit: 200
      });

      if (!snippets || snippets.length === 0) {
        showToast('当前没有灵感碎片可导出', 'error');
        return;
      }

      const dateLabel = currentSnippetDate || '全部日期';
      const now = new Date();
      const exportDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      // 构建分组：按分类分组
      const grouped = {};
      for (const s of snippets) {
        const cat = s.category || '其他';
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(s);
      }

      let md = `# Trace 灵感碎片导出\n\n`;
      md += `> 导出时间：${exportDate}  \n> 数据范围：${dateLabel}  \n> 碎片总数：${snippets.length} 条\n\n`;
      md += `---\n\n`;

      for (const [cat, items] of Object.entries(grouped)) {
        md += `## ${cat}（${items.length} 条）\n\n`;
        items.forEach((s, i) => {
          const d = new Date(s.timestamp);
          const timeStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

          md += `### ${i + 1}. ${s.title ? escapeHtml(s.title) : '无标题'}\n\n`;
          md += `> ${escapeHtml(s.text)}\n\n`;
          md += `- **来源**：[${escapeHtml(s.domain)}](${s.url || '#'})\n`;
          md += `- **时间**：${timeStr}\n`;
          if (s.keywords && s.keywords.length) {
            md += `- **关键词**：${s.keywords.map(k => '`' + escapeHtml(k) + '`').join(' ')}\n`;
          }
          md += `\n`;
        });
        md += `---\n\n`;
      }

      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `trace-snippets-${currentSnippetDate || 'all'}.md`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`已导出 ${snippets.length} 条碎片（Markdown 格式）`);
    } catch (err) {
      showToast('导出失败：' + err.message, 'error');
    }
  }

  // ==================== 灵感碎片导出 CSV ====================
  async function exportSnippetsToCsv() {
    try {
      const confirmed = await showConfirmDialog('导出灵感碎片', '确定要将当前筛选条件下的灵感碎片导出为 CSV 吗？');
      if (!confirmed) return;

      const { snippets } = await chrome.runtime.sendMessage({
        type: 'getSnippets',
        keyword: currentSnippetKeyword || undefined,
        date: currentSnippetDate || undefined,
        limit: 200
      });

      if (!snippets || snippets.length === 0) {
        showToast('当前没有灵感碎片可导出', 'error');
        return;
      }

      const headers = ['时间', '来源域名', '页面标题', '内容', '关键词', '分类', '原文链接'];

      function escapeCsvCell(str) {
        const cell = String(str || '').replace(/"/g, '""');
        if (cell.includes(',') || cell.includes('\n') || cell.includes('"')) {
          return `"${cell}"`;
        }
        return cell;
      }

      const rows = snippets.map(s => {
        const date = new Date(s.timestamp);
        const timeStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
        return [
          timeStr,
          s.domain,
          s.title,
          s.text,
          (s.keywords || []).join('; '),
          s.category || '其他',
          s.url
        ].map(escapeCsvCell).join(',');
      });

      const csvContent = '\ufeff' + [headers.join(','), ...rows].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateLabel = currentSnippetDate || 'all';
      a.download = `trace-snippets-${dateLabel}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`已导出 ${snippets.length} 条碎片（CSV 格式）`);
    } catch (err) {
      showToast('导出失败：' + err.message, 'error');
    }
  }

  // ==================== 使用指南 ====================
  function loadGuideView() {
    const container = document.getElementById('guide-content');
    container.innerHTML = `
      <!-- Hero -->
      <div class="guide-hero">
        <div class="guide-hero-badge">◉ Trace（迹溯）v1.5.0</div>
        <div class="guide-hero-title">浏览时光，一目了然</div>
        <div class="guide-hero-subtitle">静默追踪 · 本地存储 · AI 洞察</div>
        <div class="guide-hero-desc">Trace 在你浏览网页时静默记录每个页面的停留时长、阅读深度与跳转路径，所有数据仅保存在浏览器本地。无需打卡、无需记时——打开 Dashboard 即可查看概览、24 小时活跃分布、页面价值排行、知识图谱与全天时光回溯。</div>
        <div class="guide-hero-tags">
          <span class="guide-hero-tag">静默追踪</span>
          <span class="guide-hero-tag">阅读深度</span>
          <span class="guide-hero-tag">页面排名</span>
          <span class="guide-hero-tag">知识图谱</span>
          <span class="guide-hero-tag">灵感碎片</span>
          <span class="guide-hero-tag">AI 洞察</span>
          <span class="guide-hero-tag">本地存储</span>
        </div>
      </div>

      <!-- 核心特色 -->
      <div class="guide-section" id="guide-sec-features">
        <div class="guide-section-title">
          <span class="guide-section-title-icon">✨</span>
          为什么选择 Trace
        </div>
        <div class="guide-cards">
          <div class="guide-card">
            <div class="guide-card-icon">🔍</div>
            <div class="guide-card-title">真正无感的记录</div>
            <div class="guide-card-desc">切换标签页自动切分浏览记录，离开电脑即暂停计时，仅记录停留超过 5 秒的有效浏览。不用打卡、不用记时，Trace 只记录你真正投入的专注时光。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">📖</div>
            <div class="guide-card-title">阅读质量量化</div>
            <div class="guide-card-desc">滚动深度、可见时长、深度阅读次数三项核心指标，区分你「刷过」和「读过」的页面，把模糊的浏览感受变成可量化的清晰数字。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">🏆</div>
            <div class="guide-card-title">页面价值排行</div>
            <div class="guide-card-desc">结合浏览时长与滚动深度，通过 PVS 评分算法为每个页面计算综合价值分。不再只看「花了多久」，而是看清哪些页面真正值得回顾。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">🕸️</div>
            <div class="guide-card-title">知识图谱可视化</div>
            <div class="guide-card-desc">基于最近 7 天浏览自动构建个人知识网络——节点是站点，连线是思维跳转，颜色是分类。一眼看清你的关注焦点与信息枢纽。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">🌊</div>
            <div class="guide-card-title">时光回溯时间轴</div>
            <div class="guide-card-desc">全天浏览时光绘制成可交互时间轴。滚轮缩放、拖拽平移，点击任意会话圆点即可重温那一刻浏览的页面，像回放一天的录像。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">💡</div>
            <div class="guide-card-title">灵感碎片知识库</div>
            <div class="guide-card-desc">在任意网页选中文字按 Ctrl+C，自动收录为带来源的灵感碎片，右下角即时弹出 Toast 确认。支持关键词搜索、AI 汇总提炼，可导出 CSV / Markdown 接入 Obsidian、Notion。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">💬</div>
            <div class="guide-card-title">AI 知识问答</div>
            <div class="guide-card-desc">用自然语言问你的浏览数据——"今天认真看了哪些文章""上周花了多少时间在工作上"，AI 从本地 IndexedDB 检索数据并回答。支持多轮对话、上下文追问与斜杠命令选择数据类型，对话记录持久化保存。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">🛡️</div>
            <div class="guide-card-title">数据只属于你</div>
            <div class="guide-card-desc">所有数据本地存储于 IndexedDB，不上传任何服务器。自动排除银行、支付等敏感页面，支持 JSON 全量导出备份与一键迁移到新设备。</div>
          </div>
        </div>
      </div>

      <!-- 快速上手 -->
      <div class="guide-section" id="guide-sec-quickstart">
        <div class="guide-section-title">
          <span class="guide-section-title-icon">🚀</span>
          快速上手
        </div>
        <div class="guide-quickstart">
          <div class="quickstart-step">
            <div class="quickstart-num">1</div>
            <div class="quickstart-content">
              <strong>安装即用，静默记录</strong>
              <span>正常浏览网页，Trace 自动在后台追踪停留时长与阅读深度，无需任何操作</span>
            </div>
          </div>
          <div class="quickstart-step">
            <div class="quickstart-num">2</div>
            <div class="quickstart-content">
              <strong>点击图标，速览今日</strong>
              <span>点击浏览器工具栏 Trace 图标，今日浏览时长、热门站点、分类分布一屏尽览</span>
            </div>
          </div>
          <div class="quickstart-step">
            <div class="quickstart-num">3</div>
            <div class="quickstart-content">
              <strong>打开 Dashboard，深度探索</strong>
              <span>进入完整报表，体验概览、页面排行、知识图谱、灵感碎片、域名管理等深度功能</span>
            </div>
          </div>
          <div class="quickstart-step">
            <div class="quickstart-num">4</div>
            <div class="quickstart-content">
              <strong>切换时间范围，回看任意一天</strong>
              <span>概览页顶部切换「今日 / 昨日 / 本周 / 上周」，或点「自定义」用日历选择任意日期复盘</span>
            </div>
          </div>
          <div class="quickstart-step">
            <div class="quickstart-num">5</div>
            <div class="quickstart-content">
              <strong>按需开启高级功能</strong>
              <span>在「设置」中打开灵感捕手（选中文字复制即保存）、配置 AI 助手 API Key，解锁日报、洞察、智能分类与 AI 知识问答</span>
            </div>
          </div>
          <div class="quickstart-step">
            <div class="quickstart-num">6</div>
            <div class="quickstart-content">
              <strong>问 AI，回顾浏览数据</strong>
              <span>在「知识问答」页面用自然语言提问，如"今天认真看了哪些文章"，AI 基于本地数据回答。输入 / 可选择数据类型</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 功能探索 -->
      <div class="guide-section" id="guide-sec-explore">
        <div class="guide-section-title">
          <span class="guide-section-title-icon">🗺️</span>
          功能探索地图
        </div>
        <div class="guide-list">
          <div class="guide-item">
            <div class="guide-item-title">📅 日视图 · 看清每一天 <span class="guide-item-badge">核心</span></div>
            <div class="guide-item-desc">选择任意日期，总时长、浏览网站数、浏览页面数、主要分类一目了然。24 小时分类曲线图展示全天活跃节奏，虚线汇总叠加在分类曲线之上，一眼掌握每小时总花费；页面价值排行按 PVS 评分排序，域名排行展示各站停留时长与占比。<br><strong>小技巧：</strong>顶部切换「今日 / 昨日 / 本周 / 上周」或点「自定义」用日历选日期；单击曲线图图例可过滤该分类，筛选提示条出现在图表下方；点击「今日印记」生成精美分享卡片。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">📊 周视图 · 看见趋势</div>
            <div class="guide-item-desc">周趋势对比柱状图 + 活跃热力图 + 分类时长横向条形图 + 页面价值排行，宏观把握时间分配。点击柱状图可快速跳回概览页查看当日详情。<br><strong>小技巧：</strong>单击任意图表的图例分类，两张图表会同步联动过滤；双击恢复全部展示。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🌐 域名详情 · 读懂一个网站</div>
            <div class="guide-item-desc">在域名排行中点击任意域名，弹出 6 大核心指标面板：累计时长、访问次数、平均停留、阅读深度、注意力纯度、深度阅读次数。附带今日 24 小时活跃趋势图与完整浏览时间线，每条记录都可点击打开原页面。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🏆 页面价值排行 · 哪些页面值得回顾 <span class="guide-item-badge">新版</span></div>
            <div class="guide-item-desc">基于浏览时长（T）与滚动深度（D）的综合评分算法 PVS，为每个页面计算价值分数。评分等级分为深读（80+）、认真（60+）、一般（40+）、浅览（0-39）四档。点击排行标题旁的 info 按钮可查看完整计算规则。<br><strong>小技巧：</strong>点击任意页面行可展开查看每次访问的明细；点击「打开页面」可直接跳转原网页。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🌊 时光回溯 · 重温旅程 <span class="guide-item-badge">沉浸</span></div>
            <div class="guide-item-desc">概览页右下角「时光回溯」浮动按钮打开沉浸式时间轴弹窗。横向轨道展示全天路径，彩色圆点代表单次浏览。支持滚轮缩放、拖拽平移、点击圆点查看详情，按 ESC 关闭。弹窗顶部有导读可折叠展开，了解交互方式与波峰计算原理。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🕸️ 知识图谱 · 探索知识网络 <span class="guide-item-badge">AI</span></div>
            <div class="guide-item-desc">基于最近 7 天记录自动构建个人知识网络。节点大小 = 停留时长，连线粗细 = 跳转频次，颜色 = 分类。支持滚轮缩放、拖拽平移、点击节点查看详情与邻居。<br><strong>小技巧：</strong>点击「AI 洞察」让 AI 分析你的知识结构；选中节点后点击「AI 解读」获取该站点深度分析。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">💡 灵感碎片 · 构建个人知识库</div>
            <div class="guide-item-desc">选中网页文字并按 Ctrl+C 复制，自动保存为灵感碎片，附带来源域名、页面标题与关键词。支持按日期/关键词筛选、复制内容、打开原页面、删除管理。勾选多条后点击「AI 汇总」提炼核心观点。<br><strong>小技巧：</strong>点击「导出 CSV」或「导出 Markdown」可将筛选结果导入 Excel / Obsidian / Notion 二次加工。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🏷️ 域名管理 · 打造专属分类体系 <span class="guide-item-badge">新版</span></div>
            <div class="guide-item-desc">左栏分类列表 + 右栏域名双栏布局，一目了然。点击域名右侧的分类标签，弹出菜单直接选择目标分类，两步完成。勾选多个域名可批量分配。左栏点击「待分类」快速定位未归类域名。每个分类支持自定义颜色、匹配域名（精确或后缀匹配，如 <code>.github.com</code>）和拖拽排序。默认提供工作、学习、娱乐、新闻 4 个分类与「其他」兜底，不预置任何域名，全部由你自行归类。<br><strong>小技巧：</strong>点击右上角「AI 分类」让 AI 自动归类所有未分类域名，预览确认后一键应用。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🤖 AI 助手 · 配置一次，全模块通用 <span class="guide-item-badge">AI</span></div>
            <div class="guide-item-desc">在「设置 → AI 助手」中配置 API Key，支持阿里云百炼、OpenAI、智谱 AI、百度千帆、硅基流动、Ollama 本地模型及自定义接口。配置完成后，日视图 AI 日报、周视图 AI 周报、灵感碎片 AI 汇总、知识图谱 AI 洞察、域名管理 AI 智能分类——全模块即刻解锁智能体验。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">💬 AI 知识问答 · 用自然语言回顾浏览数据 <span class="guide-item-badge">AI</span></div>
            <div class="guide-item-desc">在「知识问答」页面用自然语言提问，如"今天认真看过哪些文章""上周在技术类内容上花了多少时间"，AI 会从本地 IndexedDB 检索对应时间范围的浏览数据并回答。支持多轮对话与上下文追问，对话记录持久化保存，刷新页面不丢失。<br><strong>斜杠命令：</strong>输入框中输入 <kbd>/</kbd> 弹出数据类型菜单，可选择自动、统计数据、页面排行、域名排行、灵感碎片、知识图谱或使用指南。菜单打开后用 <kbd>↑</kbd> <kbd>↓</kbd> 方向键移动高亮，<kbd>Enter</kbd> 确认，<kbd>Esc</kbd> 取消，鼠标悬停也会同步高亮。<br><strong>小技巧：</strong>无对话时欢迎页展示能力卡片和起始提示语，点击即可直接提问；输入框固定在页面底部，对话区可自由滚动。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">⚙️ 设置 · 掌控你的 Trace</div>
            <div class="guide-item-desc">设置页分五大块：<strong>通用</strong>（深色/浅色/跟随系统主题、主题色自定义）、<strong>追踪</strong>（数据采集总开关、图标时长显示、阅读深度采集）、<strong>灵感</strong>（灵感捕手开关）、<strong>AI 助手</strong>（服务商与 API Key 配置）、<strong>数据</strong>（导入 / 导出 JSON 全量备份、清除全部数据）。所有偏好一处管理。</div>
          </div>
        </div>
      </div>

      <!-- 进阶技巧 -->
      <div class="guide-section" id="guide-sec-tips">
        <div class="guide-section-title">
          <span class="guide-section-title-icon">⚡</span>
          进阶技巧
        </div>
        <div class="guide-tips">
          <div class="guide-tip">
            <div class="guide-tip-icon">📊</div>
            <div class="guide-tip-text">
              <div class="guide-tip-title">图例联动过滤</div>
              <div class="guide-tip-desc">日视图和周视图的图表图例都支持单击过滤、双击恢复，是快速聚焦某类网站时长的最快捷方式。24 小时曲线图上的虚线为汇总线，始终展示该小时所有分类的合计，即使筛选某分类也不消失。</div>
            </div>
          </div>
          <div class="guide-tip">
            <div class="guide-tip-icon">🏆</div>
            <div class="guide-tip-text">
              <div class="guide-tip-title">页面价值评分解读</div>
              <div class="guide-tip-desc">PVS 评分结合时长与深度，交互项权重最高——只看不用或只滑不读的页面都拿不到高分。点击排行标题旁的 info 按钮查看完整计算规则。</div>
            </div>
          </div>
          <div class="guide-tip">
            <div class="guide-tip-icon">📷</div>
            <div class="guide-tip-text">
              <div class="guide-tip-title">一键生成社交卡片</div>
              <div class="guide-tip-desc">概览页点击「今日印记」，自动生成精美当日浏览数据卡片，可直接保存为 PNG 分享。</div>
            </div>
          </div>
          <div class="guide-tip">
            <div class="guide-tip-icon">☑️</div>
            <div class="guide-tip-text">
              <div class="guide-tip-title">域名管理批量操作</div>
              <div class="guide-tip-desc">勾选多个域名，顶部自动出现批量操作栏，点击「移至分类」一键分配，一次操作完成多域名归类，省去逐个点选的重复劳动。</div>
            </div>
          </div>
          <div class="guide-tip">
            <div class="guide-tip-icon">🤖</div>
            <div class="guide-tip-text">
              <div class="guide-tip-title">AI 智能分类预览</div>
              <div class="guide-tip-desc">域名管理点击「AI 分类」后，AI 为每个未分类域名给出建议，预览弹窗中可逐条跳过或确认，确认后才应用。</div>
            </div>
          </div>
          <div class="guide-tip">
            <div class="guide-tip-icon">🎨</div>
            <div class="guide-tip-text">
              <div class="guide-tip-title">分类颜色自定义</div>
              <div class="guide-tip-desc">编辑分类时从 12 色协调色板中选择标识色，同步到域名列表、概览分类图表和知识图谱节点。</div>
            </div>
          </div>
          <div class="guide-tip">
            <div class="guide-tip-icon">💾</div>
            <div class="guide-tip-text">
              <div class="guide-tip-title">数据迁移与备份</div>
              <div class="guide-tip-desc">在「设置 → 数据」中点击「导出数据」生成 JSON 全量备份；更换设备时在新设备点击「导入数据」一键恢复。</div>
            </div>
          </div>
          <div class="guide-tip">
            <div class="guide-tip-icon">🎯</div>
            <div class="guide-tip-text">
              <div class="guide-tip-title">自定义主题与主题色</div>
              <div class="guide-tip-desc">在「设置 → 通用」中切换深色/浅色/跟随系统，并用取色器自定义主题色，图表、轨迹、节点高亮等元素会实时适配。</div>
            </div>
          </div>
          <div class="guide-tip">
            <div class="guide-tip-icon">💬</div>
            <div class="guide-tip-text">
              <div class="guide-tip-title">AI 问答斜杠命令与键盘操作</div>
              <div class="guide-tip-desc">在知识问答输入框输入 <kbd>/</kbd> 弹出数据类型菜单，用 <kbd>↑</kbd> <kbd>↓</kbd> 键移动高亮、<kbd>Enter</kbd> 确认选择。选择特定数据类型（如"灵感碎片"）后，AI 会聚焦该类数据回答；选"自动"则根据问题智能判断。每次提问都会重新检索本地数据，确保回答基于最新浏览记录。</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 常见问题 -->
      <div class="guide-section" id="guide-sec-faq">
        <div class="guide-section-title">
          <span class="guide-section-title-icon">❓</span>
          常见问题
        </div>
        <div class="guide-list">
          <div class="guide-item">
            <div class="guide-item-title">Trace 会收集我的隐私数据吗？</div>
            <div class="guide-item-desc">不会。所有数据仅存储在浏览器本地 IndexedDB，不上传任何服务器。内容脚本自动排除银行、支付等敏感页面，你可以完全掌控自己的数据。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">为什么有些网站没有记录？</div>
            <div class="guide-item-desc">可能原因：① 该页面在排除列表中（如银行、支付页面）；② 浏览时长过短（停留不足 5 秒不记录）；③ 追踪总开关被关闭；④ 浏览器隐私模式 / 无痕窗口中插件通常不运行。可在「设置 → 追踪」中检查「数据采集」是否开启。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">AI 功能收费吗？</div>
            <div class="guide-item-desc">Trace 本身完全免费。AI 功能需要你自己配置大模型 API Key（如阿里云百炼、OpenAI 等），调用费用由对应服务商按 token 计费。Trace 仅作为客户端转发请求，不收取任何费用。本地部署的 Ollama 模型则完全免费。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">灵感捕手没有自动保存？</div>
            <div class="guide-item-desc">请确保：①「设置 → 灵感」中「启用灵感捕手」已勾选；② 选中文字后按 Ctrl+C 触发，复制成功后右下角会弹出 Toast 提示「灵感碎片已摘录」；③ 单条灵感碎片最多保存 200 字符，超出部分自动截断；④ 部分页面（如银行、支付）因安全策略无法注入内容脚本，故无法捕获。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">域名管理里的分类规则怎么设置？</div>
            <div class="guide-item-desc">进入域名管理页面，点击左栏分类项右侧的编辑按钮（鼠标悬停时出现），在弹窗中添加匹配域名即可。支持精确匹配（如 <code>github.com</code>）和后缀匹配（如 <code>.github.com</code>，匹配所有子域名）。保存后新访问的域名会自动归入对应分类。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">数据存在哪里？会占用多少空间？</div>
            <div class="guide-item-desc">全部存储在浏览器本地的 IndexedDB 中，不上传任何服务器。长期使用若数据量较大，可在「设置 → 数据」中点击「导出数据」备份后，再「清除全部数据」释放空间。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">如何更换设备保留数据？</div>
            <div class="guide-item-desc">在「设置 → 数据」中点击「导出数据」，生成 JSON 全量备份文件。在新设备的 Trace 中同样进入「设置 → 数据」点击「导入数据」选择该文件，即可完整恢复所有浏览历史与灵感碎片。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">无痕 / 隐私模式下能追踪吗？</div>
            <div class="guide-item-desc">不能。浏览器隐私或无痕窗口中扩展默认不运行，这是浏览器的安全策略，属正常限制。请在普通窗口中使用 Trace。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">AI 知识问答的数据是如何提供的？</div>
            <div class="guide-item-desc">每次提问时，Trace 会根据问题中的时间关键词（如"今天""上周"）解析时间范围，从本地 IndexedDB 检索对应的浏览统计数据、页面排行、域名排行、灵感碎片或知识图谱数据，格式化后作为上下文提供给 AI。你也可以在输入框输入 <kbd>/</kbd> 手动选择数据类型。对话历史保留最近 3 轮，支持上下文追问；对话记录保存在浏览器本地，刷新页面不丢失。所有数据仅在本地检索后发送给 AI 接口，不在 Trace 侧存储任何中间数据。</div>
          </div>
        </div>
      </div>

      <!-- CTA -->
      <div class="guide-cta">
        <div class="guide-cta-title">开始记录你的浏览时光</div>
        <div class="guide-cta-desc">关闭此页面，正常浏览网页——Trace 已在静默工作。当你想回顾时，随时回来。</div>
      </div>
    `;

    // 构建/重建导航栏（放到 body 下避免受 view-section transform 动画影响）
    let guideNav = document.getElementById('guide-nav');
    if (!guideNav) {
      guideNav = document.createElement('div');
      guideNav.id = 'guide-nav';
      guideNav.className = 'guide-nav hidden';
      document.body.appendChild(guideNav);
    }
    guideNav.innerHTML = `
      <button type="button" class="guide-nav-item active" data-target="guide-sec-features">✨ 特色</button>
      <button type="button" class="guide-nav-item" data-target="guide-sec-quickstart">🚀 上手</button>
      <button type="button" class="guide-nav-item" data-target="guide-sec-explore">🗺️ 探索</button>
      <button type="button" class="guide-nav-item" data-target="guide-sec-tips">⚡ 技巧</button>
      <button type="button" class="guide-nav-item" data-target="guide-sec-faq">❓ FAQ</button>
    `;
    guideNav.classList.remove('hidden');

    const navItems = guideNav.querySelectorAll('.guide-nav-item');
    const sections = container.querySelectorAll('.guide-section[id]');
    const scrollEl = document.querySelector('.main-content');

    // 点击跳转：用 .main-content 的 scrollTo
    navItems.forEach(item => {
      item.addEventListener('click', () => {
        const target = document.getElementById(item.dataset.target);
        if (!target || !scrollEl) return;
        const elRect = scrollEl.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        const offset = 70;
        scrollEl.scrollTo({
          top: scrollEl.scrollTop + (tRect.top - elRect.top) - offset,
          behavior: 'smooth'
        });
        navItems.forEach(n => n.classList.toggle('active', n === item));
      });
    });

    // 滚动高亮：IntersectionObserver
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          navItems.forEach(n => n.classList.toggle('active', n.dataset.target === id));
        }
      });
    }, { root: scrollEl, rootMargin: '-70px 0px -70% 0px', threshold: 0 });

    sections.forEach(sec => observer.observe(sec));
  }
  let currentCategoryRules = { categories: {} };
  let currentSitesFilterCat = null;
  let currentSitesDomains = [];
  let currentSitesDate = formatDate(new Date());
  let filterUncategorizedOnly = false;
  let currentSitesPage = 1;
  let currentSitesPageSize = 20;
  let categoryPickerEl = null;
  let draggedCatName = null; // 拖拽排序中的源分类名

  // 预设色板
  // 协调色系色板（统一饱和度与明度，色相均匀分布）
  // 分类色板：前 8 色与系统默认分类颜色完全一致（读取 --color-cat-* token），追加扩展色供新分类选择
  function getCategoryPalette() {
    const catTokens = [
      '--color-cat-work', '--color-cat-study', '--color-cat-dev', '--color-cat-entertain',
      '--color-cat-social', '--color-cat-news', '--color-cat-shop', '--color-cat-other'
    ];
    const cs = getComputedStyle(document.documentElement);
    const base = catTokens.map(t => cs.getPropertyValue(t).trim()).filter(Boolean);
    const extra = ['#D9C44A', '#7BC03A', '#3B82F6', '#EC4899'];
    return [...base, ...extra];
  }

  // 获取域名 favicon HTML（首字母回退）
  function getDomainFaviconHtml(domain) {
    const firstChar = domain[0] ? domain[0].toUpperCase() : '?';
    return `<span class="domain-favicon">${escapeHtml(firstChar)}</span>`;
  }

  async function loadSitesView() {
    try {
      const { rules } = await chrome.runtime.sendMessage({ type: 'getCategoryRules' });
      currentCategoryRules = rules || { categories: {} };
      const customCats = Object.keys(currentCategoryRules.categories || {});
      allCategoryNames = [...new Set([...Object.keys(CATEGORY_TOKEN_MAP), ...customCats])];
      renderCategoryFilterList();
      await loadSitesDomainList();
    } catch (err) {
      console.error('[Trace Dashboard] loadSitesView error:', err);
    }
  }

  function updateSitesCountDisplay() {
    const el = document.getElementById('sites-date-display');
    if (!el) return;
    const count = currentSitesDomains.length;
    el.textContent = `共 ${count} 个域名`;
  }

  /** 渲染左侧分类筛选列表 */
  function renderCategoryFilterList() {
    const container = document.getElementById('category-filter-list');
    if (!container) return;
    const categories = currentCategoryRules.categories || {};
    const entries = Object.entries(categories);

    const counts = {};
    const durations = {};
    let uncatCount = 0;
    currentSitesDomains.forEach(d => {
      const cat = d.category || '其他';
      counts[cat] = (counts[cat] || 0) + 1;
      durations[cat] = (durations[cat] || 0) + (d.duration || 0);
      if (cat === '其他') uncatCount++;
    });

    let html = `<div class="cat-filter-item ${currentSitesFilterCat === null && !filterUncategorizedOnly ? 'active' : ''}" data-cat="all">
      <span class="cat-filter-label">全部</span><span class="count">${currentSitesDomains.length}</span>
    </div>`;

    html += `<div class="cat-filter-item cat-filter-uncategorized ${filterUncategorizedOnly ? 'active' : ''}" data-cat="__uncategorized">
      <span class="cat-filter-label">⚠ 待分类</span><span class="count">${uncatCount}</span>
    </div>`;

    html += '<div class="cat-filter-divider"></div>';

    html += entries.map(([name]) => {
      if (name === '其他') return '';
      const count = counts[name] || 0;
      const dur = durations[name] || 0;
      const color = getCategoryColor(name);
      const isActive = currentSitesFilterCat === name && !filterUncategorizedOnly;
      const iconEdit = window.TraceIcons ? TraceIcons.iconHTML('edit', 12) : '✏';
      const iconGrip = window.TraceIcons ? TraceIcons.iconHTML('gripVertical', 12) : '⠿';
      const sysBadge = SYSTEM_CATEGORIES.includes(name) ? '<span class="cat-badge cat-badge-system">默认</span>' : '';
      return `<div class="cat-filter-item ${isActive ? 'active' : ''}" data-cat="${escapeAttr(name)}" draggable="true" title="拖拽排序，点击筛选">
        <span class="drag-handle" title="拖拽排序">${iconGrip}</span>
        <span class="cat-color-dot" style="background:${color}"></span>
        <span class="cat-filter-label">${escapeHtml(name)}${sysBadge}</span>
        <span class="cat-filter-meta">${count} · ${formatDuration(dur)}</span>
        <button class="cat-filter-edit" data-cat-name="${escapeAttr(name)}" title="编辑">${iconEdit}</button>
      </div>`;
    }).join('');

    const otherCount = counts['其他'] || 0;
    const otherColor = getCategoryColor('其他');
    html += `<div class="cat-filter-divider"></div>`;
    html += `<div class="cat-filter-item ${currentSitesFilterCat === '其他' && !filterUncategorizedOnly ? 'active' : ''}" data-cat="其他" title="兜底分类：未分类域名自动归入此处，等同于待分类，不可编辑">
      <span class="cat-color-dot" style="background:${otherColor}"></span>
      <span class="cat-filter-label">其他</span>
      <span class="cat-filter-meta">${otherCount}</span>
    </div>`;

    container.innerHTML = html;

    container.querySelectorAll('.cat-filter-item').forEach(btn => {
      btn.addEventListener('click', (e) => {
        if (e.target.closest('.cat-filter-edit')) return;
        const cat = btn.dataset.cat;
        if (cat === '__uncategorized') {
          filterUncategorizedOnly = !filterUncategorizedOnly;
          if (filterUncategorizedOnly) currentSitesFilterCat = null;
        } else if (cat === 'all') {
          currentSitesFilterCat = null;
          filterUncategorizedOnly = false;
        } else {
          currentSitesFilterCat = cat;
          filterUncategorizedOnly = false;
        }
        container.querySelectorAll('.cat-filter-item').forEach(b => b.classList.toggle('active', b === btn));
        currentSitesPage = 1;
        renderDomainCategorization();
      });
    });

    container.querySelectorAll('.cat-filter-edit').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        showCategoryModal(btn.dataset.catName);
      });
    });

    // 拖拽排序（仅对可拖拽的真实分类项）
    container.querySelectorAll('.cat-filter-item[draggable="true"]').forEach(item => {
      item.addEventListener('dragstart', (e) => {
        draggedCatName = item.dataset.cat;
        item.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.setData('text/plain', draggedCatName); } catch (_) {}
        }
      });
      item.addEventListener('dragend', () => {
        draggedCatName = null;
        item.classList.remove('dragging');
        container.querySelectorAll('.cat-filter-item').forEach(i =>
          i.classList.remove('drag-over-before', 'drag-over-after'));
      });
      item.addEventListener('dragover', (e) => {
        if (!draggedCatName || draggedCatName === item.dataset.cat) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const rect = item.getBoundingClientRect();
        const after = (e.clientY - rect.top) > rect.height / 2;
        container.querySelectorAll('.cat-filter-item').forEach(i =>
          i.classList.remove('drag-over-before', 'drag-over-after'));
        item.classList.add(after ? 'drag-over-after' : 'drag-over-before');
      });
      item.addEventListener('dragleave', () => {
        item.classList.remove('drag-over-before', 'drag-over-after');
      });
      item.addEventListener('drop', async (e) => {
        e.preventDefault();
        if (!draggedCatName || draggedCatName === item.dataset.cat) return;
        const rect = item.getBoundingClientRect();
        const after = (e.clientY - rect.top) > rect.height / 2;
        const src = draggedCatName;
        container.querySelectorAll('.cat-filter-item').forEach(i =>
          i.classList.remove('drag-over-before', 'drag-over-after'));
        await reorderCategory(src, item.dataset.cat, after);
      });
    });
  }

  /** 拖拽落点：将 srcName 移到 targetName 前/后，持久化并刷新 */
  async function reorderCategory(srcName, targetName, after) {
    const categories = currentCategoryRules.categories || {};
    const entries = Object.entries(categories);
    const srcIdx = entries.findIndex(([n]) => n === srcName);
    if (srcIdx < 0) return;
    const [moved] = entries.splice(srcIdx, 1);
    let targetIdx = entries.findIndex(([n]) => n === targetName);
    if (targetIdx < 0) targetIdx = entries.length - 1;
    if (after) targetIdx += 1;
    entries.splice(Math.max(0, Math.min(targetIdx, entries.length)), 0, moved);
    const newCategories = {};
    entries.forEach(([n, rule]) => { newCategories[n] = rule; });
    currentCategoryRules.categories = newCategories;
    const { success } = await chrome.runtime.sendMessage({
      type: 'setCategoryRules',
      rules: currentCategoryRules
    });
    if (success) {
      await loadSitesView();
      refreshCurrentView();
    }
  }

  /** 加载域名管理列表（全历史聚合） */
  async function loadSitesDomainList() {
    const { domains } = await chrome.runtime.sendMessage({ type: 'getAllDomainAggregates' });
    currentSitesDomains = domains || [];
    updateSitesCountDisplay();
    renderCategoryFilterList();
    renderDomainCategorization();
  }

  /** 渲染域名列表 */
  function renderDomainCategorization() {
    const container = document.getElementById('domain-cat-list');
    if (!container) return;

    let domains = currentSitesDomains;

    if (filterUncategorizedOnly) {
      domains = domains.filter(d => (d.category || '其他') === '其他');
    } else if (currentSitesFilterCat) {
      domains = domains.filter(d => (d.category || '其他') === currentSitesFilterCat);
    }

    const searchInput = document.getElementById('domain-cat-search-input');
    const searchQuery = (searchInput?.value || '').toLowerCase().trim();
    if (searchQuery) {
      domains = domains.filter(d => d.domain.toLowerCase().includes(searchQuery));
    }

    // 排序：未分类在前，按时长降序
    domains = [...domains].sort((a, b) => {
      const aUnc = (a.category || '其他') === '其他' ? 0 : 1;
      const bUnc = (b.category || '其他') === '其他' ? 0 : 1;
      if (aUnc !== bUnc) return aUnc - bUnc;
      return b.duration - a.duration;
    });

    if (!domains.length) {
      container.innerHTML = '<div class="domain-cat-empty">无匹配域名</div>';
      renderDomainPagination(0, 0, 0, 1);
      updateBatchToolbar();
      return;
    }

    const categories = currentCategoryRules.categories || {};
    const catNames = Object.keys(categories);
    const maxDur = Math.max(...domains.map(d => d.duration || 0));

    // 分页截取
    const total = domains.length;
    const totalPages = Math.max(1, Math.ceil(total / currentSitesPageSize));
    if (currentSitesPage > totalPages) currentSitesPage = 1;
    const startIdx = (currentSitesPage - 1) * currentSitesPageSize;
    const pageDomains = domains.slice(startIdx, startIdx + currentSitesPageSize);

    container.innerHTML = pageDomains.map(d => {
      const cat = d.category || '其他';
      const isUncategorized = cat === '其他';
      const color = getCategoryColor(cat);
      const pct = maxDur > 0 ? Math.round((d.duration / maxDur) * 100) : 0;
      const faviconHtml = getDomainFaviconHtml(d.domain);
      const catLabel = isUncategorized ? '⚠ 待分类' : cat;
      const catClass = isUncategorized ? 'category-badge--uncategorized' : '';

      return `
        <div class="domain-row ${isUncategorized ? 'domain-row--uncategorized' : ''}" data-domain="${escapeAttr(d.domain)}">
          <input type="checkbox" class="domain-cat-checkbox" data-domain="${escapeAttr(d.domain)}" />
          ${faviconHtml}
          <span class="domain-cat-name" title="${escapeAttr(d.domain)}" data-domain="${escapeAttr(d.domain)}">${escapeHtml(d.domain)}</span>
          <span class="domain-cat-visits" title="访问次数">${d.visits ?? 0} 次</span>
          <span class="domain-cat-duration">
            <span class="dur-bar-track" title="相对最长域名 ${pct}%"><span class="dur-bar-fill" style="width:${pct}%; background:${color}"></span></span>
            <span class="dur-text">${formatDuration(d.duration)}</span>
          </span>
          <button class="category-badge ${catClass}" data-domain="${escapeAttr(d.domain)}">
            ${isUncategorized ? '' : `<span class="badge-dot" style="background:${color}"></span>`}
            <span class="badge-label">${escapeHtml(catLabel)}</span>
            <span class="badge-caret">▾</span>
          </button>
        </div>
      `;
    }).join('');

    renderDomainPagination(startIdx + 1, startIdx + pageDomains.length, total, totalPages);

    container.querySelectorAll('.domain-cat-name').forEach(el => {
      el.addEventListener('click', () => {
        const domain = el.dataset.domain;
        if (domain && typeof openDomainModal === 'function') {
          openDomainModal(domain, 'sites');
        }
      });
    });

    container.querySelectorAll('.category-badge').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const domain = btn.dataset.domain;
        showCategoryPicker(btn, domain, catNames);
      });
    });

    container.querySelectorAll('.domain-cat-checkbox').forEach(cb => {
      cb.addEventListener('change', () => updateBatchToolbar());
    });

    updateBatchToolbar();
  }

  /** 渲染域名列表分页控件 */
  function renderDomainPagination(from, to, total, totalPages) {
    const wrap = document.getElementById('domain-cat-pagination');
    if (!wrap) return;
    if (total === 0) { wrap.innerHTML = ''; return; }
    const sizes = [20, 50, 100];
    const sizeOptions = sizes.map(s => `<option value="${s}" ${s === currentSitesPageSize ? 'selected' : ''}>${s} / 页</option>`).join('');
    wrap.innerHTML = `
      <span class="page-info">第 ${from}-${to} 条 · 共 ${total} 条</span>
      <span class="page-spacer"></span>
      <button class="page-btn" data-act="prev" ${currentSitesPage <= 1 ? 'disabled' : ''}>上一页</button>
      <span class="page-num">第 ${currentSitesPage} / ${totalPages} 页</span>
      <button class="page-btn" data-act="next" ${currentSitesPage >= totalPages ? 'disabled' : ''}>下一页</button>
      <select class="page-size-select" title="每页显示">${sizeOptions}</select>
    `;
    wrap.querySelectorAll('.page-btn').forEach(b => {
      b.addEventListener('click', () => {
        if (b.dataset.act === 'prev' && currentSitesPage > 1) currentSitesPage--;
        else if (b.dataset.act === 'next' && currentSitesPage < totalPages) currentSitesPage++;
        renderDomainCategorization();
      });
    });
    const sizeSel = wrap.querySelector('.page-size-select');
    if (sizeSel) sizeSel.addEventListener('change', e => {
      currentSitesPageSize = parseInt(e.target.value, 10) || 20;
      currentSitesPage = 1;
      renderDomainCategorization();
    });
  }

  /** 分类选择器浮层 */
  function showCategoryPicker(anchorEl, domain, catNames) {
    closeCategoryPicker();
    const currentCat = currentSitesDomains.find(d => d.domain === domain)?.category || '其他';

    const picker = document.createElement('div');
    picker.className = 'category-picker';

    let html = catNames.map(n => {
      const color = getCategoryColor(n);
      return `<div class="picker-item ${n === currentCat ? 'selected' : ''}" data-cat="${escapeAttr(n)}" data-domain="${escapeAttr(domain)}">
        <span class="picker-dot" style="background:${color}"></span>
        <span class="picker-label">${escapeHtml(n)}</span>
        ${n === currentCat ? '<span class="picker-check">✓</span>' : ''}
      </div>`;
    }).join('');

    html += '<div class="picker-divider"></div>';
    html += `<div class="picker-item picker-add" data-domain="${escapeAttr(domain)}">
      <span class="picker-label">+ 新建分类…</span>
    </div>`;

    picker.innerHTML = html;
    document.body.appendChild(picker);

    const rect = anchorEl.getBoundingClientRect();
    picker.style.position = 'fixed';
    picker.style.top = (rect.bottom + 4) + 'px';
    picker.style.left = Math.min(rect.left, window.innerWidth - 220) + 'px';

    categoryPickerEl = picker;

    picker.querySelectorAll('.picker-item:not(.picker-add)').forEach(item => {
      item.addEventListener('click', async () => {
        const newCat = item.dataset.cat;
        await assignDomainCategory(domain, newCat);
        closeCategoryPicker();
      });
    });

    picker.querySelector('.picker-add').addEventListener('click', () => {
      closeCategoryPicker();
      showCategoryModal(null, domain);
    });

    setTimeout(() => {
      document.addEventListener('click', onPickerOutsideClick);
    }, 0);
  }

  function onPickerOutsideClick(e) {
    if (categoryPickerEl && !categoryPickerEl.contains(e.target) && !e.target.closest('.category-badge') && !e.target.closest('.batch-assign-btn')) {
      closeCategoryPicker();
    }
  }

  function closeCategoryPicker() {
    if (categoryPickerEl) {
      categoryPickerEl.remove();
      categoryPickerEl = null;
      document.removeEventListener('click', onPickerOutsideClick);
    }
  }

  /** 批量分类选择器（从 batch-assign 按钮触发） */
  function showBatchCategoryPicker(anchorEl) {
    closeCategoryPicker();
    const catNames = Object.keys(currentCategoryRules.categories || {});
    if (!catNames.length) return;

    const picker = document.createElement('div');
    picker.className = 'category-picker';

    picker.innerHTML = catNames.map(n => {
      const color = getCategoryColor(n);
      return `<div class="picker-item" data-cat="${escapeAttr(n)}">
        <span class="picker-dot" style="background:${color}"></span>
        <span class="picker-label">${escapeHtml(n)}</span>
      </div>`;
    }).join('');

    document.body.appendChild(picker);

    const rect = anchorEl.getBoundingClientRect();
    picker.style.position = 'fixed';
    picker.style.top = (rect.bottom + 4) + 'px';
    picker.style.left = Math.min(rect.left, window.innerWidth - 220) + 'px';

    categoryPickerEl = picker;

    picker.querySelectorAll('.picker-item').forEach(item => {
      item.addEventListener('click', async () => {
        await batchAssignDomains(item.dataset.cat);
        closeCategoryPicker();
      });
    });

    setTimeout(() => {
      document.addEventListener('click', onPickerOutsideClick);
    }, 0);
  }

  /** 更新批量操作工具栏 */
  function updateBatchToolbar() {
    const toolbar = document.getElementById('batch-toolbar');
    const countEl = document.getElementById('batch-count');
    const assignBtn = document.getElementById('batch-assign');
    if (!toolbar || !countEl) return;

    const checked = document.querySelectorAll('.domain-cat-checkbox:checked');
    const count = checked.length;

    countEl.textContent = count === 0 ? '已选 0 个' : `已选 ${count} 个`;
    if (assignBtn) assignBtn.disabled = count === 0;

    if (count > 0) {
      toolbar.classList.remove('hidden');
    } else {
      toolbar.classList.add('hidden');
    }
  }

  /** 将域名分配到指定分类 */
  async function assignDomainCategory(domain, newCat) {
    if (!domain || !newCat) return;
    const categories = currentCategoryRules.categories || {};
    if (!categories[newCat]) return;

    const oldCat = currentSitesDomains.find(d => d.domain === domain)?.category || '其他';

    for (const [catName, rule] of Object.entries(categories)) {
      if (catName === newCat) continue;
      if (rule.domains && rule.domains.includes(domain)) {
        rule.domains = rule.domains.filter(d => d !== domain);
      }
    }

    if (!categories[newCat].domains) categories[newCat].domains = [];
    if (!categories[newCat].domains.includes(domain)) {
      categories[newCat].domains.push(domain);
    }

    const { success } = await chrome.runtime.sendMessage({
      type: 'setCategoryRules',
      rules: currentCategoryRules
    });

    if (success) {
      showToast(`已将 ${domain} 移至「${newCat}」`, 'success', async () => {
        const rules = (await chrome.runtime.sendMessage({ type: 'getCategoryRules' })).rules;
        const cats = rules.categories || {};
        if (cats[newCat]?.domains) {
          cats[newCat].domains = cats[newCat].domains.filter(d => d !== domain);
        }
        if (!cats[oldCat]) cats[oldCat] = { domains: [] };
        if (!cats[oldCat].domains.includes(domain)) {
          cats[oldCat].domains.push(domain);
        }
        // 撤销时必须保留 deletedCategories 墓碑，否则已删除的 base 分类会复活
        await chrome.runtime.sendMessage({
          type: 'setCategoryRules',
          rules: { categories: cats, deletedCategories: rules.deletedCategories || [] }
        });
        currentCategoryRules = { categories: cats, deletedCategories: rules.deletedCategories || [] };
        await loadSitesView();
        refreshCurrentView();
      });
      await loadSitesView();
      refreshCurrentView();
    } else {
      showToast('保存失败', 'error');
    }
  }

  /** 批量分配选中域名到指定分类 */
  async function batchAssignDomains(newCat) {
    if (!newCat) return;
    const checked = document.querySelectorAll('.domain-cat-checkbox:checked');
    const domains = Array.from(checked).map(cb => cb.dataset.domain);
    if (!domains.length) return;

    const categories = currentCategoryRules.categories || {};
    if (!categories[newCat]) return;

    const oldCatMap = {};
    domains.forEach(d => {
      oldCatMap[d] = currentSitesDomains.find(sd => sd.domain === d)?.category || '其他';
    });

    for (const [catName, rule] of Object.entries(categories)) {
      if (catName === newCat) continue;
      if (rule.domains) {
        rule.domains = rule.domains.filter(d => !domains.includes(d));
      }
    }

    if (!categories[newCat].domains) categories[newCat].domains = [];
    for (const domain of domains) {
      if (!categories[newCat].domains.includes(domain)) {
        categories[newCat].domains.push(domain);
      }
    }

    const { success } = await chrome.runtime.sendMessage({
      type: 'setCategoryRules',
      rules: currentCategoryRules
    });

    if (success) {
      showToast(`已将 ${domains.length} 个域名分配到「${newCat}」`, 'success', async () => {
        const rules = (await chrome.runtime.sendMessage({ type: 'getCategoryRules' })).rules;
        const cats = rules.categories || {};
        if (cats[newCat]?.domains) {
          cats[newCat].domains = cats[newCat].domains.filter(d => !domains.includes(d));
        }
        for (const [domain, oldCat] of Object.entries(oldCatMap)) {
          if (!cats[oldCat]) cats[oldCat] = { domains: [] };
          if (!cats[oldCat].domains.includes(domain)) {
            cats[oldCat].domains.push(domain);
          }
        }
        // 保留 deletedCategories 墓碑，避免已删除的 base 分类在撤销后复活
        await chrome.runtime.sendMessage({
          type: 'setCategoryRules',
          rules: { categories: cats, deletedCategories: rules.deletedCategories || [] }
        });
        currentCategoryRules = { categories: cats, deletedCategories: rules.deletedCategories || [] };
        await loadSitesView();
        refreshCurrentView();
      });
      await loadSitesView();
      refreshCurrentView();
    } else {
      showToast('批量保存失败', 'error');
    }
  }

  // ==================== 分类管理弹窗 ====================

  // 标记某分类为已删除（墓碑），防止 base 内置分类在重载后被 merge 重新加回
  function markCategoryDeleted(name) {
    if (!name) return;
    if (!Array.isArray(currentCategoryRules.deletedCategories)) {
      currentCategoryRules.deletedCategories = [];
    }
    if (!currentCategoryRules.deletedCategories.includes(name)) {
      currentCategoryRules.deletedCategories.push(name);
    }
  }
  // 取消墓碑标记（用于新建/改名时恢复同名分类）
  function unmarkCategoryDeleted(name) {
    if (!name || !Array.isArray(currentCategoryRules.deletedCategories)) return;
    currentCategoryRules.deletedCategories = currentCategoryRules.deletedCategories.filter(n => n !== name);
  }

  function showCategoryModal(editName, assignDomain) {
    const isEdit = !!editName;
    const isSystem = editName && SYSTEM_CATEGORIES.includes(editName);
    const isFixed = editName && FIXED_CATEGORIES.includes(editName);
    const existingRule = isEdit ? (currentCategoryRules.categories[editName] || { domains: [] }) : { domains: [] };
    const existingDomains = existingRule.domains || [];

    // 获取分类在列表中的索引（用于排序）
    const catEntries = Object.entries(currentCategoryRules.categories || {});
    const catIndex = isEdit ? catEntries.findIndex(([n]) => n === editName) : -1;

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.style.zIndex = '200';

    // 计算已被其他分类使用的颜色（仅遍历实际存在的分类，含 base 合并的默认分类）
    const usedColors = new Set();
    Object.entries(currentCategoryRules.categories || {}).forEach(([name, rule]) => {
      if (name === editName) return;
      const color = rule?.color || getCategoryColor(name);
      if (color) usedColors.add(color.toLowerCase());
    });

    const iconSave = window.TraceIcons ? TraceIcons.iconHTML('save', 14) : '';
    const iconTrash = window.TraceIcons ? TraceIcons.iconHTML('trash', 14) : '🗑';
    const iconHeader = window.TraceIcons ? TraceIcons.iconHTML(isEdit ? 'tag' : 'plus', 20) : '';
    const iconTag = window.TraceIcons ? TraceIcons.iconHTML('tag', 13) : '';
    const iconPalette = window.TraceIcons ? TraceIcons.iconHTML('palette', 13) : '';
    const iconList = window.TraceIcons ? TraceIcons.iconHTML('menu', 13) : '';
    const subtitle = isEdit ? '编辑分类名称、颜色与匹配域名' : '配置名称、颜色与匹配域名';
    // 色板（与默认分类同色 + 扩展色）；预览初始色：编辑取当前色，新建取第一个未被占用的色
    const palette = getCategoryPalette();
    const initialPreviewColor = isEdit
      ? getCategoryColor(editName)
      : (palette.find(c => !usedColors.has(c.toLowerCase())) || palette[0] || '#5A89D9');
    const initialPreviewName = editName || '新分类';

    overlay.innerHTML = `
      <div class="modal-box category-modal-box">
        <div class="category-modal-header">
          <span class="category-modal-header-icon">${iconHeader}</span>
          <div class="category-modal-header-text">
            <h3>${isEdit ? '编辑分类' : '新建分类'}${isSystem ? '<span class="cat-badge cat-badge-system">系统默认</span>' : ''}</h3>
            <p class="cat-modal-subtitle">${subtitle}</p>
          </div>
          <button class="icon-btn" id="cat-modal-close"><span data-icon="x" data-size="18"></span></button>
        </div>
        <div class="category-modal-body">
          <div class="cat-modal-field">
            <label class="cat-modal-field-label">${iconTag}<span>分类名称</span></label>
            <input type="text" id="cat-modal-name" value="${escapeAttr(editName || '')}" placeholder="例如：学习、资讯、设计" ${isFixed ? 'disabled' : ''} maxlength="20" autocomplete="off">
            <div class="cat-modal-error" id="cat-modal-name-error"></div>
            ${isSystem ? '<div class="cat-modal-hint">系统默认分类，名称不可修改；仍可调整颜色与匹配域名。</div>' : (isFixed ? '<div class="cat-modal-hint">「其他」为兜底分类，名称不可修改，亦不可删除。</div>' : '')}
          </div>
          <div class="cat-modal-field">
            <div class="cat-modal-label-row">
              <label class="cat-modal-field-label">${iconPalette}<span>颜色</span></label>
              <span class="cat-modal-preview" id="cat-modal-preview">
                <span class="preview-dot" style="background:${initialPreviewColor}"></span>
                <span class="preview-label">${escapeHtml(initialPreviewName)}</span>
              </span>
            </div>
            <div class="color-palette" id="cat-modal-colors">
              ${palette.map((c, i) => {
                const selected = isEdit ? getCategoryColor(editName) === c : c === initialPreviewColor;
                const isUsed = !selected && usedColors.has(c.toLowerCase());
                return `<div class="color-swatch ${selected ? 'selected' : ''} ${isUsed ? 'disabled' : ''}" style="background:${c};color:${c}" data-color="${c}" ${isUsed ? 'title="该颜色已被其他分类使用"' : ''}></div>`;
              }).join('')}
            </div>
          </div>
          <div class="cat-modal-field">
            <div class="cat-modal-label-row">
              <label class="cat-modal-field-label">${iconList}<span>匹配域名</span></label>
              <span class="cat-modal-sublabel">可选，每行一个，留空则仅手动分配</span>
            </div>
            <textarea id="cat-modal-domains" class="cat-modal-textarea" rows="5" placeholder="github.com&#10;.github.com&#10;example.com">${escapeHtml(existingDomains.join('\n'))}</textarea>
            <div class="cat-modal-match-desc">
              <div class="match-example">
                <span class="match-example-tag">精确匹配</span>
                <code>github.com</code>
                <span class="match-example-hint">仅匹配该域名本身</span>
              </div>
              <div class="match-example">
                <span class="match-example-tag">后缀匹配</span>
                <code>.github.com</code>
                <span class="match-example-hint">匹配该域名及所有子域名</span>
              </div>
            </div>
          </div>
          ${isEdit && !isFixed ? `<div class="cat-modal-field cat-modal-sort">
            <label class="cat-modal-field-label">${window.TraceIcons ? TraceIcons.iconHTML('menu', 13) : ''}<span>排序</span></label>
            <div class="sort-buttons">
              <button type="button" class="btn-secondary btn-sort" id="cat-modal-up" ${catIndex <= 0 ? 'disabled' : ''}>↑ 上移</button>
              <button type="button" class="btn-secondary btn-sort" id="cat-modal-down" ${catIndex < 0 || catIndex >= catEntries.length - 1 ? 'disabled' : ''}>↓ 下移</button>
            </div>
            <span class="cat-modal-sort-hint">调整分类在左侧筛选列表中的显示顺序（也可在左侧列表直接拖拽）</span>
          </div>` : ''}
        </div>
        <div class="ai-modal-footer">
          ${isEdit && !isFixed ? `<button class="btn-secondary btn-danger" id="cat-modal-delete">${iconTrash} 删除分类</button>` : ''}
          <span class="footer-spacer"></span>
          <button class="btn-secondary" id="cat-modal-cancel">取消</button>
          <button class="btn-primary" id="cat-modal-save">${iconSave} ${isEdit ? '保存' : '创建分类'}</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    overlay.classList.remove('hidden');

    // 初始化图标
    if (window.TraceIcons) {
      overlay.querySelectorAll('[data-icon]').forEach(el => {
        const name = el.getAttribute('data-icon');
        const size = parseInt(el.getAttribute('data-size') || '16');
        el.innerHTML = TraceIcons.iconHTML(name, size);
      });
    }

    let selectedColor = null;
    const colorSwatches = overlay.querySelectorAll('.color-swatch');
    // 预览徽章实时更新
    const previewEl = overlay.querySelector('#cat-modal-preview');
    const previewDot = previewEl?.querySelector('.preview-dot');
    const previewLabel = previewEl?.querySelector('.preview-label');
    const nameInput = overlay.querySelector('#cat-modal-name');
    const nameErrorEl = overlay.querySelector('#cat-modal-name-error');
    const saveBtn = overlay.querySelector('#cat-modal-save');
    const updatePreview = () => {
      if (previewLabel && nameInput) previewLabel.textContent = nameInput.value.trim() || '新分类';
      if (previewDot && selectedColor) previewDot.style.background = selectedColor;
    };

    // 名称重复校验：新建时不能与已有分类重名；编辑时不能改名为其他已有分类
    const isNameDuplicate = (rawName) => {
      const norm = (rawName || '').trim().toLowerCase();
      if (!norm) return false;
      const cats = currentCategoryRules.categories || {};
      return Object.keys(cats).some(n => n !== editName && n.toLowerCase() === norm);
    };
    const validateName = () => {
      const val = nameInput ? nameInput.value : '';
      const trimmed = val.trim();
      let msg = '';
      if (!trimmed) {
        msg = isEdit ? '分类名称不能为空' : '请输入分类名称';
      } else if (isNameDuplicate(trimmed)) {
        msg = `已存在名为「${trimmed}」的分类，请换个名称`;
      }
      if (nameErrorEl) {
        nameErrorEl.textContent = msg;
        nameErrorEl.classList.toggle('show', !!msg);
      }
      if (nameInput) nameInput.classList.toggle('invalid', !!msg);
      if (saveBtn) saveBtn.disabled = !!msg;
      return !msg;
    };

    colorSwatches.forEach(sw => {
      if (sw.classList.contains('selected')) selectedColor = sw.dataset.color;
      sw.addEventListener('click', () => {
        if (sw.classList.contains('disabled')) return;
        colorSwatches.forEach(s => s.classList.remove('selected'));
        sw.classList.add('selected');
        selectedColor = sw.dataset.color;
        updatePreview();
      });
    });
    if (nameInput) nameInput.addEventListener('input', () => { updatePreview(); validateName(); });
    validateName();

    // 域名文本域输入
    const domainsTextarea = overlay.querySelector('#cat-modal-domains');

    function getDomains() {
      if (!domainsTextarea) return [];
      return [...new Set(
        domainsTextarea.value
          .split('\n')
          .map(d => d.trim().toLowerCase())
          .filter(d => d)
      )];
    }

    // 排序按钮
    const upBtn = overlay.querySelector('#cat-modal-up');
    const downBtn = overlay.querySelector('#cat-modal-down');
    if (upBtn) {
      upBtn.addEventListener('click', async () => {
        await moveCategory(editName, -1);
        overlay.remove();
        showCategoryModal(editName, assignDomain);
      });
    }
    if (downBtn) {
      downBtn.addEventListener('click', async () => {
        await moveCategory(editName, 1);
        overlay.remove();
        showCategoryModal(editName, assignDomain);
      });
    }

    // 删除
    const deleteBtn = overlay.querySelector('#cat-modal-delete');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', async () => {
        const domainCount = (currentCategoryRules.categories[editName]?.domains || []).length;
        const confirmed = await showConfirmDialog(
          '删除分类',
          `确定删除分类「${editName}」吗？该分类下有 ${domainCount} 个域名，删除后将归入「其他」。`
        );
        if (!confirmed) return;
        delete currentCategoryRules.categories[editName];
        markCategoryDeleted(editName);
        const { success } = await chrome.runtime.sendMessage({
          type: 'setCategoryRules',
          rules: currentCategoryRules
        });
        if (success) {
          overlay.remove();
          await loadSitesView();
          showToast('删除成功');
          refreshCurrentView();
        } else {
          showToast('删除失败', 'error');
        }
      });
    }

    // 保存
    saveBtn.addEventListener('click', async () => {
      const newName = nameInput.value.trim();
      if (!newName) {
        showToast('分类名称不能为空', 'error');
        return;
      }
      if (isNameDuplicate(newName)) {
        showToast(`已存在名为「${newName}」的分类`, 'error');
        return;
      }
      if (isFixed && editName !== newName) {
        showToast(`「${editName}」为系统/兜底分类，不可改名`, 'error');
        return;
      }
      const domains = getDomains();

      // 去重：从其他分类中移除即将归入本分类的域名
      for (const [catName, rule] of Object.entries(currentCategoryRules.categories || {})) {
        if (catName === newName) continue;
        if (rule.domains) {
          rule.domains = rule.domains.filter(d => !domains.includes(d));
        }
      }

      if (isEdit && editName !== newName) {
        delete currentCategoryRules.categories[editName];
        // 改名后旧名不再使用：若旧名为 base 内置分类，标记墓碑避免被 merge 重新加回
        markCategoryDeleted(editName);
      }
      currentCategoryRules.categories[newName] = { domains };
      // 新名（含改名后的新名 / 新建分类）若曾被删除过，取消墓碑以恢复
      unmarkCategoryDeleted(newName);

      // 如果有自定义颜色，存储到规则中
      if (selectedColor) {
        currentCategoryRules.categories[newName].color = selectedColor;
      }

      const { success } = await chrome.runtime.sendMessage({
        type: 'setCategoryRules',
        rules: currentCategoryRules
      });

      if (success) {
        // 如果有 assignDomain，将域名分配到新分类
        if (assignDomain) {
          await assignDomainCategory(assignDomain, newName);
        }
        overlay.remove();
        await loadSitesView();
        showToast(isEdit ? '保存成功' : '创建成功');
        refreshCurrentView();
      } else {
        showToast('保存失败', 'error');
      }
    });

    // 关闭
    const close = () => overlay.remove();
    overlay.querySelector('#cat-modal-close').addEventListener('click', close);
    overlay.querySelector('#cat-modal-cancel').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    // 聚焦名称输入（nameInput 已在预览逻辑中声明）
    if (nameInput && !isFixed) nameInput.focus();
    else if (domainsTextarea) domainsTextarea.focus();
  }

  /** 移动分类排序 */
  async function moveCategory(name, direction) {
    const categories = currentCategoryRules.categories || {};
    const entries = Object.entries(categories);
    const index = entries.findIndex(([n]) => n === name);
    if (index < 0) return;
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= entries.length) return;

    const [moved] = entries.splice(index, 1);
    entries.splice(newIndex, 0, moved);

    const newCategories = {};
    entries.forEach(([n, rule]) => { newCategories[n] = rule; });
    currentCategoryRules.categories = newCategories;

    const { success } = await chrome.runtime.sendMessage({
      type: 'setCategoryRules',
      rules: currentCategoryRules
    });
    if (success) {
      await loadSitesView();
      refreshCurrentView();
    }
  }

  // ==================== AI 自动分类 ====================

  async function aiAutoCategorize() {
    const btn = document.getElementById('btn-ai-categorize');
    if (btn.disabled) return;

    // 检查 AI 是否已启用
    if (!aiEnabled) {
      showToast('请先在设置中配置 AI 功能', 'error');
      return;
    }

    btn.disabled = true;
    btn.classList.add('loading');
    const iconBot = window.TraceIcons ? TraceIcons.iconHTML('bot', 16) : '';
    btn.innerHTML = `${iconBot} 分类中...`;

    try {
      const { domains } = await chrome.runtime.sendMessage({ type: 'getUncategorizedDomains' });
      if (!domains || domains.length === 0) {
        showToast('当前没有未分类的域名', 'info');
        return;
      }

      const categories = Object.keys(currentCategoryRules.categories || {});
      if (categories.length === 0) {
        showToast('请先创建至少一个分类', 'error');
        return;
      }

      // 显示「生成中」弹窗，完成后切换为 AI 分类建议预览
      openAiModal('AI 分类建议');
      document.getElementById('ai-result-cancel').classList.add('hidden');

      const prompt = '请对以下浏览域名进行自动分类。\\n\\n现有分类：\\n' + categories.map(c => c === '其他' ? `- ${c}（兜底分类，所有无法明确归入上方分类的域名必须放入此类，不允许省略）` : `- ${c}`).join('\\n') + `\\n\\n未分类域名（共 ${domains.length} 个）：\\n` + domains.map(d => `- ${d}`).join('\\n') + `\\n\\n请根据域名的内容和用途，将每个域名归入最合适的现有分类。只返回纯 JSON 对象，不要 Markdown 代码块，不要其他说明文字。格式如下：\\n{\\n  \\"分类名1\\": [\\"domain1.com\\", \\"domain2.com\\"],\\n  \\"分类名2\\": [\\"domain3.com\\"],\\n  \\"其他\\": [\\"domain4.com\\", \\"domain5.com\\"]\\n}\\n重要：每个域名都必须被归入某个分类，不允许遗漏；无法确定的域名一律归入「其他」分类。`;

      showToast(`正在对 ${domains.length} 个域名进行 AI 分类...`, 'info');
      const resultText = await callAIOnce([{ role: 'user', content: prompt }], { maxTokens: 4096, temperature: 0.3 });

      let result;
      try {
        result = JSON.parse(resultText);
      } catch (e) {
        const jsonMatch = resultText.match(/\\{[\\s\\S]*\\}/);
        if (jsonMatch) {
          result = JSON.parse(jsonMatch[0]);
        } else {
          throw new Error('AI 返回结果格式无法解析');
        }
      }

      closeAiModal();
      const previewResult = await showCategorizePreview(domains, result);
      if (!previewResult.applied) {
        showToast('已取消 AI 分类', 'info');
        return;
      }
      result = previewResult.result;

      let assignedCount = 0;
      const assignedDomains = new Set();
      for (const [catName, domainList] of Object.entries(result)) {
        if (!currentCategoryRules.categories[catName]) continue;
        const rule = currentCategoryRules.categories[catName];
        const existingDomains = new Set(rule.domains || []);
        for (const d of domainList) {
          if (typeof d === 'string' && d.trim()) {
            const domain = d.trim();
            for (const [otherCat, otherRule] of Object.entries(currentCategoryRules.categories || {})) {
              if (otherCat === catName) continue;
              if (otherRule.domains) {
                otherRule.domains = otherRule.domains.filter(x => x !== domain);
              }
            }
            existingDomains.add(domain);
            assignedDomains.add(domain);
            assignedCount++;
          }
        }
        rule.domains = Array.from(existingDomains);
      }

      for (const d of domains) {
        if (!assignedDomains.has(d)) {
          const otherRule = currentCategoryRules.categories['其他'];
          const otherDomains = new Set(otherRule.domains || []);
          if (!otherDomains.has(d)) {
            otherDomains.add(d);
            otherRule.domains = Array.from(otherDomains);
            assignedCount++;
          }
        }
      }

      const { success } = await chrome.runtime.sendMessage({
        type: 'setCategoryRules',
        rules: currentCategoryRules
      });

      if (success) {
        await loadSitesView();
        showToast(`AI 分类完成，共归类 ${assignedCount} 个域名`, 'success');
        refreshCurrentView();
      } else {
        showToast('保存分类规则失败', 'error');
      }
    } catch (err) {
      console.error('[Trace Dashboard] AI categorize error:', err);
      closeAiModal();
      showToast(`AI 分类失败：${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.classList.remove('loading');
      const iconBot2 = window.TraceIcons ? TraceIcons.iconHTML('bot', 16) : '';
      btn.innerHTML = `${iconBot2} AI 分类`;
    }
  }

  // ==================== AI 分类预览弹窗 ====================
  function showCategorizePreview(domains, aiResult) {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.style.zIndex = '200';
      overlay.innerHTML = `
        <div class="modal-box category-modal-box">
          <div class="timeline-modal-header">
            <h3>AI 分类建议</h3>
            <button class="icon-btn" id="preview-close-btn"><span data-icon="x" data-size="18"></span></button>
          </div>
          <div class="ai-preview-list" id="preview-list"></div>
          <div class="ai-modal-footer">
            <button class="btn-secondary" id="preview-cancel">取消</button>
            <button class="btn-primary" id="preview-apply-all">应用选中</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      overlay.classList.remove('hidden');

      if (window.TraceIcons) {
        overlay.querySelectorAll('[data-icon]').forEach(el => {
          const name = el.getAttribute('data-icon');
          const size = parseInt(el.getAttribute('data-size') || '16');
          el.innerHTML = TraceIcons.iconHTML(name, size);
        });
      }

      const listEl = overlay.querySelector('#preview-list');
      const previewData = {};
      const skipped = new Set();

      domains.forEach(d => {
        let foundCat = null;
        for (const [cat, dlist] of Object.entries(aiResult)) {
          if (Array.isArray(dlist) && dlist.includes(d)) {
            foundCat = cat;
            break;
          }
        }
        previewData[d] = foundCat || '其他';
      });

      function renderList() {
        const catNames = Object.keys(currentCategoryRules.categories || {});
        listEl.innerHTML = Object.entries(previewData).map(([domain, cat]) => {
          const color = getCategoryColor(cat);
          const isSkipped = skipped.has(domain);
          const faviconHtml = getDomainFaviconHtml(domain);
          return `<div class="preview-row ${isSkipped ? 'skipped' : ''}" data-domain="${escapeAttr(domain)}">
            ${faviconHtml}
            <span class="preview-domain">${escapeHtml(domain)}</span>
            <span class="preview-arrow">→</span>
            <span class="preview-cat-badge" style="background:${color}22;color:${color}">
              <span class="badge-dot" style="background:${color}"></span>
              ${escapeHtml(cat)}
            </span>
            <button class="preview-toggle" data-domain="${escapeAttr(domain)}">${isSkipped ? '恢复' : '跳过'}</button>
          </div>`;
        }).join('');

        listEl.querySelectorAll('.preview-toggle').forEach(btn => {
          btn.addEventListener('click', (e) => {
            const d = e.target.dataset.domain;
            if (skipped.has(d)) {
              skipped.delete(d);
            } else {
              skipped.add(d);
            }
            renderList();
            updateApplyBtn();
          });
        });
      }

      function updateApplyBtn() {
        const total = domains.length;
        const selected = total - skipped.size;
        overlay.querySelector('#preview-apply-all').textContent = `应用选中 (${selected}/${total})`;
      }

      renderList();
      updateApplyBtn();

      overlay.querySelector('#preview-apply-all').addEventListener('click', () => {
        const finalResult = {};
        for (const [domain, cat] of Object.entries(previewData)) {
          if (skipped.has(domain)) continue;
          if (!finalResult[cat]) finalResult[cat] = [];
          finalResult[cat].push(domain);
        }
        overlay.remove();
        resolve({ applied: true, result: finalResult });
      });

      const cancel = () => { overlay.remove(); resolve({ applied: false }); };
      overlay.querySelector('#preview-cancel').addEventListener('click', cancel);
      overlay.querySelector('#preview-close-btn').addEventListener('click', cancel);
    });
  }

  // 规则变更后刷新当前数据视图
  function refreshCurrentView() {
    const activeNav = document.querySelector('.nav-item.active');
    const view = activeNav ? activeNav.dataset.view : null;
    if (!view) return;
    switch (view) {
      case 'overview': loadOverviewByTab(); break;
      case 'sites': loadSitesView(); break;
      case 'graph': loadGraphView(); break;
      case 'snippets': loadSnippetsView(); break;
    }
  }

  // ==================== 域名管理事件绑定 ====================

  const searchInput = document.getElementById('domain-cat-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', () => { currentSitesPage = 1; renderDomainCategorization(); });
  }

  const batchAssignBtn = document.getElementById('batch-assign');
  if (batchAssignBtn) {
    batchAssignBtn.addEventListener('click', () => {
      if (batchAssignBtn.disabled) return;
      showBatchCategoryPicker(batchAssignBtn);
    });
  }

  const batchCancelBtn = document.getElementById('batch-cancel');
  if (batchCancelBtn) {
    batchCancelBtn.addEventListener('click', () => {
      document.querySelectorAll('.domain-cat-checkbox').forEach(cb => cb.checked = false);
      updateBatchToolbar();
    });
  }

  document.getElementById('btn-add-category').addEventListener('click', () => {
    showCategoryModal(null);
  });

  document.getElementById('btn-ai-categorize').addEventListener('click', aiAutoCategorize);

  // ==================== 确认弹窗 ====================
  function showConfirmDialog(title, message) {
    return new Promise((resolve) => {
      const modal = document.getElementById('confirm-modal');
      const titleEl = document.getElementById('confirm-title');
      const msgEl = document.getElementById('confirm-message');
      const cancelBtn = document.getElementById('confirm-cancel');
      const okBtn = document.getElementById('confirm-ok');

      titleEl.textContent = title;
      msgEl.textContent = message;
      // 确保确认弹窗在最上层
      modal.style.zIndex = '300';
      document.body.appendChild(modal);
      modal.classList.remove('hidden');

      const close = (result) => {
        modal.classList.add('hidden');
        modal.style.zIndex = '';
        cancelBtn.removeEventListener('click', onCancel);
        okBtn.removeEventListener('click', onOk);
        modal.removeEventListener('click', onOverlayClick);
        resolve(result);
      };

      const onCancel = () => close(false);
      const onOk = () => close(true);
      const onOverlayClick = (e) => { if (e.target === modal) close(false); };

      cancelBtn.addEventListener('click', onCancel);
      okBtn.addEventListener('click', onOk);
      modal.addEventListener('click', onOverlayClick);
    });
  }

  // ==================== 导入 / 导出 / 清除 ====================
  async function importData() {
    const confirmed = await showConfirmDialog(
      '导入数据',
      '导入将合并备份数据到本地数据库：\n· 浏览记录按域名+开始时间合并去重，已存在的不会重复录入；\n· 每日统计会按累加合并；\n· 分类规则将与本机现有规则合并（保留你已删除的分类）；\n· 其他设置项（追踪开关、主题等）将被覆盖为备份中的值；\n· AI API Key 不会被导入。'
    );
    if (!confirmed) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        const { success, error, result } = await chrome.runtime.sendMessage({ type: 'importData', data });
        if (success) {
          const total = (result.sessionsImported || 0) + (result.dailyStatsImported || 0) + (result.snippetsImported || 0);
          showToast(`导入成功！共恢复 ${total} 条记录（浏览记录 ${result.sessionsImported} 条 / 每日统计 ${result.dailyStatsImported} 天 / 灵感碎片 ${result.snippetsImported} 条 / 设置项 ${result.settingsImported || 0} 项）`);
          setTimeout(() => location.reload(), 1200);
        } else {
          showToast('导入失败：' + (error || '未知错误'), 'error');
        }
      } catch (err) {
        showToast('导入失败：' + err.message, 'error');
      }
    };
    input.click();
  }

  async function exportData() {
    const confirmed = await showConfirmDialog('导出数据', '确定要导出所有浏览记录为 JSON 文件吗？');
    if (!confirmed) return;
    try {
      const { data } = await chrome.runtime.sendMessage({ type: 'exportAllData' });
      if (!data) return;
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `trace-data-${formatDate(new Date())}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('数据导出成功');
    } catch (err) {
      showToast('导出失败：' + err.message, 'error');
    }
  }

  async function clearData() {
    const confirmed = await showConfirmDialog(
      '清除浏览数据',
      '确定要清除所有浏览记录吗？此操作不可恢复。\n· 将清除：浏览记录、每日统计、灵感碎片。\n· 将保留：分类规则、AI 配置、主题与偏好等设置。'
    );
    if (!confirmed) return;
    try {
      await chrome.runtime.sendMessage({ type: 'clearAllData' });
      location.reload();
    } catch (err) {
      showToast('清除失败：' + err.message, 'error');
    }
  }

  document.getElementById('btn-import').addEventListener('click', importData);
  document.getElementById('btn-export').addEventListener('click', exportData);
  document.getElementById('btn-clear').addEventListener('click', clearData);
  document.getElementById('btn-recalc-stats').addEventListener('click', recalculateStats);

  // 重建历史统计：按单会话 60min 上限重新聚合，修正睡眠/僵尸虚增时长
  async function recalculateStats() {
    const btn = document.getElementById('btn-recalc-stats');
    if (btn) { btn.disabled = true; }
    try {
      showToast('正在重建统计…', 'info');
      const { success, error } = await chrome.runtime.sendMessage({ type: 'recalculateStats', days: 30 });
      if (success) {
        showToast('统计重建完成，已修正异常时长', 'success');
        refreshCurrentView();
      } else {
        showToast(`重建失败：${error || '未知错误'}`, 'error');
      }
    } catch (e) {
      showToast(`重建失败：${e.message}`, 'error');
    } finally {
      if (btn) { btn.disabled = false; }
    }
  }

  // ==================== 设置视图 ====================
  async function loadSettingsView() {
    try {
      const { value: tracking } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'trackingEnabled' });
      const { value: badge } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'showBadge' });
      const { value: readingDepth } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'captureReadingDepth' });
      const { value: snippets } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'captureSnippets' });
      const { value: aiEnabledVal } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiEnabled' });
      const { value: themeColor } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'themeColor' });

      document.getElementById('setting-tracking').checked = tracking !== false;
      document.getElementById('setting-badge').checked = badge !== false;
      document.getElementById('setting-reading-depth').checked = readingDepth !== false;
      document.getElementById('setting-snippets').checked = snippets === true;
      document.getElementById('setting-ai-enabled').checked = aiEnabledVal === true;
      document.getElementById('setting-theme-color').value = themeColor || '#FFE600';
      syncThemePresetActive(themeColor || '#FFE600');

      // 主题模式分段控件
      const currentMode = TraceTheme.getTheme();
      updateThemeModeControl(currentMode);
    } catch (err) {
      console.error('[Trace Dashboard] Load settings failed:', err);
    }
  }

  function updateThemeModeControl(mode) {
    const control = document.getElementById('theme-mode-control');
    if (!control) return;
    control.querySelectorAll('.seg').forEach(seg => {
      const isActive = seg.dataset.themeMode === mode;
      seg.classList.toggle('active', isActive);
      seg.setAttribute('aria-checked', isActive ? 'true' : 'false');
    });
  }

  async function saveSetting(key, value) {
    try {
      await chrome.runtime.sendMessage({ type: 'setSetting', key, value });
    } catch (err) {
      console.error('[Trace Dashboard] Save setting failed:', err);
    }
  }

  // 设置项事件绑定
  document.getElementById('setting-tracking').addEventListener('change', e => saveSetting('trackingEnabled', e.target.checked));
  document.getElementById('setting-badge').addEventListener('change', e => saveSetting('showBadge', e.target.checked));
  document.getElementById('setting-reading-depth').addEventListener('change', e => saveSetting('captureReadingDepth', e.target.checked));
  document.getElementById('setting-snippets').addEventListener('change', e => saveSetting('captureSnippets', e.target.checked));
  document.getElementById('setting-ai-enabled').addEventListener('change', e => {
    saveSetting('aiEnabled', e.target.checked);
    aiEnabled = e.target.checked;
    updateAIFeaturesVisibility();
  });
  document.getElementById('setting-theme-color').addEventListener('input', e => {
    applyThemeColor(e.target.value);
    saveSetting('themeColor', e.target.value);
    syncThemePresetActive(e.target.value);
  });

  // 主题色预设快速切换
  document.querySelectorAll('.theme-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      const color = btn.dataset.color;
      const picker = document.getElementById('setting-theme-color');
      if (picker) picker.value = color;
      applyThemeColor(color);
      saveSetting('themeColor', color);
      syncThemePresetActive(color);
    });
  });

  // 主题模式分段控件
  document.querySelectorAll('#theme-mode-control .seg').forEach(seg => {
    seg.addEventListener('click', () => {
      const mode = seg.dataset.themeMode;
      if (mode === 'auto') {
        // 跟随系统：移除 data-theme 属性，让 CSS 媒体查询接管
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem('themeMode', 'auto');
        try { chrome.runtime.sendMessage({ type: 'setSetting', key: 'themeMode', value: 'auto' }); } catch (e) {}
      } else {
        TraceTheme.setTheme(mode);
      }
      updateThemeModeControl(mode);
    });
  });

  // "前往 AI 配置" 链接 → 跳转到设置页
  document.getElementById('btn-goto-ai')?.addEventListener('click', (e) => {
    e.preventDefault();
    switchView('settings');
  });

  // ==================== 自定义日历组件 ====================
  class CalendarPicker {
    constructor(options) {
      this.trigger = document.getElementById(options.triggerId);
      this.popup = document.getElementById(options.popupId);
      this.daysContainer = document.getElementById(options.daysId);
      this.titleEl = document.getElementById(options.titleId);
      this.prevBtn = document.getElementById(options.prevId);
      this.nextBtn = document.getElementById(options.nextId);
      this.onSelect = options.onSelect;
      this.weekMode = options.weekMode || false;
      this.hintEl = options.hintId ? document.getElementById(options.hintId) : null;

      this.viewDate = new Date();
      this.selectedDate = null;
      this.today = new Date();
      this.todayStr = formatDate(this.today);

      this.bindEvents();
    }

    bindEvents() {
      this.trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggle();
      });
      this.prevBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.viewDate.setMonth(this.viewDate.getMonth() - 1);
        this.render();
      });
      this.nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.viewDate.setMonth(this.viewDate.getMonth() + 1);
        this.render();
      });
      this.popup.addEventListener('click', (e) => e.stopPropagation());
      document.addEventListener('click', () => this.hide());
    }

    toggle() {
      const isHidden = this.popup.classList.contains('hidden');
      document.querySelectorAll('.calendar-popup').forEach(p => p.classList.add('hidden'));
      if (isHidden) {
        this.popup.classList.remove('hidden');
        this.render();
      }
    }

    hide() {
      this.popup.classList.add('hidden');
    }

    render() {
      const year = this.viewDate.getFullYear();
      const month = this.viewDate.getMonth();
      this.titleEl.textContent = `${year}年${month + 1}月`;

      const firstDay = new Date(year, month, 1);
      const lastDay = new Date(year, month + 1, 0);
      const startOffset = firstDay.getDay();

      let html = '';

      const prevMonthLastDay = new Date(year, month, 0).getDate();
      for (let i = startOffset - 1; i >= 0; i--) {
        const d = prevMonthLastDay - i;
        html += `<div class="cal-day other-month">${d}</div>`;
      }

      for (let d = 1; d <= lastDay.getDate(); d++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const classes = ['cal-day'];
        if (dateStr === this.todayStr) classes.push('today');
        if (this.selectedDate && dateStr === this.selectedDate) classes.push('selected');
        html += `<div class="${classes.join(' ')}" data-date="${dateStr}">${d}</div>`;
      }

      const totalCells = startOffset + lastDay.getDate();
      const nextPadding = (7 - (totalCells % 7)) % 7;
      for (let d = 1; d <= nextPadding; d++) {
        html += `<div class="cal-day other-month">${d}</div>`;
      }

      this.daysContainer.innerHTML = html;

      this.daysContainer.querySelectorAll('.cal-day:not(.other-month)').forEach(el => {
        el.addEventListener('click', () => {
          const dateStr = el.dataset.date;
          this.selectedDate = dateStr;
          this.onSelect(dateStr);
          this.hide();
          this.render();
        });

        if (this.weekMode) {
          el.addEventListener('mouseenter', () => {
            this.highlightWeek(el.dataset.date);
          });
        }
      });

      if (this.weekMode) {
        this.daysContainer.addEventListener('mouseleave', () => this.clearWeekHighlight());
      }
    }

    highlightWeek(dateStr) {
      const d = new Date(dateStr);
      const end = new Date(d);
      const start = addDays(d, -6);
      const startStr = formatDate(start);
      const endStr = formatDate(end);

      this.daysContainer.querySelectorAll('.cal-day:not(.other-month)').forEach(el => {
        const ds = el.dataset.date;
        if (ds >= startStr && ds <= endStr) {
          el.classList.add('week-hover');
        } else {
          el.classList.remove('week-hover');
        }
      });

      if (this.hintEl) {
        this.hintEl.textContent = `${startStr} ~ ${endStr}`;
      }
    }

    clearWeekHighlight() {
      this.daysContainer.querySelectorAll('.cal-day').forEach(el => el.classList.remove('week-hover'));
    }

    setDisplayText(text) {
      this.trigger.querySelector('.date-text').textContent = text;
    }
  }

  // 日视图日历（概览页自定义日期选择）
  dayCalendar = new CalendarPicker({
    triggerId: 'day-date-trigger',
    popupId: 'day-calendar-popup',
    prevId: 'day-cal-prev',
    nextId: 'day-cal-next',
    titleId: 'day-cal-title',
    daysId: 'day-cal-days',
    onSelect: (dateStr) => {
      currentDate = new Date(dateStr);
      loadDayView(dateStr);
    }
  });

  // 灵感碎片日历
  const snippetCalendar = new CalendarPicker({
    triggerId: 'snippet-date-trigger',
    popupId: 'snippet-calendar-popup',
    prevId: 'snippet-cal-prev',
    nextId: 'snippet-cal-next',
    titleId: 'snippet-cal-title',
    daysId: 'snippet-cal-days',
    onSelect: (dateStr) => {
      currentSnippetDate = dateStr;
      snippetCalendar.setDisplayText(dateStr);
      loadSnippetsView();
    }
  });
  snippetCalendar.selectedDate = currentSnippetDate;
  snippetCalendar.setDisplayText(currentSnippetDate);

  // 知识图谱日历
  let currentGraphDate = formatDate(new Date());
  let graphCalendar = new CalendarPicker({
    triggerId: 'graph-date-trigger',
    popupId: 'graph-calendar-popup',
    prevId: 'graph-cal-prev',
    nextId: 'graph-cal-next',
    titleId: 'graph-cal-title',
    daysId: 'graph-cal-days',
    onSelect: (dateStr) => {
      currentGraphDate = dateStr;
      graphCalendar.setDisplayText('最近7天');
      loadGraphView();
    }
  });
  graphCalendar.selectedDate = currentGraphDate;
  graphCalendar.setDisplayText('最近7天');

  // 域名管理页日期跟随概览页全局日期

  // 日视图筛选清除
  document.getElementById('day-filter-clear').addEventListener('click', clearDayCategoryFilter);
  // 周视图筛选清除
  const wfcBtn = document.getElementById('week-filter-clear');
  if (wfcBtn) wfcBtn.addEventListener('click', clearWeekCategoryFilter);

  // 页面价值排行 — 排序/数量控制
  document.getElementById('day-page-sort').addEventListener('change', (e) => {
    dayPageSortMode = e.target.value;
    renderPageRankingTable('day-page-list', currentDayPages, dayPageSortMode, dayPageLimit);
  });
  document.getElementById('day-page-limit').addEventListener('change', (e) => {
    dayPageLimit = parseInt(e.target.value, 10) || 10;
    renderPageRankingTable('day-page-list', currentDayPages, dayPageSortMode, dayPageLimit);
  });
  const wpsSort = document.getElementById('week-page-sort');
  if (wpsSort) wpsSort.addEventListener('change', (e) => {
    weekPageSortMode = e.target.value;
    renderPageRankingTable('week-page-list', currentWeekPages, weekPageSortMode, weekPageLimit);
  });
  const wpsLimit = document.getElementById('week-page-limit');
  if (wpsLimit) wpsLimit.addEventListener('change', (e) => {
    weekPageLimit = parseInt(e.target.value, 10) || 20;
    renderPageRankingTable('week-page-list', currentWeekPages, weekPageSortMode, weekPageLimit);
  });

  // 页面价值排行 — 评分规则弹窗
  const pvsHelpModal = document.getElementById('pvs-help-modal');
  function openPvsHelp() { if (pvsHelpModal) pvsHelpModal.classList.remove('hidden'); }
  function closePvsHelp() { if (pvsHelpModal) pvsHelpModal.classList.add('hidden'); }
  const dayHelpBtn = document.getElementById('day-page-help');
  if (dayHelpBtn) dayHelpBtn.addEventListener('click', openPvsHelp);
  const weekHelpBtn = document.getElementById('week-page-help');
  if (weekHelpBtn) weekHelpBtn.addEventListener('click', openPvsHelp);
  const pvsHelpClose = document.getElementById('pvs-help-close');
  if (pvsHelpClose) pvsHelpClose.addEventListener('click', closePvsHelp);
  if (pvsHelpModal) pvsHelpModal.addEventListener('click', (e) => {
    if (e.target === pvsHelpModal) closePvsHelp();
  });

  // 域名排行 — 说明弹窗
  const domainHelpModal = document.getElementById('domain-help-modal');
  function openDomainHelp() { if (domainHelpModal) domainHelpModal.classList.remove('hidden'); }
  function closeDomainHelp() { if (domainHelpModal) domainHelpModal.classList.add('hidden'); }
  const dayDomainHelpBtn = document.getElementById('day-domain-help');
  if (dayDomainHelpBtn) dayDomainHelpBtn.addEventListener('click', openDomainHelp);
  const domainHelpClose = document.getElementById('domain-help-close');
  if (domainHelpClose) domainHelpClose.addEventListener('click', closeDomainHelp);
  if (domainHelpModal) domainHelpModal.addEventListener('click', (e) => {
    if (e.target === domainHelpModal) closeDomainHelp();
  });

  // 活跃热力图 — 说明弹窗
  const heatmapHelpModal = document.getElementById('heatmap-help-modal');
  function openHeatmapHelp() { if (heatmapHelpModal) heatmapHelpModal.classList.remove('hidden'); }
  function closeHeatmapHelp() { if (heatmapHelpModal) heatmapHelpModal.classList.add('hidden'); }
  const heatmapHelpBtn = document.getElementById('heatmap-help');
  if (heatmapHelpBtn) heatmapHelpBtn.addEventListener('click', openHeatmapHelp);
  const heatmapHelpClose = document.getElementById('heatmap-help-close');
  if (heatmapHelpClose) heatmapHelpClose.addEventListener('click', closeHeatmapHelp);
  if (heatmapHelpModal) heatmapHelpModal.addEventListener('click', (e) => {
    if (e.target === heatmapHelpModal) closeHeatmapHelp();
  });

  // ==================== 灵感碎片多选 ====================
  let selectedSnippetIds = new Set();

  function updateSnippetSelectionUI() {
    const countEl = document.getElementById('snippet-selected-count');
    const btnAi = document.getElementById('btn-ai-snippets');
    const batchActions = document.getElementById('snippet-batch-actions');
    const count = selectedSnippetIds.size;
    if (count > 0) {
      countEl.textContent = `已选 ${count} 条`;
      countEl.classList.remove('hidden');
      btnAi.classList.remove('hidden');
      if (batchActions) batchActions.classList.remove('hidden');
    } else {
      countEl.classList.add('hidden');
      btnAi.classList.add('hidden');
      if (batchActions) batchActions.classList.add('hidden');
    }
  }

  document.getElementById('snippet-list').addEventListener('change', (e) => {
    const cb = e.target.closest('.snippet-checkbox');
    if (!cb) return;
    const id = Number(cb.dataset.id);
    const card = cb.closest('.snippet-card');
    if (cb.checked) {
      selectedSnippetIds.add(id);
      card.classList.add('selected');
    } else {
      selectedSnippetIds.delete(id);
      card.classList.remove('selected');
    }
    updateSnippetSelectionUI();
  });

  document.getElementById('snippet-select-all').addEventListener('change', (e) => {
    const checked = e.target.checked;
    const cards = document.querySelectorAll('.snippet-card');
    cards.forEach(card => {
      const cb = card.querySelector('.snippet-checkbox');
      if (!cb) return;
      const id = Number(cb.dataset.id);
      cb.checked = checked;
      if (checked) {
        selectedSnippetIds.add(id);
        card.classList.add('selected');
      } else {
        selectedSnippetIds.delete(id);
        card.classList.remove('selected');
      }
    });
    updateSnippetSelectionUI();
  });

  // ==================== 批量操作 ====================
  async function batchDeleteSnippets() {
    const ids = [...selectedSnippetIds];
    if (ids.length === 0) return;
    const confirmed = await showConfirmDialog('批量删除', `确定删除 ${ids.length} 条碎片？此操作不可撤销。`);
    if (!confirmed) return;
    for (const id of ids) {
      await chrome.runtime.sendMessage({ type: 'deleteSnippet', id });
    }
    selectedSnippetIds.clear();
    updateSnippetSelectionUI();
    showToast(`已删除 ${ids.length} 条碎片`);
    loadSnippetsView();
  }

  async function batchCopySnippets() {
    const { snippets } = await chrome.runtime.sendMessage({
      type: 'getSnippets',
      keyword: currentSnippetKeyword || undefined,
      date: currentSnippetDate || undefined,
      limit: 200
    });
    const selected = (snippets || []).filter(s => selectedSnippetIds.has(s.id));
    if (!selected.length) return;
    const text = selected.map((s, i) =>
      `【${i + 1}】${s.text}\n—— ${s.domain} ${new Date(s.timestamp).toLocaleString('zh-CN')}`
    ).join('\n\n');
    await navigator.clipboard.writeText(text);
    showToast(`已复制 ${selected.length} 条碎片`);
  }

  async function batchExportSnippets() {
    const { snippets } = await chrome.runtime.sendMessage({
      type: 'getSnippets',
      keyword: currentSnippetKeyword || undefined,
      date: currentSnippetDate || undefined,
      limit: 200
    });
    const selected = (snippets || []).filter(s => selectedSnippetIds.has(s.id));
    if (!selected.length) {
      showToast('没有选中碎片', 'error');
      return;
    }
    const headers = ['时间', '来源域名', '页面标题', '内容', '关键词', '分类', '原文链接'];
    function escapeCsvCell(str) {
      const cell = String(str || '').replace(/"/g, '""');
      return (cell.includes(',') || cell.includes('\n') || cell.includes('"')) ? `"${cell}"` : cell;
    }
    const rows = selected.map(s => {
      const d = new Date(s.timestamp);
      const ts = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
      return [ts, s.domain, s.title, s.text, (s.keywords||[]).join('; '), s.category||'其他', s.url].map(escapeCsvCell).join(',');
    });
    const csv = '\ufeff' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trace-snippets-selected-${currentSnippetDate || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已导出 ${selected.length} 条碎片`);
  }

  document.getElementById('btn-snippet-batch-delete').addEventListener('click', batchDeleteSnippets);
  document.getElementById('btn-snippet-batch-copy').addEventListener('click', batchCopySnippets);
  document.getElementById('btn-snippet-batch-export').addEventListener('click', batchExportSnippets);

  // ==================== AI 配置 ====================
  async function fetchModels(apiKey, baseUrl) {
    const url = (baseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1') + '/models';
    const resp = await fetch(url, {
      headers: { 'Authorization': `Bearer ${apiKey}` }
    });
    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`HTTP ${resp.status}: ${text}`);
    }
    const data = await resp.json();
    return (data.data || []).map(m => m.id).filter(id => id);
  }

  async function renderModelOptions(apiKey, baseUrl, savedModel) {
    const select = document.getElementById('ai-config-model');
    const triggerText = document.getElementById('ai-config-model-text');
    const dropdown = document.getElementById('ai-config-model-dropdown');
    const trigger = document.getElementById('ai-config-model-trigger');
    const providerSelect = document.getElementById('ai-config-provider');
    const provider = providerSelect?.value || 'dashscope';

    select.innerHTML = '';
    if (dropdown) dropdown.innerHTML = '';
    if (dropdown) dropdown.style.display = 'none';
    if (trigger) trigger.classList.remove('active');

    if (!apiKey && provider !== 'ollama') {
      select.innerHTML = '<option value="">请先配置 API Key 并获取模型列表</option>';
      if (triggerText) triggerText.textContent = '请先配置 API Key 并获取模型列表';
      return;
    }

    // 显示加载 spinner
    if (triggerText) triggerText.innerHTML = '<span class="ai-model-spinner"></span>正在获取模型列表...';

    try {
      // 优先使用缓存
      let models = null;
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'getCachedModels', provider });
        models = resp?.models;
      } catch (e) { /* 忽略缓存读取错误 */ }

      if (!models) {
        // 缓存未命中，发起网络请求
        models = await fetchModels(apiKey, baseUrl);
        // 写入缓存
        if (models && models.length > 0) {
          chrome.runtime.sendMessage({ type: 'setCachedModels', provider, models }).catch(() => {});
        }
      }
      if (!models || models.length === 0) {
        select.innerHTML = '<option value="">未获取到模型列表</option>';
        if (triggerText) triggerText.textContent = '未获取到模型列表';
        return;
      }

      let selectedText = models[0];

      models.forEach(id => {
        // 同步隐藏 select
        const option = document.createElement('option');
        option.value = id;
        option.textContent = id;
        if (id === savedModel) {
          option.selected = true;
          selectedText = id;
        }
        select.appendChild(option);

        // 自定义下拉选项
        if (dropdown) {
          const div = document.createElement('div');
          div.className = 'custom-select-option' + (id === savedModel ? ' selected' : '');
          div.textContent = id;
          div.dataset.value = id;
          div.addEventListener('click', () => {
            select.value = id;
            if (triggerText) triggerText.textContent = id;
            dropdown.querySelectorAll('.custom-select-option').forEach(opt => opt.classList.remove('selected'));
            div.classList.add('selected');
            dropdown.style.display = 'none';
            if (trigger) trigger.classList.remove('active');
          });
          dropdown.appendChild(div);
        }
      });

      if (triggerText) triggerText.textContent = selectedText;
    } catch (err) {
      console.error('[Trace Dashboard] fetchModels error:', err);
      select.innerHTML = '<option value="">获取模型列表失败，请检查 API Key 和 Base URL</option>';
      if (triggerText) triggerText.textContent = '获取模型列表失败，请检查 API Key 和 Base URL';
    }
  }

  const AI_PROVIDERS = [
    { id: 'dashscope', name: '阿里云百炼', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-turbo', 'qwen-plus', 'qwen-max'] },
    { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4', 'gpt-3.5-turbo'] },
    { id: 'zhipu', name: '智谱 AI', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4', 'glm-4-flash', 'glm-4v'] },
    { id: 'baidu', name: '百度千帆', baseUrl: 'https://qianfan.baidubce.com/v2', models: ['ernie-4.0-turbo-8k', 'ernie-speed-128k'] },
    { id: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', models: ['deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-72B-Instruct'] },
    { id: 'ollama', name: 'Ollama 本地模型', baseUrl: 'http://localhost:11434/v1', models: ['llama3', 'qwen2', 'mistral', 'phi3'] },
    { id: 'custom', name: '自定义接口', baseUrl: '', models: [] }
  ];

  async function loadAiConfigView() {
    try {
      const [{ value: aiKey }, { value: aiModel }, { value: aiBaseUrl }, { value: aiProvider }] = await Promise.all([
        chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiApiKey' }),
        chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiModel' }),
        chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiBaseUrl' }),
        chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiProvider' })
      ]);
      document.getElementById('ai-config-key').value = aiKey || '';
      document.getElementById('ai-config-baseurl').value = aiBaseUrl || '';

      // 设置服务提供商
      const providerSelect = document.getElementById('ai-config-provider');
      if (providerSelect) {
        if (aiProvider && AI_PROVIDERS.some(p => p.id === aiProvider)) {
          providerSelect.value = aiProvider;
        } else if (aiBaseUrl) {
          const matched = AI_PROVIDERS.find(p => p.baseUrl && aiBaseUrl.startsWith(p.baseUrl));
          if (matched) providerSelect.value = matched.id;
        }
      }

      // 更新 AI 状态徽章
      const statusBadge = document.getElementById('ai-status-badge');
      if (statusBadge) {
        const isLocal = providerSelect && providerSelect.value === 'ollama';
        if ((aiKey || isLocal) && aiModel) {
          statusBadge.textContent = '已配置';
          statusBadge.className = 'ai-status-badge configured';
        } else if (aiKey || isLocal) {
          statusBadge.textContent = '待选择模型';
          statusBadge.className = 'ai-status-badge pending';
        } else {
          statusBadge.textContent = '未配置';
          statusBadge.className = 'ai-status-badge';
        }
      }

      // 动态获取模型列表并渲染下拉框
      await renderModelOptions(aiKey, aiBaseUrl, aiModel);
    } catch (err) {
      console.error('[Trace Dashboard] loadAiConfigView error:', err);
    }
  }

  // ==================== AI 能力卡片点击导航 ====================
  (function initAiCapCards() {
    const viewMap = {
      daily: 'overview',
      weekly: 'overview',
      snippets: 'snippets',
      categorize: 'sites',
      insight: 'graph'
    };
    document.querySelectorAll('.ai-cap-card[data-cap]').forEach(card => {
      card.addEventListener('click', () => {
        const cap = card.dataset.cap;
        const view = viewMap[cap];
        if (view) {
          switchView(view);
          // daily/weekly 需要额外切换日/周视图
          if (cap === 'weekly') {
            const weekTab = document.querySelector('.time-tabs .tab[data-range="week"]');
            if (weekTab) weekTab.click();
          } else if (cap === 'daily') {
            const todayTab = document.querySelector('.time-tabs .tab[data-range="today"]');
            if (todayTab) todayTab.click();
          }
        }
      });
    });
  })();

  async function saveAiConfig() {
    const key = document.getElementById('ai-config-key').value.trim();
    const model = document.getElementById('ai-config-model').value;
    const baseUrl = document.getElementById('ai-config-baseurl').value.trim();
    const provider = document.getElementById('ai-config-provider').value;

    await chrome.runtime.sendMessage({ type: 'setSetting', key: 'aiApiKey', value: key });
    await chrome.runtime.sendMessage({ type: 'setSetting', key: 'aiModel', value: model });
    await chrome.runtime.sendMessage({ type: 'setSetting', key: 'aiBaseUrl', value: baseUrl });
    await chrome.runtime.sendMessage({ type: 'setSetting', key: 'aiProvider', value: provider });
    showToast('AI 配置已保存');

    // 保存后刷新模型列表
    await renderModelOptions(key, baseUrl, model);
  }

  async function testAiConnection() {
    const key = document.getElementById('ai-config-key').value.trim();
    const model = document.getElementById('ai-config-model').value;
    const baseUrl = document.getElementById('ai-config-baseurl').value.trim() || 'https://dashscope.aliyuncs.com/compatible-mode/v1';
    const provider = document.getElementById('ai-config-provider').value;

    if (!key && provider !== 'ollama') {
      showToast('请先填写 API Key', 'error');
      return;
    }
    if (!model) {
      showToast('请先选择模型', 'error');
      return;
    }

    showToast('正在测试连接...', 'info');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (key) headers['Authorization'] = `Bearer ${key}`;
      const resp = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: model,
          messages: [{ role: 'user', content: '你好，请回复"连接成功"' }],
          max_tokens: 20
        })
      });
      if (!resp.ok) {
        const err = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${err}`);
      }
      const data = await resp.json();
      const reply = data.choices?.[0]?.message?.content || '无回复';
      showToast(`连接成功: ${reply.slice(0, 30)}`, 'success');
    } catch (err) {
      showToast(`连接失败：${err.message}`, 'error');
    }
  }

  document.getElementById('btn-ai-save').addEventListener('click', saveAiConfig);
  document.getElementById('btn-ai-test').addEventListener('click', testAiConnection);

  // 服务提供商切换
  const providerSelect = document.getElementById('ai-config-provider');
  if (providerSelect) {
    providerSelect.addEventListener('change', () => {
      const providerId = providerSelect.value;
      const provider = AI_PROVIDERS.find(p => p.id === providerId);
      if (provider && provider.baseUrl) {
        document.getElementById('ai-config-baseurl').value = provider.baseUrl;
      }
      // 若已有 API Key 或本地模型，自动刷新模型列表
      const key = document.getElementById('ai-config-key').value.trim();
      const baseUrl = document.getElementById('ai-config-baseurl').value.trim();
      const currentModel = document.getElementById('ai-config-model').value;
      if (key || providerId === 'ollama') {
        renderModelOptions(key, baseUrl, currentModel);
      }
    });
  }

  // 自定义下拉框交互
  const modelTrigger = document.getElementById('ai-config-model-trigger');
  const modelDropdown = document.getElementById('ai-config-model-dropdown');
  const modelWrapper = document.getElementById('ai-config-model-wrapper');

  if (modelTrigger && modelDropdown) {
    modelTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = modelDropdown.style.display === 'block';
      modelDropdown.style.display = isOpen ? 'none' : 'block';
      modelTrigger.classList.toggle('active', !isOpen);
    });
  }

  // ==================== AI 配置表单即时验证 ====================
  (function initAiConfigValidation() {
    const keyInput = document.getElementById('ai-config-key');
    const baseUrlInput = document.getElementById('ai-config-baseurl');
    const providerSelect = document.getElementById('ai-config-provider');

    // API Key 格式提示
    if (keyInput) {
      const keyHint = keyInput.parentElement?.querySelector('.ai-config-field-hint');
      keyInput.addEventListener('input', () => {
        if (!keyHint) return;
        const val = keyInput.value.trim();
        const provider = providerSelect?.value || '';
        if (provider === 'ollama') {
          keyHint.textContent = '本地模型无需填写 API Key';
          keyHint.className = 'ai-config-field-hint';
          return;
        }
        if (!val) {
          keyHint.textContent = '本地模型（如 Ollama）通常无需填写 API Key，可留空';
          keyHint.className = 'ai-config-field-hint';
        } else if (val.length > 0 && val.length < 10) {
          keyHint.textContent = 'API Key 似乎太短，请检查';
          keyHint.className = 'ai-config-field-hint warning';
        } else {
          keyHint.textContent = '';
          keyHint.className = 'ai-config-field-hint';
        }
      });
    }

    // Base URL 格式校验
    if (baseUrlInput) {
      const urlHint = baseUrlInput.parentElement?.querySelector('.ai-config-field-hint');
      const defaultHint = urlHint?.textContent || '';
      baseUrlInput.addEventListener('input', () => {
        if (!urlHint) return;
        const val = baseUrlInput.value.trim();
        if (!val) {
          urlHint.textContent = defaultHint;
          urlHint.className = 'ai-config-field-hint';
          return;
        }
        try {
          new URL(val);
          urlHint.textContent = 'URL 格式正确';
          urlHint.className = 'ai-config-field-hint success';
          setTimeout(() => {
            if (urlHint.textContent === 'URL 格式正确') {
              urlHint.textContent = defaultHint;
              urlHint.className = 'ai-config-field-hint';
            }
          }, 2000);
        } catch {
          urlHint.textContent = 'URL 格式不正确，请输入完整地址（含 https://）';
          urlHint.className = 'ai-config-field-hint error';
        }
      });
    }
  })();

  // ==================== AI 功能开关 ====================
  const AI_FEATURE_KEYS = ['daily', 'weekly', 'snippets', 'categorize', 'insight', 'qa'];

  async function loadAiFeatureToggles() {
    const toggles = {};
    for (const key of AI_FEATURE_KEYS) {
      const resp = await chrome.runtime.sendMessage({ type: 'getSetting', key: `ai_feature_${key}` });
      toggles[key] = resp?.value !== false; // 默认 true
      const cb = document.getElementById(`ai-toggle-${key}`);
      if (cb) cb.checked = toggles[key];
    }
    return toggles;
  }

  async function saveAiFeatureToggle(key, enabled) {
    await chrome.runtime.sendMessage({ type: 'setSetting', key: `ai_feature_${key}`, value: enabled });
    applyAiFeatureToggles();
  }

  async function applyAiFeatureToggles() {
    const toggles = await loadAiFeatureToggles();
    // 根据 toggle 状态显示/隐藏对应 AI 按钮
    const btnMap = {
      daily: '.btn-ai-daily',
      weekly: '.btn-ai-weekly',
      snippets: '#btn-ai-snippets',
      categorize: '#btn-ai-categorize',
      insight: '.btn-ai-insight',
      qa: '#ai-nav-group'
    };
    for (const [key, selector] of Object.entries(btnMap)) {
      const btn = document.querySelector(selector);
      if (btn) {
        btn.classList.toggle('hidden', !toggles[key]);
      }
    }
  }

  // 绑定 toggle 事件
  AI_FEATURE_KEYS.forEach(key => {
    const cb = document.getElementById(`ai-toggle-${key}`);
    if (cb) {
      cb.addEventListener('change', () => {
        saveAiFeatureToggle(key, cb.checked);
        showToast(`${cb.checked ? '已启用' : '已关闭'}：${{
          daily: 'AI 日报', weekly: 'AI 周报', snippets: '灵感碎片 AI 汇总',
          categorize: 'AI 智能分类', insight: 'AI 图谱洞察', qa: 'AI 知识问答'
        }[key]}`, 'info');
      });
    }
  });

  // 页面加载时初始化 toggle 状态
  loadAiFeatureToggles().then(() => applyAiFeatureToggles());

  document.addEventListener('click', (e) => {
    if (modelWrapper && !modelWrapper.contains(e.target)) {
      if (modelDropdown) modelDropdown.style.display = 'none';
      if (modelTrigger) modelTrigger.classList.remove('active');
    }
  });

  // ==================== AI 通用调用（流式） ====================
  let aiAbortController = null;

  async function* callAIStream(messages, options = {}) {
    const [{ value: aiKey }, { value: aiModel }, { value: aiBaseUrl }] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiApiKey' }),
      chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiModel' }),
      chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiBaseUrl' })
    ]);

    const isLocal = /localhost|127\.0\.0\.1/.test(aiBaseUrl || '');
    if (!aiKey && !isLocal) {
      throw new Error('未配置 API Key，请先在「AI 助手」页面配置');
    }

    const model = aiModel || 'qwen-turbo';
    const baseUrl = (aiBaseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/$/, '');

    const headers = { 'Content-Type': 'application/json' };
    if (aiKey) headers['Authorization'] = `Bearer ${aiKey}`;

    aiAbortController = new AbortController();
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model,
        messages: messages,
        stream: true,
        max_tokens: options.maxTokens || 2048,
        temperature: options.temperature ?? 0.7
      }),
      signal: aiAbortController.signal
    });

    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`API 错误 (${resp.status}): ${text}`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let receivedAnyToken = false;
    let nonDataBuffer = '';
    let stallTimer = null;
    let stallTriggered = false;

    // 30 秒内未收到任何 token 视为接口异常，主动取消
    const resetStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        stallTriggered = true;
        try { reader.cancel('stall-timeout').catch(() => {}); } catch (e) {}
      }, 30000);
    };
    resetStallTimer();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed === 'data: [DONE]') continue;
          if (trimmed.startsWith('data: ')) {
            try {
              const json = JSON.parse(trimmed.slice(6));
              if (json.error) throw new Error(`API 错误: ${json.error.message || JSON.stringify(json.error)}`);
              const delta = json.choices?.[0]?.delta?.content;
              if (delta) {
                receivedAnyToken = true;
                resetStallTimer();
                yield delta;
              }
            } catch (e) {
              // 显式 API 错误向上抛
              if (e && e.message && e.message.startsWith('API 错误')) throw e;
              // 其余解析错误忽略（兼容部分接口的注释/心跳行）
            }
          } else {
            // 非 SSE 行：累积，流结束后尝试作为整体 JSON 错误体解析
            nonDataBuffer += trimmed;
          }
        }
      }

      // 流结束但从未收到 token：可能是非标准 SSE 的错误响应
      if (stallTriggered) {
        throw new Error('AI 响应超时（30 秒内未返回任何内容），请检查网络或接口配置');
      }
      if (!receivedAnyToken && nonDataBuffer.trim()) {
        try {
          const json = JSON.parse(nonDataBuffer.trim());
          if (json.error) throw new Error(`API 错误: ${json.error.message || JSON.stringify(json.error)}`);
          throw new Error(`未收到有效回复: ${nonDataBuffer.slice(0, 200)}`);
        } catch (e) {
          if (e && e.message && e.message.startsWith('API 错误')) throw e;
          throw new Error(`未收到有效回复（接口可能未返回标准 SSE 流）: ${nonDataBuffer.slice(0, 200)}`);
        }
      }
    } finally {
      if (stallTimer) clearTimeout(stallTimer);
    }
  }

  // ==================== AI 通用调用（非流式） ====================
  async function callAIOnce(messages, options = {}) {
    const [{ value: aiKey }, { value: aiModel }, { value: aiBaseUrl }] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiApiKey' }),
      chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiModel' }),
      chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiBaseUrl' })
    ]);

    const isLocal = /localhost|127\.0\.0\.1/.test(aiBaseUrl || '');
    if (!aiKey && !isLocal) {
      throw new Error('未配置 API Key，请先在「AI 助手」页面配置');
    }

    const model = aiModel || 'qwen-turbo';
    const baseUrl = (aiBaseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/$/, '');

    const headers = { 'Content-Type': 'application/json' };
    if (aiKey) headers['Authorization'] = `Bearer ${aiKey}`;

    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model,
        messages: messages,
        stream: false,
        max_tokens: options.maxTokens || 2048,
        temperature: options.temperature ?? 0.7
      })
    });

    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`API 错误 (${resp.status}): ${text}`);
    }

    const data = await resp.json();
    return data.choices?.[0]?.message?.content || '';
  }

  // ==================== AI 结果弹窗 ====================
  let aiResultRawText = '';

  function openAiModal(title, regenerateCallback = null) {
    aiResultRawText = '';
    aiRegenerateCallback = regenerateCallback;
    document.getElementById('ai-result-title').textContent = title;
    const el = document.getElementById('ai-result-content');
    el.textContent = '';
    el.classList.remove('markdown-body');
    el.classList.add('streaming');
    document.getElementById('ai-result-status').textContent = '生成中...';
    // 显示进度条和取消按钮
    document.getElementById('ai-progress-bar').classList.remove('hidden');
    document.getElementById('ai-progress-fill').classList.remove('done');
    document.getElementById('ai-result-cancel').classList.remove('hidden');
    // 隐藏完成后按钮
    document.getElementById('ai-result-copy-md').classList.add('hidden');
    document.getElementById('ai-result-regenerate').classList.add('hidden');
    document.getElementById('ai-result-modal').classList.remove('hidden');
  }

  function closeAiModal() {
    // 如果正在生成，中止请求
    if (aiAbortController) {
      aiAbortController.abort();
      aiAbortController = null;
    }
    document.getElementById('ai-result-modal').classList.add('hidden');
    document.getElementById('ai-progress-bar').classList.add('hidden');
    document.getElementById('ai-result-cancel').classList.add('hidden');
  }

  function appendAiResult(text) {
    aiResultRawText += text;
    const el = document.getElementById('ai-result-content');
    el.textContent = aiResultRawText;
    el.scrollTop = el.scrollHeight;
  }

  function finishAiResult() {
    const el = document.getElementById('ai-result-content');
    document.getElementById('ai-result-status').textContent = '';
    document.getElementById('ai-progress-bar').classList.add('hidden');
    document.getElementById('ai-result-cancel').classList.add('hidden');
    document.getElementById('ai-result-copy-md').classList.remove('hidden');
    if (aiRegenerateCallback) {
      document.getElementById('ai-result-regenerate').classList.remove('hidden');
    }
    aiAbortController = null;
    // 平滑过渡到 Markdown
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s';
    setTimeout(() => {
      el.classList.remove('streaming');
      el.classList.add('markdown-body');
      if (typeof marked !== 'undefined' && aiResultRawText) {
        const rawHtml = marked.parse(aiResultRawText);
        // 防御 XSS：AI 输出不可信，统一用 DOMPurify 清洗后再注入
        const safeHtml = (typeof DOMPurify !== 'undefined')
          ? DOMPurify.sanitize(rawHtml, { USE_PROFILES: { html: true } })
          : rawHtml;
        el.innerHTML = safeHtml;
      }
      el.style.opacity = '1';
    }, 200);
    // 重置进度条
    const fill = document.getElementById('ai-progress-fill');
    if (fill) {
      fill.classList.add('done');
    }
  }

  let aiRegenerateCallback = null;

  // 复制 Markdown 源码
  document.getElementById('ai-result-copy-md').addEventListener('click', () => {
    navigator.clipboard.writeText(aiResultRawText).then(() => showToast('已复制 Markdown 源码'));
  });

  // 重新生成
  document.getElementById('ai-result-regenerate').addEventListener('click', () => {
    if (aiRegenerateCallback) {
      closeAiModal();
      setTimeout(() => aiRegenerateCallback(), 200);
    }
  });

  /** AI 生成出错时的统一处理（含 AbortError 处理） */
  function handleAiError(err, errorLabel = '出错') {
    if (err.name === 'AbortError') {
      document.getElementById('ai-result-status').textContent = '已取消';
      document.getElementById('ai-progress-bar')?.classList.add('hidden');
      document.getElementById('ai-result-cancel')?.classList.add('hidden');
      return;
    }
    document.getElementById('ai-result-status').textContent = errorLabel;
    document.getElementById('ai-progress-bar')?.classList.add('hidden');
    document.getElementById('ai-result-cancel')?.classList.add('hidden');
    appendAiResult(`\n\n[错误] ${err.message}`);
    showToast(err.message, 'error');
  }

  document.getElementById('ai-result-close').addEventListener('click', closeAiModal);
  document.getElementById('ai-result-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('ai-result-modal')) closeAiModal();
  });
  // v1.4.0 取消生成
  document.getElementById('ai-result-cancel').addEventListener('click', () => {
    if (aiAbortController) {
      aiAbortController.abort();
      aiAbortController = null;
      document.getElementById('ai-result-cancel').classList.add('hidden');
      document.getElementById('ai-progress-bar').classList.add('hidden');
      document.getElementById('ai-result-status').textContent = '已取消';
      showToast('已取消生成', 'info');
    }
  });

  // ==================== AI 日报 ====================
  async function generateDayAISummary() {
    const dateStr = formatDate(currentDate);
    const prevDateStr = formatDate(addDays(new Date(dateStr), -1));
    const [{ stats }, { sessions }, prevRes] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: dateStr }),
      chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr, limit: 200 }),
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: prevDateStr })
    ]);

    if (!stats || stats.totalDuration === 0) {
      showToast('当日无数据，无法生成日报', 'error');
      return;
    }

    const catBreakdown = Object.entries(stats.categoryBreakdown || {})
      .sort((a, b) => b[1] - a[1])
      .map(([cat, ms]) => `${cat}: ${formatDuration(ms)}`)
      .join('\n');

    const topDomains = (stats.topDomains || []).slice(0, 8)
      .map(d => `- ${d.domain} (${formatDuration(d.duration)}, ${d.category || '其他'})`)
      .join('\n');

    const hourly = (stats.hourlyDistribution || [])
      .map((s, h) => `${h}:00-${h + 1}:00: ${Math.round(s / 60)}分钟`)
      .filter(s => !s.endsWith('0分钟'));

    const readingSummary = await chrome.runtime.sendMessage({ type: 'getReadingSummary', date: dateStr });

    // PVS Top 5 高价值页面
    const topPages = (typeof TraceScoring !== 'undefined' && TraceScoring.aggregateAndScore)
      ? TraceScoring.aggregateAndScore(sessions).slice(0, 5)
          .map((p, i) => `${i + 1}. ${p.title || p.url} [${p.category || '其他'}] PVS:${p.pvs} 深度:${p.maxScrollDepth}% 时长:${formatDuration(p.totalDuration)} 访问${p.visitCount}次`)
          .join('\n')
      : '（无数据）';

    // 周期对比（与昨日）
    const prevStats = prevRes?.stats || {};
    const vsYesterday = prevStats.totalDuration
      ? `昨日总时长：${formatDuration(prevStats.totalDuration)}（${stats.totalDuration > prevStats.totalDuration ? '↑' : '↓'} ${Math.abs(Math.round((stats.totalDuration - prevStats.totalDuration) / 60000))}分钟），昨日网站数：${prevStats.domainCount || 0}，昨日页面数：${prevStats.pageCount || 0}`
      : '昨日无数据';

    // 浏览时序（今日前 6 个会话）
    const sessionTimeline = (sessions || []).slice(0, 6)
      .map(s => {
        const t = new Date(s.startTime);
        const hh = String(t.getHours()).padStart(2, '0');
        const mm = String(t.getMinutes()).padStart(2, '0');
        return `${hh}:${mm} ${s.domain || ''} [${s.category || '其他'}] ${formatDuration(s.duration)}`;
      })
      .join('\n');

    const prompt = `请根据以下浏览数据，生成一段亲切、有洞察的「浏览时光日报」。请用中文，语气像一位了解用户的朋友。可以包含：整体评价、时间分布特点、关注领域分析、专注度点评、高价值页面点评、与昨日的对比、一条轻量建议。请使用 Markdown 格式返回，适当使用标题、列表等排版。

日期：${dateStr}
总浏览时长：${formatDuration(stats.totalDuration)}
访问网站数：${stats.domainCount || 0}
浏览页面数：${stats.pageCount || 0}

分类分布：
${catBreakdown}

主要访问网站：
${topDomains}

活跃时段（有数据的小时）：
${hourly.join('\n')}

阅读质量：平均阅读深度 ${readingSummary.avgScrollDepth || 0}%，注意力纯度 ${readingSummary.avgPurity || 0}%，深度阅读 ${readingSummary.deepReadCount || 0} 次

高价值页面 Top 5（按 PVS 评分排序，PVS 越高说明阅读越深入）：
${topPages}

周期对比：
${vsYesterday}

浏览时序（今日前 6 个会话）：
${sessionTimeline}
`;

    openAiModal(`✨ AI 日报 · ${dateStr}`);
    let fullText = '';
    try {
      const messages = [
          { role: 'system', content: '你是一位个人数字健康教练，擅长从浏览数据中发现行为模式、知识价值和优化空间。请基于数据给出具体、可执行的洞察，避免空泛建议。' },
          { role: 'user', content: prompt }
        ];
      for await (const chunk of callAIStream(messages)) {
        fullText += chunk;
        appendAiResult(chunk);
      }
      finishAiResult();
    } catch (err) {
      handleAiError(err);
    }
  }

  // 概览页 AI 按钮：根据当前标签决定调用日报或周报
  document.getElementById('btn-ai-overview').addEventListener('click', () => {
    if (currentTab === 'week' || currentTab === 'lastweek') {
      generateWeekAISummary();
    } else {
      generateDayAISummary();
    }
  });

  // ==================== AI 周报 ====================
  async function generateWeekAISummary() {
    const end = new Date(weekEndDate);
    const start = addDays(end, -6);
    const dates = [];
    for (let i = 0; i < 7; i++) dates.push(formatDate(addDays(start, i)));

    const statsList = await Promise.all(dates.map(d =>
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: d }).then(r => r.stats)
    ));

    const hasData = statsList.some(s => s && s.totalDuration > 0);
    if (!hasData) {
      showToast('本周无数据，无法生成周报', 'error');
      return;
    }

    let totalDuration = 0;
    const allCats = {};
    const allDomains = {};
    const dailyLines = [];

    statsList.forEach((stats, idx) => {
      const d = dates[idx];
      if (!stats || stats.totalDuration === 0) {
        dailyLines.push(`${d}: 无记录`);
        return;
      }
      totalDuration += stats.totalDuration;
      dailyLines.push(`${d}: ${formatDuration(stats.totalDuration)}, ${stats.domainCount || 0}个网站`);
      Object.entries(stats.categoryBreakdown || {}).forEach(([cat, ms]) => {
        allCats[cat] = (allCats[cat] || 0) + ms;
      });
      (stats.topDomains || []).forEach(d => {
        allDomains[d.domain] = (allDomains[d.domain] || 0) + d.duration;
      });
    });

    const catBreakdown = Object.entries(allCats)
      .sort((a, b) => b[1] - a[1])
      .map(([cat, ms]) => `${cat}: ${formatDuration(ms)}`)
      .join('\n');

    const topDomains = Object.entries(allDomains)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([domain, duration]) => `- ${domain}: ${formatDuration(duration)}`)
      .join('\n');

    // 本周阅读质量汇总
    const weekReadingResults = await Promise.all(dates.map(d =>
      chrome.runtime.sendMessage({ type: 'getReadingSummary', date: d })
    ));
    const validWeekReading = weekReadingResults.filter(r => r && r.avgScrollDepth !== undefined);
    const weekAvgDepth = validWeekReading.length
      ? Math.round(validWeekReading.reduce((s, r) => s + r.avgScrollDepth, 0) / validWeekReading.length)
      : 0;
    const weekAvgPurity = validWeekReading.length
      ? Math.round(validWeekReading.reduce((s, r) => s + r.avgPurity, 0) / validWeekReading.length)
      : 0;
    const weekDeepCount = validWeekReading.reduce((s, r) => s + (r.deepReadCount || 0), 0);
    const readingQualityLine = `平均阅读深度 ${weekAvgDepth}%，注意力纯度 ${weekAvgPurity}%，深度阅读 ${weekDeepCount} 次`;

    // 上周对比
    const prevWeekStart = addDays(start, -7);
    const prevWeekDates = [];
    for (let i = 0; i < 7; i++) prevWeekDates.push(formatDate(addDays(prevWeekStart, i)));
    const prevWeekStats = await Promise.all(prevWeekDates.map(d =>
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: d }).then(r => r.stats)
    ));
    const prevWeekTotal = prevWeekStats.reduce((s, st) => s + (st?.totalDuration || 0), 0);
    const vsLastWeek = prevWeekTotal
      ? `上周总时长：${formatDuration(prevWeekTotal)}（${totalDuration > prevWeekTotal ? '↑' : '↓'} ${Math.abs(Math.round((totalDuration - prevWeekTotal) / 60000))}分钟）`
      : '上周无数据';

    const prompt = `请根据以下一周的浏览数据，生成一段有洞察的「浏览时光周报」。请用中文，像一位关心用户数字健康的朋友。包含：本周整体画像、时间趋势点评、关注领域变化、网站使用分析、阅读质量点评、与上周的对比、对下周的轻量建议。请使用 Markdown 格式返回，适当使用标题、列表等排版。

周期：${dates[0]} ~ ${dates[6]}
周总时长：${formatDuration(totalDuration)}

每日概况：
${dailyLines.join('\n')}

分类汇总：
${catBreakdown}

主要访问网站：
${topDomains}

阅读质量：${readingQualityLine}

周期对比：
${vsLastWeek}
`;

    openAiModal(`✨ AI 周报 · ${dates[0]} ~ ${dates[6]}`);
    try {
      const messages = [
          { role: 'system', content: '你是一位个人数字健康教练，擅长从一周浏览数据中发现行为趋势、知识积累和效率变化。请基于数据给出具体、可执行的洞察，避免空泛建议。' },
          { role: 'user', content: prompt }
        ];
      for await (const chunk of callAIStream(messages)) {
        appendAiResult(chunk);
      }
      finishAiResult();
    } catch (err) {
      handleAiError(err);
    }
  }

  // ==================== 灵感碎片 AI 汇总 ====================
  async function generateSnippetSummary() {
    if (selectedSnippetIds.size === 0) {
      showToast('请先选择至少一条灵感碎片', 'error');
      return;
    }

    const { snippets } = await chrome.runtime.sendMessage({
      type: 'getSnippets',
      keyword: currentSnippetKeyword || undefined,
      date: currentSnippetDate || undefined,
      limit: 200
    });

    const selected = (snippets || []).filter(s => selectedSnippetIds.has(s.id));
    if (selected.length === 0) {
      showToast('选中的碎片已不可用', 'error');
      return;
    }

    const fragments = selected.map((s, i) => {
      return `【碎片${i + 1}】
来源：${s.domain} · ${s.title || ''}
时间：${new Date(s.timestamp).toLocaleString('zh-CN')}
内容：${s.text}
关键词：${(s.keywords || []).join(', ') || '无'}
`;
    }).join('\n---\n');

    const prompt = `请对以下 ${selected.length} 条灵感碎片进行深度汇总，生成一份「精要信息」。要求：
1. 提炼核心观点和关键洞察
2. 找出碎片之间的关联和主题聚类
3. 总结可执行的行动建议（actionable insights）
4. 语言简洁、结构化，使用 Markdown 格式

${fragments}
`;

    openAiModal(`✨ 灵感碎片汇总 · ${selected.length} 条`);
    try {
      for await (const chunk of callAIStream([{ role: 'user', content: prompt }])) {
        appendAiResult(chunk);
      }
      finishAiResult();
    } catch (err) {
      handleAiError(err);
    }
  }

  document.getElementById('btn-ai-snippets').addEventListener('click', generateSnippetSummary);

  // AI 知识图谱按钮事件
  document.getElementById('btn-ai-insight')?.addEventListener('click', generateGraphInsight);
  document.getElementById('btn-node-ai-insight')?.addEventListener('click', (e) => {
    e.stopPropagation();
    generateNodeAIInsight();
  });

  // 阻止抽屉内部交互事件冒泡到 graph-container，避免 Cytoscape 误触发 tap/zoom
  const drawer = document.getElementById('graph-detail-card');
  ['click', 'mousedown', 'pointerdown'].forEach(evt => {
    drawer?.addEventListener(evt, (e) => e.stopPropagation());
  });
  // 在捕获阶段拦截滚轮事件：若目标在抽屉内则阻止传播，避免 Cytoscape 缩放
  document.getElementById('graph-container')?.addEventListener('wheel', (e) => {
    if (drawer && drawer.contains(e.target)) {
      e.stopPropagation();
    }
  }, { capture: true, passive: true });

  // v1.4.0 抽屉关闭按钮
  document.getElementById('graph-detail-close')?.addEventListener('click', () => {
    document.getElementById('graph-detail-card').classList.remove('open');
    if (cyInstance) {
      cyInstance.userZoomingEnabled(true);
      cyInstance.elements().removeClass('dimmed neighbor highlighted highlighted-edge');
    }
  });

  // ==================== v1.4.0 键盘无障碍 ====================
  document.addEventListener('keydown', (e) => {
    // Esc 关闭所有弹窗
    if (e.key === 'Escape') {
      const modals = [
        { id: 'ai-result-modal', closeFn: typeof closeAiModal === 'function' ? closeAiModal : null },
        { id: 'timeline-modal', closeFn: typeof closeTimelineModal === 'function' ? closeTimelineModal : null },
        { id: 'domain-modal-overlay', closeFn: typeof closeDomainModal === 'function' ? closeDomainModal : null },
        { id: 'confirm-modal', closeFn: null },
      ];
      for (const m of modals) {
        const el = document.getElementById(m.id);
        if (el && !el.classList.contains('hidden')) {
          if (m.closeFn) m.closeFn();
          else el.classList.add('hidden');
          break;
        }
      }
      // 关闭日历弹窗
      document.querySelectorAll('.calendar-popup:not(.hidden)').forEach(p => p.classList.add('hidden'));
    }
    // ? 显示快捷键帮助（预留）
    if (e.key === '?' && !e.target.matches('input, textarea, select')) {
      // 预留：快捷键帮助弹窗
    }
  });

  // 为所有弹窗添加 ARIA 属性
  document.querySelectorAll('.modal-overlay').forEach(modal => {
    if (!modal.getAttribute('role')) {
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
    }
  });

  // Toast 容器无障碍
  const toastContainer = document.getElementById('toast-container');
  if (toastContainer) {
    toastContainer.setAttribute('role', 'status');
    toastContainer.setAttribute('aria-live', 'polite');
  }

  // ==================== 初始化 ====================
  Promise.all([loadThemeColor(), initAIEnabled()]).then(() => {
    TraceTheme.initTheme().then(() => {
      // 更新设置页主题模式控件
      updateThemeModeControl(TraceTheme.getTheme());
    });
    loadOverviewByTab();
  });

  // ==================== 时光回溯弹窗（横向时间线） ====================

  let currentTimelineSessions = [];
  let currentTimelineDateStr = '';
  let timelineZoom = 1;          // 1 = 全天可见，>1 放大
  let timelinePan = 0;           // 0 ~ 1，可见窗口左边界在全天中的比例
  let isTimelineDragging = false;
  let timelineDragStartX = 0;
  let timelineDragStartPan = 0;

  // 悬浮按钮打开弹窗
  document.getElementById('btn-timeline-float').addEventListener('click', () => {
    timelineZoom = 1;
    timelinePan = 0;
    openTimelineModal(formatDate(currentDate));
  });

  // 关闭弹窗
  document.getElementById('timeline-modal-close').addEventListener('click', closeTimelineModal);
  document.getElementById('timeline-modal').addEventListener('click', (e) => {
    if (e.target.id === 'timeline-modal') closeTimelineModal();
  });

  // 导读折叠
  const timelineGuide = document.getElementById('timeline-guide');
  const timelineGuideToggle = document.getElementById('btn-toggle-timeline-guide');
  if (timelineGuide && timelineGuideToggle) {
    timelineGuideToggle.addEventListener('click', () => {
      timelineGuide.classList.toggle('collapsed');
    });
  }

  // 缩放按钮
  document.getElementById('timeline-zoom-in').addEventListener('click', () => {
    setTimelineZoom(timelineZoom * 1.5);
  });
  document.getElementById('timeline-zoom-out').addEventListener('click', () => {
    setTimelineZoom(timelineZoom / 1.5);
  });
  document.getElementById('timeline-zoom-reset').addEventListener('click', () => {
    setTimelineZoom(1);
    timelinePan = 0;
    renderTimelineView();
  });

  function setTimelineZoom(z) {
    timelineZoom = Math.max(1, Math.min(24, z));
    const maxPan = Math.max(0, 1 - 1 / timelineZoom);
    timelinePan = Math.max(0, Math.min(maxPan, timelinePan));
    document.getElementById('timeline-zoom-label').textContent = timelineZoom.toFixed(1) + 'x';
    renderTimelineView();
  }

  function openTimelineModal(dateStr) {
    currentTimelineDateStr = dateStr;
    document.getElementById('timeline-modal-date').textContent = dateStr === formatDate(new Date()) ? '今日' : dateStr;
    document.getElementById('timeline-modal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    document.getElementById('timeline-zoom-label').textContent = timelineZoom.toFixed(1) + 'x';
    document.getElementById('timeline-h-detail').classList.add('hidden');
    renderHorizontalTimeline(dateStr);
  }

  function closeTimelineModal() {
    document.getElementById('timeline-modal').classList.add('hidden');
    document.body.style.overflow = '';
  }

  async function renderHorizontalTimeline(dateStr) {
    const pointsContainer = document.getElementById('timeline-h-points');
    pointsContainer.innerHTML = '<span style="color:rgba(148,163,184,0.4);font-size:13px;padding-top:80px;display:block;text-align:center;">加载中...</span>';

    const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr, limit: 200 });
    const list = sessions || [];
    currentTimelineSessions = list;

    if (list.length === 0) {
      pointsContainer.innerHTML = '<span style="color:rgba(148,163,184,0.4);font-size:13px;padding-top:80px;display:block;text-align:center;">当日无浏览数据</span>';
      document.getElementById('timeline-range-hint').textContent = '全天 00:00 ~ 24:00';
      return;
    }

    list.sort((a, b) => a.startTime - b.startTime);
    renderTimelineView();
  }

  function renderTimelineView() {
    const pointsContainer = document.getElementById('timeline-h-points');
    const detailPanel = document.getElementById('timeline-h-detail');
    const track = document.getElementById('timeline-h-track');
    detailPanel.classList.add('hidden');

    const list = currentTimelineSessions;
    if (!list || list.length === 0) return;

    // 计算全天范围
    const dayStart = new Date(list[0].startTime);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setHours(24, 0, 0, 0);
    const dayMs = dayEnd - dayStart;

    // 可见窗口
    const windowSize = 1 / timelineZoom; // 全天比例
    const maxPan = Math.max(0, 1 - windowSize);
    timelinePan = Math.max(0, Math.min(maxPan, timelinePan));
    const visibleStart = timelinePan;
    const visibleEnd = timelinePan + windowSize;
    const visibleStartMs = dayStart.getTime() + visibleStart * dayMs;
    const visibleEndMs = dayStart.getTime() + visibleEnd * dayMs;

    // 更新范围提示
    const fmtTime = (ms) => {
      const totalMinutes = Math.round((ms - dayStart.getTime()) / 60000);
      const h = Math.floor(totalMinutes / 60);
      const m = totalMinutes % 60;
      return `${String(Math.min(24, h)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    };
    document.getElementById('timeline-range-hint').textContent =
      `${fmtTime(visibleStartMs)} ~ ${fmtTime(visibleEndMs)}`;

    // 过滤可见点
    const visiblePoints = list.map((s, idx) => {
      const ratio = (s.startTime - dayStart.getTime()) / dayMs;
      return { idx, session: s, ratio };
    }).filter(p => p.ratio >= visibleStart && p.ratio <= visibleEnd);

    // 密度分层：将点分配到不同层，避免水平重叠
    // 每层记录最后一个点的 ratio 位置
    const MIN_GAP = 0.018; // 最小水平间距（全天比例），约 26分钟
    const layers = []; // 每层是 { lastRatio, points: [{ idx, ratio, layerIdx }] }

    visiblePoints.forEach(p => {
      let placed = false;
      for (let li = 0; li < layers.length; li++) {
        const layer = layers[li];
        if (p.ratio - layer.lastRatio >= MIN_GAP) {
          layer.lastRatio = p.ratio;
          layer.points.push({ ...p, layerIdx: li });
          placed = true;
          break;
        }
      }
      if (!placed) {
        layers.push({ lastRatio: p.ratio, points: [{ ...p, layerIdx: layers.length }] });
      }
    });

    // 渲染时间刻度
    renderTimelineTicks(visibleStart, visibleEnd);

    // 渲染点：轨道高320px，中心线固定在200px（下半120px留作水面），点集中在上半区
    const trackHeight = track.offsetHeight || 320;
    const trackWidth = track.offsetWidth || 800;
    const centerY = 200; // 固定中心线位置，下半120px为水面
    const layerOffset = 18;
    const baseLift = 10;

    // 先计算所有点坐标（用于 SVG 河流）
    const sortedPoints = [];

    let html = '';
    layers.forEach(layer => {
      layer.points.forEach(p => {
        const s = p.session;
        const color = getCategoryColor(s.category || '其他');
        const date = new Date(s.startTime);
        const timeStr = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
        const domain = (s.domain || '未知').replace(/^www\./, '');
        const localRatio = (p.ratio - visibleStart) / windowSize;
        const leftPercent = Math.max(0, Math.min(100, localRatio * 100));
        const topPx = centerY - baseLift - p.layerIdx * layerOffset;
        const svgX = (leftPercent / 100) * trackWidth;

        sortedPoints.push({ leftPercent, topPx, svgX, layerIdx: p.layerIdx, idx: p.idx });

        html += `
          <div class="timeline-h-point" data-idx="${p.idx}" style="--point-color:${color};left:${leftPercent}%;top:${topPx}px">
            <div class="timeline-h-tooltip">${timeStr} · ${escapeHtml(domain)}</div>
            <div class="timeline-h-dot"></div>
          </div>
        `;
      });
    });

    pointsContainer.innerHTML = html;

    // 渲染 SVG 河流曲线
    renderTimelineRiverSVG(sortedPoints, trackWidth, trackHeight, centerY);

    // 绑定点击
    pointsContainer.querySelectorAll('.timeline-h-point').forEach(pt => {
      pt.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(pt.dataset.idx);
        const session = currentTimelineSessions[idx];
        if (session) showTimelineDetail(session, pt);
      });
    });
  }

  function renderTimelineRiverSVG(sortedPoints, trackWidth, trackHeight, centerY) {
    const svg = document.getElementById('timeline-h-svg');
    if (!svg || sortedPoints.length === 0) {
      if (svg) svg.innerHTML = svg.querySelector('defs') ? '' : '';
      return;
    }

    // === 密度采样法：将时间轴分槽，计算每槽密度，再平滑插值 ===
    const SAMPLES = 40;
    const slotW = trackWidth / SAMPLES;

    // 1. 按时间排序并计算每槽的原始密度（最大层数 + 1）
    sortedPoints.sort((a, b) => a.svgX - b.svgX);
    const rawDensity = new Array(SAMPLES).fill(0);
    for (const p of sortedPoints) {
      const idx = Math.min(SAMPLES - 1, Math.max(0, Math.floor(p.svgX / slotW)));
      rawDensity[idx] = Math.max(rawDensity[idx], p.layerIdx + 1);
    }

    // 2. 滑动平均平滑（窗口 5），让密度曲线更自然
    const smoothed = [];
    for (let i = 0; i < SAMPLES; i++) {
      let sum = 0, count = 0;
      for (let j = -2; j <= 2; j++) {
        const idx = i + j;
        if (idx >= 0 && idx < SAMPLES) { sum += rawDensity[idx]; count++; }
      }
      smoothed.push(count ? sum / count : 0);
    }

    // 3. 限制最大高度：顶部留 12px 边距，避免截断
    const maxDensity = Math.max(...smoothed, 1);
    const maxRiverHeight = centerY - 12; // 200 - 12 = 188px 最大高度
    const scale = maxRiverHeight / maxDensity;

    // 4. 生成采样点坐标
    const samples = [];
    for (let i = 0; i < SAMPLES; i++) {
      const x = (i + 0.5) * slotW;
      const d = smoothed[i];
      // 密度 > 0.3 才抬升，否则贴中心线
      const y = d > 0.3 ? centerY - d * scale : centerY;
      samples.push({ x, y });
    }

    // 5. 用三次贝塞尔曲线（C）生成平滑路径
    let upperPath = `M ${samples[0].x} ${samples[0].y}`;
    for (let i = 1; i < samples.length; i++) {
      const p0 = samples[i - 1];
      const p1 = samples[i];
      const dx = p1.x - p0.x;
      // 控制点保持水平切线，避免波浪溢出
      const cp1x = p0.x + dx * 0.4;
      const cp1y = p0.y;
      const cp2x = p1.x - dx * 0.4;
      const cp2y = p1.y;
      upperPath += ` C ${cp1x} ${cp1y} ${cp2x} ${cp2y} ${p1.x} ${p1.y}`;
    }

    // 6. 闭合河流填充路径
    const riverPath = `${upperPath} L ${samples[samples.length - 1].x} ${centerY} L ${samples[0].x} ${centerY} Z`;

    // 7. 渲染 SVG
    svg.setAttribute('viewBox', `0 0 ${trackWidth} ${trackHeight}`);
    const defs = svg.querySelector('defs');
    svg.innerHTML = '';
    if (defs) svg.appendChild(defs);

    const fillPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    fillPath.setAttribute('d', riverPath);
    fillPath.setAttribute('fill', 'url(#riverGrad)');
    fillPath.setAttribute('stroke', 'none');
    svg.appendChild(fillPath);

    const glowPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    glowPath.setAttribute('d', upperPath);
    glowPath.setAttribute('fill', 'none');
    glowPath.setAttribute('stroke', 'url(#lineGrad)');
    glowPath.setAttribute('stroke-width', '2');
    glowPath.setAttribute('stroke-linecap', 'round');
    glowPath.setAttribute('stroke-linejoin', 'round');
    glowPath.setAttribute('filter', 'drop-shadow(0 0 4px rgba(var(--theme-color-rgb,255,230,0),0.5))');
    svg.appendChild(glowPath);
  }

  function renderTimelineTicks(visibleStart, visibleEnd) {
    const ticksContainer = document.getElementById('timeline-h-ticks');
    const windowSize = visibleEnd - visibleStart;
    // 根据窗口大小决定刻度间隔
    let interval;
    if (windowSize >= 0.9) interval = 1 / 6;      // 4小时
    else if (windowSize >= 0.4) interval = 1 / 12; // 2小时
    else if (windowSize >= 0.2) interval = 1 / 24; // 1小时
    else interval = 1 / 48; // 30分钟

    let html = '';
    const startTick = Math.ceil(visibleStart / interval) * interval;
    for (let t = startTick; t <= visibleEnd; t += interval) {
      const localRatio = (t - visibleStart) / windowSize;
      const leftPercent = Math.max(0, Math.min(100, localRatio * 100));
      const h = Math.floor(t * 24);
      const m = Math.floor((t * 24 - h) * 60);
      const label = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      html += `
        <div class="timeline-h-tick" style="left:${leftPercent}%"></div>
        <div class="timeline-h-tick-label" style="left:${leftPercent}%">${label}</div>
      `;
    }
    ticksContainer.innerHTML = html;
  }

  function showTimelineDetail(session, pointEl) {
    document.querySelectorAll('.timeline-h-point').forEach(p => p.classList.remove('active'));
    pointEl.classList.add('active');

    const detailPanel = document.getElementById('timeline-h-detail');
    const color = getCategoryColor(session.category || '其他');
    const colorBg = color + '18';
    const date = new Date(session.startTime);
    const timeStr = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    const maxDepth = session.maxScrollDepth || 0;
    const depthColor = maxDepth >= 80 ? '#22c55e' : (maxDepth >= 30 ? '#eab308' : '#ef4444');
    const durationStr = formatDuration(session.duration || 0);
    const domain = session.domain || '未知';
    const title = session.title || domain;
    const summary = session.summary || '';
    const url = session.url || '';
    const keywords = (session.keywords || []).slice(0, 8);

    detailPanel.innerHTML = `
      <div class="timeline-detail-header">
        <span class="detail-cat" style="background:${colorBg};color:${color}">${escapeHtml(session.category || '其他')}</span>
        <span class="timeline-detail-title" title="${escapeAttr(title)}">${escapeHtml(title)}</span>
      </div>
      <div class="timeline-detail-meta">
        <span>🕐 ${timeStr}</span>
        <span>⏱ ${durationStr}</span>
        <span>🌐 ${escapeHtml(domain)}</span>
      </div>
      ${summary ? `<div class="timeline-detail-summary">${escapeHtml(summary)}</div>` : ''}
      ${url ? `<div class="timeline-detail-url"><a href="${url}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a></div>` : ''}
      ${maxDepth > 0 ? `
      <div class="timeline-detail-depth">
        <div class="timeline-detail-depth-track">
          <div class="timeline-detail-depth-fill" style="width:${maxDepth}%;background:${depthColor}"></div>
        </div>
        <span class="timeline-detail-depth-label">阅读深度 ${maxDepth}%</span>
      </div>
      ` : ''}
      ${keywords.length > 0 ? `<div class="timeline-detail-keywords">${keywords.map(k => `<span>${escapeHtml(k)}</span>`).join('')}</div>` : ''}
    `;

    detailPanel.classList.remove('hidden');
  }

  // ==================== 拖拽平移 ====================
  const trackEl = document.getElementById('timeline-h-track');

  trackEl.addEventListener('mousedown', (e) => {
    if (e.target.closest('.timeline-h-point')) return; // 点击点时不拖拽
    isTimelineDragging = true;
    timelineDragStartX = e.clientX;
    timelineDragStartPan = timelinePan;
    trackEl.classList.add('dragging');
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isTimelineDragging) return;
    const trackWidth = trackEl.offsetWidth;
    const dx = e.clientX - timelineDragStartX;
    const deltaRatio = dx / trackWidth; // 轨道宽度上的移动比例
    // 实际全天中的比例变化需要考虑 zoom
    const newPan = timelineDragStartPan - deltaRatio / timelineZoom;
    const windowSize = 1 / timelineZoom;
    const maxPan = Math.max(0, 1 - windowSize);
    timelinePan = Math.max(0, Math.min(maxPan, newPan));
    renderTimelineView();
  });

  document.addEventListener('mouseup', () => {
    if (isTimelineDragging) {
      isTimelineDragging = false;
      trackEl.classList.remove('dragging');
    }
  });

  // 滚轮缩放（以轨道中心为基准）
  trackEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.85 : 1.15;
    const oldZoom = timelineZoom;
    const newZoom = Math.max(1, Math.min(24, oldZoom * delta));
    if (newZoom === oldZoom) return;

    // 以鼠标位置为中心缩放
    const rect = trackEl.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseRatio = mouseX / rect.width; // 0~1，鼠标在轨道上的位置

    // 鼠标对应的可见窗口内比例
    const visibleWindow = 1 / oldZoom;
    const mouseVisibleRatio = timelinePan + mouseRatio * visibleWindow;

    // 新 zoom 下，保持鼠标位置对应的时间不变
    const newVisibleWindow = 1 / newZoom;
    const newPan = mouseVisibleRatio - mouseRatio * newVisibleWindow;
    const maxPan = Math.max(0, 1 - newVisibleWindow);

    timelineZoom = newZoom;
    timelinePan = Math.max(0, Math.min(maxPan, newPan));
    document.getElementById('timeline-zoom-label').textContent = timelineZoom.toFixed(1) + 'x';
    renderTimelineView();
  }, { passive: false });

  // ==================== AI 知识问答 ====================

  let qaConversationHistory = [];
  let qaCurrentController = null;
  let qaInitialized = false;
  let qaSelectedDataType = 'auto';
  let slashMenuVisible = false;
  let slashMenuIndex = -1;
  const QA_HISTORY_KEY = 'qaConversationHistory';
  const QA_DATA_TYPE_LABELS = {
    auto: { icon: '🤖', label: '自动' },
    stats: { icon: '📊', label: '统计数据' },
    pages: { icon: '📄', label: '页面排行' },
    domains: { icon: '🌐', label: '域名排行' },
    snippets: { icon: '💡', label: '灵感碎片' },
    graph: { icon: '🔗', label: '知识图谱' },
    guide: { icon: '📖', label: '使用指南' }
  };

  /** 产品使用指南文本（供 AI 回答使用相关问题） */
  const TRACE_GUIDE_TEXT = `Trace（迹溯）v1.5.0 浏览时光追踪 - 产品使用指南

【核心功能】
1. 浏览时光追踪：自动记录每个页面的访问时长、滚动深度、可见时长，计算页面价值评分（PVS）
2. 日视图：按天展示浏览时长、分类分布、Top 域名、活跃时段、24小时分类曲线图
3. 周视图：按周聚合统计，周趋势对比柱状图、活跃热力图、分类时长条形图，支持周对比和趋势分析
4. 域名详情：点击任意域名弹出面板，展示累计时长、访问次数、平均停留、阅读深度、注意力纯度、深度阅读次数等 6 项核心指标
5. 页面价值排行：基于 PVS 算法（时长×深度交互项）排序，区分深读(80+)/认真(60+)/一般(40+)/浅览(0-39)四个等级
6. 时光回溯：全天浏览时光绘制为可交互时间轴，滚轮缩放/拖拽平移，点击会话圆点查看详情
7. 知识图谱：基于最近7天浏览自动构建域名关联网络图，节点=域名，边=页面跳转，聚类=分类，枢纽=高频跳转中心
8. 灵感碎片：选中网页文字按 Ctrl+C 自动捕获为带来源的灵感碎片，支持关键词搜索、AI 汇总提炼、导出 CSV/Markdown
9. AI 知识问答：基于本地浏览数据回答自然语言问题，支持多轮对话、上下文持久化、斜杠命令选择数据类型
10. AI 日报/周报：自动生成浏览总结和分析建议
11. 今日印记：概览页一键生成当日浏览数据社交卡片，可保存为 PNG 分享

【PVS 页面价值评分算法】
- 公式：PVS = w_time × log(T+1) × (1 + 0.3×D^0.8) + w_interact × T×D
- T=有效时长(秒), D=最大滚动深度, w 按页面类型自适应
- 长时间 + 深滚动 = 高价值；开着不看的页面自动归零
- 评分等级：深读(80+)、认真(60+)、一般(40+)、浅览(0-39)

【隐私设计】
- 所有数据存储在本地 IndexedDB，不上传服务器
- 支持敏感站点排除、密码框/OTP 复制排除
- 数据可随时导出/导入/删除

【AI 知识问答功能详解】
- 斜杠命令：输入框中输入 / 弹出数据类型选择菜单
  可选项：自动/统计数据/页面排行/域名排行/灵感碎片/知识图谱/使用指南
- 键盘导航：斜杠菜单打开后，可用 ↑↓ 方向键移动高亮，Enter 确认选择，Escape 取消
- 鼠标操作：鼠标悬停菜单项也会同步高亮，支持鼠标点击选择
- 空状态引导：无对话时显示欢迎页，包含能力卡片（点击直接提问）和起始提示语
- 输入框固定在页面底部，对话区可滚动
- 多轮对话：保留最近 3 轮对话历史，支持上下文追问
- 对话持久化：对话记录保存在 chrome.storage.local，刷新页面不丢失
- 数据检索：每次提问都会从本地 IndexedDB 检索对应时间范围的浏览数据提供给 AI

【设置】
- 通用：深色/浅色/跟随系统主题 + 6 色预设 + 自定义取色器
- 追踪：数据采集总开关、图标时长显示、阅读深度采集
- 灵感：灵感捕手开关
- AI 助手：服务商与 API Key 配置，支持阿里云百炼、OpenAI、智谱AI、百度千帆、硅基流动、Ollama 本地模型及自定义接口；总开关 + 各功能独立开关
- 数据：导入/导出 JSON 全量备份、清除全部数据`;

  /** 保存对话历史到 storage（仅保留最近 3 轮 = 6 条） */
  function saveQaHistory() {
    const trimmed = qaConversationHistory.slice(-6);
    chrome.runtime.sendMessage({
      type: 'setSetting',
      key: QA_HISTORY_KEY,
      value: trimmed
    }).catch(() => {});
  }

  /** 从 storage 加载对话历史并恢复 UI */
  async function loadQaHistory() {
    try {
      const { value } = await chrome.runtime.sendMessage({
        type: 'getSetting',
        key: QA_HISTORY_KEY
      });
      if (Array.isArray(value) && value.length > 0) {
        qaConversationHistory = value;
        // 恢复 UI（仅清除消息气泡，保留欢迎空状态元素）
        const chatEl = document.getElementById('qa-chat');
        if (chatEl) {
          chatEl.querySelectorAll('.qa-msg').forEach(el => el.remove());
          hideQaWelcome();
          for (const msg of qaConversationHistory) {
            const contentEl = appendQaMessage(msg.role, '');
            if (contentEl) {
              if (msg.role === 'assistant' && msg.content) {
                contentEl.innerHTML = DOMPurify.sanitize(marked.parse(msg.content));
              } else {
                contentEl.textContent = msg.content || '';
              }
            }
          }
          chatEl.scrollTop = chatEl.scrollHeight;
        }
        return true; // 有历史记录
      }
    } catch (err) {
      console.error('[Trace QA] Load history failed:', err);
    }
    return false;
  }

  /** 清空对话历史（内存 + storage） */
  function clearQaHistory() {
    qaConversationHistory = [];
    chrome.runtime.sendMessage({
      type: 'setSetting',
      key: QA_HISTORY_KEY,
      value: []
    }).catch(() => {});
  }

  // ==================== 斜杠命令 ====================

  /** 获取斜杠菜单所有项 */
  function getSlashMenuItems() {
    const menu = document.getElementById('qa-slash-menu');
    if (!menu) return [];
    return Array.from(menu.querySelectorAll('.qa-slash-item'));
  }

  /** 高亮斜杠菜单指定索引项 */
  function setSlashMenuHighlight(index) {
    const items = getSlashMenuItems();
    if (items.length === 0) return;
    // 循环范围
    if (index < 0) index = items.length - 1;
    if (index >= items.length) index = 0;
    slashMenuIndex = index;
    items.forEach((item, i) => {
      item.classList.toggle('active', i === index);
    });
    // 滚动可见
    if (items[index]) {
      items[index].scrollIntoView({ block: 'nearest' });
    }
  }

  /** 显示斜杠命令菜单 */
  function showSlashMenu() {
    const menu = document.getElementById('qa-slash-menu');
    if (!menu) return;
    menu.style.display = 'block';
    slashMenuVisible = true;
    // 初始高亮当前选中项，否则默认第一项
    const items = getSlashMenuItems();
    let initIndex = items.findIndex(item => item.dataset.type === qaSelectedDataType);
    if (initIndex < 0) initIndex = 0;
    setSlashMenuHighlight(initIndex);
  }

  /** 隐藏斜杠命令菜单 */
  function hideSlashMenu() {
    const menu = document.getElementById('qa-slash-menu');
    if (menu) menu.style.display = 'none';
    slashMenuVisible = false;
    slashMenuIndex = -1;
  }

  /** 更新数据类型 chip */
  function updateQaChip() {
    const chip = document.getElementById('qa-data-chip');
    if (!chip) return;
    if (qaSelectedDataType === 'auto') {
      chip.style.display = 'none';
      return;
    }
    chip.style.display = 'inline-flex';
    const info = QA_DATA_TYPE_LABELS[qaSelectedDataType];
    const labelEl = chip.querySelector('.qa-data-chip-label');
    if (labelEl && info) {
      labelEl.textContent = `${info.icon} ${info.label}`;
    }
  }

  /** 选择数据类型 */
  function selectQaDataType(type) {
    qaSelectedDataType = type;
    updateQaChip();
    hideSlashMenu();
    // 清除输入框中的 "/"
    const input = document.getElementById('qa-input');
    if (input) {
      input.value = input.value.replace(/^\/\s*/, '');
      input.focus();
    }
  }

  /** 星期几中文→数字映射 */
  const WEEKDAY_MAP = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 };

  /** 计算相对于 refDate 的某周几日期
   * @param {Date} refDate - 参考日期（通常为今天）
   * @param {number} weekdayNum - 0=周日, 1=周一, ..., 6=周六
   * @param {number} weekOffset - 0=本周, -1=上周, 1=下周
   * @returns {Date}
   */
  function getWeekdayDate(refDate, weekdayNum, weekOffset = 0) {
    const d = new Date(refDate);
    const currentDay = d.getDay();
    let diff = weekdayNum - currentDay;
    d.setDate(d.getDate() + diff + weekOffset * 7);
    return d;
  }

  /** 时间范围识别：从用户问题提取日期范围 */
  function parseTimeRange(question) {
    const now = new Date();
    const todayStr = formatDate(now);
    const isCompare = /相比|对比|比较|环比|同比|VS|vs/.test(question);

    // 上周X（如"上周五"）
    let m = question.match(/上周([一二三四五六日天])/);
    if (m) {
      const wd = WEEKDAY_MAP[m[1]];
      const d = getWeekdayDate(now, wd, -1);
      const ds = formatDate(d);
      if (isCompare) return { start: ds, end: todayStr, label: `上周${m[1]}至今天` };
      return { start: ds, end: ds, label: `上周${m[1]}` };
    }
    // 本周X / 这周X（如"本周三"）
    m = question.match(/[本这]周([一二三四五六日天])/);
    if (m) {
      const wd = WEEKDAY_MAP[m[1]];
      const d = getWeekdayDate(now, wd, 0);
      const ds = formatDate(d);
      if (isCompare) return { start: ds, end: todayStr, label: `本周${m[1]}至今天` };
      return { start: ds, end: ds, label: `本周${m[1]}` };
    }
    // 下周X（如"下周一"）
    m = question.match(/下周([一二三四五六日天])/);
    if (m) {
      const wd = WEEKDAY_MAP[m[1]];
      const d = getWeekdayDate(now, wd, 1);
      const ds = formatDate(d);
      return { start: ds, end: ds, label: `下周${m[1]}` };
    }
    // 周X（无前缀，如"周五"——指本周的某天）
    m = question.match(/(?<![上周本这下])周([一二三四五六日天])/);
    if (m) {
      const wd = WEEKDAY_MAP[m[1]];
      const d = getWeekdayDate(now, wd, 0);
      const ds = formatDate(d);
      if (isCompare) return { start: ds, end: todayStr, label: `周${m[1]}至今天` };
      return { start: ds, end: ds, label: `周${m[1]}` };
    }
    // 星期X（如"星期五"）
    m = question.match(/星期([一二三四五六日天])/);
    if (m) {
      const wd = WEEKDAY_MAP[m[1]];
      const d = getWeekdayDate(now, wd, 0);
      const ds = formatDate(d);
      if (isCompare) return { start: ds, end: todayStr, label: `星期${m[1]}至今天` };
      return { start: ds, end: ds, label: `星期${m[1]}` };
    }

    if (/今天|今日/.test(question)) {
      return { start: todayStr, end: todayStr, label: '今天' };
    }
    if (/昨天|昨日/.test(question)) {
      const d = new Date(now); d.setDate(d.getDate() - 1);
      const ds = formatDate(d);
      if (isCompare) return { start: ds, end: todayStr, label: '昨天至今天' };
      return { start: ds, end: ds, label: '昨天' };
    }
    if (/前天/.test(question)) {
      const d = new Date(now); d.setDate(d.getDate() - 2);
      const ds = formatDate(d);
      if (isCompare) return { start: ds, end: todayStr, label: '前天至今天' };
      return { start: ds, end: ds, label: '前天' };
    }
    if (/上周|上一周/.test(question)) {
      const end = new Date(now); end.setDate(end.getDate() - 7);
      const start = new Date(now); start.setDate(start.getDate() - 13);
      if (isCompare) return { start: formatDate(start), end: todayStr, label: '上周至今天' };
      return { start: formatDate(start), end: formatDate(end), label: '上周' };
    }
    if (/本周|这周|这一周/.test(question)) {
      const start = new Date(now); start.setDate(start.getDate() - 6);
      return { start: formatDate(start), end: todayStr, label: '本周' };
    }
    if (/这个月|本月|近?30天|最近一个月/.test(question)) {
      const start = new Date(now); start.setDate(start.getDate() - 29);
      return { start: formatDate(start), end: todayStr, label: '近30天' };
    }
    if (/最近|近来/.test(question)) {
      const start = new Date(now); start.setDate(start.getDate() - 6);
      return { start: formatDate(start), end: todayStr, label: '最近一周' };
    }
    // 默认：今天
    return { start: todayStr, end: todayStr, label: '今天' };
  }

  /** 数据类型识别 */
  function detectDataType(question) {
    if (/复制|碎片|剪贴|收藏.*内容/.test(question)) return 'snippets';
    if (/时间|时长|花了|多少分钟|多少小时|对比|趋势/.test(question)) return 'stats';
    // 默认：浏览会话
    return 'sessions';
  }

  /** 从问题中提取查询关键词（简单停用词过滤） */
  function extractQueryKeywords(question) {
    const stopWords = new Set(['的', '了', '在', '是', '我', '有', '和', '就', '不', '都', '上', '也', '到', '说', '要', '看', '过', '什么', '怎么', '哪些', '哪个', '多少', '关于', '今天', '今日', '昨天', '昨日', '本周', '这周', '上周', '这个月', '本月', '最近', ' lately', 'the', 'a', 'an', 'is', 'are', 'was', 'were', 'what', 'which', 'how', 'many', 'much', 'about', 'did', 'do', 'have', 'i']);
    // 提取引号内的关键词
    const quoted = question.match(/[「""']([^「""']+)[」""']/g);
    if (quoted) {
      return quoted.map(s => s.replace(/[「""']/g, '').trim()).filter(s => s.length > 0);
    }
    // 提取英文单词
    const enWords = (question.match(/[a-zA-Z]{2,}/g) || []).map(w => w.toLowerCase());
    // 提取中文词组（2-4字连续中文）
    const cnText = question.replace(/[^\u4e00-\u9fa5]/g, ' ');
    const cnChunks = cnText.split(/\s+/).filter(s => s.length >= 2);
    const cnWords = [];
    cnChunks.forEach(chunk => {
      for (let n = 4; n >= 2; n--) {
        for (let i = 0; i <= chunk.length - n; i++) {
          const w = chunk.slice(i, i + n);
          if (!stopWords.has(w)) cnWords.push(w);
        }
      }
    });
    // 合并去重
    const all = [...new Set([...enWords, ...cnWords])].filter(w => !stopWords.has(w) && w.length >= 2);
    return all.slice(0, 8);
  }

  /** 枚举日期范围内的所有日期 */
  function enumerateDates(startDate, endDate) {
    const dates = [];
    const d = new Date(startDate);
    const end = new Date(endDate);
    while (d <= end) {
      dates.push(formatDate(d));
      d.setDate(d.getDate() + 1);
    }
    return dates;
  }

  /** 判断是否为宽泛查询（"我看了什么"类，不包含具体主题关键词） */
  function isBroadQuery(question) {
    return /哪些内容|看了什么|浏览了什么|阅读了什么|看了哪些|浏览了哪些|阅读了哪些|看过哪些|浏览过哪些|阅读过哪些|读过哪些|读过什么|看过什么|看过啥|什么内容|大概哪些|有哪些|看了啥|浏览啥|看了些|浏览了些|阅读了些|哪些文章|哪些页面|哪些网站|认真看|仔细看|浏览了哪些内容|看了哪些内容/.test(question);
  }

  /** 数据检索：根据意图从 IndexedDB 检索相关数据 */
  async function retrieveContext(question, explicitDataType) {
    const timeRange = parseTimeRange(question);
    const dataType = (explicitDataType && explicitDataType !== 'auto') ? explicitDataType : detectDataType(question);
    // 宽泛查询不提取关键词，避免误过滤
    const keywords = isBroadQuery(question) ? [] : extractQueryKeywords(question);
    const context = {};

    // 1. 始终获取时间范围内的 dailyStats
    const dates = enumerateDates(timeRange.start, timeRange.end);
    if (dates.length > 31) {
      dates.splice(0, dates.length - 31); // 最多31天
    }
    const statsResults = await Promise.all(dates.map(d =>
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: d })
    ));
    context.stats = statsResults.map((r, i) => ({
      date: dates[i],
      ...(r.stats || {})
    })).filter(s => s.totalDuration > 0);

    // 2. 根据数据类型获取详细数据
    if (dataType === 'sessions' || dataType === 'pages') {
      const { sessions } = await chrome.runtime.sendMessage({
        type: 'searchSessions',
        startDate: timeRange.start,
        endDate: timeRange.end,
        keywords: keywords.length > 0 ? keywords : null,
        limit: 50
      });
      // 用 TraceScoring 计算 PVS 排序
      if (typeof TraceScoring !== 'undefined' && TraceScoring.aggregateAndScore && sessions) {
        const scored = TraceScoring.aggregateAndScore(sessions).slice(0, 15);
        // 补充 summary 和 keywords（aggregateAndScore 不携带这两个字段）
        scored.forEach(p => {
          const src = (p.sessions || []).find(s => s.summary) || (p.sessions || [])[0];
          if (src) {
            p.summary = src.summary || '';
            p.keywords = src.keywords || [];
          }
          // 删除 sessions 子数组，避免 JSON.stringify 体积膨胀导致 trimContextForBudget 误裁
          delete p.sessions;
        });
        context.sessions = scored;
      } else {
        context.sessions = (sessions || []).slice(0, 15);
      }
    }

    if (dataType === 'domains') {
      // 按域名聚合 sessions
      const { sessions } = await chrome.runtime.sendMessage({
        type: 'searchSessions',
        startDate: timeRange.start,
        endDate: timeRange.end,
        keywords: null,
        limit: 200
      });
      if (sessions) {
        const domainMap = {};
        for (const s of sessions) {
          if (!s.domain) continue;
          if (!domainMap[s.domain]) {
            domainMap[s.domain] = {
              domain: s.domain,
              category: s.category || '其他',
              totalDuration: 0,
              visitCount: 0,
              pageCount: 0,
              maxScrollDepth: 0,
              titles: []
            };
          }
          const d = domainMap[s.domain];
          d.totalDuration += Math.min(s.duration || 0, 3600000);
          d.visitCount++;
          d.maxScrollDepth = Math.max(d.maxScrollDepth, s.maxScrollDepth || 0);
          if (s.title && !d.titles.includes(s.title)) {
            d.titles.push(s.title);
          }
        }
        // 按时长排序，取 Top 15
        context.domains = Object.values(domainMap)
          .sort((a, b) => b.totalDuration - a.totalDuration)
          .slice(0, 15)
          .map(d => ({
            ...d,
            titles: d.titles.slice(0, 5) // 每个域名最多保留5个标题
          }));
      }
    }

    if (dataType === 'snippets') {
      // 按时间范围内的每一天获取灵感碎片，不使用问题关键词过滤
      // （用户已通过斜杠命令明确选择数据类型，应返回全部碎片）
      const snippetResults = await Promise.all(dates.map(d =>
        chrome.runtime.sendMessage({ type: 'getSnippets', date: d, limit: 50 })
      ));
      let allSnippets = snippetResults.flatMap(r => r.snippets || []);
      // 按时间倒序，取 Top 30
      allSnippets.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      context.snippets = allSnippets.slice(0, 30);
    }

    // 2b. 知识图谱数据
    if (dataType === 'graph') {
      // 图谱固定取最近 7 天数据
      const now = new Date();
      const graphDates = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now); d.setDate(d.getDate() - i);
        graphDates.push(formatDate(d));
      }
      const graphSessions = await Promise.all(graphDates.map(d =>
        chrome.runtime.sendMessage({ type: 'getSessions', date: d })
      ));
      const allSessions = graphSessions.flatMap(r => r.sessions || []);
      if (typeof buildGraphData === 'function' && allSessions.length > 0) {
        const graphData = buildGraphData(allSessions);
        // 只保留关键信息，避免体积过大
        context.graph = {
          totalNodes: graphData.totalNodes,
          totalEdges: graphData.totalEdges,
          clusters: graphData.clusters,
          hubNodes: (graphData.hubNodes || []).slice(0, 10).map(n => ({
            domain: n.id,
            category: n.category,
            duration: n.duration,
            visitCount: n.visitCount,
            degree: n.degree
          })),
          topEdges: (graphData.edges || [])
            .sort((a, b) => b.weight - a.weight)
            .slice(0, 20)
            .map(e => ({
              source: e.source,
              target: e.target,
              weight: e.weight
            })),
          avgDuration: graphData.avgDuration,
          avgDegree: graphData.avgDegree
        };
      }
    }

    // 2c. 使用指南
    if (dataType === 'guide') {
      context.guide = TRACE_GUIDE_TEXT;
    }

    // 3. 阅读质量（如果时间范围内天数 <= 7）
    if (context.stats.length > 0 && dates.length <= 7) {
      const readingResults = await Promise.all(dates.map(d =>
        chrome.runtime.sendMessage({ type: 'getReadingSummary', date: d })
      ));
      context.readingQuality = readingResults;
    }

    return { context, timeRange, dataType, keywords };
  }

  /** 粗略估算 token 数 */
  function estimateTokens(text) {
    return Math.ceil(text.length / 3);
  }

  /** Token 预算控制 */
  function trimContextForBudget(context, maxContextTokens) {
    const maxT = maxContextTokens || 5000;
    let used = 0;
    const result = { ...context };

    if (result.stats) {
      used += estimateTokens(JSON.stringify(result.stats));
    }
    if (result.sessions) {
      const sessionsStr = JSON.stringify(result.sessions);
      if (used + estimateTokens(sessionsStr) > maxT) {
        while (result.sessions.length > 0 && used + estimateTokens(JSON.stringify(result.sessions)) > maxT) {
          result.sessions.pop();
        }
      }
      used += estimateTokens(JSON.stringify(result.sessions));
    }
    if (result.snippets) {
      const snipStr = JSON.stringify(result.snippets);
      if (used + estimateTokens(snipStr) > maxT) {
        result.snippets = result.snippets.slice(0, 5);
      }
    }
    if (result.domains) {
      const domStr = JSON.stringify(result.domains);
      if (used + estimateTokens(domStr) > maxT) {
        while (result.domains.length > 0 && used + estimateTokens(JSON.stringify(result.domains)) > maxT) {
          result.domains.pop();
        }
      }
    }
    if (result.graph) {
      const graphStr = JSON.stringify(result.graph);
      if (used + estimateTokens(graphStr) > maxT) {
        // 优先裁剪 topEdges，再裁剪 hubNodes
        if (result.graph.topEdges) {
          while (result.graph.topEdges.length > 5 && used + estimateTokens(JSON.stringify(result.graph)) > maxT) {
            result.graph.topEdges.pop();
          }
        }
        if (result.graph.hubNodes) {
          while (result.graph.hubNodes.length > 3 && used + estimateTokens(JSON.stringify(result.graph)) > maxT) {
            result.graph.hubNodes.pop();
          }
        }
      }
    }
    // guide 是纯文本常量，不裁剪
    return result;
  }

  /** 将 context 格式化为 Prompt 文本 */
  function formatContextForPrompt(context) {
    const parts = [];

    // 宏观统计
    if (context.stats && context.stats.length > 0) {
      const totalDuration = context.stats.reduce((s, d) => s + (d.totalDuration || 0), 0);
      const totalPages = context.stats.reduce((s, d) => s + (d.pageCount || 0), 0);
      const totalDomains = context.stats.reduce((s, d) => s + (d.domainCount || 0), 0);
      parts.push(`【时间范围】${context.stats[0].date} ~ ${context.stats[context.stats.length - 1].date}（共 ${context.stats.length} 天，总时长 ${formatDuration(totalDuration)}，访问 ${totalPages} 个页面，${totalDomains} 个域名）`);

      // 分类分布
      const allCats = {};
      context.stats.forEach(s => {
        Object.entries(s.categoryBreakdown || {}).forEach(([cat, ms]) => {
          allCats[cat] = (allCats[cat] || 0) + ms;
        });
      });
      const catLines = Object.entries(allCats).sort((a, b) => b[1] - a[1])
        .map(([cat, ms]) => `${cat}: ${formatDuration(ms)}`).join('\n');
      parts.push(`【分类分布】\n${catLines}`);

      // Top 域名
      const allDomains = {};
      context.stats.forEach(s => {
        (s.topDomains || []).forEach(d => {
          if (!allDomains[d.domain]) allDomains[d.domain] = { duration: 0, visits: 0, category: d.category };
          allDomains[d.domain].duration += d.duration || 0;
          allDomains[d.domain].visits += d.visits || 0;
        });
      });
      const domainLines = Object.entries(allDomains).sort((a, b) => b[1].duration - a[1].duration).slice(0, 8)
        .map(([domain, v]) => `${domain} (${v.category}): ${formatDuration(v.duration)}, ${v.visits}次访问`).join('\n');
      if (domainLines) parts.push(`【Top 域名】\n${domainLines}`);

      // 活跃时段（取前3个高峰小时）
      const allHours = new Array(24).fill(0);
      context.stats.forEach(s => {
        (s.hourlyDistribution || []).forEach((sec, h) => { allHours[h] += sec || 0; });
      });
      const peakHours = allHours.map((sec, h) => ({ h, sec }))
        .filter(x => x.sec > 0)
        .sort((a, b) => b.sec - a.sec)
        .slice(0, 3)
        .map(x => `${x.h}:00-${x.h + 1}:00 (${formatDuration(x.sec * 1000)})`)
        .join(', ');
      if (peakHours) parts.push(`【活跃时段】${peakHours}`);
    }

    // 高价值页面（含摘要和关键词）
    if (context.sessions && context.sessions.length > 0) {
      const pageLines = context.sessions.slice(0, 15).map((p, i) => {
        const parts = [
          `${i + 1}. ${p.title || p.url || '无标题'}`,
          `[${p.category || '其他'}|${p.pageType || '未知'}]`,
          `PVS:${p.pvs || 0}`,
          `深度:${p.maxScrollDepth || 0}%`,
          `时长:${formatDuration(p.totalDuration || 0)}`,
          `访问${p.visitCount || 1}次`,
          `域名:${p.domain || ''}`
        ];
        if (p.url) parts.push(`URL:${p.url}`);
        if (p.summary) parts.push(`摘要:${p.summary.slice(0, 120)}`);
        if (p.keywords && p.keywords.length > 0) parts.push(`关键词:${p.keywords.slice(0, 5).join(',')}`);
        return parts.join(' ');
      }).join('\n');
      parts.push(`【高价值页面 Top 15】\n${pageLines}`);
    }

    // 域名排行
    if (context.domains && context.domains.length > 0) {
      const domainLines = context.domains.map((d, i) => {
        const titles = d.titles.length > 0 ? ` 标题:${d.titles.slice(0, 3).join(' | ')}` : '';
        return `${i + 1}. ${d.domain} [${d.category}] 时长:${formatDuration(d.totalDuration)} 访问${d.visitCount}次 深度:${d.maxScrollDepth}%${titles}`;
      }).join('\n');
      parts.push(`【域名排行 Top 15】\n${domainLines}`);
    }

    // 灵感碎片（增加文本长度）
    if (context.snippets && context.snippets.length > 0) {
      const snippetLines = context.snippets.slice(0, 10).map((s, i) =>
        `${i + 1}. [${s.domain || ''}] ${(s.text || '').slice(0, 150)} 关键词:${(s.keywords || []).join(',')} URL:${s.url || ''}`
      ).join('\n');
      parts.push(`【灵感碎片 Top 10】\n${snippetLines}`);
    }

    // 知识图谱
    if (context.graph) {
      const g = context.graph;
      parts.push(`【知识图谱（最近7天）】共 ${g.totalNodes} 个节点，${g.totalEdges} 条边，平均度 ${g.avgDegree || 0}`);
      // 聚类
      if (g.clusters) {
        const clusterLines = Object.entries(g.clusters)
          .sort((a, b) => b[1] - a[1])
          .map(([cat, count]) => `${cat}: ${count} 个域名`)
          .join('，');
        parts.push(`聚类分布：${clusterLines}`);
      }
      // 枢纽节点
      if (g.hubNodes && g.hubNodes.length > 0) {
        const hubLines = g.hubNodes.map((n, i) =>
          `${i + 1}. ${n.domain} [${n.category}] 度=${n.degree} 时长=${formatDuration(n.duration)} 访问${n.visitCount}次`
        ).join('\n');
        parts.push(`【枢纽节点 Top 10】\n${hubLines}`);
      }
      // 关联边
      if (g.topEdges && g.topEdges.length > 0) {
        const edgeLines = g.topEdges.map((e, i) =>
          `${i + 1}. ${e.source} → ${e.target} (跳转${e.weight}次)`
        ).join('\n');
        parts.push(`【高频跳转路径 Top 20】\n${edgeLines}`);
      }
    }

    // 使用指南
    if (context.guide) {
      parts.push(`【产品使用指南】\n${context.guide}`);
    }

    // 阅读质量
    if (context.readingQuality && context.readingQuality.length > 0) {
      const valid = context.readingQuality.filter(r => r && r.avgScrollDepth !== undefined);
      if (valid.length > 0) {
        const avgDepth = Math.round(valid.reduce((s, r) => s + r.avgScrollDepth, 0) / valid.length);
        parts.push(`【阅读质量】平均深度 ${avgDepth}%，深读 ${valid.reduce((s, r) => s + (r.deepReadCount || 0), 0)} 次`);
      }
    }

    return parts.join('\n\n') || '（当前时间范围内无足够数据）';
  }

  /** 构造 AI 调用的 messages */
  function buildQaMessages(question, context, conversationHistory) {
    const system = `你是一位个人知识分析助手，专门帮助用户回顾和分析他们的浏览数据。

回答规则：
1. 只基于提供的浏览数据回答，不要编造不在数据中的信息
2. 如果数据不足以回答，坦诚告知用户，并建议哪些数据可以回答
3. 回答要具体：引用页面标题、域名、时长、评分等具体数据
4. 使用 Markdown 格式，适当使用列表和加粗
5. 语言简洁，每次回答控制在 300 字以内（除非用户要求详细）
6. 如果用户的问题涉及时间对比，请明确列出前后数据
7. 可以给出轻量建议，但不要过度解读
8. 如果用户追问上一轮对话中的内容（如"第一篇""那个"），请参考下方"上一轮参考数据"回答`;

    const contextText = formatContextForPrompt(context);

    const messages = [
      { role: 'system', content: system },
      { role: 'system', content: `以下是用户的浏览数据（仅供你参考，不要在回答中逐条复述）：\n\n${contextText}` }
    ];

    // 注入上一轮对话的参考数据（供追问引用）
    const lastWithCtx = [...conversationHistory]
      .reverse()
      .find(m => m.role === 'assistant' && m.contextText);
    if (lastWithCtx && lastWithCtx.contextText !== contextText) {
      messages.push({
        role: 'system',
        content: `上一轮对话参考的浏览数据（用户追问时可引用其中内容）：\n\n${lastWithCtx.contextText}`
      });
    }

    // 加入对话历史（最多保留最近 3 轮，只发送 role + content 给 AI）
    const recentHistory = conversationHistory.slice(-6).map(m => ({
      role: m.role,
      content: m.content
    }));
    messages.push(...recentHistory);

    // 当前问题
    messages.push({ role: 'user', content: question });

    return messages;
  }

  /** 追加一条聊天消息到 UI，返回内容元素 */
  function appendQaMessage(role, content) {
    const chatEl = document.getElementById('qa-chat');
    if (!chatEl) return null;

    const msgEl = document.createElement('div');
    msgEl.className = `qa-msg ${role}`;

    const avatar = document.createElement('div');
    avatar.className = 'qa-msg-avatar';
    avatar.textContent = role === 'user' ? '我' : 'AI';

    const contentEl = document.createElement('div');
    contentEl.className = 'qa-msg-content';
    contentEl.textContent = content || '';

    msgEl.appendChild(avatar);
    msgEl.appendChild(contentEl);
    chatEl.appendChild(msgEl);
    chatEl.scrollTop = chatEl.scrollHeight;

    return contentEl;
  }

  /** 显示欢迎空状态 */
  function showQaWelcome() {
    const welcome = document.getElementById('qa-welcome');
    if (welcome) welcome.style.display = '';
    const subtitle = document.querySelector('.qa-subtitle');
    if (subtitle) subtitle.style.display = 'none';
  }

  /** 隐藏欢迎空状态 */
  function hideQaWelcome() {
    const welcome = document.getElementById('qa-welcome');
    if (welcome) welcome.style.display = 'none';
    const subtitle = document.querySelector('.qa-subtitle');
    if (subtitle) subtitle.style.display = '';
  }

  /** 更新推荐问题 */
  function updateQaSuggestions(context, timeRange) {
    const container = document.getElementById('qa-suggestions');
    if (!container) return;

    const suggestions = [];
    if (context.stats && context.stats.length > 0) {
      suggestions.push('我在哪个分类上花的时间最多？');
    }
    if (context.sessions && context.sessions.length > 0) {
      suggestions.push('第一篇页面我看了多久？');
      suggestions.push('哪些页面只是扫了一眼？');
    }
    if (context.snippets && context.snippets.length > 0) {
      suggestions.push('这些碎片有什么共同主题？');
    }
    if (timeRange && timeRange.label === '今天') {
      suggestions.push('我今天的时间花销如何？');
    }
    while (suggestions.length < 3) {
      const fillers = ['最近浏览最多的网站是哪个？', '我的时间使用时间总结？', '上周在工作类内容上花了多少时间？'];
      const filler = fillers[suggestions.length % fillers.length];
      if (!suggestions.includes(filler)) suggestions.push(filler);
      else break;
    }

    container.innerHTML = '';
    suggestions.slice(0, 4).forEach(text => {
      const btn = document.createElement('button');
      btn.className = 'qa-suggestion-btn';
      btn.textContent = text;
      btn.addEventListener('click', () => {
        const input = document.getElementById('qa-input');
        if (input) {
          input.value = text;
          handleQaSubmit(text);
        }
      });
      container.appendChild(btn);
    });
  }

  /** 主流程：处理用户提问 */
  async function handleQaSubmit(question) {
    const trimmedQ = (question || '').trim();
    if (!trimmedQ) return;

    // 如果上一次请求未完成，先中止
    if (qaCurrentController) {
      qaCurrentController.abort();
      qaCurrentController = null;
    }

    // 隐藏欢迎空状态
    hideQaWelcome();

    // 渲染用户消息
    appendQaMessage('user', trimmedQ);

    // 清空输入框
    const inputEl = document.getElementById('qa-input');
    if (inputEl) inputEl.value = '';

    // 禁用发送按钮
    const sendBtn = document.getElementById('qa-send');
    if (sendBtn) sendBtn.disabled = true;

    // 显示 AI 正在思考
    const aiContentEl = appendQaMessage('assistant', '');
    if (aiContentEl) {
      aiContentEl.innerHTML = '<span class="qa-typing"><span></span><span></span><span></span></span> 正在检索浏览数据...';
    }

    try {
      // 1. 检索数据（传入用户选择的数据类型）
      const { context, timeRange } = await retrieveContext(trimmedQ, qaSelectedDataType);

      // 2. Token 预算控制
      const trimmedContext = trimContextForBudget(context);

      // 3. 构造 messages
      const messages = buildQaMessages(trimmedQ, trimmedContext, qaConversationHistory);

      // 4. 流式调用
      if (aiContentEl) aiContentEl.textContent = '';
      qaCurrentController = new AbortController();
      let fullResponse = '';

      for await (const chunk of callAIStream(messages, { maxTokens: 1024, temperature: 0.5 })) {
        fullResponse += chunk;
        if (aiContentEl) {
          aiContentEl.textContent = fullResponse;
          aiContentEl.scrollTop = aiContentEl.scrollHeight;
          const chatEl = document.getElementById('qa-chat');
          if (chatEl) chatEl.scrollTop = chatEl.scrollHeight;
        }
      }

      // 5. 结束后 Markdown 渲染
      if (aiContentEl && fullResponse) {
        aiContentEl.innerHTML = DOMPurify.sanitize(marked.parse(fullResponse));
      }

      // 6. 更新对话历史（携带 contextText 供追问引用）
      const ctxText = formatContextForPrompt(trimmedContext);
      qaConversationHistory.push(
        { role: 'user', content: trimmedQ },
        { role: 'assistant', content: fullResponse, contextText: ctxText }
      );
      // 持久化到 storage
      saveQaHistory();

      // 7. 更新推荐问题
      updateQaSuggestions(trimmedContext, timeRange);

    } catch (err) {
      if (err.name === 'AbortError') {
        if (aiContentEl) {
          aiContentEl.textContent = (aiContentEl.textContent || '') + '\n\n[已取消]';
        }
      } else {
        if (aiContentEl) {
          aiContentEl.textContent = `[错误] ${err.message}`;
        }
        showToast(err.message, 'error');
      }
    } finally {
      qaCurrentController = null;
      if (sendBtn) sendBtn.disabled = false;
      // 重置数据类型选择
      qaSelectedDataType = 'auto';
      updateQaChip();
      if (inputEl) inputEl.focus();
    }
  }

  /** 初始化 QA 视图 */
  function loadQaView() {
    if (!qaInitialized) {
      const input = document.getElementById('qa-input');
      const sendBtn = document.getElementById('qa-send');
      const clearBtn = document.getElementById('qa-clear');

      if (sendBtn) {
        sendBtn.addEventListener('click', () => {
          const text = input ? input.value : '';
          handleQaSubmit(text);
        });
      }

      if (input) {
        input.addEventListener('keydown', (e) => {
          // 斜杠命令：输入框为空或在行首输入 / 时触发
          if (e.key === '/' && (input.value === '' || input.value.endsWith('\n'))) {
            e.preventDefault();
            showSlashMenu();
            return;
          }
          // 斜杠菜单打开时支持键盘上下导航
          if (slashMenuVisible) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSlashMenuHighlight(slashMenuIndex + 1);
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSlashMenuHighlight(slashMenuIndex - 1);
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              const items = getSlashMenuItems();
              if (slashMenuIndex >= 0 && slashMenuIndex < items.length) {
                selectQaDataType(items[slashMenuIndex].dataset.type);
              }
              return;
            }
          }
          // Escape 关闭菜单
          if (e.key === 'Escape') {
            hideSlashMenu();
            return;
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleQaSubmit(input.value);
          }
        });
        // 输入时如果清空了内容，重置为 auto
        input.addEventListener('input', () => {
          if (input.value === '') {
            qaSelectedDataType = 'auto';
            updateQaChip();
          }
        });
      }

      // 斜杠菜单项点击 + 鼠标悬停高亮同步
      const slashMenu = document.getElementById('qa-slash-menu');
      if (slashMenu) {
        slashMenu.querySelectorAll('.qa-slash-item').forEach((item, idx) => {
          item.addEventListener('click', () => {
            selectQaDataType(item.dataset.type);
          });
          // 鼠标悬停时更新键盘高亮位置
          item.addEventListener('mouseenter', () => {
            setSlashMenuHighlight(idx);
          });
          item.addEventListener('mousemove', () => {
            setSlashMenuHighlight(idx);
          });
        });
      }

      // chip 清除按钮
      const chipClear = document.querySelector('.qa-data-chip-clear');
      if (chipClear) {
        chipClear.addEventListener('click', () => {
          qaSelectedDataType = 'auto';
          updateQaChip();
        });
      }

      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          clearQaHistory();
          const chatEl = document.getElementById('qa-chat');
          if (chatEl) chatEl.querySelectorAll('.qa-msg').forEach(el => el.remove());
          // 重新显示欢迎空状态
          showQaWelcome();
          updateQaSuggestions({}, null);
        });
      }

      // 能力卡片点击 → 直接发送预设问题
      document.querySelectorAll('.qa-capability-card').forEach(card => {
        card.addEventListener('click', () => {
          const prompt = card.dataset.prompt;
          if (prompt) handleQaSubmit(prompt);
        });
      });

      // 起始提示语点击 → 填入输入框并发送
      document.querySelectorAll('.qa-starter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const text = btn.textContent.trim();
          if (text) handleQaSubmit(text);
        });
      });

      qaInitialized = true;
    }

    // 尝试恢复历史对话，无历史则显示欢迎空状态
    const chatEl = document.getElementById('qa-chat');
    if (chatEl && chatEl.querySelectorAll('.qa-msg').length === 0) {
      loadQaHistory().then(hasHistory => {
        if (!hasHistory) {
          showQaWelcome();
        }
        updateQaSuggestions({}, null);
      });
    }

    // 聚焦输入框
    const inputEl = document.getElementById('qa-input');
    if (inputEl) inputEl.focus();
  }

  // ==================== 知识图谱视图 ====================

  let cyInstance = null;

  async function loadGraphView() {
    const dateStr = currentGraphDate;
    if (graphCalendar) {
      graphCalendar.selectedDate = dateStr;
      graphCalendar.setDisplayText('最近7天');
    }

    // 获取最近7天的 sessions
    const end = new Date(dateStr);
    const dates = [];
    for (let i = 6; i >= 0; i--) dates.push(formatDate(addDays(end, -i)));

    const allSessions = [];
    for (const d of dates) {
      const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: d });
      if (sessions) allSessions.push(...sessions);
    }

    // 获取上一周 sessions 用于趋势对比
    const prevDates = [];
    for (let i = 13; i >= 7; i--) prevDates.push(formatDate(addDays(end, -i)));
    const prevSessions = [];
    for (const d of prevDates) {
      const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: d });
      if (sessions) prevSessions.push(...sessions);
    }

    if (allSessions.length === 0) {
      const graphContainer = document.getElementById('graph-container');
      const drawer = document.getElementById('graph-detail-card');
      graphContainer.innerHTML =
        '<div class="empty-tip">最近7天无浏览数据，图谱无法生成</div>';
      document.getElementById('graph-stats').style.display = 'none';
      drawer?.classList.remove('open');
      return;
    }

    document.getElementById('graph-stats').style.display = 'grid';
    currentGraphData = buildGraphData(allSessions);
    const prevGraphData = prevSessions.length > 0 ? buildGraphData(prevSessions) : null;
    renderGraphStats(currentGraphData, prevGraphData);
    renderCytoscapeGraph(currentGraphData);
  }

  function buildGraphData(sessions) {
    // 按时间排序
    sessions.sort((a, b) => a.startTime - b.startTime);

    const nodes = new Map(); // domain -> { duration, visitCount, category, title }
    const edges = new Map(); // "src|dst" -> { source, target, weight }

    for (let i = 0; i < sessions.length; i++) {
      const s = sessions[i];
      const domain = s.domain;
      if (!domain) continue;

      // 累加节点数据
      if (!nodes.has(domain)) {
        nodes.set(domain, {
          id: domain,
          duration: 0,
          visitCount: 0,
          category: normalizeCategory(s.category),
          title: s.title || domain
        });
      }
      const node = nodes.get(domain);
      node.duration += s.duration || 0;
      node.visitCount++;

      // 建立边：当前 session 与前一个不同 domain 的 session
      if (i > 0) {
        const prev = sessions[i - 1];
        const prevDomain = prev.domain;
        if (prevDomain && prevDomain !== domain) {
          const key = prevDomain < domain ? `${prevDomain}|${domain}` : `${domain}|${prevDomain}`;
          if (!edges.has(key)) {
            edges.set(key, { source: prevDomain, target: domain, weight: 0 });
          }
          edges.get(key).weight++;
        }
      }
    }

    // 过滤低权重边（noise reduction）
    const minEdgeWeight = 1;
    const filteredEdges = Array.from(edges.values()).filter(e => e.weight >= minEdgeWeight);

    // 过滤孤立节点（只出现在边中的节点 + 时长top节点）
    const connectedDomains = new Set();
    filteredEdges.forEach(e => { connectedDomains.add(e.source); connectedDomains.add(e.target); });

    const nodeArray = Array.from(nodes.values()).filter(n => {
      return connectedDomains.has(n.id) || n.duration > 60000; // 保留有连接或停留超1分钟的
    });

    // 简单聚类：按分类分组
    const clusters = {};
    nodeArray.forEach(n => {
      const cat = n.category || '其他';
      clusters[cat] = (clusters[cat] || 0) + 1;
    });

    // 计算节点度数（用于AI分析）
    const nodeDegrees = {};
    filteredEdges.forEach(e => {
      nodeDegrees[e.source] = (nodeDegrees[e.source] || 0) + 1;
      nodeDegrees[e.target] = (nodeDegrees[e.target] || 0) + 1;
    });

    const hubNodes = nodeArray
      .map(n => ({ ...n, degree: nodeDegrees[n.id] || 0 }))
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 5);

    const isolatedNodes = nodeArray.filter(n => !nodeDegrees[n.id]);
    const avgDuration = nodeArray.length > 0 ? nodeArray.reduce((s, n) => s + n.duration, 0) / nodeArray.length : 0;
    const avgDegree = nodeArray.length > 0 ? Object.values(nodeDegrees).reduce((s, d) => s + d, 0) / nodeArray.length : 0;

    return {
      nodes: nodeArray,
      edges: filteredEdges,
      clusters,
      totalNodes: nodeArray.length,
      totalEdges: filteredEdges.length,
      hubNodes,
      isolatedNodes,
      avgDuration,
      avgDegree,
      nodeDegrees
    };
  }

  function renderGraphStats(graphData, prevGraphData) {
    animateNumber(document.getElementById('graph-node-count'), graphData.totalNodes, 800);
    animateNumber(document.getElementById('graph-edge-count'), graphData.totalEdges, 800);

    const topCluster = Object.entries(graphData.clusters).sort((a, b) => b[1] - a[1])[0];
    renderTopCatCard(document.getElementById('graph-top-cluster'), topCluster);

    // 密度 = 实际边数 / 最大可能边数
    const maxEdges = graphData.totalNodes * (graphData.totalNodes - 1) / 2;
    const density = maxEdges > 0 ? (graphData.totalEdges / maxEdges) : 0;
    animateFloat(document.getElementById('graph-density'), density, 3, 800);

    // 与上一周对比的趋势徽标（密度按小数数值对比）
    if (prevGraphData) {
      const prevMaxEdges = prevGraphData.totalNodes * (prevGraphData.totalNodes - 1) / 2;
      const prevDensity = prevMaxEdges > 0 ? (prevGraphData.totalEdges / prevMaxEdges) : 0;
      setStatTrend(document.getElementById('graph-node-trend'), graphData.totalNodes, prevGraphData.totalNodes, false);
      setStatTrend(document.getElementById('graph-edge-trend'), graphData.totalEdges, prevGraphData.totalEdges, false);
      setStatTrend(document.getElementById('graph-density-trend'), density, prevDensity, false);
    } else {
      ['graph-node-trend', 'graph-edge-trend', 'graph-density-trend'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.className = 'stat-trend hidden';
      });
    }
  }

  function renderCytoscapeGraph(graphData) {
    const container = document.getElementById('graph-container');
    // 暂存详情抽屉，避免 innerHTML='' 清除后丢失
    const detailDrawer = document.getElementById('graph-detail-card');
    if (detailDrawer) detailDrawer.remove();
    container.innerHTML = '';

    // 销毁旧实例防止内存泄漏
    if (cyInstance) {
      cyInstance.destroy();
      cyInstance = null;
    }

    // 计算节点大小映射（基于 duration）
    const maxDuration = Math.max(...graphData.nodes.map(n => n.duration), 1);
    const minNodeSize = 22;
    const maxNodeSize = 70;

    // 计算边粗细映射
    const maxWeight = Math.max(...graphData.edges.map(e => e.weight), 1);

    const cyNodes = graphData.nodes.map(n => ({
      data: {
        id: n.id,
        label: n.id.replace(/^www\./, ''),
        duration: n.duration,
        visitCount: n.visitCount,
        category: n.category,
        title: n.title,
        size: minNodeSize + (n.duration / maxDuration) * (maxNodeSize - minNodeSize)
      }
    }));

    const cyEdges = graphData.edges.map((e, idx) => ({
      data: {
        id: `e${idx}`,
        source: e.source,
        target: e.target,
        weight: e.weight,
        width: 1 + (e.weight / maxWeight) * 5
      }
    }));

    cyInstance = cytoscape({
      container: container,
      elements: [...cyNodes, ...cyEdges],
      style: [
        {
          selector: 'node',
          style: {
            'background-color': ele => getCategoryColor(ele.data('category') || '其他'),
            'width': 'data(size)',
            'height': 'data(size)',
            'label': 'data(label)',
            'color': 'rgba(255,255,255,0.88)',
            'font-size': '11px',
            'font-weight': '600',
            'text-valign': 'bottom',
            'text-halign': 'center',
            'text-margin-y': 6,
            'text-background-color': 'rgba(11,17,32,0.75)',
            'text-background-opacity': 1,
            'text-background-padding': '3px 8px',
            'text-background-shape': 'roundrectangle',
            'border-width': 2,
            'border-color': 'rgba(255,255,255,0.12)',
            'border-opacity': 0.8,
            'transition-property': 'background-color, border-color, width, height, border-width',
            'transition-duration': '0.3s'
          }
        },
        {
          selector: 'edge',
          style: {
            'width': 'data(width)',
            'line-color': 'rgba(148,163,184,0.22)',
            'target-arrow-color': 'rgba(148,163,184,0.15)',
            'target-arrow-shape': 'triangle',
            'arrow-scale': 0.5,
            'curve-style': 'bezier',
            'opacity': 0.65
          }
        },
        {
          selector: 'node:selected',
          style: {
            'border-color': '#fff',
            'border-width': 3,
            'border-opacity': 1,
            'background-color': ele => {
              const color = getCategoryColor(ele.data('category') || '其他');
              // 对HSL和HEX都适用的简单提亮：通过overlay模拟
              return color;
            }
          }
        },
        {
          selector: 'node.hover',
          style: {
            'border-color': 'rgba(255,255,255,0.45)',
            'border-width': 3
          }
        },
        {
          selector: 'node.dimmed',
          style: {
            'opacity': 0.12,
            'text-opacity': 0,
            'border-opacity': 0.2,
            'transition-property': 'opacity, text-opacity, border-opacity',
            'transition-duration': '0.3s'
          }
        },
        {
          selector: 'node.neighbor',
          style: {
            'border-color': 'rgba(255,255,255,0.6)',
            'border-width': 2.5,
            'border-opacity': 1,
            'opacity': 1,
            'text-opacity': 1,
            'transition-property': 'border-color, border-width, border-opacity, opacity, text-opacity',
            'transition-duration': '0.3s'
          }
        },
        {
          selector: 'node.highlighted',
          style: {
            'border-color': '#fff',
            'border-width': 4,
            'border-opacity': 1,
            'opacity': 1,
            'text-opacity': 1,
            'shadow-blur': 16,
            'shadow-color': ele => getCategoryColor(ele.data('category') || '其他'),
            'shadow-offset-x': 0,
            'shadow-offset-y': 0,
            'transition-property': 'border-color, border-width, border-opacity, opacity, text-opacity, shadow-blur',
            'transition-duration': '0.3s'
          }
        },
        {
          selector: 'edge.dimmed',
          style: {
            'opacity': 0.03,
            'transition-property': 'opacity',
            'transition-duration': '0.3s'
          }
        },
        {
          selector: 'edge.highlighted-edge',
          style: {
            'opacity': 0.9,
            'line-color': 'rgba(148,163,184,0.55)',
            'target-arrow-color': 'rgba(148,163,184,0.4)',
            'transition-property': 'opacity, line-color, target-arrow-color',
            'transition-duration': '0.3s'
          }
        }
      ],
      layout: {
        name: 'cose',
        padding: 36,
        nodeRepulsion: 9000,
        idealEdgeLength: 90,
        edgeElasticity: 120,
        nestingFactor: 5,
        gravity: 35,
        numIter: 1200,
        initialTemp: 220,
        coolingFactor: 0.94,
        minTemp: 1.0,
        animate: true,
        animationDuration: 900,
        animationEasing: 'ease-out'
      },
      minZoom: 0.25,
      maxZoom: 3.5,
      wheelSensitivity: 0.25
    });

    // 入场动画：初始隐藏所有节点和边，布局完成后分批淡入
    cyInstance.nodes().style('opacity', 0);
    cyInstance.edges().style('opacity', 0);

    cyInstance.one('layoutstop', () => {
      const nodes = cyInstance.nodes();
      const batchSize = 3;
      const delay = 35;
      const totalBatches = Math.ceil(nodes.length / batchSize);

      for (let i = 0; i < totalBatches; i++) {
        const batch = nodes.slice(i * batchSize, (i + 1) * batchSize);
        setTimeout(() => {
          batch.animate({
            style: { opacity: 1 },
            duration: 380,
            easing: 'ease-out'
          });
        }, i * delay);
      }

      // 边在所有节点显示完成后淡入
      setTimeout(() => {
        cyInstance.edges().animate({
          style: { opacity: 0.65 },
          duration: 550,
          easing: 'ease-out'
        });
      }, totalBatches * delay + 250);
    });

    // 交互：点击节点高亮关联网络 + 显示详情
    cyInstance.on('tap', 'node', evt => {
      const node = evt.target;
      const neighborhood = node.neighborhood().add(node);

      // 先清除之前的高亮状态
      cyInstance.elements().removeClass('dimmed neighbor highlighted highlighted-edge');

      // 被点击节点高亮
      node.addClass('highlighted');

      // 邻居节点和边高亮
      node.neighborhood().forEach(ele => {
        if (ele.isNode()) ele.addClass('neighbor');
        else ele.addClass('highlighted-edge');
      });

      // 其他所有元素淡化
      cyInstance.elements().not(neighborhood).addClass('dimmed');

      showNodeDetail(node.data(), graphData);
    });

    // 交互：点击空白处恢复 + 隐藏详情
    cyInstance.on('tap', evt => {
      if (evt.target === cyInstance) {
        cyInstance.elements().removeClass('dimmed neighbor highlighted highlighted-edge');
        document.getElementById('graph-detail-card').classList.remove('open');
        cyInstance.userZoomingEnabled(true);
      }
    });

    // 交互：hover tooltip
    let tooltipEl = null;
    cyInstance.on('mouseover', 'node', evt => {
      const node = evt.target;
      const data = node.data();
      const pos = node.renderedPosition();
      const containerRect = container.getBoundingClientRect();

      if (!tooltipEl) {
        tooltipEl = document.createElement('div');
        tooltipEl.className = 'cy-tooltip';
        document.body.appendChild(tooltipEl);
      }

      tooltipEl.innerHTML = `
        <div class="tt-domain">${escapeHtml(data.label)}</div>
        <div class="tt-meta">
          分类：${escapeHtml(data.category || '其他')}<br>
          停留：${formatDuration(data.duration)}<br>
          访问：${data.visitCount} 次
        </div>
      `;
      tooltipEl.style.left = (containerRect.left + pos.x + 20) + 'px';
      tooltipEl.style.top = (containerRect.top + pos.y - 20) + 'px';
      tooltipEl.style.display = 'block';
    });

    cyInstance.on('mouseout', 'node', () => {
      if (tooltipEl) tooltipEl.style.display = 'none';
    });

    // 添加图例
    addGraphLegend(graphData.clusters);

    // 添加缩放控制按钮
    addGraphControls(container);

    // 重新挂载详情抽屉（在 container.innerHTML='' 之前已 detach）
    if (detailDrawer) container.appendChild(detailDrawer);
  }

  function showNodeDetail(data, graphData) {
    const detailCard = document.getElementById('graph-detail-card');
    const detailEl = document.getElementById('graph-node-detail');

    // 找出邻居
    const neighbors = [];
    graphData.edges.forEach(e => {
      if (e.source === data.id) neighbors.push({ domain: e.target, weight: e.weight });
      else if (e.target === data.id) neighbors.push({ domain: e.source, weight: e.weight });
    });
    neighbors.sort((a, b) => b.weight - a.weight);
    const maxNeighborWeight = neighbors.length > 0 ? neighbors[0].weight : 0;

    const color = getCategoryColor(data.category || '其他');

    detailEl.innerHTML = `
      <div class="node-detail-header">
        <div class="node-detail-color" style="background:${color};box-shadow:0 0 10px ${color}"></div>
        <div class="node-detail-title">${escapeHtml(data.label)}</div>
      </div>
      <div class="node-detail-stats">
        <div class="node-detail-stat">
          <span class="value" id="node-detail-duration">0m</span>
          <span class="label">累计停留</span>
        </div>
        <div class="node-detail-stat">
          <span class="value" id="node-detail-visits">0</span>
          <span class="label">访问次数</span>
        </div>
        <div class="node-detail-stat">
          <span class="value">${escapeHtml(data.category || '其他')}</span>
          <span class="label">所属分类</span>
        </div>
      </div>
      ${neighbors.length > 0 ? `
      <div class="node-detail-neighbors">
        <h4>常与此站点一起浏览</h4>
        <div class="neighbor-chart">
          ${neighbors.slice(0, 8).map(n => {
            const neighborNode = graphData.nodes.find(node => node.id === n.domain);
            const catColor = getCategoryColor(neighborNode?.category || '其他');
            const pct = maxNeighborWeight > 0 ? (n.weight / maxNeighborWeight * 100) : 0;
            return `
            <div class="neighbor-bar-item" title="${escapeHtml(n.domain)}">
              <span class="neighbor-bar-label">${escapeHtml(n.domain.replace(/^www\./, ''))}</span>
              <div class="neighbor-bar-track">
                <div class="neighbor-bar-fill" data-target-width="${pct}" style="width:0%;background:${catColor}"></div>
                <span class="neighbor-bar-value">${n.weight}</span>
              </div>
            </div>
            `;
          }).join('')}
        </div>
      </div>
      ` : ''}
    `;

    // 数字指标增长动画
    const durationEl = document.getElementById('node-detail-duration');
    const visitsEl = document.getElementById('node-detail-visits');
    if (durationEl) animateDuration(durationEl, data.duration);
    if (visitsEl) animateNumber(visitsEl, data.visitCount);

    // 邻居柱状图增长动画
    requestAnimationFrame(() => {
      document.querySelectorAll('.neighbor-bar-fill').forEach(bar => {
        bar.style.width = bar.dataset.targetWidth + '%';
      });
    });

    // 显示 AI 解读区域并清空之前内容
    const aiInsightEl = document.getElementById('graph-node-ai-insight');
    const aiInsightContent = document.getElementById('node-ai-insight-content');
    if (aiInsightEl) {
      aiInsightEl.classList.remove('hidden');
      aiInsightEl.dataset.domain = data.id;
    }
    if (aiInsightContent) aiInsightContent.innerHTML = '<span class="ai-hint-text">点击右侧按钮生成 AI 解读</span>';

    detailCard.classList.add('open');
    // 抽屉打开时禁用 Cytoscape 缩放，避免抽屉内滚动触发图谱缩放
    if (cyInstance) cyInstance.userZoomingEnabled(false);
  }

  function addGraphLegend(clusters) {
    // 清除旧图例
    const old = document.querySelector('.graph-legend');
    if (old) old.remove();

    const container = document.getElementById('graph-container');
    const legend = document.createElement('div');
    legend.className = 'graph-legend';

    Object.entries(clusters).forEach(([cat, count]) => {
      const color = getCategoryColor(cat);
      legend.innerHTML += `
        <div class="graph-legend-item" data-cat="${escapeAttr(cat)}" title="点击高亮该分类">
          <div class="graph-legend-dot" style="background:${color};box-shadow:0 0 6px ${color}"></div>
          <span>${escapeHtml(cat)} (${count})</span>
        </div>
      `;
    });

    container.appendChild(legend);

    // v1.4.0 图例点击筛选：高亮该分类，暗化其他
    let legendFilterActive = null;
    legend.querySelectorAll('.graph-legend-item').forEach(item => {
      item.addEventListener('click', () => {
        const cat = item.dataset.cat;
        if (!cyInstance) return;
        if (legendFilterActive === cat) {
          // 取消筛选
          cyInstance.elements().removeClass('dimmed');
          legendFilterActive = null;
          legend.querySelectorAll('.graph-legend-item').forEach(i => i.classList.remove('legend-dimmed'));
        } else {
          // 高亮该分类
          cyInstance.nodes().forEach(n => {
            if ((n.data('category') || '其他') !== cat) n.addClass('dimmed');
            else n.removeClass('dimmed');
          });
          cyInstance.edges().addClass('dimmed');
          legendFilterActive = cat;
          legend.querySelectorAll('.graph-legend-item').forEach(i => {
            i.classList.toggle('legend-dimmed', i !== item);
          });
        }
      });
    });
  }

  function addGraphControls(container) {
    const oldControls = container.querySelector('.graph-controls');
    if (oldControls) oldControls.remove();

    const controls = document.createElement('div');
    controls.className = 'graph-controls';
    controls.innerHTML = `
      <button class="graph-control-btn" title="放大">+</button>
      <button class="graph-control-btn" title="缩小">−</button>
      <button class="graph-control-btn" title="适配视图">⟲</button>
    `;

    const [zoomIn, zoomOut, fit] = controls.querySelectorAll('.graph-control-btn');
    zoomIn.addEventListener('click', () => { if (cyInstance) cyInstance.zoom(cyInstance.zoom() * 1.25); });
    zoomOut.addEventListener('click', () => { if (cyInstance) cyInstance.zoom(cyInstance.zoom() * 0.8); });
    fit.addEventListener('click', () => { if (cyInstance) cyInstance.fit(null, 40); });

    container.appendChild(controls);
  }

  // ==================== AI 知识图谱功能 ====================

  let currentGraphData = null;

  // AI 图谱洞察报告（已合并路径分析）
  async function generateGraphInsight() {
    if (!currentGraphData || currentGraphData.totalNodes === 0) {
      showToast('暂无图谱数据', 'error');
      return;
    }
    const btn = document.getElementById('btn-ai-insight');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('loading');

    openAiModal('✨ AI 图谱洞察');

    // 获取原始 sessions 用于路径挖掘
    const end = new Date(currentGraphDate);
    const dates = [];
    for (let i = 6; i >= 0; i--) dates.push(formatDate(addDays(end, -i)));
    const allSessions = [];
    for (const d of dates) {
      const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: d });
      if (sessions) allSessions.push(...sessions);
    }

    const frequentPaths = mineFrequentPaths(allSessions, 2, 4);

    const contextSwitchPatterns = [];
    for (let i = 1; i < allSessions.length; i++) {
      const prevCat = normalizeCategory(allSessions[i - 1].category);
      const currCat = normalizeCategory(allSessions[i].category);
      if (prevCat && currCat && prevCat !== currCat) {
        const key = `${prevCat} → ${currCat}`;
        const existing = contextSwitchPatterns.find(p => p.path === key);
        if (existing) existing.count++;
        else contextSwitchPatterns.push({ path: key, count: 1 });
      }
    }
    contextSwitchPatterns.sort((a, b) => b.count - a.count);

    const topNodes = currentGraphData.nodes
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 8)
      .map(n => ({ domain: n.id, duration: formatDuration(n.duration), visits: n.visitCount, category: n.category }));

    const topEdges = currentGraphData.edges
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 8)
      .map(e => ({ source: e.source, target: e.target, weight: e.weight }));

    const prompt = `你是一位数字行为分析专家。请根据以下用户的浏览知识图谱数据，生成一份精炼的综合洞察报告。

【数据概览】
知识节点数: ${currentGraphData.totalNodes} 个
关联路径数: ${currentGraphData.totalEdges} 条
图谱密度: ${(currentGraphData.totalEdges / (currentGraphData.totalNodes * (currentGraphData.totalNodes - 1) / 2)).toFixed(3)}
聚类分布: ${JSON.stringify(currentGraphData.clusters)}

【核心节点】（停留时间最长）
${topNodes.map(n => `- ${n.domain} [${n.category}] 停留${n.duration} 访问${n.visits}次`).join('\n')}

【核心跳转路径】（频次最高）
${topEdges.map(e => `- ${e.source} ↔ ${e.target} (${e.weight}次)`).join('\n')}

【信息枢纽】（连接数最多的节点）
${currentGraphData.hubNodes.map(n => `- ${n.id} (连接${n.degree}个节点)`).join('\n')}

${frequentPaths.length > 0 ? `
【高频浏览路径】（按跳转频次排序）
${frequentPaths.map(p => `- ${p.path} (${p.count}次)`).join('\n')}
` : ''}

${contextSwitchPatterns.length > 0 ? `
【跨分类切换模式】
${contextSwitchPatterns.slice(0, 6).map(p => `- ${p.path} (${p.count}次)`).join('\n')}
` : ''}

请从以下维度进行分析，用中文输出，语气亲切自然。请使用 Markdown 格式返回，适当使用标题、列表等排版。
1. 【网络健康度】这个知识网络是紧密连接还是松散分布？说明了什么？
2. 【关注焦点】当前最突出的知识领域是什么？时间投入是否合理？
3. 【核心链路】最常出现的浏览路径和工作流是什么？反映了什么样的工作/学习习惯？
4. 【效率损耗】有没有频繁的上下文切换或打断模式？
5. 【异常信号】有没有值得关注的现象？
6. 【优化建议】给出 2-3 条具体、可执行的改进建议

总字数控制在 350-450 字，避免泛泛而谈，要有数据支撑。`;

    try {
      for await (const chunk of callAIStream([
        { role: 'system', content: '你是一位数字行为分析专家，擅长从浏览数据中发现行为模式和优化空间。' },
        { role: 'user', content: prompt }
      ])) {
        appendAiResult(chunk);
      }
      finishAiResult();
    } catch (err) {
      handleAiError(err, '生成失败');
    } finally {
      btn.disabled = false;
      btn.classList.remove('loading');
    }
  }

  // AI 智能节点解读
  async function generateNodeAIInsight() {
    const domain = document.getElementById('graph-node-ai-insight')?.dataset.domain;
    if (!domain || !currentGraphData) {
      showToast('请先选择一个节点', 'error');
      return;
    }

    const btn = document.getElementById('btn-node-ai-insight');
    if (btn.disabled) return;
    btn.disabled = true;
    setBtnIcon(btn, 'refresh', 16, 'icon-spin');

    const nodeData = currentGraphData.nodes.find(n => n.id === domain);
    if (!nodeData) {
      showToast('节点数据不存在', 'error');
      btn.disabled = false;
      setBtnIcon(btn, 'sparkles', 16);
      return;
    }

    const neighbors = currentGraphData.edges
      .filter(e => e.source === domain || e.target === domain)
      .map(e => {
        const neighborDomain = e.source === domain ? e.target : e.source;
        const neighborNode = currentGraphData.nodes.find(n => n.id === neighborDomain);
        return { domain: neighborDomain, weight: e.weight, category: neighborNode?.category || '其他' };
      })
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 6);

    const prompt = `你正在分析一个用户的个人知识网络中的特定节点。

【目标节点】
域名: ${nodeData.id}
分类: ${nodeData.category || '其他'}
累计停留: ${formatDuration(nodeData.duration)}
访问次数: ${nodeData.visitCount}次

【邻居节点】（与该节点跳转关联最紧密的网站）
${neighbors.map(n => `- ${n.domain} [${n.category}] 关联${n.weight}次`).join('\n')}

【网络上下文】
全图平均停留时长: ${formatDuration(currentGraphData.avgDuration)}
全图平均连接数: ${currentGraphData.avgDegree.toFixed(1)}

请用 2-3 句话解读这个节点在用户知识网络中的角色。请使用 Markdown 格式返回，可以适当使用加粗等格式。
- 它在网络中的地位（中心枢纽 / 边缘探索 / 中转站）
- 它和邻居的关系说明了什么使用模式
- 给出一条具体的使用建议

语气轻松自然，避免过度解读。如果数据不足，简短说明即可。`;

    const contentEl = document.getElementById('node-ai-insight-content');
    contentEl.innerHTML = '<span class="ai-hint-text">AI 思考中...</span>';

    let rawText = '';
    try {
      for await (const chunk of callAIStream([
        { role: 'system', content: '你是一位效率分析专家，擅长从浏览行为中发现工作模式和优化空间。' },
        { role: 'user', content: prompt }
      ])) {
        rawText += chunk;
        contentEl.textContent = rawText;
      }
      // 流式完成后渲染 Markdown（DOMPurify 清洗，防 XSS）
      const rawHtml = typeof marked !== 'undefined' ? marked.parse(rawText) : escapeHtml(rawText);
      const safeHtml = (typeof DOMPurify !== 'undefined')
        ? DOMPurify.sanitize(rawHtml, { USE_PROFILES: { html: true } })
        : rawHtml;
      contentEl.innerHTML = `<div class="markdown-body">${safeHtml}</div>`;
    } catch (err) {
      if (err.name === 'AbortError') {
        contentEl.innerHTML = '<span class="ai-hint-text">已取消</span>';
      } else {
        contentEl.innerHTML = `<span class="ai-error-text">生成失败：${escapeHtml(err.message)}</span>`;
      }
    } finally {
      btn.disabled = false;
      setBtnIcon(btn, 'sparkles', 16);
    }
  }

  // 浏览路径挖掘（本地算法）
  function mineFrequentPaths(sessions, minSupport = 2, maxLength = 4) {
    if (!sessions || sessions.length < 2) return [];
    const paths = [];
    const domainSeq = sessions.map(s => s.domain).filter(Boolean);
    for (let len = 2; len <= maxLength; len++) {
      const freq = {};
      for (let i = 0; i <= domainSeq.length - len; i++) {
        const path = domainSeq.slice(i, i + len);
        // 去重连续相同域名
        const deduped = path.filter((d, idx) => idx === 0 || d !== path[idx - 1]);
        if (deduped.length < 2) continue;
        const key = deduped.join(' → ');
        freq[key] = (freq[key] || 0) + 1;
      }
      Object.entries(freq).forEach(([path, count]) => {
        if (count >= minSupport) paths.push({ path, count, length: len });
      });
    }
    return paths.sort((a, b) => b.count - a.count).slice(0, 12);
  }

  // 图谱导读：一次性引导 + 折叠交互
  (async function initGraphGuide() {
    const guideCard = document.getElementById('graph-guide-card');
    const guideToggle = document.getElementById('graph-guide-toggle');
    if (!guideCard || !guideToggle) return;

    // v1.4.0: 使用 chrome.storage 判断是否已看过导读
    const result = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'graphGuideSeen' });
    if (result?.value) {
      guideCard.classList.add('collapsed');
      guideCard.classList.add('guide-seen');
    }

    guideToggle.addEventListener('click', () => {
      guideCard.classList.toggle('collapsed');
    });

    // 添加"不再提示"按钮
    const guideBody = document.getElementById('graph-guide-body');
    if (guideBody && !guideBody.querySelector('.guide-dismiss-btn')) {
      const dismissBtn = document.createElement('button');
      dismissBtn.className = 'guide-dismiss-btn btn-text';
      dismissBtn.textContent = '不再提示';
      dismissBtn.style.cssText = 'display:block;margin-top:12px;color:var(--color-text-tertiary);font-size:12px;';
      dismissBtn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: 'setSetting', key: 'graphGuideSeen', value: true });
        guideCard.classList.add('collapsed');
        guideCard.classList.add('guide-seen');
      });
      guideBody.appendChild(dismissBtn);
    }
  })();

  // 域名管理导读：折叠 + 不再提示
  (async function initSitesGuide() {
    const guideCard = document.getElementById('sites-guide-card');
    const guideToggle = document.getElementById('sites-guide-toggle');
    if (!guideCard || !guideToggle) return;

    const result = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'sitesGuideSeen' });
    if (result?.value) {
      guideCard.classList.add('collapsed');
      guideCard.classList.add('guide-seen');
    }

    guideToggle.addEventListener('click', () => {
      guideCard.classList.toggle('collapsed');
    });

    const guideBody = document.getElementById('sites-guide-body');
    if (guideBody && !guideBody.querySelector('.guide-dismiss-btn')) {
      const dismissBtn = document.createElement('button');
      dismissBtn.className = 'guide-dismiss-btn btn-text';
      dismissBtn.textContent = '不再提示';
      dismissBtn.style.cssText = 'display:block;margin-top:12px;color:var(--color-text-tertiary);font-size:12px;';
      dismissBtn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: 'setSetting', key: 'sitesGuideSeen', value: true });
        guideCard.classList.add('collapsed');
        guideCard.classList.add('guide-seen');
      });
      guideBody.appendChild(dismissBtn);
    }
  })();

  // ==================== 今日印记 Badge ====================

  async function generateDailyBadge(dateStr) {
    // 1. 获取当日数据（stats 已由 background.js 按统一口径预聚合）
    const [{ stats }, { sessions }] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: dateStr }),
      chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr })
    ]);

    if (!sessions || sessions.length === 0) {
      showToast('当日无浏览数据，无法生成印记', 'error');
      return;
    }

    // 2. 计算指标（与 dailyStats 口径对齐：60min 封顶 + 12h 过滤）
    const validSessions = sessions.filter(s =>
      s.duration > 0 && s.duration <= MAX_SESSION_DURATION_MS
    );

    // 核心数字优先使用 stats 预聚合值，确保与概览页一致
    const totalDuration = stats?.totalDuration || validSessions.reduce((s, x) => s + Math.min(x.duration || 0, SESSION_CAP_MS), 0);
    const domainCount = stats?.domainCount || new Set(validSessions.map(s => s.domain).filter(Boolean)).size;
    const pageCount = stats?.pageCount || 0;

    const catMap = {};
    validSessions.forEach(s => {
      const cat = normalizeCategory(s.category);
      catMap[cat] = (catMap[cat] || 0) + Math.min(s.duration || 0, SESSION_CAP_MS);
    });
    const topCat = Object.entries(catMap).sort((a, b) => b[1] - a[1])[0]?.[0] || '其他';

    const hourMap = {};
    validSessions.forEach(s => {
      const effDur = Math.min(s.duration || 0, SESSION_CAP_MS);
      const byHour = splitDurationByHour(s.startTime, effDur);
      Object.entries(byHour).forEach(([h, ms]) => {
        hourMap[h] = (hourMap[h] || 0) + ms;
      });
    });
    const peakHour = Object.entries(hourMap).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

    const depthSessions = validSessions.filter(s => (s.maxScrollDepth || 0) > 0);
    const avgDepth = depthSessions.length > 0
      ? Math.round(depthSessions.reduce((sum, s) => sum + (s.maxScrollDepth || 0), 0) / depthSessions.length)
      : 0;

    // 热门站点 Top3（优先使用 stats.topDomains，已按统一口径聚合，duration 单位为毫秒）
    const topDomains = (stats?.topDomains || []).slice(0, 3).map(d => ({
      domain: d.domain,
      duration: d.duration
    }));
    if (topDomains.length === 0) {
      const domainDurations = {};
      validSessions.forEach(s => {
        const d = s.domain || '未知';
        domainDurations[d] = (domainDurations[d] || 0) + Math.min(s.duration || 0, SESSION_CAP_MS);
      });
      Object.entries(domainDurations)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .forEach(([domain, duration]) => topDomains.push({ domain, duration }));
    }

    // 3. 生成金句（AI 优先，离线兜底）
    const badgeData = {
      date: dateStr,
      totalDuration,
      domainCount,
      pageCount,
      catMap,
      topCat,
      peakHour,
      avgDepth,
      hourMap,
      topDomains
    };
    badgeData.quote = await generateBadgeQuote(badgeData);

    // 4. 渲染 Badge DOM
    renderBadgePreview(badgeData);

    // 4. 生成图片
    const previewEl = document.getElementById('badge-preview');
    try {
      showToast('正在生成高清印记...', 'info');
      const dataUrl = await htmlToImage.toPng(previewEl, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: null
      });

      // 5. 触发下载
      const link = document.createElement('a');
      link.download = `trace-badge-${dateStr}.png`;
      link.href = dataUrl;
      link.click();
      showToast('今日印记已生成！', 'success');
    } catch (err) {
      console.error('[Badge] 生成失败:', err);
      showToast('印记生成失败，请重试', 'error');
    }
  }

  function renderBadgePreview(data) {
    const container = document.getElementById('badge-preview');

    // 日期格式化
    const d = new Date(data.date);
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const dateLabel = `${data.date.replace(/-/g, '.')} · ${weekdays[d.getDay()]}`;

    // 时长拆分（大数字 + 单位）
    const totalS = Math.round(data.totalDuration / 1000);
    const h = Math.floor(totalS / 3600);
    const m = Math.floor((totalS % 3600) / 60);
    const heroNumber = h > 0 ? String(h) : String(m);
    const heroUnit = h > 0 ? `h ${m}m` : 'm';

    // 分类条数据（取前4，其余归其他）
    const catEntries = Object.entries(data.catMap).sort((a, b) => b[1] - a[1]);
    let displayCats = catEntries.slice(0, 4);
    if (catEntries.length > 4) {
      const otherDuration = catEntries.slice(4).reduce((s, [, v]) => s + v, 0);
      displayCats.push(['其他', otherDuration]);
    }
    const totalCatDuration = displayCats.reduce((s, [, v]) => s + v, 0);

    const catBarHtml = displayCats.map(([cat, duration]) => {
      const pct = totalCatDuration > 0 ? Math.round((duration / totalCatDuration) * 100) : 0;
      const color = getCategoryColor(cat);
      return `<div class="badge-cat-segment" style="width:${pct}%;background:${color};"></div>`;
    }).join('');

    const catLegendHtml = displayCats.map(([cat, duration]) => {
      const pct = totalCatDuration > 0 ? Math.round((duration / totalCatDuration) * 100) : 0;
      const color = getCategoryColor(cat);
      return `
        <div class="badge-cat-legend-item">
          <div class="badge-cat-legend-dot" style="background:${color};"></div>
          <span>${escapeHtml(cat)} ${pct}%</span>
        </div>
      `;
    }).join('');

    // 24小时热力条
    const maxHourVal = Math.max(...Object.values(data.hourMap), 1);
    const heatCells = Array.from({ length: 24 }, (_, i) => {
      const val = data.hourMap[i] || 0;
      const heightPct = Math.round((val / maxHourVal) * 100);
      const isPeak = String(i) === String(data.peakHour);
      return `<div class="badge-heat-cell ${isPeak ? 'active' : ''}" style="height:${Math.max(heightPct, 8)}%;"></div>`;
    }).join('');

    // 阅读深度
    const depthDeg = Math.round(data.avgDepth * 3.6);

    // 金句（由 generateDailyBadge 提前生成）
    const quote = data.quote || '探索不止，发现无限';

    // 热门站点 HTML
    const topDomainsHtml = (data.topDomains || []).map((item, i) => {
      const ds = Math.round(item.duration / 1000);
      const dm = Math.floor(ds / 60);
      const dh = Math.floor(ds / 3600);
      const timeStr = dh > 0 ? `${dh}h${Math.floor((ds % 3600) / 60)}m` : `${dm}m`;
      const themeColor = getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim() || '#FFE600';
      const themeColorRgb = getComputedStyle(document.documentElement).getPropertyValue('--theme-color-rgb').trim() || '255, 230, 0';
      const rankOpacities = ['0.25', '0.18', '0.12'];
      return `
        <div class="badge-domain-item">
          <div class="badge-domain-rank" style="background:rgba(${themeColorRgb},${rankOpacities[i] || '0.1'});color:${themeColor};">${i + 1}</div>
          <div class="badge-domain-name">${escapeHtml(item.domain)}</div>
          <div class="badge-domain-time">${timeStr}</div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="badge-content">
        <div class="badge-header">
          <div class="badge-brand">
            <div class="badge-brand-icon">T</div>
            <div class="badge-brand-text">Trace</div>
          </div>
          <div class="badge-date">${dateLabel}</div>
        </div>

        <div class="badge-title">今日浏览印记</div>
        <div class="badge-subtitle">记录你的数字足迹</div>

        <div class="badge-hero">
          <span class="badge-hero-number">${heroNumber}</span><span class="badge-hero-unit">${heroUnit}</span>
          <div class="badge-hero-meta">浏览 ${data.domainCount} 网站 · ${data.pageCount} 页面</div>
        </div>

        <div class="badge-section">
          <div class="badge-section-label">今日分类分布</div>
          <div class="badge-cat-bar">${catBarHtml}</div>
          <div class="badge-cat-legend">${catLegendHtml}</div>
        </div>

        <div class="badge-section">
          <div class="badge-section-label">24小时活跃分布</div>
          <div class="badge-heatmap">${heatCells}</div>
          <div class="badge-heat-labels"><span>00:00</span><span>12:00</span><span>23:00</span></div>
          <div class="badge-peak-hour">活跃高峰：${String(data.peakHour).padStart(2, '0')}:00</div>
        </div>

        <div class="badge-section">
          <div class="badge-section-label">阅读深度</div>
          <div class="badge-depth-wrap">
            <div class="badge-depth-ring" style="--depth-deg:${depthDeg}deg;">
              <span class="badge-depth-value">${data.avgDepth}%</span>
            </div>
            <div class="badge-depth-info">
              <div class="badge-depth-title">平均滚动深度</div>
              <div class="badge-depth-desc">今日浏览页面的平均滚动深度</div>
            </div>
          </div>
        </div>

        <div class="badge-section">
          <div class="badge-section-label">热门站点 Top3</div>
          <div class="badge-domain-list">${topDomainsHtml}</div>
        </div>

        <div class="badge-quote">
          <div class="badge-quote-text">"${quote}"</div>
          <div class="badge-quote-tag"># ${data.topCat}日</div>
        </div>

        <div class="badge-footer">
          <div class="badge-footer-brand">
            <div class="badge-footer-icon">T</div>
            <div class="badge-footer-text">Trace</div>
          </div>
          <div class="badge-footer-slogan">记录每一次专注</div>
        </div>
      </div>
    `;
  }

  // 离线金句库（每个分类多条，随机选取）
  const OFFLINE_QUOTES = {
    '工作': ['高效专注，游刃有余', '今日工作，扎实有力', '忙有所获，行有所成'],
    '学习': ['今日所学，皆为来日之基', '学海无涯，日进一寸', '蓄力成长，不负时光'],
    '开发': ['代码是今日的主旋律', '键盘敲击出今日节奏', '构建不止，代码不息'],
    '娱乐': ['劳逸结合，自在从容', '放松片刻，乐在其中', '偷得浮生半日闲'],
    '社交': ['连接世界，分享每一刻', '人来人往，皆是风景', '在交流中遇见共鸣'],
    '新闻': ['眼观六路，知天下事', '信息洪流中保持清醒', '今日事，今日知'],
    '购物': ['精挑细选，理性消费', '有所选，有所不选', '理性下单，快乐收货'],
    'AI': ['与 AI 深度对话的一天', '人机协作，探索边界', '智能为伴，效率倍增'],
    '文档': ['在知识的海洋里深潜', '文档为舟，渡向深处', '深耕细读，方见真章'],
    '监控': ['稳如磐石，洞察秋毫', '守护稳定，洞悉一切', '监控如眼，警觉如猫'],
    '其他': ['探索不止，发现无限', '每一步都是新的风景', '今日足迹，皆是故事']
  };

  /**
   * 生成今日印记金句
   * - AI 已开启且配置：调用 AI 按今日数据生成 ≤20 字文案
   * - 否则：从离线金句库按主分类随机选取
   */
  async function generateBadgeQuote(data) {
    // AI 路径
    if (aiEnabled) {
      try {
        const totalMin = Math.round((data.totalDuration || 0) / 60000);
        const topCat = data.topCat || '其他';
        const peakHour = data.peakHour && data.peakHour !== '-' ? `${data.peakHour}时` : '未知';
        const depth = data.avgDepth || 0;
        const topSite = data.topDomains?.[0]?.domain || '未知';

        const prompt = `你是一位文案大师。请根据以下今日浏览数据，生成一句20字以内的中文金句，概括这一天。
要求：
- 20字以内，不含引号、标点结尾
- 有温度、有画面感，不要口号感
- 不要出现具体数字

今日数据：
- 总浏览时长：${totalMin}分钟
- 主分类：${topCat}
- 最活跃时段：${peakHour}
- 平均阅读深度：${depth}%
- 最常访问站点：${topSite}
- 访问页面数：${data.pageCount || 0}

只输出金句本身，不要任何解释。`;

        const result = await callAIOnce(
          [{ role: 'user', content: prompt }],
          { maxTokens: 60, temperature: 0.8 }
        );
        // 清理：去引号、去换行、截断
        const cleaned = result.trim().replace(/["""''\n]/g, '').slice(0, 20);
        if (cleaned.length > 0) return cleaned;
      } catch (err) {
        console.warn('[Trace Badge] AI 生成金句失败，使用离线兜底:', err.message);
      }
    }

    // 离线路径：按主分类随机选取
    const pool = OFFLINE_QUOTES[data.topCat] || OFFLINE_QUOTES['其他'];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // 绑定触发按钮
  const btnGenerateBadge = document.getElementById('btn-generate-badge');
  if (btnGenerateBadge) {
    btnGenerateBadge.addEventListener('click', async () => {
      if (btnGenerateBadge.disabled) return;
      btnGenerateBadge.disabled = true;
      btnGenerateBadge.classList.add('btn-loading');
      const originalHTML = btnGenerateBadge.innerHTML;
      btnGenerateBadge.innerHTML = '<span class="btn-spinner"></span> 生成中...';
      try {
        await generateDailyBadge(formatDate(currentDate));
      } finally {
        btnGenerateBadge.innerHTML = originalHTML;
        btnGenerateBadge.disabled = false;
        btnGenerateBadge.classList.remove('btn-loading');
        if (window.TraceIcons) window.TraceIcons.renderAll();
      }
    });
  }

})();
