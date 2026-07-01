/**
 * Trace Popup 交互与渲染
 */

(function () {
  'use strict';

  // ==================== 常量 ====================
  const CATEGORY_COLORS = {
    '开发': '#6b8cae',
    '监控': '#6b9e8a',
    'AI': '#8a7db8',
    '文档': '#b8986a',
    '其他': '#6b7280'
  };

  function getCategoryColor(category) {
    if (CATEGORY_COLORS[category]) return CATEGORY_COLORS[category];
    let hash = 0;
    for (let i = 0; i < category.length; i++) {
      hash = category.charCodeAt(i) + ((hash << 5) - hash);
    }
    const hue = Math.abs(hash % 360);
    return `hsl(${hue}, 40%, 55%)`;
  }

  const MAX_HEATMAP_SECONDS = 3600; // 一小时内最大秒数，用于归一化高度

  // ==================== DOM 引用 ====================
  const els = {
    loading: document.getElementById('loading-state'),
    main: document.getElementById('main-content'),
    empty: document.getElementById('empty-state'),
    settings: document.getElementById('settings-panel'),
    totalDuration: document.getElementById('total-duration'),
    domainCount: document.getElementById('domain-count'),
    pageCount: document.getElementById('page-count'),
    donutChart: document.getElementById('donut-chart'),
    topCategoryPercent: document.getElementById('top-category-percent'),
    topCategoryName: document.getElementById('top-category-name'),
    categoryLegend: document.getElementById('category-legend'),
    topDomainsList: document.getElementById('top-domains-list'),
    heatmapBars: document.getElementById('heatmap-bars'),
    btnSettings: document.getElementById('btn-settings'),
    btnTheme: document.getElementById('btn-theme'),
    btnDashboard: document.getElementById('btn-dashboard'),
    btnBack: document.getElementById('btn-back'),
    btnImport: document.getElementById('btn-import'),
    btnExport: document.getElementById('btn-export'),
    btnClear: document.getElementById('btn-clear'),
    settingTracking: document.getElementById('setting-tracking'),
    settingBadge: document.getElementById('setting-badge'),
    extraMetrics: document.getElementById('extra-metrics'),
    metricReading: document.getElementById('metric-reading'),
    metricSnippets: document.getElementById('metric-snippets'),
    settingReadingDepth: document.getElementById('setting-reading-depth'),
    settingSnippets: document.getElementById('setting-snippets'),
    settingAiEnabled: document.getElementById('setting-ai-enabled'),
    settingThemeColor: document.getElementById('setting-theme-color'),

  };

  // ==================== 工具函数 ====================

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
    root.style.setProperty('--theme-color-light', adjustColor(color, 40));
    root.style.setProperty('--theme-color-dark', adjustColor(color, -30));
    root.style.setProperty('--theme-color-rgb', hexToRgb(color));
  }

  function formatDuration(ms) {
    const seconds = Math.round(ms / 1000);
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }

  function animateNumber(el, targetMs, duration = 800) {
    const start = performance.now();
    const from = 0;
    const to = targetMs;

    function step(now) {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(from + (to - from) * ease);
      el.textContent = formatDuration(current);
      if (progress < 1) requestAnimationFrame(step);
    }

    requestAnimationFrame(step);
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
      .map(([name, duration]) => ({ name, duration, percent: duration / totalDuration }))
      .sort((a, b) => b.duration - a.duration);

    const circumference = 2 * Math.PI * 40; // r=40
    let offset = 0;

    entries.forEach(item => {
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

    // 图例（最多显示6个）
    els.categoryLegend.innerHTML = entries.slice(0, 6).map(item => `
      <div class="legend-item">
        <span class="legend-dot" style="background:${getCategoryColor(item.name)}"></span>
        <span class="legend-name">${item.name}</span>
        <span class="legend-percent">${Math.round(item.percent * 100)}%</span>
      </div>
    `).join('');
  }

  function renderTopDomains(topDomains) {
    if (!topDomains || topDomains.length === 0) {
      els.topDomainsList.innerHTML = '<li class="domain-item"><span style="color:#64748b">暂无数据</span></li>';
      return;
    }

    els.topDomainsList.innerHTML = topDomains.slice(0, 5).map((d, i) => {
      const color = getCategoryColor(d.category || '其他');
      const rankClass = i < 3 ? 'top3' : '';
      const faviconHtml = d.favicon
        ? `<img src="${d.favicon}" class="domain-favicon" alt="">`
        : `<span class="domain-favicon" style="font-size:8px">${d.domain[0]?.toUpperCase() || '?'}</span>`;

      return `
        <li class="domain-item">
          <span class="domain-rank ${rankClass}">${i + 1}</span>
          ${faviconHtml}
          <span class="domain-name">${d.domain}</span>
          <span class="domain-duration">${formatDuration(d.duration)}</span>
          <span class="domain-tag" style="background:${color}22;color:${color}">${d.category || '其他'}</span>
        </li>
      `;
    }).join('');
  }

  function renderHeatmap(hourlyDistribution) {
    els.heatmapBars.innerHTML = '';
    if (!hourlyDistribution) {
      hourlyDistribution = new Array(24).fill(0);
    }

    hourlyDistribution.forEach((seconds, hour) => {
      const bar = document.createElement('div');
      bar.className = 'heatmap-bar';
      const heightPct = Math.min((seconds / MAX_HEATMAP_SECONDS) * 100, 100);
      bar.style.height = `${Math.max(heightPct, 2)}%`;
      if (seconds > 0) bar.classList.add('active');
      bar.title = `${hour}:00 - ${hour + 1}:00  (${Math.round(seconds / 60)} 分钟)`;
      els.heatmapBars.appendChild(bar);
    });
  }

  // ==================== 数据加载 ====================

  async function loadTodayData() {
    try {
      const { stats } = await chrome.runtime.sendMessage({ type: 'getTodayStats' });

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
      renderTopDomains(stats.topDomains);
      renderHeatmap(stats.hourlyDistribution);

      // 加载阅读深度和灵感碎片概览
      try {
        const [{ avgScrollDepth, avgPurity, deepReadCount }, { todayCount }] = await Promise.all([
          chrome.runtime.sendMessage({ type: 'getReadingSummary' }),
          chrome.runtime.sendMessage({ type: 'getSnippetStats' })
        ]);
        let hasMetrics = false;
        if (avgScrollDepth > 0) {
          els.metricReading.textContent = `📖 平均阅读深度: ${avgScrollDepth}%`;
          hasMetrics = true;
        } else {
          els.metricReading.textContent = '';
        }
        if (todayCount > 0) {
          els.metricSnippets.textContent = `💡 灵感碎片: ${todayCount} 条`;
          hasMetrics = true;
        } else {
          els.metricSnippets.textContent = '';
        }
        if (hasMetrics) {
          els.extraMetrics.classList.remove('hidden');
        } else {
          els.extraMetrics.classList.add('hidden');
        }
      } catch (e) {
        els.extraMetrics.classList.add('hidden');
      }
    } catch (err) {
      console.error('[Trace Popup] Load failed:', err);
      els.loading.textContent = '加载失败，请重试';
    }
  }

  // ==================== 设置面板 ====================

  async function loadSettings() {
    try {
      const { value: tracking } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'trackingEnabled' });
      const { value: badge } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'showBadge' });
      const { value: readingDepth } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'captureReadingDepth' });
      const { value: snippets } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'captureSnippets' });
      const { value: aiEnabled } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'aiEnabled' });
      const { value: themeColor } = await chrome.runtime.sendMessage({ type: 'getSetting', key: 'themeColor' });

      const color = themeColor || '#3b82f6';
      els.settingTracking.checked = tracking !== false;
      els.settingBadge.checked = badge !== false;
      els.settingReadingDepth.checked = readingDepth !== false;
      els.settingSnippets.checked = snippets === true;
      els.settingAiEnabled.checked = aiEnabled === true;
      els.settingThemeColor.value = color;

      applyThemeColor(color);
    } catch (err) {
      console.error('[Trace Popup] Settings load failed:', err);
    }
  }

  function openSettings() {
    loadSettings();
    els.settings.classList.remove('hidden');
  }

  function closeSettings() {
    els.settings.classList.add('hidden');
  }

  async function saveSetting(key, value) {
    try {
      await chrome.runtime.sendMessage({ type: 'setSetting', key, value });
    } catch (err) {
      console.error('[Trace Popup] Save setting failed:', err);
    }
  }

  // ==================== 操作 ====================

  async function importData() {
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
          loadTodayData();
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
    const confirmed = confirm('确定要导出所有浏览记录为 JSON 文件吗？');
    if (!confirmed) return;
    try {
      const { data } = await chrome.runtime.sendMessage({ type: 'exportAllData' });
      if (!data) return;

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `trace-data-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert('导出失败: ' + err.message);
    }
  }

  async function clearAllData() {
    if (!confirm('确定要清除所有浏览记录吗？此操作不可恢复。')) return;
    try {
      await chrome.runtime.sendMessage({ type: 'clearAllData' });
      els.main.classList.add('hidden');
      els.empty.classList.remove('hidden');
      closeSettings();
    } catch (err) {
      alert('清除失败: ' + err.message);
    }
  }

  function openDashboard() {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') });
  }

  // ==================== 事件绑定 ====================

  els.btnTheme.addEventListener('click', () => {
    const mode = TraceTheme.toggleTheme();
    els.btnTheme.textContent = mode === 'dark' ? '☀' : '☾';
  });
  els.btnSettings.addEventListener('click', openSettings);
  els.btnBack.addEventListener('click', closeSettings);
  els.btnDashboard.addEventListener('click', openDashboard);
  els.btnImport.addEventListener('click', importData);
  els.btnExport.addEventListener('click', exportData);
  els.btnClear.addEventListener('click', clearAllData);

  els.settingTracking.addEventListener('change', e => saveSetting('trackingEnabled', e.target.checked));
  els.settingBadge.addEventListener('change', e => saveSetting('showBadge', e.target.checked));
  els.settingReadingDepth.addEventListener('change', e => saveSetting('captureReadingDepth', e.target.checked));
  els.settingSnippets.addEventListener('change', e => saveSetting('captureSnippets', e.target.checked));
  els.settingAiEnabled.addEventListener('change', e => saveSetting('aiEnabled', e.target.checked));
  els.settingThemeColor.addEventListener('input', e => {
    const color = e.target.value;
    applyThemeColor(color);
    saveSetting('themeColor', color);
  });


  // ==================== 初始化 ====================
  TraceTheme.initTheme().then(() => {
    els.btnTheme.textContent = TraceTheme.getTheme() === 'dark' ? '☀' : '☾';
  });
  loadTodayData();

})();
