import { DB_NAME, SCHEMA_VERSION } from '../core/constants.js';
import { inferAccountKind } from './migrations.js';

export const STORES = Object.freeze({
  TRANSACTIONS: 'transactions',
  ACCOUNTS: 'accounts',
  CATEGORIES: 'categories',
  BUDGETS: 'budgets',
  GOALS: 'goals',
  RECURRING: 'recurring',
  LEARNED_RULES: 'learnedRules',
  SETTINGS: 'settings',
});

let dbPromise = null;

export function openDatabase() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no está disponible en este navegador.'));
      return;
    }

    const req = indexedDB.open(DB_NAME, SCHEMA_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      const upgradeTx = event.target.transaction;

      let txStore;
      if (!db.objectStoreNames.contains(STORES.TRANSACTIONS)) {
        txStore = db.createObjectStore(STORES.TRANSACTIONS, { keyPath: 'id' });
        txStore.createIndex('date', 'date', { unique: false });
        txStore.createIndex('type', 'type', { unique: false });
        txStore.createIndex('categoryId', 'categoryId', { unique: false });
        txStore.createIndex('accountId', 'accountId', { unique: false });
        txStore.createIndex('toAccountId', 'toAccountId', { unique: false });
      } else {
        txStore = upgradeTx.objectStore(STORES.TRANSACTIONS);
        if (!txStore.indexNames.contains('toAccountId')) {
          txStore.createIndex('toAccountId', 'toAccountId', { unique: false });
        }
      }

      if (!db.objectStoreNames.contains(STORES.ACCOUNTS)) {
        db.createObjectStore(STORES.ACCOUNTS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.CATEGORIES)) {
        db.createObjectStore(STORES.CATEGORIES, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.BUDGETS)) {
        db.createObjectStore(STORES.BUDGETS, { keyPath: 'categoryId' });
      }

      if (!db.objectStoreNames.contains(STORES.GOALS)) {
        db.createObjectStore(STORES.GOALS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.RECURRING)) {
        db.createObjectStore(STORES.RECURRING, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.LEARNED_RULES)) {
        db.createObjectStore(STORES.LEARNED_RULES, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: 'id' });
      }

      // v1 -> v2 in-place normalization preserving all existing records
      if (event.oldVersion > 0 && event.oldVersion < 2 && db.objectStoreNames.contains(STORES.ACCOUNTS)) {
        const accStore = upgradeTx.objectStore(STORES.ACCOUNTS);
        const cursorReq = accStore.openCursor();
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) return;
          const val = cursor.value;
          const next = {
            ...val,
            kind: inferAccountKind(val),
            hidden: Boolean(val.hidden),
          };
          cursor.update(next);
          cursor.continue();
        };
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('No se pudo abrir la base de datos local.'));
    };
  });

  return dbPromise;
}

function runTx(db, storeNames, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    let result;
    try {
      result = fn(tx);
    } catch (err) {
      tx.abort();
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error('Error al acceder al almacenamiento local.'));
    tx.onabort = () => reject(tx.error || new Error('Operación cancelada en el almacenamiento local.'));
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAll(storeName) {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const req = tx.objectStore(storeName).getAll();
  return reqToPromise(req);
}

export async function getByKey(storeName, key) {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const req = tx.objectStore(storeName).get(key);
  return reqToPromise(req);
}

export async function putOne(storeName, item) {
  const db = await openDatabase();
  await runTx(db, [storeName], 'readwrite', (tx) => {
    tx.objectStore(storeName).put(item);
  });
  return item;
}

export async function putMany(storeName, items) {
  if (!Array.isArray(items) || items.length === 0) return;
  const db = await openDatabase();
  await runTx(db, [storeName], 'readwrite', (tx) => {
    const store = tx.objectStore(storeName);
    for (const item of items) {
      store.put(item);
    }
  });
}

export async function deleteByKey(storeName, key) {
  const db = await openDatabase();
  await runTx(db, [storeName], 'readwrite', (tx) => {
    tx.objectStore(storeName).delete(key);
  });
}

export async function clearStore(storeName) {
  const db = await openDatabase();
  await runTx(db, [storeName], 'readwrite', (tx) => {
    tx.objectStore(storeName).clear();
  });
}

export async function replaceStoresAtomic(storeDataMap) {
  const storeNames = Object.keys(storeDataMap);
  const db = await openDatabase();
  await runTx(db, storeNames, 'readwrite', (tx) => {
    for (const name of storeNames) {
      const store = tx.objectStore(name);
      store.clear();
      const items = storeDataMap[name] || [];
      for (const item of items) {
        store.put(item);
      }
    }
  });
}

export async function mergeStoresAtomic(storeDataMap) {
  const storeNames = Object.keys(storeDataMap);
  if (storeNames.length === 0) return;
  const db = await openDatabase();
  await runTx(db, storeNames, 'readwrite', (tx) => {
    for (const name of storeNames) {
      const store = tx.objectStore(name);
      const items = storeDataMap[name] || [];
      for (const item of items) {
        store.put(item);
      }
    }
  });
}
