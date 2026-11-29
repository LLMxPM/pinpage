// 功能：从宿主保留的同源资源回填页面数据并导航到入口。
(async () => {
  const target = '/' + (new URLSearchParams(location.search).get('entry') || 'index.html');
  // 把快照的 Base64 字段还原为 ArrayBuffer。
  const toBuffer = (text) => {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes.buffer;
  };
  // 递归还原采集时标注的数据类型与对象。
  const decode = (value) => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(decode);
    const tag = value.$t;
    if (tag === 'date') return new Date(value.v);
    if (tag === 'number') return Number(value.v);
    if (tag === 'bigint') return BigInt(value.v);
    if (tag === 'undefined') return undefined;
    if (tag === 'buffer') return toBuffer(value.v);
    if (tag === 'typed') return new (window[value.c] || Uint8Array)(toBuffer(value.v));
    if (tag === 'blob') return new Blob([toBuffer(value.v)], { type: value.m || '' });
    if (tag === 'regexp') return new RegExp(value.v, value.f);
    if (tag === 'unsupported') return undefined;
    if (tag === 'obj') {
      const result = {};
      for (const key of Object.keys(value.v || {})) result[key] = decode(value.v[key]);
      return result;
    }
    const result = {};
    for (const key of Object.keys(value)) result[key] = decode(value[key]);
    return result;
  };
  // 在版本升级事务中重建表和索引，再逐表回填记录。
  const restoreDatabase = async (info) => {
    if (!info || !info.name || !info.version) return;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(info.name, info.version);
      request.onupgradeneeded = () => {
        const handle = request.result;
        for (const store of info.stores || []) {
          const storeTarget = handle.objectStoreNames.contains(store.name)
            ? request.transaction.objectStore(store.name)
            : handle.createObjectStore(store.name, {
                keyPath: store.keyPath === undefined ? null : store.keyPath,
                autoIncrement: Boolean(store.autoIncrement)
              });
          for (const index of store.indexes || []) {
            if (storeTarget.indexNames.contains(index.name)) continue;
            try {
              storeTarget.createIndex(index.name, index.keyPath, {
                unique: Boolean(index.unique),
                multiEntry: Boolean(index.multiEntry)
              });
            } catch (error) {}
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('blocked'));
    });
    for (const store of info.stores || []) {
      if (!store.records || !store.records.length) continue;
      const transaction = db.transaction(store.name, 'readwrite');
      const handle = transaction.objectStore(store.name);
      for (const record of store.records) {
        if (store.keyPath === null || store.keyPath === undefined) {
          handle.put(decode(record.value), decode(record.key));
        } else {
          handle.put(decode(record.value));
        }
      }
      await new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    }
    db.close();
  };
  try {
    const response = await fetch('/__pinpage__/data.json', { cache: 'no-store' });
    if (response.ok) {
      const info = await response.json();
      const payload = info.payload || {};
      for (const [key, value] of Object.entries(payload.localStorage || {})) {
        if (typeof value === 'string') localStorage.setItem(key, value);
      }
      for (const [key, value] of Object.entries(payload.sessionStorage || {})) {
        if (typeof value === 'string') sessionStorage.setItem(key, value);
      }
      for (const database of payload.indexedDB || []) {
        try {
          await restoreDatabase(database);
        } catch (error) {}
      }
    }
  } catch (error) {
  } finally {
    location.replace(target);
  }
})();
