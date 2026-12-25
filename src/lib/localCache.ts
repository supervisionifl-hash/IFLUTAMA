import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import type { BackgroundPhotoDoc, BackgroundSlot, PhotoTransform } from './appearanceTypes';
import { db } from './firebase';

const IDB_NAME = 'ifl_portal_cache_v1';
const IDB_VERSION = 1;
const IDB_STORE_PHOTOS = 'photos';

export interface CachedPhotoRecord {
  slot: BackgroundSlot;
  dataUrl: string;
  luminance: number;
  transform: PhotoTransform;
  version: string;
}

export interface VersionedLocalEntry<T> {
  data: T;
  version: string;
  cachedAt: number;
}

export interface GlobalVersionsDoc {
  copy?: string;
  branding?: string;
  appearance?: string;
  photos?: Partial<Record<BackgroundSlot, string>>;
}

// ============================================================
// LOCAL STORAGE VERSIONED CACHE
// ============================================================

export function readVersionedCache<T>(key: string): VersionedLocalEntry<T> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VersionedLocalEntry<T>>;
    if (!parsed || !('data' in parsed) || typeof parsed.version !== 'string') {
      return null;
    }
    return {
      data: parsed.data as T,
      version: parsed.version,
      cachedAt: typeof parsed.cachedAt === 'number' ? parsed.cachedAt : 0,
    };
  } catch {
    return null;
  }
}

export function writeVersionedCache<T>(key: string, data: T, version: string): void {
  try {
    const entry: VersionedLocalEntry<T> = {
      data,
      version,
      cachedAt: Date.now(),
    };
    localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function removeVersionedCache(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

export function makeVersionTag(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function extractDocVersion(updatedAt: unknown): string {
  if (updatedAt && typeof updatedAt === 'object') {
    const maybe = updatedAt as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      return String(maybe.toMillis());
    }
    if (typeof maybe.seconds === 'number') {
      return String(maybe.seconds * 1000);
    }
  }
  return '';
}

// ============================================================
// INDEXEDDB PHOTO CACHE
// ============================================================

let idbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;

  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE_PHOTOS)) {
          database.createObjectStore(IDB_STORE_PHOTOS, { keyPath: 'slot' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

export async function getCachedPhoto(slot: BackgroundSlot): Promise<CachedPhotoRecord | null> {
  const database = await openCacheDb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE_PHOTOS, 'readonly');
      const req = tx.objectStore(IDB_STORE_PHOTOS).get(slot);
      req.onsuccess = () => resolve((req.result as CachedPhotoRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setCachedPhoto(
  slot: BackgroundSlot,
  photo: BackgroundPhotoDoc,
  version: string
): Promise<void> {
  const database = await openCacheDb();
  if (!database) return;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE_PHOTOS, 'readwrite');
      const record: CachedPhotoRecord = {
        slot,
        dataUrl: photo.dataUrl,
        luminance: photo.luminance,
        transform: photo.transform,
        version,
      };
      tx.objectStore(IDB_STORE_PHOTOS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteCachedPhoto(slot: BackgroundSlot): Promise<void> {
  const database = await openCacheDb();
  if (!database) return;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE_PHOTOS, 'readwrite');
      tx.objectStore(IDB_STORE_PHOTOS).delete(slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ============================================================
// SINGLE GLOBAL VERSIONS DOC (settings/versions)
// Deduplicated across CopyProvider, BrandingProvider & AppearanceProvider
// ============================================================

const VERSIONS_MEM_TTL_MS = 60 * 1000; // 1 min in-memory dedup across providers
let memVersions: GlobalVersionsDoc | null = null;
let memVersionsFetchedAt = 0;
let inFlightVersionsPromise: Promise<GlobalVersionsDoc | null> | null = null;

export async function fetchGlobalVersions(force = false): Promise<GlobalVersionsDoc | null> {
  if (!force && memVersions && Date.now() - memVersionsFetchedAt < VERSIONS_MEM_TTL_MS) {
    return memVersions;
  }
  if (!force && inFlightVersionsPromise) {
    return inFlightVersionsPromise;
  }

  inFlightVersionsPromise = (async () => {
    try {
      const snap = await getDoc(doc(db, 'settings', 'versions'));
      memVersionsFetchedAt = Date.now();
      if (!snap.exists()) {
        memVersions = {};
        return null;
      }
      const data = snap.data() as GlobalVersionsDoc;
      memVersions = {
        copy: typeof data.copy === 'string' ? data.copy : undefined,
        branding: typeof data.branding === 'string' ? data.branding : undefined,
        appearance: typeof data.appearance === 'string' ? data.appearance : undefined,
        photos: data.photos && typeof data.photos === 'object' ? data.photos : undefined,
      };
      return memVersions;
    } catch {
      return null;
    } finally {
      inFlightVersionsPromise = null;
    }
  })();

  return inFlightVersionsPromise;
}

export async function bumpGlobalVersion(patch: {
  copy?: string;
  branding?: string;
  appearance?: string;
  photos?: Partial<Record<BackgroundSlot, string>>;
}): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.copy !== undefined) payload.copy = patch.copy;
    if (patch.branding !== undefined) payload.branding = patch.branding;
    if (patch.appearance !== undefined) payload.appearance = patch.appearance;
    if (patch.photos !== undefined) payload.photos = patch.photos;

    await setDoc(doc(db, 'settings', 'versions'), payload, { merge: true });

    // Keep in-memory version cache coherent
    memVersions = {
      ...(memVersions ?? {}),
      ...(patch.copy !== undefined ? { copy: patch.copy } : {}),
      ...(patch.branding !== undefined ? { branding: patch.branding } : {}),
      ...(patch.appearance !== undefined ? { appearance: patch.appearance } : {}),
      ...(patch.photos !== undefined
        ? { photos: { ...(memVersions?.photos ?? {}), ...patch.photos } }
        : {}),
    };
    memVersionsFetchedAt = Date.now();
  } catch {
    // Non-fatal if rules aren't updated yet or offline
  }
}

export function getCachedGlobalVersions(): GlobalVersionsDoc | null {
  return memVersions;
}
