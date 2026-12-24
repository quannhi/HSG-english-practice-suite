const DB_NAME = 'hsg-english-arena';
const DB_VERSION = 1;
const stores = ['exams', 'attempts', 'drafts', 'recordings', 'sessions', 'settings', 'review'];

let connection;
export function openDb() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of stores) {
        if (!db.objectStoreNames.contains(name)) {
          const keyPath = name === 'settings' ? 'key' : 'id';
          const store = db.createObjectStore(name, { keyPath });
          if (name === 'attempts') { store.createIndex('examId', 'examId'); store.createIndex('startedAt', 'startedAt'); }
          if (name === 'recordings') { store.createIndex('taskId', 'taskId'); store.createIndex('createdAt', 'createdAt'); }
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local database'));
    request.onblocked = () => reject(new Error('Database upgrade is blocked by another open Arena tab. Close the older tab and reload.'));
  });
  return connection;
}

export async function all(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []); req.onerror = () => reject(req.error);
  });
}
export async function get(storeName, id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).get(id);
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
export async function put(storeName, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve(value); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
export async function remove(storeName, id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite'); tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}
export async function replaceAll(storeName, values) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite'); const store = tx.objectStore(storeName); store.clear();
    for (const value of values) store.put(value);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
export async function clearStore(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite'); tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}
export async function replaceMany(data) {
  const db = await openDb(); const names = Object.keys(data);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    for (const name of names) { const store=tx.objectStore(name); store.clear(); for (const value of data[name] || []) store.put(value); }
    tx.oncomplete=()=>resolve(); tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error);
  });
}
export async function storageEstimate() {
  try { return await navigator.storage?.estimate?.() || null; } catch { return null; }
}
