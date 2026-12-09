import type { KnowledgeNote, OfflineQueuedPrompt, SwarmRunRecord } from '../types/swarm';
import { computeSeedNotesToInsert, createDefaultSeedNotes } from './knowledge';

const DB_NAME = 'forge-the-swarm-db';
const DB_VERSION = 1;
const STORE_NOTES = 'notes';
const STORE_RUNS = 'runs';
const STORE_QUEUE = 'offlineQueue';
const SEED_V1_FLAG_KEY = 'forge-the-swarm:seeded-v1';
const SEED_V2_FLAG_KEY = 'forge-the-swarm:seeded-v2';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable in this browser environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NOTES)) {
        db.createObjectStore(STORE_NOTES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_RUNS)) {
        db.createObjectStore(STORE_RUNS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
  });
  return dbPromise;
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDb();
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function putInStore<T>(storeName: string, record: T): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteFromStore(storeName: string, id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadNotes(): Promise<KnowledgeNote[]> {
  const existing = await getAllFromStore<KnowledgeNote>(STORE_NOTES);
  const hasStorage = typeof localStorage !== 'undefined';
  const v1Seeded = hasStorage ? Boolean(localStorage.getItem(SEED_V1_FLAG_KEY)) : false;
  const v2Seeded = hasStorage ? Boolean(localStorage.getItem(SEED_V2_FLAG_KEY)) : false;

  const toInsert = computeSeedNotesToInsert(existing, { v1Seeded, v2Seeded });

  if (toInsert.length > 0) {
    try {
      for (const note of toInsert) {
        await putInStore(STORE_NOTES, note);
      }
      if (hasStorage) {
        localStorage.setItem(SEED_V1_FLAG_KEY, '1');
        localStorage.setItem(SEED_V2_FLAG_KEY, '1');
      }
      return [...existing, ...toInsert].sort((a, b) => b.updatedAt - a.updatedAt);
    } catch {
      const fallback = existing.length > 0 ? [...existing, ...toInsert] : createDefaultSeedNotes();
      return fallback.sort((a, b) => b.updatedAt - a.updatedAt);
    }
  }

  if (hasStorage && !v2Seeded) {
    localStorage.setItem(SEED_V1_FLAG_KEY, '1');
    localStorage.setItem(SEED_V2_FLAG_KEY, '1');
  }

  return existing.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveNote(note: KnowledgeNote): Promise<void> {
  await putInStore(STORE_NOTES, note);
}

export async function deleteNote(id: string): Promise<void> {
  await deleteFromStore(STORE_NOTES, id);
}

export async function loadRuns(): Promise<SwarmRunRecord[]> {
  const runs = await getAllFromStore<SwarmRunRecord>(STORE_RUNS);
  return runs.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveRun(run: SwarmRunRecord): Promise<void> {
  await putInStore(STORE_RUNS, run);
}

export async function deleteRun(id: string): Promise<void> {
  await deleteFromStore(STORE_RUNS, id);
}

export async function loadOfflineQueue(): Promise<OfflineQueuedPrompt[]> {
  const items = await getAllFromStore<OfflineQueuedPrompt>(STORE_QUEUE);
  return items.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveQueuedPrompt(item: OfflineQueuedPrompt): Promise<void> {
  await putInStore(STORE_QUEUE, item);
}

export async function deleteQueuedPrompt(id: string): Promise<void> {
  await deleteFromStore(STORE_QUEUE, id);
}
