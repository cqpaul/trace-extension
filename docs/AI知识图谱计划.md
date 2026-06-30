# AI 知识图谱功能计划

> 基于 Trace v1.3 现有知识图谱能力，结合大模型 AI 技术，设计一套从"可视化"到"可洞察"再到"可行动"的智能化升级方案。

---

## 一、背景与价值

### 1.1 现状分析

当前知识图谱已实现：
- **节点**：网站域名，大小反映累计停留时长
- **边**：域名间的连续跳转关系，粗细反映跳转频次
- **聚类**：按预设分类简单着色分组
- **交互**：点击节点高亮邻居网络，显示停留时长/访问次数等基础指标
- **动画**：入场分批淡入、指标数字增长动画

**痛点**：图谱做到了"好看"，但用户看完后的反应往往是"嗯，挺酷的"——缺乏深层洞察和 actionable 的反馈。用户需要回答：
- 这张图说明了什么？
- 我的知识网络健康吗？
- 有哪些隐藏的浏览模式我没意识到？
- 下一步我可以做什么优化？

### 1.2 AI 赋能价值

| 维度 | 当前状态 | AI 升级后 |
|------|---------|----------|
| 可读性 | 用户自己观察节点和连线 | AI 生成自然语言解读报告 |
| 深度 | 基础统计（时长、次数） | 模式识别（工作流、心流、异常） |
| 广度 | 单节点邻居查看 | 全图聚类发现与命名 |
| 行动 | 无 | 个性化优化建议与知识推荐 |
| 情感 | 纯数据展示 | "本周知识探索旅程"叙事 |

---

## 二、功能架构总览

```
┌─────────────────────────────────────────────────────────────┐
│                    AI 知识图谱功能矩阵                        │
├─────────────────┬─────────────────┬─────────────────────────┤
│   宏观洞察层     │   中观分析层     │      微观交互层          │
├─────────────────┼─────────────────┼─────────────────────────┤
│ AI 图谱洞察报告  │ AI 知识聚类发现  │    AI 智能节点解读        │
│   (全图分析)     │  (社区发现)      │    (单节点深度分析)       │
├─────────────────┼─────────────────┼─────────────────────────┤
│ AI 时光故事生成  │ AI 浏览路径分析  │    AI 知识缺口推荐        │
│   (叙事包装)     │  (工作流识别)    │    (发现盲区/推荐拓展)     │
└─────────────────┴─────────────────┴─────────────────────────┘
```

---

## 三、核心功能设计

### 3.1 AI 图谱洞察报告

#### 功能描述
对整张知识图谱进行全局 AI 分析，生成一份结构化的洞察报告，替代/补充现有的"图谱导读"。

#### 用户价值
- 降低认知门槛：不用自己盯着图看，AI 直接告诉你图中隐藏了什么
- 周期性回顾：每周生成一次，追踪知识网络的变化趋势

#### 输入数据
```javascript
{
  period: "2025-06-23 ~ 2025-06-29",
  totalNodes: 42,
  totalEdges: 68,
  density: 0.038,
  clusters: { "工作": 15, "开发": 12, "AI": 8, "文档": 4, "其他": 3 },
  topNodes: [
    { domain: "github.com", duration: 4520000, visitCount: 23, category: "开发" },
    { domain: "juejin.cn", duration: 1800000, visitCount: 12, category: "开发" }
  ],
  topEdges: [
    { source: "github.com", target: "stackoverflow.com", weight: 8 },
    { source: "google.com", target: "github.com", weight: 6 }
  ],
  isolatedNodes: ["example-rare.com"],  // 度数为0的节点
  hubNodes: ["github.com", "google.com"] // 度数最高的节点
}
```

#### Prompt 设计
```
你是一位数字行为分析专家。请根据以下用户的浏览知识图谱数据，生成一份精炼的洞察报告。

【数据概览】
时间范围: {{period}}
知识节点数: {{totalNodes}} 个
关联路径数: {{totalEdges}} 条
图谱密度: {{density}}
聚类分布: {{clusters}}

【核心节点】（停留时间最长）
{{topNodes}}

【核心跳转路径】（频次最高）
{{topEdges}}

【信息枢纽】（连接数最多的节点）
{{hubNodes}}

请从以下维度进行分析，用中文输出，语气亲切自然：
1. 【网络健康度】这个知识网络是紧密连接还是松散分布？说明了什么？
2. 【关注焦点】当前最突出的知识领域是什么？时间投入是否合理？
3. 【核心链路】最常出现的浏览路径是什么？反映了什么样的工作/学习习惯？
4. 【异常信号】有没有值得关注的现象（如孤立节点过多、某类占比过高）？
5. 【优化建议】给出 2-3 条具体、可执行的改进建议

总字数控制在 300-400 字，避免泛泛而谈，要有数据支撑。
```

#### UI 位置
知识图谱页面右上角增加「✨ AI 洞察」按钮，点击后弹出 AI 结果弹窗（复用现有 `ai-result-modal`）。

#### 实现复杂度：中
- 复用 `callAIOnce` 和 `openAiModal`/`finishAiResult`
- 需要在 `loadGraphView` 后缓存 graphData 供 AI 调用使用

---

### 3.2 AI 智能节点解读

#### 功能描述
当用户点击某个节点时，除了显示基础的停留时长/访问次数，再增加一个「🤖 AI 解读」按钮，由 AI 分析该节点在整张知识网络中的角色和意义。

#### 用户价值
- 单节点信息从"数据"升级为"洞察"
- 帮助用户理解"为什么这个网站对我这么重要"

#### 输入数据
```javascript
{
  targetNode: {
    domain: "github.com",
    duration: 4520000,
    visitCount: 23,
    category: "开发",
    title: "GitHub: Let's build from here"
  },
  neighbors: [
    { domain: "stackoverflow.com", weight: 8, category: "开发" },
    { domain: "npmjs.com", weight: 5, category: "开发" }
  ],
  networkContext: {
    totalNodes: 42,
    avgDuration: 890000,  // 全图平均停留时长
    avgDegree: 3.2        // 全图平均连接数
  }
}
```

#### Prompt 设计
```
你正在分析一个用户的个人知识网络中的特定节点。

【目标节点】
域名: {{domain}}
分类: {{category}}
累计停留: {{duration}}
访问次数: {{visitCount}}

【邻居节点】（与该节点跳转关联最紧密的网站）
{{neighbors}}

【网络上下文】
全图平均停留时长: {{avgDuration}}
全图平均连接数: {{avgDegree}}

请用 2-3 句话解读这个节点在用户知识网络中的角色：
- 它在网络中的地位（中心枢纽 / 边缘探索 / 中转站）
- 它和邻居的关系说明了什么使用模式
- 给出一条具体的使用建议

语气轻松自然，避免过度解读。如果数据不足，简短说明即可。
```

#### UI 位置
在现有的「节点详情」面板中，「所属分类」下方增加一个「🤖 AI 解读」按钮，点击后在面板内展开 AI 分析结果（不弹窗，直接在面板中显示，更轻量）。

```
┌─────────────────────────────┐
│  ● github.com               │
├─────────────────────────────┤
│  累计停留  访问次数  所属分类 │
│  1h 15m    23次     开发     │
├─────────────────────────────┤
│  🤖 AI 解读                  │
│  ─────────────────────────  │
│  这个节点是你的开发工作流核   │
│  心枢纽...                   │
├─────────────────────────────┤
│  常与此站点一起浏览 (5)      │
│  [stackoverflow] [npmjs]... │
└─────────────────────────────┘
```

#### 实现复杂度：低
- 复用 `callAIOnce`
- 在 `showNodeDetail` 中增加 AI 解读区域和触发按钮
- 结果直接渲染在现有 detailCard 中

---

### 3.3 AI 知识聚类发现

#### 功能描述
当前聚类仅基于用户预设的「分类」（工作、开发、AI等）进行简单着色。AI 聚类发现能够超越预设分类，基于图谱的拓扑结构（Louvain 社区发现算法）自动识别知识社群，并由 AI 为每个社群赋予有意义的名称和描述。

#### 用户价值
- 发现用户自己都没有意识到的知识关联
- 例如：用户可能没意识到 "Notion + GitHub + Vercel" 其实构成了一个"个人项目管理"生态

#### 技术方案

**步骤1：本地执行 Louvain 社区发现**
```javascript
// 使用现成的 JS Louvain 库（如 `graphology-library` 中的 louvain）
// 或 lightweight 实现，数据量在 100 节点内性能完全可接受
const communities = louvain(graphData.nodes, graphData.edges);
// 返回: { "github.com": 0, "stackoverflow.com": 0, "notion.so": 1, ... }
```

**步骤2：AI 为每个社区命名和解读**
```javascript
const communityData = [
  {
    id: 0,
    nodes: ["github.com", "stackoverflow.com", "npmjs.com", "vercel.com"],
    totalDuration: 7200000,
    dominantCategories: ["开发"]
  },
  {
    id: 1,
    nodes: ["notion.so", "feishu.cn", "docs.qq.com"],
    totalDuration: 3600000,
    dominantCategories: ["工作", "文档"]
  }
];
```

**Prompt 设计**
```
你是一位知识管理专家。以下是从用户浏览行为中自动发现的几个知识社群（社区）。
每个社群包含一组经常一起访问的网站。请为每个社群取一个简洁、有洞察力的中文名称（4-8字），并附上一句描述。

【社群1】
网站: github.com, stackoverflow.com, npmjs.com, vercel.com
主要分类: 开发
累计停留: 2小时

【社群2】
网站: notion.so, feishu.cn, docs.qq.com
主要分类: 工作, 文档
累计停留: 1小时

请按以下 JSON 格式输出，不要包含其他内容：
[
  { "name": "社群名称", "desc": "一句话描述" },
  ...
]
```

**步骤3：在图谱上可视化**
- 使用 Cytoscape.js 的 `cy.elements().layout({ name: 'circle' })` 或保持力导向图
- 为每个社区分配一种配色（同社区节点同色，与现有分类色不同维度）
- 在图例中展示 AI 发现的社群名称

#### UI 位置
- 图谱页面增加「🔍 AI 聚类」按钮，点击后执行 Louvain + AI 命名
- 图例区域增加「AI 发现的知识社群」区块
- 允许用户在「按分类着色」和「按 AI 社群着色」之间切换

#### 实现复杂度：中高
- 需要引入 Louvain 算法库（或手写轻量实现）
- AI 命名结果需要解析 JSON 并缓存
- 需要实现着色切换逻辑

---

### 3.4 AI 浏览路径分析

#### 功能描述
分析用户的高频跳转路径（长度 ≥ 2 的序列），识别出"工作流模式"。例如：
- `Google → StackOverflow → GitHub` = "查资料-找方案-落地实现"工作流
- `知乎 → 知网 → Notion` = "泛读-精读-整理"工作流

#### 用户价值
- 让用户意识到自己的"隐形工作流"
- 识别效率损耗：频繁在无关网站间跳转的"打断模式"

#### 输入数据
```javascript
{
  frequentPaths: [
    { path: ["google.com", "stackoverflow.com", "github.com"], count: 12 },
    { path: ["zhihu.com", "zhihu.com/search", "jianshu.com"], count: 8 },
    { path: ["github.com", "google.com", "github.com"], count: 15 } // 反复切换
  ],
  contextSwitchPatterns: [
    { from: "开发", to: "社交", count: 23, avgInterval: 180000 }
  ]
}
```

**路径挖掘算法（本地完成）**
```javascript
// 从 sessions 数组中提取连续 domain 序列
// 使用 PrefixSpan 或简单的滑动窗口统计
// 窗口大小 2-4，统计出现频次 top 10 的路径
function mineFrequentPaths(sessions, minSupport = 3, maxLength = 4) {
  const paths = [];
  for (let len = 2; len <= maxLength; len++) {
    const freq = {};
    for (let i = 0; i <= sessions.length - len; i++) {
      const path = sessions.slice(i, i + len).map(s => s.domain).join('→');
      freq[path] = (freq[path] || 0) + 1;
    }
    Object.entries(freq).forEach(([path, count]) => {
      if (count >= minSupport) paths.push({ path: path.split('→'), count });
    });
  }
  return paths.sort((a, b) => b.count - a.count).slice(0, 10);
}
```

#### Prompt 设计
```
你是一位效率分析专家。请分析以下用户的浏览路径模式。

【高频路径】（按跳转频次排序）
{{frequentPaths}}

【跨分类切换模式】
{{contextSwitchPatterns}}

请输出：
1. 【识别出的工作流】给每个高频路径取一个名称，说明它代表什么工作模式
2. 【效率损耗点】有没有频繁的来回切换或打断模式？
3. 【优化建议】如何减少上下文切换损耗？给出 2 条具体建议

控制在 250 字以内。
```

#### UI 位置
知识图谱页面增加「🛤️ 路径分析」按钮，点击后弹出 AI 结果弹窗展示分析结果。

#### 实现复杂度：中
- 路径挖掘算法纯本地，无 AI 依赖
- AI 仅负责解读和命名，计算量小
- 需要增加 `mineFrequentPaths` 函数

---

### 3.5 AI 知识缺口推荐

#### 功能描述
基于知识图谱的结构特征，识别用户知识网络的"薄弱环节"，并推荐可能感兴趣的相关资源方向。

#### 用户价值
- 从"记录过去"扩展到"指引未来"
- 帮助用户发现相邻知识领域

#### 识别逻辑（混合策略）

**策略A：结构缺口（纯本地算法）**
```javascript
// 1. 找出"桥梁节点"（连接多个分类的节点）
// 2. 找出"边缘节点"（度数低但时长高的节点，说明用户在这个领域刚入门）
// 3. 对比全图聚类，找出占比最小的聚类（可能代表被忽视的领域）
```

**策略B：AI 推荐（需要 AI 调用）**
```
用户当前知识网络主要覆盖: {{dominantCategories}}
高频访问的枢纽节点: {{hubNodes}}

请基于这些信息，推测用户可能感兴趣但当前网络中缺乏的 2-3 个知识方向。
要求：
- 推荐方向要与现有领域相关（相邻知识），不能跳跃太大
- 每个方向给出一句理由和 1-2 个代表性网站/资源
- 控制在 150 字以内
```

#### UI 位置
在「节点详情」面板底部或 AI 洞察报告中增加「🔮 知识拓展建议」区块。

#### 实现复杂度：低
- 策略A纯本地，策略B一次 AI 调用
- 可作为 AI 洞察报告的一个子模块

---

### 3.6 AI 时光故事生成

#### 功能描述
以叙事化的方式描述用户本周的知识图谱探索历程，把冰冷的数据变成一段有温度、有情节的"数字游记"。

#### 用户价值
- 情感化体验：让用户对自己的浏览行为产生"故事感"
- 社交分享：可生成文案直接分享（配合 Badge 功能）

#### 输入数据
```javascript
{
  period: "2025-06-23 ~ 2025-06-29",
  storyData: {
    opening: "github.com",           // 本周第一个访问的核心节点
    peakDay: "2025-06-25",           // 节点数最多的一天
    longestSession: { domain: "github.com", duration: 4500000 },
    discoveryNodes: ["huggingface.co", "cursor.sh"], // 新出现的节点
    mostTraveledPath: ["google.com", "github.com", "vercel.com"]
  }
}
```

#### Prompt 设计
```
你是一位擅长写个人年度/周度回顾的文案专家。请根据以下数据，为用户写一段"本周知识探索旅程"的叙事文字。

【本周数据】
时间: {{period}}
旅程起点: {{opening}}
探索高峰日: {{peakDay}}
最长沉浸: 在 {{longestSession.domain}} 停留了 {{longestSession.duration}}
新发现: {{discoveryNodes}}
最常走的路径: {{mostTraveledPath}}

【要求】
- 用第二人称"你"，语气温暖、有洞察力
- 像讲故事一样有起承转合：从什么开始，深入了什么，有什么新发现
- 融入具体数据增强真实感
- 最后给一句鼓励和展望
- 总字数 150-200 字

示例风格：
"这一周，你的知识探索从 GitHub 开始..."
```

#### UI 位置
- 知识图谱页面增加「📖 时光故事」按钮
- 结果在 AI 弹窗中展示，底部增加「复制文案」按钮
- 可与 Badge 功能联动：故事文案可嵌入 Badge 的备注区域

#### 实现复杂度：低
- 纯 AI 生成，无复杂算法
- 复用现有 AI 弹窗和复制功能

---

## 四、技术实现方案

### 4.1 数据准备层

所有 AI 知识图谱功能共享一套数据预处理逻辑，建议在 `buildGraphData` 返回结果中增加以下派生字段：

```javascript
function buildGraphData(sessions) {
  // ... 现有逻辑 ...
  
  // 新增：为 AI 分析准备的派生数据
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
  
  const avgDuration = nodeArray.reduce((s, n) => s + n.duration, 0) / nodeArray.length;
  const avgDegree = Object.values(nodeDegrees).reduce((s, d) => s + d, 0) / nodeArray.length;
  
  return {
    nodes: nodeArray,
    edges: filteredEdges,
    clusters,
    totalNodes: nodeArray.length,
    totalEdges: filteredEdges.length,
    // 新增 AI 派生数据
    hubNodes,
    isolatedNodes,
    avgDuration,
    avgDegree,
    nodeDegrees
  };
}
```

### 4.2 AI 调用层

所有功能复用现有 `callAIOnce` 函数，无需新增通信机制。

```javascript
// 通用调用方式
async function generateGraphInsight(graphData) {
  const prompt = buildGraphInsightPrompt(graphData);
  openAiModal('✨ AI 图谱洞察');
  try {
    const result = await callAIOnce([
      { role: 'system', content: '你是一位数字行为分析专家...' },
      { role: 'user', content: prompt }
    ]);
    finishAiResult();
    // result 已通过 appendAiResult 流式/批量写入弹窗
  } catch (err) {
    document.getElementById('ai-result-status').textContent = '生成失败';
    showToast(err.message, 'error');
  }
}
```

### 4.3 性能优化

| 优化点 | 方案 |
|--------|------|
| Prompt 长度控制 | 只取 top 10 节点和 top 10 边，避免 token 过多 |
| 结果缓存 | AI 洞察报告和时光故事按日期缓存，当天内重复点击直接展示缓存 |
| 异步加载 | 图谱渲染和 AI 分析并行执行，AI 按钮在分析完成前显示 loading |
| 降级方案 | AI 调用失败时，展示本地生成的基础统计（已有能力） |

---

## 五、UI/UX 设计

### 5.1 知识图谱页面布局调整

```
┌────────────────────────────────────────────────────────────┐
│  知识图谱                                    [📖 时光故事]  │
│                                             [✨ AI 洞察]   │
│  📅 选择日期                                                │
├────────────────────────────────────────────────────────────┤
│  ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐                         │
│  │ 节点 │ │ 边  │ │最大聚类│ │ 密度 │  ← 顶部指标卡片      │
│  │  42  │ │  68 │ │ 开发  │ │0.038 │                       │
│  └─────┘ └─────┘ └─────┘ └─────┘                         │
├────────────────────────────────────────────────────────────┤
│  ┌────────────────────────┐  ┌──────────────────────────┐  │
│  │                        │  │  ● github.com            │  │
│  │     Cytoscape.js       │  │  ──────────────────────  │  │
│  │      力导向图           │  │  1h 15m   23次   开发    │  │
│  │                        │  │  [🤖 AI 解读]            │  │
│  │  [🔍 AI 聚类]          │  │  ──────────────────────  │  │
│  │  [🛤️ 路径分析]         │  │  常与此站点一起浏览 (5)   │  │
│  │                        │  │  [stackoverflow] [npmjs] │  │
│  │                        │  │  [🔮 知识拓展建议]        │  │
│  └────────────────────────┘  └──────────────────────────┘  │
├────────────────────────────────────────────────────────────┤
│  📖 图谱导读（可折叠）                                       │
└────────────────────────────────────────────────────────────┘
```

### 5.2 按钮优先级与显隐

| 按钮 | 位置 | 显隐控制 |
|------|------|---------|
| ✨ AI 洞察 | 右上角 | `ai-feature` 类，受 AI 总开关控制 |
| 📖 时光故事 | 右上角 | `ai-feature` 类，受 AI 总开关控制 |
| 🤖 AI 解读 | 节点详情面板内 | `ai-feature` 类，受 AI 总开关控制 |
| 🔍 AI 聚类 | 图谱左下角悬浮 | `ai-feature` 类，受 AI 总开关控制 |
| 🛤️ 路径分析 | 图谱左下角悬浮 | `ai-feature` 类，受 AI 总开关控制 |
| 🔮 知识拓展 | 节点详情面板内 | `ai-feature` 类，受 AI 总开关控制 |

---

## 六、实施优先级与里程碑

### Phase 1：即时价值（1 周内）

| 优先级 | 功能 | 理由 |
|--------|------|------|
| P0 | AI 智能节点解读 | 改动最小（只改 `showNodeDetail`），用户感知最直接 |
| P0 | AI 图谱洞察报告 | 复用现有 AI 弹窗，prompt 结构清晰，一次性交付完整价值 |

### Phase 2：深度洞察（1-2 周）

| 优先级 | 功能 | 理由 |
|--------|------|------|
| P1 | AI 时光故事生成 | 情感化体验，可与 Badge 联动，增强产品记忆点 |
| P1 | AI 浏览路径分析 | 需要增加路径挖掘算法，但本地计算无 AI 成本 |

### Phase 3：智能增强（2-3 周）

| 优先级 | 功能 | 理由 |
|--------|------|------|
| P2 | AI 知识聚类发现 | 需要引入 Louvain 算法 + 着色切换，技术复杂度最高 |
| P2 | AI 知识缺口推荐 | 可作为洞察报告的子模块，开发量小 |

---

## 七、风险与应对

| 风险 | 影响 | 应对策略 |
|------|------|---------|
| AI 调用 token 过长导致费用/超时 | 中 | 严格限制输入数据量（top 10 节点 + top 10 边），prompt 中明确要求精简 |
| 用户图谱数据稀疏（节点 < 5） | 低 | AI prompt 中增加"如果数据不足，请简短说明"的 fallback 指令 |
| AI 解读过度推断、不够准确 | 中 | prompt 中加入"基于数据说话，不确定时简短带过"的约束；UI 中标注"AI 生成，仅供参考" |
| Louvain 算法在大图下性能问题 | 低 | 当前数据量 7 天 top 域名通常 < 50 节点，完全在毫秒级范围内 |
| 与现有 AI 总开关的冲突 | 低 | 所有新按钮统一使用 `ai-feature` 类，自动继承现有开关控制逻辑 |

---

## 八、成功指标

| 指标 | 定义 | 目标 |
|------|------|------|
| AI 功能渗透率 | 打开知识图谱的用户中，点击 AI 按钮的比例 | > 30% |
| 用户满意度 | 用户对 AI 洞察有用性的主观评价（后续可加入简单的 👍/👎 反馈） | > 70% 👍 |
| 留存影响 | 使用 AI 知识图谱功能的用户 vs 未使用用户的 7 日留存率差异 | +10% |

---

> **结语**：AI 知识图谱不是给图谱"贴一个 AI 标签"，而是让图谱从"可视化工具"进化为"认知伙伴"。用户不再只是"看"自己的浏览数据，而是通过与 AI 的对话，理解数据背后的行为模式、优化空间和成长方向。
