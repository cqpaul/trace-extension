/**
 * TraceDB - IndexedDB Promise 封装
 * 供 Popup / Dashboard 直接使用（也可通过 background.js 消息通信）
 */

const DB_NAME = 'traceDB';
const DB_VERSION = 2;

class TraceDB {
  constructor() {
    this.db = null;
  }

  async open() {
    if (this.db) return this.db;
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        this.db = request.result;
        resolve(this.db);
      };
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

  // ---------- 聚合统计 ----------

  async getDailyStats(date) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('dailyStats', 'readonly');
      const req = tx.objectStore('dailyStats').get(date);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async getAllDailyStats() {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('dailyStats', 'readonly');
      const req = tx.objectStore('dailyStats').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  // ---------- Sessions ----------

  async getSessionsByDate(date) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('sessions', 'readonly');
      const index = tx.objectStore('sessions').index('date');
      const req = index.getAll(date);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async getSessionsByDomain(domain, limit = 100) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('sessions', 'readonly');
      const index = tx.objectStore('sessions').index('domain');
      const req = index.getAll(domain);
      req.onsuccess = () => {
        const all = req.result || [];
        resolve(all.slice(-limit));
      };
      req.onerror = () => reject(req.error);
    });
  }

  // ---------- Settings ----------

  async getSetting(key) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('settings', 'readonly');
      const req = tx.objectStore('settings').get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : undefined);
      req.onerror = () => reject(req.error);
    });
  }

  async setSetting(key, value) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // ---------- 导出 / 清理 ----------

  async exportAll() {
    const db = await this.open();
    const [sessions, dailyStats, snippets, settings] = await Promise.all([
      new Promise((resolve, reject) => {
        const tx = db.transaction('sessions', 'readonly');
        const req = tx.objectStore('sessions').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      }),
      new Promise((resolve, reject) => {
        const tx = db.transaction('dailyStats', 'readonly');
        const req = tx.objectStore('dailyStats').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      }),
      new Promise((resolve, reject) => {
        const tx = db.transaction('snippets', 'readonly');
        const req = tx.objectStore('snippets').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      }),
      new Promise((resolve, reject) => {
        const tx = db.transaction('settings', 'readonly');
        const req = tx.objectStore('settings').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      })
    ]);
    const safeSettings = settings.filter(s => s && s.key !== 'aiApiKey');
    return { sessions, dailyStats, snippets, settings: safeSettings };
  }

  async clearAll() {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['sessions', 'dailyStats'], 'readwrite');
      tx.objectStore('sessions').clear();
      tx.objectStore('dailyStats').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // ---------- 保留期内清理 ----------
  async cleanupOldData(retentionDays = 90) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - retentionDays);
    const cutoffStr = cutoff.toISOString().split('T')[0];

    const db = await this.open();
    const allKeys = await new Promise((resolve, reject) => {
      const tx = db.transaction('dailyStats', 'readonly');
      const req = tx.objectStore('dailyStats').getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });

    const toDelete = allKeys.filter(k => k < cutoffStr);
    if (toDelete.length === 0) return 0;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(['sessions', 'dailyStats'], 'readwrite');
      const sessionStore = tx.objectStore('sessions');
      const statsStore = tx.objectStore('dailyStats');
      const dateIndex = sessionStore.index('date');

      let deletedCount = 0;

      toDelete.forEach(dateKey => {
        statsStore.delete(dateKey);
        const req = dateIndex.getAllKeys(dateKey);
        req.onsuccess = () => {
          (req.result || []).forEach(id => sessionStore.delete(id));
          deletedCount += req.result ? req.result.length : 0;
        };
      });

      tx.oncomplete = () => resolve(deletedCount);
      tx.onerror = () => reject(tx.error);
    });
  }
}

// 全局暴露
if (typeof window !== 'undefined') window.TraceDB = TraceDB;
if (typeof self !== 'undefined') self.TraceDB = TraceDB;
if (typeof globalThis !== 'undefined') globalThis.TraceDB = TraceDB;
