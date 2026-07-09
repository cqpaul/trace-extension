# Trace（迹溯）- 浏览时光追踪

![Trace Logo](icons/icon128.png)

一款静默追踪网页浏览时光的浏览器扩展，生成个人时间洞察报告，所有数据本地存储，隐私优先。

> 版本：v1.4.0 · 主题：极客暗色 + 帅气黄

---

## 🎯 产品亮点

### 🔒 隐私保护第一
- **纯本地存储**：所有数据仅保存在浏览器的 IndexedDB 中
- **不上传服务器**：开发者无法访问任何用户数据
- **敏感网站排除**：自动跳过银行、支付等敏感网站的追踪

### ⏱️ 精准时间追踪
- **闲置 / 睡眠自动暂停**：`chrome.idle` 监听系统状态，离开或系统睡眠即暂停计时，唤醒后自动剔除休眠期间
- **按小时切分**：跨小时会话正确分配到各小时，每小时 ≤ 60 分钟
- **单会话 60 分钟上限**：剔除睡眠 / 僵尸期间虚增时长，统计可一键重建修正
- **最小记录单元**：仅记录停留超过 5 秒的有效浏览

### 💡 阅读质量分析
- **滚动深度检测**：记录实际阅读的内容比例
- **页面可见性追踪**：区分活跃阅读与后台标签页
- **关键词提取**：TF-IDF 算法自动提取页面主题
- **内容摘要**：基于 Readability.js 提取页面核心内容

### 📊 可视化报表
- **概览 · 日视图**：4 指标卡（图标 + 趋势徽标）、24 小时分类堆叠柱状图（Top5 + 其他、同色系深浅）、域名排行（占比条形图 + 访问次数）
- **概览 · 周视图**：4 指标卡、周趋势对比柱状图 + 分类时长横向条形图（共用图例联动）、活跃热力图 7 天 × 24 小时（今天在最上、波峰计算说明）
- **时光回溯**：全天可交互时间轴弹窗，轨迹河流 + 会话圆点，滚轮缩放 / 拖拽平移
- **知识图谱**：力导向图可视化网站间浏览关联，节点颜色对应分类
- **灵感碎片**：选中文字 Ctrl+C 自动收录，支持分类筛选与 AI 汇总

### 🤖 AI 助手
- **AI 日报 / 周报**：基于浏览记录生成日报与周报
- **AI 洞察**：分析知识图谱与浏览路径
- **AI 汇总**：选中多条灵感碎片一键提炼核心观点
- **AI 分类**：自动归类未分类域名，预览确认后应用
- 生成中弹窗统一显示「生成中…」，完成后切换为结果

### 🎨 个性化体验
- **极客暗色主题**：#121212 沉浸深色 + 安永黄 #FFE600 高亮点缀
- **浅色主题自适应**：品牌色自动调暗一档，黄字 / 图标在白底清晰可读
- **主题色预设**：EY 黄、海洋蓝、薄荷绿、紫罗兰、琥珀橙、警示红快速切换
- **主题色文字自适应**：按亮度自动决定按钮文字深 / 浅
- **今日印记**：生成精美浏览数据分享卡片（PNG）

---

## 🖼️ 产品展示

### 宣传海报

| 小图（440 × 280） | 大图（1400 × 560） |
|---|---|
| ![Small Promo Tile](pics/promo-tile-small.png) | ![Large Promo Tile](pics/promo-tile-large.png) |

### 功能特性

- **⏱️ 时间追踪**：自动记录每个页面停留时长，睡眠 / 休眠不计入
- **📊 数据洞察**：概览、周趋势、热力图、知识图谱多维可视化
- **🔒 隐私保护**：所有数据仅存储在本地设备
- **💡 灵感碎片**：一键保存有价值文本，分类同步最新规则
- **🕸️ 知识图谱**：力导向图展示网站关联与知识聚类
- **🏷️ 域名管理**：左栏分类筛选 + 右栏对齐域名列表（时长条形图、访问次数、分页 20/50/100），「其他」作兜底不可编辑
- **🤖 AI 助手**：日报 / 周报 / 洞察 / 汇总 / 智能分类
- **🎨 主题系统**：极客暗色 / 浅色 / 跟随系统，EY 黄预设 + 取色器自定义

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
│  │     ├── 停留时长计算（按小时切分 + 60min 上限）           │
│  │     ├── AFK / idle 检测（睡眠剔除）                       │
│  │     ├── IndexedDB 数据持久化                              │
│  │     └── 设置管理与同步                                    │
│  ├── Content Script (content.js)  ← 页面注入                │
│  │     ├── 滚动深度检测                                      │
│  │     ├── 页面内容提取                                      │
│  │     ├── 关键词分析 (TF-IDF)                              │
│  │     └── 灵感碎片采集                                      │
│  └── Popup / Dashboard  ← 用户界面                          │
│        ├── 今日概览（Popup）                                 │
│        ├── 概览日 / 周视图（堆叠图 / 条形图 / 热力图）        │
│        ├── 知识图谱（Cytoscape.js）                           │
│        ├── 灵感碎片（分类筛选）                               │
│        ├── 域名管理（分页 / 分类筛选）                        │
│        ├── AI 助手与使用指南                                  │
│        └── 设置面板（主题 / 主题色 / 追踪 / 数据 / 重建统计） │
└─────────────────────────────────────────────────────────────┘
```

### 核心技术栈

| 技术 | 用途 |
|------|------|
| **Manifest V3** | 浏览器扩展标准，Service Worker 架构 |
| **IndexedDB** | 本地数据持久化存储 |
| **Readability.js** | 提取页面核心内容 |
| **TF-IDF** | 自动关键词提取与分类 |
| **Chart.js** | 数据可视化图表（堆叠柱状 / 横向条形） |
| **Cytoscape.js** | 知识图谱力导向图渲染 |
| **html-to-image** | 生成今日印记分享卡片 |
| **marked.js + DOMPurify** | Markdown 渲染与安全清洗（AI 输出） |
| **CSS 设计令牌** | tokens.css 统一深 / 浅色与主题色系统 |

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
  duration: Number,       // 停留时长（毫秒，统计时按 60min 上限裁剪）
  scrollDepth: Number,    // 滚动深度百分比
  maxScrollDepth: Number, // 最大阅读深度
  visibleDuration: Number,// 可见时长
  keywords: Array,        // 提取的关键词
  category: String,       // 分类
  summary: String         // 内容摘要
}

// Snippets（灵感碎片）
{
  id: Number,
  date: String,
  domain: String,
  url: String,
  text: String,           // 保存的文本内容（≤ 200 字符）
  title: String,          // 来源页面标题
  keywords: Array,        // 关键词
  timestamp: Number
}

// Settings（扩展设置）
{
  key: String,            // 设置项名称（themeMode / themeColor / aiApiKey …）
  value: Any              // 设置值
}
```

### 权限说明

| 权限 | 用途 |
|------|------|
| `tabs` / `activeTab` | 监听标签页切换，计算停留时长 |
| `idle` | 检测用户离开 / 系统睡眠状态（AFK + 休眠剔除） |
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

1. 安装后扩展自动开始追踪（停留 ≥ 5 秒才记录）
2. 点击浏览器工具栏图标查看今日概览（Popup）
3. 点击「打开完整报表」进入 Dashboard：
   - **概览**：切换今日 / 昨日 / 本周 / 上周 / 自定义，查看指标卡、24h 图、域名排行
   - **知识图谱**：浏览最近 7 天的网站关联网络
   - **灵感碎片**：选中网页文字 Ctrl+C 自动收录，可按分类筛选
   - **域名管理**：给域名分类、改色、加匹配规则、分页浏览
4. 在「设置」中：切换主题 / 主题色、配置 AI 助手、导入导出数据、重建统计修正异常时长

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
│   └── category-rules.json    # 基础分类规则（工作/学习/娱乐/新闻/其他，不预置域名）
├── docs/                      # 产品文档
├── icons/                     # 扩展图标
├── lib/                       # 第三方库
│   ├── Readability.js         # 内容提取
│   ├── chart.js               # 图表库
│   ├── cytoscape.min.js       # 知识图谱渲染
│   ├── db.js                  # 数据库封装
│   ├── dompurify.min.js       # HTML 安全清洗
│   ├── html-to-image.js       # 图片生成
│   ├── icons.js               # 内置 SVG 图标系统
│   ├── marked.min.js          # Markdown 渲染
│   └── keyword-extract.js     # 关键词提取（词频+停用词，非TF-IDF）
├── popup/                     # 弹窗页面
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── background.js              # Service Worker（核心逻辑）
├── content.js                 # Content Script（页面注入）
├── manifest.json              # 扩展配置
├── policy.html                # 隐私政策
├── tokens.css                 # 设计令牌（深/浅色 + 主题色系统）
├── components.css             # 通用组件样式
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
