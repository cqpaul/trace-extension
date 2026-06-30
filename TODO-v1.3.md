# Trace v1.3 开发 TODO — 知识图谱 + 时光回溯

> 范围：仅实现「知识图谱可视化」和「沉浸式时光回溯视图」两大功能，其余功能暂不加入。

---

## 目录

- [Phase 0: 准备工作](#phase-0-准备工作)
- [Phase 1: 知识图谱可视化](#phase-1-知识图谱可视化)
- [Phase 2: 沉浸式时光回溯视图](#phase-2-沉浸式时光回溯视图)
- [Phase 3: 集成联调](#phase-3-集成联调)
- [文件修改清单](#文件修改清单)
- [关键技术细节](#关键技术细节)

---

## Phase 0: 准备工作

### Task 0.1: 引入 Cytoscape.js 图可视化库

**目标：** 下载 cytoscape.min.js 放入 `lib/` 目录，在 dashboard.html 中引入。

**操作：**
1. 访问 https://unpkg.com/cytoscape@3.26.0/dist/cytoscape.min.js
2. 保存到 `lib/cytoscape.min.js`
3. 在 `dashboard/dashboard.html` 第 8 行后新增：
   ```html
   <script src="../lib/cytoscape.min.js"></script>
   ```

**验证：** 在浏览器控制台输入 `typeof cytoscape !== 'undefined'` 应返回 `true`。

---

### Task 0.2: 确认数据接口满足度

**目标：** 确认现有 `getSessions` 接口返回的字段足以支撑两个新视图的数据需求。

**现有接口验证：**
```javascript
// dashboard.js 中已有调用方式
const { sessions } = await chrome.runtime.sendMessage({
  type: 'getSessions',
  date: dateStr,  // 可传日期，也可不传获取全部
  limit: 200
});
```

**session 字段检查（来自 background.js 数据模型）：**
| 字段 | 知识图谱需要 | 时光回溯需要 |
|------|------------|------------|
| `domain` | 是（节点ID） | 是（显示来源） |
| `url` | 否 | 是（点击打开） |
| `title` | 是（节点label） | 是（卡片标题） |
| `startTime` | 是（排序建边） | 是（时间轴排序） |
| `duration` | 是（节点大小） | 是（显示时长） |
| `category` | 是（节点颜色） | 是（卡片着色） |
| `scrollDepth` / `maxScrollDepth` | 否 | 是（深度指示器） |
| `summary` | 可选 | 是（卡片摘要） |
| `keywords` | 可选 | 可选 |
| `favicon` | 否 | 可选 |

**结论：** 现有数据结构完全满足需求，无需修改 background.js。

**验证方式：** 在 Dashboard 控制台执行：
```javascript
chrome.runtime.sendMessage({ type: 'getSessions', date: '', limit: 5 })
  .then(r => console.log(r.sessions[0]));
```
确认上述字段均存在。

---

## Phase 1: 知识图谱可视化

### Task 1.1: HTML — 新增导航项与图谱容器

**修改文件：** `dashboard/dashboard.html`

**步骤 1：** 在侧边栏 `<nav class="sidebar-nav">` 中，在「域名详情」和「灵感碎片」之间插入新导航项（约第 30 行后）：

```html
<button class="nav-item" data-view="graph">
  <span class="nav-icon">🕸️</span>
  <span>知识图谱</span>
</button>
```

**步骤 2：** 在「灵感碎片视图」`</section>` 之前（约第 266 行前），新增知识图谱视图容器：

```html
<!-- 知识图谱视图 -->
<section id="view-graph" class="view-section">
  <header class="view-header">
    <h2>知识图谱</h2>
    <div style="display:flex;align-items:center;gap:10px">
      <span style="font-size:12px;color:rgba(148,163,184,0.6)">节点大小 = 停留时长 · 连线粗细 = 跳转频次</span>
      <div class="date-selector" style="position:relative">
        <div class="custom-date-trigger" id="graph-date-trigger">
          <span class="date-text" id="graph-date-text">最近7天</span>
          <span class="date-icon">📅</span>
        </div>
        <div class="calendar-popup hidden" id="graph-calendar-popup">
          <div class="cal-header">
            <button class="cal-nav" id="graph-cal-prev">‹</button>
            <span class="cal-title" id="graph-cal-title"></span>
            <button class="cal-nav" id="graph-cal-next">›</button>
          </div>
          <div class="cal-weekdays">
            <span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>
          </div>
          <div class="cal-days" id="graph-cal-days"></div>
        </div>
      </div>
    </div>
  </header>
  <div class="stats-cards" id="graph-stats">
    <div class="stat-card">
      <span id="graph-node-count" class="stat-value">0</span>
      <span class="stat-label">知识节点</span>
    </div>
    <div class="stat-card">
      <span id="graph-edge-count" class="stat-value">0</span>
      <span class="stat-label">关联路径</span>
    </div>
    <div class="stat-card">
      <span id="graph-top-cluster" class="stat-value">-</span>
      <span class="stat-label">最大聚类</span>
    </div>
    <div class="stat-card">
      <span id="graph-density" class="stat-value">0</span>
      <span class="stat-label">图谱密度</span>
    </div>
  </div>
  <div class="chart-card graph-card">
    <div id="graph-container" class="graph-container">
      <div class="empty-tip">加载中...</div>
    </div>
  </div>
  <div class="chart-card" id="graph-detail-card" style="display:none">
    <h3>节点详情</h3>
    <div id="graph-node-detail"></div>
  </div>
</section>
```

---

### Task 1.2: CSS — 新增图谱专用样式

**修改文件：** `dashboard/dashboard.css`

**在文件末尾（约第 1867 行后）追加：**

```css
/* ==================== 知识图谱 ==================== */
.graph-card {
  padding: 0;
  overflow: hidden;
  min-height: 520px;
}

.graph-container {
  width: 100%;
  height: 520px;
  position: relative;
  background: #0b1120;
}

.graph-container .empty-tip {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Cytoscape 节点 tooltip */
.cy-tooltip {
  position: absolute;
  background: rgba(15, 23, 42, 0.95);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  padding: 10px 14px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.9);
  pointer-events: none;
  z-index: 50;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  max-width: 240px;
}

.cy-tooltip .tt-domain {
  font-weight: 600;
  color: #fff;
  margin-bottom: 4px;
}

.cy-tooltip .tt-meta {
  color: rgba(148, 163, 184, 0.7);
  font-size: 11px;
  line-height: 1.5;
}

/* 图例 */
.graph-legend {
  position: absolute;
  bottom: 16px;
  left: 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  background: rgba(15, 23, 42, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  padding: 10px 14px;
  backdrop-filter: blur(8px);
}

.graph-legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.7);
}

.graph-legend-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

/* 节点详情面板 */
#graph-node-detail {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.node-detail-header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.node-detail-color {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  flex-shrink: 0;
}

.node-detail-title {
  font-size: 15px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.9);
}

.node-detail-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  margin-top: 4px;
}

.node-detail-stat {
  background: rgba(255, 255, 255, 0.04);
  border-radius: 8px;
  padding: 10px 12px;
  text-align: center;
}

.node-detail-stat .value {
  font-size: 18px;
  font-weight: 300;
  color: #fff;
  display: block;
}

.node-detail-stat .label {
  font-size: 11px;
  color: rgba(148, 163, 184, 0.6);
  margin-top: 2px;
}

.node-detail-neighbors {
  margin-top: 6px;
}

.node-detail-neighbors h4 {
  font-size: 12px;
  color: rgba(148, 163, 184, 0.7);
  margin-bottom: 8px;
  font-weight: 500;
}

.neighbor-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.neighbor-tag {
  font-size: 11px;
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.75);
}
```

---

### Task 1.3: JS — 实现知识图谱核心逻辑

**修改文件：** `dashboard/dashboard.js`

**步骤 1：** 在 `switchView` 函数的 if-else 链中，在 `else if (view === 'guide')` 之前新增（约第 154 行前）：

```javascript
else if (view === 'graph') loadGraphView();
```

**步骤 2：** 在 `dashboard.js` 末尾（约第 2373 行 `})();` 之前），插入完整的图谱模块：

```javascript
// ==================== 知识图谱视图 ====================

let cyInstance = null;
let currentGraphDate = formatDate(new Date());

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
    document.getElementById('graph-container').innerHTML =
      '<div class="empty-tip">最近7天无浏览数据，图谱无法生成</div>';
    document.getElementById('graph-stats').style.display = 'none';
    document.getElementById('graph-detail-card').style.display = 'none';
    return;
  }

  document.getElementById('graph-stats').style.display = 'grid';
  const graphData = buildGraphData(allSessions);
  renderGraphStats(graphData);
  renderCytoscapeGraph(graphData);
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

  // 过滤孤立节点（可选：只出现在边中的节点 + 时长top节点）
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

  return {
    nodes: nodeArray,
    edges: filteredEdges,
    clusters,
    totalNodes: nodeArray.length,
    totalEdges: filteredEdges.length
  };
}

function renderGraphStats(graphData) {
  document.getElementById('graph-node-count').textContent = graphData.totalNodes;
  document.getElementById('graph-edge-count').textContent = graphData.totalEdges;

  const topCluster = Object.entries(graphData.clusters).sort((a, b) => b[1] - a[1])[0];
  document.getElementById('graph-top-cluster').textContent = topCluster ? topCluster[0] : '-';

  // 密度 = 实际边数 / 最大可能边数
  const maxEdges = graphData.totalNodes * (graphData.totalNodes - 1) / 2;
  const density = maxEdges > 0 ? (graphData.totalEdges / maxEdges).toFixed(3) : '0';
  document.getElementById('graph-density').textContent = density;
}

function renderCytoscapeGraph(graphData) {
  const container = document.getElementById('graph-container');
  container.innerHTML = '';

  // 计算节点大小映射（基于 duration）
  const maxDuration = Math.max(...graphData.nodes.map(n => n.duration), 1);
  const minNodeSize = 20;
  const maxNodeSize = 60;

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
      width: 1 + (e.weight / maxWeight) * 4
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
          'color': 'rgba(255,255,255,0.85)',
          'font-size': '10px',
          'text-valign': 'bottom',
          'text-halign': 'center',
          'text-margin-y': 4,
          'text-background-color': 'rgba(11,17,32,0.7)',
          'text-background-opacity': 1,
          'text-background-padding': '2px 6px',
          'text-background-shape': 'roundrectangle',
          'border-width': 2,
          'border-color': 'rgba(255,255,255,0.15)',
          'transition-property': 'background-color, border-color, width, height',
          'transition-duration': '0.3s'
        }
      },
      {
        selector: 'edge',
        style: {
          'width': 'data(width)',
          'line-color': 'rgba(148,163,184,0.25)',
          'target-arrow-color': 'rgba(148,163,184,0.2)',
          'target-arrow-shape': 'triangle',
          'arrow-scale': 0.6,
          'curve-style': 'bezier',
          'opacity': 0.7
        }
      },
      {
        selector: 'node:selected',
        style: {
          'border-color': '#fff',
          'border-width': 3,
          'background-color': ele => adjustColorBrightness(getCategoryColor(ele.data('category') || '其他'), 30)
        }
      },
      {
        selector: 'node.hover',
        style: {
          'border-color': 'rgba(255,255,255,0.5)'
        }
      }
    ],
    layout: {
      name: 'cose',
      padding: 30,
      nodeRepulsion: 8000,
      idealEdgeLength: 80,
      edgeElasticity: 100,
      nestingFactor: 5,
      gravity: 30,
      numIter: 1000,
      initialTemp: 200,
      coolingFactor: 0.95,
      minTemp: 1.0,
      animate: true,
      animationDuration: 800
    },
    minZoom: 0.3,
    maxZoom: 3,
    wheelSensitivity: 0.3
  });

  // 交互：点击节点显示详情
  cyInstance.on('tap', 'node', evt => {
    const node = evt.target;
    showNodeDetail(node.data(), graphData);
  });

  // 交互：点击空白处隐藏详情
  cyInstance.on('tap', evt => {
    if (evt.target === cyInstance) {
      document.getElementById('graph-detail-card').style.display = 'none';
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

  const color = getCategoryColor(data.category || '其他');

  detailEl.innerHTML = `
    <div class="node-detail-header">
      <div class="node-detail-color" style="background:${color}"></div>
      <div class="node-detail-title">${escapeHtml(data.label)}</div>
    </div>
    <div class="node-detail-stats">
      <div class="node-detail-stat">
        <span class="value">${formatDuration(data.duration)}</span>
        <span class="label">累计停留</span>
      </div>
      <div class="node-detail-stat">
        <span class="value">${data.visitCount}</span>
        <span class="label">访问次数</span>
      </div>
      <div class="node-detail-stat">
        <span class="value">${escapeHtml(data.category || '其他')}</span>
        <span class="label">所属分类</span>
      </div>
    </div>
    ${neighbors.length > 0 ? `
    <div class="node-detail-neighbors">
      <h4>常与此站点一起浏览 (${neighbors.length})</h4>
      <div class="neighbor-list">
        ${neighbors.slice(0, 10).map(n => `
          <span class="neighbor-tag">${escapeHtml(n.domain)} (${n.weight}次)</span>
        `).join('')}
      </div>
    </div>
    ` : ''}
  `;

  detailCard.style.display = 'block';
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
      <div class="graph-legend-item">
        <div class="graph-legend-dot" style="background:${color}"></div>
        <span>${escapeHtml(cat)} (${count})</span>
      </div>
    `;
  });

  container.appendChild(legend);
}

function adjustColorBrightness(hex, percent) {
  const num = parseInt(hex.replace('#', ''), 16);
  const r = Math.min(255, Math.max(0, (num >> 16) + percent));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0x00FF) + percent));
  const b = Math.min(255, Math.max(0, (num & 0x0000FF) + percent));
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

// 知识图谱日历
let graphCalendar = null;

// 在初始化区域创建日历（放在最后与其他日历一起）
// 注意：需要在现有日历初始化代码之后添加
```

**步骤 3：** 在日历初始化区域（约第 1806 行 `snippetCalendar.setDisplayText(currentSnippetDate);` 之后），新增图谱日历：

```javascript
// 知识图谱日历
graphCalendar = new CalendarPicker({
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
```

---

## Phase 2: 沉浸式时光回溯视图

### Task 2.1: HTML — 新增时光回溯导航与容器

**修改文件：** `dashboard/dashboard.html`

**步骤 1：** 在侧边栏导航中，在「日视图」和「周视图」之间插入（约第 22 行后）：

```html
<button class="nav-item" data-view="timeline">
  <span class="nav-icon">🌊</span>
  <span>时光回溯</span>
</button>
```

**步骤 2：** 在「日视图」`</section>` 之前（约第 66 行前），新增时光回溯视图：

```html
<!-- 时光回溯视图 -->
<section id="view-timeline" class="view-section">
  <header class="view-header">
    <h2>时光回溯</h2>
    <div style="display:flex;align-items:center;gap:10px">
      <button id="btn-ai-timeline-story" class="btn-primary" title="AI 生成今日故事">✨ 今日故事</button>
      <div class="date-selector" style="position:relative">
        <div class="custom-date-trigger" id="timeline-date-trigger">
          <span class="date-text" id="timeline-date-text">今日</span>
          <span class="date-icon">📅</span>
        </div>
        <div class="calendar-popup hidden" id="timeline-calendar-popup">
          <div class="cal-header">
            <button class="cal-nav" id="timeline-cal-prev">‹</button>
            <span class="cal-title" id="timeline-cal-title"></span>
            <button class="cal-nav" id="timeline-cal-next">›</button>
          </div>
          <div class="cal-weekdays">
            <span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>
          </div>
          <div class="cal-days" id="timeline-cal-days"></div>
        </div>
      </div>
    </div>
  </header>
  <div class="stats-cards">
    <div class="stat-card">
      <span id="timeline-total" class="stat-value">0h 0m</span>
      <span class="stat-label">当日总时长</span>
    </div>
    <div class="stat-card">
      <span id="timeline-sessions" class="stat-value">0</span>
      <span class="stat-label">浏览会话</span>
    </div>
    <div class="stat-card">
      <span id="timeline-avg-depth" class="stat-value">0%</span>
      <span class="stat-label">平均阅读深度</span>
    </div>
    <div class="stat-card">
      <span id="timeline-peak-hour" class="stat-value">-</span>
      <span class="stat-label">活跃高峰</span>
    </div>
  </div>
  <div class="chart-card timeline-card">
    <div id="timeline-river" class="timeline-river">
      <div class="empty-tip">加载中...</div>
    </div>
  </div>
</section>
```

---

### Task 2.2: CSS — 新增时光回溯专用样式

**修改文件：** `dashboard/dashboard.css`

**在图谱样式之后追加：**

```css
/* ==================== 时光回溯视图 ==================== */
.timeline-card {
  padding: 24px 32px;
  min-height: 520px;
}

.timeline-river {
  position: relative;
  padding-left: 48px;
}

/* 中央时间轴线 */
.timeline-river::before {
  content: '';
  position: absolute;
  left: 20px;
  top: 0;
  bottom: 0;
  width: 2px;
  background: linear-gradient(
    to bottom,
    transparent 0%,
    rgba(var(--theme-color-rgb, 59, 130, 246), 0.3) 10%,
    rgba(var(--theme-color-rgb, 59, 130, 246), 0.3) 90%,
    transparent 100%
  );
}

/* 时段标记 */
.timeline-period {
  position: relative;
  margin-bottom: 8px;
}

.timeline-period-label {
  position: absolute;
  left: -48px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 11px;
  color: rgba(148, 163, 184, 0.5);
  width: 40px;
  text-align: right;
  font-weight: 600;
}

.timeline-period-label::after {
  content: '';
  position: absolute;
  right: -10px;
  top: 50%;
  transform: translateY(-50%);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgba(var(--theme-color-rgb, 59, 130, 246), 0.5);
}

/* 时光卡片 */
.timeline-card-item {
  position: relative;
  margin-bottom: 14px;
  margin-left: 16px;
  background: rgba(30, 41, 59, 0.5);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 14px;
  padding: 14px 18px;
  transition: all 0.25s ease;
  cursor: pointer;
}

.timeline-card-item::before {
  content: '';
  position: absolute;
  left: -20px;
  top: 20px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--card-color, var(--theme-color, #3b82f6));
  border: 2px solid #0b1120;
  box-shadow: 0 0 0 2px var(--card-color, var(--theme-color, #3b82f6));
  z-index: 2;
}

.timeline-card-item::after {
  content: '';
  position: absolute;
  left: -16px;
  top: 24px;
  width: 16px;
  height: 2px;
  background: linear-gradient(to right, var(--card-color, var(--theme-color, #3b82f6)), transparent);
  opacity: 0.4;
}

.timeline-card-item:hover {
  background: rgba(30, 41, 59, 0.75);
  border-color: rgba(255, 255, 255, 0.12);
  transform: translateX(4px);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
}

/* 卡片头部 */
.timeline-card-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.timeline-card-favicon {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  flex-shrink: 0;
  object-fit: cover;
}

.timeline-card-domain {
  font-size: 12px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.8);
  flex: 1;
}

.timeline-card-time {
  font-size: 11px;
  color: rgba(148, 163, 184, 0.6);
  white-space: nowrap;
}

.timeline-card-duration {
  font-size: 11px;
  color: var(--card-color, var(--theme-color, #3b82f6));
  font-weight: 600;
  background: rgba(255, 255, 255, 0.05);
  padding: 2px 8px;
  border-radius: 6px;
  white-space: nowrap;
}

/* 卡片标题与摘要 */
.timeline-card-title {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.9);
  line-height: 1.5;
  margin-bottom: 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.timeline-card-summary {
  font-size: 12px;
  color: rgba(148, 163, 184, 0.65);
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  margin-bottom: 8px;
}

/* 卡片底部：分类标签 + 阅读深度 */
.timeline-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.timeline-card-cat {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 4px;
  background: var(--card-color-bg, rgba(255,255,255,0.08));
  color: var(--card-color, #fff);
}

/* 阅读深度条 */
.timeline-depth-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  max-width: 120px;
}

.timeline-depth-track {
  flex: 1;
  height: 4px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 2px;
  overflow: hidden;
}

.timeline-depth-fill {
  height: 100%;
  border-radius: 2px;
  transition: width 0.6s ease;
}

.timeline-depth-label {
  font-size: 10px;
  color: rgba(148, 163, 184, 0.5);
  white-space: nowrap;
}

/* 展开详情 */
.timeline-card-detail {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  display: none;
}

.timeline-card-item.expanded .timeline-card-detail {
  display: block;
}

.timeline-card-detail .detail-url {
  font-size: 11px;
  margin-bottom: 8px;
}

.timeline-card-detail .detail-url a {
  color: var(--theme-color-light, #60a5fa);
  text-decoration: none;
  word-break: break-all;
}

.timeline-card-detail .detail-url a:hover {
  text-decoration: underline;
}

.timeline-card-detail .detail-keywords {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.timeline-card-detail .detail-keywords span {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 4px;
  background: rgba(var(--theme-color-rgb, 59, 130, 246), 0.12);
  color: var(--theme-color-light, #60a5fa);
}

/* 空状态 */
.timeline-river .empty-tip {
  padding: 120px 20px;
}
```

---

### Task 2.3: JS — 实现时光回溯核心逻辑

**修改文件：** `dashboard/dashboard.js`

**步骤 1：** 在 `switchView` 函数的 if-else 链中，在 `else if (view === 'day')` 之前新增（约第 143 行前）：

```javascript
else if (view === 'timeline') loadTimelineView(formatDate(currentDate));
```

**步骤 2：** 在 dashboard.js 末尾、图谱代码之后，插入时光回溯模块：

```javascript
// ==================== 时光回溯视图 ====================

let currentTimelineDate = formatDate(new Date());
let timelineCalendar = null;

async function loadTimelineView(dateStr) {
  currentTimelineDate = dateStr;
  if (timelineCalendar) {
    timelineCalendar.selectedDate = dateStr;
    timelineCalendar.setDisplayText(dateStr);
  }

  const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr, limit: 200 });
  const list = sessions || [];

  if (list.length === 0) {
    document.getElementById('timeline-river').innerHTML =
      '<div class="empty-tip">当日无浏览数据</div>';
    document.getElementById('timeline-total').textContent = '0h 0m';
    document.getElementById('timeline-sessions').textContent = '0';
    document.getElementById('timeline-avg-depth').textContent = '0%';
    document.getElementById('timeline-peak-hour').textContent = '-';
    return;
  }

  // 按时间排序
  list.sort((a, b) => a.startTime - b.startTime);

  // 计算统计
  const totalDuration = list.reduce((s, x) => s + (x.duration || 0), 0);
  const depthSessions = list.filter(s => (s.maxScrollDepth || 0) > 0);
  const avgDepth = depthSessions.length > 0
    ? Math.round(depthSessions.reduce((sum, s) => sum + (s.maxScrollDepth || 0), 0) / depthSessions.length)
    : 0;

  // 活跃高峰小时
  const hourMap = {};
  list.forEach(s => {
    const h = new Date(s.startTime).getHours();
    hourMap[h] = (hourMap[h] || 0) + (s.duration || 0);
  });
  const peakHour = Object.entries(hourMap).sort((a, b) => b[1] - a[1])[0];

  document.getElementById('timeline-total').textContent = formatDuration(totalDuration);
  document.getElementById('timeline-sessions').textContent = list.length;
  document.getElementById('timeline-avg-depth').textContent = avgDepth + '%';
  document.getElementById('timeline-peak-hour').textContent = peakHour ? `${peakHour[0]}:00` : '-';

  renderTimelineRiver(list);
}

function renderTimelineRiver(sessions) {
  const container = document.getElementById('timeline-river');

  // 按时段分组
  const periods = [
    { label: '凌晨', start: 0, end: 6, sessions: [] },
    { label: '早晨', start: 6, end: 9, sessions: [] },
    { label: '上午', start: 9, end: 12, sessions: [] },
    { label: '下午', start: 12, end: 14, sessions: [] },
    { label: '午后', start: 14, end: 18, sessions: [] },
    { label: '傍晚', start: 18, end: 21, sessions: [] },
    { label: '夜晚', start: 21, end: 24, sessions: [] }
  ];

  sessions.forEach(s => {
    const h = new Date(s.startTime).getHours();
    const p = periods.find(p => h >= p.start && h < p.end);
    if (p) p.sessions.push(s);
  });

  let html = '';
  periods.forEach(period => {
    if (period.sessions.length === 0) return;

    html += `
      <div class="timeline-period">
        <div class="timeline-period-label">${period.label}</div>
    `;

    period.sessions.forEach(s => {
      const color = getCategoryColor(s.category || '其他');
      const colorBg = color + '18'; // 10% opacity hex
      const date = new Date(s.startTime);
      const timeStr = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      const maxDepth = s.maxScrollDepth || 0;
      const depthColor = maxDepth >= 80 ? '#22c55e' : (maxDepth >= 30 ? '#eab308' : '#ef4444');
      const durationStr = formatDuration(s.duration || 0);
      const domain = s.domain || '未知';
      const title = (s.title || domain).substring(0, 80);
      const summary = (s.summary || '').substring(0, 120);
      const url = s.url || '';
      const keywords = (s.keywords || []).slice(0, 5);

      html += `
        <div class="timeline-card-item" data-url="${escapeAttr(url)}" style="--card-color:${color};--card-color-bg:${colorBg}">
          <div class="timeline-card-header">
            <span class="timeline-card-domain">${escapeHtml(domain)}</span>
            <span class="timeline-card-time">${timeStr}</span>
            <span class="timeline-card-duration">${durationStr}</span>
          </div>
          <div class="timeline-card-title">${escapeHtml(title)}</div>
          ${summary ? `<div class="timeline-card-summary">${escapeHtml(summary)}</div>` : ''}
          <div class="timeline-card-footer">
            <span class="timeline-card-cat" style="background:${colorBg};color:${color}">${escapeHtml(s.category || '其他')}</span>
            ${maxDepth > 0 ? `
            <div class="timeline-depth-bar">
              <div class="timeline-depth-track">
                <div class="timeline-depth-fill" style="width:${maxDepth}%;background:${depthColor}"></div>
              </div>
              <span class="timeline-depth-label">深度 ${maxDepth}%</span>
            </div>
            ` : ''}
          </div>
          <div class="timeline-card-detail">
            ${url ? `<div class="detail-url"><a href="${url}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a></div>` : ''}
            ${keywords.length > 0 ? `<div class="detail-keywords">${keywords.map(k => `<span>${escapeHtml(k)}</span>`).join('')}</div>` : ''}
          </div>
        </div>
      `;
    });

    html += '</div>';
  });

  container.innerHTML = html;

  // 绑定点击展开事件
  container.querySelectorAll('.timeline-card-item').forEach(card => {
    card.addEventListener('click', (e) => {
      // 如果点击的是链接，不展开
      if (e.target.closest('a')) return;
      card.classList.toggle('expanded');
    });
  });
}

// 时光回溯日历
timelineCalendar = new CalendarPicker({
  triggerId: 'timeline-date-trigger',
  popupId: 'timeline-calendar-popup',
  prevId: 'timeline-cal-prev',
  nextId: 'timeline-cal-next',
  titleId: 'timeline-cal-title',
  daysId: 'timeline-cal-days',
  onSelect: (dateStr) => {
    currentTimelineDate = dateStr;
    timelineCalendar.setDisplayText(dateStr);
    loadTimelineView(dateStr);
  }
});
timelineCalendar.selectedDate = currentTimelineDate;
timelineCalendar.setDisplayText(currentTimelineDate);

// AI 今日故事按钮
document.getElementById('btn-ai-timeline-story').addEventListener('click', generateTimelineStory);

async function generateTimelineStory() {
  const dateStr = currentTimelineDate;
  const { sessions } = await chrome.runtime.sendMessage({ type: 'getSessions', date: dateStr, limit: 200 });
  if (!sessions || sessions.length === 0) {
    showToast('当日无数据，无法生成故事', 'error');
    return;
  }

  sessions.sort((a, b) => a.startTime - b.startTime);

  const fragments = sessions.map((s, i) => {
    const t = new Date(s.startTime);
    const time = `${String(t.getHours()).padStart(2,'0')}:${String(t.getMinutes()).padStart(2,'0')}`;
    return `${time} [${s.category || '其他'}] ${s.domain} - ${s.title || ''}（停留 ${formatDuration(s.duration || 0)}）`;
  }).join('\n');

  const prompt = `请根据以下用户一天的浏览记录，用轻松、有画面感的中文写一段「今日浏览故事」。像一位了解用户的朋友在讲述他的一天，可以带一点幽默和洞察，但不要评判。控制在200字以内。\n\n日期：${dateStr}\n浏览记录：\n${fragments}`;

  openAiModal(`📖 今日故事 · ${dateStr}`);
  try {
    for await (const chunk of callAIStream([{ role: 'user', content: prompt }])) {
      appendAiResult(chunk);
    }
    finishAiResult();
  } catch (err) {
    document.getElementById('ai-result-status').textContent = '出错';
    appendAiResult(`\n\n[错误] ${err.message}`);
    showToast(err.message, 'error');
  }
}
```

---

## Phase 3: 集成联调

### Task 3.1: 视图切换适配

**修改文件：** `dashboard/dashboard.js`

确认 `switchView` 函数完整包含所有视图分支：

```javascript
function switchView(view) {
  document.querySelectorAll('.nav-item').forEach(el =>
    el.classList.toggle('active', el.dataset.view === view)
  );
  document.querySelectorAll('.view-section').forEach(el =>
    el.classList.toggle('active', el.id === 'view-' + view)
  );

  if (view === 'timeline') loadTimelineView(formatDate(currentDate));
  else if (view === 'day') loadDayView(formatDate(currentDate));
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
  else if (view === 'ai') loadAiConfigView();
  else if (view === 'graph') loadGraphView();
  else if (view === 'guide') loadGuideView();
}
```

---

### Task 3.2: 主题色适配

**检查点：**
- [ ] 知识图谱中节点颜色使用 `getCategoryColor()`，已自动适配
- [ ] 时光回溯卡片颜色使用 `getCategoryColor()`，已自动适配
- [ ] 时间轴线使用 `--theme-color-rgb`，切换主题色后需重新渲染或刷新页面生效
- [ ] 图例颜色自动跟随分类配色

**注意：** 由于 Cytoscape.js 渲染后不会自动响应 CSS 变量变化，切换主题色后建议用户刷新页面或重新进入知识图谱视图。

---

### Task 3.3: 性能与空状态

**检查清单：**

| 检查项 | 知识图谱 | 时光回溯 |
|--------|---------|---------|
| 无数据空状态 | 显示 "最近7天无浏览数据，图谱无法生成" | 显示 "当日无浏览数据" |
| 大量数据 (>100条) | 限制节点数为有连接节点+时长top节点 | 虚拟滚动或非必须（200条以内原生DOM可承受） |
| 日期切换 | 重新构建图数据并渲染 | 重新渲染时间线 |
| 视图切换再返回 | 销毁/重建 Cytoscape 实例，避免内存泄漏 | 清空容器重新渲染 |

---

### Task 3.4: 验证清单

**功能验证：**
- [ ] 侧边栏出现「知识图谱」和「时光回溯」两个新入口
- [ ] 点击「知识图谱」：力导向图正确渲染，节点大小与停留时长成正比
- [ ] 知识图谱：hover 节点显示 tooltip，点击节点显示详情面板
- [ ] 知识图谱：日期选择器可切换，重新计算最近7天数据
- [ ] 知识图谱：图例正确显示各分类及节点数量
- [ ] 点击「时光回溯」：时间线按时段分组渲染，卡片颜色与分类一致
- [ ] 时光回溯：点击卡片可展开/收起详情，点击链接可打开原页面
- [ ] 时光回溯：统计卡片（总时长、会话数、平均深度、活跃高峰）正确计算
- [ ] 时光回溯：「今日故事」按钮可调用 AI 生成故事
- [ ] 两个新视图与其他视图切换无冲突

---

## 文件修改清单

| 文件 | 修改类型 | 修改内容 |
|------|---------|---------|
| `lib/cytoscape.min.js` | 新增 | 引入 Cytoscape.js 图可视化库（约300KB） |
| `dashboard/dashboard.html` | 修改 | 新增两个 nav-item、两个 view-section、引入 cytoscape |
| `dashboard/dashboard.css` | 修改 | 新增知识图谱样式 + 时光回溯样式 |
| `dashboard/dashboard.js` | 修改 | 新增 `loadGraphView`、`loadTimelineView` 及全部辅助函数，修改 `switchView` |

---

## 关键技术细节

### 1. 图数据构建算法

```
输入：sessions[]（按 startTime 排序）
输出：nodes[], edges[]

节点构建：
  对每个 session，按 domain 累加 duration 和 visitCount

边构建：
  对每对相邻 session (i-1, i)：
    如果 domain 不同：
      在 domain(i-1) 和 domain(i) 之间建立/累加边权重

过滤：
  只保留 weight >= 1 的边
  只保留有连接的节点 或 停留时长 > 1分钟的节点
```

### 2. Cytoscape.js 布局参数说明

| 参数 | 值 | 作用 |
|------|-----|------|
| `name: 'cose'` | - | Compound Spring Embedder，力导向布局 |
| `nodeRepulsion: 8000` | - | 节点排斥力，越大节点间距越大 |
| `idealEdgeLength: 80` | - | 理想边长度 |
| `gravity: 30` | - | 向中心引力，防止节点飞散 |
| `animate: true` | - | 布局动画，视觉效果更自然 |

### 3. 时光回溯时段分组

| 时段 | 时间范围 | 视觉暗示 |
|------|---------|---------|
| 凌晨 | 00:00 - 06:00 | 低活跃度，卡片较少 |
| 早晨 | 06:00 - 09:00 | - |
| 上午 | 09:00 - 12:00 | 工作高峰期 |
| 下午 | 12:00 - 14:00 | 午休时段 |
| 午后 | 14:00 - 18:00 | 工作高峰期 |
| 傍晚 | 18:00 - 21:00 | - |
| 夜晚 | 21:00 - 24:00 | 娱乐/学习时段 |

### 4. 性能优化建议

- **知识图谱：** 如果7天内 session 数量超过 500，建议只取最近 3 天或限制节点数为 top 50
- **时光回溯：** 200 条以内的 session 用原生 DOM 渲染即可，无需虚拟滚动
- **Cytoscape 实例：** 视图切换时销毁旧实例（`cyInstance.destroy()`），避免内存泄漏

---

> **开发顺序建议：** 先完成时光回溯（纯 DOM 渲染，无外部依赖，实现快），再攻克知识图谱（需要引入 Cytoscape.js，调试布局参数）。每完成一个功能即可独立测试验证。