/**
 * Trace Popup 交互与渲染 — v1.4.0
 */

(function () {
  'use strict';

  // ==================== 常量 ====================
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

  function getCategoryColor(category) {
    // 优先读取用户在 Dashboard 设置的自定义颜色，保持与 Dashboard 一致
    const customColor = customCategoryColors[category];
    if (customColor) return customColor;
    const token = CATEGORY_TOKEN_MAP[category];
    if (token) return `var(${token})`;
    // 自定义分类：基于 HSL 生成
    let hash = 0;
    for (let i = 0; i < category.length; i++) {
      hash = category.charCodeAt(i) + ((hash << 5) - hash);
    }
    const hue = Math.abs(hash % 360);
    return `hsl(${hue}, 55%, 58%)`;
  }

  // 用户自定义分类颜色映射（category -> color），从分类规则加载
  const customCategoryColors = {};

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : String(text);
    return div.innerHTML;
  }

  // ==================== DOM 引用 ====================
  const els = {
    loading: document.getElementById('loading-state'),
    main: document.getElementById('main-content'),
    empty: document.getElementById('empty-state'),
    totalDuration: document.getElementById('total-duration'),
    domainCount: document.getElementById('domain-count'),
    pageCount: document.getElementById('page-count'),
    donutChart: document.getElementById('donut-chart'),
    topCategoryPercent: document.getElementById('top-category-percent'),
    topCategoryName: document.getElementById('top-category-name'),
    categoryLegend: document.getElementById('category-legend'),
    topDomainsList: document.getElementById('top-domains-list'),
    activityCurve: document.getElementById('activity-curve'),
    btnTheme: document.getElementById('btn-theme'),
    btnDashboard: document.getElementById('btn-dashboard'),
    btnOpenDashboard: document.getElementById('btn-open-dashboard'),
    btnAiDay: document.getElementById('btn-ai-day'),
  };

  // ==================== 工具函数 ====================

  function formatDuration(ms) {
    const seconds = Math.round(ms / 1000);
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }

  function animateNumber(el, targetMs, duration) {
    const dur = duration || 800;
    const start = performance.now();
    const easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };

    function step(now) {
      const elapsed = now - start;
      const progress = Math.min(elapsed / dur, 1);
      const eased = easeOut(progress);
      el.textContent = formatDuration(targetMs * eased);
      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        el.textContent = formatDuration(targetMs);
      }
    }
    requestAnimationFrame(step);
  }

  function applyThemeColor(color) {
    const root = document.documentElement;
    const isLight = root.getAttribute('data-theme') === 'light';
    // 浅色主题下品牌色调暗一档，黄字/图标在白底才清晰
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(color || '');
    let effective = color;
    if (m && isLight) {
      const dim = v => Math.max(0, v - 70).toString(16).padStart(2, '0');
      effective = '#' + dim(parseInt(m[1], 16)) + dim(parseInt(m[2], 16)) + dim(parseInt(m[3], 16));
    }
    root.style.setProperty('--theme-color', effective);
    root.style.setProperty('--color-brand', effective);
    const em = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(effective || '');
    if (em) {
      const r = parseInt(em[1], 16), g = parseInt(em[2], 16), b = parseInt(em[3], 16);
      root.style.setProperty('--theme-color-rgb', `${r}, ${g}, ${b}`);
      root.style.setProperty('--color-brand-subtle', `rgba(${r}, ${g}, ${b}, 0.14)`);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      root.style.setProperty('--color-brand-on', lum > 0.6 ? '#121212' : '#FFFFFF');
    }
  }

  // ==================== 渲染函数 ====================

  function renderOverview(stats) {
    if (!stats) return;
    animateNumber(els.totalDuration, stats.totalDuration || 0);
    els.domainCount.textContent = `${stats.domainCount || 0} 个网站`;
    els.pageCount.textContent = `${stats.pageCount || 0} 个页面`;
  }

  function renderDonutChart(categoryBreakdown, totalDuration) {
    const svg = els.donutChart;
    // 清除旧的扇形（保留前两个 circle）
    while (svg.children.length > 2) {
      svg.removeChild(svg.lastChild);
    }

    if (!categoryBreakdown || totalDuration === 0) {
      els.topCategoryPercent.textContent = '0%';
      els.topCategoryName.textContent = '-';
      els.categoryLegend.innerHTML = '';
      return;
    }

    const entries = Object.entries(categoryBreakdown)
      .map(function (entry) { return { name: entry[0], duration: entry[1], percent: entry[1] / totalDuration }; })
      .sort(function (a, b) { return b.duration - a.duration; });

    const circumference = 2 * Math.PI * 40;
    let offset = 0;

    entries.forEach(function (item) {
      const dash = item.percent * circumference;
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', '50');
      circle.setAttribute('cy', '50');
      circle.setAttribute('r', '40');
      circle.setAttribute('fill', 'none');
      circle.setAttribute('stroke', getCategoryColor(item.name));
      circle.setAttribute('stroke-width', '12');
      circle.setAttribute('stroke-dasharray', `${dash} ${circumference - dash}`);
      circle.setAttribute('stroke-dashoffset', -offset);
      circle.setAttribute('stroke-linecap', 'butt');
      svg.appendChild(circle);
      offset += dash;
    });

    // 中心文字：最大分类
    const top = entries[0];
    els.topCategoryPercent.textContent = `${Math.round(top.percent * 100)}%`;
    els.topCategoryName.textContent = top.name;

    // 图例（最多显示4个）
    const shown = entries.slice(0, 4);
    const hidden = entries.length - 4;
    let legendHTML = shown.map(function (item) {
      return `<div class="legend-item">
        <span class="legend-dot" style="background:${getCategoryColor(item.name)}"></span>
        <span class="legend-name">${escapeHtml(item.name)}</span>
        <span class="legend-percent">${Math.round(item.percent * 100)}%</span>
      </div>`;
    }).join('');
    if (hidden > 0) {
      legendHTML += `<div class="legend-item"><span class="legend-name" style="color:var(--color-text-tertiary)">+${hidden} 项</span></div>`;
    }
    els.categoryLegend.innerHTML = legendHTML;
  }

  function renderTopDomains(topDomains) {
    if (!topDomains || topDomains.length === 0) {
      els.topDomainsList.innerHTML = '<li class="domain-item"><span style="color:var(--color-text-tertiary)">暂无数据</span></li>';
      return;
    }

    // Top 3 only
    els.topDomainsList.innerHTML = topDomains.slice(0, 3).map(function (d, i) {
      const color = getCategoryColor(d.category || '其他');
      const rankClass = i < 3 ? 'top3' : '';
      const faviconHtml = d.favicon
        ? `<img src="${d.favicon}" class="domain-favicon" alt="">`
        : `<span class="domain-favicon" style="font-size:8px">${d.domain[0] ? d.domain[0].toUpperCase() : '?'}</span>`;

      return `
        <li class="domain-item">
          <span class="domain-rank ${rankClass}">${i + 1}</span>
          ${faviconHtml}
          <span class="domain-name">${escapeHtml(d.domain)}</span>
          <span class="domain-duration">${formatDuration(d.duration)}</span>
          <span class="domain-tag" style="background:${color}22;color:${color}">${escapeHtml(d.category || '其他')}</span>
        </li>
      `;
    }).join('');
  }

  // ==================== 活跃曲线 ====================

  let activityChart = null;

  function renderActivityCurve(hourlyDistribution) {
    if (!els.activityCurve || typeof Chart === 'undefined') return;

    // 销毁旧实例
    if (activityChart) {
      activityChart.destroy();
      activityChart = null;
    }

    const raw = Array.isArray(hourlyDistribution) ? hourlyDistribution : new Array(24).fill(0);
    // 秒 → 分钟
    const minutes = raw.map(function (s) { return Math.round((s || 0) / 60); });
    const maxVal = Math.max.apply(null, minutes.concat([1]));
    const brandColor = getComputedStyle(document.documentElement).getPropertyValue('--color-brand').trim() || '#FFE600';
    const brandRgb = getComputedStyle(document.documentElement).getPropertyValue('--theme-color-rgb').trim() || '255, 230, 0';
    const textTertiary = getComputedStyle(document.documentElement).getPropertyValue('--color-text-tertiary').trim() || 'rgba(148,163,184,0.5)';
    const borderSubtle = getComputedStyle(document.documentElement).getPropertyValue('--color-border-subtle').trim() || 'rgba(255,255,255,0.06)';
    const bgSurface = getComputedStyle(document.documentElement).getPropertyValue('--color-bg-surface').trim() || '#0f1729';

    // 当前小时高亮
    const currentHour = new Date().getHours();

    activityChart = new Chart(els.activityCurve, {
      type: 'line',
      data: {
        labels: Array.from({ length: 24 }, function (_, i) { return i; }),
        datasets: [{
          data: minutes,
          borderColor: brandColor,
          backgroundColor: 'rgba(' + brandRgb + ', 0.12)',
          fill: true,
          tension: 0.4,
          borderWidth: 1.5,
          pointRadius: minutes.map(function (_, i) { return i === currentHour ? 3 : 0; }),
          pointBackgroundColor: brandColor,
          pointBorderColor: bgSurface,
          pointBorderWidth: 1.5,
          pointHoverRadius: 4,
          pointHoverBackgroundColor: brandColor,
          pointHoverBorderColor: '#fff',
          pointHoverBorderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 600 },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: bgSurface,
            titleColor: '#fff',
            bodyColor: 'rgba(255,255,255,0.8)',
            borderColor: borderSubtle,
            borderWidth: 1,
            padding: 8,
            cornerRadius: 6,
            displayColors: false,
            callbacks: {
              title: function (items) { return items[0].dataIndex + ':00 - ' + items[0].dataIndex + ':59'; },
              label: function (ctx) { return ctx.parsed.y + ' 分钟'; }
            }
          }
        },
        scales: {
          x: {
            ticks: {
              color: textTertiary,
              font: { size: 9 },
              maxTicksLimit: 7,
              callback: function (val, idx) {
                const h = this.getLabelForValue(val);
                return idx % 4 === 0 ? h + '时' : '';
              }
            },
            grid: { color: borderSubtle, drawTicks: false },
            border: { display: false }
          },
          y: {
            beginAtZero: true,
            max: Math.ceil(maxVal * 1.2),
            ticks: {
              color: textTertiary,
              font: { size: 9 },
              maxTicksLimit: 3,
              callback: function (val) { return val + 'm'; }
            },
            grid: { color: borderSubtle, drawTicks: false },
            border: { display: false }
          }
        }
      }
    });
  }

  // ==================== 数据加载 ====================

  async function loadTodayData() {
    try {
      const { stats } = await chrome.runtime.sendMessage({ type: 'getTodayStats' });

      // 隐藏骨架屏
      els.loading.classList.add('hidden');

      if (!stats || stats.totalDuration === 0) {
        els.empty.classList.remove('hidden');
        els.main.classList.add('hidden');
        return;
      }

      els.empty.classList.add('hidden');
      els.main.classList.remove('hidden');

      renderOverview(stats);
      renderDonutChart(stats.categoryBreakdown, stats.totalDuration);
      renderActivityCurve(stats.hourlyDistribution);
      renderTopDomains(stats.topDomains);
    } catch (err) {
      console.error('[Trace Popup] Load failed:', err);
      els.loading.classList.add('hidden');
      els.empty.classList.remove('hidden');
    }
  }

  // ==================== AI 按钮显示 ====================

  async function checkAIDisplay() {
    try {
      const { value: aiEnabled } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiEnabled' });
      if (aiEnabled) {
        els.btnAiDay.classList.remove('hidden');
      }
    } catch (e) {
      // AI 未配置，保持隐藏
    }
  }

  // ==================== 主题色加载 ====================

  async function loadThemeColor() {
    try {
      const { value: themeColor } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'themeColor' });
      if (themeColor) {
        applyThemeColor(themeColor);
      }
    } catch (e) {
      // 使用默认主题色
    }
  }

  // 加载分类规则中的自定义颜色，保证 Popup 与 Dashboard 颜色一致
  async function loadCustomCategoryColors() {
    try {
      const { rules } = await chrome.runtime.sendMessage({ type: 'getCategoryRules' });
      const cats = rules && rules.categories ? rules.categories : {};
      Object.keys(customCategoryColors).forEach(k => delete customCategoryColors[k]);
      for (const [name, rule] of Object.entries(cats)) {
        if (rule && rule.color) customCategoryColors[name] = rule.color;
      }
    } catch (e) {
      // 取规则失败则回退到 TOKEN_MAP+hash
    }
  }

  // ==================== 操作 ====================

  function openDashboard() {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') });
  }

  function openDashboardAI() {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') + '#ai' });
  }

  // ==================== 事件绑定 ====================

  els.btnTheme.addEventListener('click', function () {
    const mode = TraceTheme.toggleTheme();
    // 更新图标
    const iconSpan = els.btnTheme.querySelector('[data-icon]');
    if (iconSpan) {
      iconSpan.setAttribute('data-icon', mode === 'dark' ? 'sun' : 'moon');
      if (window.TraceIcons) {
        iconSpan.innerHTML = TraceIcons.iconHTML(mode === 'dark' ? 'sun' : 'moon', 16);
      }
    }
  });

  els.btnDashboard.addEventListener('click', openDashboard);
  els.btnOpenDashboard.addEventListener('click', openDashboard);

  if (els.btnAiDay) {
    els.btnAiDay.addEventListener('click', openDashboardAI);
  }

  // ==================== 初始化 ====================

  TraceTheme.initTheme().then(function () {
    const mode = TraceTheme.getTheme();
    const iconSpan = els.btnTheme.querySelector('[data-icon]');
    if (iconSpan && window.TraceIcons) {
      iconSpan.innerHTML = TraceIcons.iconHTML(mode === 'dark' ? 'sun' : 'moon', 16);
    }
  });

  loadThemeColor();
  checkAIDisplay();
  // 先加载自定义分类颜色，再渲染今日数据，避免环形图/图例颜色与 Dashboard 不一致
  loadCustomCategoryColors().then(loadTodayData);

})();
