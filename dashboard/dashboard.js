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

  // 系统不可删除分类
  const SYSTEM_CATEGORIES = ['工作', '其他'];

  // 动态生成分类颜色（预设分类用 Token，自定义分类按名称哈希生成）
  function getCategoryColor(category) {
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

  function normalizeCategory(cat) {
    if (!cat) return '其他';
    cat = String(cat).trim();
    if (!cat || cat === '其它') return '其他';
    return cat;
  }

  function hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}` : '59, 130, 246';
  }

  function adjustColor(hex, amount) {
    const num = parseInt(hex.replace('#', ''), 16);
    const r = Math.min(255, Math.max(0, (num >> 16) + amount));
    const g = Math.min(255, Math.max(0, ((num >> 8) & 0x00FF) + amount));
    const b = Math.min(255, Math.max(0, (num & 0x0000FF) + amount));
    return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
  }

  function applyThemeColor(color) {
    const root = document.documentElement;
    root.style.setProperty('--theme-color', color);
    root.style.setProperty('--color-brand', color);
    root.style.setProperty('--theme-color-light', adjustColor(color, 40));
    root.style.setProperty('--theme-color-dark', adjustColor(color, -30));
    root.style.setProperty('--theme-color-rgb', hexToRgb(color));
  }

  async function loadThemeColor() {
    try {
      const { value: themeColor } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'themeColor' });
      const color = themeColor || '#3b82f6';
      applyThemeColor(color);
      return color;
    } catch (err) {
      console.error('[Trace Dashboard] Load theme color failed:', err);
      return '#3b82f6';
    }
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
    // 如果当前在 AI 视图但 AI 被关闭，自动切换到日视图
    if (!aiEnabled) {
      const activeNav = document.querySelector('.nav-item.active');
      if (activeNav && activeNav.dataset.view === 'ai') {
        switchView('overview');
      }
    }
  }

  const CHART_OPTIONS_BASE = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        labels: { color: 'rgba(255,255,255,0.7)', font: { size: 12 }, padding: 16 }
      },
      tooltip: {
        backgroundColor: 'rgba(15,23,42,0.95)',
        titleColor: '#fff',
        bodyColor: 'rgba(255,255,255,0.8)',
        borderColor: 'rgba(255,255,255,0.1)',
        borderWidth: 1,
        padding: 10,
        cornerRadius: 8
      }
    },
    scales: {
      x: {
        ticks: { color: 'rgba(148,163,184,0.6)', font: { size: 11 } },
        grid: { color: 'rgba(255,255,255,0.04)' },
        border: { display: false }
      },
      y: {
        ticks: { color: 'rgba(148,163,184,0.6)', font: { size: 11 } },
        grid: { color: 'rgba(255,255,255,0.04)' },
        border: { display: false }
      }
    }
  };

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
    return d.toISOString().split('T')[0];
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
    if (view === 'ai' && !aiEnabled) {
      showToast('AI 功能未开启，请在设置中启用', 'error');
      switchView('settings');
      return;
    }
    document.querySelectorAll('.nav-item').forEach(el => {
      const isActive = el.dataset.view === view;
      el.classList.toggle('active', isActive);
      el.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('.view-section').forEach(el => el.classList.toggle('active', el.id === 'view-' + view));

    // 时光回溯按钮仅在概览页显示
    const timelineBtn = document.getElementById('btn-timeline-float');
    if (timelineBtn) timelineBtn.classList.toggle('hidden', view !== 'overview');

    if (view === 'overview') loadOverviewByTab();
    else if (view === 'snippets') {
      if (snippetCalendar) {
        snippetCalendar.selectedDate = currentSnippetDate;
        snippetCalendar.setDisplayText(currentSnippetDate);
      }
      loadSnippetsView();
    }
    else if (view === 'sites') loadSitesView();
    else if (view === 'ai') loadAiConfigView();
    else if (view === 'graph') loadGraphView();
    else if (view === 'guide') loadGuideView();
    else if (view === 'settings') loadSettingsView();
  }

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // ==================== 概览时间标签 ====================

  /** 根据 currentTab 加载日或周数据并切换 day-only / week-only 可见性 */
  function loadOverviewByTab() {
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
  let currentDayFilterCat = null;

  async function loadDayView(dateStr) {
    currentDayFilterCat = null;
    document.getElementById('day-filter-bar').classList.add('hidden');

    if (dayCalendar) {
      dayCalendar.selectedDate = dateStr;
      dayCalendar.setDisplayText(dateStr);
    }

    const [{ stats }, { sessions }] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: dateStr }),
      chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr, limit: 200 })
    ]);

    currentDaySessions = sessions || [];
    currentDayTopDomains = stats?.topDomains || [];

    if (!stats || stats.totalDuration === 0) {
      document.getElementById('day-total').textContent = '0h 0m';
      document.getElementById('day-domains').textContent = '0';
      document.getElementById('day-pages').textContent = '0';
      document.getElementById('day-top-cat').textContent = '-';
      destroyChart('day');
      document.getElementById('day-domain-list').innerHTML = '<div class="empty-tip">当日无数据</div>';
      return;
    }

    animateDuration(document.getElementById('day-total'), stats.totalDuration);
    animateNumber(document.getElementById('day-domains'), stats.domainCount || 0);
    animateNumber(document.getElementById('day-pages'), stats.pageCount || 0);

    const topCat = Object.entries(stats.categoryBreakdown || {}).sort((a, b) => b[1] - a[1])[0];
    document.getElementById('day-top-cat').textContent = topCat ? topCat[0] : '-';

    renderDayChart(currentDaySessions);
    renderDayDomainList(currentDayTopDomains);
  }

  let lastLegendClickTime = 0;

  function renderDayChart(sessions) {
    destroyChart('day');
    const canvas = document.getElementById('day-chart');
    if (!canvas) return;

    const hourlyByCat = {};
    (sessions || []).forEach(s => {
      const h = new Date(s.startTime).getHours();
      const cat = normalizeCategory(s.category);
      const mins = Math.round((s.duration || 0) / 60000);
      if (!hourlyByCat[cat]) hourlyByCat[cat] = new Array(24).fill(0);
      hourlyByCat[cat][h] += mins;
    });

    const datasets = Object.keys(hourlyByCat).filter(c => hourlyByCat[c].some(v => v > 0)).map(cat => ({
      label: cat,
      data: hourlyByCat[cat],
      backgroundColor: getCategoryColor(cat),
      borderRadius: 3,
      barThickness: 'flex',
      maxBarThickness: 20
    }));

    chartInstances.day = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: Array.from({ length: 24 }, (_, i) => `${i}时`),
        datasets
      },
      options: {
        ...CHART_OPTIONS_BASE,
        scales: {
          ...CHART_OPTIONS_BASE.scales,
          x: { ...CHART_OPTIONS_BASE.scales.x, stacked: true },
          y: { ...CHART_OPTIONS_BASE.scales.y, stacked: true, title: { display: true, text: '分钟', color: 'rgba(148,163,184,0.5)' } }
        },
        plugins: {
          legend: {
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
            ...CHART_OPTIONS_BASE.plugins.tooltip,
            callbacks: {
              label: function(context) {
                return context.dataset.label + ': ' + context.parsed.y + ' Min';
              }
            }
          }
        }
      }
    });
  }

  function renderDayDomainList(topDomains) {
    const container = document.getElementById('day-domain-list');
    if (!topDomains.length) {
      container.innerHTML = '<div class="empty-tip">无数据</div>';
      return;
    }
    const total = topDomains.reduce((s, x) => s + x.duration, 0);
    container.innerHTML = `
      <div class="table-row table-header">
        <span class="table-cell-rank">排名</span>
        <span class="table-cell-domain">域名</span>
        <span class="table-cell-duration">时长</span>
        <span class="table-cell-duration">占比</span>
        <span class="table-cell-cat">分类</span>
      </div>
      ${topDomains.map((d, i) => {
        const color = getCategoryColor(d.category || '其他');
        const pct = total > 0 ? Math.round((d.duration / total) * 100) : 0;
        return `
          <div class="table-row domain-row" data-domain="${d.domain}">
            <span class="table-cell-rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="table-cell-domain">${d.domain}</span>
            <span class="table-cell-duration">${formatDuration(d.duration)}</span>
            <span class="table-cell-duration">${pct}%</span>
            <span class="table-cell-cat"><span class="cat-tag" style="background:${color}22;color:${color}">${d.category || '其他'}</span></span>
          </div>
        `;
      }).join('')}
    `;

    container.querySelectorAll('.domain-row').forEach(row => {
      row.addEventListener('click', () => {
        openDomainModal(row.dataset.domain);
      });
    });
  }

  // 域名详情弹窗
  function openDomainModal(domain) {
    const overlay = document.getElementById('domain-modal-overlay');
    document.getElementById('domain-modal-title').textContent = '域名详情 · ' + domain;
    overlay.classList.remove('hidden');
    renderDomainModal(domain);
  }

  function closeDomainModal() {
    document.getElementById('domain-modal-overlay').classList.add('hidden');
  }

  document.getElementById('domain-modal-close').addEventListener('click', closeDomainModal);
  document.getElementById('domain-modal-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeDomainModal();
  });

  async function renderDomainModal(domain) {
    const dateStr = dayCalendar ? dayCalendar.selectedDate : formatDate(new Date());
    const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr, limit: 2000 });
    const filtered = (sessions || []).filter(s => matchDomain(s.domain, domain)).sort((a, b) => b.startTime - a.startTime);

    if (filtered.length === 0) return;

    const totalMs = filtered.reduce((s, x) => s + (x.duration || 0), 0);
    const avgMs = totalMs / filtered.length;

    animateDuration(document.getElementById('domain-modal-total'), totalMs);
    animateNumber(document.getElementById('domain-modal-visits'), filtered.length);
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

    // 渲染折线图
    renderDomainModalChart(filtered);

    // 渲染时间线
    document.getElementById('domain-modal-timeline').innerHTML = renderDomainTimelineItems(filtered);
  }

  function renderDomainModalChart(sessions) {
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

    const themeColor = getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim() || '#3b82f6';
    const themeRgb = getComputedStyle(document.documentElement).getPropertyValue('--theme-color-rgb').trim() || '59,130,246';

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
      domainMap[s.domain] = (domainMap[s.domain] || 0) + (s.duration || 0);
    });
    const list = Object.entries(domainMap)
      .map(([domain, duration]) => ({ domain, duration, category: cat }))
      .sort((a, b) => b.duration - a.duration);

    renderDayDomainList(list);

    // 同步柱状图：只显示选中分类，隐藏其他
    const chart = chartInstances.day;
    if (chart) {
      chart.data.datasets.forEach(ds => {
        ds.hidden = (ds.label !== cat);
      });
      chart.update();
    }
  }

  function clearDayCategoryFilter() {
    currentDayFilterCat = null;
    document.getElementById('day-filter-bar').classList.add('hidden');
    renderDayDomainList(currentDayTopDomains);

    // 同步柱状图：恢复显示所有分类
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
    document.getElementById('week-filter-bar').classList.add('hidden');
    const end = new Date(endStr);
    const start = addDays(end, -6);
    if (weekCalendar) {
      weekCalendar.selectedDate = endStr;
      const ws = addDays(end, -6);
      weekCalendar.setDisplayText(`${formatDate(ws)} ~ ${formatDate(end)}`);
    }

    const dates = [];
    for (let i = 0; i < 7; i++) dates.push(formatDate(addDays(start, i)));

    const statsList = await Promise.all(dates.map(d =>
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: d }).then(r => r.stats)
    ));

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
          domainMap[key] = { duration: 0, category: d.category || '其他' };
        }
        domainMap[key].duration += d.duration;
      });
    });

    const avgDuration = Math.round(totalDuration / 7);
    const topCat = Object.entries(allCategoryBreakdown).sort((a, b) => b[1] - a[1])[0];

    animateDuration(document.getElementById('week-total'), totalDuration);
    animateDuration(document.getElementById('week-avg'), avgDuration);
    animateNumber(document.getElementById('week-active-days'), activeDays, 800, '/7');
    document.getElementById('week-top-cat').textContent = topCat ? topCat[0] : '-';

    currentWeekTopDomains = Object.entries(domainMap)
      .map(([domain, info]) => ({ domain, duration: info.duration, category: info.category }))
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 20);

    renderWeekDomainList(currentWeekTopDomains);
    renderWeekChart(statsList, dates);
    renderWeekPie(statsList);
  }

  function applyWeekCategoryFilter(cat) {
    currentWeekFilterCat = cat;
    document.getElementById('week-filter-label').textContent = cat;
    document.getElementById('week-filter-bar').classList.remove('hidden');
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
    // 同步域名排行
    const filtered = currentWeekTopDomains.filter(d => (d.category || '其他') === cat);
    renderWeekDomainList(filtered);
  }

  function clearWeekCategoryFilter() {
    currentWeekFilterCat = null;
    document.getElementById('week-filter-bar').classList.add('hidden');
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
      borderRadius: 4,
      barThickness: 'flex',
      maxBarThickness: 40
    }));

    chartInstances.week = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: dates.map(d => formatDateLabel(new Date(d))),
        datasets
      },
      options: {
        ...CHART_OPTIONS_BASE,
        onClick: (evt, elements) => {
          if (elements.length > 0) {
            const idx = elements[0].index;
            currentDate = new Date(dates[idx]);
            // 跳转概览页今日标签
            switchView('overview');
            const todayTab = document.querySelector('.time-tabs .tab[data-range="today"]');
            if (todayTab) todayTab.click();
          }
        },
        scales: {
          ...CHART_OPTIONS_BASE.scales,
          x: { ...CHART_OPTIONS_BASE.scales.x, stacked: true },
          y: { ...CHART_OPTIONS_BASE.scales.y, stacked: true, title: { display: true, text: '分钟', color: 'rgba(148,163,184,0.5)' } }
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
            ...CHART_OPTIONS_BASE.plugins.tooltip,
            callbacks: {
              label: function(context) {
                return context.dataset.label + ': ' + context.parsed.y + ' Min';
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
        totals[cat] = (totals[cat] || 0) + ms;
      });
    });

    const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);

    chartInstances.weekPie = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: entries.map(e => e[0]),
        datasets: [{
          data: entries.map(e => Math.round(e[1] / 60000)),
          backgroundColor: entries.map(e => getCategoryColor(e[0])),
          borderWidth: 0,
          hoverOffset: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '60%',
        plugins: {
          legend: {
            position: 'right',
            labels: { color: 'rgba(255,255,255,0.7)', font: { size: 12 }, padding: 16 },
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
            callbacks: {
              label: (ctx) => `${ctx.label}: ${ctx.parsed} Min`
            }
          }
        }
      }
    });
  }



  function renderWeekDomainList(topDomains) {
    const container = document.getElementById('week-domain-list');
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
        <span class="table-cell-duration">占比</span>
        <span class="table-cell-cat">分类</span>
      </div>
      ${topDomains.map((d, i) => {
        const color = getCategoryColor(d.category || '其他');
        const pct = total > 0 ? Math.round((d.duration / total) * 100) : 0;
        return `
          <div class="table-row">
            <span class="table-cell-rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="table-cell-domain">${d.domain}</span>
            <span class="table-cell-duration">${formatDuration(d.duration)}</span>
            <span class="table-cell-duration">${pct}%</span>
            <span class="table-cell-cat"><span class="cat-tag" style="background:${color}22;color:${color}">${d.category || '其他'}</span></span>
          </div>
        `;
      }).join('')}
    `;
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

  async function loadSnippetsView() {
    try {
      const { snippets } = await chrome.runtime.sendMessage({
        type: 'getSnippets',
        keyword: currentSnippetKeyword || undefined,
        date: currentSnippetDate || undefined,
        limit: 200
      });
      renderSnippets(snippets || []);
    } catch (err) {
      console.error('[Trace Dashboard] loadSnippetsView error:', err);
      const container = document.getElementById('snippet-list');
      container.innerHTML = '<div class="empty-tip">加载失败，请刷新重试</div>';
    }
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

  function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
  }

  function renderSnippets(snippets) {
    const container = document.getElementById('snippet-list');
    const statsBar = document.getElementById('snippet-stats-bar');

    if (!snippets.length) {
      container.innerHTML = '<div class="empty-tip">暂无灵感碎片</div>';
      statsBar.textContent = '';
      return;
    }

    const keywordGroups = {};
    snippets.forEach(s => {
      (s.keywords || []).forEach(k => {
        keywordGroups[k] = (keywordGroups[k] || 0) + 1;
      });
    });
    const topKeyword = Object.entries(keywordGroups).sort((a, b) => b[1] - a[1])[0];
    statsBar.textContent = `共 ${snippets.length} 条碎片${topKeyword ? ` · 最热主题: ${topKeyword[0]}` : ''}`;

    container.innerHTML = snippets.map(s => {
      const date = new Date(s.timestamp);
      const timeStr = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      const color = getCategoryColor(s.category || '其他');
      const isSelected = selectedSnippetIds.has(s.id);
      const checkboxHtml = aiEnabled
        ? `<input type="checkbox" class="snippet-checkbox" data-id="${s.id}" ${isSelected ? 'checked' : ''}>`
        : '';
      return `
        <div class="snippet-card ${isSelected ? 'selected' : ''}" data-id="${s.id}" data-url="${(s.url || '').replace(/"/g, '&quot;')}">
          ${checkboxHtml}
          <div class="snippet-text">${escapeHtml(s.text)}</div>
          <div class="snippet-meta">
            <span class="snippet-source">${escapeHtml(s.domain)} · ${escapeHtml(s.title || '')}</span>
            <span>${window.TraceIcons ? TraceIcons.iconHTML('clock', 12) : ''} ${timeStr}</span>
            <span class="cat-tag" style="background:${color}22;color:${color}">${s.category || '其他'}</span>
          </div>
          ${(s.keywords || []).length ? `<div class="snippet-keywords">${s.keywords.map(k => `<span>${escapeHtml(k)}</span>`).join('')}</div>` : ''}
          <div class="snippet-actions">
            <button class="btn-copy">${window.TraceIcons ? TraceIcons.iconHTML('copy', 14) : ''} 复制</button>
            <button class="btn-open">${window.TraceIcons ? TraceIcons.iconHTML('externalLink', 14) : ''} 打开原页面</button>
            <button class="btn-delete">${window.TraceIcons ? TraceIcons.iconHTML('trash', 14) : ''} 删除</button>
          </div>
        </div>
      `;
    }).join('');
  }

  document.getElementById('snippet-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const card = btn.closest('.snippet-card');
    if (!card) return;
    const id = Number(card.dataset.id);

    if (btn.classList.contains('btn-copy')) {
      const text = (card.querySelector('.snippet-text').textContent || '').replace(/^💬\s*/, '');
      navigator.clipboard.writeText(text).catch(() => {});
    } else if (btn.classList.contains('btn-open')) {
      const url = card.dataset.url;
      if (url) window.open(url, '_blank');
    } else if (btn.classList.contains('btn-delete')) {
      if (!confirm('确定要删除这条灵感碎片吗？')) return;
      await chrome.runtime.sendMessage({ type: 'deleteSnippet', id });
      loadSnippetsView();
    }
  });

  document.getElementById('snippet-keyword-input').addEventListener('input', (e) => {
    currentSnippetKeyword = e.target.value.trim();
    loadSnippetsView();
  });

  document.getElementById('btn-export-snippets').addEventListener('click', exportSnippetsToCsv);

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
        alert('当前没有灵感碎片可导出');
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
    } catch (err) {
      alert('导出失败: ' + err.message);
    }
  }

  // ==================== 使用指南 ====================
  function loadGuideView() {
    const container = document.getElementById('guide-content');
    container.innerHTML = `
      <!-- 产品标语 -->
      <div class="guide-hero">
        <div class="guide-hero-title">◉ Trace（迹溯）— 让时光有迹可循</div>
        <div class="guide-hero-subtitle">一款静默运行、隐私优先的浏览器时光追踪插件，用优雅的方式帮你看见自己的数字足迹</div>
      </div>

      <div class="guide-section">
        <h3>✨ 核心亮点</h3>
        <div class="guide-cards">
          <div class="guide-card">
            <div class="guide-card-icon">🔍</div>
            <div class="guide-card-title">无感记录</div>
            <div class="guide-card-desc">自动追踪网页浏览时长，切换标签页即自动切分会话，无需手动打卡。AFK 智能检测，离开电脑自动暂停，数据真实可靠。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">📖</div>
            <div class="guide-card-title">阅读深度雷达</div>
            <div class="guide-card-desc">独家追踪滚动深度、注意力纯度、深度阅读次数，量化你的真实阅读投入。在域名详情弹窗查看阅读质量趋势与时光回溯。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">🕸️</div>
            <div class="guide-card-title">知识图谱</div>
            <div class="guide-card-desc">将浏览轨迹可视化为个人知识网络，节点大小代表停留时长，连线粗细代表跳转频次，颜色区分分类，直观呈现你的知识探索脉络。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">🌊</div>
            <div class="guide-card-title">时光回溯</div>
            <div class="guide-card-desc">以可交互时间轴的形式重温一天的浏览旅程，轨迹河流连接全天路径，波峰代表繁忙时段，点击节点查看详情，让回忆有迹可循。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">💡</div>
            <div class="guide-card-title">灵感捕手</div>
            <div class="guide-card-desc">选中文字并复制，自动保存为灵感碎片，附带来源域名、页面标题与关键词，构建你的个人知识库。支持按日期/关键词筛选和 CSV 导出。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">🤖</div>
            <div class="guide-card-title">AI 智能赋能</div>
            <div class="guide-card-desc">AI 日报/周报自动生成浏览总结，灵感碎片智能汇总提炼观点，知识图谱 AI 洞察分析知识结构，AI 自动分类域名，让数据真正为你所用。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">🔄</div>
            <div class="guide-card-title">数据闭环</div>
            <div class="guide-card-desc">支持 JSON 全量导出与导入，数据完全自主可控。随时备份浏览历史，更换设备或浏览器时可一键恢复，灵感碎片还支持 CSV 导出便于二次加工。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">🛡️</div>
            <div class="guide-card-title">隐私优先</div>
            <div class="guide-card-desc">所有数据本地存储（IndexedDB），不上传任何服务器。自动排除银行、支付、支付宝、微信支付等敏感页面，数据安全由你掌控。</div>
          </div>
        </div>
      </div>

      <div class="guide-section">
        <h3>📂 模块使用说明</h3>
        <div class="guide-list">
          <div class="guide-item">
            <div class="guide-item-title">📅 日视图</div>
            <div class="guide-item-desc">选择任意日期，查看当日总时长、访问网站数、浏览页面数和主要分类。24 小时分类堆叠柱状图直观展示全天活跃分布，下方域名排行展示各网站停留时长与占比。单击柱状图图例中的分类，可过滤只查看该分类的域名排行；双击图例取消过滤。点击「📷 今日印记」可生成精美的分享卡片。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">📊 周视图</div>
            <div class="guide-item-desc">查看最近 7 天的趋势对比柱状图和分类时长汇总饼图。点击柱状图可直接下钻到对应单日。单击任意一张图表的图例分类，两张图表会同步联动过滤，只显示该分类的数据；双击图例恢复全部分类展示。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🕸️ 知识图谱</div>
            <div class="guide-item-desc">基于最近 7 天浏览记录自动构建个人知识网络。圆点（节点）代表网站，越大说明停留越久；连线（边）代表网站间跳转，越粗说明跳转越频繁。支持滚轮缩放、拖拽平移、点击节点查看详情与邻居。点击「✨ AI 洞察」可让 AI 深度分析你的知识结构与探索模式。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🌊 时光回溯</div>
            <div class="guide-item-desc">在日视图点击右下角的「🌊 时光回溯」按钮，打开沉浸式时间轴弹窗。横向轨道展示全天浏览路径，轨迹河流连接各时段，彩色圆点代表单次会话。支持滚轮缩放、拖拽平移、点击圆点查看域名详情与阅读深度。让一天的浏览旅程像电影一样在眼前展开。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🌐 域名详情弹窗</div>
            <div class="guide-item-desc">在日视图的域名排行中点击任意域名，弹出详情面板。展示累计时长、访问次数、平均停留、阅读深度、注意力纯度、深度阅读次数等 6 大核心指标，以及今日 24 小时活跃趋势图和完整浏览时间线。时间线中的每个会话都可点击打开原页面。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🏷️ 分类管理</div>
            <div class="guide-item-desc">可视化编辑网站分类规则。每个分类支持配置「匹配域名」（精确匹配或后缀匹配，如 .github.com 匹配所有子域名）和「匹配关键词」（页面正文中包含即命中）。列表从上到下即为匹配优先级，可拖动卡片左侧手柄调整顺序。保存后自动重新分类近 7 天的历史数据。点击「🤖 AI分类」可让大模型自动分析未分类域名。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">💡 灵感碎片</div>
            <div class="guide-item-desc">按关键词或日期筛选已保存的灵感碎片，支持复制内容、打开原页面、删除管理。勾选多选框后点击「✨ AI 汇总」，AI 会为你提炼核心观点与关联关系。点击「导出 CSV」可将当前筛选结果导出为表格文件，方便在 Excel / Notion 等工具中二次使用。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🤖 AI 助手</div>
            <div class="guide-item-desc">配置大模型 API Key 后，即可在各模块使用 AI 功能：日视图生成 AI 日报、周视图生成 AI 周报、灵感碎片 AI 汇总、知识图谱 AI 洞察、分类管理 AI 自动分类。所有请求直接从浏览器发出，不经过 Trace 服务器，数据仅在本地与模型服务商之间传输。</div>
          </div>
        </div>
      </div>

      <div class="guide-section">
        <h3>⚙️ 快速设置</h3>
        <div class="guide-list">
          <div class="guide-item">
            <div class="guide-item-title">🔌 数据采集开关</div>
            <div class="guide-item-desc">点击浏览器工具栏的 Trace 图标打开 Popup 面板，在设置页可独立控制五项功能：总追踪开关、Badge 时长显示、阅读深度采集、灵感捕手、AI 功能总开关。随时按需开启或关闭。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🤖 开启 AI 功能</div>
            <div class="guide-item-desc">在 Popup 设置面板中开启「AI 功能」总开关，然后进入 Dashboard 的「AI 助手」页面配置 API Key。支持阿里百炼、OpenAI 等兼容 OpenAI 接口格式的大模型服务。配置一次，全模块通用。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">📤📥 数据导入与导出</div>
            <div class="guide-item-desc">Dashboard 侧边栏提供「导出数据」（JSON 全量备份）和「导入数据」功能，形成完整的数据闭环。灵感碎片视图还支持导出 CSV 格式，便于在 Excel / Notion 等工具中二次处理。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🎨 主题色</div>
            <div class="guide-item-desc">在 Popup 设置面板中可自定义主题颜色，Dashboard 图表、时光回溯、节点高亮等视觉元素将自动适配你的选择。</div>
          </div>
        </div>
      </div>

      <div class="guide-section">
        <h3>🚀 快速开始</h3>
        <div class="guide-quickstart">
          <div class="quickstart-step">
            <div class="quickstart-num">1</div>
            <div class="quickstart-content">
              <strong>静默使用</strong>
              <span>正常浏览网页，Trace 自动在后台记录，无需任何操作</span>
            </div>
          </div>
          <div class="quickstart-step">
            <div class="quickstart-num">2</div>
            <div class="quickstart-content">
              <strong>查看今日</strong>
              <span>点击工具栏 Trace 图标，浏览当日数据概览与 Top 站点</span>
            </div>
          </div>
          <div class="quickstart-step">
            <div class="quickstart-num">3</div>
            <div class="quickstart-content">
              <strong>深度复盘</strong>
              <span>打开 Dashboard，探索日视图、知识图谱、时光回溯等深度洞察</span>
            </div>
          </div>
          <div class="quickstart-step">
            <div class="quickstart-num">4</div>
            <div class="quickstart-content">
              <strong>开启灵感捕手</strong>
              <span>在设置中勾选「启用灵感捕手」，之后选中文字复制即可自动收藏</span>
            </div>
          </div>
          <div class="quickstart-step">
            <div class="quickstart-num">5</div>
            <div class="quickstart-content">
              <strong>配置 AI 助手</strong>
              <span>填写 API Key，体验 AI 日报、周报、洞察等智能功能</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ==================== 分类管理 ====================
  let currentCategoryRules = { categories: {} };

  let currentSitesFilterCat = null; // 站点页当前筛选分类
  let currentSitesDomains = [];     // 站点页域名列表

  async function loadSitesView() {
    try {
      const { rules } = await chrome.runtime.sendMessage({ type: 'getCategoryRules' });
      currentCategoryRules = rules || { categories: {} };

      // 同步更新全局分类名称列表
      const customCats = Object.keys(currentCategoryRules.categories || {});
      allCategoryNames = [...new Set([...Object.keys(CATEGORY_TOKEN_MAP), ...customCats])];
      renderCategoryList();
      renderCategoryFilterList();
      await loadSitesDomainList();
    } catch (err) {
      console.error('[Trace Dashboard] loadSitesView error:', err);
      document.getElementById('category-list').innerHTML = '<div class="empty-tip">加载失败，请刷新重试</div>';
    }
  }

  /** 渲染左侧分类筛选列表 */
  function renderCategoryFilterList() {
    const container = document.getElementById('category-filter-list');
    if (!container) return;
    const categories = currentCategoryRules.categories || {};
    const entries = Object.entries(categories);

    // 统计各分类域名数
    const counts = {};
    currentSitesDomains.forEach(d => {
      const cat = d.category || '其他';
      counts[cat] = (counts[cat] || 0) + 1;
    });

    let html = `<button class="cat-filter-item ${currentSitesFilterCat === null ? 'active' : ''}" data-cat="all">
      <span>全部</span><span class="count">${currentSitesDomains.length}</span>
    </button>`;

    html += entries.map(([name]) => {
      if (name === '其他') return ''; // 跳过，末尾单独添加
      const count = counts[name] || 0;
      return `<button class="cat-filter-item ${currentSitesFilterCat === name ? 'active' : ''}" data-cat="${escapeAttr(name)}">
        <span>${escapeHtml(name)}</span><span class="count">${count}</span>
      </button>`;
    }).join('');

    // 其他（兜底分类，始终显示在末尾）
    const uncatCount = counts['其他'] || 0;
    html += `<button class="cat-filter-item ${currentSitesFilterCat === '其他' ? 'active' : ''}" data-cat="其他">
      <span>其他</span><span class="count">${uncatCount}</span>
    </button>`;

    container.innerHTML = html;

    // 绑定点击
    container.querySelectorAll('.cat-filter-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const cat = btn.dataset.cat;
        currentSitesFilterCat = (cat === 'all') ? null : cat;
        // 更新激活状态
        container.querySelectorAll('.cat-filter-item').forEach(b => b.classList.toggle('active', b === btn));
        renderDomainCategorization();
      });
    });
  }

  /** 加载今日域名列表 */
  async function loadSitesDomainList() {
    const dateStr = formatDate(new Date());
    const { stats } = await chrome.runtime.sendMessage({ type: 'getDailyStats', date: dateStr });
    currentSitesDomains = stats?.topDomains || [];
    renderCategoryFilterList();
    renderDomainCategorization();
    populateBatchCategorySelect();
  }

  /** 填充批量分配下拉框 */
  function populateBatchCategorySelect() {
    const select = document.getElementById('domain-cat-batch-select');
    if (!select) return;
    const categories = currentCategoryRules.categories || {};
    const names = Object.keys(categories);
    select.innerHTML = '<option value="">批量分配分类…</option>' +
      names.map(n => `<option value="${escapeAttr(n)}">${escapeHtml(n)}</option>`).join('');
  }

  /** 渲染域名分类视图 */
  function renderDomainCategorization() {
    const container = document.getElementById('domain-cat-list');
    if (!container) return;

    let domains = currentSitesDomains;
    if (currentSitesFilterCat) {
      domains = domains.filter(d => (d.category || '其他') === currentSitesFilterCat);
    }

    const searchInput = document.getElementById('domain-cat-search-input');
    const searchQuery = (searchInput?.value || '').toLowerCase().trim();
    if (searchQuery) {
      domains = domains.filter(d => d.domain.toLowerCase().includes(searchQuery));
    }

    if (!domains.length) {
      container.innerHTML = '<div class="domain-cat-empty">无匹配域名</div>';
      updateSelectedCount();
      return;
    }

    const categories = currentCategoryRules.categories || {};
    const catNames = Object.keys(categories);

    container.innerHTML = domains.map(d => {
      const cat = d.category || '其他';
      const isUncategorized = cat === '其他';
      const color = getCategoryColor(cat);
      const options = catNames.map(n =>
        `<option value="${escapeAttr(n)}" ${n === cat ? 'selected' : ''}>${escapeHtml(n)}</option>`
      ).join('');

      return `
        <div class="domain-cat-item ${isUncategorized ? 'uncategorized' : ''}" data-domain="${escapeAttr(d.domain)}">
          <input type="checkbox" class="domain-cat-checkbox" data-domain="${escapeAttr(d.domain)}" />
          <span class="domain-cat-name" title="${escapeAttr(d.domain)}">${escapeHtml(d.domain)}</span>
          <span class="domain-cat-meta">
            <span class="cat-meta-duration">${formatDuration(d.duration)}</span>
            · ${d.visits || 0}次
          </span>
          <select class="domain-cat-select" data-domain="${escapeAttr(d.domain)}">
            ${options}
          </select>
        </div>
      `;
    }).join('');

    // 绑定单个分类切换
    container.querySelectorAll('.domain-cat-select').forEach(sel => {
      sel.addEventListener('change', async () => {
        const domain = sel.dataset.domain;
        const newCat = sel.value;
        await assignDomainCategory(domain, newCat);
      });
    });

    // 绑定复选框
    container.querySelectorAll('.domain-cat-checkbox').forEach(cb => {
      cb.addEventListener('change', () => updateSelectedCount());
    });

    updateSelectedCount();
  }

  /** 更新选中计数 */
  function updateSelectedCount() {
    const countEl = document.getElementById('domain-cat-selected-count');
    const batchSelect = document.getElementById('domain-cat-batch-select');
    const selectAll = document.getElementById('domain-cat-select-all');
    if (!countEl) return;

    const checked = document.querySelectorAll('.domain-cat-checkbox:checked');
    const count = checked.length;
    countEl.textContent = count === 0 ? '未选' : `已选 ${count}`;
    if (batchSelect) batchSelect.disabled = count === 0;

    // 同步全选框状态
    const allCheckboxes = document.querySelectorAll('.domain-cat-checkbox');
    if (selectAll) {
      selectAll.checked = allCheckboxes.length > 0 && count === allCheckboxes.length;
    }
  }

  /** 将域名分配到指定分类 */
  async function assignDomainCategory(domain, newCat) {
    if (!domain || !newCat) return;
    const categories = currentCategoryRules.categories || {};
    if (!categories[newCat]) return;

    // 从其他分类中移除该域名
    for (const [catName, rule] of Object.entries(categories)) {
      if (catName === newCat) continue;
      if (rule.domains && rule.domains.includes(domain)) {
        rule.domains = rule.domains.filter(d => d !== domain);
      }
    }

    // 添加到目标分类（去重）
    if (!categories[newCat].domains) categories[newCat].domains = [];
    if (!categories[newCat].domains.includes(domain)) {
      categories[newCat].domains.push(domain);
    }

    const { success } = await chrome.runtime.sendMessage({
      type: 'setCategoryRules',
      rules: currentCategoryRules
    });

    if (success) {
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

    // 从所有分类中移除选中的域名
    for (const [catName, rule] of Object.entries(categories)) {
      if (catName === newCat) continue;
      if (rule.domains) {
        rule.domains = rule.domains.filter(d => !domains.includes(d));
      }
    }

    // 添加到目标分类（去重）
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
      showToast(`已将 ${domains.length} 个域名分配到「${newCat}」`);
      await loadSitesView();
      refreshCurrentView();
    } else {
      showToast('批量保存失败', 'error');
    }
  }

  function renderCategoryList() {
    const container = document.getElementById('category-list');
    const categories = currentCategoryRules.categories || {};
    const entries = Object.entries(categories);
    const iconEdit = window.TraceIcons ? TraceIcons.iconHTML('edit', 14) : '✏';
    const iconTrash = window.TraceIcons ? TraceIcons.iconHTML('trash', 14) : '🗑';
    const iconGrip = window.TraceIcons ? TraceIcons.iconHTML('gripVertical', 14) : '⋮⋮';
    const iconSave = window.TraceIcons ? TraceIcons.iconHTML('save', 14) : '';
    const MAX_TAGS = 8;

    if (entries.length === 0) {
      container.innerHTML = `
        <div class="cat-empty-state">
          <div class="cat-empty-icon">${iconGrip}</div>
          <p class="cat-empty-text">暂无分类规则</p>
          <p class="cat-empty-hint">点击右上角「新建分类」添加</p>
        </div>
      `;
      return;
    }

    container.innerHTML = entries.map(([name, rule], index) => {
      const domainList = (rule.domains || []);
      const domainCount = domainList.length;
      const color = getCategoryColor(name);
      const isSystem = SYSTEM_CATEGORIES.includes(name);
      const isDeletable = !isSystem;
      const sourceBadge = isSystem ? '<span class="cat-badge cat-badge-system">系统</span>' : '';

      // 域名标签：最多显示 MAX_TAGS 个，多余的用 +N 折叠
      const visibleDomains = domainList.slice(0, MAX_TAGS);
      const overflowCount = domainCount - MAX_TAGS;
      const domainTags = visibleDomains
        .map(d => `<span class="domain-tag">${escapeHtml(d)}</span>`)
        .join('');
      const overflowTag = overflowCount > 0
        ? `<span class="domain-tag domain-tag-more" title="${escapeAttr(domainList.slice(MAX_TAGS).join(', '))}">+${overflowCount}</span>`
        : '';

      return `
        <div class="category-card" data-name="${escapeAttr(name)}" data-index="${index}" draggable="true">
          <div class="drag-handle" title="拖动调整优先级">${iconGrip}</div>
          <div class="category-view">
            <div class="category-view-main">
              <div class="category-view-left">
                <span class="category-color-dot" style="background:${color}"></span>
                <span class="category-view-name">${escapeHtml(name)}${sourceBadge}</span>
                <span class="category-view-meta">${domainCount} 个域名</span>
              </div>
              <div class="category-view-domains">
                ${domainTags}${overflowTag}
              </div>
              <div class="category-view-actions">
                <button class="btn-icon btn-edit-cat" title="编辑">${iconEdit}</button>
                ${isDeletable ? `<button class="btn-icon btn-delete-cat" title="删除">${iconTrash}</button>` : ''}
              </div>
            </div>
          </div>
          <div class="category-edit hidden">
            <div class="category-edit-inner">
              <div class="category-edit-field">
                <label>分类名称</label>
                <input type="text" class="cat-name-input" value="${escapeAttr(name)}" placeholder="分类名称" ${isSystem ? 'disabled' : ''}>
              </div>
              <div class="category-edit-field">
                <label>匹配域名（每行一个，支持后缀匹配如 <code>.github.com</code>）</label>
                <textarea class="cat-domains-input" rows="8" placeholder="example.com&#10;.github.com">${escapeHtml((rule.domains || []).join('\n'))}</textarea>
              </div>
              <div class="category-edit-field category-edit-matched">
                <label>当前已匹配域名（今日数据）</label>
                <div class="cat-edit-current-list"></div>
              </div>
              <div class="category-edit-actions">
                <button class="btn-save-cat btn-primary">${iconSave} 保存</button>
                <button class="btn-cancel-cat btn-secondary">取消</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    initCategoryDragAndDrop();
  }

  let dragSrcIndex = -1;

  function initCategoryDragAndDrop() {
    const container = document.getElementById('category-list');
    const cards = container.querySelectorAll('.category-card');

    cards.forEach(card => {
      card.addEventListener('dragstart', (e) => {
        const editEl = card.querySelector('.category-edit');
        if (editEl && !editEl.classList.contains('hidden')) {
          e.preventDefault();
          return;
        }
        dragSrcIndex = parseInt(card.dataset.index);
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });

      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        container.querySelectorAll('.category-card').forEach(c => {
          c.classList.remove('drag-over-top', 'drag-over-bottom');
        });
        dragSrcIndex = -1;
      });

      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dragSrcIndex === -1) return;

        const targetCard = e.target.closest('.category-card');
        if (!targetCard || targetCard === card) return;

        const rect = targetCard.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        targetCard.classList.remove('drag-over-top', 'drag-over-bottom');
        if (e.clientY < midY) {
          targetCard.classList.add('drag-over-top');
        } else {
          targetCard.classList.add('drag-over-bottom');
        }
      });

      card.addEventListener('dragleave', () => {
        card.classList.remove('drag-over-top', 'drag-over-bottom');
      });

      card.addEventListener('drop', async (e) => {
        e.preventDefault();
        if (dragSrcIndex === -1) return;

        const targetCard = e.target.closest('.category-card');
        if (!targetCard) return;

        const targetIndex = parseInt(targetCard.dataset.index);
        if (dragSrcIndex === targetIndex) return;

        const rect = targetCard.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const insertBefore = e.clientY < midY;

        await reorderCategories(dragSrcIndex, targetIndex, insertBefore);
      });
    });
  }

  async function reorderCategories(fromIndex, toIndex, insertBefore) {
    const categories = currentCategoryRules.categories || {};
    const entries = Object.entries(categories);
    if (fromIndex < 0 || fromIndex >= entries.length || toIndex < 0 || toIndex >= entries.length) return;

    const [moved] = entries.splice(fromIndex, 1);
    let newIndex = toIndex;
    if (fromIndex < toIndex && !insertBefore) newIndex = toIndex;
    else if (fromIndex > toIndex && insertBefore) newIndex = toIndex;
    else if (fromIndex < toIndex && insertBefore) newIndex = toIndex - 1;
    else if (fromIndex > toIndex && !insertBefore) newIndex = toIndex + 1;

    // 确保索引在有效范围内
    newIndex = Math.max(0, Math.min(newIndex, entries.length));
    entries.splice(newIndex, 0, moved);

    // 重建对象以保留顺序
    const newCategories = {};
    entries.forEach(([name, rule]) => {
      newCategories[name] = rule;
    });
    currentCategoryRules.categories = newCategories;

    const { success } = await chrome.runtime.sendMessage({
      type: 'setCategoryRules',
      rules: currentCategoryRules
    });

    if (success) {
      await loadSitesView();
      showToast('优先级已更新');
      refreshCurrentView();
    } else {
      showToast('更新失败', 'error');
    }
  }

  // ==================== Tab 切换 ====================
  document.querySelectorAll('.sites-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      document.querySelectorAll('.sites-tab').forEach(t =>
        t.classList.toggle('active', t === tab)
      );
      document.querySelectorAll('.sites-tab-content').forEach(c =>
        c.classList.toggle('active', c.dataset.tabContent === target)
      );
    });
  });

  // ==================== 域名分类视图：搜索/全选/批量 ====================
  const searchInput = document.getElementById('domain-cat-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', () => renderDomainCategorization());
  }

  const selectAll = document.getElementById('domain-cat-select-all');
  if (selectAll) {
    selectAll.addEventListener('change', () => {
      const checkboxes = document.querySelectorAll('.domain-cat-checkbox');
      checkboxes.forEach(cb => { cb.checked = selectAll.checked; });
      updateSelectedCount();
    });
  }

  const batchSelect = document.getElementById('domain-cat-batch-select');
  if (batchSelect) {
    batchSelect.addEventListener('change', async () => {
      const newCat = batchSelect.value;
      if (!newCat) return;
      await batchAssignDomains(newCat);
      batchSelect.value = '';
    });
  }

  // ==================== 分类管理：手风琴内联编辑 ====================

  /** 展开卡片的编辑区（手风琴模式：同时只展开一个） */
  function expandCategoryEdit(card) {
    // 收起其他所有卡片
    document.querySelectorAll('#category-list .category-card .category-edit').forEach(el => {
      el.classList.add('hidden');
    });
    // 展开当前卡片
    const editEl = card.querySelector('.category-edit');
    if (editEl) {
      editEl.classList.remove('hidden');
      // 填充当前已匹配域名
      const currentListEl = editEl.querySelector('.cat-edit-current-list');
      if (currentListEl) {
        const name = card.dataset.name;
        const matchedDomains = currentSitesDomains.filter(d => (d.category || '其他') === name);
        if (matchedDomains.length > 0) {
          currentListEl.innerHTML = matchedDomains.map(d =>
            `<span class="domain-tag">${escapeHtml(d.domain)}</span>`
          ).join('');
        } else {
          currentListEl.innerHTML = '<span class="cat-edit-no-match">今日无匹配域名</span>';
        }
      }
      // focus 名称输入
      const nameInput = editEl.querySelector('.cat-name-input');
      nameInput?.focus();
    }
  }

  /** 收起卡片的编辑区 */
  function collapseCategoryEdit(card) {
    const editEl = card.querySelector('.category-edit');
    editEl?.classList.add('hidden');
  }

  // 分类卡片点击事件
  document.getElementById('category-list').addEventListener('click', async (e) => {
    const card = e.target.closest('.category-card');
    if (!card) return;
    const oldName = card.dataset.name;

    // 编辑：手风琴展开
    if (e.target.closest('.btn-edit-cat')) {
      const editEl = card.querySelector('.category-edit');
      if (editEl?.classList.contains('hidden')) {
        expandCategoryEdit(card);
      } else {
        collapseCategoryEdit(card);
      }
      return;
    }

    // 取消：收起
    if (e.target.closest('.btn-cancel-cat')) {
      if (!oldName) {
        // 新建分类取消，直接移除
        card.remove();
      } else {
        collapseCategoryEdit(card);
      }
      return;
    }

    // 保存
    if (e.target.closest('.btn-save-cat')) {
      const newName = card.querySelector('.cat-name-input').value.trim();
      const domainsText = card.querySelector('.cat-domains-input').value;

      if (!newName) {
        showToast('分类名称不能为空', 'error');
        return;
      }

      const isSystem = SYSTEM_CATEGORIES.includes(oldName);
      if (isSystem && oldName !== newName) {
        showToast(`「${oldName}」为系统分类，不可改名`, 'error');
        return;
      }

      const domains = domainsText.split('\n').map(s => s.trim()).filter(Boolean);

      // 去重：从其他分类中移除即将归入本分类的域名
      for (const [catName, rule] of Object.entries(currentCategoryRules.categories || {})) {
        if (catName === newName) continue;
        if (rule.domains) {
          rule.domains = rule.domains.filter(d => !domains.includes(d));
        }
      }

      if (oldName && oldName !== newName) {
        delete currentCategoryRules.categories[oldName];
      }
      currentCategoryRules.categories[newName] = { domains };

      const { success } = await chrome.runtime.sendMessage({
        type: 'setCategoryRules',
        rules: currentCategoryRules
      });

      if (success) {
        await loadSitesView();
        showToast('保存成功');
        refreshCurrentView();
      } else {
        showToast('保存失败', 'error');
      }
      return;
    }

    // 删除
    if (e.target.closest('.btn-delete-cat')) {
      const isSystem = SYSTEM_CATEGORIES.includes(oldName);
      if (isSystem) {
        showToast(`「${oldName}」为系统分类，不可删除`, 'error');
        return;
      }
      if (!confirm(`确定要删除分类「${oldName}」吗？`)) return;
      delete currentCategoryRules.categories[oldName];
      const { success } = await chrome.runtime.sendMessage({
        type: 'setCategoryRules',
        rules: currentCategoryRules
      });
      if (success) {
        await loadSitesView();
        showToast('删除成功');
        refreshCurrentView();
      } else {
        showToast('删除失败', 'error');
      }
    }
  });

  // 新建分类：自动切到管理 Tab + 顶部插入展开态卡片
  document.getElementById('btn-add-category').addEventListener('click', () => {
    // 切换到管理 Tab
    document.querySelector('.sites-tab[data-tab="management"]')?.click();

    const container = document.getElementById('category-list');
    container.querySelectorAll('.cat-empty-state').forEach(el => el.remove());
    const iconSave = window.TraceIcons ? TraceIcons.iconHTML('save', 14) : '';

    const newCard = document.createElement('div');
    newCard.className = 'category-card';
    newCard.dataset.name = '';
    newCard.innerHTML = `
      <div class="category-edit">
        <div class="category-edit-inner">
          <div class="category-edit-field">
            <label>分类名称</label>
            <input type="text" class="cat-name-input" value="" placeholder="新分类名称">
          </div>
          <div class="category-edit-field">
            <label>匹配域名（每行一个，支持后缀匹配如 <code>.github.com</code>）</label>
            <textarea class="cat-domains-input" rows="8" placeholder="example.com&#10;.github.com"></textarea>
          </div>
          <div class="category-edit-actions">
            <button class="btn-save-cat btn-primary">${iconSave} 保存</button>
            <button class="btn-cancel-cat btn-secondary">取消</button>
          </div>
        </div>
      </div>
    `;
    container.insertBefore(newCard, container.firstChild);
    newCard.querySelector('.cat-name-input').focus();
  });

  async function aiAutoCategorize() {
    const btn = document.getElementById('btn-ai-categorize');
    if (btn.disabled) return;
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

      let assignedCount = 0;
      const assignedDomains = new Set();
      for (const [catName, domainList] of Object.entries(result)) {
        if (!currentCategoryRules.categories[catName]) continue;
        const rule = currentCategoryRules.categories[catName];
        const existingDomains = new Set(rule.domains || []);
        for (const d of domainList) {
          if (typeof d === 'string' && d.trim()) {
            const domain = d.trim();
            // 去重：从其他分类中移除该域名，确保唯一归属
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

      // 将未被AI分类的域名兜底到「其他」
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
      showToast(`AI 分类失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.classList.remove('loading');
      const iconBot2 = window.TraceIcons ? TraceIcons.iconHTML('bot', 16) : '';
      btn.innerHTML = `${iconBot2} AI分类`;
    }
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
      modal.classList.remove('hidden');

      const close = (result) => {
        modal.classList.add('hidden');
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
    const confirmed = await showConfirmDialog('导入数据', '导入将合并备份数据到当前数据库，已存在的日期数据会被累加合并。确定要继续吗？');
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
          alert(`导入成功！\nSessions: ${result.sessionsImported} 条\nDailyStats: ${result.dailyStatsImported} 条\nSnippets: ${result.snippetsImported} 条\nSettings: ${result.settingsImported || 0} 项`);
          location.reload();
        } else {
          alert('导入失败: ' + (error || '未知错误'));
        }
      } catch (err) {
        alert('导入失败: ' + err.message);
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
    } catch (err) {
      alert('导出失败: ' + err.message);
    }
  }

  async function clearData() {
    const confirmed = await showConfirmDialog('清除数据', '确定要清除所有浏览记录吗？此操作不可恢复。');
    if (!confirmed) return;
    try {
      await chrome.runtime.sendMessage({ type: 'clearAllData' });
      location.reload();
    } catch (err) {
      alert('清除失败: ' + err.message);
    }
  }

  document.getElementById('btn-import').addEventListener('click', importData);
  document.getElementById('btn-export').addEventListener('click', exportData);
  document.getElementById('btn-clear').addEventListener('click', clearData);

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
      document.getElementById('setting-theme-color').value = themeColor || '#3b82f6';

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

  // "前往 AI 配置" 链接
  document.getElementById('btn-goto-ai')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (aiEnabled) {
      switchView('ai');
    } else {
      showToast('请先启用 AI 功能', 'info');
    }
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

  // 日视图筛选清除
  document.getElementById('day-filter-clear').addEventListener('click', clearDayCategoryFilter);
  // 周视图筛选清除
  document.getElementById('week-filter-clear').addEventListener('click', clearWeekCategoryFilter);

  // ==================== 灵感碎片多选 ====================
  let selectedSnippetIds = new Set();

  function updateSnippetSelectionUI() {
    const countEl = document.getElementById('snippet-selected-count');
    const btnAi = document.getElementById('btn-ai-snippets');
    const count = selectedSnippetIds.size;
    if (count > 0) {
      countEl.textContent = `已选 ${count} 条`;
      countEl.classList.remove('hidden');
      btnAi.classList.remove('hidden');
    } else {
      countEl.classList.add('hidden');
      btnAi.classList.add('hidden');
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

    select.innerHTML = '';
    if (dropdown) dropdown.innerHTML = '';
    if (dropdown) dropdown.style.display = 'none';
    if (trigger) trigger.classList.remove('active');

    if (!apiKey) {
      select.innerHTML = '<option value="">请先配置 API Key 并获取模型列表</option>';
      if (triggerText) triggerText.textContent = '请先配置 API Key 并获取模型列表';
      return;
    }

    try {
      const models = await fetchModels(apiKey, baseUrl);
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
      showToast(`连接失败: ${err.message}`, 'error');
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
            const delta = json.choices?.[0]?.delta?.content;
            if (delta) yield delta;
          } catch (e) {
            // ignore parse errors
          }
        }
      }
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

  function openAiModal(title) {
    aiResultRawText = '';
    document.getElementById('ai-result-title').textContent = title;
    const el = document.getElementById('ai-result-content');
    el.textContent = '';
    el.classList.remove('markdown-body');
    el.classList.add('streaming');
    document.getElementById('ai-result-status').textContent = '思考中...';
    // 显示进度条和取消按钮
    document.getElementById('ai-progress-bar').classList.remove('hidden');
    document.getElementById('ai-progress-fill').style.width = '0%';
    document.getElementById('ai-result-cancel').classList.remove('hidden');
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
    // 流式过程中显示纯文本，避免不完整的 Markdown 被错误解析
    el.textContent = aiResultRawText;
    el.scrollTop = el.scrollHeight;
    // 更新进度条（基于字符数模拟进度）
    const progress = Math.min(95, (aiResultRawText.length / 10) % 100);
    const fill = document.getElementById('ai-progress-fill');
    if (fill) fill.style.width = progress + '%';
  }

  function finishAiResult() {
    const el = document.getElementById('ai-result-content');
    el.classList.remove('streaming');
    document.getElementById('ai-result-status').textContent = '已完成';
    // 隐藏进度条和取消按钮
    document.getElementById('ai-progress-bar').classList.add('hidden');
    document.getElementById('ai-result-cancel').classList.add('hidden');
    const fill = document.getElementById('ai-progress-fill');
    if (fill) fill.style.width = '100%';
    aiAbortController = null;
    // 完成后渲染 Markdown
    if (typeof marked !== 'undefined' && aiResultRawText) {
      el.classList.add('markdown-body');
      el.innerHTML = marked.parse(aiResultRawText);
    }
  }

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
  document.getElementById('ai-result-copy').addEventListener('click', () => {
    navigator.clipboard.writeText(aiResultRawText).then(() => showToast('已复制到剪贴板'));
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
    const [{ stats }, { sessions }] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: dateStr }),
      chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr, limit: 200 })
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

    const readingSummary = await chrome.runtime.sendMessage({ type: 'getReadingSummary' });

    const prompt = `请根据以下浏览数据，生成一段亲切、有洞察的「浏览时光日报」。请用中文，语气像一位了解用户的朋友。可以包含：整体评价、时间分布特点、关注领域分析、专注度点评、一条轻量建议。请使用 Markdown 格式返回，适当使用标题、列表等排版。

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
`;

    openAiModal(`✨ AI 日报 · ${dateStr}`);
    let fullText = '';
    try {
      for await (const chunk of callAIStream([{ role: 'user', content: prompt }])) {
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

    const prompt = `请根据以下一周的浏览数据，生成一段有洞察的「浏览时光周报」。请用中文，像一位关心用户数字健康的朋友。包含：本周整体画像、时间趋势点评、关注领域变化、网站使用分析、对下周的轻量建议。请使用 Markdown 格式返回，适当使用标题、列表等排版。

周期：${dates[0]} ~ ${dates[6]}
周总时长：${formatDuration(totalDuration)}

每日概况：
${dailyLines.join('\n')}

分类汇总：
${catBreakdown}

主要访问网站：
${topDomains}
`;

    openAiModal(`✨ AI 周报 · ${dates[0]} ~ ${dates[6]}`);
    try {
      for await (const chunk of callAIStream([{ role: 'user', content: prompt }])) {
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

  // v1.4.0 图谱控制按钮：聚焦最大节点
  document.getElementById('btn-graph-focus')?.addEventListener('click', () => {
    if (!cyInstance) return;
    const nodes = cyInstance.nodes();
    if (nodes.length === 0) return;
    let maxNode = nodes[0];
    nodes.forEach(n => { if (n.data('duration') > maxNode.data('duration')) maxNode = n; });
    cyInstance.animate({ center: { eles: maxNode }, zoom: 2 }, { duration: 500 });
  });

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
    glowPath.setAttribute('filter', 'drop-shadow(0 0 4px rgba(var(--theme-color-rgb,59,130,246),0.5))');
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
    renderGraphStats(currentGraphData);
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

  function renderGraphStats(graphData) {
    animateNumber(document.getElementById('graph-node-count'), graphData.totalNodes, 800);
    animateNumber(document.getElementById('graph-edge-count'), graphData.totalEdges, 800);

    const topCluster = Object.entries(graphData.clusters).sort((a, b) => b[1] - a[1])[0];
    document.getElementById('graph-top-cluster').textContent = topCluster ? topCluster[0] : '-';

    // 密度 = 实际边数 / 最大可能边数
    const maxEdges = graphData.totalNodes * (graphData.totalNodes - 1) / 2;
    const density = maxEdges > 0 ? (graphData.totalEdges / maxEdges) : 0;
    animateFloat(document.getElementById('graph-density'), density, 3, 800);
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
          分类: ${escapeHtml(data.category || '其他')}<br>
          停留: ${formatDuration(data.duration)}<br>
          访问: ${data.visitCount} 次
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
      // 流式完成后渲染 Markdown
      contentEl.innerHTML = `<div class="markdown-body">${typeof marked !== 'undefined' ? marked.parse(rawText) : escapeHtml(rawText)}</div>`;
    } catch (err) {
      if (err.name === 'AbortError') {
        contentEl.innerHTML = '<span class="ai-hint-text">已取消</span>';
      } else {
        contentEl.innerHTML = `<span class="ai-error-text">生成失败: ${escapeHtml(err.message)}</span>`;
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

  // ==================== 今日印记 Badge ====================

  async function generateDailyBadge(dateStr) {
    // 1. 获取当日数据
    const [{ stats }, { sessions }] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getDailyStats', date: dateStr }),
      chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr, limit: 200 })
    ]);

    if (!sessions || sessions.length === 0) {
      showToast('当日无浏览数据，无法生成印记', 'error');
      return;
    }

    // 2. 计算指标
    const totalDuration = sessions.reduce((s, x) => s + (x.duration || 0), 0);
    const domains = new Set(sessions.map(s => s.domain).filter(Boolean));
    const catMap = {};
    sessions.forEach(s => {
      const cat = normalizeCategory(s.category);
      catMap[cat] = (catMap[cat] || 0) + (s.duration || 0);
    });
    const topCat = Object.entries(catMap).sort((a, b) => b[1] - a[1])[0]?.[0] || '其他';

    const hourMap = {};
    sessions.forEach(s => {
      const h = new Date(s.startTime).getHours();
      hourMap[h] = (hourMap[h] || 0) + (s.duration || 0);
    });
    const peakHour = Object.entries(hourMap).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

    const depthSessions = sessions.filter(s => (s.maxScrollDepth || 0) > 0);
    const avgDepth = depthSessions.length > 0
      ? Math.round(depthSessions.reduce((sum, s) => sum + (s.maxScrollDepth || 0), 0) / depthSessions.length)
      : 0;

    // 热门站点 Top3
    const domainDurations = {};
    sessions.forEach(s => {
      const d = s.domain || '未知';
      domainDurations[d] = (domainDurations[d] || 0) + (s.duration || 0);
    });
    const topDomains = Object.entries(domainDurations)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([domain, duration]) => ({ domain, duration }));

    // 3. 渲染 Badge DOM
    renderBadgePreview({
      date: dateStr,
      totalDuration,
      domainCount: domains.size,
      pageCount: sessions.length,
      catMap,
      topCat,
      peakHour,
      avgDepth,
      hourMap,
      topDomains
    });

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

    // 金句
    const quote = getBadgeQuote(data.topCat);

    // 热门站点 HTML
    const topDomainsHtml = (data.topDomains || []).map((item, i) => {
      const ds = Math.round(item.duration / 1000);
      const dm = Math.floor(ds / 60);
      const dh = Math.floor(ds / 3600);
      const timeStr = dh > 0 ? `${dh}h${Math.floor((ds % 3600) / 60)}m` : `${dm}m`;
      const rankColors = ['#3b82f6', '#8b5cf6', '#06b6d4'];
      return `
        <div class="badge-domain-item">
          <div class="badge-domain-rank" style="background:${rankColors[i] || '#64748b'}20;color:${rankColors[i] || '#64748b'};">${i + 1}</div>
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
          <div class="badge-hero-meta">访问 ${data.domainCount} 站 · 浏览 ${data.pageCount} 页</div>
        </div>

        <div class="badge-section">
          <div class="badge-section-label">今日知识分布</div>
          <div class="badge-cat-bar">${catBarHtml}</div>
          <div class="badge-cat-legend">${catLegendHtml}</div>
        </div>

        <div class="badge-section">
          <div class="badge-section-label">24小时活跃图谱</div>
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
              <div class="badge-depth-title">平均阅读深度</div>
              <div class="badge-depth-desc">有${data.avgDepth}%的页面被你认真读过</div>
            </div>
          </div>
        </div>

        <div class="badge-section">
          <div class="badge-section-label">常驻站点 Top3</div>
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

  function getBadgeQuote(topCat) {
    const quotes = {
      '开发': '代码是今日的主旋律',
      'AI': '与AI深度对话的一天',
      '文档': '在知识的海洋里深潜',
      '监控': '眼观六路，稳如磐石',
      '其他': '探索不止，发现无限'
    };
    return quotes[topCat] || quotes['其他'];
  }

  // 绑定触发按钮
  const btnGenerateBadge = document.getElementById('btn-generate-badge');
  if (btnGenerateBadge) {
    btnGenerateBadge.addEventListener('click', () => {
      generateDailyBadge(formatDate(currentDate));
    });
  }

})();
