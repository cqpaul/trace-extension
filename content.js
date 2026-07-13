/**
 * Trace Extension - Content Script
 * 在每个网页中注入，提取页面内容、关键词，回传给 Service Worker
 */

(function () {
  'use strict';

  // 避免重复执行
  if (window.__traceContentScriptInjected) return;
  window.__traceContentScriptInjected = true;

  // ==================== 新增：阅读深度与灵感捕手状态 ====================
  let traceMetrics = {
    scrollDepth: 0,
    maxScrollDepth: 0,
    visibleStart: document.visibilityState === 'visible' ? Date.now() : null,
    visibleDuration: 0,
    contentLength: 0
  };

  let tracePageKeywords = [];

  function resetTraceMetrics() {
    traceMetrics = {
      scrollDepth: 0,
      maxScrollDepth: 0,
      visibleStart: document.visibilityState === 'visible' ? Date.now() : null,
      visibleDuration: 0,
      contentLength: 0
    };
  }

  // ==================== 工具函数 ====================

  function getDomain(url) {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  }

  function getMetaDescription() {
    const meta = document.querySelector('meta[name="description"]') ||
                 document.querySelector('meta[property="og:description"]');
    return meta ? (meta.getAttribute('content') || '').trim() : '';
  }

  function getHeadingText() {
    const h1 = document.querySelector('h1');
    if (h1) return h1.textContent.trim();
    const h2 = document.querySelector('h2');
    if (h2) return h2.textContent.trim();
    return '';
  }

  function isSearchEnginePage(url) {
    const searchPatterns = [
      /google\.com.*[?&]q=/,
      /bing\.com.*[?&]q=/,
      /baidu\.com.*[?&](wd|word)=/,
      /sogou\.com.*[?&]query=/,
      /so\.com.*[?&]q=/,
      /duckduckgo\.com.*[?&]q=/,
      /yahoo\.com.*[?&]p=/,
      /zhihu\.com\/search.*[?&]q=/
    ];
    return searchPatterns.some(p => p.test(url));
  }

  function extractSearchKeyword(url) {
    try {
      const urlObj = new URL(url);
      const params = urlObj.searchParams;
      const q = params.get('q') || params.get('wd') || params.get('word') ||
                params.get('query') || params.get('p') || params.get('text');
      return q ? decodeURIComponent(q).trim() : '';
    } catch {
      return '';
    }
  }

  function isVideoPage() {
    const videoSelectors = [
      'video', 'iframe[src*="youtube"]', 'iframe[src*="bilibili"]',
      '.video-player', '#player', '.bilibili-player'
    ];
    return videoSelectors.some(sel => document.querySelector(sel));
  }

  function isImageGallery() {
    const images = document.querySelectorAll('img');
    const bodyText = document.body ? document.body.textContent.trim().length : 0;
    // 收紧阈值：图片>20 且正文<200 才判为图集，避免商品详情页/缩略图列表被误判
    return images.length > 20 && bodyText < 200;
  }

  // 是否有媒体正在播放（视频/音频）。用于 AFK 豁免：看视频/听音频时无键鼠输入属于正常内容消费。
  function isMediaPlaying() {
    try {
      const videos = document.querySelectorAll('video');
      for (const v of videos) {
        if (v && !v.paused && !v.ended && v.readyState >= 2) return true;
      }
      const audios = document.querySelectorAll('audio');
      for (const a of audios) {
        if (a && !a.paused && !a.ended) return true;
      }
      // 页面内媒体元素通常不在 video/audio 标签下，检测常见播放器状态属性
      if (document.pictureInPictureElement) return true;
      return false;
    } catch (e) {
      return false;
    }
  }

  // ==================== 主逻辑 ====================

  async function analyzePage() {
    const url = location.href;
    const domain = getDomain(url);
    const title = document.title || '';

    // 过滤无效页面
    if (!document.body || document.body.textContent.trim().length < 50) {
      console.log('[Trace] Content script skipped: empty or minimal page');
      return;
    }

    // 1. Meta Description
    const metaDesc = getMetaDescription();

    // 2. Readability 正文提取
    let summary = '';
    let keywords = [];
    let pageType = 'article';

    if (isSearchEnginePage(url)) {
      pageType = 'search';
      const searchKeyword = extractSearchKeyword(url);
      summary = searchKeyword ? `搜索: ${searchKeyword}` : '搜索引擎结果页';
      keywords = searchKeyword ? [searchKeyword] : [];
      traceMetrics.contentLength = document.body?.innerText?.length || document.body?.textContent?.length || 0;
    }
    else if (isVideoPage()) {
      pageType = 'video';
      summary = title ? `视频: ${title}` : '视频页面';
      traceMetrics.contentLength = document.body?.innerText?.length || document.body?.textContent?.length || 0;
    }
    else if (isImageGallery()) {
      pageType = 'gallery';
      summary = title ? `图集: ${title}` : '图片页面';
      traceMetrics.contentLength = document.body?.innerText?.length || document.body?.textContent?.length || 0;
    }
    else {
      // 普通文章页：用 Readability 提取
      // 大文档降级：克隆整个 document 再解析在重型页面会卡顿，DOM 过大时跳过 Readability，直接走 meta/标题兜底
      const nodeCount = document.querySelectorAll('*').length;
      const bodyLen = document.body ? (document.body.innerText || document.body.textContent || '').length : 0;
      const tooLarge = nodeCount > 20000 || bodyLen > 200000;
      if (tooLarge || typeof Readability === 'undefined') {
        summary = metaDesc || getHeadingText() || title || '动态内容页面';
        traceMetrics.contentLength = bodyLen;
      } else {
        try {
          const readability = new Readability(document.cloneNode(true), { spec: url });
          const article = readability.parse();

          if (article && article.textContent && article.textContent.length > 50) {
            // 优先使用 meta description 作为摘要（更精炼）
            if (metaDesc && metaDesc.length >= 10 && metaDesc.length <= 300) {
              summary = metaDesc;
            } else {
              summary = article.excerpt || article.textContent.substring(0, 200).trim();
            }

            // 提取关键词
            if (typeof KeywordExtractor !== 'undefined') {
              keywords = KeywordExtractor.extractKeywords(article.textContent, 5);
            }
            // 记录正文字数（用于阅读深度雷达）
            traceMetrics.contentLength = article.textContent.length;
          } else {
            // Readability 失败，fallback 到 meta description
            summary = metaDesc || getHeadingText() || title || '动态内容页面';
            traceMetrics.contentLength = document.body?.innerText?.length || document.body?.textContent?.length || 0;
          }
        } catch (err) {
          console.log('[Trace] Readability error:', err);
          summary = metaDesc || getHeadingText() || title || '内容提取失败';
          traceMetrics.contentLength = document.body?.innerText?.length || document.body?.textContent?.length || 0;
        }
      }
    }

    // 确保摘要不为空
    if (!summary || summary.length < 5) {
      summary = title || '未命名页面';
    }

    // 截断过长摘要
    if (summary.length > 300) {
      summary = summary.substring(0, 300) + '...';
    }

    tracePageKeywords = keywords.slice(0, 5);

    const payload = {
      domain,
      url,
      title: title.substring(0, 200),
      summary,
      keywords: tracePageKeywords,
      pageType
    };

    console.log('[Trace] Content analyzed:', payload.domain, '|', payload.summary.slice(0, 40));

    // 发送给 Service Worker
    try {
      await chrome.runtime.sendMessage({
        type: 'pageContent',
        data: payload
      });
    } catch (err) {
      // Service Worker 可能未激活，静默失败
      console.log('[Trace] Send message failed (SW may be inactive):', err);
    }
  }

  // ==================== 执行 ====================

  // 空闲时执行：避免在重型页面阻塞首屏交互；不支持 requestIdleCallback 时回退 setTimeout
  function runWhenIdle(fn, timeout = 3000) {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(fn, { timeout });
    } else {
      setTimeout(fn, 300);
    }
  }

  function triggerAnalyzePage() {
    runWhenIdle(analyzePage, 3000);
  }

  // 页面完全加载后分析
  if (document.readyState === 'complete') {
    triggerAnalyzePage();
  } else {
    window.addEventListener('load', triggerAnalyzePage);
  }

  // SPA 页面：监听 URL 变化（History API），替代全量 MutationObserver
  // —— 全量监听 document subtree 在重型页面上每秒触发数十次回调，开销过大。
  let lastUrl = location.href;
  function onUrlChanged() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      // 重置阅读深度指标
      resetTraceMetrics();
      // 延迟执行，等待新页面渲染（空闲调度，避免阻塞 SPA 路由）
      setTimeout(() => runWhenIdle(analyzePage, 3000), 2000);
    }
  }

  // patch history 方法，捕获 pushState / replaceState 触发的跳转
  try {
    const wrap = (key) => {
      const orig = history[key];
      if (typeof orig !== 'function') return;
      history[key] = function (...args) {
        const ret = orig.apply(this, args);
        // 异步触发，确保应用层路由逻辑先执行
        setTimeout(onUrlChanged, 0);
        return ret;
      };
    };
    wrap('pushState');
    wrap('replaceState');
    window.addEventListener('popstate', onUrlChanged);
  } catch (e) { /* 某些沙箱环境可能禁用 history patch */ }

  // 兜底轮询：少数框架不触发 popstate / 不走 history API，每 1s 检查一次（开销极小）
  // 页面隐藏时跳过，避免后台标签无谓轮询
  setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    onUrlChanged();
  }, 1000);

  // ==================== 新增：阅读深度采集器 ====================

  function calculateScrollDepth() {
    const docHeight = document.documentElement.scrollHeight - document.documentElement.clientHeight;
    if (docHeight <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((window.scrollY / docHeight) * 100)));
  }

  // 发送阅读深度数据到后台
  function sendReadingMetrics() {
    try {
      chrome.runtime.sendMessage({
        type: 'readingMetrics',
        data: {
          scrollDepth: traceMetrics.scrollDepth,
          maxScrollDepth: traceMetrics.maxScrollDepth,
          visibleDuration: traceMetrics.visibleDuration,
          contentLength: traceMetrics.contentLength
        }
      });
    } catch (e) {
      // Service Worker 可能未激活，静默失败
    }
  }

  // 响应 background 的主动查询（比 beforeunload 推送更可靠）
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === 'getReadingMetrics') {
      if (traceMetrics.visibleStart) {
        traceMetrics.visibleDuration += Date.now() - traceMetrics.visibleStart;
        traceMetrics.visibleStart = Date.now();
      }
      sendResponse({
        scrollDepth: traceMetrics.scrollDepth,
        maxScrollDepth: traceMetrics.maxScrollDepth,
        visibleDuration: traceMetrics.visibleDuration,
        contentLength: traceMetrics.contentLength
      });
      return true;
    }
    if (request.type === 'resetReadingMetrics') {
      resetTraceMetrics();
      sendResponse({ success: true });
      return true;
    }
    if (request.type === 'isMediaPlaying') {
      sendResponse({ playing: isMediaPlaying() });
      return true;
    }
  });

  // 滚动监听（节流 500ms）
  let scrollThrottle = null;
  window.addEventListener('scroll', () => {
    if (scrollThrottle) return;
    scrollThrottle = setTimeout(() => {
      scrollThrottle = null;
      const depth = calculateScrollDepth();
      traceMetrics.scrollDepth = depth;
      traceMetrics.maxScrollDepth = Math.max(traceMetrics.maxScrollDepth, depth);
    }, 500);
  });

  // 可见性监听
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      traceMetrics.visibleStart = Date.now();
    } else if (traceMetrics.visibleStart) {
      traceMetrics.visibleDuration += Date.now() - traceMetrics.visibleStart;
      traceMetrics.visibleStart = null;
    }
    // 页面变为 hidden 时立即回传（切换标签页场景）
    if (document.visibilityState === 'hidden') {
      sendReadingMetrics();
    }
  });

  // 定时回传（每 30 秒），避免长时间停留后数据丢失
  setInterval(() => {
    sendReadingMetrics();
  }, 30000);

  // 页面卸载前回传阅读深度数据（兜底）
  window.addEventListener('beforeunload', () => {
    if (traceMetrics.visibleStart) {
      traceMetrics.visibleDuration += Date.now() - traceMetrics.visibleStart;
      traceMetrics.visibleStart = null;
    }
    sendReadingMetrics();
  });

  // pagehide 比 beforeunload 更可靠（iOS Safari 等场景）
  window.addEventListener('pagehide', () => {
    if (traceMetrics.visibleStart) {
      traceMetrics.visibleDuration += Date.now() - traceMetrics.visibleStart;
      traceMetrics.visibleStart = null;
    }
    sendReadingMetrics();
  });

  // ==================== 新增：灵感捕手 ====================

  // 判断当前选中的文本是否来自敏感字段（密码框、输入框、文本域），
  // 这类复制可能含密码/Token，不应被灵感捕手持久化。
  function isSensitiveCopy() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      // 密码、隐藏、各类凭证输入一律视为敏感
      return type === 'password' || type === 'hidden' || type === 'pin' || type === 'otp' || type === 'search' || type === 'email' || type === 'tel' || type === 'url';
    }
    if (tag === 'textarea') return true;
    // contenteditable 区域（如富文本编辑器、网页版输入框）也跳过，常含草稿/凭证
    if (el.isContentEditable) return true;
    return false;
  }

  // 页面内 Toast 提示（自包含样式，不受宿主页面 CSS 影响）
  let _traceToastTimer = null;
  function showTraceToast(message, type) {
    // 移除已有 toast
    const existing = document.getElementById('trace-snippet-toast');
    if (existing) existing.remove();
    if (_traceToastTimer) { clearTimeout(_traceToastTimer); _traceToastTimer = null; }

    const toast = document.createElement('div');
    toast.id = 'trace-snippet-toast';
    // 主色随类型变化
    const accent = type === 'duplicate' ? '#a78bfa' : '#facc15';
    toast.style.cssText = [
      'position:fixed', 'bottom:24px', 'right:24px', 'z-index:2147483647',
      'display:flex', 'align-items:center', 'gap:8px',
      'padding:10px 16px', 'border-radius:10px',
      'font-size:13px', 'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
      'color:#1a1a1a', 'background:#ffffff',
      'box-shadow:0 4px 20px rgba(0,0,0,0.15)',
      'border-left:3px solid ' + accent,
      'opacity:0', 'transform:translateY(8px)',
      'transition:opacity 0.25s,transform 0.25s',
      'pointer-events:none', 'max-width:320px',
      'line-height:1.4'
    ].join(';') + ';';

    // 小图标点
    const dot = document.createElement('span');
    dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:' + accent + ';flex-shrink:0';
    toast.appendChild(dot);

    const text = document.createElement('span');
    text.textContent = message;
    toast.appendChild(text);

    document.body.appendChild(toast);

    // 入场动画
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });

    // 2 秒后淡出移除
    _traceToastTimer = setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      setTimeout(() => toast.remove(), 300);
    }, 2000);
  }

  document.addEventListener('copy', async () => {
    try {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local || !chrome.runtime || !chrome.runtime.id) {
        return;
      }

      // 敏感字段复制一律忽略（隐私：不持久化密码/Token）
      if (isSensitiveCopy()) return;

      const result = await chrome.storage.local.get(['captureSnippets']);
      if (result.captureSnippets !== true) {
        return;
      }

      const text = window.getSelection().toString().trim();
      if (!text || text.length < 3) {
        return;
      }

      const snippet = text.length > 200 ? text.substring(0, 200) + '...' : text;

      const resp = await chrome.runtime.sendMessage({
        type: 'snippetCopied',
        data: {
          text: snippet,
          domain: getDomain(location.href),
          url: location.href,
          title: document.title,
          keywords: tracePageKeywords || []
        }
      });
      // 根据返回结果显示 Toast
      if (resp && resp.success && resp.duplicate) {
        showTraceToast('灵感碎片已存在，未重复摘录', 'duplicate');
      } else if (resp && resp.success) {
        showTraceToast('灵感碎片已摘录', 'success');
      }
      console.log('[Trace] Snippet captured:', snippet.slice(0, 40));
    } catch (err) {
      if (err.message && err.message.includes('Extension context invalidated')) {
        return;
      }
      console.error('[Trace] Snippet capture error:', err);
    }
  });

})();
