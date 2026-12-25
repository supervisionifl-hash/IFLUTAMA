import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { COPY_FIELDS, DEFAULT_COPY_MAP } from './copyDefaults';
import { db } from './firebase';
import {
  bumpGlobalVersion,
  extractDocVersion,
  fetchGlobalVersions,
  makeVersionTag,
  readVersionedCache,
  writeVersionedCache,
} from './localCache';

const SITE_COPY_COLLECTION = 'site_copy';
const SITE_COPY_DOC_ID = 'main';
const COPY_CACHE_KEY = 'ifl_site_copy_v1';
const LEGACY_CACHE_TTL_MS = 10 * 60 * 1000;

export interface SiteCopyDoc {
  texts: Record<string, string>;
  updatedAt?: unknown;
}

const ALLOWED_KEYS = new Set(COPY_FIELDS.map((f) => f.key));
const MAX_LENGTH_BY_KEY = new Map(COPY_FIELDS.map((f) => [f.key, f.maxLength ?? 500]));

export function sanitizeCopyMap(raw: unknown): Record<string, string> {
  const result: Record<string, string> = { ...DEFAULT_COPY_MAP };
  if (!raw || typeof raw !== 'object') return result;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_KEYS.has(k) || typeof v !== 'string') continue;
    const maxLen = MAX_LENGTH_BY_KEY.get(k) ?? 500;
    const trimmed = v.slice(0, maxLen).trim();
    if (trimmed.length > 0) {
      result[k] = trimmed;
    }
  }
  return result;
}

export function readCachedSiteCopy(): Record<string, string> | null {
  const cached = readVersionedCache<Record<string, string>>(COPY_CACHE_KEY);
  if (!cached) return null;
  return sanitizeCopyMap(cached.data);
}

/** Public read of custom site copy using versioned localStorage cache */
export async function fetchSiteCopy(force = false): Promise<Record<string, string>> {
  const cached = readVersionedCache<Record<string, string>>(COPY_CACHE_KEY);
  if (!force) {
    const versions = await fetchGlobalVersions(false);
    if (cached && versions?.copy && cached.version === versions.copy) {
      return sanitizeCopyMap(cached.data);
    }
    if (cached && !versions?.copy && Date.now() - cached.cachedAt < LEGACY_CACHE_TTL_MS) {
      return sanitizeCopyMap(cached.data);
    }
    // Version doc exists and explicitly marks no custom copy saved
    if (versions && versions.copy === 'default') {
      writeVersionedCache(COPY_CACHE_KEY, DEFAULT_COPY_MAP, 'default');
      return { ...DEFAULT_COPY_MAP };
    }
  }

  try {
    const snap = await getDoc(doc(db, SITE_COPY_COLLECTION, SITE_COPY_DOC_ID));
    const versions = await fetchGlobalVersions(false);
    if (!snap.exists()) {
      const ver = versions?.copy || 'default';
      writeVersionedCache(COPY_CACHE_KEY, DEFAULT_COPY_MAP, ver);
      return { ...DEFAULT_COPY_MAP };
    }
    const data = snap.data() as Partial<SiteCopyDoc>;
    const sanitized = sanitizeCopyMap(data?.texts);
    const ver = versions?.copy || extractDocVersion(data?.updatedAt) || 'legacy';
    writeVersionedCache(COPY_CACHE_KEY, sanitized, ver);
    return sanitized;
  } catch {
    return cached ? sanitizeCopyMap(cached.data) : { ...DEFAULT_COPY_MAP };
  }
}

/** Admin-only save of custom texts to /site_copy/main (stores only overridden non-empty strings) */
export async function saveSiteCopy(texts: Record<string, string>): Promise<Record<string, string>> {
  const sanitized = sanitizeCopyMap(texts);
  const overrides: Record<string, string> = {};
  for (const field of COPY_FIELDS) {
    const nextVal = sanitized[field.key];
    if (nextVal && nextVal !== field.defaultValue) {
      overrides[field.key] = nextVal;
    }
  }

  await setDoc(doc(db, SITE_COPY_COLLECTION, SITE_COPY_DOC_ID), {
    texts: overrides,
    updatedAt: serverTimestamp(),
  });
  const nextVersion = makeVersionTag();
  writeVersionedCache(COPY_CACHE_KEY, sanitized, nextVersion);
  await bumpGlobalVersion({ copy: nextVersion });
  return sanitized;
}

/** Admin-only reset of all texts back to built-in defaults */
export async function resetSiteCopy(): Promise<Record<string, string>> {
  await deleteDoc(doc(db, SITE_COPY_COLLECTION, SITE_COPY_DOC_ID));
  const nextVersion = 'default';
  writeVersionedCache(COPY_CACHE_KEY, DEFAULT_COPY_MAP, nextVersion);
  await bumpGlobalVersion({ copy: nextVersion });
  return { ...DEFAULT_COPY_MAP };
}
