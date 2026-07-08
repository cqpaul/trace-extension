/**
 * Trace Extension - 页面价值评分模块 (lib/scoring.js)
 *
 * 算法：PVS = 100 × [ α×T + β×D + γ×(T×D) ]
 *   T = 时间评分（对 visibleDuration 做对数归一化，5 分钟满分，边际递减）
 *   D = 深度评分（对 maxScrollDepth 做 0.8 次幂归一化，中段小幅加权）
 *   交互项 T×D 在两者同时高时给予额外奖励，任一为 0 则归零
 *
 * 适用场景：background.js（importScripts）与 dashboard.js（<script>）共用
 */

const TraceScoring = (function () {
  'use strict';

  // ==================== 常量 ====================
  /** 参考满分时长（秒），5 分钟可见时长即可获得满分 T */
  const T_REF_SECONDS = 300;
  /** 深度评分幂指数，<1 对中段滚动深度小幅加权 */
  const DEPTH_EXPONENT = 0.8;
  /** 过滤阈值：低于此时长的会话不参与排名（毫秒） */
  const MIN_RANK_DURATION_MS = 10000;
  /** 单会话有效时长上限：60 分钟，与 background.js SESSION_CAP_MS 一致 */
  const SESSION_CAP_MS = 60 * 60 * 1000;
  /** 异常会话阈值：超过 12 小时视为僵尸/挂机，与 background.js MAX_SESSION_DURATION_MS 一致 */
  const MAX_SESSION_DURATION_MS = 12 * 3600 * 1000;

  /** 页面类型 -> 权重映射 */
  const PAGE_TYPE_WEIGHTS = {
    article: { alpha: 0.3, beta: 0.3, gamma: 0.4 },   // 默认：交互项最重要
    video:   { alpha: 0.7, beta: 0.1, gamma: 0.2 },   // 视频页天然低滚动，以时间为主
    search:  { alpha: 0.4, beta: 0.4, gamma: 0.2 },   // 搜索页停留短深度浅属正常
    gallery: { alpha: 0.4, beta: 0.3, gamma: 0.3 },   // 图集有一定滚动但时间也重要
  };
  const DEFAULT_WEIGHTS = { alpha: 0.3, beta: 0.3, gamma: 0.4 };

  // ==================== 核心函数 ====================

  /**
   * 根据页面类型获取权重
   */
  function getWeights(pageType) {
    return PAGE_TYPE_WEIGHTS[pageType] || DEFAULT_WEIGHTS;
  }

  /**
   * 时间评分 T：对 visibleDuration 做对数归一化 → [0, 1]
   * - 首选 visibleDuration；若为 0 则回退至 duration × 0.3
   * - 对数函数实现边际递减：5 分钟满分，超过不再加分
   */
  function calculateTimeScore(visibleDuration, duration) {
    const vd = visibleDuration || 0;
    const dur = duration || 0;
    const effectiveTime = Math.max(vd, dur * 0.3); // ms
    if (effectiveTime <= 0) return 0;
    const seconds = effectiveTime / 1000;
    const t = Math.log(1 + seconds) / Math.log(1 + T_REF_SECONDS);
    return Math.min(t, 1);
  }

  /**
   * 深度评分 D：对 maxScrollDepth 做 0.8 次幂归一化 → [0, 1]
   * - 输入 0-100 百分比，输出 [0, 1]
   * - 0.8 次幂使 25%→0.33、50%→0.57，中段阅读获得更合理评分
   */
  function calculateDepthScore(maxScrollDepth) {
    const depth = Math.max(0, Math.min(100, maxScrollDepth || 0)) / 100;
    if (depth <= 0) return 0;
    return Math.pow(depth, DEPTH_EXPONENT);
  }

  /**
   * 页面价值评分 PVS → { pvs, timeScore, depthScore, breakdown }
   *
   * @param {number} visibleDuration - 页面可见时长（ms）
   * @param {number} duration       - 总停留时长（ms）
   * @param {number} maxScrollDepth - 最大滚动深度（%，0-100）
   * @param {string} pageType       - 页面类型（article/video/search/gallery）
   * @returns {{pvs:number, timeScore:number, depthScore:number, breakdown:{time:number,depth:number,interaction:number}}}
   */
  function calculatePVS(visibleDuration, duration, maxScrollDepth, pageType) {
    const w = getWeights(pageType);
    const T = calculateTimeScore(visibleDuration, duration);
    const D = calculateDepthScore(maxScrollDepth);
    const raw = 100 * (w.alpha * T + w.beta * D + w.gamma * T * D);
    return {
      pvs: Math.round(raw * 10) / 10,
      timeScore: Math.round(T * 100) / 100,
      depthScore: Math.round(D * 100) / 100,
      breakdown: {
        time: Math.round(w.alpha * T * 1000) / 10,
        depth: Math.round(w.beta * D * 1000) / 10,
        interaction: Math.round(w.gamma * T * D * 1000) / 10
      }
    };
  }

  // ==================== 工具函数 ====================

  /**
   * URL 规范化：去除 hash 片段，保留 query 参数
   * 用于聚合同一页面的多次访问
   */
  function normalizeUrl(url) {
    if (!url) return '';
    try {
      const u = new URL(url);
      u.hash = '';
      return u.toString();
    } catch {
      return url;
    }
  }

  /**
   * 根据PVS获取评分等级
   * @returns {{label:string, cls:string}}
   */
  function getScoreTier(pvs) {
    if (pvs >= 80) return { label: '深读', cls: 'tier-deep' };
    if (pvs >= 60) return { label: '认真', cls: 'tier-serious' };
    if (pvs >= 40) return { label: '一般', cls: 'tier-normal' };
    return { label: '浅览', cls: 'tier-shallow' };
  }

  /**
   * 从 sessions 数组聚合页面数据并计算 PVS
   * - 过滤 duration < 10s 的会话
   * - 按规范化 URL 聚合
   * - 计算 PVS
   * - 按评分降序排列
   *
   * @param {Array} sessions - session 对象数组
   * @returns {Array} 页面排名数组（按 PVS 降序）
   */
  function aggregateAndScore(sessions) {
    if (!sessions || !sessions.length) return [];

    const pageMap = {};

    for (const s of sessions) {
      if (!s.url) continue;
      if ((s.duration || 0) < MIN_RANK_DURATION_MS) continue;
      // 与 dailyStats 口径对齐：过滤异常超长会话
      if ((s.duration || 0) > MAX_SESSION_DURATION_MS) continue;

      const nurl = normalizeUrl(s.url);
      if (!pageMap[nurl]) {
        pageMap[nurl] = {
          url: s.url,
          normalizedUrl: nurl,
          title: s.title || s.url,
          domain: s.domain || '',
          favicon: s.favicon || '',
          category: s.category || '其他',
          pageType: s.pageType || '',
          contentLength: s.contentLength || 0,
          totalDuration: 0,
          totalVisibleDuration: 0,
          maxScrollDepth: 0,
          visitCount: 0,
          firstVisit: s.startTime || 0,
          lastVisit: s.startTime || 0,
          sessions: []
        };
      }

      const p = pageMap[nurl];
      // 与 dailyStats 口径对齐：单会话有效时长上限 60min
      const effDur = Math.min(s.duration || 0, SESSION_CAP_MS);
      p.totalDuration += effDur;
      p.totalVisibleDuration += Math.min(s.visibleDuration || 0, SESSION_CAP_MS);
      p.maxScrollDepth = Math.max(p.maxScrollDepth, s.maxScrollDepth || 0);
      p.visitCount++;
      p.firstVisit = Math.min(p.firstVisit, s.startTime || 0);
      p.lastVisit = Math.max(p.lastVisit, s.startTime || 0);
      // 保留最后一次会话的 favicon/title（可能更新）
      if (s.favicon) p.favicon = s.favicon;
      if (s.title) p.title = s.title;
      p.sessions.push(s);
    }

    // 计算评分
    const pages = Object.values(pageMap).map(p => {
      const score = calculatePVS(
        p.totalVisibleDuration,
        p.totalDuration,
        p.maxScrollDepth,
        p.pageType
      );
      return { ...p, ...score };
    });

    // 按 PVS 降序
    pages.sort((a, b) => b.pvs - a.pvs);
    return pages;
  }

  // ==================== 导出 ====================
  return {
    calculatePVS,
    calculateTimeScore,
    calculateDepthScore,
    normalizeUrl,
    getScoreTier,
    getWeights,
    aggregateAndScore,
    T_REF_SECONDS,
    DEPTH_EXPONENT,
    MIN_RANK_DURATION_MS
  };
})();

// 暴露到全局，兼容 Service Worker (importScripts) 和页面 (<script>)
if (typeof self !== 'undefined') self.TraceScoring = TraceScoring;
if (typeof window !== 'undefined') window.TraceScoring = TraceScoring;
