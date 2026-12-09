import type { KnowledgeNote, OfflineQueuedPrompt, SwarmRunRecord } from '../types/swarm';

const DB_NAME = 'forge-the-swarm-db';
const DB_VERSION = 1;
const STORE_NOTES = 'notes';
const STORE_RUNS = 'runs';
const STORE_QUEUE = 'offlineQueue';
const SEED_FLAG_KEY = 'forge-the-swarm:seeded-v1';

const STARTER_NOTES: KnowledgeNote[] = [
  {
    id: 'seed-dag-topology',
    title: 'Five-Agent Ruflo DAG Execution Order',
    content:
      'Forge the Swarm schedules five specialized roles using Ruflo Agent and Task entities: Planner defines scope first, Researcher and Architect execute concurrently, Reviewer audits both branches for conflicts and security gaps, and Synthesizer merges the final deliverable.',
    keywords: ['dag', 'ruflo', 'planner', 'researcher', 'architect', 'reviewer', 'synthesizer', 'parallel'],
    createdAt: Date.now() - 86_400_000 * 2,
    updatedAt: Date.now() - 86_400_000 * 2,
  },
  {
    id: 'seed-pwa-offline',
    title: 'Offline PWA Caching & Local Persistence',
    content:
      'Static shell assets and fonts are cached by the Forge the Swarm Service Worker. Knowledge notes, run history, and queued cloud prompts persist locally in IndexedDB so you can inspect past runs, edit notes, or execute Offline Demo swarms without an internet connection.',
    keywords: ['pwa', 'offline', 'indexeddb', 'cache', 'service-worker', 'queue', 'sync'],
    createdAt: Date.now() - 86_400_000,
    updatedAt: Date.now() - 86_400_000,
  },
  {
    id: 'seed-provider-security',
    title: 'API Key & Custom Endpoint Security Boundaries',
    content:
      'Provider API keys are forwarded over HTTPS through the single-origin proxy and are never logged or persisted server-side. Saving keys in browser localStorage is opt-in and unencrypted; workspace exports exclude all API keys and deployment access tokens.',
    keywords: ['security', 'api', 'openrouter', 'groq', 'cohere', 'ollama', 'proxy', 'keys'],
    createdAt: Date.now() - 3_600_000,
    updatedAt: Date.now() - 3_600_000,
  },
];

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
  if (existing.length === 0 && typeof localStorage !== 'undefined' && !localStorage.getItem(SEED_FLAG_KEY)) {
    try {
      for (const note of STARTER_NOTES) {
        await putInStore(STORE_NOTES, note);
      }
      localStorage.setItem(SEED_FLAG_KEY, '1');
      return [...STARTER_NOTES].sort((a, b) => b.updatedAt - a.updatedAt);
    } catch {
      return [...STARTER_NOTES];
    }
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
