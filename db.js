// 书架数据只保存在本机浏览器的 IndexedDB 中
const DB = (() => {
  let conn;
  const open = () => conn ??= new Promise((ok, no) => {
    const r = indexedDB.open('paper-reader', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('meta', { keyPath: 'id' });
      r.result.createObjectStore('body', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const run = async (stores, mode, fn) => {
    const db = await open();
    return new Promise((ok, no) => {
      const tx = db.transaction(stores, mode);
      const req = fn(tx);
      tx.oncomplete = () => ok(req?.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  };
  return {
    list: () => run(['meta'], 'readonly', t => t.objectStore('meta').getAll()),
    meta: id => run(['meta'], 'readonly', t => t.objectStore('meta').get(id)),
    body: id => run(['body'], 'readonly', t => t.objectStore('body').get(id)),
    saveMeta: m => run(['meta'], 'readwrite', t => t.objectStore('meta').put(m)),
    save: (m, body) => run(['meta', 'body'], 'readwrite', t => {
      t.objectStore('meta').put(m);
      t.objectStore('body').put({ id: m.id, ...body });
    }),
    remove: id => run(['meta', 'body'], 'readwrite', t => {
      t.objectStore('meta').delete(id);
      t.objectStore('body').delete(id);
    }),
  };
})();
