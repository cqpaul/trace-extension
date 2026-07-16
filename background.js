/**
 * Trace Extension - Service Worker (background.js)
 * 核心职责：标签页切换监听、停留时长计算、AFK检测、数据持久化
 */

// ==================== 常量配置 ====================
const DB_NAME = 'traceDB';
const DB_VERSION = 2;
const MIN_RECORD_DURATION = 5000;      // 最小记录单元：5秒
const AFK_THRESHOLD_SECONDS = 180;     // AFK阈值：3分钟
const AFK_CHECK_INTERVAL_MINUTES = 1;  // AFK检测间隔：1分钟
const MAX_SESSION_DURATION_MS = 12 * 3600 * 1000; // 最大单会话时长：12小时（防止Service Worker休眠导致的僵尸会话）
const SESSION_CAP_MS = 60 * 60 * 1000; // 单会话有效时长上限：60分钟，剔除睡眠/僵尸期间虚增时长

/** 规范化 URL（去除 hash），与 scoring.js 保持一致 */
function normalizePageUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    u.hash = '';
    return u.toString();
  } catch {
    return url;
  }
}

// ==================== IndexedDB 初始化 ====================
function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('sessions')) {
        const store = db.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('domain', 'domain', { unique: false });
        store.createIndex('startTime', 'startTime', { unique: false });
      }
      if (!db.objectStoreNames.contains('dailyStats')) {
        db.createObjectStore('dailyStats', { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('snippets')) {
        const snippetStore = db.createObjectStore('snippets', { keyPath: 'id', autoIncrement: true });
        snippetStore.createIndex('date', 'date', { unique: false });
        snippetStore.createIndex('domain', 'domain', { unique: false });
        snippetStore.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };
  });
}

// ==================== 工具函数 ====================
function getDomain(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function getDateString(timestamp) {
  // 使用本地时区构造 YYYY-MM-DD，避免 UTC 导致凌晨浏览被记到前一天
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeCategory(cat) {
  if (!cat) return '其他';
  cat = String(cat).trim();
  if (!cat || cat === '其它') return '其他';
  return cat;
}

// 将会话时长按小时切分，跨小时会话分配到各小时，确保每小时 ≤ 60 分钟
function splitDurationByHour(startTime, duration) {
  const result = {};
  const start = new Date(startTime).getTime();
  const dayStart = new Date(new Date(startTime).setHours(0, 0, 0, 0)).getTime();
  const dayEnd = dayStart + 86400000;
  let t = start;
  let remaining = duration;
  while (remaining > 0 && t < dayEnd) {
    const hour = new Date(t).getHours();
    const nextHour = new Date(t).setMinutes(0, 0, 0) + 3600000;
    const segEnd = Math.min(t + remaining, nextHour, dayEnd);
    const seg = segEnd - t;
    if (seg > 0) result[hour] = (result[hour] || 0) + seg;
    remaining -= seg;
    t = segEnd;
  }
  return result;
}

// ==================== 今日统计数据缓存 ====================
let todayStatsCache = null;
let todayStatsCacheTime = 0;
const CACHE_TTL_MS = 60000; // 缓存有效期60秒

function isCacheValid() {
  if (!todayStatsCache) return false;
  return (Date.now() - todayStatsCacheTime) < CACHE_TTL_MS;
}

async function getUncategorizedDomains() {
  const db = await initDB();
  const sessions = await new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readonly');
    const store = tx.objectStore('sessions');
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  // 按域名聚合，取最后一次访问的分类（与 getAllDomainAggregates 保持一致）
  const domainCategoryMap = {};
  for (const session of sessions) {
    const domain = session.domain;
    if (!domain) continue;
    if (!domainCategoryMap[domain] || session.startTime > domainCategoryMap[domain].lastTime) {
      domainCategoryMap[domain] = {
        category: normalizeCategory(session.category),
        lastTime: session.startTime || 0
      };
    }
  }

  const uncategorizedDomains = new Set();
  for (const [domain, info] of Object.entries(domainCategoryMap)) {
    if (info.category === '其他') {
      uncategorizedDomains.add(domain);
    }
  }

  return Array.from(uncategorizedDomains);
}

async function getTodayStatsFromCacheOrDB() {
  const today = getDateString(Date.now());
  if (todayStatsCache && todayStatsCache.date === today && isCacheValid()) {
    return todayStatsCache;
  }
  const db = await initDB();
  const stats = await new Promise((resolve, reject) => {
    const tx = db.transaction('dailyStats', 'readonly');
    const store = tx.objectStore('dailyStats');
    const req = store.get(today);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
  todayStatsCache = stats;
  todayStatsCacheTime = Date.now();
  return stats;
}

function invalidateTodayStatsCache() {
  todayStatsCache = null;
  todayStatsCacheTime = 0;
}

function updateTodayStatsCache(stats) {
  todayStatsCache = stats;
  todayStatsCacheTime = Date.now();
}

// ==================== 分类规则 ====================
let CATEGORY_RULES = null;
let categoryRulesLoaded = false; // 内存合并结果是否已就绪，避免每次 getCategoryRules 都 fetch+merge

const CUSTOM_RULES_KEY = 'customCategoryRules';

// 合并 base 与 custom 分类：custom 顺序优先（支持拖拽排序持久化），
// custom 中存在的分类整体覆盖 base（保持原 override 语义），base 独有的分类按 base 顺序追加。
// deleted 为用户已删除的分类名列表：其中的分类即使存在于 base 也不会被重新加回，
// 从而允许删除 base 内置分类（如「社交」「购物」）。
function mergeCategories(base, custom, deleted) {
  const delSet = new Set(deleted || []);
  const merged = {};
  for (const k of Object.keys(custom || {})) {
    if (delSet.has(k)) continue; // 已删除，跳过 stale 残留
    merged[k] = custom[k] || { domains: [] };
  }
  for (const k of Object.keys(base || {})) {
    if (k in merged || delSet.has(k)) continue; // 已存在或已删除
    merged[k] = base[k];
  }
  return merged;
}

async function loadCategoryRules() {
  try {
    const url = chrome.runtime.getURL('data/category-rules.json');
    const resp = await fetch(url);
    const baseRules = await resp.json();
    const customRules = await loadCustomCategoryRules();
    CATEGORY_RULES = {
      categories: mergeCategories(baseRules.categories, customRules.categories, customRules.deletedCategories),
      searchEngines: { ...baseRules.searchEngines, ...customRules.searchEngines },
      deletedCategories: Array.isArray(customRules.deletedCategories) ? customRules.deletedCategories : []
    };
    categoryRulesLoaded = true;
    console.log('[Trace] Category rules loaded');
  } catch (err) {
    console.error('[Trace] Failed to load category rules:', err);
    CATEGORY_RULES = { categories: {}, searchEngines: {}, deletedCategories: [] };
    categoryRulesLoaded = true;
  }
}

async function loadCustomCategoryRules() {
  try {
    const db = await initDB();
    const result = await new Promise((resolve, reject) => {
      const tx = db.transaction('settings', 'readonly');
      const store = tx.objectStore('settings');
      const req = store.get(CUSTOM_RULES_KEY);
      req.onsuccess = () => resolve(req.result ? req.result.value : { categories: {}, searchEngines: {} });
      req.onerror = () => reject(req.error);
    });
    const rules = result || { categories: {}, searchEngines: {} };
    // 确保系统默认分类始终存在
    const DEFAULT_CATS = ['工作', '其他'];
    for (const cat of DEFAULT_CATS) {
      if (!rules.categories[cat]) {
        rules.categories[cat] = { domains: [] };
      }
    }
    if (!Array.isArray(rules.deletedCategories)) rules.deletedCategories = [];
    return rules;
  } catch (err) {
    console.error('[Trace] Failed to load custom category rules:', err);
    return { categories: {}, searchEngines: {} };
  }
}

async function saveCustomCategoryRules(rules) {
  try {
    // 保存前强制补全系统默认分类，防止被误删
    const DEFAULT_CATS = ['工作', '其他'];
    for (const cat of DEFAULT_CATS) {
      if (!rules.categories[cat]) {
        rules.categories[cat] = { domains: [] };
      }
    }
    // 兜底分类永远不可删除：从墓碑列表中剔除
    if (Array.isArray(rules.deletedCategories)) {
      rules.deletedCategories = rules.deletedCategories.filter(c => !DEFAULT_CATS.includes(c));
    } else {
      rules.deletedCategories = [];
    }
    const db = await initDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('settings', 'readwrite');
      const store = tx.objectStore('settings');
      store.put({ key: CUSTOM_RULES_KEY, value: rules });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    // 重新加载规则以更新内存中的 CATEGORY_RULES
    await loadCategoryRules();
    // 重新分类已有 sessions
    await reclassifyAllSessions();
    return true;
  } catch (err) {
    console.error('[Trace] Failed to save custom category rules:', err);
    return false;
  }
}

async function resetCategoryRules() {
  try {
    const db = await initDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('settings', 'readwrite');
      const store = tx.objectStore('settings');
      store.delete(CUSTOM_RULES_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    await loadCategoryRules();
    // 重新分类已有 sessions
    await reclassifyAllSessions();
    return true;
  } catch (err) {
    console.error('[Trace] Failed to reset category rules:', err);
    return false;
  }
}

/**
 * 重新分类最近7天的 sessions（规则变更后同步历史数据）
 */
// 分类规则变更后，重算所有会话的 category，使概览/域名管理/知识图谱等各页保持一致。
// 旧实现只重算近 7 天，导致 7 天前的会话（及由它推导出的域名分类）在改派后仍显示旧分类。
async function reclassifyAllSessions() {
  const db = await initDB();

  const allSessions = await new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readonly');
    const store = tx.objectStore('sessions');
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  const affectedDates = new Set();
  const toUpdate = [];

  for (const session of allSessions) {
    if (!session.domain) continue;
    const newCategory = classify(session.domain) || '其他';
    if (newCategory !== session.category) {
      session.category = newCategory;
      toUpdate.push(session);
      const d = session.date || (session.startTime ? getDateString(new Date(session.startTime)) : getDateString(Date.now()));
      affectedDates.add(d);
    }
  }

  if (toUpdate.length > 0) {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('sessions', 'readwrite');
      const store = tx.objectStore('sessions');
      for (const session of toUpdate) {
        store.put(session);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // 重新计算受影响的 dailyStats
  for (const date of affectedDates) {
    try {
      await recalculateDailyStats(date);
    } catch (e) {
      console.error('[Trace] recalculateDailyStats failed:', e);
    }
  }

  if (toUpdate.length > 0) {
    invalidateTodayStatsCache();
    await updateBadge();
  }

  console.log('[Trace] Reclassified', toUpdate.length, 'sessions across', affectedDates.size, 'dates');
}

function classify(domain) {
  if (!CATEGORY_RULES || !CATEGORY_RULES.categories) return '其他';

  // 域名精确匹配
  for (const [catName, rule] of Object.entries(CATEGORY_RULES.categories)) {
    if (rule.domains && rule.domains.some(d => domain === d || domain.endsWith('.' + d))) {
      return catName;
    }
  }

  return '其他';
}

function isInternalUrl(url) {
  return !url || url.startsWith('chrome://') || url.startsWith('edge://') || url.startsWith('file://') || url.startsWith('about:');
}

// ==================== Badge 更新 ====================
async function updateBadge() {
  try {
    // 检查是否显示 Badge
    const showBadge = await new Promise(resolve => {
      chrome.storage.local.get(['showBadge'], r => resolve(r.showBadge !== false));
    });
    if (!showBadge) {
      chrome.action.setBadgeText({ text: '' });
      return;
    }

    const stats = await getTodayStatsFromCacheOrDB();

    if (stats && stats.totalDuration > 0) {
      const hours = Math.floor(stats.totalDuration / 3600000);
      const mins = Math.floor((stats.totalDuration % 3600000) / 60000);
      let badgeText;
      if (hours > 0) {
        badgeText = `${hours}h`;
      } else {
        badgeText = `${mins}m`;
      }
      const themeColor = await new Promise(resolve => {
        chrome.storage.local.get(['themeColor'], r => resolve(r.themeColor || '#FFE600'));
      });
      chrome.action.setBadgeText({ text: badgeText });
      chrome.action.setBadgeBackgroundColor({ color: themeColor });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  } catch (err) {
    console.error('[Trace] updateBadge error:', err);
  }
}

// ==================== 会话管理 ====================

/**
 * 获取域名最近一次 session 的分类
 */
async function getLastCategory(domain) {
  const db = await initDB();
  return new Promise((resolve) => {
    const tx = db.transaction('sessions', 'readonly');
    const store = tx.objectStore('sessions');
    const index = store.index('domain');
    const req = index.getAll(domain);
    req.onsuccess = () => {
      const sessions = req.result || [];
      if (sessions.length === 0) return resolve(null);
      sessions.sort((a, b) => b.startTime - a.startTime);
      resolve(sessions[0].category);
    };
    req.onerror = () => resolve(null);
  });
}

/**
 * 结束当前会话，保存到数据库
 */
async function endCurrentSession(reason, effectiveEndOverride = null) {
  const { currentSession } = await chrome.storage.session.get('currentSession');
  if (!currentSession) return;

  const endTime = Date.now();
  // 有效结束点：
  // - override 优先（如睡眠唤醒后用睡眠前最后活跃时间，剔除休眠期间）
  // - AFK 触发：endTime - AFK_THRESHOLD 近似还原最后一次有输入时刻
  // - 其余：endTime
  let effectiveEnd;
  if (effectiveEndOverride != null) {
    effectiveEnd = Math.max(currentSession.startTime, effectiveEndOverride);
  } else if (reason === 'afk') {
    effectiveEnd = Math.max(currentSession.startTime, endTime - AFK_THRESHOLD_SECONDS * 1000);
  } else {
    effectiveEnd = endTime;
  }
  const duration = effectiveEnd - currentSession.startTime;

  // 立即移除 currentSession，防止 Service Worker 终止后重复计算
  await chrome.storage.session.remove('currentSession');

  // 过滤异常超长的会话（Service Worker 休眠期间产生的僵尸会话）
  if (duration > MAX_SESSION_DURATION_MS) {
    console.log(`[Trace] Session dropped (${reason}): ${currentSession.domain}, duration too long (${Math.round(duration / 3600000)}h)`);
    if (currentSession.id != null) {
      await deleteSession(currentSession.id);
    }
    return;
  }

  if (duration >= MIN_RECORD_DURATION) {
    // 主动向 content script 拉取最新阅读深度（比 beforeunload 推送更可靠）
    try {
      if (currentSession.tabId) {
        const metrics = await chrome.tabs.sendMessage(currentSession.tabId, { type: 'getReadingMetrics' }, { frameId: 0 }).catch(() => null);
        if (metrics) {
          currentSession.scrollDepth = metrics.scrollDepth ?? currentSession.scrollDepth ?? 0;
          currentSession.maxScrollDepth = metrics.maxScrollDepth ?? currentSession.maxScrollDepth ?? 0;
          currentSession.visibleDuration = metrics.visibleDuration ?? currentSession.visibleDuration ?? 0;
          currentSession.contentLength = metrics.contentLength ?? currentSession.contentLength ?? 0;
        }
      }
    } catch (e) {
      // content script 可能未注入或已卸载，使用已有数据
    }

    const readingFields = {
      scrollDepth: currentSession.scrollDepth ?? 0,
      maxScrollDepth: currentSession.maxScrollDepth ?? 0,
      visibleDuration: currentSession.visibleDuration ?? 0,
      contentLength: currentSession.contentLength ?? 0
    };

    if (currentSession.id != null) {
      // 读取 session 最新 category（enrichSession / 用户修改可能已更新）
      const db = await initDB();
      const latestSession = await new Promise((resolve, reject) => {
        const tx = db.transaction('sessions', 'readonly');
        const store = tx.objectStore('sessions');
        const req = store.get(currentSession.id);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const category = latestSession?.category || currentSession.category;

      await updateSession(currentSession.id, { endTime: effectiveEnd, duration, category, ...readingFields });
      await updateDailyStats({ ...currentSession, endTime: effectiveEnd, duration, category, ...readingFields });
    } else {
      const session = { ...currentSession, endTime: effectiveEnd, duration, ...readingFields };
      await saveSession(session);
      await updateDailyStats(session);
    }
    await updateBadge();
    console.log(`[Trace] Session saved (${reason}): ${currentSession.domain}, ${Math.round(duration / 1000)}s`);
  } else if (currentSession.id != null) {
    await deleteSession(currentSession.id);
    console.log(`[Trace] Session dropped (${reason}): ${currentSession.domain}, too short (${Math.round(duration / 1000)}s)`);
  }
}

/**
 * 开始新会话
 */
async function startSession(tabId, url, title, favicon) {
  // 检查追踪开关
  const trackingEnabled = await new Promise(resolve => {
    chrome.storage.local.get(['trackingEnabled'], r => resolve(r.trackingEnabled !== false));
  });
  if (!trackingEnabled) return;

  // 确保分类规则已加载到内存（SW 重启后可能为 null）
  await loadCategoryRules();

  // 先结束上一个会话
  await endCurrentSession('switch');

  // 过滤内部 URL
  if (isInternalUrl(url)) {
    return;
  }

  const now = Date.now();
  const lastCategory = await getLastCategory(getDomain(url));
  const session = {
    tabId,
    url,
    domain: getDomain(url),
    title: title || '',
    favicon: favicon || '',
    startTime: now,
    date: getDateString(now),
    duration: 0,
    summary: '',
    keywords: [],
    category: normalizeCategory(lastCategory) || classify(getDomain(url)) || '其他',
    scrollDepth: 0,
    maxScrollDepth: 0,
    visibleDuration: 0,
    contentLength: 0
  };

  try {
    const id = await saveSession(session);
    session.id = id;
    await chrome.storage.session.set({ currentSession: session, lastActiveTime: session.startTime });
    // 通知 content script 重置阅读深度指标（避免跨会话累积导致纯度超过100%）
    try {
      if (tabId) {
        chrome.tabs.sendMessage(tabId, { type: 'resetReadingMetrics' }, { frameId: 0 }).catch(() => {});
      }
    } catch (e) {
      // content script 可能尚未注入，忽略
    }
    console.log(`[Trace] Session started: ${session.domain} | ${session.title.slice(0, 40)}`);
  } catch (err) {
    console.error('[Trace] Failed to save session:', err);
  }
}

/**
 * 保存 session 到 IndexedDB
 */
async function saveSession(session) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readwrite');
    const store = tx.objectStore('sessions');
    const req = store.add(session);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function updateSession(id, updates) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readwrite');
    const store = tx.objectStore('sessions');
    const req = store.get(id);
    req.onsuccess = () => {
      const session = req.result;
      if (session) {
        Object.assign(session, updates);
        store.put(session);
      }
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

async function deleteSession(id) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readwrite');
    const store = tx.objectStore('sessions');
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function saveSnippet(snippet) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snippets', 'readwrite');
    const store = tx.objectStore('snippets');
    const req = store.add(snippet);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * 更新每日聚合统计
 */
async function updateDailyStats(session) {
  const db = await initDB();
  const date = session.date;

  return new Promise((resolve, reject) => {
    const tx = db.transaction('dailyStats', 'readwrite');
    const store = tx.objectStore('dailyStats');
    const getReq = store.get(date);

    getReq.onsuccess = () => {
      let stats = getReq.result || {
        date,
        totalDuration: 0,
        domainCount: 0,
        pageCount: 0,
        pageUrlMap: {},
        topDomains: [],
        categoryBreakdown: {},
        hourlyDistribution: new Array(24).fill(0)
      };
      // 兼容旧数据：无 pageUrlMap 字段时初始化
      if (!stats.pageUrlMap) stats.pageUrlMap = {};

      // 过滤异常超长会话（与 recalculateDailyStats 口径对齐）
      if (session.duration > MAX_SESSION_DURATION_MS) {
        store.put(stats);
        return;
      }
      // 单会话有效时长上限 60min，剔除睡眠/僵尸期间虚增时长
      const effDur = Math.min(session.duration, SESSION_CAP_MS);
      stats.totalDuration += effDur;

      // 按唯一规范化 URL 计数（与页面价值排行口径一致）
      const nurl = normalizePageUrl(session.url);
      if (nurl && !stats.pageUrlMap[nurl]) {
        stats.pageUrlMap[nurl] = true;
      }
      stats.pageCount = Object.keys(stats.pageUrlMap).length;

      // 更新域名统计
      const existing = stats.topDomains.find(d => d.domain === session.domain);
      if (existing) {
        existing.duration += effDur;
        existing.visits = (existing.visits || 0) + 1;
        existing.category = normalizeCategory(session.category) || existing.category;
      } else {
        stats.topDomains.push({
          domain: session.domain,
          duration: effDur,
          visits: 1,
          category: normalizeCategory(session.category)
        });
        stats.domainCount = stats.topDomains.length;
      }

      // 更新分类统计
      const cat = normalizeCategory(session.category);
      stats.categoryBreakdown[cat] = (stats.categoryBreakdown[cat] || 0) + effDur;

      // 更新小时分布（存秒数，按小时切分，每小时 ≤ 60 分钟）
      const byHour = splitDurationByHour(session.startTime, effDur);
      Object.entries(byHour).forEach(([h, sec]) => {
        stats.hourlyDistribution[+h] = (stats.hourlyDistribution[+h] || 0) + Math.round(sec / 1000);
      });

      // 按时长降序排列 topDomains
      stats.topDomains.sort((a, b) => b.duration - a.duration);
      // 保留 top 100（原为 20，提升至 100 以确保站点视图可见性）
      if (stats.topDomains.length > 100) {
        stats.topDomains = stats.topDomains.slice(0, 100);
      }

      store.put(stats);
      tx.oncomplete = () => {
        if (date === getDateString(Date.now())) {
          updateTodayStatsCache(stats);
        }
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };

    getReq.onerror = () => reject(getReq.error);
  });
}

/**
 * 重新计算指定日期的 dailyStats（用于分类变更后同步聚合数据）
 */
async function recalculateDailyStats(date) {
  const db = await initDB();

  const sessions = await new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readonly');
    const store = tx.objectStore('sessions');
    const index = store.index('date');
    const req = index.getAll(date);
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  const stats = {
    date,
    totalDuration: 0,
    domainCount: 0,
    pageCount: 0,
    pageUrlMap: {},
    topDomains: [],
    categoryBreakdown: {},
    hourlyDistribution: new Array(24).fill(0)
  };

  const domainMap = {};
  const domainSet = new Set();

  sessions.forEach(s => {
    if (!s.duration || s.duration <= 0) return;
    if (s.duration > MAX_SESSION_DURATION_MS) return; // 过滤异常超长会话
    // 单会话有效时长上限 60min，剔除睡眠/僵尸期间虚增时长
    const effDur = Math.min(s.duration, SESSION_CAP_MS);
    stats.totalDuration += effDur;

    // 按唯一规范化 URL 计数（与页面价值排行口径一致）
    const nurl = normalizePageUrl(s.url);
    if (nurl) stats.pageUrlMap[nurl] = true;

    domainSet.add(s.domain);

    const cat = normalizeCategory(s.category);
    stats.categoryBreakdown[cat] = (stats.categoryBreakdown[cat] || 0) + effDur;

    domainMap[s.domain] = domainMap[s.domain] || { duration: 0, visits: 0 };
    domainMap[s.domain].duration += effDur;
    domainMap[s.domain].visits += 1;

    // 按小时切分（用裁剪后的有效时长），每小时 ≤ 60 分钟
    const byHour2 = splitDurationByHour(s.startTime, effDur);
    Object.entries(byHour2).forEach(([h, sec]) => {
      stats.hourlyDistribution[+h] = (stats.hourlyDistribution[+h] || 0) + Math.round(sec / 1000);
    });
  });

  stats.pageCount = Object.keys(stats.pageUrlMap).length;
  stats.domainCount = domainSet.size;
  stats.topDomains = Object.entries(domainMap)
    .map(([domain, v]) => {
      const representative = sessions.find(s => s.domain === domain && s.duration > 0);
      return {
        domain,
        duration: v.duration,
        visits: v.visits,
        category: representative ? normalizeCategory(representative.category) : '其他'
      };
    })
    .sort((a, b) => b.duration - a.duration)
    .slice(0, 100); // 与 updateDailyStats 保持一致

  await new Promise((resolve, reject) => {
    const tx = db.transaction('dailyStats', 'readwrite');
    const store = tx.objectStore('dailyStats');
    store.put(stats);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  if (date === getDateString(Date.now())) {
    updateTodayStatsCache(stats);
  }
}

/**
 * 清理超过保留期的数据（sessions / dailyStats / snippets）
 * 字符串日期 YYYY-MM-DD 字典序与时间序一致，可用 IDBKeyRange 范围删除。
 */
async function cleanupOldData(retentionDays) {
  const db = await initDB();

  // 未显式传入时，从 settings store 读取（默认值由 onInstalled 写入）
  if (typeof retentionDays !== 'number' || retentionDays <= 0) {
    retentionDays = await new Promise(resolve => {
      const tx = db.transaction('settings', 'readonly');
      const req = tx.objectStore('settings').get('dataRetentionDays');
      req.onsuccess = () => resolve(req.result ? req.result.value : 90);
      req.onerror = () => resolve(90);
    });
    if (typeof retentionDays !== 'number' || retentionDays <= 0) retentionDays = 90;
  }
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - retentionDays);
  const cutoffStr = getDateString(cutoff.getTime());
  const cutoffMs = cutoff.getTime();

  const oldStatKeys = await new Promise((resolve, reject) => {
    const tx = db.transaction('dailyStats', 'readonly');
    const req = tx.objectStore('dailyStats').getAllKeys(IDBKeyRange.upperBound(cutoffStr, true));
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  const oldSessionIds = await new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readonly');
    const idx = tx.objectStore('sessions').index('date');
    const req = idx.getAllKeys(IDBKeyRange.upperBound(cutoffStr, true));
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  const oldSnippetIds = await new Promise((resolve, reject) => {
    const tx = db.transaction('snippets', 'readonly');
    const idx = tx.objectStore('snippets').index('timestamp');
    const req = idx.getAllKeys(IDBKeyRange.upperBound(cutoffMs, true));
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  const total = oldStatKeys.length + oldSessionIds.length + oldSnippetIds.length;
  if (total === 0) return 0;

  await new Promise((resolve, reject) => {
    const tx = db.transaction(['sessions', 'dailyStats', 'snippets'], 'readwrite');
    const sStore = tx.objectStore('sessions');
    const dStore = tx.objectStore('dailyStats');
    const nStore = tx.objectStore('snippets');
    oldStatKeys.forEach(k => dStore.delete(k));
    oldSessionIds.forEach(id => sStore.delete(id));
    oldSnippetIds.forEach(id => nStore.delete(id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  invalidateTodayStatsCache();
  console.log(`[Trace] Cleanup: removed ${oldSessionIds.length} sessions, ${oldStatKeys.length} dailyStats, ${oldSnippetIds.length} snippets older than ${cutoffStr}`);
  return total;
}

/**
 * 更新已有 session 的内容摘要（由 content script 回调）
 */
async function enrichSession(domain, url, summary, keywords, pageType, fallbackCategory) {
  // 确保分类规则已加载（SW 重启后可能为 null）
  await loadCategoryRules();
  const autoCategory = normalizeCategory(classify(domain) || fallbackCategory || '其他');
  const db = await initDB();
  const today = getDateString(Date.now());

  return new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readwrite');
    const store = tx.objectStore('sessions');
    const index = store.index('date');
    const req = index.getAll(today);

    req.onsuccess = () => {
      const sessions = req.result || [];
      const target = sessions
        .filter(s => s.domain === domain)
        .sort((a, b) => b.startTime - a.startTime)[0];

      if (target) {
        target.summary = summary || target.summary;
        target.keywords = keywords || target.keywords;
        // 仅当当前分类为空或"其他"时才设置自动分类，避免覆盖手动分配的分类
        const cur = normalizeCategory(target.category);
        if (!cur || cur === '其他') {
          target.category = autoCategory;
        }
        if (pageType) target.pageType = pageType;
        store.put(target);
        console.log(`[Trace] Session enriched: ${domain} -> ${target.category}`);
      }
      resolve();
    };

    req.onerror = () => reject(req.error);
  });
}

// ==================== 事件监听 ====================

// 标签页激活切换
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab.url) {
      await startSession(tab.id, tab.url, tab.title, tab.favIconUrl);
    }
  } catch (err) {
    console.error('[Trace] onActivated error:', err);
  }
});

// 标签页 URL 变更（且为当前激活标签页）
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  try {
    if (changeInfo.url && tab.active) {
      await startSession(tabId, changeInfo.url, tab.title, tab.favIconUrl);
    }
  } catch (err) {
    console.error('[Trace] onUpdated error:', err);
  }
});

// 窗口焦点变化
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  try {
    if (windowId === chrome.windows.WINDOW_ID_NONE) {
      // 浏览器失去焦点
      await endCurrentSession('window-blur');
    } else {
      // 浏览器获得焦点，获取当前激活标签页
      const tabs = await chrome.tabs.query({ active: true, windowId });
      const tab = tabs[0];
      if (tab && tab.url) {
        await startSession(tab.id, tab.url, tab.title, tab.favIconUrl);
      }
    }
  } catch (err) {
    console.error('[Trace] onFocusChanged error:', err);
  }
});

// AFK 检测 Alarm
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'afk-check') {
    try {
      const state = await chrome.idle.queryState(AFK_THRESHOLD_SECONDS);
      if (state === 'idle' || state === 'locked') {
        // 媒体播放豁免：看视频/听音频时无键鼠输入属于正常消费内容，不应判 AFK。
        // 向当前激活标签页的 content script 查询是否有媒体正在播放。
        if (await isMediaPlayingInActiveTab()) {
          return;
        }
        await endCurrentSession('afk');
      }
    } catch (err) {
      console.error('[Trace] AFK check error:', err);
    }
    return;
  }

  if (alarm.name === 'data-cleanup') {
    try {
      await cleanupOldData();
    } catch (err) {
      console.error('[Trace] Data cleanup error:', err);
    }
    return;
  }
});

// 浏览器关闭前尽力保存
chrome.runtime.onSuspend.addListener(() => {
  endCurrentSession('suspend');
});

// 闲置状态变化监听：比 alarm 更及时，能捕获系统睡眠/锁定
chrome.idle.setDetectionInterval(AFK_THRESHOLD_SECONDS);
chrome.idle.onStateChanged.addListener(async (state) => {
  try {
    if (state === 'idle' || state === 'locked') {
      // 媒体播放豁免（看视频/听音频时无键鼠输入属正常消费）
      if (await isMediaPlayingInActiveTab()) return;
      await endCurrentSession('afk');
    } else if (state === 'active') {
      // 唤醒恢复活动：若当前会话跨越长时间（疑似系统睡眠），用睡眠前最后活跃时间结束，剔除休眠期间
      const { currentSession, lastActiveTime } = await chrome.storage.session.get(['currentSession', 'lastActiveTime']);
      if (currentSession && lastActiveTime && Date.now() - lastActiveTime > AFK_THRESHOLD_SECONDS * 1000 * 2) {
        await endCurrentSession('afk', lastActiveTime + AFK_THRESHOLD_SECONDS * 1000);
      }
      await chrome.storage.session.set({ lastActiveTime: Date.now() });
    }
  } catch (e) {
    console.error('[Trace] idle state change error:', e);
  }
});

/**
 * 查询当前激活标签页是否正在播放媒体（视频/音频）。
 * 用于 AFK 豁免：看视频/听音频时无键鼠输入属于正常内容消费。
 */
async function isMediaPlayingInActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab || !tab.id) return false;
    const resp = await chrome.tabs.sendMessage(tab.id, { type: 'isMediaPlaying' }, { frameId: 0 })
      .catch(() => null);
    return !!(resp && resp.playing);
  } catch (e) {
    return false;
  }
}

// ==================== 消息通信（供 Popup / Dashboard / Content Script 调用）====================
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  (async () => {
    try {
      // ---- Content Script 回调：页面内容提取结果 ----
      if (request.type === 'pageContent') {
        const { domain, url, summary, keywords, pageType } = request.data;
        await enrichSession(domain, url, summary, keywords, pageType);
        sendResponse({ success: true });
        return;
      }

      // ---- Content Script 回调：阅读深度指标 ----
      if (request.type === 'readingMetrics') {
        const { scrollDepth, maxScrollDepth, visibleDuration, contentLength } = request.data;
        const { currentSession } = await chrome.storage.session.get('currentSession');
        if (currentSession) {
          currentSession.scrollDepth = scrollDepth ?? 0;
          currentSession.maxScrollDepth = maxScrollDepth ?? 0;
          currentSession.visibleDuration = visibleDuration ?? 0;
          currentSession.contentLength = contentLength ?? 0;
          await chrome.storage.session.set({ currentSession, lastActiveTime: Date.now() });
        }
        sendResponse({ success: true });
        return;
      }

      // ---- Content Script 回调：灵感碎片复制 ----
      if (request.type === 'snippetCopied') {
        const { text, domain, url, title, keywords } = request.data;
        const now = Date.now();
        const db = await initDB();

        // 去重：同一域名下已存在相同文本的碎片则跳过，避免重复复制产生多条重复记录
        const dup = await new Promise((resolve) => {
          const tx = db.transaction('snippets', 'readonly');
          const idx = tx.objectStore('snippets').index('domain');
          const req = idx.getAll(domain || '');
          req.onsuccess = () => {
            const list = req.result || [];
            resolve(list.some(s => (s.text || '') === text));
          };
          req.onerror = () => resolve(false);
        });
        if (dup) {
          sendResponse({ success: true, duplicate: true });
          return;
        }

        console.log('[Trace] Snippet received:', domain, text.slice(0, 40));
        const snippet = {
          date: getDateString(now),
          text,
          domain,
          url,
          title: (title || '').substring(0, 200),
          keywords: (keywords || []).slice(0, 5),
          category: classify(domain) || '其他',
          timestamp: now
        };
        const id = await saveSnippet(snippet);
        console.log('[Trace] Snippet saved, id:', id);
        sendResponse({ success: true });
        return;
      }

      // ---- 更新域名分类 ----
      if (request.type === 'updateDomainCategory') {
        const { domain, category } = request.data;
        const db = await initDB();

        // 1. 先在 readonly 事务中读出该域名所有 sessions（事务内混 await 易触发 TransactionInactiveError）
        const sessions = await new Promise((resolve, reject) => {
          const tx = db.transaction('sessions', 'readonly');
          const index = tx.objectStore('sessions').index('domain');
          const req = index.getAll(domain);
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });

        const normalizedCat = normalizeCategory(category);
        const affectedDates = new Set();
        sessions.forEach(s => {
          s.category = normalizedCat;
          if (s.date) affectedDates.add(s.date);
        });

        // 2. 单独的 readwrite 事务批量回写
        if (sessions.length > 0) {
          await new Promise((resolve, reject) => {
            const tx = db.transaction('sessions', 'readwrite');
            const store = tx.objectStore('sessions');
            sessions.forEach(s => store.put(s));
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        }

        // 3. 事务已提交后再重新计算受影响日期的 dailyStats
        for (const date of affectedDates) {
          try {
            await recalculateDailyStats(date);
          } catch (e) {
            console.error('[Trace] recalculateDailyStats failed:', e);
          }
        }
        sendResponse({ success: true, count: sessions.length });
        return;
      }

      const db = await initDB();

      // ---- 获取今日统计 ----
      if (request.type === 'getTodayStats') {
        try {
          const stats = await getTodayStatsFromCacheOrDB();
          // 叠加当前进行中的会话时长（聚合表只在会话结束时才更新）
          if (stats) {
            const { currentSession } = await chrome.storage.session.get('currentSession');
            if (currentSession && currentSession.startTime) {
              const today = getDateString(Date.now());
              if (currentSession.date === today) {
                const liveMs = Date.now() - currentSession.startTime;
                if (liveMs > 0) {
                  // 与已保存会话口径一致：60min 封顶
                  const safeLiveMs = Math.min(liveMs, SESSION_CAP_MS);
                  // 返回副本，避免污染缓存
                  const merged = { ...stats };
                  merged.totalDuration = (stats.totalDuration || 0) + safeLiveMs;

                  // 补偿分类分布
                  const liveCat = normalizeCategory(currentSession.category);
                  merged.categoryBreakdown = { ...(stats.categoryBreakdown || {}) };
                  merged.categoryBreakdown[liveCat] = (merged.categoryBreakdown[liveCat] || 0) + safeLiveMs;

                  // 补偿小时分布（按小时切分，存秒）
                  const byHour = splitDurationByHour(currentSession.startTime, safeLiveMs);
                  merged.hourlyDistribution = [...(stats.hourlyDistribution || new Array(24).fill(0))];
                  Object.entries(byHour).forEach(([h, ms]) => {
                    merged.hourlyDistribution[+h] = (merged.hourlyDistribution[+h] || 0) + Math.round(ms / 1000);
                  });

                  // 补偿热门站点
                  if (currentSession.domain) {
                    merged.topDomains = (stats.topDomains || []).map(d => ({ ...d }));
                    const existing = merged.topDomains.find(d => d.domain === currentSession.domain);
                    if (existing) {
                      existing.duration = (existing.duration || 0) + safeLiveMs;
                      existing.visits = (existing.visits || 0) + 1;
                    } else {
                      merged.topDomains.push({
                        domain: currentSession.domain,
                        duration: safeLiveMs,
                        visits: 1,
                        category: liveCat
                      });
                      merged.domainCount = (merged.domainCount || 0) + 1;
                    }
                    merged.topDomains.sort((a, b) => b.duration - a.duration);
                  }

                  sendResponse({ stats: merged, liveSessionMs: safeLiveMs });
                  return;
                }
              }
            }
          }
          sendResponse({ stats });
        } catch (err) {
          sendResponse({ stats: null, error: err.message });
        }
      }

      // ---- 获取指定日期的 sessions ----
      else if (request.type === 'getSessions') {
        const { date, limit } = request;
        const tx = db.transaction('sessions', 'readonly');
        const store = tx.objectStore('sessions');
        let req;
        if (date) {
          const index = store.index('date');
          req = index.getAll(date);
        } else {
          req = store.getAll();
        }
        req.onsuccess = () => {
          let sessions = req.result || [];
          // 仅在未指定日期（跨日查询）时截取最近 limit 条；
          // 指定日期时返回全部会话，避免丢弃当日早期数据
          if (limit && !date) sessions = sessions.slice(-limit);
          sendResponse({ sessions });
        };
        req.onerror = () => sendResponse({ sessions: [], error: req.error?.message });
      }

      // ---- 获取所有有数据的日期 ----
      else if (request.type === 'getAllDates') {
        const tx = db.transaction('dailyStats', 'readonly');
        const store = tx.objectStore('dailyStats');
        const req = store.getAllKeys();
        req.onsuccess = () => sendResponse({ dates: req.result || [] });
        req.onerror = () => sendResponse({ dates: [], error: req.error?.message });
      }

      // ---- 获取指定日期的 dailyStats ----
      else if (request.type === 'getDailyStats') {
        const { date } = request;
        const tx = db.transaction('dailyStats', 'readonly');
        const store = tx.objectStore('dailyStats');
        const req = store.get(date);
        req.onsuccess = () => sendResponse({ stats: req.result || null });
        req.onerror = () => sendResponse({ stats: null, error: req.error?.message });
      }

      // ---- 获取所有域名聚合统计（全历史） ----
      else if (request.type === 'getAllDomainAggregates') {
        const tx = db.transaction('sessions', 'readonly');
        const store = tx.objectStore('sessions');
        const req = store.getAll();
        req.onsuccess = () => {
          const sessions = req.result || [];
          const map = {};
          sessions.forEach(s => {
            const domain = s.domain;
            if (!domain) return;
            // 与 dailyStats 口径对齐：过滤异常会话、60min 封顶
            if (!s.duration || s.duration <= 0) return;
            if (s.duration > MAX_SESSION_DURATION_MS) return;
            const effDur = Math.min(s.duration, SESSION_CAP_MS);
            if (!map[domain]) {
              map[domain] = { domain, duration: 0, visits: 0, category: s.category || '其他', lastTime: 0 };
            }
            map[domain].duration += effDur;
            map[domain].visits += 1;
            if (s.startTime > map[domain].lastTime) {
              map[domain].category = s.category || '其他';
              map[domain].lastTime = s.startTime;
            }
          });
          const list = Object.values(map).sort((a, b) => b.duration - a.duration);
          sendResponse({ domains: list });
        };
        req.onerror = () => sendResponse({ domains: [], error: req.error?.message });
      }

      // ---- 获取域名近N天历史 ----
      else if (request.type === 'getDomainHistory') {
        const { domain, days = 30 } = request;
        const cutoff = Date.now() - days * 86400000;
        const tx = db.transaction('sessions', 'readonly');
        const store = tx.objectStore('sessions');
        const index = store.index('domain');
        const req = index.getAll(domain);
        req.onsuccess = () => {
          const allSessions = req.result || [];
          const sessions = allSessions.filter(s => s.startTime >= cutoff).sort((a, b) => b.startTime - a.startTime);
          const dateMap = {};
          let totalDuration = 0;
          let totalVisits = 0;
          sessions.forEach(s => {
            const date = s.date || getDateString(s.startTime);
            if (!dateMap[date]) dateMap[date] = { date, duration: 0, visits: 0 };
            dateMap[date].duration += (s.duration || 0);
            dateMap[date].visits += 1;
            totalDuration += (s.duration || 0);
            totalVisits += 1;
          });
          // 补齐最近N天（无数据则为0）
          const history = [];
          for (let i = days - 1; i >= 0; i--) {
            const d = getDateString(Date.now() - i * 86400000);
            history.push(dateMap[d] || { date: d, duration: 0, visits: 0 });
          }
          sendResponse({ history, totalDuration, totalVisits, sessions });
        };
        req.onerror = () => sendResponse({ history: [], error: req.error?.message });
      }

      // ---- 获取阅读深度汇总（支持指定日期，默认今日） ----
      else if (request.type === 'getReadingSummary') {
        const queryDate = request.date || getDateString(Date.now());
        const tx = db.transaction('sessions', 'readonly');
        const index = tx.objectStore('sessions').index('date');
        const req = index.getAll(queryDate);
        req.onsuccess = () => {
          const sessions = req.result || [];
          const validSessions = sessions.filter(s => s.duration > 0 && (s.maxScrollDepth > 0 || s.visibleDuration > 0));
          if (validSessions.length === 0) {
            sendResponse({ avgScrollDepth: 0, avgPurity: 0, deepReadCount: 0 });
            return;
          }
          const totalDepth = validSessions.reduce((sum, s) => sum + (s.maxScrollDepth || 0), 0);
          const totalPurity = validSessions.reduce((sum, s) => sum + ((s.visibleDuration || 0) / s.duration), 0);
          const deepReadCount = validSessions.filter(s => (s.maxScrollDepth || 0) >= 80).length;
          sendResponse({
            avgScrollDepth: Math.round(totalDepth / validSessions.length),
            avgPurity: Math.round((totalPurity / validSessions.length) * 100),
            deepReadCount
          });
        };
        req.onerror = () => sendResponse({ avgScrollDepth: 0, avgPurity: 0, deepReadCount: 0, error: req.error?.message });
      }

      // ---- 跨日期关键词检索 sessions ----
      else if (request.type === 'searchSessions') {
        const { startDate, endDate, keywords, limit = 50 } = request;
        const tx = db.transaction('sessions', 'readonly');
        const store = tx.objectStore('sessions');
        const index = store.index('date');
        const range = IDBKeyRange.bound(startDate, endDate);
        const req = index.getAll(range);
        req.onsuccess = () => {
          let sessions = req.result || [];
          // 关键词过滤（title/summary/keywords/domain 模糊匹配）
          if (keywords && keywords.length > 0) {
            sessions = sessions.filter(s => {
              const text = `${s.title || ''} ${s.summary || ''} ${s.domain || ''} ${(s.keywords || []).join(' ')}`;
              return keywords.some(kw => text.toLowerCase().includes(kw.toLowerCase()));
            });
          }
          // 按时长降序，取 Top N
          sessions.sort((a, b) => (b.duration || 0) - (a.duration || 0));
          sessions = sessions.slice(0, limit);
          sendResponse({ sessions });
        };
        req.onerror = () => sendResponse({ sessions: [], error: req.error?.message });
      }

      // ---- 获取灵感碎片列表 ----
      else if (request.type === 'getSnippets') {
        const { date, keyword, category, limit = 200 } = request;
        const snippets = await new Promise((resolve, reject) => {
          const tx = db.transaction('snippets', 'readonly');
          const store = tx.objectStore('snippets');
          let req;
          if (date) {
            const index = store.index('date');
            req = index.getAll(date);
          } else {
            req = store.getAll();
          }
          req.onsuccess = () => {
            let result = req.result || [];
            if (keyword) {
              const kw = keyword.toLowerCase();
              result = result.filter(s => (s.text || '').toLowerCase().includes(kw));
            }
            if (category) {
              result = result.filter(s => s.category === category);
            }
            result.sort((a, b) => b.timestamp - a.timestamp);
            if (limit) result = result.slice(0, limit);
            resolve(result);
          };
          req.onerror = () => reject(req.error);
        });
        sendResponse({ snippets });
      }

      // ---- 删除灵感碎片 ----
      else if (request.type === 'deleteSnippet') {
        const { id } = request;
        await new Promise((resolve, reject) => {
          const tx = db.transaction('snippets', 'readwrite');
          tx.objectStore('snippets').delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        sendResponse({ success: true });
      }

      // ---- 更新灵感碎片标签 ----
      else if (request.type === 'updateSnippetTags') {
        const { id, userTags } = request;
        await new Promise((resolve, reject) => {
          const tx = db.transaction('snippets', 'readwrite');
          const store = tx.objectStore('snippets');
          const getReq = store.get(id);
          getReq.onsuccess = () => {
            const snippet = getReq.result;
            if (snippet) {
              snippet.userTags = userTags || [];
              store.put(snippet);
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        sendResponse({ success: true });
      }

      // ---- 切换灵感碎片收藏状态 ----
      else if (request.type === 'toggleSnippetStar') {
        const { id } = request;
        const result = await new Promise((resolve, reject) => {
          const tx = db.transaction('snippets', 'readwrite');
          const store = tx.objectStore('snippets');
          const getReq = store.get(id);
          getReq.onsuccess = () => {
            const snippet = getReq.result;
            if (snippet) {
              snippet.starred = !snippet.starred;
              store.put(snippet);
              resolve(snippet.starred);
            } else {
              resolve(false);
            }
          };
          getReq.onerror = () => reject(getReq.error);
        });
        sendResponse({ starred: result });
      }

      // ---- 获取灵感碎片统计 ----
      else if (request.type === 'getSnippetStats') {
        const today = getDateString(Date.now());
        const snippets = await new Promise((resolve, reject) => {
          const tx = db.transaction('snippets', 'readonly');
          const store = tx.objectStore('snippets');
          const req = store.getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });
        const todayCount = snippets.filter(s => s.date === today).length;
        const keywordMap = {};
        snippets.forEach(s => {
          (s.keywords || []).forEach(k => {
            keywordMap[k] = (keywordMap[k] || 0) + 1;
          });
        });
        const topKeywords = Object.entries(keywordMap)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([k]) => k);
        sendResponse({ totalCount: snippets.length, todayCount, topKeywords });
      }

      // ---- 模型列表缓存 ----
      else if (request.type === 'getCachedModels') {
        const { provider } = request;
        const db = await initDB();
        const cached = await new Promise((resolve) => {
          const tx = db.transaction('settings', 'readonly');
          const req = tx.objectStore('settings').get(`ai_models_cache_${provider || 'default'}`);
          req.onsuccess = () => {
            const val = req.result?.value;
            if (val && (Date.now() - val.ts < 24 * 60 * 60 * 1000)) {
              resolve(val.models);
            } else {
              resolve(null);
            }
          };
          req.onerror = () => resolve(null);
        });
        sendResponse({ models: cached });
      }
      else if (request.type === 'setCachedModels') {
        const { provider, models } = request;
        const db = await initDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction('settings', 'readwrite');
          const req = tx.objectStore('settings').put({
            key: `ai_models_cache_${provider || 'default'}`,
            value: { models, ts: Date.now() }
          });
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
        sendResponse({ success: true });
      }

      // ---- 导出所有数据 ----
      else if (request.type === 'exportAllData') {
        const sessions = await new Promise((resolve, reject) => {
          const tx = db.transaction('sessions', 'readonly');
          const req = tx.objectStore('sessions').getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });
        const stats = await new Promise((resolve, reject) => {
          const tx = db.transaction('dailyStats', 'readonly');
          const req = tx.objectStore('dailyStats').getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });
        const snippets = await new Promise((resolve, reject) => {
          const tx = db.transaction('snippets', 'readonly');
          const req = tx.objectStore('snippets').getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });
        const settings = await new Promise((resolve, reject) => {
          const tx = db.transaction('settings', 'readonly');
          const req = tx.objectStore('settings').getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });
        const safeSettings = settings.filter(s => s && s.key !== 'aiApiKey');
        sendResponse({ data: { sessions, dailyStats: stats, snippets, settings: safeSettings } });
      }

      // ---- 导入数据 ----
      else if (request.type === 'importData') {
        const { data } = request;
        if (!data || typeof data !== 'object') {
          sendResponse({ success: false, error: '无效的数据格式' });
          return;
        }

        const result = { sessionsImported: 0, dailyStatsImported: 0, snippetsImported: 0, settingsImported: 0, errors: [] };
        const affectedDates = new Set();

        try {
          const db = await initDB();

          // 0. 预读已存在的 session 指纹（domain|startTime），用于导入去重，避免重复导入翻倍数据
          const existingSessionKeys = new Set();
          await new Promise((resolve) => {
            const tx = db.transaction('sessions', 'readonly');
            const store = tx.objectStore('sessions');
            const req = store.openCursor();
            req.onsuccess = () => {
              const cursor = req.result;
              if (cursor) {
                const s = cursor.value;
                if (s && s.startTime) existingSessionKeys.add(`${s.domain || ''}|${s.startTime}`);
                cursor.continue();
              } else {
                resolve();
              }
            };
            req.onerror = () => resolve();
          });

          // 1. 导入 sessions（去掉自增id，让数据库重新分配；按 domain+startTime 去重）
          if (Array.isArray(data.sessions) && data.sessions.length > 0) {
            const tx = db.transaction('sessions', 'readwrite');
            const store = tx.objectStore('sessions');
            for (const session of data.sessions) {
              if (!session || !session.startTime) continue;
              const key = `${session.domain || ''}|${session.startTime}`;
              if (existingSessionKeys.has(key)) continue; // 已存在，跳过
              try {
                const { id, ...sessionData } = session;
                store.add(sessionData);
                existingSessionKeys.add(key); // 防止文件内自身重复
                result.sessionsImported++;
                if (sessionData.date) affectedDates.add(sessionData.date);
              } catch (e) {
                result.errors.push('session: ' + e.message);
              }
            }
            await new Promise((resolve, reject) => {
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
            });
          }

          // 2. 导入 dailyStats（按date合并）
          if (Array.isArray(data.dailyStats) && data.dailyStats.length > 0) {
            // 先读取所有现有数据（避免在write事务内使用await导致事务提前提交）
            const existingMap = {};
            const readTx = db.transaction('dailyStats', 'readonly');
            const readStore = readTx.objectStore('dailyStats');
            for (const stats of data.dailyStats) {
              if (!stats || !stats.date) continue;
              const existing = await new Promise((resolve) => {
                const getReq = readStore.get(stats.date);
                getReq.onsuccess = () => resolve(getReq.result);
              });
              existingMap[stats.date] = existing || null;
            }
            await new Promise((resolve) => { readTx.oncomplete = () => resolve(); });

            const tx = db.transaction('dailyStats', 'readwrite');
            const store = tx.objectStore('dailyStats');
            for (const stats of data.dailyStats) {
              if (!stats || !stats.date) continue;
              try {
                const existing = existingMap[stats.date];
                if (existing) {
                  // 合并：累加总时长，合并 pageUrlMap 去重计数
                  existing.totalDuration += stats.totalDuration || 0;
                  // 合并 pageUrlMap（去重），pageCount 重新计数
                  if (stats.pageUrlMap) {
                    if (!existing.pageUrlMap) existing.pageUrlMap = {};
                    for (const url of Object.keys(stats.pageUrlMap)) {
                      existing.pageUrlMap[url] = true;
                    }
                    existing.pageCount = Object.keys(existing.pageUrlMap).length;
                  }
                  // 合并分类分布
                  for (const [cat, duration] of Object.entries(stats.categoryBreakdown || {})) {
                    existing.categoryBreakdown[cat] = (existing.categoryBreakdown[cat] || 0) + duration;
                  }
                  // 合并小时分布
                  (stats.hourlyDistribution || []).forEach((seconds, h) => {
                    existing.hourlyDistribution[h] = (existing.hourlyDistribution[h] || 0) + seconds;
                  });
                  // 合并域名（去重累加 duration + visits）
                  for (const d of stats.topDomains || []) {
                    const existingDomain = existing.topDomains.find(x => x.domain === d.domain);
                    if (existingDomain) {
                      existingDomain.duration = (existingDomain.duration || 0) + (d.duration || 0);
                      existingDomain.visits = (existingDomain.visits || 0) + (d.visits || 0);
                    } else {
                      existing.topDomains.push({ ...d });
                    }
                  }
                  existing.topDomains.sort((a, b) => b.duration - a.duration);
                  if (existing.topDomains.length > 100) {
                    existing.topDomains = existing.topDomains.slice(0, 100);
                  }
                  // domainCount 用去重后的唯一域名数，而非截断后的列表长度
                  existing.domainCount = existing.topDomains.length;
                  store.put(existing);
                } else {
                  store.put(stats);
                }
                result.dailyStatsImported++;
                affectedDates.add(stats.date);
              } catch (e) {
                result.errors.push('dailyStats: ' + e.message);
              }
            }
            await new Promise((resolve, reject) => {
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
            });
          }

          // 3. 导入 snippets（去掉自增id；按 domain+timestamp 去重，避免重复导入翻倍）
          if (Array.isArray(data.snippets) && data.snippets.length > 0) {
            const existingSnippetKeys = new Set();
            await new Promise((resolve) => {
              const rtx = db.transaction('snippets', 'readonly');
              const ridx = rtx.objectStore('snippets').index('domain');
              const rreq = ridx.openCursor();
              rreq.onsuccess = () => {
                const cursor = rreq.result;
                if (cursor) {
                  const s = cursor.value;
                  if (s && s.timestamp) existingSnippetKeys.add(`${s.domain || ''}|${s.timestamp}`);
                  cursor.continue();
                } else resolve();
              };
              rreq.onerror = () => resolve();
            });

            const tx = db.transaction('snippets', 'readwrite');
            const store = tx.objectStore('snippets');
            for (const snippet of data.snippets) {
              if (!snippet || !snippet.timestamp) continue;
              const key = `${snippet.domain || ''}|${snippet.timestamp}`;
              if (existingSnippetKeys.has(key)) continue;
              try {
                const { id, ...snippetData } = snippet;
                store.add(snippetData);
                existingSnippetKeys.add(key);
                result.snippetsImported++;
              } catch (e) {
                result.errors.push('snippet: ' + e.message);
              }
            }
            await new Promise((resolve, reject) => {
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
            });
          }

          // 4. 导入 settings（分类规则、AI配置等）
          //    安全过滤：aiApiKey 永不接受导入（防止构造文件覆盖他人 Key）。
          const IMPORT_SETTING_BLOCKLIST = new Set(['aiApiKey']);
          //    分类规则做合并而非整体替换，避免覆盖本机已有规则与墓碑（deletedCategories）。
          let importedCategoryRules = null;
          if (Array.isArray(data.settings) && data.settings.length > 0) {
            const tx = db.transaction('settings', 'readwrite');
            const store = tx.objectStore('settings');
            for (const item of data.settings) {
              if (!item || !item.key) continue;
              if (IMPORT_SETTING_BLOCKLIST.has(item.key)) continue; // 敏感 key 跳过
              try {
                if (item.key === CUSTOM_RULES_KEY) {
                  // 暂存，事务外与现有规则合并后再写（事务内不宜 await 读现有）
                  importedCategoryRules = item.value;
                } else {
                  store.put({ key: item.key, value: item.value });
                }
                result.settingsImported++;
              } catch (e) {
                result.errors.push('setting: ' + e.message);
              }
            }
            await new Promise((resolve, reject) => {
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
            });
            // 同步部分设置到 chrome.storage.local
            const syncKeys = ['trackingEnabled', 'showBadge', 'captureSnippets', 'captureReadingDepth', 'themeColor', 'themeMode'];
            for (const item of data.settings) {
              if (item && item.key && syncKeys.includes(item.key) && !IMPORT_SETTING_BLOCKLIST.has(item.key)) {
                await chrome.storage.local.set({ [item.key]: item.value });
              }
            }
            // 分类规则合并：本机现有规则 + 导入规则（保留本机 deletedCategories 墓碑，避免已删 base 分类复活）
            if (importedCategoryRules) {
              const currentCustom = await loadCustomCategoryRules();
              const mergedCats = {};
              // 先放本机现有（保持顺序与墓碑语义）
              for (const [k, v] of Object.entries(currentCustom.categories || {})) {
                mergedCats[k] = v;
              }
              // 再用导入规则覆盖/补充：导入的域名并入对应分类
              const importedCats = (importedCategoryRules && importedCategoryRules.categories) || {};
              for (const [catName, rule] of Object.entries(importedCats)) {
                if (!rule) continue;
                const existing = mergedCats[catName] || { domains: [] };
                const domainSet = new Set([...(existing.domains || []), ...(rule.domains || [])]);
                mergedCats[catName] = {
                  domains: Array.from(domainSet),
                  color: rule.color || existing.color
                };
              }
              const mergedRules = {
                categories: mergedCats,
                searchEngines: { ...(currentCustom.searchEngines || {}), ...((importedCategoryRules && importedCategoryRules.searchEngines) || {}) },
                deletedCategories: currentCustom.deletedCategories || []
              };
              await saveCustomCategoryRules(mergedRules);
              result.settingsImported = result.settingsImported; // 计数已在上方 +1
            }
            if (importedCategoryRules) {
              await loadCategoryRules();
            }
          }

          // 5. 重新计算受影响的 dailyStats（确保派生数据准确）
          for (const date of affectedDates) {
            try {
              await recalculateDailyStats(date);
            } catch (e) {
              console.error('[Trace] recalculateDailyStats failed for', date, e);
            }
          }

          // 5. 更新缓存和Badge
          invalidateTodayStatsCache();
          await updateBadge();

          sendResponse({ success: true, result });
        } catch (err) {
          console.error('[Trace] Import failed:', err);
          sendResponse({ success: false, error: err.message, result });
        }
      }

      // ---- 清除所有数据 ----
      else if (request.type === 'clearAllData') {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(['sessions', 'dailyStats', 'snippets'], 'readwrite');
          tx.objectStore('sessions').clear();
          tx.objectStore('dailyStats').clear();
          tx.objectStore('snippets').clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        await chrome.storage.session.remove('currentSession');
        invalidateTodayStatsCache();
        await updateBadge();
        sendResponse({ success: true });
      }

      // ---- 重建历史统计（按会话时长上限 60min 重新聚合，修正睡眠/僵尸虚增）----
      else if (request.type === 'recalculateStats') {
        try {
          const days = request.days || 30;
          const now = new Date();
          for (let i = 0; i < days; i++) {
            const dt = new Date(now.getTime() - i * 86400000);
            const ds = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
            await recalculateDailyStats(ds);
          }
          sendResponse({ success: true });
        } catch (e) {
          sendResponse({ success: false, error: e.message });
        }
      }

      // ---- 获取设置 ----
      else if (request.type === 'getSetting') {
        const { key } = request;
        const value = await new Promise((resolve, reject) => {
          const tx = db.transaction('settings', 'readonly');
          const store = tx.objectStore('settings');
          const req = store.get(key);
          req.onsuccess = () => resolve(req.result ? req.result.value : undefined);
          req.onerror = () => reject(req.error);
        });
        sendResponse({ value });
      }

      // ---- 设置项 ----
      else if (request.type === 'setSetting') {
        const { key, value } = request;
        await new Promise((resolve, reject) => {
          const tx = db.transaction('settings', 'readwrite');
          tx.objectStore('settings').put({ key, value });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        if (['trackingEnabled', 'showBadge', 'captureSnippets', 'captureReadingDepth', 'themeColor', 'themeMode'].includes(key)) {
          await chrome.storage.local.set({ [key]: value });
        }
        if (key === 'showBadge' || key === 'themeColor') {
          await updateBadge();
        }
        sendResponse({ success: true });
      }

      // ---- 分类规则 ----
      else if (request.type === 'getCategoryRules') {
        // 返回 base ∪ custom 合并后的完整规则，使默认分类在域名管理页可见
        if (!categoryRulesLoaded || !CATEGORY_RULES) {
          await loadCategoryRules();
        }
        sendResponse({ rules: CATEGORY_RULES });
      }

      else if (request.type === 'setCategoryRules') {
        const { rules } = request;
        const success = await saveCustomCategoryRules(rules);
        sendResponse({ success });
      }

      else if (request.type === 'getUncategorizedDomains') {
        const domains = await getUncategorizedDomains();
        sendResponse({ domains });
      }

      else if (request.type === 'resetCategoryRules') {
        const success = await resetCategoryRules();
        sendResponse({ success });
      }

      else {
        sendResponse({ error: 'Unknown request type: ' + request.type });
      }
    } catch (err) {
      console.error('[Trace] Message handler error:', err);
      sendResponse({ error: err.message });
    }
  })();
  return true; // 保持异步消息通道开放
});

// ==================== 初始化 ====================
chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('[Trace] Extension installed/updated:', details.reason);

  // 创建 AFK 检测 alarm
  chrome.alarms.create('afk-check', { periodInMinutes: AFK_CHECK_INTERVAL_MINUTES });
  // 创建数据保留清理 alarm（每 24 小时一次）
  chrome.alarms.create('data-cleanup', { periodInMinutes: 60 * 24, when: Date.now() + 60 * 1000 });

  // 初始化数据库
  try {
    await initDB();
    console.log('[Trace] IndexedDB initialized');
  } catch (err) {
    console.error('[Trace] IndexedDB init failed:', err);
  }

  // 加载分类规则
  await loadCategoryRules();

  // 初始化默认设置
  const defaults = {
    'trackingEnabled': true,
    'dataRetentionDays': 90,
    'showBadge': true,
    'captureReadingDepth': true,
    'captureSnippets': false,
    'aiApiKey': '',
    'aiModel': 'qwen-turbo',
    'aiBaseUrl': '',
    'aiProvider': 'dashscope',
    'aiEnabled': false,
    'themeMode': 'dark',
    'themeColor': '#FFE600'
  };

  const db = await initDB();
  for (const [key, value] of Object.entries(defaults)) {
    const existing = await new Promise((resolve) => {
      const tx = db.transaction('settings', 'readonly');
      const req = tx.objectStore('settings').get(key);
      req.onsuccess = () => resolve(req.result);
    });
    if (!existing) {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('settings', 'readwrite');
        tx.objectStore('settings').put({ key, value });
        tx.oncomplete = () => resolve();
      });
    }
  }

  // 同步关键设置到 chrome.storage.local
  const quickSettings = ['trackingEnabled', 'showBadge', 'captureSnippets', 'captureReadingDepth', 'themeMode', 'themeColor'];
  const settingsToSync = {};
  for (const key of quickSettings) {
    const result = await new Promise(resolve => {
      const tx = db.transaction('settings', 'readonly');
      const req = tx.objectStore('settings').get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : true);
    });
    settingsToSync[key] = result;
  }
  await chrome.storage.local.set(settingsToSync);

  await updateBadge();
});

// Service Worker 启动时恢复状态
chrome.runtime.onStartup.addListener(async () => {
  console.log('[Trace] Browser startup');
  // 加载分类规则到内存（SW 重启后 CATEGORY_RULES 为 null）
  await loadCategoryRules();
  chrome.alarms.create('afk-check', { periodInMinutes: AFK_CHECK_INTERVAL_MINUTES });
  chrome.alarms.create('data-cleanup', { periodInMinutes: 60 * 24, when: Date.now() + 60 * 1000 });
  await updateBadge();
  // 启动时顺手清理一次过期数据（非阻塞，失败不影响主流程）
  cleanupOldData().catch(err => console.error('[Trace] Startup cleanup error:', err));
});

