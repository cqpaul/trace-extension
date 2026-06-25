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
- **多维度统计**：按域名、页面、时间分布进行分析

### 💡 阅读质量分析
- **滚动深度检测**：记录用户实际阅读的内容比例
- **页面可见性追踪**：区分活跃阅读和后台标签页
- **关键词提取**：使用 TF-IDF 算法自动提取页面主题

### 📊 可视化报表
- **今日概览**：总浏览时长、访问网站数、页面数
- **分类分布**：按内容类型统计时间消耗（饼图）
- **活跃曲线**：24小时浏览热力图
- **Top 足迹**：访问最频繁的网站排名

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
│  │     └── IndexedDB 数据持久化                              │
│  ├── Content Script (content.js)  ← 页面注入                │
│  │     ├── 滚动深度检测                                      │
│  │     ├── 页面内容提取                                      │
│  │     └── 关键词分析 (TF-IDF)                              │
│  └── Popup / Dashboard  ← 用户界面                          │
│        ├── 今日概览                                          │
│        ├── 分类分布（饼图）                                   │
│        ├── 活跃曲线（热力图）                                 │
│        └── 设置面板                                          │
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
  keywords: Array,        // 提取的关键词
  category: String        // 自动分类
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
3. 点击「全屏报表」查看详细数据
4. 在设置中可关闭追踪、导出或清除数据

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
├── icons/                     # 扩展图标
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── lib/                       # 第三方库
│   ├── Readability.js         # 内容提取
│   ├── chart.js               # 图表库
│   ├── db.js                  # 数据库封装
│   └── tfidf.js               # 关键词分析
├── popup/                     # 弹窗页面
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── background.js              # Service Worker
├── content.js                 # Content Script
├── manifest.json              # 扩展配置
├── 隐私政策.html               # 隐私政策
└── README.md                  # 项目说明
```

---

## 🔒 隐私政策

[查看完整隐私政策](https://your-username.github.io/trace-extension/隐私政策.html)

所有数据仅存储在用户本地设备中，不会上传至任何远程服务器。

---

## 📄 许可证

MIT License

---

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！