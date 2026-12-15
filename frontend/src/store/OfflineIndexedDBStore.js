import { openDB } from 'idb';

const DB_NAME = 'asterion_nexus_offline_db';
const DB_VERSION = 1;
const SNAPSHOTS_STORE = 'procedure_snapshots';
const QUEUE_STORE = 'sync_queue';

async function getDB() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(SNAPSHOTS_STORE)) {
        db.createObjectStore(SNAPSHOTS_STORE, { keyPath: 'versionId' });
      }
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: 'idempotencyKey' });
      }
    },
  });
}

export const OfflineIndexedDBStore = {
  async cacheProcedureSnapshot(version, procedureTitle) {
    const db = await getDB();
    const record = {
      ...version,
      procedureTitle,
      cachedAt: new Date().toISOString(),
    };
    await db.put(SNAPSHOTS_STORE, record);
    return record;
  },

  async getCachedSnapshots() {
    const db = await getDB();
    return db.getAll(SNAPSHOTS_STORE);
  },

  async removeCachedSnapshot(versionId) {
    const db = await getDB();
    await db.delete(SNAPSHOTS_STORE, versionId);
  },

  async enqueueInspection(payload) {
    const db = await getDB();
    const record = {
      ...payload,
      queuedAt: new Date().toISOString(),
      status: 'PENDING',
    };
    await db.put(QUEUE_STORE, record);
    return record;
  },

  async getPendingQueue() {
    const db = await getDB();
    const all = await db.getAll(QUEUE_STORE);
    return all.filter((item) => item.status === 'PENDING');
  },

  async getAllQueueItems() {
    const db = await getDB();
    return db.getAll(QUEUE_STORE);
  },

  async markSynced(idempotencyKey) {
    const db = await getDB();
    const item = await db.get(QUEUE_STORE, idempotencyKey);
    if (item) {
      item.status = 'SYNCED';
      item.syncedAt = new Date().toISOString();
      await db.put(QUEUE_STORE, item);
    }
    return item;
  },

  async removeQueueItem(idempotencyKey) {
    const db = await getDB();
    await db.delete(QUEUE_STORE, idempotencyKey);
  },

  async clearAll() {
    const db = await getDB();
    await db.clear(SNAPSHOTS_STORE);
    await db.clear(QUEUE_STORE);
  },
};
