const DB = "xy-colour", VERSION = 1;
let dbp;
function db() {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = () => { for (const s of ["kv", "files", "backups"]) r.result.createObjectStore(s); };
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
  return dbp;
}
async function op(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error("storage refused the write"));
  });
}
export const get = (key, store = "kv") => op(store, "readonly", (s) => s.get(key));
export const put = (key, value, store = "kv") => op(store, "readwrite", (s) => s.put(value, key));
export const del = (key, store = "kv") => op(store, "readwrite", (s) => s.delete(key));
export const keys = (store) => op(store, "readonly", (s) => s.getAllKeys());
