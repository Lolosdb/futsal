(function (global) {
  'use strict';

  const DB_NAME = 'futsal_live_db';
  const DB_VERSION = 1;
  const STORES = ['settings', 'players', 'matches', 'events'];

  let dbInstance = null;
  let openPromise = null;

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    if (openPromise) return openPromise;
    openPromise = new Promise((resolve, reject) => {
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
      request.onblocked = () => {
        openPromise = null;
        reject(new Error('La base de datos está bloqueada por otra pestaña abierta.'));
      };
      request.onsuccess = (event) => {
        dbInstance = event.target.result;
        openPromise = null;
        dbInstance.onclose = () => {
          dbInstance = null;
        };
        dbInstance.onversionchange = () => {
          try {
            dbInstance.close();
          } catch (_err) {
            // Ignorar
          }
          dbInstance = null;
        };
        resolve(dbInstance);
      };
      request.onerror = () => {
        openPromise = null;
        reject(request.error);
      };
    });
    return openPromise;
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
          tx.onabort = () => reject(tx.error || new DOMException('Transacción cancelada', 'AbortError'));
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
          tx.onabort = () => reject(tx.error || new DOMException('Lectura cancelada', 'AbortError'));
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
          tx.onabort = () => reject(tx.error || new DOMException('Lectura cancelada', 'AbortError'));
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
          tx.onabort = () => reject(tx.error || new DOMException('Lectura cancelada', 'AbortError'));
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

  function importAll(data, options) {
    if (!data || data.app !== 'FutsalLive') {
      return Promise.reject(new Error('El archivo JSON no corresponde a una copia válida de FutsalLive.'));
    }
    if (data.version !== undefined && Number(data.version) !== 1) {
      return Promise.reject(new Error(`Versión de copia no compatible (${data.version}).`));
    }
    const listFields = ['settings', 'players', 'matches', 'events'];
    for (const field of listFields) {
      if (data[field] !== undefined && !Array.isArray(data[field])) {
        return Promise.reject(new Error(`El campo "${field}" del archivo JSON no tiene un formato válido.`));
      }
    }

    const validSettings = (data.settings || []).filter((item) => item && typeof item === 'object' && item.id === 'main');
    const validPlayers = (data.players || []).filter(
      (item) => item && typeof item === 'object' && typeof item.id === 'string' && item.id && typeof item.name === 'string'
    );
    const validMatches = (data.matches || []).filter(
      (item) => item && typeof item === 'object' && typeof item.id === 'string' && item.id && item.liveState && typeof item.liveState === 'object'
    );
    const matchIds = new Set(validMatches.map((m) => m.id));
    const validEvents = (data.events || []).filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        item.id &&
        typeof item.matchId === 'string' &&
        matchIds.has(item.matchId)
    );

    const hasAnyData =
      validSettings.length > 0 || validPlayers.length > 0 || validMatches.length > 0 || validEvents.length > 0;
    if (!hasAnyData && !(options && options.allowEmpty === true)) {
      return Promise.reject(new Error('La copia no contiene registros válidos para restaurar.'));
    }

    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORES, 'readwrite');
          STORES.forEach((name) => tx.objectStore(name).clear());

          validSettings.forEach((item) => tx.objectStore('settings').put(item));
          validPlayers.forEach((item) => tx.objectStore('players').put(item));
          validMatches.forEach((item) => tx.objectStore('matches').put(item));
          validEvents.forEach((item) => tx.objectStore('events').put(item));

          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error || new DOMException('Importación cancelada', 'AbortError'));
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
