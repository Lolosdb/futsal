(function (global) {
  'use strict';

  const DB_NAME = 'futsal_live_db';
  const DB_VERSION = 1;
  const STORES = ['settings', 'players', 'matches', 'events'];

  let dbInstance = null;

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('players')) {
          db.createObjectStore('players', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('matches')) {
          db.createObjectStore('matches', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('events')) {
          const evStore = db.createObjectStore('events', { keyPath: 'id' });
          evStore.createIndex('by_match', 'matchId', { unique: false });
        }
      };
      request.onsuccess = (event) => {
        dbInstance = event.target.result;
        resolve(dbInstance);
      };
      request.onerror = () => reject(request.error);
    });
  }

  function withStore(storeName, mode, callback) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const store = tx.objectStore(storeName);
          const result = callback(store);
          tx.oncomplete = () => resolve(result && result.result !== undefined ? result.result : result);
          tx.onerror = () => reject(tx.error);
        })
    );
  }

  function getAll(storeName) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function getById(storeName, id) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function put(storeName, value) {
    return withStore(storeName, 'readwrite', (store) => store.put(value));
  }

  function remove(storeName, id) {
    return withStore(storeName, 'readwrite', (store) => store.delete(id));
  }

  function getEventsByMatch(matchId) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction('events', 'readonly');
          const idx = tx.objectStore('events').index('by_match');
          const req = idx.getAll(matchId);
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function exportAll() {
    return Promise.all([
      getAll('settings'),
      getAll('players'),
      getAll('matches'),
      getAll('events')
    ]).then(([settings, players, matches, events]) => ({
      app: 'FutsalLive',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings,
      players,
      matches,
      events
    }));
  }

  function importAll(data) {
    if (!data || data.app !== 'FutsalLive') {
      return Promise.reject(new Error('El archivo JSON no corresponde a una copia válida de FutsalLive.'));
    }
    const listFields = ['settings', 'players', 'matches', 'events'];
    for (const field of listFields) {
      if (data[field] !== undefined && !Array.isArray(data[field])) {
        return Promise.reject(new Error(`El campo "${field}" del archivo JSON no tiene un formato válido.`));
      }
    }
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORES, 'readwrite');
          STORES.forEach((name) => tx.objectStore(name).clear());

          (data.settings || []).forEach((item) => item && item.id && tx.objectStore('settings').put(item));
          (data.players || []).forEach((item) => item && item.id && tx.objectStore('players').put(item));
          (data.matches || []).forEach((item) => item && item.id && tx.objectStore('matches').put(item));
          (data.events || []).forEach((item) => item && item.id && tx.objectStore('events').put(item));

          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
        })
    );
  }

  global.FutsalDB = {
    openDB,
    getAll,
    getById,
    put,
    remove,
    getEventsByMatch,
    exportAll,
    importAll
  };
})(window);
