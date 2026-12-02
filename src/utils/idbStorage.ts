const DB_NAME = 'asas_offline_storage';
const STORE_NAME = 'kv';
const DB_VERSION = 1;

function openIDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbGet<T>(key: string, fallback: T): Promise<T> {
  const db = await openIDB();
  if (db) {
    try {
      const val = await new Promise<T | undefined>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (val !== undefined) return val;
    } catch {
      // Fallback ke localStorage
    }
  }
  try {
    const raw = localStorage.getItem(`asas_${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openIDB();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Lanjut fallback localStorage
    }
  }
  try {
    localStorage.setItem(`asas_${key}`, JSON.stringify(value));
  } catch {
    // Abaikan jika kuota localStorage penuh (IndexedDB tetap menyimpan data utama)
  }
}

export async function idbDelete(key: string): Promise<void> {
  const db = await openIDB();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Abaikan
    }
  }
  try {
    localStorage.removeItem(`asas_${key}`);
  } catch {
    // Abaikan
  }
}

export function makeLocalId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `local-${prefix}-${rand}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export async function createSaltedVerifier(secret: string): Promise<{ salt: string; hash: string }> {
  const salt = makeLocalId('salt');
  const hash = await sha256Hex(`${salt}:${secret}`);
  return { salt, hash };
}

export async function verifySaltedSecret(
  secret: string,
  verifier: { salt?: string; hash?: string } | null | undefined
): Promise<boolean> {
  if (!verifier?.salt || !verifier?.hash) return false;
  const candidate = await sha256Hex(`${verifier.salt}:${secret}`);
  return candidate === verifier.hash;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const persisted = await navigator.storage.persisted();
      if (persisted) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // Abaikan jika browser tidak mendukung
  }
  return false;
}

export async function getStorageStatus(): Promise<{
  persisted: boolean;
  usageMB: number;
  quotaMB: number;
}> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      const persisted = navigator.storage.persisted
        ? await navigator.storage.persisted()
        : false;
      const estimate = navigator.storage.estimate ? await navigator.storage.estimate() : {};
      const usageMB = Number((((estimate.usage || 0) / (1024 * 1024))).toFixed(2));
      const quotaMB = Number((((estimate.quota || 0) / (1024 * 1024))).toFixed(0));
      return { persisted, usageMB, quotaMB };
    }
  } catch {
    // Abaikan
  }
  return { persisted: false, usageMB: 0, quotaMB: 0 };
}
