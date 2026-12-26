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
const COPY_CACHE_KEY = 'ifl_site_copy_v2';
const LEGACY_CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * Exact v1 default strings that must automatically upgrade to the new v2 copy
 * so stale values saved in Firestore `site_copy/main` never reappear (Tahap D4).
 */
export const LEGACY_V1_COPY_VALUES: Record<string, string[]> = {
  login_hero_title: ['Ruang anggota untuk menilai teman dan cek raportmu.'],
  login_hero_desc: [
    'Cukup masukkan kode akses dari Supervision & Recruitment (HRD). Semua jawaban dan raportmu dijaga kerahasiaannya.',
  ],
  login_hero_badge: ['Akses aman · Tanpa perlu login email'],
  login_form_title: ['Masukkan kode akses kamu'],
  login_form_desc: [
    'Tulis kode berformat XXXX-XXXX-XXXX dari pesan Supervision & Recruitment (HRD). Huruf besar/kecil, spasi, dan tanda hubung tidak berpengaruh.',
  ],
  login_code_label: ['Kode unik'],
  login_forgot_help: [
    'Lupa kode? Hubungi Manajer Supervision & Recruitment (HRD), Andika Dwi, agar kode dikirim ulang.',
  ],
  peer_intro: [
    'Terima kasih telah menjadi bagian dari Indonesian Future Leaders! Yuk isi penilaian ini dengan jujur, objektif, dan membangun agar kita bisa bertumbuh bersama menjadi lebih baik.',
  ],
  form_submit_next_btn: ['Kirim & Lanjut Teman Berikutnya'],
  form_secret_hint: ['Rahasia — tidak terlihat oleh teman yang kamu nilai.'],
  raters_desc: [
    'Pantau rekan yang sudah maupun belum mengisi penilaian untukmu. Nilai, komentar, dan peran tetap dirahasiakan.',
  ],
  profile_raport_note: [
    'Ringkasan nilai ditampilkan di sini. Rincian lengkap, rumus, pesan anonim rekan, dan lampiran tersedia di file PDF raport.',
  ],
  pdf_toc_desc: [
    'Ringkasan lengkap capaian kinerja, kehadiran dan keaktifan, serta penilaian sejawat untuk periode ini.',
  ],
  pdf_confidential_title: ['Catatan Kerahasiaan'],
  pdf_confidential_note: [
    'Catatan Kerahasiaan: Dokumen ini disiapkan khusus untuk anggota yang bersangkutan. Pesan rekan pada bagian Peer Assessment ditampilkan secara anonim tanpa nama, jabatan, atau waktu pengiriman dengan urutan acak untuk menjaga kenyamanan bersama.',
  ],
  pdf_sec1_desc: [
    'Skala nilai 0–100 dengan dua angka desimal tanpa pembulatan ke atas sebelum penentuan predikat.',
  ],
  pdf_sec2_desc: [
    'Catatan dan pesan ditampilkan apa adanya tanpa penyuntingan. Pesan dari rekan bersifat anonim (tanpa nama, jabatan, atau waktu) dengan urutan acak.',
  ],
  pdf_superior_note_title: ['Catatan dari Atasan — Key Performance Indicator (KPI)'],
  pdf_peer_msg_title: ['Pesan Anonim Rekan'],
  pdf_sec3_desc: [
    'Seluruh lampiran ditempatkan di akhir dokumen ini, berisi rincian rata-rata per pertanyaan dan tautan berkas pendukung.',
  ],
  pdf_attach_note: [
    'Catatan: Tautan berkas dikelola oleh Supervision & Recruitment (HRD). Kalau ada ketidaksesuaian data, silakan hubungi Manajer Supervision & Recruitment, Andika Dwi.',
  ],
  pdf_profile_greeting: [
    'Terima kasih atas kontribusi dan semangatmu sepanjang periode ini. Berikut ringkasan capaian kinerjamu.',
  ],
  pdf_closing_desc: [
    'Terus bertumbuh, berkolaborasi, dan memberi dampak positif bersama seluruh anggota.',
  ],
  pdf_closing_contact: [
    'Supervision & Recruitment (HRD) · Bantuan & informasi: Manajer Supervision & Recruitment, Andika Dwi (supervisioniflmalang@gmail.com).',
  ],
};

export interface SiteCopyDoc {
  texts: Record<string, string>;
  updatedAt?: unknown;
}

const ALLOWED_KEYS = new Set(COPY_FIELDS.map((f) => f.key));
const MAX_LENGTH_BY_KEY = new Map(COPY_FIELDS.map((f) => [f.key, f.maxLength ?? 500]));

function shouldUpgradeLegacyValue(key: string, value: string): boolean {
  const olds = LEGACY_V1_COPY_VALUES[key];
  if (olds && olds.includes(value)) return true;
  if (value.includes('supervisioniflmalang@gmail.com')) return true;
  return false;
}

export function sanitizeCopyMap(raw: unknown): Record<string, string> {
  const result: Record<string, string> = { ...DEFAULT_COPY_MAP };
  if (!raw || typeof raw !== 'object') return result;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_KEYS.has(k) || typeof v !== 'string') continue;
    const maxLen = MAX_LENGTH_BY_KEY.get(k) ?? 500;
    const trimmed = v.slice(0, maxLen).trim();
    if (trimmed.length === 0) continue;
    if (shouldUpgradeLegacyValue(k, trimmed)) {
      result[k] = DEFAULT_COPY_MAP[k];
      continue;
    }
    result[k] = trimmed;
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
