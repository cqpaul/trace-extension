/**
 * Trace Dashboard 主逻辑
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
  const ALL_CATEGORIES = Object.keys(CATEGORY_COLORS);
  const CAT_COLORS_ARR = ALL_CATEGORIES.map(c => CATEGORY_COLORS[c]);
  let allCategoryNames = [...ALL_CATEGORIES]; // 动态维护所有分类名称（默认 + 自定义）

  // 动态生成分类颜色（预设分类固定，新分类按名称哈希生成）
  function getCategoryColor(category) {
    if (CATEGORY_COLORS[category]) return CATEGORY_COLORS[category];
    let hash = 0;
    for (let i = 0; i < category.length; i++) {
      hash = category.charCodeAt(i) + ((hash << 5) - hash);
    }
    const hue = Math.abs(hash % 360);
    return `hsl(${hue}, 40%, 55%)`;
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
    document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === view));
    document.querySelectorAll('.view-section').forEach(el => el.classList.toggle('active', el.id === 'view-' + view));

    if (view === 'day') loadDayView(formatDate(currentDate));
    else if (view === 'week') loadWeekView(formatDate(weekEndDate));
    else if (view === 'domain') loadDomainList();
    else if (view === 'snippets') {
      if (snippetCalendar) {
        snippetCalendar.selectedDate = currentSnippetDate;
        snippetCalendar.setDisplayText(currentSnippetDate);
      }
      loadSnippetsView();
    }
    else if (view === 'categories') loadCategoriesView();
    else if (view === 'guide') loadGuideView();
  }

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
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

    document.getElementById('day-total').textContent = formatDuration(stats.totalDuration);
    document.getElementById('day-domains').textContent = stats.domainCount || 0;
    document.getElementById('day-pages').textContent = stats.pageCount || 0;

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
      const cat = s.category || '其他';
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
        const total = topDomains.reduce((s, x) => s + x.duration, 0);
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

    document.getElementById('week-total').textContent = formatDuration(totalDuration);
    document.getElementById('week-avg').textContent = formatDuration(avgDuration);
    document.getElementById('week-active-days').textContent = `${activeDays}/7`;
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
        if (!dailyByCat[cat]) dailyByCat[cat] = new Array(7).fill(0);
        dailyByCat[cat][idx] += Math.round(ms / 60000);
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
            switchView('day');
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

  // 上部：加载当日域名列表
  async function loadDomainList() {
    const today = formatDate(new Date());
    const { stats } = await chrome.runtime.sendMessage({ type: 'getDailyStats', date: today });
    const container = document.getElementById('domain-list-table');

    // 同步分类下拉选项（默认 + 自定义）
    try {
      const { rules } = await chrome.runtime.sendMessage({ type: 'getCategoryRules' });
      const customCats = rules?.categories ? Object.keys(rules.categories) : [];
      allCategoryNames = [...new Set([...Object.keys(CATEGORY_COLORS), ...customCats])];
    } catch (e) {
      // 忽略错误，使用已有分类
    }
    let datalist = document.getElementById('cat-datalist');
    if (!datalist) {
      datalist = document.createElement('datalist');
      datalist.id = 'cat-datalist';
      document.body.appendChild(datalist);
    }
    datalist.innerHTML = allCategoryNames.map(name => `<option value="${escapeHtml(name)}">`).join('');

    if (!stats || !stats.topDomains || stats.topDomains.length === 0) {
      container.innerHTML = '<span class="empty-tip">今日暂无浏览数据</span>';
      return;
    }

    container.innerHTML = `
      <div class="table-row table-header">
        <span class="table-cell-rank">排名</span>
        <span class="table-cell-domain">域名</span>
        <span class="table-cell-duration">停留时长</span>
        <span class="table-cell-duration">占比</span>
        <span class="table-cell-cat">分类</span>
      </div>
      ${stats.topDomains.map((d, i) => {
        const color = getCategoryColor(d.category || '其他');
        const total = stats.topDomains.reduce((s, x) => s + x.duration, 0);
        const pct = total > 0 ? Math.round((d.duration / total) * 100) : 0;
        return `
          <div class="table-row clickable" data-domain="${d.domain}">
            <span class="table-cell-rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="table-cell-domain">${d.domain}</span>
            <span class="table-cell-duration">${formatDuration(d.duration)}</span>
            <span class="table-cell-duration">${pct}%</span>
            <span class="table-cell-cat"><span class="cat-tag" style="background:${color}22;color:${color}">${d.category || '其他'}</span></span>
          </div>
        `;
      }).join('')}
    `;

    container.querySelectorAll('.clickable').forEach(row => {
      row.addEventListener('click', () => {
        const domain = row.dataset.domain;
        // 高亮当前行
        container.querySelectorAll('.clickable').forEach(r => r.classList.remove('active'));
        row.classList.add('active');
        showDomainDetail(domain);
      });
    });

    // 默认选中第一条并展示详情
    const firstRow = container.querySelector('.clickable');
    if (firstRow) {
      firstRow.classList.add('active');
      showDomainDetail(firstRow.dataset.domain);
    }
  }

  // 下部：展示域名详情
  async function showDomainDetail(domain) {
    currentSelectedDomain = domain;
    const detailArea = document.getElementById('domain-detail-area');

    const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: '', limit: 2000 });
    const filtered = (sessions || []).filter(s => matchDomain(s.domain, domain)).sort((a, b) => b.startTime - a.startTime);

    if (filtered.length === 0) {
      detailArea.classList.add('hidden');
      return;
    }

    detailArea.classList.remove('hidden');

    const totalMs = filtered.reduce((s, x) => s + (x.duration || 0), 0);
    const avgMs = totalMs / filtered.length;

    document.getElementById('domain-total').textContent = formatDuration(totalMs);
    document.getElementById('domain-visits').textContent = filtered.length;
    document.getElementById('domain-avg').textContent = formatDuration(avgMs);

    // 阅读质量统计
    const depthSessions = filtered.filter(s => (s.maxScrollDepth || 0) > 0);
    if (depthSessions.length > 0) {
      const avgDepth = Math.round(depthSessions.reduce((sum, s) => sum + (s.maxScrollDepth || 0), 0) / depthSessions.length);
      const avgPurity = Math.round(
        depthSessions.reduce((sum, s) => sum + ((s.visibleDuration || 0) / (s.duration || 1)), 0) / depthSessions.length * 100
      );
      const deepCount = depthSessions.filter(s => (s.maxScrollDepth || 0) >= 80).length;
      document.getElementById('domain-avg-depth').textContent = avgDepth + '%';
      document.getElementById('domain-avg-purity').textContent = avgPurity + '%';
      document.getElementById('domain-deep-count').textContent = deepCount;
    } else {
      document.getElementById('domain-avg-depth').textContent = '-';
      document.getElementById('domain-avg-purity').textContent = '-';
      document.getElementById('domain-deep-count').textContent = '0';
    }

    renderDomainChart(filtered);
    renderDomainTimeline(filtered.slice(0, 20));
  }

  function renderDomainChart(sessions) {
    destroyChart('domain');
    const canvas = document.getElementById('domain-chart');
    if (!canvas) return;

    const byDate = {};
    const today = new Date();
    for (let i = 29; i >= 0; i--) {
      const d = formatDate(addDays(today, -i));
      byDate[d] = 0;
    }

    sessions.forEach(s => {
      const d = new Date(s.startTime).toISOString().split('T')[0];
      if (byDate[d] !== undefined) byDate[d] += (s.duration || 0);
    });

    const labels = Object.keys(byDate);
    const data = Object.values(byDate).map(ms => Math.round(ms / 60000));

    chartInstances.domain = new Chart(canvas, {
      type: 'line',
      data: {
        labels: labels.map((d, i) => i % 5 === 0 ? d.slice(5) : ''),
        datasets: [{
          label: '停留时长（分钟）',
          data,
          borderColor: getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim() || '#3b82f6',
          backgroundColor: `rgba(${getComputedStyle(document.documentElement).getPropertyValue('--theme-color-rgb').trim() || '59,130,246'},0.15)`,
          fill: true,
          tension: 0.4,
          pointRadius: 3,
          pointHoverRadius: 6
        }]
      },
      options: CHART_OPTIONS_BASE
    });
  }

  function renderDomainTimeline(sessions) {
    const container = document.getElementById('domain-timeline');
    container.innerHTML = sessions.map(s => {
      const date = new Date(s.startTime);
      const timeStr = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      const maxDepth = s.maxScrollDepth || 0;
      const depthClass = maxDepth >= 80 ? 'depth-high' : (maxDepth >= 30 ? 'depth-medium' : 'depth-low');
      const depthHtml = maxDepth > 0 ? `
        <div class="depth-bar">
          <div class="depth-track">
            <div class="depth-fill ${depthClass}" style="width:${maxDepth}%"></div>
          </div>
          <span class="depth-label">${maxDepth}%</span>
        </div>
      ` : '';
      const url = s.url || '';
      const displayUrl = url.length > 70 ? url.slice(0, 70) + '...' : url;
      const urlHtml = url ? `
        <div class="timeline-url">
          <a href="${url}" target="_blank" rel="noopener noreferrer" title="${url}">${displayUrl}</a>
        </div>
      ` : '';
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

  // 自动补全
  async function updateDomainSuggest(keyword) {
    const list = document.getElementById('domain-suggest');
    if (!keyword || keyword.length < 2) {
      list.classList.add('hidden');
      return;
    }

    if (allDomainNames.length === 0) {
      const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: '', limit: 2000 });
      const set = new Set((sessions || []).map(s => s.domain).filter(Boolean));
      allDomainNames = Array.from(set).sort();
    }

    const matches = allDomainNames.filter(d => d.toLowerCase().includes(keyword.toLowerCase())).slice(0, 8);
    if (matches.length === 0) {
      list.classList.add('hidden');
      return;
    }

    list.innerHTML = matches.map(d => `<li data-domain="${d}">${d}</li>`).join('');
    list.classList.remove('hidden');

    list.querySelectorAll('li').forEach(li => {
      li.addEventListener('click', () => {
        const domain = li.dataset.domain;
        document.getElementById('domain-input').value = domain;
        list.classList.add('hidden');
        showDomainDetail(domain);
      });
    });
  }

  document.getElementById('domain-search').addEventListener('click', () => {
    const domain = document.getElementById('domain-input').value.trim();
    if (domain) showDomainDetail(domain);
  });

  document.getElementById('domain-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      document.getElementById('domain-suggest').classList.add('hidden');
      document.getElementById('domain-search').click();
    }
  });

  document.getElementById('domain-input').addEventListener('input', e => {
    updateDomainSuggest(e.target.value.trim());
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.search-box')) {
      document.getElementById('domain-suggest').classList.add('hidden');
    }
  });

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
      return `
        <div class="snippet-card" data-id="${s.id}" data-url="${(s.url || '').replace(/"/g, '&quot;')}">
          <div class="snippet-text">${escapeHtml(s.text)}</div>
          <div class="snippet-meta">
            <span class="snippet-source">${escapeHtml(s.domain)} · ${escapeHtml(s.title || '')}</span>
            <span>📅 ${timeStr}</span>
            <span class="cat-tag" style="background:${color}22;color:${color}">${s.category || '其他'}</span>
          </div>
          ${(s.keywords || []).length ? `<div class="snippet-keywords">${s.keywords.map(k => `<span>${escapeHtml(k)}</span>`).join('')}</div>` : ''}
          <div class="snippet-actions">
            <button class="btn-copy">📋 复制</button>
            <button class="btn-open">🔗 打开原页面</button>
            <button class="btn-delete">🗑️ 删除</button>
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
      <div class="guide-section">
        <h3>✨ 产品亮点</h3>
        <div class="guide-cards">
          <div class="guide-card">
            <div class="guide-card-icon">🔍</div>
            <div class="guide-card-title">无感记录</div>
            <div class="guide-card-desc">自动追踪网页浏览时长，切换标签页即自动切分会话，无需手动打卡。AFK 智能检测，离开电脑自动暂停，数据真实可靠。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">📊</div>
            <div class="guide-card-title">智能分类管理</div>
            <div class="guide-card-desc">可视化分类规则编辑器，支持域名匹配（精确/后缀）和页面关键词匹配双重规则。自定义分类可拖拽调整优先级，排在前面的分类优先命中，精准归档你的浏览轨迹。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">📖</div>
            <div class="guide-card-title">阅读深度雷达</div>
            <div class="guide-card-desc">独家追踪滚动深度、注意力纯度、深度阅读次数，量化你的真实阅读投入。在域名详情页查看任意网站的历史阅读质量趋势。</div>
          </div>
          <div class="guide-card">
            <div class="guide-card-icon">💡</div>
            <div class="guide-card-title">灵感捕手</div>
            <div class="guide-card-desc">选中文字并复制，自动保存为灵感碎片，附带来源域名、页面标题与关键词，构建你的个人知识库。支持按日期/关键词筛选和 CSV 导出。</div>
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
            <div class="guide-item-desc">选择任意日期，查看当日总时长、访问网站数、浏览页面数和主要分类。24 小时分类堆叠柱状图直观展示全天活跃分布，下方域名排行展示各网站停留时长与占比。单击柱状图图例中的分类，可过滤只查看该分类的域名排行；双击图例取消过滤。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">📊 周视图</div>
            <div class="guide-item-desc">查看最近 7 天的趋势对比柱状图和分类时长汇总饼图。点击柱状图可直接下钻到对应单日。单击任意一张图表的图例分类，两张图表会同步联动过滤，只显示该分类的数据；双击图例恢复全部分类展示。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🌐 域名详情</div>
            <div class="guide-item-desc">展示今日访问域名列表及排名，点击任意域名可查看累计时长、访问次数、平均停留等核心指标，以及阅读深度雷达（平均阅读深度 / 注意力纯度 / 深度阅读次数）和近 30 天趋势图。下方内容摘要时间线记录该域名下的所有灵感碎片。域名分类由「分类管理」页面自动根据规则匹配。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🏷️ 分类管理</div>
            <div class="guide-item-desc">可视化编辑网站分类规则。每个分类支持配置「匹配域名」（精确匹配或后缀匹配，如 .github.com 匹配所有子域名）和「匹配关键词」（页面正文中包含即命中）。列表从上到下即为匹配优先级，可拖动卡片左侧手柄调整顺序。保存后自动重新分类近 7 天的历史数据。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">💡 灵感碎片</div>
            <div class="guide-item-desc">按关键词或日期筛选已保存的灵感碎片，支持复制内容、打开原页面、删除管理。点击「导出 CSV」可将当前筛选结果导出为表格文件，方便在 Excel / Notion 等工具中二次使用。</div>
          </div>
        </div>
      </div>

      <div class="guide-section">
        <h3>⚙️ 快速设置</h3>
        <div class="guide-list">
          <div class="guide-item">
            <div class="guide-item-title">🔌 数据采集开关</div>
            <div class="guide-item-desc">点击浏览器工具栏的 Trace 图标打开 Popup 面板，在设置页可独立控制四项功能：总追踪开关、Badge 时长显示、阅读深度采集、灵感捕手。随时按需开启或关闭。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">📤📥 数据导入与导出</div>
            <div class="guide-item-desc">Dashboard 侧边栏提供「导出数据」（JSON 全量备份）和「导入数据」功能，形成完整的数据闭环。灵感碎片视图还支持导出 CSV 格式，便于在 Excel / Notion 等工具中二次处理。</div>
          </div>
          <div class="guide-item">
            <div class="guide-item-title">🎨 主题色</div>
            <div class="guide-item-desc">在 Popup 设置面板中可自定义 Badge 背景色，选择你喜欢的主题颜色，让扩展图标与浏览器风格保持一致。</div>
          </div>
        </div>
      </div>
    `;
  }

  // ==================== 分类管理 ====================
  let currentCategoryRules = { categories: {} };

  async function loadCategoriesView() {
    try {
      const { rules } = await chrome.runtime.sendMessage({ type: 'getCategoryRules' });
      currentCategoryRules = rules || { categories: {} };
      // 同步更新全局分类名称列表
      const customCats = Object.keys(currentCategoryRules.categories || {});
      allCategoryNames = [...new Set([...Object.keys(CATEGORY_COLORS), ...customCats])];
      renderCategoryList();
    } catch (err) {
      console.error('[Trace Dashboard] loadCategoriesView error:', err);
      document.getElementById('category-list').innerHTML = '<div class="empty-tip">加载失败，请刷新重试</div>';
    }
  }

  function renderCategoryList() {
    const container = document.getElementById('category-list');
    const categories = currentCategoryRules.categories || {};
    const entries = Object.entries(categories);

    if (entries.length === 0) {
      container.innerHTML = `
        <div class="empty-tip">暂无自定义分类规则</div>
        <div class="empty-hint-sub" style="text-align:center;margin-top:16px;color:rgba(148,163,184,0.6)">
          点击右上角「新建分类」添加自定义分类。
        </div>
      `;
      return;
    }

    container.innerHTML = entries.map(([name, rule], index) => {
      const domains = (rule.domains || []).join('\n');
      const keywords = (rule.keywords || []).join('\n');
      const domainCount = (rule.domains || []).length;
      const keywordCount = (rule.keywords || []).length;
      return `
        <div class="category-card" data-name="${escapeAttr(name)}" data-index="${index}" draggable="true">
          <div class="drag-handle" title="拖动调整优先级">⋮⋮</div>
          <div class="category-view">
            <div class="category-view-header">
              <span class="category-view-name">${escapeHtml(name)}</span>
              <span class="category-view-meta">${domainCount} 个域名 · ${keywordCount} 个关键词</span>
              <div class="category-view-actions">
                <button class="btn-edit-cat btn-secondary">编辑</button>
                <button class="btn-delete-cat btn-danger">删除</button>
              </div>
            </div>
          </div>
          <div class="category-edit hidden">
            <div class="category-header">
              <input type="text" class="cat-name-input" value="${escapeAttr(name)}" placeholder="分类名称">
              <button class="btn-save-cat btn-primary">保存</button>
              <button class="btn-cancel-cat btn-secondary">取消</button>
            </div>
            <div class="category-body">
              <div class="category-field">
                <label>匹配域名（每行一个，支持后缀匹配如 .github.com）</label>
                <textarea class="cat-domains-input" rows="4" placeholder="example.com\n.github.com">${escapeHtml(domains)}</textarea>
              </div>
              <div class="category-field">
                <label>匹配关键词（每行一个，页面正文中包含即命中该分类）</label>
                <textarea class="cat-keywords-input" rows="3" placeholder="关键词1\n关键词2">${escapeHtml(keywords)}</textarea>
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
      renderCategoryList();
      showToast('优先级已更新');
    } else {
      showToast('更新失败', 'error');
    }
  }

  document.getElementById('category-list').addEventListener('click', async (e) => {
    const card = e.target.closest('.category-card');
    if (!card) return;
    const oldName = card.dataset.name;

    // 编辑：切换到编辑模式
    if (e.target.classList.contains('btn-edit-cat')) {
      const viewEl = card.querySelector('.category-view');
      const editEl = card.querySelector('.category-edit');
      if (viewEl && editEl) {
        viewEl.classList.add('hidden');
        editEl.classList.remove('hidden');
        card.querySelector('.cat-name-input').focus();
      }
      return;
    }

    // 取消：恢复查看模式或删除新建卡片
    if (e.target.classList.contains('btn-cancel-cat')) {
      if (!oldName) {
        // 新建分类取消，直接移除
        card.remove();
      } else {
        const viewEl = card.querySelector('.category-view');
        const editEl = card.querySelector('.category-edit');
        if (viewEl && editEl) {
          viewEl.classList.remove('hidden');
          editEl.classList.add('hidden');
        }
      }
      return;
    }

    if (e.target.classList.contains('btn-save-cat')) {
      const newName = card.querySelector('.cat-name-input').value.trim();
      const domainsText = card.querySelector('.cat-domains-input').value;
      const keywordsText = card.querySelector('.cat-keywords-input').value;

      if (!newName) {
        showToast('分类名称不能为空', 'error');
        return;
      }

      const domains = domainsText.split('\n').map(s => s.trim()).filter(Boolean);
      const keywords = keywordsText.split('\n').map(s => s.trim()).filter(Boolean);

      // 删除旧名称（如果名称变更）
      if (oldName && oldName !== newName) {
        delete currentCategoryRules.categories[oldName];
      }
      currentCategoryRules.categories[newName] = { domains, keywords };

      const { success } = await chrome.runtime.sendMessage({
        type: 'setCategoryRules',
        rules: currentCategoryRules
      });

      if (success) {
        card.dataset.name = newName;
        renderCategoryList();
        showToast('保存成功');
      } else {
        showToast('保存失败', 'error');
      }
    }

    if (e.target.classList.contains('btn-delete-cat')) {
      if (!confirm(`确定要删除分类「${oldName}」吗？`)) return;
      delete currentCategoryRules.categories[oldName];
      const { success } = await chrome.runtime.sendMessage({
        type: 'setCategoryRules',
        rules: currentCategoryRules
      });
      if (success) {
        loadCategoriesView();
        showToast('删除成功');
      } else {
        showToast('删除失败', 'error');
      }
    }
  });

  document.getElementById('btn-add-category').addEventListener('click', () => {
    const container = document.getElementById('category-list');
    container.querySelectorAll('.empty-tip, .empty-hint-sub').forEach(el => el.remove());

    const newCard = document.createElement('div');
    newCard.className = 'category-card';
    newCard.dataset.name = '';
    newCard.innerHTML = `
      <div class="category-edit">
        <div class="category-header">
          <input type="text" class="cat-name-input" value="" placeholder="新分类名称">
          <button class="btn-save-cat btn-primary">保存</button>
          <button class="btn-cancel-cat btn-secondary">取消</button>
        </div>
        <div class="category-body">
          <div class="category-field">
            <label>匹配域名（每行一个，支持后缀匹配如 .github.com）</label>
            <textarea class="cat-domains-input" rows="4" placeholder="example.com\n.github.com"></textarea>
          </div>
          <div class="category-field">
            <label>匹配关键词（每行一个，页面正文中包含即命中该分类）</label>
            <textarea class="cat-keywords-input" rows="3" placeholder="关键词1\n关键词2"></textarea>
          </div>
        </div>
      </div>
    `;
    container.appendChild(newCard);
    newCard.querySelector('.cat-name-input').focus();
  });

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
          alert(`导入成功！\nSessions: ${result.sessionsImported} 条\nDailyStats: ${result.dailyStatsImported} 条\nSnippets: ${result.snippetsImported} 条`);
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

  // 日视图日历
  const dayCalendar = new CalendarPicker({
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

  // 周视图日历
  const weekCalendar = new CalendarPicker({
    triggerId: 'week-date-trigger',
    popupId: 'week-calendar-popup',
    prevId: 'week-cal-prev',
    nextId: 'week-cal-next',
    titleId: 'week-cal-title',
    daysId: 'week-cal-days',
    hintId: 'week-cal-hint',
    weekMode: true,
    onSelect: (dateStr) => {
      weekEndDate = new Date(dateStr);
      loadWeekView(dateStr);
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

  // 日视图筛选清除
  document.getElementById('day-filter-clear').addEventListener('click', clearDayCategoryFilter);
  // 周视图筛选清除
  document.getElementById('week-filter-clear').addEventListener('click', clearWeekCategoryFilter);

  // ==================== 初始化 ====================
  loadThemeColor().then(() => {
    loadDayView(formatDate(currentDate));
  });

})();
