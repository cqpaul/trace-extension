/**
 * 轻量级关键词提取器（中文 + 英文）
 * 基于词频统计 + 长度加权 + 停用词过滤，无外部依赖
 *
 * 注意：本模块不是标准 TF-IDF 算法，未实现逆文档频率（IDF）计算。
 * 中文分词采用 n-gram 滑动窗口（2-4 元词），会产生部分噪声子串，
 * 通过停用词表和长度加权缓解。适用于浏览器扩展内的轻量关键词提取场景。
 * 如需更精确的中文分词和关键词提取，建议引入 jieba 等成熟分词库。
 */

(function (global) {
  'use strict';

  // 中文常见停用词
  const STOP_WORDS = new Set([
    '的', '了', '在', '是', '我', '有', '和', '就', '不', '人', '都', '一', '一个', '上', '也', '很', '到', '说', '要', '去', '你', '会', '着', '没有', '看', '好', '自己', '这', '那', '之', '与', '及', '等', '或', '但', '而', '因', '于', '被', '把', '从', '向', '为', '以', '能', '可', '得', '让', '对', '给', '还', '比', '当', '同', '由', '将', '并', '已', '又', '更', '最', '却', '它', '她', '他', '我们', '你们', '他们', '什么', '怎么', '这样', '这里', '那里', '然后', '因为', '所以', '如果', '虽然', '但是', '或者', '还是', '可以', '就是', '这种', '那个', '这个', '一些', '进行', '通过', '需要', '使用', '根据', '关于', '其中', '作为', '时候', '方面', '情况', '问题', '部分', '起来', '一下', '一种', '这些', '那些', '它们', '她们',
    // 英文停用词
    'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on', 'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say', 'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what', 'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make', 'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take', 'people', 'into', 'year', 'your', 'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only', 'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two', 'how', 'our', 'work', 'first', 'well', 'way', 'even', 'new', 'want', 'because', 'any', 'these', 'give', 'day', 'most', 'us', 'is', 'are', 'was', 'were', 'been', 'has', 'had', 'did', 'does', 'doing', 'done'
  ]);

  /**
   * 分词：英文按空格+正则提取，中文用 n-gram 滑动窗口（2-4 元词）
   * 注意：n-gram 会产生部分无意义子串，通过停用词过滤和去重缓解
   */
  function tokenize(text) {
    const tokens = [];
    // 清理文本
    const cleaned = text
      .replace(/[\n\r\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // 英文分词
    const enWords = cleaned.match(/[a-zA-Z]{2,}/g) || [];
    enWords.forEach(w => tokens.push(w.toLowerCase()));

    // 中文分词：提取连续中文字符，然后用滑动窗口生成 2-4 元词
    const cnText = cleaned.replace(/[^\u4e00-\u9fa5]/g, '');
    for (let n = 2; n <= 4; n++) {
      for (let i = 0; i <= cnText.length - n; i++) {
        tokens.push(cnText.slice(i, i + n));
      }
    }

    return tokens;
  }

  /**
   * 提取关键词
   * @param {string} text - 输入文本
   * @param {number} topN - 返回关键词数量
   * @returns {string[]} - 关键词数组
   */
  function extractKeywords(text, topN = 5) {
    if (!text || text.length < 10) return [];

    const tokens = tokenize(text);
    const freq = {};

    tokens.forEach(token => {
      if (STOP_WORDS.has(token) || token.length < 2) return;
      // 过滤纯数字
      if (/^\d+$/.test(token)) return;
      freq[token] = (freq[token] || 0) + 1;
    });

    // 按词频排序，对短词适当降权
    const scored = Object.entries(freq).map(([word, count]) => {
      let score = count;
      // 长度奖励：2字词权重1，3字1.2，4字1.5
      if (word.length >= 4) score *= 1.5;
      else if (word.length === 3) score *= 1.2;
      return { word, score };
    });

    scored.sort((a, b) => b.score - a.score);

    // 去重：避免包含关系（如"人工智能"和"智能"同时出现）
    const result = [];
    for (const item of scored) {
      const isSubsumed = result.some(r => r.word.includes(item.word) || item.word.includes(r.word));
      if (!isSubsumed || result.length < topN) {
        result.push(item);
      }
      if (result.length >= topN) break;
    }

    return result.map(r => r.word);
  }

  // 暴露到全局
  global.KeywordExtractor = { extractKeywords, tokenize, STOP_WORDS };

})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
