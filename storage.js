/* Local-only persistence: IndexedDB for conversations and images, localStorage for preferences. */
(function (AG) {
  const DB_NAME = "adultgpt", STORE = "conversations", IMG_STORE = "images", DB_VERSION = 2;
  let dbPromise = null;
  const memory = new Map();    // fallback when IndexedDB is unavailable (e.g. some private modes)
  const memImages = new Map(); // images that couldn't be written to IndexedDB (kept for this session only)
  let memoryMode = false;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
        if (!db.objectStoreNames.contains(IMG_STORE)) db.createObjectStore(IMG_STORE, { keyPath: "id" }).createIndex("convId", "convId", { unique: false });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      /* Another open tab still holds the old schema: give it a few seconds to close before giving up. */
      req.onblocked = () => setTimeout(() => reject(new Error("blocked")), 5000);
    }).catch(() => { memoryMode = true; return null; });
    return dbPromise;
  }

  function run(store, mode, action) {
    return openDb().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      let request;
      try { request = action(tx.objectStore(store)); } catch (err) { try { tx.abort(); } catch (e) { /* already done */ } reject(err); return; }
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
    }));
  }

  const conversations = {
    async getAll() { const db = await openDb(); return db ? run(STORE, "readonly", (s) => s.getAll()) : [...memory.values()]; },
    async save(conv) { const db = await openDb(); if (!db) { memory.set(conv.id, conv); return; } await run(STORE, "readwrite", (s) => s.put(conv)); },
    async remove(id) { const db = await openDb(); if (!db) { memory.delete(id); return; } await run(STORE, "readwrite", (s) => s.delete(id)); },
    async clear() { const db = await openDb(); if (!db) { memory.clear(); return; } await run(STORE, "readwrite", (s) => s.clear()); },
    isMemoryOnly() { return memoryMode; }
  };

  /* Image blobs (uploaded, generated, edited). Records: { id, convId, kind, mime, blob, width, height, size, createdAt }.
     put() never throws: it resolves { saved: true } or { saved: false, reason: "quota" | "unavailable" | "error" },
     and in the unsaved case the image is still served from memory for this session so nothing is silently lost. */
  const images = {
    async put(rec) {
      const db = await openDb();
      if (!db) { memImages.set(rec.id, rec); return { saved: false, reason: "unavailable" }; }
      try { await run(IMG_STORE, "readwrite", (s) => s.put(rec)); memImages.delete(rec.id); return { saved: true }; }
      catch (err) {
        memImages.set(rec.id, rec);
        const quota = !!err && (err.name === "QuotaExceededError" || err.code === 22);
        return { saved: false, reason: quota ? "quota" : "error" };
      }
    },
    async get(id) {
      if (memImages.has(id)) return memImages.get(id);
      const db = await openDb();
      if (!db) return undefined;
      try { return await run(IMG_STORE, "readonly", (s) => s.get(id)); } catch (e) { return undefined; }
    },
    async remove(id) {
      memImages.delete(id);
      const db = await openDb();
      if (db) await run(IMG_STORE, "readwrite", (s) => s.delete(id)).catch(() => {});
    },
    async removeByConv(convId) {
      for (const [id, rec] of [...memImages]) if (rec.convId === convId) memImages.delete(id);
      const db = await openDb();
      if (!db) return;
      await run(IMG_STORE, "readwrite", (s) => {
        const req = s.index("convId").openKeyCursor(IDBKeyRange.only(convId));
        req.onsuccess = () => { const cur = req.result; if (cur) { s.delete(cur.primaryKey); cur.continue(); } };
        return req;
      }).catch(() => {});
    },
    async clear() {
      memImages.clear();
      const db = await openDb();
      if (db) await run(IMG_STORE, "readwrite", (s) => s.clear()).catch(() => {});
    }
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

  AG.storage = { conversations, images, prefs, requestPersistence };
})(window.AG);
