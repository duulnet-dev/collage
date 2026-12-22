/* 기기 저장소(IndexedDB): 사진 원본, 현재 작업, 작품 목록 — 먼저 기기에 저장하고 드라이브는 뒤에서 맞춤 */
'use strict';
const Store = (() => {
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('sunmyeong-collage', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('images')) d.createObjectStore('images', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  const tx = async (store, mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode), s = t.objectStore(store); let out;
      const q = fn(s); if (q) q.onsuccess = () => { out = q.result; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  };
  return {
    putImage: (rec) => tx('images', 'readwrite', (s) => s.put(rec)),
    getImage: (id) => tx('images', 'readonly', (s) => s.get(id)),
    allImages: () => tx('images', 'readonly', (s) => s.getAll()),
    delImage: (id) => tx('images', 'readwrite', (s) => s.delete(id)),
    get: (k) => tx('kv', 'readonly', (s) => s.get(k)),
    set: (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k)),
  };
})();
