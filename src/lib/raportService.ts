import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { stripKpiMessagesFromMonths } from './kpiDetailUtils';
import {
  bumpGlobalVersion,
  extractDocVersion,
  fetchGlobalVersions,
  makeVersionTag,
  readVersionedCache,
  writeVersionedCache,
} from './localCache';
import {
  computeKpiMonthlyAverage,
  DEFAULT_BRANDING,
  DEFAULT_RAPORT_CONFIG,
  resolveLogoDisplayConfig,
  truncate2,
} from './raportUtils';
import { isValidKpiMonthKey } from './termRaport';
import {
  DEFAULT_ATTENDANCE_EVENTS,
  getMemberCategory,
  getMemberEventIds,
  sortEvents,
  sortMeetings,
} from './attendanceUtils';
import { makeSafeId } from './utils';
import type {
  AdminMember,
  AppBranding,
  AttendanceEvent,
  AttendanceMeeting,
  KpiMemberDetails,
  KpiMonthDetail,
  MeetingAttendanceEntry,
  PublishedKpiDetails,
  PublishedRaport,
  RaportAttachment,
  RaportConfig,
  RaportInput,
} from './types';

function sanitizeScore(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < 0 || val > 100) return null;
  return truncate2(val);
}

function sanitizeKpiMonthly(raw: unknown): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const [key, val] of Object.entries(src)) {
    if (!isValidKpiMonthKey(key)) continue;
    const score = sanitizeScore(val);
    if (score !== null) {
      out[key] = score;
    }
  }
  return out;
}

function sanitizeKpiDetailMonths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && isValidKpiMonthKey(item)) {
      set.add(item);
    }
  }
  return Array.from(set).sort();
}

function sanitizeAttachments(
  list: RaportAttachment[] | undefined,
  defaultScope: 'general' | 'individual'
): RaportAttachment[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((a) => a && typeof a.title === 'string' && typeof a.url === 'string')
    .map((a) => ({
      id: a.id || `${defaultScope}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: a.title.trim(),
      url: a.url.trim(),
      description: typeof a.description === 'string' ? a.description.trim() : '',
      scope: a.scope ?? defaultScope,
    }));
}

const MAX_BATCH_OPS = 380;

async function commitBatched(ops: Array<(batch: WriteBatch) => void>): Promise<void> {
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    chunk.forEach((op) => op(batch));
    await batch.commit();
  }
}

// ============================================================
// GLOBAL BRANDING (LOGO IFL) — VERSIONED LOCAL CACHE
// ============================================================

const BRANDING_CACHE_KEY = 'ifl_branding_v1';
const LEGACY_BRANDING_TTL_MS = 10 * 60 * 1000;

function normalizeBrandingData(data?: Partial<AppBranding> | null): AppBranding {
  if (!data) return { ...DEFAULT_BRANDING };
  const cfg = resolveLogoDisplayConfig(data);
  return {
    logoDataUrl: typeof data.logoDataUrl === 'string' ? data.logoDataUrl : '',
    organizationName:
      typeof data.organizationName === 'string' && data.organizationName.trim()
        ? data.organizationName
        : DEFAULT_BRANDING.organizationName,
    logoShape: cfg.shape,
    logoFit: cfg.fit,
    logoPadding: cfg.padding,
    logoBg: cfg.bg,
    logoPdfSize: cfg.pdfSize,
    logoPdfAlign: cfg.pdfAlign,
    logoShowInPdfHeader: cfg.showInPdfHeader,
    updatedAt: data.updatedAt,
  };
}

export function readCachedAppBranding(): AppBranding | null {
  const cached = readVersionedCache<AppBranding>(BRANDING_CACHE_KEY);
  if (!cached) return null;
  return normalizeBrandingData(cached.data);
}

export async function getAppBranding(force = false): Promise<AppBranding> {
  const cached = readVersionedCache<AppBranding>(BRANDING_CACHE_KEY);
  if (!force) {
    const versions = await fetchGlobalVersions(false);
    if (cached && versions?.branding && cached.version === versions.branding) {
      return normalizeBrandingData(cached.data);
    }
    if (cached && !versions?.branding && Date.now() - cached.cachedAt < LEGACY_BRANDING_TTL_MS) {
      return normalizeBrandingData(cached.data);
    }
  }

  try {
    const snap = await getDoc(doc(db, 'settings', 'branding'));
    const versions = await fetchGlobalVersions(false);
    if (!snap.exists()) {
      const def = { ...DEFAULT_BRANDING };
      writeVersionedCache(BRANDING_CACHE_KEY, def, versions?.branding || 'default');
      return def;
    }
    const data = snap.data() as Partial<AppBranding>;
    const normalized = normalizeBrandingData(data);
    const { updatedAt: _u, ...cacheable } = normalized;
    void _u;
    const ver = versions?.branding || extractDocVersion(data.updatedAt) || 'legacy';
    writeVersionedCache(BRANDING_CACHE_KEY, cacheable, ver);
    return normalized;
  } catch {
    return cached ? normalizeBrandingData(cached.data) : { ...DEFAULT_BRANDING };
  }
}

export async function saveAppBranding(branding: Omit<AppBranding, 'updatedAt'>): Promise<AppBranding> {
  const cfg = resolveLogoDisplayConfig(branding);
  const payload = {
    logoDataUrl: typeof branding.logoDataUrl === 'string' ? branding.logoDataUrl : '',
    organizationName: branding.organizationName.trim() || DEFAULT_BRANDING.organizationName,
    logoShape: cfg.shape,
    logoFit: cfg.fit,
    logoPadding: cfg.padding,
    logoBg: cfg.bg,
    logoPdfSize: cfg.pdfSize,
    logoPdfAlign: cfg.pdfAlign,
    logoShowInPdfHeader: cfg.showInPdfHeader,
  };
  try {
    await setDoc(doc(db, 'settings', 'branding'), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    const nextVersion = makeVersionTag();
    writeVersionedCache(BRANDING_CACHE_KEY, payload, nextVersion);
    await bumpGlobalVersion({ branding: nextVersion });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/branding');
  }
}

/** Push latest logo & display config onto all already-published raport snapshots in a period. */
export async function syncBrandingToPublishedRaports(
  periodId: string,
  branding: AppBranding,
  publishedMap: Record<string, PublishedRaport>
): Promise<number> {
  const list = Object.values(publishedMap);
  if (list.length === 0) return 0;
  const logoConfig = resolveLogoDisplayConfig(branding);
  const orgName = branding.organizationName.trim() || DEFAULT_BRANDING.organizationName;
  const ops: Array<(batch: WriteBatch) => void> = list.map((snap) => (batch) => {
    batch.update(doc(db, 'periods', periodId, 'published_raports', snap.codeHash), {
      logoDataUrl: branding.logoDataUrl || '',
      logoConfig,
      organizationName: orgName,
    });
  });
  try {
    await commitBatched(ops);
    return list.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}/published_raports`);
  }
}

// ============================================================
// RAPORT CONFIG (PER PERIOD)
// ============================================================

export async function getRaportConfig(periodId: string): Promise<RaportConfig> {
  try {
    const snap = await getDoc(doc(db, 'periods', periodId, 'raport_config', 'main'));
    if (!snap.exists()) return { ...DEFAULT_RAPORT_CONFIG };
    const data = snap.data() as Partial<RaportConfig>;
    return {
      useEqualWeights: data.useEqualWeights ?? true,
      weights: data.weights ?? { ...DEFAULT_RAPORT_CONFIG.weights },
      missingComponentMode:
        data.missingComponentMode === 'divide_3' ? 'divide_3' : 'divide_filled',
      gradeThresholds:
        Array.isArray(data.gradeThresholds) && data.gradeThresholds.length > 0
          ? data.gradeThresholds
          : DEFAULT_RAPORT_CONFIG.gradeThresholds,
      belowThresholdLabel: data.belowThresholdLabel || DEFAULT_RAPORT_CONFIG.belowThresholdLabel,
      kpiDriveUrl: data.kpiDriveUrl ?? '',
      attendanceDriveUrl: data.attendanceDriveUrl ?? '',
      departmentLinks: data.departmentLinks ?? {},
      generalAttachments: Array.isArray(data.generalAttachments) ? data.generalAttachments : [],
      updatedAt: data.updatedAt,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `periods/${periodId}/raport_config/main`);
  }
}

export async function saveRaportConfig(periodId: string, config: Omit<RaportConfig, 'updatedAt'>): Promise<void> {
  try {
    await setDoc(doc(db, 'periods', periodId, 'raport_config', 'main'), {
      useEqualWeights: config.useEqualWeights,
      weights: config.weights,
      missingComponentMode:
        config.missingComponentMode === 'divide_3' ? 'divide_3' : 'divide_filled',
      gradeThresholds: config.gradeThresholds,
      belowThresholdLabel: config.belowThresholdLabel.trim() || 'Sangat Kurang',
      kpiDriveUrl: config.kpiDriveUrl.trim(),
      attendanceDriveUrl: config.attendanceDriveUrl.trim(),
      departmentLinks: config.departmentLinks ?? {},
      generalAttachments: (config.generalAttachments ?? []).map((a) => ({
        id: a.id,
        title: a.title.trim(),
        url: a.url.trim(),
        description: a.description?.trim() ?? '',
        scope: 'general',
      })),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/raport_config/main`);
  }
}

// ============================================================
// RAPORT RAW INPUTS (ADMIN ONLY)
// ============================================================

export async function loadAllRaportInputs(periodId: string): Promise<Record<string, RaportInput>> {
  try {
    const snap = await getDocs(
      query(collection(db, 'periods', periodId, 'raport_inputs'), limit(1000))
    );
    const map: Record<string, RaportInput> = {};
    for (const d of snap.docs) {
      const data = d.data() as RaportInput;
      const key = data.memberId || d.id;
      map[key] = {
        ...data,
        memberId: key,
        kpiScore: sanitizeScore(data.kpiScore),
        kpiMonthly: sanitizeKpiMonthly(data.kpiMonthly),
        kpiDetailMonths: sanitizeKpiDetailMonths(data.kpiDetailMonths),
        kpiNote: typeof data.kpiNote === 'string' ? data.kpiNote : '',
        attendanceScore:
          typeof data.attendanceScore === 'number' && !Number.isNaN(data.attendanceScore)
            ? data.attendanceScore
            : null,
        activenessScore:
          typeof data.activenessScore === 'number' && !Number.isNaN(data.activenessScore)
            ? data.activenessScore
            : null,
        peerOverrideScore:
          typeof data.peerOverrideScore === 'number' && !Number.isNaN(data.peerOverrideScore)
            ? data.peerOverrideScore
            : null,
        individualAttachments: Array.isArray(data.individualAttachments)
          ? data.individualAttachments
          : [],
      };
    }
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}/raport_inputs`);
  }
}

export async function saveSingleRaportInput(
  periodId: string,
  input: Omit<RaportInput, 'updatedAt'>
): Promise<RaportInput> {
  const cleanPayload: Omit<RaportInput, 'updatedAt'> = {
    memberId: input.memberId,
    kpiScore: sanitizeScore(input.kpiScore),
    kpiMonthly: sanitizeKpiMonthly(input.kpiMonthly),
    kpiDetailMonths: sanitizeKpiDetailMonths(input.kpiDetailMonths),
    kpiNote: typeof input.kpiNote === 'string' ? input.kpiNote : '',
    attendanceScore: sanitizeScore(input.attendanceScore),
    activenessScore: sanitizeScore(input.activenessScore),
    peerOverrideScore: sanitizeScore(input.peerOverrideScore),
    individualAttachments: sanitizeAttachments(input.individualAttachments, 'individual'),
  };
  try {
    await setDoc(doc(db, 'periods', periodId, 'raport_inputs', input.memberId), {
      ...cleanPayload,
      updatedAt: serverTimestamp(),
    });
    return cleanPayload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/raport_inputs/${input.memberId}`);
  }
}

export async function batchUpsertKpiInputs(
  periodId: string,
  rows: Array<{
    memberId: string;
    kpiScore: number | null;
    kpiMonthly?: Record<string, number | null>;
    kpiDetailMonths?: string[];
    kpiNote: string;
  }>,
  existingInputs: Record<string, RaportInput>
): Promise<void> {
  const ops: Array<(batch: WriteBatch) => void> = rows.map((r) => (batch) => {
    const prev = existingInputs[r.memberId];
    batch.set(doc(db, 'periods', periodId, 'raport_inputs', r.memberId), {
      memberId: r.memberId,
      kpiScore: sanitizeScore(r.kpiScore),
      kpiMonthly: r.kpiMonthly !== undefined ? sanitizeKpiMonthly(r.kpiMonthly) : sanitizeKpiMonthly(prev?.kpiMonthly),
      kpiDetailMonths:
        r.kpiDetailMonths !== undefined
          ? sanitizeKpiDetailMonths(r.kpiDetailMonths)
          : sanitizeKpiDetailMonths(prev?.kpiDetailMonths),
      kpiNote: typeof r.kpiNote === 'string' ? r.kpiNote : '',
      attendanceScore: sanitizeScore(prev?.attendanceScore),
      activenessScore: sanitizeScore(prev?.activenessScore),
      peerOverrideScore: sanitizeScore(prev?.peerOverrideScore),
      individualAttachments: sanitizeAttachments(prev?.individualAttachments, 'individual'),
      updatedAt: serverTimestamp(),
    });
  });
  try {
    await commitBatched(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/raport_inputs`);
  }
}

export async function batchUpsertAttendanceInputs(
  periodId: string,
  rows: Array<{ memberId: string; attendanceScore: number | null; activenessScore: number | null }>,
  existingInputs: Record<string, RaportInput>
): Promise<void> {
  const ops: Array<(batch: WriteBatch) => void> = rows.map((r) => (batch) => {
    const prev = existingInputs[r.memberId];
    batch.set(doc(db, 'periods', periodId, 'raport_inputs', r.memberId), {
      memberId: r.memberId,
      kpiScore: sanitizeScore(prev?.kpiScore),
      kpiMonthly: sanitizeKpiMonthly(prev?.kpiMonthly),
      kpiDetailMonths: sanitizeKpiDetailMonths(prev?.kpiDetailMonths),
      kpiNote: typeof prev?.kpiNote === 'string' ? prev.kpiNote : '',
      attendanceScore: sanitizeScore(r.attendanceScore),
      activenessScore: sanitizeScore(r.activenessScore),
      peerOverrideScore: sanitizeScore(prev?.peerOverrideScore),
      individualAttachments: sanitizeAttachments(prev?.individualAttachments, 'individual'),
      updatedAt: serverTimestamp(),
    });
  });
  try {
    await commitBatched(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/raport_inputs`);
  }
}

// ============================================================
// KPI DETAIL BREAKDOWNS (ADMIN WORKING COPY + PUBLISHED SNAPSHOT)
// ============================================================

export async function loadAllKpiDetails(
  periodId: string
): Promise<Record<string, KpiMemberDetails>> {
  try {
    const snap = await getDocs(
      query(collection(db, 'periods', periodId, 'kpi_details'), limit(1000))
    );
    const map: Record<string, KpiMemberDetails> = {};
    for (const d of snap.docs) {
      const data = d.data() as KpiMemberDetails;
      const key = data.memberId || d.id;
      map[key] = {
        memberId: key,
        months: data.months && typeof data.months === 'object' ? data.months : {},
        updatedAt: data.updatedAt,
      };
    }
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}/kpi_details`);
  }
}

/**
 * Replaces ONLY the imported (memberId, monthKey) detail entries and updates
 * the corresponding raport_inputs kpiMonthly, kpiDetailMonths, and kpiScore atomically.
 * Existing months not in the import, kpiNote, attendance, and peer overrides are untouched.
 */
export async function batchUpsertKpiDetails(params: {
  periodId: string;
  entries: Array<{ memberId: string; monthKey: string; detail: KpiMonthDetail }>;
  existingInputs: Record<string, RaportInput>;
  existingDetails: Record<string, KpiMemberDetails>;
}): Promise<void> {
  const { periodId, entries, existingInputs, existingDetails } = params;
  if (entries.length === 0) return;

  const byMember = new Map<string, Array<{ monthKey: string; detail: KpiMonthDetail }>>();
  for (const entry of entries) {
    const list = byMember.get(entry.memberId) ?? [];
    list.push({ monthKey: entry.monthKey, detail: entry.detail });
    byMember.set(entry.memberId, list);
  }

  const ops: Array<(batch: WriteBatch) => void> = [];
  for (const [memberId, monthUpdates] of byMember.entries()) {
    const prevDetail = existingDetails[memberId];
    const nextMonths: Record<string, KpiMonthDetail> = { ...(prevDetail?.months ?? {}) };
    const prevInput = existingInputs[memberId];
    const nextMonthly: Record<string, number | null> = { ...sanitizeKpiMonthly(prevInput?.kpiMonthly) };
    const detailMonthSet = new Set(sanitizeKpiDetailMonths(prevInput?.kpiDetailMonths));

    for (const { monthKey, detail } of monthUpdates) {
      nextMonths[monthKey] = detail;
      detailMonthSet.add(monthKey);
      if (detail.monthlyScore !== null && Number.isFinite(detail.monthlyScore)) {
        nextMonthly[monthKey] = truncate2(detail.monthlyScore);
      } else {
        delete nextMonthly[monthKey];
      }
    }

    const avgRes = computeKpiMonthlyAverage(nextMonthly);
    const nextKpiScore = avgRes.count > 0 ? avgRes.average : null;

    const detailRef = doc(db, 'periods', periodId, 'kpi_details', memberId);
    const inputRef = doc(db, 'periods', periodId, 'raport_inputs', memberId);
    const nextDetailPayload = {
      memberId,
      months: nextMonths,
      updatedAt: serverTimestamp(),
    };
    const nextInputPayload = {
      memberId,
      kpiScore: sanitizeScore(nextKpiScore),
      kpiMonthly: sanitizeKpiMonthly(nextMonthly),
      kpiDetailMonths: Array.from(detailMonthSet).sort(),
      kpiNote: typeof prevInput?.kpiNote === 'string' ? prevInput.kpiNote : '',
      attendanceScore: sanitizeScore(prevInput?.attendanceScore),
      activenessScore: sanitizeScore(prevInput?.activenessScore),
      peerOverrideScore: sanitizeScore(prevInput?.peerOverrideScore),
      individualAttachments: sanitizeAttachments(prevInput?.individualAttachments, 'individual'),
      updatedAt: serverTimestamp(),
    };

    ops.push((batch) => {
      batch.set(detailRef, nextDetailPayload);
      batch.set(inputRef, nextInputPayload);
    });
  }

  try {
    await commitBatched(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/kpi_details`);
  }
}

/** Removes specific months from kpi_details when admin confirms overwriting them via summary CSV. */
export async function removeKpiDetailMonths(params: {
  periodId: string;
  removals: Array<{ memberId: string; monthKeys: string[] }>;
  existingDetails: Record<string, KpiMemberDetails>;
}): Promise<void> {
  const { periodId, removals, existingDetails } = params;
  const ops: Array<(batch: WriteBatch) => void> = [];

  for (const { memberId, monthKeys } of removals) {
    if (monthKeys.length === 0) continue;
    const prev = existingDetails[memberId];
    if (!prev?.months) continue;
    const nextMonths: Record<string, KpiMonthDetail> = { ...prev.months };
    let changed = false;
    for (const mk of monthKeys) {
      if (mk in nextMonths) {
        delete nextMonths[mk];
        changed = true;
      }
    }
    if (!changed) continue;
    const ref = doc(db, 'periods', periodId, 'kpi_details', memberId);
    if (Object.keys(nextMonths).length === 0) {
      ops.push((batch) => batch.delete(ref));
    } else {
      ops.push((batch) =>
        batch.set(ref, {
          memberId,
          months: nextMonths,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  if (ops.length === 0) return;
  try {
    await commitBatched(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/kpi_details`);
  }
}

/** Fetches a member's own published KPI detail snapshot strictly by SHA-256 codeHash. */
export async function fetchMemberPublishedKpiDetails(
  periodId: string,
  codeHash: string
): Promise<PublishedKpiDetails | null> {
  try {
    const snap = await getDoc(doc(db, 'periods', periodId, 'published_kpi_details', codeHash));
    if (!snap.exists()) return null;
    const data = snap.data() as PublishedKpiDetails;
    return {
      codeHash: data.codeHash || codeHash,
      memberId: data.memberId || '',
      periodId: data.periodId || periodId,
      months: data.months && typeof data.months === 'object' ? data.months : {},
      updatedAt: data.updatedAt,
    };
  } catch {
    return null;
  }
}

/** Publishes or removes KPI detail snapshots alongside published_raports. */
export async function syncPublishedKpiDetailsSnapshots(
  periodId: string,
  items: Array<{
    codeHash: string;
    memberId: string;
    months?: Record<string, KpiMonthDetail>;
  }>
): Promise<void> {
  if (items.length === 0) return;
  const ops: Array<(batch: WriteBatch) => void> = [];
  for (const item of items) {
    const ref = doc(db, 'periods', periodId, 'published_kpi_details', item.codeHash);
    if (item.months && Object.keys(item.months).length > 0) {
      const cleanMonths = stripKpiMessagesFromMonths(item.months);
      ops.push((batch) => {
        batch.set(ref, {
          codeHash: item.codeHash,
          memberId: item.memberId,
          periodId,
          months: cleanMonths,
          updatedAt: serverTimestamp(),
        });
      });
    } else {
      ops.push((batch) => batch.delete(ref));
    }
  }
  try {
    await commitBatched(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/published_kpi_details`);
  }
}

// ============================================================
// PUBLISHED RAPORT SNAPSHOTS (SINGLE-DOC GET BY codeHash FOR MEMBERS)
// ============================================================

export async function loadAllPublishedRaports(
  periodId: string
): Promise<Record<string, PublishedRaport>> {
  try {
    const snap = await getDocs(
      query(collection(db, 'periods', periodId, 'published_raports'), limit(1000))
    );
    const byMemberId: Record<string, PublishedRaport> = {};
    for (const d of snap.docs) {
      const data = d.data() as PublishedRaport;
      if (data.memberId) {
        byMemberId[data.memberId] = data;
      }
    }
    return byMemberId;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}/published_raports`);
  }
}

/** Member fetches strictly their own published raport snapshot via SHA-256 codeHash. */
export async function fetchMemberPublishedRaport(
  periodId: string,
  codeHash: string
): Promise<PublishedRaport | null> {
  try {
    const snap = await getDoc(doc(db, 'periods', periodId, 'published_raports', codeHash));
    if (!snap.exists()) return null;
    const data = snap.data() as PublishedRaport;
    if (data.status !== 'published') return null;
    return data;
  } catch {
    return null;
  }
}

export async function publishRaportSnapshots(
  periodId: string,
  snapshots: Array<Omit<PublishedRaport, 'publishedAt'>>
): Promise<void> {
  const ops: Array<(batch: WriteBatch) => void> = snapshots.map((snap) => (batch) => {
    batch.set(doc(db, 'periods', periodId, 'published_raports', snap.codeHash), {
      ...snap,
      publishedAt: serverTimestamp(),
    });
  });
  try {
    await commitBatched(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/published_raports`);
  }
}

export async function unpublishRaportSnapshot(
  periodId: string,
  codeHash: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'periods', periodId, 'published_raports', codeHash));
    batch.delete(doc(db, 'periods', periodId, 'published_kpi_details', codeHash));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `periods/${periodId}/published_raports/${codeHash}`);
  }
}

export interface UnpublishTarget {
  memberId: string;
  memberName: string;
  codeHash: string;
}

export interface UnpublishFailure extends UnpublishTarget {
  reason: string;
}

/**
 * Menarik (batal terbitkan) daftar snapshot raport dari `published_raports/{codeHash}` satu per satu
 * dengan laporan progres serta daftar kegagalan per anggota agar bisa diulangi tanpa menghapus
 * nilai, KPI, kehadiran, atau jawaban penilaian.
 */
export async function unpublishRaportSnapshotsWithProgress(
  periodId: string,
  targets: UnpublishTarget[],
  onProgress?: (progress: { done: number; total: number; currentName: string }) => void
): Promise<{ succeeded: UnpublishTarget[]; failed: UnpublishFailure[] }> {
  const succeeded: UnpublishTarget[] = [];
  const failed: UnpublishFailure[] = [];
  const total = targets.length;

  for (let i = 0; i < total; i++) {
    const target = targets[i];
    onProgress?.({ done: i, total, currentName: target.memberName });
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'periods', periodId, 'published_raports', target.codeHash));
      batch.delete(doc(db, 'periods', periodId, 'published_kpi_details', target.codeHash));
      await batch.commit();
      succeeded.push(target);
    } catch (err) {
      failed.push({
        ...target,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
    onProgress?.({ done: i + 1, total, currentName: target.memberName });
  }

  return { succeeded, failed };
}

// ============================================================
// ATTENDANCE EVENTS & MEETINGS (ADMIN ONLY)
// ============================================================

function sanitizeMeetingEntries(
  raw: Record<string, MeetingAttendanceEntry> | undefined,
  sifat: AttendanceMeeting['sifat']
): Record<string, MeetingAttendanceEntry> {
  const out: Record<string, MeetingAttendanceEntry> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [memberId, entry] of Object.entries(raw)) {
    if (!memberId || !entry || typeof entry !== 'object') continue;
    if (entry.excluded === true) {
      out[memberId] = {
        attendance: null,
        activeness: null,
        present: null,
        excluded: true,
      };
    } else if (sifat === 'wajib') {
      const attendance = sanitizeScore(entry.attendance);
      const activeness = sanitizeScore(entry.activeness);
      out[memberId] = {
        attendance,
        activeness,
        present: null,
        excluded: false,
      };
    } else {
      const present = entry.present === true;
      out[memberId] = {
        attendance: null,
        activeness: null,
        present,
        excluded: false,
      };
    }
  }
  return out;
}

export async function loadAttendanceEvents(periodId: string): Promise<AttendanceEvent[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'periods', periodId, 'events'), limit(200))
    );
    const list = snap.docs.map((d) => {
      const data = d.data() as AttendanceEvent;
      return {
        ...data,
        id: data.id || d.id,
        type: data.type === 'projek' ? ('projek' as const) : ('program' as const),
        order: typeof data.order === 'number' && Number.isFinite(data.order) ? Math.trunc(data.order) : 0,
      };
    });
    return sortEvents(list);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}/events`);
  }
}

export async function saveAttendanceEvent(
  periodId: string,
  event: {
    id?: string;
    name: string;
    type: 'program' | 'projek';
    order: number;
  },
  existing?: AttendanceEvent
): Promise<AttendanceEvent> {
  const cleanName = event.name.trim();
  if (!cleanName) throw new Error('Nama event wajib diisi.');
  const safeId =
    event.id ||
    makeSafeId('evt', `${cleanName}-${Date.now().toString(36)}`).slice(0, 64);
  const cleanOrder = Math.max(0, Math.min(10000, Math.trunc(event.order || 0)));

  const payload = {
    id: safeId,
    name: cleanName.slice(0, 120),
    type: event.type === 'projek' ? ('projek' as const) : ('program' as const),
    order: cleanOrder,
  };

  try {
    await setDoc(doc(db, 'periods', periodId, 'events', safeId), {
      ...payload,
      createdAt: existing?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      ...payload,
      createdAt: existing?.createdAt,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/events/${safeId}`);
  }
}

export async function seedDefaultAttendanceEvents(
  periodId: string,
  existingEvents: AttendanceEvent[]
): Promise<AttendanceEvent[]> {
  const existingNames = new Set(existingEvents.map((e) => e.name.trim().toLowerCase()));
  const existingIds = new Set(existingEvents.map((e) => e.id));
  const toCreate = DEFAULT_ATTENDANCE_EVENTS.filter(
    (def) => !existingNames.has(def.name.toLowerCase()) && !existingIds.has(def.id)
  );
  if (toCreate.length === 0) return sortEvents(existingEvents);

  const ops: Array<(batch: WriteBatch) => void> = toCreate.map((def) => (batch) => {
    batch.set(doc(db, 'periods', periodId, 'events', def.id), {
      id: def.id,
      name: def.name,
      type: def.type,
      order: def.order,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await commitBatched(ops);
    return loadAttendanceEvents(periodId);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/events`);
  }
}

export async function reorderAttendanceEvents(
  periodId: string,
  orderedEvents: AttendanceEvent[]
): Promise<AttendanceEvent[]> {
  const ops: Array<(batch: WriteBatch) => void> = orderedEvents.map((ev, idx) => (batch) => {
    batch.set(doc(db, 'periods', periodId, 'events', ev.id), {
      id: ev.id,
      name: ev.name,
      type: ev.type,
      order: idx + 1,
      createdAt: ev.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  try {
    if (ops.length > 0) await commitBatched(ops);
    return sortEvents(orderedEvents.map((ev, idx) => ({ ...ev, order: idx + 1 })));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}/events`);
  }
}

export async function deleteAttendanceEvent(
  periodId: string,
  eventId: string,
  members: AdminMember[],
  meetings: AttendanceMeeting[]
): Promise<void> {
  const usedByMembers = members.filter(
    (m) => getMemberCategory(m) === 'staf' && getMemberEventIds(m).includes(eventId)
  );
  if (usedByMembers.length > 0) {
    throw new Error(
      `Event tidak dapat dihapus karena masih diikuti oleh ${usedByMembers.length} anggota.`
    );
  }
  const usedByMeetings = meetings.filter((mt) => (mt.eventIds ?? []).includes(eventId));
  if (usedByMeetings.length > 0) {
    throw new Error(
      `Event tidak dapat dihapus karena masih dipakai oleh ${usedByMeetings.length} pertemuan.`
    );
  }
  try {
    await deleteDoc(doc(db, 'periods', periodId, 'events', eventId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `periods/${periodId}/events/${eventId}`);
  }
}

export async function loadAttendanceMeetings(periodId: string): Promise<AttendanceMeeting[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'periods', periodId, 'meetings'), limit(500))
    );
    const list = snap.docs.map((d) => {
      const data = d.data() as AttendanceMeeting;
      const jenis: AttendanceMeeting['jenis'] =
        data.jenis === 'bersama' || data.jenis === 'dirman' ? data.jenis : 'event';
      const sifat: AttendanceMeeting['sifat'] =
        jenis === 'bersama' && data.sifat === 'tidak_wajib' ? 'tidak_wajib' : 'wajib';
      return {
        ...data,
        id: data.id || d.id,
        name: data.name || 'Pertemuan',
        date: typeof data.date === 'string' ? data.date : '',
        order: typeof data.order === 'number' && Number.isFinite(data.order) ? Math.trunc(data.order) : 0,
        jenis,
        eventIds: jenis === 'event' && Array.isArray(data.eventIds) ? data.eventIds : [],
        sifat,
        includeDirman: jenis === 'bersama' ? Boolean(data.includeDirman) : false,
        status: data.status === 'selesai' ? ('selesai' as const) : ('draf' as const),
        entries:
          data.entries && typeof data.entries === 'object' ? data.entries : {},
      };
    });
    return sortMeetings(list);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}/meetings`);
  }
}

export async function saveAttendanceMeeting(
  periodId: string,
  meeting: {
    id?: string;
    name: string;
    date: string;
    order: number;
    jenis: AttendanceMeeting['jenis'];
    eventIds: string[];
    sifat: AttendanceMeeting['sifat'];
    includeDirman: boolean;
    status: AttendanceMeeting['status'];
    entries?: Record<string, MeetingAttendanceEntry>;
  },
  existing?: AttendanceMeeting
): Promise<AttendanceMeeting> {
  const cleanName = meeting.name.trim();
  if (!cleanName) throw new Error('Nama pertemuan wajib diisi.');

  const jenis = meeting.jenis;
  const sifat: AttendanceMeeting['sifat'] =
    jenis === 'bersama' ? meeting.sifat : 'wajib';
  const includeDirman = jenis === 'bersama' ? Boolean(meeting.includeDirman) : false;
  const eventIds =
    jenis === 'event'
      ? Array.from(new Set((meeting.eventIds ?? []).filter(Boolean))).slice(0, 50)
      : [];

  if (jenis === 'event' && eventIds.length === 0) {
    throw new Error('Pilih minimal satu event untuk pertemuan jenis Event.');
  }

  const safeId =
    meeting.id ||
    makeSafeId('mtg', `${cleanName}-${Date.now().toString(36)}`).slice(0, 64);
  const cleanEntries = sanitizeMeetingEntries(
    meeting.entries !== undefined ? meeting.entries : existing?.entries,
    sifat
  );

  const payload: Omit<AttendanceMeeting, 'createdAt' | 'updatedAt'> = {
    id: safeId,
    name: cleanName.slice(0, 160),
    date: (meeting.date || '').trim().slice(0, 32),
    order: Math.max(0, Math.min(10000, Math.trunc(meeting.order || 0))),
    jenis,
    eventIds,
    sifat,
    includeDirman,
    status: meeting.status === 'selesai' ? 'selesai' : 'draf',
    entries: cleanEntries,
  };

  try {
    await setDoc(doc(db, 'periods', periodId, 'meetings', safeId), {
      ...payload,
      createdAt: existing?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      ...payload,
      createdAt: existing?.createdAt,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/meetings/${safeId}`);
  }
}

export async function duplicateAttendanceMeeting(
  periodId: string,
  source: AttendanceMeeting,
  nextOrder: number
): Promise<AttendanceMeeting> {
  return saveAttendanceMeeting(periodId, {
    name: `${source.name} (Salinan)`.slice(0, 160),
    date: source.date,
    order: nextOrder,
    jenis: source.jenis,
    eventIds: source.eventIds,
    sifat: source.sifat,
    includeDirman: source.includeDirman,
    status: 'draf',
    entries: {},
  });
}

export async function reorderAttendanceMeetings(
  periodId: string,
  orderedMeetings: AttendanceMeeting[]
): Promise<AttendanceMeeting[]> {
  const ops: Array<(batch: WriteBatch) => void> = orderedMeetings.map((mt, idx) => (batch) => {
    batch.set(doc(db, 'periods', periodId, 'meetings', mt.id), {
      id: mt.id,
      name: mt.name,
      date: mt.date || '',
      order: idx + 1,
      jenis: mt.jenis,
      eventIds: mt.jenis === 'event' ? mt.eventIds : [],
      sifat: mt.jenis === 'bersama' ? mt.sifat : 'wajib',
      includeDirman: mt.jenis === 'bersama' ? Boolean(mt.includeDirman) : false,
      status: mt.status,
      entries: sanitizeMeetingEntries(mt.entries, mt.jenis === 'bersama' ? mt.sifat : 'wajib'),
      createdAt: mt.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  try {
    if (ops.length > 0) await commitBatched(ops);
    return sortMeetings(orderedMeetings.map((mt, idx) => ({ ...mt, order: idx + 1 })));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}/meetings`);
  }
}

export async function saveMeetingEntries(
  periodId: string,
  meeting: AttendanceMeeting,
  nextEntries: Record<string, MeetingAttendanceEntry>
): Promise<AttendanceMeeting> {
  const cleanEntries = sanitizeMeetingEntries(nextEntries, meeting.sifat);
  try {
    await updateDoc(doc(db, 'periods', periodId, 'meetings', meeting.id), {
      entries: cleanEntries,
      updatedAt: serverTimestamp(),
    });
    return {
      ...meeting,
      entries: cleanEntries,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}/meetings/${meeting.id}`);
  }
}

export async function deleteAttendanceMeeting(
  periodId: string,
  meetingId: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'periods', periodId, 'meetings', meetingId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `periods/${periodId}/meetings/${meetingId}`);
  }
}

export async function batchUpsertAttendanceEvents(
  periodId: string,
  rows: Array<{
    name: string;
    type: AttendanceEvent['type'];
    order: number;
    matchedEventId?: string;
  }>,
  existingEvents: AttendanceEvent[]
): Promise<AttendanceEvent[]> {
  if (rows.length === 0) return sortEvents(existingEvents);
  const existingById = new Map(existingEvents.map((e) => [e.id, e]));
  const usedIds = new Set(existingEvents.map((e) => e.id));
  const ops: Array<(batch: WriteBatch) => void> = [];

  rows.forEach((row, idx) => {
    const cleanName = row.name.trim().slice(0, 120);
    if (!cleanName) return;
    const existing = row.matchedEventId ? existingById.get(row.matchedEventId) : undefined;
    let safeId = existing?.id || makeSafeId('evt', cleanName).slice(0, 64);
    if (!existing && usedIds.has(safeId)) {
      safeId = makeSafeId('evt', `${cleanName}-${Date.now().toString(36)}-${idx}`).slice(0, 64);
    }
    usedIds.add(safeId);
    const cleanOrder = Math.max(0, Math.min(10000, Math.trunc(row.order || 0)));
    const type: AttendanceEvent['type'] = row.type === 'projek' ? 'projek' : 'program';

    ops.push((batch) => {
      batch.set(doc(db, 'periods', periodId, 'events', safeId), {
        id: safeId,
        name: cleanName,
        type,
        order: cleanOrder,
        createdAt: existing?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  });

  try {
    if (ops.length > 0) await commitBatched(ops);
    return loadAttendanceEvents(periodId);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/events`);
  }
}

export async function batchUpsertAttendanceMeetings(
  periodId: string,
  rows: Array<{
    name: string;
    date: string;
    order: number;
    jenis: AttendanceMeeting['jenis'];
    eventIds: string[];
    sifat: AttendanceMeeting['sifat'];
    includeDirman: boolean;
    status: AttendanceMeeting['status'];
    matchedMeetingId?: string;
  }>,
  existingMeetings: AttendanceMeeting[]
): Promise<AttendanceMeeting[]> {
  if (rows.length === 0) return sortMeetings(existingMeetings);
  const existingById = new Map(existingMeetings.map((m) => [m.id, m]));
  const usedIds = new Set(existingMeetings.map((m) => m.id));
  const ops: Array<(batch: WriteBatch) => void> = [];

  rows.forEach((row, idx) => {
    const cleanName = row.name.trim().slice(0, 160);
    if (!cleanName) return;
    const existing = row.matchedMeetingId ? existingById.get(row.matchedMeetingId) : undefined;
    let safeId = existing?.id || makeSafeId('mtg', `${cleanName}-${Date.now().toString(36)}-${idx}`).slice(0, 64);
    if (!existing && usedIds.has(safeId)) {
      safeId = makeSafeId('mtg', `${cleanName}-${Date.now().toString(36)}-${idx}-x`).slice(0, 64);
    }
    usedIds.add(safeId);

    const jenis: AttendanceMeeting['jenis'] =
      row.jenis === 'bersama' || row.jenis === 'dirman' ? row.jenis : 'event';
    const sifat: AttendanceMeeting['sifat'] =
      jenis === 'bersama' && row.sifat === 'tidak_wajib' ? 'tidak_wajib' : 'wajib';
    const includeDirman = jenis === 'bersama' ? Boolean(row.includeDirman) : false;
    const eventIds =
      jenis === 'event'
        ? Array.from(new Set((row.eventIds ?? []).filter(Boolean))).slice(0, 50)
        : [];
    if (jenis === 'event' && eventIds.length === 0) return;

    const cleanEntries = sanitizeMeetingEntries(existing?.entries, sifat);
    const cleanOrder = Math.max(0, Math.min(10000, Math.trunc(row.order || 0)));
    const status: AttendanceMeeting['status'] = row.status === 'selesai' ? 'selesai' : 'draf';

    ops.push((batch) => {
      batch.set(doc(db, 'periods', periodId, 'meetings', safeId), {
        id: safeId,
        name: cleanName,
        date: (row.date || '').trim().slice(0, 32),
        order: cleanOrder,
        jenis,
        eventIds,
        sifat,
        includeDirman,
        status,
        entries: cleanEntries,
        createdAt: existing?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  });

  try {
    if (ops.length > 0) await commitBatched(ops);
    return loadAttendanceMeetings(periodId);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/meetings`);
  }
}

export async function batchSaveMeetingEntries(
  periodId: string,
  updates: Array<{
    meeting: AttendanceMeeting;
    entries: Record<string, MeetingAttendanceEntry>;
  }>
): Promise<AttendanceMeeting[]> {
  if (updates.length === 0) return loadAttendanceMeetings(periodId);
  const ops: Array<(batch: WriteBatch) => void> = updates.map(({ meeting, entries }) => {
    const cleanEntries = sanitizeMeetingEntries(entries, meeting.sifat);
    return (batch) => {
      batch.update(doc(db, 'periods', periodId, 'meetings', meeting.id), {
        entries: cleanEntries,
        updatedAt: serverTimestamp(),
      });
    };
  });
  try {
    await commitBatched(ops);
    return loadAttendanceMeetings(periodId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}/meetings`);
  }
}
