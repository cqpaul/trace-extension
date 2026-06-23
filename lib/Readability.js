/**
 * Readability.js 简化版
 * 基于文本密度算法提取网页正文
 * 兼容 Mozilla Readability 基本接口
 */

(function (global) {
  'use strict';

  const TAGS_TO_REMOVE = [
    'script', 'style', 'nav', 'header', 'footer', 'aside',
    'iframe', 'form', 'noscript', 'svg', 'canvas', 'button',
    'input', 'textarea', 'select', 'label', 'ad', 'advertisement'
  ];

  const POSITIVE_ATTRIBUTES = /article|body|content|entry|hentry|h-entry|main|page|pagination|post|text|blog|story/;
  const NEGATIVE_ATTRIBUTES = /-ad-|hidden|^hid$| banner|combx|comment|community|disqus|extra|foot|header|menu|remark|rss|shoutbox|sidebar|sponsor|ad-break|agegate|pagination|pager|popup|yom-remote/;

  class Readability {
    constructor(doc, uri) {
      this._doc = doc;
      this._uri = uri || {};
    }

    parse() {
      const doc = this._doc.cloneNode(true);
      this._prepDocument(doc);

      const articleTitle = this._getArticleTitle(doc);
      const articleContent = this._grabArticle(doc);

      if (!articleContent) {
        return {
          title: articleTitle,
          content: '',
          textContent: '',
          length: 0,
          excerpt: ''
        };
      }

      const textContent = articleContent.textContent || '';
      const excerpt = this._getExcerpt(textContent);

      return {
        title: articleTitle,
        content: articleContent.innerHTML || '',
        textContent: textContent.trim(),
        length: textContent.length,
        excerpt: excerpt
      };
    }

    _prepDocument(doc) {
      // 移除不相关标签
      TAGS_TO_REMOVE.forEach(tag => {
        const elements = doc.querySelectorAll(tag);
        elements.forEach(el => {
          if (el.parentNode) el.parentNode.removeChild(el);
        });
      });

      // 移除 class/id 匹配负向模式的元素
      const allEls = doc.querySelectorAll('*');
      allEls.forEach(el => {
        const cls = (el.getAttribute('class') || '') + ' ' + (el.getAttribute('id') || '');
        if (NEGATIVE_ATTRIBUTES.test(cls)) {
          if (el.parentNode) el.parentNode.removeChild(el);
        }
      });
    }

    _getArticleTitle(doc) {
      let title = '';
      const ogTitle = doc.querySelector('meta[property="og:title"]');
      if (ogTitle) title = ogTitle.getAttribute('content') || '';

      if (!title) {
        const twitterTitle = doc.querySelector('meta[name="twitter:title"]');
        if (twitterTitle) title = twitterTitle.getAttribute('content') || '';
      }

      if (!title) {
        title = doc.title || '';
      }

      // 清理常见后缀
      title = title.replace(/\s*[\|\-–—]\s*.+$/, '').trim();
      return title;
    }

    _grabArticle(doc) {
      const candidates = [];
      const nodes = doc.querySelectorAll('p, pre, article, section, div, td');

      nodes.forEach(node => {
        const text = node.textContent || '';
        const textLength = text.trim().length;
        if (textLength < 25) return;

        const links = node.querySelectorAll('a');
        let linkLength = 0;
        links.forEach(a => linkLength += (a.textContent || '').length);

        const linkDensity = linkLength / textLength;
        if (linkDensity > 0.4) return;

        const score = this._scoreNode(node, textLength, linkDensity);
        candidates.push({ node, score });
      });

      if (candidates.length === 0) {
        // fallback：找包含最多文本的 body 或 div
        const body = doc.body;
        if (body && body.textContent.trim().length > 100) {
          return body;
        }
        return null;
      }

      candidates.sort((a, b) => b.score - a.score);
      let bestNode = candidates[0].node;

      // 如果最佳节点太小，尝试取父节点
      let parent = bestNode.parentNode;
      while (parent && parent !== doc.body) {
        const parentText = (parent.textContent || '').trim().length;
        const bestText = (bestNode.textContent || '').trim().length;
        if (parentText > bestText * 1.2 && parentText < bestText * 3) {
          bestNode = parent;
          parent = parent.parentNode;
        } else {
          break;
        }
      }

      return bestNode;
    }

    _scoreNode(node, textLength, linkDensity) {
      let score = textLength;

      const tagName = node.tagName.toLowerCase();
      if (tagName === 'article' || tagName === 'main') score *= 2;
      else if (tagName === 'section') score *= 1.5;
      else if (tagName === 'div') score *= 1.0;
      else if (tagName === 'p' || tagName === 'pre') score *= 1.3;
      else if (tagName === 'td') score *= 0.8;

      // class/id 加成
      const cls = (node.getAttribute('class') || '') + ' ' + (node.getAttribute('id') || '');
      if (POSITIVE_ATTRIBUTES.test(cls)) score *= 1.5;
      if (NEGATIVE_ATTRIBUTES.test(cls)) score *= 0.3;

      // 链接密度惩罚
      score *= (1 - linkDensity * 0.5);

      // 段落数加成
      const paragraphs = node.querySelectorAll('p');
      if (paragraphs.length >= 3) score *= 1.2;

      // 逗号/句号密度（中文/英文文章特征）
      const text = node.textContent || '';
      const punctCount = (text.match(/[，。！？.,;!?]/g) || []).length;
      if (punctCount > textLength * 0.05) score *= 1.1;

      return score;
    }

    _getExcerpt(text) {
      if (!text) return '';
      const maxLen = 200;
      if (text.length <= maxLen) return text;
      return text.substring(0, maxLen).replace(/\s+$/g, '') + '...';
    }
  }

  global.Readability = Readability;

})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
