# Trace（迹溯）高级 UI/UX 优化方案

> **文档定位**：本文档由资深 UI/UX 设计师视角撰写，针对 Trace 浏览器扩展（v1.3.0）进行系统性界面与体验重构。区别于常规优化建议，本方案提供可直接落地的 Design Token、组件级规格、交互状态机、微动效参数与 WCAG 2.1 AA 合规标准，作为前端开发的权威交付物。

---

## 目录

1. [执行摘要](#1-执行摘要)
2. [启发式评估（Nielsen + VISUAL）](#2-启发式评估)
3. [设计令牌系统（Design Tokens）](#3-设计令牌系统)
4. [组件库规格（Component Specs）](#4-组件库规格)
5. [Popup 深度重构](#5-popup-深度重构)
6. [Dashboard 架构升级](#6-dashboard-架构升级)
7. [知识图谱与时光回溯](#7-知识图谱与时光回溯)
8. [AI 助手体验编排](#8-ai-助手体验编排)
9. [主题系统重构方案](#9-主题系统重构方案)
10. [微交互与动效规格](#10-微交互与动效规格)
11. [可访问性与包容性设计](#11-可访问性与包容性设计)
12. [响应式策略](#12-响应式策略)
13. [实施路径与验收矩阵](#13-实施路径与验收矩阵)

---

## 1. 执行摘要

### 1.1 核心诊断

经全面审查，Trace 当前界面的核心矛盾在于 **「功能成熟度远超界面成熟度」**：

| 维度 | 成熟度 | 评价 |
|------|--------|------|
| 功能完备性 | ★★★★☆ | 追踪、分类、图谱、AI、灵感碎片均已就绪 |
| 视觉系统 | ★★☆☆☆ | Emoji 当图标、色阶灰闷、无 Token 体系 |
| 信息架构 | ★★☆☆☆ | 导航扁平、Popup 信息过载、设置分散 |
| 交互反馈 | ★★☆☆☆ | 缺骨架屏、空状态单薄、动效无规范 |
| 代码可维护性 | ★★☆☆☆ | 1270 行 theme.css 覆盖、大量内联样式 |

### 1.2 优化策略

采用 **「由内而外」三层重构法**：

```
┌─────────────────────────────────────────────┐
│  Layer 3: 界面层 — Popup / Dashboard 重构    │  ← 用户可感知
├─────────────────────────────────────────────┤
│  Layer 2: 组件层 — 统一组件库 + 交互状态机     │  ← 可复用
├─────────────────────────────────────────────┤
│  Layer 1: 令牌层 — Design Tokens + 主题变量   │  ← 根基
└─────────────────────────────────────────────┘
```

### 1.3 预期收益

| 指标 | 现状 | 目标 |
|------|------|------|
| Popup 首屏可见信息 | 6 个模块（需滚动） | 3 个核心模块（零滚动） |
| 主题切换遗漏率 | ~15%（theme.css 1240 行覆盖） | <2%（Token 驱动） |
| 空状态转化率 | 纯文字 | 插画 + 引导按钮 |
| 键盘可达率 | ~30% | 100%（所有交互） |
| Lighthouse Accessibility | 估测 70-80 | ≥ 95 |

---

## 2. 启发式评估

### 2.1 Nielsen 十大可用性原则评估

| # | 原则 | 评分 | 问题 | 优先级 |
|---|------|------|------|--------|
| 1 | 系统状态可见性 | 6/10 | 加载仅文字、AI 生成无进度、图表无骨架 | P0 |
| 2 | 系统与真实世界匹配 | 5/10 | Emoji 不专业、术语「灵感捕手」偏抽象 | P1 |
| 3 | 用户控制与自由 | 7/10 | 弹窗可关闭、但 AI 生成中途不可取消 | P1 |
| 4 | 一致性与标准 | 4/10 | 图标混乱（Emoji+SVG+文字混用）、按钮样式 6 种 | P0 |
| 5 | 防错 | 6/10 | 清除数据有确认弹窗、但文案未强调不可恢复 | P1 |
| 6 | 识别而非回忆 | 5/10 | 导航图标语义弱、快捷键未暴露 | P1 |
| 7 | 使用的灵活性与效率 | 6/10 | 无键盘快捷键、无自定义视图 | P2 |
| 8 | 美学与极简设计 | 4/10 | Popup 信息过载、圆角/间距/色阶不统一 | P0 |
| 9 | 帮助用户识别/诊断/恢复 | 5/10 | 错误提示弱、AI 失败仅 Toast | P1 |
| 10 | 帮助文档 | 7/10 | 有使用指南和图谱导读 | P2 |

### 2.2 视觉层级评估（VISUAL 框架）

| 字母 | 含义 | 评估 |
|------|------|------|
| V | Visual Hierarchy 视觉层级 | 弱 — 标题/数据/辅助文字对比度不足 |
| I | Information Density 信息密度 | 过高 — Popup 600px 塞 6 模块 |
| S | Spacing System 间距系统 | 缺失 — 4/8/10/12/14/16/18/20px 混用 |
| U | Unity 统一性 | 低 — 图标、圆角、按钮风格不统一 |
| A | Accessibility 可访问性 | 弱 — 对比度多处于 3:1 边缘 |
| L | Loading & States 加载态 | 粗糙 — 纯文字、无骨架、无空状态插画 |

---

## 3. 设计令牌系统

### 3.1 为什么需要 Token

当前项目最大的可维护性问题是 `theme.css` 有 **1240 行覆盖规则**。每新增一个组件，都需要在深色样式和浅色覆盖中分别维护。引入 Token 系统后，主题切换只需切换一组变量值，组件代码无需修改。

### 3.2 色彩 Token

#### 3.2.1 深色主题（默认）

```css
:root,
[data-theme="dark"] {
  /* ===== 背景层 ===== */
  --color-bg-base:        #0a0f1e;  /* 最底层：body 背景 */
  --color-bg-surface:     #0f1729;  /* 卡片/面板背景 */
  --color-bg-elevated:    #1a2742;  /* 弹窗/浮层/tooltip 背景 */
  --color-bg-hover:       #1e2d4a;  /* 交互 hover 背景 */
  --color-bg-active:      #243556;  /* 交互 active/选中背景 */

  /* ===== 边框层 ===== */
  --color-border-subtle:  rgba(255, 255, 255, 0.06);
  --color-border-default: rgba(255, 255, 255, 0.10);
  --color-border-strong:  rgba(255, 255, 255, 0.16);
  --color-border-focus:   rgba(59, 130, 246, 0.50);

  /* ===== 文字层 ===== */
  --color-text-primary:   rgba(255, 255, 255, 0.95);
  --color-text-secondary: rgba(255, 255, 255, 0.62);
  --color-text-tertiary:  rgba(255, 255, 255, 0.38);
  --color-text-disabled:  rgba(255, 255, 255, 0.24);
  --color-text-inverse:   #0f1729;

  /* ===== 主题色 ===== */
  --color-brand:          #3b82f6;
  --color-brand-hover:    #2563eb;
  --color-brand-active:   #1d4ed8;
  --color-brand-light:    #60a5fa;
  --color-brand-subtle:   rgba(59, 130, 246, 0.12);
  --color-brand-on:       #ffffff;  /* 主题色上的文字 */

  /* ===== 语义色 ===== */
  --color-success:        #22c55e;
  --color-success-subtle: rgba(34, 197, 94, 0.12);
  --color-warning:        #f59e0b;
  --color-warning-subtle: rgba(245, 158, 11, 0.12);
  --color-danger:         #ef4444;
  --color-danger-subtle:  rgba(239, 68, 68, 0.12);
  --color-info:           #38bdf8;
  --color-info-subtle:    rgba(56, 189, 248, 0.12);

  /* ===== 分类色板（语义化）===== */
  --color-cat-work:       #f59e0b;  /* 工作 - 琥珀 */
  --color-cat-study:      #22c55e;  /* 学习 - 绿 */
  --color-cat-dev:        #60a5fa;  /* 开发 - 蓝 */
  --color-cat-entertain:  #f472b6;  /* 娱乐 - 粉 */
  --color-cat-social:     #a78bfa;  /* 社交 - 紫 */
  --color-cat-news:       #38bdf8;  /* 新闻 - 天蓝 */
  --color-cat-shop:       #fb7185;  /* 购物 - 珊瑚 */
  --color-cat-other:      #94a3b8;  /* 其他 - 灰 */
}
```

#### 3.2.2 浅色主题

```css
[data-theme="light"] {
  /* ===== 背景层 ===== */
  --color-bg-base:        #f8fafc;
  --color-bg-surface:     #ffffff;
  --color-bg-elevated:    #ffffff;
  --color-bg-hover:       #f1f5f9;
  --color-bg-active:      #e2e8f0;

  /* ===== 边框层 ===== */
  --color-border-subtle:  rgba(0, 0, 0, 0.04);
  --color-border-default: rgba(0, 0, 0, 0.08);
  --color-border-strong:  rgba(0, 0, 0, 0.14);
  --color-border-focus:   rgba(59, 130, 246, 0.50);

  /* ===== 文字层 ===== */
  --color-text-primary:   #0f172a;
  --color-text-secondary: #475569;
  --color-text-tertiary:  #94a3b8;
  --color-text-disabled:  #cbd5e1;
  --color-text-inverse:   #ffffff;

  /* ===== 主题色（浅色下略深）===== */
  --color-brand:          #2563eb;
  --color-brand-hover:    #1d4ed8;
  --color-brand-active:   #1e40af;
  --color-brand-light:    #3b82f6;
  --color-brand-subtle:   rgba(37, 99, 235, 0.08);
  --color-brand-on:       #ffffff;

  /* ===== 语义色（浅色下略深）===== */
  --color-success:        #16a34a;
  --color-success-subtle: rgba(22, 163, 74, 0.08);
  --color-warning:        #d97706;
  --color-warning-subtle: rgba(217, 119, 6, 0.08);
  --color-danger:         #dc2626;
  --color-danger-subtle:  rgba(220, 38, 38, 0.08);
  --color-info:           #0284c7;
  --color-info-subtle:    rgba(2, 132, 199, 0.08);

  /* ===== 分类色板（浅色下略深）===== */
  --color-cat-work:       #d97706;
  --color-cat-study:      #16a34a;
  --color-cat-dev:        #2563eb;
  --color-cat-entertain:  #db2777;
  --color-cat-social:     #7c3aed;
  --color-cat-news:       #0284c7;
  --color-cat-shop:       #e11d48;
  --color-cat-other:      #64748b;
}
```

#### 3.2.3 分类色映射逻辑

```javascript
// 建议替换 popup.js / dashboard.js 中的 getCategoryColor 函数
const CATEGORY_TOKEN_MAP = {
  '工作': '--color-cat-work',
  '学习': '--color-cat-study',
  '开发': '--color-cat-dev',
  '娱乐': '--color-cat-entertain',
  '社交': '--color-cat-social',
  '新闻': '--color-cat-news',
  '购物': '--color-cat-shop',
  '其他': '--color-cat-other'
};

function getCategoryColor(category) {
  const token = CATEGORY_TOKEN_MAP[category];
  if (token) return `var(${token})`;
  // 自定义分类：基于 HSL 生成，但限制饱和度和亮度确保可读
  let hash = 0;
  for (let i = 0; i < category.length; i++) {
    hash = category.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash % 360);
  return `hsl(${hue}, 55%, 58%)`; // 提高饱和度从 40% → 55%
}
```

### 3.3 间距 Token

当前代码中间距值出现在 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 24, 32px 共 12 种，过度碎片化。统一为 **8px 基准网格**：

```css
:root {
  --space-0:  0;       /* 无间距 */
  --space-1:  4px;     /* 微间距：标签内边距、图标间距 */
  --space-2:  8px;     /* 基准间距：紧凑元素间距 */
  --space-3:  12px;    /* 小间距：卡片内边距、列表项间距 */
  --space-4:  16px;    /* 标准间距：卡片间距、区块内边距 */
  --space-5:  24px;    /* 大间距：区块间距 */
  --space-6:  32px;    /* 超大间距：页面级间距 */
  --space-7:  48px;    /* 极大间距：Hero 区域间距 */
}
```

**使用规则**：
- 组件内部间距：`--space-1` ~ `--space-3`
- 组件间距：`--space-3` ~ `--space-4`
- 区块间距：`--space-5`
- 页面级间距：`--space-6`+

### 3.4 圆角 Token

当前圆角值有 2, 3, 4, 6, 8, 10, 12, 14, 16, 20px 共 10 种。统一为 **5 级体系**：

```css
:root {
  --radius-none: 0;        /* 直角 */
  --radius-sm:   6px;      /* 小圆角：标签、徽章、小按钮 */
  --radius-md:   10px;     /* 中圆角：按钮、输入框 */
  --radius-lg:   14px;     /* 大圆角：卡片 */
  --radius-xl:   20px;     /* 超大圆角：弹窗、大卡片 */
  --radius-full: 9999px;   /* 全圆角：悬浮按钮、圆形头像 */
}
```

| 组件类型 | Token | 当前值 | 优化后 |
|----------|-------|--------|--------|
| 小标签/徽章 | `--radius-sm` | 4px | 6px |
| 按钮/输入框 | `--radius-md` | 8/10px 混用 | 10px |
| 卡片 | `--radius-lg` | 12/14/16px 混用 | 14px |
| 弹窗/模态框 | `--radius-xl` | 16px | 20px |
| 悬浮按钮 | `--radius-full` | 50px | 9999px |

### 3.5 字体 Token

```css
:root {
  /* 字体族 */
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI",
               "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei",
               sans-serif;
  --font-mono: "SF Mono", "JetBrains Mono", "Cascadia Code",
               "Fira Code", Consolas, monospace;
  --font-numeric: "SF Mono", "Tabular Nums", var(--font-sans);

  /* 字号阶梯 */
  --text-xs:    11px;   /* 标签、徽章、辅助 */
  --text-sm:    12px;   /* 次要文字、图例 */
  --text-base:  14px;   /* 正文 */
  --text-md:    16px;   /* 卡片标题 */
  --text-lg:    20px;   /* 页面标题 */
  --text-xl:    28px;   /* 大数据 */
  --text-2xl:   40px;   /* 核心数据展示 */
  --text-3xl:   56px;   /* Badge 分享卡片大字 */

  /* 字重 */
  --font-normal:    400;
  --font-medium:    500;
  --font-semibold:  600;
  --font-bold:      700;

  /* 行高 */
  --leading-tight:   1.2;   /* 标题 */
  --leading-normal:  1.5;   /* 正文 */
  --leading-relaxed: 1.75;  /* 长文本、AI 输出 */
}
```

### 3.6 阴影 Token

深色主题慎用阴影（用边框 + 背景区分层次），浅色主题使用柔和投影：

```css
:root {
  --shadow-none: none;
  --shadow-sm:  0 1px 2px rgba(0, 0, 0, 0.04);
  --shadow-md:  0 2px 8px rgba(0, 0, 0, 0.08),
                0 1px 3px rgba(0, 0, 0, 0.04);
  --shadow-lg:  0 8px 24px rgba(0, 0, 0, 0.12),
                0 2px 8px rgba(0, 0, 0, 0.06);
  --shadow-xl:  0 20px 48px rgba(0, 0, 0, 0.16),
                0 8px 24px rgba(0, 0, 0, 0.08);
}

[data-theme="dark"] {
  --shadow-sm:  0 0 0 1px rgba(255, 255, 255, 0.06);
  --shadow-md:  0 0 0 1px rgba(255, 255, 255, 0.08),
                0 4px 12px rgba(0, 0, 0, 0.4);
  --shadow-lg:  0 0 0 1px rgba(255, 255, 255, 0.10),
                0 8px 32px rgba(0, 0, 0, 0.5);
  --shadow-xl:  0 0 0 1px rgba(255, 255, 255, 0.12),
                0 16px 48px rgba(0, 0, 0, 0.6);
}
```

### 3.7 动效 Token

```css
:root {
  /* 时长 */
  --duration-instant: 0ms;     /* 无过渡 */
  --duration-fast:    120ms;   /* 按钮点击、颜色变化 */
  --duration-normal:  200ms;   /* 常规 hover、展开 */
  --duration-slow:    350ms;   /* 页面切换、弹窗 */
  --duration-slower:  500ms;   /* 数据动画 */

  /* 缓动函数 */
  --ease-default:      cubic-bezier(0.4, 0, 0.2, 1);   /* 标准 */
  --ease-in:           cubic-bezier(0.4, 0, 1, 1);      /* 进入 */
  --ease-out:          cubic-bezier(0, 0, 0.2, 1);      /* 退出 */
  --ease-spring:       cubic-bezier(0.34, 1.56, 0.64, 1); /* 弹性 */
  --ease-smooth:       cubic-bezier(0.45, 0, 0.55, 1);  /* 平滑 */

  /* 减少动效 */
  --motion-reduce: 0.01ms;
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --duration-fast:   var(--motion-reduce);
    --duration-normal: var(--motion-reduce);
    --duration-slow:   var(--motion-reduce);
    --duration-slower: var(--motion-reduce);
    --ease-spring: var(--ease-default);
  }
}
```

---

## 4. 组件库规格

### 4.1 Button 按钮

#### 4.1.1 变体

| 变体 | 用途 | 背景 | 文字 | 边框 |
|------|------|------|------|------|
| **Primary** | 主操作（打开报表、生成 AI） | `--color-brand` | `--color-brand-on` | 无 |
| **Secondary** | 次要操作（导出、复制） | `--color-brand-subtle` | `--color-brand` | `--color-border-default` |
| **Ghost** | 透明操作（导航项） | transparent | `--color-text-secondary` | 无 |
| **Danger** | 危险操作（清除数据） | `--color-danger-subtle` | `--color-danger` | `--color-danger` 30% |
| **Icon** | 图标按钮（设置、关闭） | `--color-bg-hover` | `--color-text-secondary` | `--color-border-default` |

#### 4.1.2 尺寸

| 尺寸 | 高度 | 内边距 | 字号 | 图标 |
|------|------|--------|------|------|
| Small | 28px | 6px 12px | 12px | 14px |
| Medium | 36px | 8px 16px | 13px | 16px |
| Large | 44px | 10px 20px | 14px | 18px |

#### 4.1.3 状态机

```
Default → Hover（背景加深）→ Active（scale 0.97）→ Focus（ring 光环）
Default → Disabled（opacity 0.4, cursor not-allowed）
Default → Loading（spinner + 文字变灰 + 禁用点击）
```

```css
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  height: 36px;
  padding: 0 var(--space-4);
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--font-medium);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-default);
  white-space: nowrap;
  user-select: none;
}

.btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-bg-base),
              0 0 0 4px var(--color-border-focus);
}

.btn:active {
  transform: scale(0.97);
}

.btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  pointer-events: none;
}

/* Primary 变体 */
.btn-primary {
  background: var(--color-brand);
  color: var(--color-brand-on);
}
.btn-primary:hover {
  background: var(--color-brand-hover);
}

/* Loading 状态 */
.btn-loading {
  position: relative;
  color: transparent !important;
}
.btn-loading::after {
  content: '';
  position: absolute;
  width: 14px;
  height: 14px;
  border: 2px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: spin var(--duration-normal) linear infinite;
}
```

### 4.2 Card 卡片

```css
.card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  padding: var(--space-4);
}

.card-elevated {
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-lg);
  border-color: var(--color-border-default);
}

.card-interactive {
  cursor: pointer;
  transition: all var(--duration-normal) var(--ease-default);
}
.card-interactive:hover {
  background: var(--color-bg-hover);
  border-color: var(--color-border-default);
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}
```

### 4.3 Input 输入框

```css
.input {
  width: 100%;
  height: 36px;
  padding: 0 var(--space-3);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-md);
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-base);
  transition: border-color var(--duration-fast) var(--ease-default),
              box-shadow var(--duration-fast) var(--ease-default);
}

.input::placeholder {
  color: var(--color-text-tertiary);
}

.input:hover {
  border-color: var(--color-border-strong);
}

.input:focus {
  outline: none;
  border-color: var(--color-brand);
  box-shadow: 0 0 0 3px var(--color-brand-subtle);
}

.input:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
```

### 4.4 Toggle 开关

```css
.toggle {
  width: 40px;
  height: 22px;
  appearance: none;
  background: var(--color-bg-active);
  border: none;
  border-radius: var(--radius-full);
  position: relative;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-default);
}

.toggle::after {
  content: '';
  position: absolute;
  width: 18px;
  height: 18px;
  background: var(--color-text-primary);
  border-radius: 50%;
  top: 2px;
  left: 2px;
  transition: transform var(--duration-normal) var(--ease-spring);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
}

.toggle:checked {
  background: var(--color-brand);
}

.toggle:checked::after {
  transform: translateX(18px);
  background: var(--color-brand-on);
}

.toggle:focus-visible {
  box-shadow: 0 0 0 2px var(--color-bg-base),
              0 0 0 4px var(--color-border-focus);
}
```

### 4.5 Tag 标签

```css
.tag {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  height: 22px;
  padding: 0 var(--space-2);
  background: var(--color-bg-active);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: var(--font-medium);
  color: var(--color-text-secondary);
}

.tag-brand {
  background: var(--color-brand-subtle);
  border-color: transparent;
  color: var(--color-brand);
}

.tag-success { background: var(--color-success-subtle); color: var(--color-success); }
.tag-warning { background: var(--color-warning-subtle); color: var(--color-warning); }
.tag-danger  { background: var(--color-danger-subtle);  color: var(--color-danger); }
```

### 4.6 Tooltip 气泡提示

```css
.tooltip {
  position: absolute;
  padding: var(--space-1) var(--space-2);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-md);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  z-index: 1000;
  transition: opacity var(--duration-fast) var(--ease-default),
              transform var(--duration-fast) var(--ease-default);
  transform: translateY(4px);
}

.tooltip-trigger:hover .tooltip,
.tooltip-trigger:focus-visible .tooltip {
  opacity: 1;
  transform: translateY(0);
}
```

### 4.7 Modal 模态框

```css
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 200;
  animation: overlayFade var(--duration-normal) var(--ease-default);
}

.modal-box {
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-xl);
  max-width: 90vw;
  animation: modalEnter var(--duration-slow) var(--ease-spring);
}

@keyframes overlayFade {
  from { opacity: 0; }
  to   { opacity: 1; }
}

@keyframes modalEnter {
  from { opacity: 0; transform: scale(0.96) translateY(12px); }
  to   { opacity: 1; transform: scale(1) translateY(0); }
}

/* 关闭动画 */
.modal-overlay.closing {
  animation: overlayFade var(--duration-normal) var(--ease-default) reverse;
}
.modal-overlay.closing .modal-box {
  animation: modalExit var(--duration-normal) var(--ease-default) forwards;
}
@keyframes modalExit {
  to { opacity: 0; transform: scale(0.96) translateY(8px); }
}
```

### 4.8 Skeleton 骨架屏

```css
.skeleton {
  background: linear-gradient(
    90deg,
    var(--color-bg-active) 0%,
    var(--color-bg-hover) 50%,
    var(--color-bg-active) 100%
  );
  background-size: 200% 100%;
  animation: skeletonShimmer 1.5s ease-in-out infinite;
  border-radius: var(--radius-sm);
}

@keyframes skeletonShimmer {
  0%   { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

/* 骨架屏变体 */
.skeleton-text    { height: 14px; margin-bottom: 4px; }
.skeleton-title   { height: 20px; width: 60%; margin-bottom: 8px; }
.skeleton-circle  { width: 80px; height: 80px; border-radius: 50%; }
.skeleton-card    { height: 100px; border-radius: var(--radius-lg); }
```

---

## 5. Popup 深度重构

### 5.1 现状问题

当前 Popup（380×600px）在单弹窗内堆叠了 6 个功能模块：

```
Header (Logo + 3 按钮)
├── 概览卡片（总时长 + 站点/页面数）
├── 额外指标（阅读深度 + 灵感碎片）
├── 分类分布（环形图 + 图例）
├── Top 5 站点列表
├── 24h 热力条
└── 设置面板（全屏覆盖式）
```

**问题**：信息密度过高、设置面板与主内容混在同一容器、小屏设备 600px 可能超出视口。

### 5.2 重构策略：三层信息架构

```
Popup (360×max 480px)
├── 第一层：即时概览（永远可见，零滚动）
│   ├── 品牌 Header（Logo + 主题切换 + 全屏）
│   └── 核心数据卡（今日时长 + 站点数 + 趋势箭头）
├── 第二层：快速洞察（一屏内可见，最多滚动一次）
│   ├── 分类占比（环形迷你图 + Top 3 分类）
│   └── Top 3 站点（带 favicon + 进度条）
└── 第三层：行动入口（底部固定）
    ├── [打开完整报表] Primary 按钮
    └── [今日 AI 洞察] Ghost 按钮（仅 AI 已配置时显示）
```

### 5.3 核心数据卡规格

```
┌─────────────────────────────────────┐
│                                     │
│         3h 42m                      │  ← Display 字号 32px
│         今日浏览时长                   │  ← Caption 12px secondary
│                                     │
│  12 个网站 · 48 个页面 · ↑8%        │  ← 14px tertiary + 趋势色
│                                     │
└─────────────────────────────────────┘
```

- 背景使用 `--color-bg-surface` + 微妙的品牌色渐变光晕
- 数字使用 `--text-2xl`、`--font-bold`、`--font-numeric`（等宽数字）
- 趋势箭头：上涨用 `--color-success`，下跌用 `--color-danger`
- 点击数字区域可直接跳转 Dashboard 日视图

### 5.4 分类占比模块

```
┌─────────────────────────────────────┐
│  时间分布                     查看全部 ›│
│  ┌──────┐  工作    42%  ████████░░  │
│  │ 环形 │  学习    28%  ██████░░░░  │
│  │ 图  │  开发    18%  ████░░░░░░  │
│  └──────┘  +2 项                       │
└─────────────────────────────────────┘
```

- 环形图缩小至 60×60px，中心显示 Top 分类百分比
- 图例改为「名称 + 百分比 + 迷你进度条」三列布局
- 超过 4 项分类折叠为「+N 项」

### 5.5 Top 站点模块

```
┌─────────────────────────────────────┐
│  今日足迹                      Top 3 │
│                                     │
│  1  [F] github.com    42m  ████████ │
│  2  [G] google.com    28m  ██████   │
│  3  [S] stackoverflow 18m  ████     │
│                                     │
└─────────────────────────────────────┘
```

- 排名 1-3 用 `--color-warning`（琥珀金）
- favicon 16×16px，带 `--radius-sm` 圆角
- 右侧进度条表示相对时长占比，颜色使用分类色
- 点击站点行可直接跳转 Dashboard 该域名详情

### 5.6 设置面板独立化

当前设置面板使用 `position: fixed` 全屏覆盖 Popup，体验割裂。优化方案：

- **方案**：移除 Popup 内的设置面板，改为底部「管理设置」文字链接，点击后新开 Dashboard 设置页标签页
- **保留**：仅保留主题切换按钮和全屏报表按钮在 Header

### 5.7 加载状态

使用骨架屏替代「正在加载今日数据...」文字：

```html
<!-- Popup 加载骨架 -->
<div class="popup-skeleton">
  <div class="skeleton skeleton-title" style="width:120px"></div>
  <div class="skeleton" style="height:48px;border-radius:14px"></div>
  <div class="skeleton" style="height:80px;border-radius:14px"></div>
  <div class="skeleton" style="height:100px;border-radius:14px"></div>
</div>
```

### 5.8 空状态

```
┌─────────────────────────────────────┐
│                                     │
│           [插画：蒲公英]              │
│                                     │
│        今天还没有浏览记录              │
│   去探索网页吧，Trace 会默默记录时光   │
│                                     │
│         [打开新标签页]                │
│                                     │
└─────────────────────────────────────┘
```

---

## 6. Dashboard 架构升级

### 6.1 导航重构

#### 6.1.1 现状问题

侧边栏 7 个入口平级排列，无层级区分：

```
📅 日视图
📊 周视图
🕸️ 知识图谱
💡 灵感碎片
🏷️ 分类管理
🤖 AI 助手
📖 使用指南
```

#### 6.1.2 优化方案

将导航重组为 **2 组 + 1 设置**：

```
─── 数据分析 ───
  ◈ 概览        ← 合并日/周视图，顶部 Tab 切换
  ◈ 站点        ← 合并域名排行 + 分类管理
  ◈ 图谱        ← 知识图谱 + 时光回溯

─── 知识积累 ───
  ◈ 灵感        ← 灵感碎片
  ◈ AI 助手     ← AI 配置 + 入口

─── 底部 ───
  ⚙ 设置        ← 统一设置入口
```

#### 6.1.3 导航项规格

```css
.nav-group-label {
  font-size: var(--text-xs);
  font-weight: var(--font-semibold);
  color: var(--color-text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.08em;
  padding: var(--space-4) var(--space-4) var(--space-2);
}

.nav-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-md);
  color: var(--color-text-secondary);
  font-size: var(--text-base);
  font-weight: var(--font-medium);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-default);
  position: relative;
}

.nav-item:hover {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}

.nav-item.active {
  background: var(--color-brand-subtle);
  color: var(--color-brand);
}

/* 左侧指示条 */
.nav-item.active::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 20px;
  background: var(--color-brand);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
}

.nav-item svg {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}
```

### 6.2 概览页重构

#### 6.2.1 时间维度 Tab

```html
<div class="time-tabs">
  <button class="tab active">今日</button>
  <button class="tab">昨日</button>
  <button class="tab">本周</button>
  <button class="tab">上周</button>
  <button class="tab">自定义</button>
</div>
```

#### 6.2.2 统计卡片优化

当前 4 张统计卡片信息平铺。优化为 **1 主 + 3 辅** 的非对称布局：

```
┌──────────────────────┬──────────┐
│                      │ 访问站点  │
│    3h 42m            │    12    │
│    今日浏览时长        ├──────────┤
│    ↑ 较昨日 +12%      │ 浏览页面  │
│                      │    48    │
│                      ├──────────┤
│                      │ 主要分类  │
│                      │   工作    │
└──────────────────────┴──────────┘
```

- 主卡片占 2/3 宽度，展示核心时长 + 趋势对比
- 辅助卡片占 1/3 宽度，纵向排列 3 个指标
- 趋势对比使用箭头 + 语义色

### 6.3 站点页重构

#### 6.3.1 布局

```
┌─────────────┬──────────────────────────────┐
│             │                              │
│  分类筛选    │  域名排行                     │
│  ─────────  │  ┌────────────────────────┐  │
│  全部 (142) │  │ 1  github.com   42m  › │  │
│  工作 (58)  │  │ 2  google.com   28m  › │  │
│  学习 (32)  │  │ 3  ...              › │  │
│  开发 (28)  │  └────────────────────────┘  │
│  ...        │                              │
│             │  ── 域名详情（选中后展开）──   │
│  [+ 新分类]  │  ┌────────────────────────┐  │
│             │  │ github.com 详情         │  │
│             │  │ 累计 42m · 5次 · 深度76% │  │
│             │  │ [24h趋势图]              │  │
│             │  │ [浏览时间线]              │  │
│             │  └────────────────────────┘  │
└─────────────┴──────────────────────────────┘
```

- 左侧分类筛选栏支持折叠
- 点击域名在右侧展开详情（而非弹窗），减少上下文切换
- 分类管理入口整合到此页，与分类筛选自然结合

### 6.4 图表优化

| 图表 | 现状 | 优化 |
|------|------|------|
| 24h 活跃图 | 柱状图 | 面积图（趋势感更强）+ hover tooltip 显示精确时长 |
| 分类饼图 | 环形图 | 保留环形图，增加交互：hover 突出扇形 + 点击筛选 |
| 周趋势 | 柱状图 | 分组柱状图 → 改为折线图（更易看出趋势）+ 面积填充 |
| 分类汇总 | 饼图 | 水平条形图（标签更易读） |

---

## 7. 知识图谱与时光回溯

### 7.1 知识图谱

#### 7.1.1 现状问题

- 图谱导读卡片内容过长，首次访问认知负荷高
- 节点详情面板在下方，与图谱争抢垂直空间
- 图例不支持交互筛选
- 缺少「聚焦」和「暂停布局」功能

#### 7.1.2 优化方案

```
┌─────────────────────────────────────────────┐
│  [聚焦] [暂停] [重置]          [全屏] [导出] │  ← 悬浮控制栏
├─────────────────────────────────────────────┤
│                                             │
│              [知识图谱画布]                   │
│                                             │
│  ┌─────────┐                                │
│  │ 图例     │  可点击筛选                    │
│  │ ● 工作  │                                │
│  │ ● 学习  │                                │
│  │ ● 开发  │                                │
│  └─────────┘                                │
├─────────────────────────────────────────────┤
│  [节点详情面板 - 右侧滑出]                    │  ← 点击节点时滑出
└─────────────────────────────────────────────┘
```

- 导读卡片改为首次访问的引导浮层（一次性），支持「不再提示」
- 节点详情面板改为右侧滑出 Drawer，不挤压图谱空间
- 图例项可点击，点击后高亮该分类节点、暗化其他
- 增加「暂停布局」按钮，防止节点持续运动影响阅读
- 增加「聚焦最大节点」按钮，一键定位信息枢纽

#### 7.1.3 节点视觉规格

| 属性 | 规格 |
|------|------|
| 节点形状 | 圆形 |
| 节点大小 | 基于时长映射，最小 20px，最大 60px |
| 节点颜色 | 分类色 `var(--color-cat-*)` |
| 节点边框 | 2px `--color-bg-base`（与背景同色，形成隔离感） |
| 节点光晕 | `box-shadow: 0 0 12px currentColor` |
| 选中态 | 边框加粗至 4px + 光晕增强 |
| hover 态 | 轻微放大 1.1 + 显示 tooltip |
| 标签文字 | 仅显示 Top 10 节点的域名，避免遮挡 |

### 7.2 时光回溯

#### 7.2.1 现状问题

- 入口为悬浮按钮，位置可能与其他浮层冲突
- 河流 SVG 视觉效果好看但信息密度低
- 缩放控制按钮不够直觉

#### 7.2.2 优化方案

- 入口改为概览页顶部工具栏按钮「时光回溯」，而非全局悬浮按钮
- 河流图增加时间区间标记（上午/下午/晚上的背景色带）
- 缩放控制改为滚轮手势优先，按钮作为辅助
- 详情面板增加「上一条/下一条」导航，支持键盘方向键浏览

---

## 8. AI 助手体验编排

### 8.1 现状问题

- AI 助手页内容过多：能力概览 + 特性 + 指引 + 配置 + 服务商说明 = 5 个大区块
- AI 按钮散落在各视图（日视图、周视图、灵感、图谱、分类），用户认知分散
- AI 生成过程缺乏进度反馈和取消能力

### 8.2 体验编排方案

#### 8.2.1 未配置状态

AI 助手页简化为 **「价值主张 + 配置入口」**：

```
┌─────────────────────────────────────┐
│                                     │
│        🤖 让 AI 帮你读懂浏览习惯      │
│                                     │
│  ┌───────┐ ┌───────┐ ┌───────┐     │
│  │ AI    │ │ AI    │ │ AI    │     │
│  │ 日报   │ │ 周报   │ │ 洞察   │     │
│  └───────┘ └───────┘ └───────┘     │
│                                     │
│  [立即配置 AI →]                     │
│                                     │
└─────────────────────────────────────┘
```

移除：功能特性网格、使用步骤、服务商说明（移至配置弹窗内）

#### 8.2.2 已配置状态

- AI 助手页变为 **「AI 历史记录」**：展示之前生成的日报/周报列表
- 各视图的「✨ AI」按钮统一为 **品牌色图标按钮**，悬停显示说明
- 已配置后，概览页顶部出现「今日 AI 日报」快捷入口

#### 8.2.3 AI 生成过程

```
┌─────────────────────────────────────┐
│  ✨ AI 日报生成中...          [取消]  │
│                                     │
│  ████████████░░░░░░░░  68%          │  ← 进度条
│                                     │
│  正在分析今日 48 个页面的浏览数据...   │  ← 状态文案
│                                     │
│  ── 实时输出 ──                      │
│  今天你主要关注了开发类内容，         │  ← 流式输出
│  在 GitHub 上停留了 42 分钟...        │
│  ▌                                   │  ← 光标闪烁
│                                     │
└─────────────────────────────────────┘
```

- 进度条：品牌色渐变，`--duration-slower` 动画
- 流式输出：Markdown 逐字渲染，光标闪烁
- 取消按钮：随时可中断，中断后保留已生成内容
- 完成后：「复制全文」「重新生成」「分享」三个操作按钮

---

## 9. 主题系统重构方案

### 9.1 现状架构问题

```
当前架构：
popup.css / dashboard.css  ← 深色样式（硬编码色值）
        ↓ 覆盖
theme.css (1240 行)         ← 浅色覆盖规则（逐组件覆写）
```

**问题**：
- 每个组件需要写两遍样式（深色 + 浅色覆盖）
- 新增组件容易遗漏浅色覆盖
- 色值硬编码，调整全局色彩需逐处搜索替换

### 9.2 重构后架构

```
新架构：
tokens.css                  ← 所有 CSS 变量（深色 + 浅色）
        ↓ 引用
components.css              ← 组件样式（全部使用 var()）
        ↓ 引用
popup.css / dashboard.css   ← 页面布局（仅使用组件 + 变量）
```

**收益**：
- 组件样式只写一遍，主题切换自动生效
- 新增组件只需使用 `var(--color-*)`，无需关心主题
- 全局调色只需改 `tokens.css` 一处

### 9.3 迁移策略

采用 **渐进式迁移**，不一次性重写：

1. **Step 1**：新建 `tokens.css`，定义全部 CSS 变量
2. **Step 2**：在每个组件维护时，将硬编码色值替换为 `var()`
3. **Step 3**：逐步删除 `theme.css` 中的对应覆盖规则
4. **Step 4**：最终 `theme.css` 仅保留极少数特殊覆写

### 9.4 跟随系统主题

```css
:root {
  /* 默认深色 */
  --color-bg-base: #0a0f1e;
  /* ... */
}

[data-theme="light"] {
  --color-bg-base: #f8fafc;
  /* ... */
}

/* 新增：跟随系统 */
@media (prefers-color-scheme: light) {
  :root:not([data-theme="dark"]) {
    --color-bg-base: #f8fafc;
    /* ... */
  }
}
```

设置页增加「跟随系统」选项：

```html
<div class="setting-item">
  <span>主题模式</span>
  <div class="segment-control">
    <button class="seg active">深色</button>
    <button class="seg">浅色</button>
    <button class="seg">跟随系统</button>
  </div>
</div>
```

---

## 10. 微交互与动效规格

### 10.1 全局动效原则

| 原则 | 说明 |
|------|------|
| **有意义** | 动效服务于状态变化，不做纯装饰 |
| **快速** | 常规动效 ≤ 200ms，避免用户等待 |
| **自然** | 使用 cubic-bezier 而非 linear/ease |
| **可中断** | 动画过程中允许用户操作，不阻塞 |
| **可禁用** | 尊重 `prefers-reduced-motion` |

### 10.2 交互动效清单

| 场景 | 属性 | 时长 | 缓动 | 细节 |
|------|------|------|------|------|
| 按钮 hover | background | 120ms | ease-default | 颜色渐变 |
| 按钮 active | transform: scale | 120ms | ease-default | scale(0.97) |
| 卡片 hover | transform + shadow | 200ms | ease-default | translateY(-2px) |
| 视图切换 | opacity + transform | 350ms | ease-out | 淡入 + 上移 8px |
| 弹窗打开 | opacity + scale | 350ms | ease-spring | 从 0.96 → 1 |
| 弹窗关闭 | opacity + scale | 200ms | ease-in | 从 1 → 0.96 |
| Toast 出现 | transform + opacity | 300ms | ease-spring | 从下滑 20px |
| Toast 消失 | opacity | 200ms | ease-in | 淡出 |
| 数据数字 | — | 800ms | ease-out | 从 0 滚动到目标值 |
| 图表渲染 | height/width | 600ms | ease-out | 条形/面积增长 |
| 骨架屏 | background-position | 1500ms | ease-in-out | 循环 shimmer |
| AI 流式 | — | — | — | 逐字渲染 + 光标闪烁 |
| 导航高亮 | background + color | 120ms | ease-default | 即时切换 |
| 下拉菜单 | opacity + height | 200ms | ease-out | 展开/收起 |
| 标签 hover | transform | 120ms | ease-spring | scale(1.1) |
| 图谱节点 hover | transform | 200ms | ease-spring | scale(1.4) + 光晕 |

### 10.3 数字滚动动画

```javascript
// 优化现有 animateNumber 函数
function animateNumber(el, targetMs, duration = 800) {
  const start = performance.now();
  const from = 0;
  const easeOut = t => 1 - Math.pow(1 - t, 3); // easeOutCubic

  function step(now) {
    const elapsed = now - start;
    const progress = Math.min(elapsed / duration, 1);
    const eased = easeOut(progress);
    const current = from + (targetMs - from) * eased;
    el.textContent = formatDuration(current);
    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = formatDuration(targetMs); // 确保终值精确
    }
  }
  requestAnimationFrame(step);
}
```

### 10.4 视图切换动画

```css
.view-section {
  display: none;
  opacity: 0;
  transform: translateY(8px);
}

.view-section.active {
  display: block;
  animation: viewEnter var(--duration-slow) var(--ease-out) forwards;
}

@keyframes viewEnter {
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
```

---

## 11. 可访问性与包容性设计

### 11.1 WCAG 2.1 AA 合规清单

| 标准 | 要求 | 当前状态 | 优化措施 |
|------|------|----------|----------|
| 1.4.3 对比度（最低） | 文字 ≥ 4.5:1，大文字 ≥ 3:1 | 部分辅助文字仅 3:1 | 提升 tertiary 文字至 ≥ 4.5:1 |
| 1.4.3 对比度（增强） | AAA 目标 ≥ 7:1 | — | 核心数据文字力争 7:1 |
| 1.4.11 非文字对比度 | UI 组件 ≥ 3:1 | 图标边框 < 3:1 | 提升图标/边框对比度 |
| 2.1.1 键盘可达 | 所有交互可键盘操作 | ~30% | 100% 键盘可达 |
| 2.1.2 无键盘陷阱 | 弹窗可 Esc 关闭 | 部分弹窗无 | 全部补齐 Esc 关闭 |
| 2.4.3 焦点顺序 | DOM 顺序与视觉顺序一致 | 基本符合 | 保持 |
| 2.4.7 焦点可见 | 焦点有可见样式 | 缺失 | 统一 `:focus-visible` ring |
| 3.2.1 可预测 | 组件行为一致 | 按钮样式 6 种 | 统一为 5 种变体 |
| 4.1.2 名称/角色/值 | 语义化标签 + ARIA | 部分缺失 | 补齐 ARIA |
| 4.1.3 状态消息 | aria-live 通知 | 无 | Toast 加 `aria-live="polite"` |

### 11.2 焦点样式

```css
/* 全局焦点光环 */
*:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-bg-base),
              0 0 0 4px var(--color-border-focus);
  border-radius: inherit;
}

/* 链接特殊焦点 */
a:focus-visible {
  outline: 2px solid var(--color-brand);
  outline-offset: 2px;
  box-shadow: none;
}
```

### 11.3 语义化 HTML

```html
<!-- 错误 -->
<div class="nav-item" onclick="switchView('day')">日视图</div>

<!-- 正确 -->
<button class="nav-item" role="tab" aria-selected="true">日视图</button>
```

### 11.4 ARIA 属性

```html
<!-- 弹窗 -->
<div class="modal-overlay" role="dialog" aria-modal="true"
     aria-labelledby="modal-title">
  <h2 id="modal-title">域名详情</h2>
</div>

<!-- Toast -->
<div class="toast-container" role="status" aria-live="polite">
  <!-- 动态 Toast -->
</div>

<!-- 加载状态 -->
<div class="skeleton" role="status" aria-label="正在加载数据"></div>

<!-- 图表 -->
<canvas id="day-chart" role="img"
        aria-label="今日 24 小时浏览活跃分布图"></canvas>

<!-- 开关 -->
<input type="checkbox" class="toggle" role="switch"
       aria-checked="false" aria-label="启用数据追踪">
```

### 11.5 键盘导航

```javascript
// 弹窗键盘陷阱修复
function trapFocus(modal) {
  const focusable = modal.querySelectorAll(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );
  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  modal.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeModal(modal);
    }
    if (e.key === 'Tab') {
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  first?.focus();
}
```

### 11.6 快捷键清单

| 快捷键 | 功能 | 位置 |
|--------|------|------|
| `Alt+T` | 打开 Popup | 全局 |
| `Alt+D` | 打开 Dashboard | 全局 |
| `Esc` | 关闭弹窗 | 弹窗内 |
| `Ctrl/Cmd+F` | 聚焦搜索框 | 有搜索的页面 |
| `←/→` | 切换时间维度 Tab | 概览页 |
| `↑/↓` | 浏览时光回溯节点 | 时光回溯 |
| `?` | 显示快捷键帮助 | Dashboard |
| `Ctrl/Cmd+Enter` | 确认操作 | 确认弹窗 |

---

## 12. 响应式策略

### 12.1 断点定义

```css
/* Mobile First */
--bp-sm:  600px;   /* 手机横屏 / 小平板 */
--bp-md:  900px;   /* 平板竖屏 */
--bp-lg:  1200px;  /* 平板横屏 / 小笔记本 */
--bp-xl:  1440px;  /* 桌面 */
--bp-2xl: 1920px;  /* 大屏 */
```

### 12.2 Dashboard 响应式

```css
/* ≥1200px：完整布局 */
@media (min-width: 1200px) {
  .dashboard-layout {
    --sidebar-w: 240px;
  }
  .stats-grid {
    grid-template-columns: 2fr 1fr 1fr 1fr;
  }
}

/* 900-1200px：紧凑布局 */
@media (max-width: 1199px) {
  .dashboard-layout {
    --sidebar-w: 200px;
  }
  .stats-grid {
    grid-template-columns: 1fr 1fr;
  }
  .week-charts-row {
    grid-template-columns: 1fr;
  }
}

/* 600-900px：折叠侧边栏 */
@media (max-width: 899px) {
  .sidebar {
    width: 64px; /* 仅图标 */
  }
  .nav-item span:not(.nav-icon) {
    display: none;
  }
  .main-content {
    padding: var(--space-4);
  }
}

/* <600px：移动端 */
@media (max-width: 599px) {
  .sidebar {
    position: fixed;
    transform: translateX(-100%);
    transition: transform var(--duration-slow) var(--ease-default);
    z-index: 300;
  }
  .sidebar.open {
    transform: translateX(0);
  }
  /* 顶部汉堡菜单 */
  .mobile-menu-btn {
    display: flex;
  }
  .modal-box {
    width: 100vw;
    height: 100vh;
    max-height: 100vh;
    border-radius: 0;
  }
}
```

### 12.3 Popup 响应式

```css
body {
  width: 360px;
  max-height: 480px;
  overflow-y: auto;
}

/* 适配低分辨率屏幕 */
@media (max-height: 500px) {
  body {
    max-height: 90vh;
  }
  .popup-section-secondary {
    display: none; /* 小屏隐藏次要模块 */
  }
}
```

---

## 13. 实施路径与验收矩阵

### 13.1 分阶段实施

#### Phase 1：基础设施（1-2 周）

| 任务 | 交付物 | 验收标准 |
|------|--------|----------|
| 创建 `tokens.css` | 全量 CSS 变量 | 深色+浅色+跟随系统 |
| 创建 `components.css` | 5 大基础组件 | Button/Card/Input/Toggle/Tag |
| 替换 Emoji 为 SVG | 图标清单 + SVG sprite | 所有功能图标统一 |
| 清理内联样式 | 0 处 `style=""` | 全量扫描无内联 |

#### Phase 2：Popup 重构（1 周）

| 任务 | 交付物 | 验收标准 |
|------|--------|----------|
| 信息架构调整 | 3 层结构 | 首屏零滚动可见核心数据 |
| 骨架屏 | 4 个骨架组件 | shimmer 动画 + 加载即显示 |
| 空状态 | 插画 + 引导 | 无数据时显示操作引导 |
| 设置面板独立化 | 移除内嵌设置 | 点击设置跳转 Dashboard |

#### Phase 3：Dashboard 重构（2-3 周）

| 任务 | 交付物 | 验收标准 |
|------|--------|----------|
| 导航重组 | 2 组 + 设置 | 7 入口 → 5 入口 |
| 概览页合并 | 时间 Tab 切换 | 日/周视图统一入口 |
| 站点页合并 | 左右分栏布局 | 排行+分类+详情一页内完成 |
| 图表优化 | 4 类图表升级 | 面积图+交互 tooltip+筛选 |
| 设置页重构 | 5 分组表单 | 通用/追踪/灵感/数据/AI |

#### Phase 4：高级体验（2 周）

| 任务 | 交付物 | 验收标准 |
|------|--------|----------|
| 知识图谱优化 | 右侧 Drawer + 图例筛选 | 节点详情不挤压图谱 |
| 时光回溯优化 | 顶部入口 + 键盘导航 | 方向键浏览节点 |
| AI 体验编排 | 进度条 + 流式 + 取消 | 生成过程可见可控 |
| 主题系统迁移 | tokens 驱动 | theme.css 减少 80% |
| 可访问性 | Lighthouse ≥ 95 | 对比度+键盘+ARIA 全通过 |
| 响应式 | 4 断点适配 | 320px-1920px 可用 |

### 13.2 验收矩阵

| 维度 | 指标 | 工具 | 目标 |
|------|------|------|------|
| 视觉一致性 | Emoji 功能图标数 | 人工审查 | 0 |
| 视觉一致性 | 圆角值种类数 | CSS 扫描 | ≤ 5 |
| 视觉一致性 | 硬编码色值数 | CSS 扫描 | ≤ 10（仅 Badge 分享卡片） |
| 代码质量 | 内联样式数 | grep | 0 |
| 代码质量 | theme.css 行数 | wc -l | < 200（从 1240 行） |
| 性能 | Popup 首次渲染 | Performance API | < 300ms |
| 性能 | Dashboard 首屏 | Performance API | < 500ms |
| 可访问性 | Lighthouse a11y | Lighthouse | ≥ 95 |
| 可访问性 | 键盘可达率 | 手动测试 | 100% |
| 可访问性 | 对比度达标率 | axe DevTools | 100% |
| 响应式 | 最小可用宽度 | 浏览器测试 | 320px |
| 响应式 | 最大可用宽度 | 浏览器测试 | 1920px+ |

### 13.3 设计交付物清单

| 交付物 | 格式 | 用途 |
|--------|------|------|
| `tokens.css` | CSS | 全局变量定义 |
| `components.css` | CSS | 基础组件库 |
| 图标 SVG sprite | SVG | 统一图标系统 |
| `高级UI优化.md` | Markdown | 本文档 |
| 组件交互状态机表 | Markdown | 开发参考 |
| Figma 组件库（可选） | Figma | 设计协作 |

---

## 附录 A：图标替换清单

| 现有 Emoji | 用途 | 推荐 SVG 图标名称 | 来源 |
|------------|------|-------------------|------|
| ◉ | Logo | trace-logo | 自定义 |
| ☀ | 主题切换 | sun / moon | Lucide |
| ⚙ | 设置 | settings | Lucide |
| ⛶ | 全屏报表 | expand / maximize | Lucide |
| 📅 | 日视图 | calendar | Lucide |
| 📊 | 周视图 | bar-chart-3 | Lucide |
| 🕸️ | 知识图谱 | share-2 / network | Lucide |
| 💡 | 灵感碎片 | lightbulb | Lucide |
| 🏷️ | 分类管理 | tag | Lucide |
| 🤖 | AI 助手 | bot / sparkles | Lucide |
| 📖 | 使用指南 | book-open | Lucide |
| 📤 | 导入 | upload | Lucide |
| 📥 | 导出 | download | Lucide |
| 🗑 | 清除 | trash-2 | Lucide |
| ✨ | AI 生成 | sparkles | Lucide |
| 📷 | 今日印记 | camera | Lucide |
| 🌊 | 时光回溯 | waves | Lucide |
| 🔍 | 搜索 | search | Lucide |
| ✕ | 关闭 | x | Lucide |
| ‹ › | 导航 | chevron-left / right | Lucide |

## 附录 B：推荐 SVG 图标库

| 库 | 风格 | 推荐度 | 说明 |
|----|------|--------|------|
| **Lucide Icons** | 2px 线宽，圆角 | ★★★★★ | 推荐，与 Trace 圆润风格一致 |
| Heroicons | 1.5px 线宽 | ★★★★☆ | 备选，更纤细 |
| Tabler Icons | 2px 线宽 | ★★★★☆ | 备选，数量更多 |
| Phosphor Icons | 多种粗细 | ★★★☆☆ | 备选，风格偏柔 |

---

> 本方案为 Trace 扩展 UI/UX 升级的权威设计交付物。实施时建议从 Phase 1 的 `tokens.css` 开始，作为所有后续工作的地基。每个组件迁移后立即验证深色/浅色双主题，避免积累技术债。
