# Trace（迹溯）- 浏览时光追踪

![Trace Logo](icons/icon128.png)

一款静默追踪网页浏览时光的浏览器扩展，生成个人时间洞察报告，所有数据本地存储，隐私优先。

---

## 🎯 产品亮点

### 🔒 隐私保护第一
- **纯本地存储**：所有数据仅保存在浏览器的 IndexedDB 中
- **不上传服务器**：开发者无法访问任何用户数据
- **敏感网站排除**：自动跳过银行、支付平台等敏感网站的追踪

### ⏱️ 精准时间追踪
- **智能 AFK 检测**：用户离开计算机时自动暂停计时
- **最小记录单元**：仅记录超过 5 秒的有效浏览
- **多维度统计**：按域名、页面、时间分布、内容分类进行分析

### 💡 阅读质量分析
- **滚动深度检测**：记录用户实际阅读的内容比例
- **页面可见性追踪**：区分活跃阅读和后台标签页
- **关键词提取**：使用 TF-IDF 算法自动提取页面主题
- **内容摘要**：基于 Readability.js 提取页面核心内容

### 📊 可视化报表
- **今日概览**：总浏览时长、访问网站数、页面数、阅读深度
- **分类分布**：按内容类型统计时间消耗（饼图）
- **活跃曲线**：24小时浏览热力图
- **Top 足迹**：访问最频繁的网站排名
- **知识图谱**：力导向图可视化网站间的浏览关联
- **时光回溯**：按时段分组的时间线浏览记录

### 🤖 AI 助手
- **AI 日报**：基于浏览记录生成每日总结
- **今日故事**：用轻松的笔触讲述一天的浏览历程
- **知识图谱洞察**：AI 辅助分析浏览习惯与知识关联

### 🎨 个性化体验
- **暗黑 / 明亮主题切换**：适配不同使用场景与偏好
- **主题色自定义**：自由调整界面主色调
- **今日印记**：生成精美的浏览数据分享卡片

---

## 🖼️ 产品展示

### 宣传海报

| 小图（440 × 280） | 大图（1400 × 560） |
|---|---|
| ![Small Promo Tile](pics/promo-tile-small.png) | ![Large Promo Tile](pics/promo-tile-large.png) |

### 功能特性

- **⏱️ 时间追踪**：自动记录每个页面的停留时长
- **📊 数据洞察**：可视化分析你的浏览习惯
- **🔒 隐私保护**：所有数据仅存储在本地设备
- **💡 灵感碎片**：一键保存有价值的文本片段
- **🕸️ 知识图谱**：力导向图展示网站关联与知识聚类
- **🏷️ 分类管理**：自定义网站分类规则，支持拖拽排序
- **🤖 AI 助手**：智能生成日报与浏览故事
- **🎨 主题切换**：暗黑 / 明亮双主题自由切换

---

## 🛠️ 技术方案

### 架构设计

```
┌─────────────────────────────────────────────────────────────┐
│                    浏览器扩展架构                            │
├─────────────────────────────────────────────────────────────┤
│  Manifest V3                                                │
│  ├── Service Worker (background.js)  ← 核心逻辑             │
│  │     ├── 标签页切换监听                                    │
│  │     ├── 停留时长计算                                      │
│  │     ├── AFK 检测                                         │
│  │     ├── IndexedDB 数据持久化                              │
│  │     └── 设置管理与同步                                    │
│  ├── Content Script (content.js)  ← 页面注入                │
│  │     ├── 滚动深度检测                                      │
│  │     ├── 页面内容提取                                      │
│  │     ├── 关键词分析 (TF-IDF)                              │
│  │     └── 灵感碎片采集                                      │
│  └── Popup / Dashboard  ← 用户界面                          │
│        ├── 今日概览（Popup）                                 │
│        ├── 日视图 / 周视图（Dashboard）                       │
│        ├── 知识图谱（Cytoscape.js）                           │
│        ├── 灵感碎片管理                                       │
│        ├── 分类管理（拖拽排序）                                │
│        ├── AI 助手与使用指南                                  │
│        └── 设置面板（主题、追踪开关、导入导出）                 │
└─────────────────────────────────────────────────────────────┘
```

### 核心技术栈

| 技术 | 用途 |
|------|------|
| **Manifest V3** | 浏览器扩展标准，Service Worker 架构 |
| **IndexedDB** | 本地数据持久化存储 |
| **Readability.js** | 提取页面核心内容 |
| **TF-IDF** | 自动关键词提取与分类 |
| **Chart.js** | 数据可视化图表 |
| **Cytoscape.js** | 知识图谱力导向图渲染 |
| **html-to-image** | 生成今日印记分享卡片 |
| **marked.js** | Markdown 渲染（AI 输出） |

### 数据模型

```javascript
// Sessions（浏览会话）
{
  id: Number,
  date: String,           // YYYY-MM-DD
  domain: String,         // 网站域名
  url: String,            // 完整 URL
  title: String,          // 页面标题
  startTime: Number,      // 开始时间戳
  endTime: Number,        // 结束时间戳
  duration: Number,       // 停留时长（毫秒）
  scrollDepth: Number,    // 滚动深度百分比
  maxScrollDepth: Number, // 最大阅读深度
  keywords: Array,        // 提取的关键词
  category: String,       // 自动分类
  summary: String         // 内容摘要
}

// Snippets（灵感碎片）
{
  id: Number,
  date: String,
  domain: String,
  url: String,
  text: String,           // 保存的文本内容
  timestamp: Number
}

// Settings（扩展设置）
{
  key: String,            // 设置项名称
  value: Any              // 设置值
}
```

### 权限说明

| 权限 | 用途 |
|------|------|
| `tabs` / `activeTab` | 监听标签页切换，计算停留时长 |
| `idle` | 检测用户离开状态（AFK） |
| `storage` / `unlimitedStorage` | 本地数据持久化 |
| `alarms` | 定时 AFK 检测任务 |
| `<all_urls>` | 访问网页以追踪阅读行为 |

---

## 🚀 快速开始

### 安装开发版本

1. 克隆项目：
   ```bash
   git clone https://github.com/cqpaul/trace-extension.git
   ```

2. 在浏览器中加载扩展：
   - Chrome/Edge: 打开 `chrome://extensions` → 开启「开发者模式」→ 「加载已解压的扩展程序」→ 选择项目目录

### 使用方式

1. 安装后扩展自动开始追踪
2. 点击浏览器工具栏图标查看今日概览
3. 点击「全屏报表」打开 Dashboard，查看详细数据与知识图谱
4. 在设置中可关闭追踪、切换主题、导出或清除数据

---

## 📁 项目结构

```
trace-extension/
├── _locales/                  # 国际化资源
│   └── zh_CN/
│       └── messages.json
├── dashboard/                 # 全屏报表页面
│   ├── dashboard.html
│   ├── dashboard.css
│   └── dashboard.js
├── data/                      # 数据配置
│   └── category-rules.json    # 网站分类规则
├── docs/                      # 产品文档
│   ├── 产品介绍手册.md
│   ├── 产品迭代路线图.md
│   └── 插件商店上架指南.md
├── icons/                     # 扩展图标
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── lib/                       # 第三方库
│   ├── Readability.js         # 内容提取
│   ├── chart.js               # 图表库
│   ├── cytoscape.min.js       # 知识图谱图渲染
│   ├── db.js                  # 数据库封装
│   ├── html-to-image.js       # 图片生成
│   ├── marked.min.js          # Markdown 渲染
│   └── tfidf.js               # 关键词分析
├── popup/                     # 弹窗页面
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── background.js              # Service Worker（核心逻辑）
├── content.js                 # Content Script（页面注入）
├── manifest.json              # 扩展配置
├── policy.html                # 隐私政策
├── theme.css                  # 主题切换样式（暗黑/明亮）
├── theme.js                   # 主题切换逻辑
└── README.md                  # 项目说明
```

---

## 🔒 隐私政策

[查看完整隐私政策](https://cqpaul.github.io/trace-extension/policy.html)

所有数据仅存储在用户本地设备中，不会上传至任何远程服务器。

---

## 📄 许可证

MIT License

---

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！