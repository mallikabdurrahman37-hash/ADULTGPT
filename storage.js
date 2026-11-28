/* Local-only persistence: IndexedDB for conversations, localStorage for preferences. */
(function (AG) {
  const DB_NAME = "adultgpt", STORE = "conversations";
  let dbPromise = null;
  const memory = new Map(); // fallback when IndexedDB is unavailable (e.g. some private modes)
  let memoryMode = false;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error("blocked"));
    }).catch(() => { memoryMode = true; return null; });
    return dbPromise;
  }

  function run(mode, action) {
    return openDb().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
    }));
  }

  const conversations = {
    async getAll() { const db = await openDb(); return db ? run("readonly", (s) => s.getAll()) : [...memory.values()]; },
    async save(conv) { const db = await openDb(); if (!db) { memory.set(conv.id, conv); return; } await run("readwrite", (s) => s.put(conv)); },
    async remove(id) { const db = await openDb(); if (!db) { memory.delete(id); return; } await run("readwrite", (s) => s.delete(id)); },
    async clear() { const db = await openDb(); if (!db) { memory.clear(); return; } await run("readwrite", (s) => s.clear()); },
    isMemoryOnly() { return memoryMode; }
  };

  const PREFIX = "adultgpt.";
  const prefs = {
    get(key, fallback) { try { const v = localStorage.getItem(PREFIX + key); return v === null ? fallback : v; } catch (e) { return fallback; } },
    set(key, value) { try { localStorage.setItem(PREFIX + key, String(value)); } catch (e) { /* storage blocked */ } },
    remove(key) { try { localStorage.removeItem(PREFIX + key); } catch (e) { /* ignore */ } }
  };

  function requestPersistence() {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }

  AG.storage = { conversations, prefs, requestPersistence };
})(window.AG);
