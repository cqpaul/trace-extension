# Trace Extension — UI 设计优化方案

> **版本**: v1.0 | **日期**: 2026-07-03 | **设计师**: UI Designer  
> **范围**: Popup 弹窗 + Dashboard 仪表盘 全量 UI 层面优化

---

## 目录

1. [现状审计：问题诊断](#1-现状审计问题诊断)
2. [设计系统重构](#2-设计系统重构)
3. [Popup 重设计方案](#3-popup-重设计方案)
4. [Dashboard 重设计方案](#4-dashboard-重设计方案)
5. [组件库优化清单](#5-组件库优化清单)
6. [无障碍设计规范](#6-无障碍设计规范)
7. [实施优先级与路线图](#7-实施优先级与路线图)

---

## 1. 现状审计：问题诊断

### 1.1 颜色系统 — 双轨制冲突

**问题严重度: P0 — 影响全局一致性**

| 问题 | 位置 | 影响 |
|------|------|------|
| `--color-brand`（tokens.css）与 `--theme-color`（JS 动态注入）两套变量并行 | dashboard.css 中 60+ 处使用 `--theme-color`，components.css 使用 `--color-brand` | 用户自定义主题色后，popup 部分组件生效、dashboard 部分组件不生效 |
| `--color-bg-inactive` 被引用但未定义 | popup.css L66、dashboard.css L1331、L1420 | 变量回退为空值，元素背景透明 |
| dashboard.css 中大量硬编码 `rgba(239, 68, 68, ...)` | L1274, L1279, L1044 等 | 不随主题切换变化 |
| 浅色主题 `--color-bg-surface` = `--color-bg-elevated` = `#ffffff` | tokens.css L75-76 | 浅色模式下卡片与背景无层次区分 |

**修复方案**:
```
统一为单一变量链：
  --color-brand (tokens.css 定义)
    ↓ 映射
  --theme-color (JS 动态覆盖，用于用户自定义)
  
所有 CSS 只引用 --color-brand，JS 在用户自定义时
通过 document.documentElement.style.setProperty('--color-brand', userColor) 覆盖
```

### 1.2 字体系统 — 层级模糊

| 问题 | 现状 | 优化方向 |
|------|------|---------|
| dashboard.css 直接使用 `system-ui` 而非 `var(--font-sans)` | `body { font-family: system-ui, ... }` | 统一使用 token 变量 |
| stat-value 使用 `font-weight: 300` | 数字过于纤细，视觉重量不足 | 改为 `font-weight: 600`，配合 `font-variant-numeric: tabular-nums` |
| popup section-title 仅 12px | 在 360px 窄面板中标题与正文几乎同级 | 提升至 13px，配合 `font-weight: 600` |
| 字号梯度断层 | `--text-sm: 12px` → `--text-base: 14px` → `--text-md: 16px`，缺少 13px | 增加 `--text-sm-md: 13px` 填补断层 |

### 1.3 组件库 — 重复定义与不一致

**问题: dashboard.css 重新定义了 components.css 中已有的组件**

| 组件 | components.css 定义 | dashboard.css 覆盖 | 冲突 |
|------|---------------------|---------------------|------|
| `.btn-primary` | background: `--color-brand` | background: `--theme-color` | 双轨制冲突 |
| `.btn-secondary` | 有 hover 状态变化 | hover 时 background 不变 (BUG) | 交互反馈缺失 |
| `.btn-danger` | 使用 token 变量 | 硬编码 `rgba(239,68,68,0.15)` | 主题不跟随 |
| `.btn-icon` | 32×32px, 有 border | 无 border, 4px padding | 尺寸不一致 |
| `.btn-text` | 有 background hover | dashboard 版无 background hover | 行为不一致 |

### 1.4 布局 — 响应式缺失

| 问题 | 现状 | 影响 |
|------|------|------|
| Popup 固定 `width: 360px` | 高 DPI 屏幕显示偏小，低分辨率屏幕偏大 | 不同设备体验不一致 |
| Dashboard 统计卡片固定 4 列 | `grid-template-columns: repeat(4, 1fr)` | 窄屏挤压，文字截断 |
| 侧边栏固定 220px | 无折叠机制 | 小屏浪费空间 |
| Dashboard 无 `<900px` 响应式断点 | 仅在 guide 部分有媒体查询 | 平板/手机完全不可用 |

### 1.5 交互与微动效 — 反馈不足

| 场景 | 现状 | 优化方向 |
|------|------|---------|
| 统计卡片 hover | 无任何反馈 | 添加 `translateY(-2px)` + 边框高亮 |
| 图表加载 | 无骨架屏 | 添加 skeleton 占位 |
| 域名列表行 | hover 仅背景变化 | 添加左侧 accent bar 滑入 |
| 主题切换 | 无过渡动画 | 添加 `transition: background 0.3s, color 0.3s` |
| AI 按钮点击 | 无 loading 反馈（组件库有 `.btn-loading` 但未被使用） | 统一使用 loading 态 |
| 数字变化 | 直接替换 | 添加数字滚动动画 (CountUp) |

### 1.6 视觉层级 — 信息密度失衡

**Popup 信息架构问题**:
- 核心数据卡（时长）与分类分布、Top3 域名平铺排列，无主次区分
- 空状态放在最底部，用户可能看不到
- 底部操作区只有"打开完整报表"一个主操作，缺少快捷操作

**Dashboard 信息架构问题**:
- 4 个统计卡片 + 2 个图表卡片 + 1 个表格，全部等权展示
- 图表卡片标题 14px 与统计标签 12px 仅差 2px，层级模糊
- 缺少"今日焦点"式的信息聚合区域

---

## 2. 设计系统重构

### 2.1 颜色系统统一

#### 变量架构（三层映射）

```
Layer 1: 基础色板 (Base Palette)
  → 不可变，定义原始色值

Layer 2: 语义令牌 (Semantic Tokens)  
  → 可被 Layer 3 覆盖
  
Layer 3: 主题覆盖 (Theme Override)
  → JS 动态注入，仅覆盖需要个性化的变量
```

#### 修复后的变量定义

```css
:root,
[data-theme="dark"] {
  /* === 基础色板（不变）=== */
  --palette-blue-500: #3b82f6;
  --palette-blue-600: #2563eb;
  --palette-blue-400: #60a5fa;
  
  /* === 语义令牌 === */
  --color-brand:         var(--palette-blue-500);  /* JS 可覆盖 */
  --color-brand-hover:   var(--palette-blue-600);
  --color-brand-light:   var(--palette-blue-400);
  --color-brand-subtle:  rgba(59, 130, 246, 0.12);
  --color-brand-on:      #ffffff;
  
  /* === 新增：缺失的 inactive 层 === */
  --color-bg-inactive:   rgba(255, 255, 255, 0.03);
}

/* JS 覆盖示例（用户自定义主题色时） */
document.documentElement.style.setProperty('--color-brand', userColor);
document.documentElement.style.setProperty('--color-brand-hover', darken(userColor, 10));
document.documentElement.style.setProperty('--color-brand-light', lighten(userColor, 15));
document.documentElement.style.setProperty('--color-brand-subtle', hexToRgba(userColor, 0.12));
```

#### 浅色主题层次修复

```css
[data-theme="light"] {
  /* 修复：浅色模式增加层次区分 */
  --color-bg-base:        #f1f5f9;   /* 页面背景 — 降低明度 */
  --color-bg-surface:     #ffffff;   /* 卡片表面 — 保持纯白 */
  --color-bg-elevated:    #ffffff;   /* 弹出层 — 保持纯白 + shadow */
  --color-bg-hover:       #f8fafc;   /* hover 态 — 微妙灰 */
  --color-bg-active:      #e2e8f0;   /* active 态 — 明确灰 */
  --color-bg-inactive:    #f8fafc;   /* 补全缺失变量 */
}
```

### 2.2 字体梯度优化

```css
:root {
  /* 修复后的字号梯度 — 消除断层 */
  --text-xs:      11px;   /* 辅助提示、标签 */
  --text-sm:      12px;   /* 次要信息 */
  --text-sm-md:   13px;   /* ← 新增：填补 12→14 断层 */
  --text-base:    14px;   /* 正文 */
  --text-md:      16px;   /* 小标题 */
  --text-lg:      20px;   /* 区块标题 */
  --text-xl:      28px;   /* 页面标题 */
  --text-2xl:     40px;   /* 核心数据展示 */
  --text-3xl:     56px;   /* 仅用于超大数字 */
  
  /* 数字展示专用 */
  --font-numeric: "SF Mono", "Tabular Nums", var(--font-sans);
  --font-display: var(--font-sans);  /* 数据展示用字体 */
}
```

### 2.3 间距系统补全

```css
:root {
  /* 8px 基准网格 — 补全中间值 */
  --space-0:   0;
  --space-1:   4px;
  --space-2:   8px;
  --space-3:   12px;
  --space-4:   16px;
  --space-5:   20px;    /* ← 新增 */
  --space-6:   24px;
  --space-7:   32px;
  --space-8:   40px;    /* ← 新增 */
  --space-9:   48px;
  --space-10:  64px;    /* ← 新增 */
}
```

### 2.4 阴影系统分层

```css
[data-theme="dark"] {
  /* 深色：用边框 + 微阴影模拟层次 */
  --shadow-sm: 0 0 0 1px rgba(255,255,255,0.06);
  --shadow-md: 0 0 0 1px rgba(255,255,255,0.08),
               0 4px 12px rgba(0,0,0,0.4);
  --shadow-lg: 0 0 0 1px rgba(255,255,255,0.10),
               0 8px 32px rgba(0,0,0,0.5);
  --shadow-xl: 0 0 0 1px rgba(255,255,255,0.12),
               0 16px 48px rgba(0,0,0,0.6);
  --shadow-focus: 0 0 0 3px var(--color-brand-subtle);
}

[data-theme="light"] {
  /* 浅色：用阴影建立层次（区别于深色的边框策略）*/
  --shadow-sm: 0 1px 2px rgba(0,0,0,0.04);
  --shadow-md: 0 2px 8px rgba(0,0,0,0.08),
               0 1px 3px rgba(0,0,0,0.04);
  --shadow-lg: 0 8px 24px rgba(0,0,0,0.10),
               0 2px 8px rgba(0,0,0,0.06);
  --shadow-xl: 0 20px 48px rgba(0,0,0,0.14),
               0 8px 24px rgba(0,0,0,0.08);
  --shadow-focus: 0 0 0 3px var(--color-brand-subtle);
}
```

---

## 3. Popup 重设计方案

### 3.1 信息架构重排

**现状**（自上而下）:
```
Header → 核心数据卡 → 时间分布 → Top3域名 → 底部按钮
```

**优化后**:
```
Header → 核心数据卡（增强）→ 快捷操作栏（新增）→ 时间分布 → Top3域名 → 底部按钮
                                    ↑
                          暂停追踪 | 专注模式 | AI洞察
```

### 3.2 核心数据卡增强

**现状问题**: 数字 40px 但 `font-weight: 700` 过于生硬，副信息（网站数、页面数）平铺不够直观。

**优化方案**:

```css
.overview-card {
  /* 增加渐变背景增强视觉焦点 */
  background: linear-gradient(135deg, 
    var(--color-brand-subtle) 0%, 
    var(--color-bg-surface) 60%
  );
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  padding: var(--space-5) var(--space-4);
  position: relative;
  overflow: hidden;
}

/* 装饰性光晕（纯 CSS） */
.overview-card::before {
  content: '';
  position: absolute;
  top: -40px;
  right: -40px;
  width: 120px;
  height: 120px;
  background: radial-gradient(circle, var(--color-brand-subtle) 0%, transparent 70%);
  pointer-events: none;
}

.duration-number {
  font-size: var(--text-2xl);    /* 40px */
  font-weight: 600;               /* 从 700 降至 600 */
  letter-spacing: -1.5px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  background: linear-gradient(135deg, 
    var(--color-text-primary) 0%, 
    var(--color-brand-light) 100%
  );
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

/* 副信息改为图标 + 数字的对齐排列 */
.overview-stats {
  display: flex;
  justify-content: center;
  gap: var(--space-4);
  margin-top: var(--space-3);
}

.overview-stat {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.overview-stat svg {
  color: var(--color-text-tertiary);
}
```

### 3.3 快捷操作栏（新增）

```html
<div class="quick-actions">
  <button class="quick-action-btn" id="btn-pause">
    <span data-icon="pause" data-size="16"></span>
    <span>暂停</span>
  </button>
  <button class="quick-action-btn" id="btn-focus">
    <span data-icon="target" data-size="16"></span>
    <span>专注</span>
  </button>
  <button class="quick-action-btn ai-feature" id="btn-ai-insight">
    <span data-icon="sparkles" data-size="16"></span>
    <span>AI</span>
  </button>
</div>
```

```css
.quick-actions {
  display: flex;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.quick-action-btn {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: var(--space-2) var(--space-1);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-default);
}

.quick-action-btn:hover {
  background: var(--color-bg-hover);
  border-color: var(--color-border-default);
  color: var(--color-text-primary);
  transform: translateY(-1px);
}

.quick-action-btn.active {
  background: var(--color-brand-subtle);
  border-color: transparent;
  color: var(--color-brand);
}
```

### 3.4 Popup 尺寸自适应

```css
body {
  /* 从固定 360px 改为范围自适应 */
  width: clamp(340px, calc(100vw - 16px), 400px);
  max-height: 520px;
}

/* 高 DPI 屏幕放大 */
@media (-webkit-min-device-pixel-ratio: 2) and (min-width: 380px) {
  body {
    width: 380px;
  }
}
```

### 3.5 空状态优化

**现状**: 空状态在最底部，可能被其他内容遮挡。

**优化**: 空状态独立为全屏替换，不与其他内容并存。

```css
.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--space-6) var(--space-4);
  text-align: center;
}

/* 增加动画引导 */
.empty-icon {
  animation: float 3s var(--ease-smooth) infinite;
}

@keyframes float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-6px); }
}
```

---

## 4. Dashboard 重设计方案

### 4.1 侧边栏优化

**现状**: 固定 220px，无折叠，导航项缺少分组图标。

**优化方案**:

```css
.sidebar {
  width: 220px;
  transition: width var(--duration-normal) var(--ease-default);
}

/* 折叠态 */
.sidebar.collapsed {
  width: 56px;
}

.sidebar.collapsed .nav-item span:not(.nav-icon),
.sidebar.collapsed .brand-text,
.sidebar.collapsed .nav-group-label {
  opacity: 0;
  width: 0;
  overflow: hidden;
  white-space: nowrap;
  transition: opacity var(--duration-fast);
}

/* 导航项激活态优化 */
.nav-item.active {
  background: var(--color-brand-subtle);
  color: var(--color-brand);
  font-weight: var(--font-medium);
  position: relative;
}

/* 左侧指示条 */
.nav-item.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 60%;
  background: var(--color-brand);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
}
```

### 4.2 统计卡片重设计

**现状**: 数字 `font-weight: 300`，视觉重量不足；4 列等宽排列。

**优化方案**:

```css
.stat-card {
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  padding: var(--space-5) var(--space-4);
  transition: all var(--duration-fast) var(--ease-default);
  position: relative;
  overflow: hidden;
}

/* hover 微交互 */
.stat-card:hover {
  border-color: var(--color-border-default);
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}

/* 数字增强 */
.stat-value {
  font-size: 28px;
  font-weight: 600;           /* 从 300 改为 600 */
  color: var(--color-text-primary);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.5px;
  line-height: 1.1;
  margin-bottom: var(--space-1);
}

/* 可选：主指标高亮 */
.stat-card.featured .stat-value {
  background: linear-gradient(135deg, 
    var(--color-text-primary) 0%, 
    var(--color-brand-light) 100%
  );
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

/* 响应式：窄屏 2 列 */
@media (max-width: 900px) {
  .stats-cards {
    grid-template-columns: repeat(2, 1fr);
  }
}
```

### 4.3 图表卡片层级优化

**现状**: 图表标题 14px 与统计标签 12px 差异不明显。

**优化方案**:

```css
.chart-card {
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  padding: var(--space-6);
  margin-bottom: var(--space-5);
}

.chart-card h3 {
  font-size: var(--text-md);     /* 从 14px 提升到 16px */
  font-weight: var(--font-semibold;
  color: var(--color-text-primary);
  margin-bottom: var(--space-4);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

/* 图表标题前增加 accent 竖线 */
.chart-card h3::before {
  content: '';
  width: 3px;
  height: 16px;
  background: var(--color-brand);
  border-radius: var(--radius-sm);
}
```

### 4.4 域名列表行优化

**现状**: hover 仅背景变化，右侧 `::after { content: '›' }` 方式脆弱。

**优化方案**:

```css
.domain-row {
  cursor: pointer;
  position: relative;
  border-left: 3px solid transparent;
  transition: all var(--duration-fast) var(--ease-default);
}

/* hover 时左侧 accent bar 滑入 */
.domain-row:hover {
  background: var(--color-brand-subtle);
  border-left-color: var(--color-brand);
  padding-left: 18px;   /* 配合 border-left 推移内容 */
}

/* 用 SVG 图标替代 ::after content */
.domain-row .row-arrow {
  opacity: 0;
  transform: translateX(-4px);
  transition: all var(--duration-fast) var(--ease-default);
  color: var(--color-brand);
}

.domain-row:hover .row-arrow {
  opacity: 1;
  transform: translateX(0);
}
```

### 4.5 AI 配置表单渐进式披露

**现状**: 7 个字段一次性展示，对非技术用户过于 intimidating。

**优化方案**:

```
Step 1: 选择提供商（卡片式选择器，非下拉框）
  → 选中后展开 Step 2

Step 2: 输入 API Key（单字段，附"获取方式"链接）
  → 输入后自动获取模型列表，展开 Step 3

Step 3: 选择模型（仅在有多个模型时展示）
  → 选择后展开"高级设置"折叠区

Step 4（折叠）: Base URL 自定义、测试连接
```

```css
/* 卡片式提供商选择器 */
.provider-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--space-2);
}

.provider-card {
  padding: var(--space-3);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-md);
  cursor: pointer;
  text-align: center;
  transition: all var(--duration-fast) var(--ease-default);
}

.provider-card.selected {
  border-color: var(--color-brand);
  background: var(--color-brand-subtle);
}

/* 渐进式展开 */
.ai-config-step {
  max-height: 0;
  overflow: hidden;
  transition: max-height var(--duration-slow) var(--ease-out);
}

.ai-config-step.visible {
  max-height: 500px;
}
```

### 4.6 Dashboard 响应式断点

```css
/* 平板：768px - 1024px */
@media (max-width: 1024px) {
  .sidebar { width: 180px; }
  .main-content { padding: var(--space-4) var(--space-5); }
  .stats-cards { grid-template-columns: repeat(2, 1fr); }
}

/* 大手机/小平板：480px - 768px */
@media (max-width: 768px) {
  .dashboard-layout { flex-direction: column; }
  .sidebar { 
    width: 100%; 
    height: auto;
    flex-direction: row;
    overflow-x: auto;
  }
  .sidebar-nav { flex-direction: row; }
  .stats-cards { grid-template-columns: repeat(2, 1fr); }
  .week-charts-row { flex-direction: column; }
}

/* 手机：< 480px */
@media (max-width: 480px) {
  .main-content { padding: var(--space-3); }
  .stats-cards { grid-template-columns: 1fr; }
  .view-header { flex-direction: column; align-items: flex-start; gap: var(--space-2); }
  .time-tabs { width: 100%; overflow-x: auto; }
}
```

---

## 5. 组件库优化清单

### 5.1 需要修复的组件

| 组件 | 问题 | 修复方案 | 优先级 |
|------|------|---------|--------|
| `.btn-primary` (dashboard) | 使用 `--theme-color` 而非 `--color-brand` | 统一变量 | P0 |
| `.btn-secondary` (dashboard) | hover 无变化 | 添加 hover 背景 | P1 |
| `.btn-danger` (dashboard) | 硬编码 rgba | 改用 token 变量 | P1 |
| `.btn-icon` (dashboard) | 与 components.css 定义冲突 | 删除 dashboard 中的覆盖 | P1 |
| `.snippet-text::before` | 使用 emoji `💬` 作为装饰 | 改为 SVG 图标 | P2 |
| `.domain-row::after` | `content: '›'` 方式脆弱 | 改为 HTML 内嵌 SVG | P2 |
| `.cat-tag` | border-radius 4px 与 tag 系统 6px 不一致 | 统一为 `--radius-sm` | P2 |

### 5.2 需要新增的组件

| 组件 | 用途 | 规格 |
|------|------|------|
| `.stat-card-featured` | 主指标高亮卡 | 渐变数字 + brand-subtle 背景 |
| `.quick-action-btn` | Popup 快捷操作按钮 | 垂直排列，icon + text |
| `.provider-card` | AI 配置提供商选择 | 3 列网格，选中态高亮 |
| `.skeleton-chart` | 图表加载骨架 | 模拟图表形状的 skeleton |
| `.count-up` | 数字滚动动画 | JS 驱动的数字递增 |
| `.empty-state-full` | 全屏空状态 | 居中布局 + 动画引导 |

---

## 6. 无障碍设计规范

### 6.1 颜色对比度

| 元素 | 现状对比度 | WCAG AA 要求 | 修复 |
|------|-----------|-------------|------|
| `--color-text-tertiary` (dark) | rgba(255,255,255,0.42) ≈ 3.2:1 | 4.5:1 (正常文本) | 提升至 0.55 → ≈ 4.6:1 |
| `--color-text-disabled` (dark) | rgba(255,255,255,0.24) ≈ 1.8:1 | 3:1 (大文本/图标) | 提升至 0.35 → ≈ 2.5:1 (仅用于装饰) |
| stat-label hover tooltip | 依赖 `::after` 伪元素 | 需可键盘聚焦 | 改为 `<button>` + `aria-describedby` |

### 6.2 键盘导航

```css
/* 确保所有可交互元素有可见焦点 */
*:focus-visible {
  outline: 2px solid var(--color-brand);
  outline-offset: 2px;
  border-radius: inherit;
}

/* 模态弹窗焦点陷阱 */
.modal-overlay {
  /* JS 需实现 focus trap */
}

/* 跳过导航链接（新增） */
.skip-link {
  position: absolute;
  top: -40px;
  left: 0;
  background: var(--color-brand);
  color: var(--color-brand-on);
  padding: var(--space-2) var(--space-4);
  z-index: 9999;
  transition: top var(--duration-fast);
}

.skip-link:focus {
  top: 0;
}
```

### 6.3 触摸目标

```css
/* 确保移动端触摸目标 ≥ 44px */
@media (max-width: 768px) {
  .nav-item { min-height: 44px; }
  .btn { min-height: 44px; }
  .quick-action-btn { min-height: 44px; }
  .cal-day { min-width: 44px; min-height: 44px; }
}
```

---

## 7. 实施优先级与路线图

### Phase 1 — 基础修复（1 周）

| 任务 | 影响 | 工作量 |
|------|------|--------|
| 统一 `--color-brand` / `--theme-color` 双轨制 | 全局一致性 | 0.5d |
| 补全 `--color-bg-inactive` 等缺失变量 | 消除透明背景 bug | 0.5d |
| 删除 dashboard.css 中对组件的重复定义 | 代码质量 + 一致性 | 1d |
| 修复 `.btn-secondary` hover 无变化 | 交互反馈 | 0.5d |
| 浅色主题背景层次区分 | 视觉层次 | 0.5d |
| stat-value `font-weight` 从 300 改为 600 | 数据可读性 | 0.5d |

### Phase 2 — 体验提升（1-2 周）

| 任务 | 影响 | 工作量 |
|------|------|--------|
| Popup 快捷操作栏 | 操作效率 | 1d |
| Popup 尺寸自适应 | 多设备适配 | 0.5d |
| 统计卡片 hover 微交互 | 交互反馈 | 0.5d |
| 域名列表行 hover accent bar | 交互反馈 | 0.5d |
| Dashboard 响应式断点 | 平板/手机可用 | 2d |
| 侧边栏折叠 | 空间利用 | 1d |
| 图表骨架屏 | 加载体验 | 1d |
| 数字滚动动画 | 数据感知 | 0.5d |

### Phase 3 — 精致打磨（2-3 周）

| 任务 | 影响 | 工作量 |
|------|------|--------|
| AI 配置渐进式披露 | 降低认知负荷 | 2d |
| 颜色对比度 WCAG 修复 | 无障碍合规 | 1d |
| 键盘焦点陷阱 | 无障碍 | 1d |
| 触摸目标 44px 最小值 | 移动端可用性 | 0.5d |
| emoji → SVG 图标替换 | 视觉专业度 | 0.5d |
| 空状态全屏化 + 动画 | 新用户引导 | 1d |
| 主题切换过渡动画 | 视觉流畅度 | 0.5d |

---

## 附录：设计令牌快速参考

### 颜色令牌速查

| 令牌 | 深色值 | 浅色值 | 用途 |
|------|--------|--------|------|
| `--color-bg-base` | #0a0f1e | #f1f5f9 | 页面背景 |
| `--color-bg-surface` | #0f1729 | #ffffff | 卡片表面 |
| `--color-bg-elevated` | #1a2742 | #ffffff | 弹出层 |
| `--color-bg-hover` | #1e2d4a | #f8fafc | hover 态 |
| `--color-brand` | #3b82f6 | #2563eb | 品牌主色 |
| `--color-text-primary` | rgba(255,255,255,0.95) | #0f172a | 主要文字 |
| `--color-text-secondary` | rgba(255,255,255,0.62) | #475569 | 次要文字 |
| `--color-text-tertiary` | rgba(255,255,255,0.55) | #64748b | 辅助文字（修复后）|

### 字号梯度速查

| 令牌 | 值 | 用途 |
|------|-----|------|
| `--text-xs` | 11px | 标签、提示 |
| `--text-sm` | 12px | 次要信息 |
| `--text-sm-md` | 13px | 表格、列表 |
| `--text-base` | 14px | 正文 |
| `--text-md` | 16px | 小标题 |
| `--text-lg` | 20px | 区块标题 |
| `--text-xl` | 28px | 页面标题 |
| `--text-2xl` | 40px | 核心数据 |

---

*文档结束 — 可直接用于设计评审和开发拆票*
