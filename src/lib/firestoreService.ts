import {
  arrayRemove,
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type WriteBatch,
} from 'firebase/firestore';
import {
  DEFAULT_OPEN_QUESTION,
  DEFAULT_PERIOD_ID,
  DEFAULT_PERIOD_NAME,
  DEFAULT_QUESTION_ITEMS,
  DEFAULT_QUESTIONS,
  isPrimaryAdminEmail,
  MEMBER_SESSION_KEY,
  MEMBER_SESSION_TTL_MS,
} from './constants';
import { db, formatReadableError, handleFirestoreError, OperationType } from './firebase';
import { SAMPLE_ASSIGNMENTS, SAMPLE_MEMBERS } from './sampleData';
import { getMemberCategory, getMemberEventIds } from './attendanceUtils';
import type { BulkJobFailure, BulkJobProgress, RegenAllPlanItem } from './bulkJobState';
import type {
  AdminDashboardData,
  AdminMember,
  AdminUser,
  AssessmentResponse,
  AssessmentScores,
  Assignment,
  AttendanceEvent,
  EmailLog,
  EmailLogStatus,
  LoginLog,
  LoginStat,
  MemberCategory,
  MemberLevel,
  MemberPortal,
  MemberSession,
  ParsedAssignmentRow,
  ParsedMemberRow,
  Period,
  PortalAssignmentItem,
  PortalProgress,
  PublishedMemberRankingSnapshot,
  QuestionItem,
  RaterListDoc,
  RaterListItem,
  RelationshipRole,
} from './types';
import { resolveMemberLevel } from './rankingUtils';
import {
  clearLoginAttempts,
  deadlineDateToWibDate,
  formatCodeDisplay,
  generateRandomAccessCode,
  getLoginAttemptState,
  hashMemberCode,
  isValidMemberCode,
  isValidWhatsapp,
  makeAssignmentId,
  makeMemberId,
  makeSafeId,
  normalizeCodeString,
  normalizeWhatsapp,
  recordFailedLoginAttempt,
  syncLegacyPeriodFields,
  validateComment,
} from './utils';

const MAX_BATCH_OPS = 380;
const RESUMABLE_CHUNK_SIZE = 25;

async function commitBatched(ops: Array<(batch: WriteBatch) => void>): Promise<void> {
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    chunk.forEach((op) => op(batch));
    await batch.commit();
  }
}

interface ResumableItem {
  key: string;
  label: string;
  apply: (batch: WriteBatch) => void;
}

async function runChunkedResumable(params: {
  items: ResumableItem[];
  skipKeys?: Set<string>;
  phase: string;
  onProgress?: (p: BulkJobProgress) => void;
  onChunkDone?: (completedKeys: string[], failed: BulkJobFailure[]) => void;
}): Promise<{
  completedKeys: string[];
  failed: BulkJobFailure[];
  succeeded: number;
  skipped: number;
}> {
  const { items, skipKeys = new Set<string>(), phase, onProgress, onChunkDone } = params;
  const completedKeys: string[] = Array.from(skipKeys);
  const failed: BulkJobFailure[] = [];
  const pending = items.filter((item) => !skipKeys.has(item.key));
  const skipped = items.length - pending.length;
  let succeeded = 0;
  let processed = skipped;

  const emit = () => {
    onProgress?.({
      done: processed,
      total: items.length,
      succeeded,
      skipped,
      failed: failed.length,
      phase,
    });
  };

  emit();

  for (let i = 0; i < pending.length; i += RESUMABLE_CHUNK_SIZE) {
    const chunk = pending.slice(i, i + RESUMABLE_CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const item of chunk) {
        item.apply(batch);
      }
      await batch.commit();
      for (const item of chunk) {
        completedKeys.push(item.key);
        succeeded++;
        processed++;
      }
    } catch {
      // Fallback: commit each item individually so only truly failing items are reported.
      for (const item of chunk) {
        try {
          const single = writeBatch(db);
          item.apply(single);
          await single.commit();
          completedKeys.push(item.key);
          succeeded++;
        } catch (err) {
          failed.push({
            id: item.key,
            label: item.label,
            error: formatReadableError(err),
          });
        }
        processed++;
      }
    }
    onChunkDone?.(completedKeys, failed);
    emit();
  }

  return { completedKeys, failed, succeeded, skipped };
}

/**
 * Checks each oldHash -> newHash pair and prepares Firestore ops to move any
 * published raport snapshot to the new hash while updating its internal codeHash
 * and deleting the old document. Idempotent if already moved.
 */
async function buildMovePublishedRaportOps(
  periodId: string,
  pairs: Array<{ oldHash: string; newHash: string }>
): Promise<{
  opsByOldHash: Map<string, (batch: WriteBatch) => void>;
  movedCount: number;
}> {
  const opsByOldHash = new Map<string, (batch: WriteBatch) => void>();
  let movedCount = 0;
  const seen = new Set<string>();

  for (const { oldHash, newHash } of pairs) {
    if (!oldHash || !newHash || oldHash === newHash || seen.has(oldHash)) continue;
    seen.add(oldHash);
    const oldRaportRef = doc(db, 'periods', periodId, 'published_raports', oldHash);
    const oldRaportSnap = await getDoc(oldRaportRef);
    if (oldRaportSnap.exists()) {
      const oldRaportData = oldRaportSnap.data();
      const newRaportRef = doc(db, 'periods', periodId, 'published_raports', newHash);
      opsByOldHash.set(oldHash, (batch) => {
        batch.set(newRaportRef, {
          ...oldRaportData,
          codeHash: newHash,
        });
        batch.delete(oldRaportRef);
      });
      movedCount++;
    }
  }

  return { opsByOldHash, movedCount };
}

/**
 * Memindahkan seluruh dokumen login_logs, login_stats, dan member_rankings
 * dari oldHash ke newHash saat kode anggota diganti, mempertahankan timestamp asli.
 */
async function moveLoginLogsForHashPairs(
  periodId: string,
  pairs: Array<{ oldHash: string; newHash: string }>
): Promise<number> {
  const ops: Array<(batch: WriteBatch) => void> = [];
  let moved = 0;
  const seen = new Set<string>();

  for (const { oldHash, newHash } of pairs) {
    if (!oldHash || !newHash || oldHash === newHash || seen.has(oldHash)) continue;
    seen.add(oldHash);

    const movedLogIdMap = new Map<string, string>();
    try {
      const snap = await getDocs(
        query(
          collection(db, 'periods', periodId, 'login_logs'),
          where('codeHash', '==', oldHash),
          limit(500)
        )
      );
      for (const d of snap.docs) {
        const data = d.data() as { codeHash?: string; loggedInAt?: unknown };
        const suffixIdx = d.id.lastIndexOf('_');
        const dateSuffix = suffixIdx > 0 ? d.id.slice(suffixIdx + 1) : '';
        const isLegacyDaily =
          d.id.startsWith(`${oldHash}_`) && /^\d{4}-\d{2}-\d{2}$/.test(dateSuffix);
        const newRef = isLegacyDaily
          ? doc(db, 'periods', periodId, 'login_logs', `${newHash}_${dateSuffix}`)
          : doc(collection(db, 'periods', periodId, 'login_logs'));
        movedLogIdMap.set(d.id, newRef.id);
        const oldRef = d.ref;
        ops.push((batch) => {
          batch.set(newRef, {
            codeHash: newHash,
            loggedInAt: data.loggedInAt ?? serverTimestamp(),
          });
          batch.delete(oldRef);
        });
        moved++;
      }
    } catch {
      // Tetap lanjut agar pergantian kode tidak gagal total bila query log terhalang
    }

    // Pindahkan login_stats/{oldHash} -> login_stats/{newHash}
    try {
      const oldStatRef = doc(db, 'periods', periodId, 'login_stats', oldHash);
      const oldStatSnap = await getDoc(oldStatRef);
      if (oldStatSnap.exists()) {
        const oldStat = oldStatSnap.data() as Partial<LoginStat>;
        const newStatRef = doc(db, 'periods', periodId, 'login_stats', newHash);
        const newStatSnap = await getDoc(newStatRef);
        const existingNew = newStatSnap.exists() ? (newStatSnap.data() as Partial<LoginStat>) : null;
        const mergedTotal = Math.max(0, Number(oldStat.totalCount ?? 0)) + Math.max(0, Number(existingNew?.totalCount ?? 0));
        const mappedLastLogId = oldStat.lastLogId
          ? movedLogIdMap.get(oldStat.lastLogId) ?? oldStat.lastLogId
          : existingNew?.lastLogId ?? '';
        ops.push((batch) => {
          batch.set(newStatRef, {
            codeHash: newHash,
            totalCount: mergedTotal,
            lastLoginAt: oldStat.lastLoginAt ?? existingNew?.lastLoginAt ?? serverTimestamp(),
            lastLogId: mappedLastLogId,
          });
          batch.delete(oldStatRef);
        });
      }
    } catch {
      // Tetap lanjut
    }

    // Pindahkan member_rankings/{oldHash} -> member_rankings/{newHash} bila peringkat sudah terbit
    try {
      const oldRankRef = doc(db, 'periods', periodId, 'member_rankings', oldHash);
      const oldRankSnap = await getDoc(oldRankRef);
      if (oldRankSnap.exists()) {
        const rankData = oldRankSnap.data() as Record<string, unknown>;
        const newRankRef = doc(db, 'periods', periodId, 'member_rankings', newHash);
        ops.push((batch) => {
          batch.set(newRankRef, {
            ...rankData,
            codeHash: newHash,
          });
          batch.delete(oldRankRef);
        });
      }
    } catch {
      // Tetap lanjut
    }
  }

  if (ops.length > 0) {
    await commitBatched(ops);
  }
  return moved;
}

/**
 * Mencatat SETIAP login anggota yang BERHASIL dalam satu writeBatch atomik:
 * - periods/{periodId}/login_logs/{idAcak}: codeHash, loggedInAt (waktu server)
 * - periods/{periodId}/login_stats/{codeHash}: totalCount (+1), lastLoginAt, lastLogId
 * Tidak menyimpan kode akses. Gagal mencatat tidak pernah memblokir login.
 */
export async function recordMemberLoginLog(periodId: string, codeHash: string): Promise<void> {
  try {
    const logRef = doc(collection(db, 'periods', periodId, 'login_logs'));
    const statRef = doc(db, 'periods', periodId, 'login_stats', codeHash);
    const batch = writeBatch(db);
    batch.set(logRef, {
      codeHash,
      loggedInAt: serverTimestamp(),
    });
    batch.set(
      statRef,
      {
        codeHash,
        totalCount: increment(1),
        lastLoginAt: serverTimestamp(),
        lastLogId: logRef.id,
      },
      { merge: true }
    );
    await batch.commit();
  } catch {
    // Sengaja diabaikan: kegagalan mencatat riwayat tidak boleh menghambat login anggota.
  }
}

// ============================================================
// SESSION STORAGE HELPERS (NO PLAINTEXT CODE STORED)
// ============================================================

export function readMemberSession(): MemberSession | null {
  try {
    const raw = sessionStorage.getItem(MEMBER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MemberSession>;
    if (!parsed.periodId || !parsed.codeHash || !parsed.expiresAt) return null;
    if (Date.now() >= parsed.expiresAt) {
      sessionStorage.removeItem(MEMBER_SESSION_KEY);
      return null;
    }
    return {
      periodId: parsed.periodId,
      codeHash: parsed.codeHash,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

export function saveMemberSession(periodId: string, codeHash: string): MemberSession {
  const session: MemberSession = {
    periodId,
    codeHash,
    expiresAt: Date.now() + MEMBER_SESSION_TTL_MS,
  };
  try {
    sessionStorage.setItem(MEMBER_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage error
  }
  return session;
}

export function clearMemberSession(): void {
  try {
    sessionStorage.removeItem(MEMBER_SESSION_KEY);
  } catch {
    // Ignore
  }
}

// ============================================================
// PUBLIC / MEMBER OPERATIONS (QUOTA-EFFICIENT, ZERO LIST ON PII)
// ============================================================

export async function getActivePeriodInfo(): Promise<Period | null> {
  try {
    const settingsSnap = await getDoc(doc(db, 'settings', 'app'));
    const activePeriodId = settingsSnap.exists()
      ? (settingsSnap.data().activePeriodId as string) || DEFAULT_PERIOD_ID
      : DEFAULT_PERIOD_ID;

    const periodSnap = await getDoc(doc(db, 'periods', activePeriodId));
    if (!periodSnap.exists()) return null;
    return periodSnap.data() as Period;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/app');
  }
}

export interface MemberPortalBundle {
  period: Period;
  portal: MemberPortal;
  submittedIds: string[];
  rankingSnapshot: PublishedMemberRankingSnapshot | null;
  session: MemberSession;
}

export async function fetchMemberBundle(
  periodId: string,
  codeHash: string
): Promise<{
  period: Period;
  portal: MemberPortal;
  submittedIds: string[];
  rankingSnapshot: PublishedMemberRankingSnapshot | null;
} | null> {
  try {
    const [periodSnap, portalSnap, progressSnap, rankingSnap] = await Promise.all([
      getDoc(doc(db, 'periods', periodId)),
      getDoc(doc(db, 'periods', periodId, 'member_portals', codeHash)),
      getDoc(doc(db, 'periods', periodId, 'portal_progress', codeHash)),
      getDoc(doc(db, 'periods', periodId, 'member_rankings', codeHash)).catch(() => null),
    ]);

    if (!periodSnap.exists() || !portalSnap.exists()) return null;

    const period = periodSnap.data() as Period;
    const portal = portalSnap.data() as MemberPortal;
    const progress = progressSnap.exists() ? (progressSnap.data() as PortalProgress) : { submittedIds: [] };
    const rankingSnapshot =
      rankingSnap && rankingSnap.exists()
        ? (rankingSnap.data() as PublishedMemberRankingSnapshot)
        : null;

    return {
      period,
      portal,
      submittedIds: Array.isArray(progress.submittedIds) ? progress.submittedIds : [],
      rankingSnapshot,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `periods/${periodId}/member_portals/${codeHash}`);
  }
}

export async function loginMemberWithCode(rawCode: string): Promise<MemberPortalBundle> {
  const lockState = getLoginAttemptState();
  if (lockState.lockUntil > Date.now()) {
    throw new Error('Terlalu banyak percobaan kode salah. Silakan tunggu hingga jeda selesai.');
  }

  const normalized = normalizeCodeString(rawCode);
  if (!isValidMemberCode(normalized)) {
    throw new Error('Masukkan kode akses 12 karakter (XXXX-XXXX-XXXX) dengan benar.');
  }

  const period = await getActivePeriodInfo();
  if (!period) {
    throw new Error('Periode penilaian belum disiapkan. Hubungi Andika Dwi Wicaksono, Manajer Supervision & Recruitment (supervision.ifl@gmail.com).');
  }

  const codeHash = await hashMemberCode(period.id, normalized);
  const bundle = await fetchMemberBundle(period.id, codeHash);

  if (!bundle) {
    recordFailedLoginAttempt();
    throw new Error('Kode tidak ditemukan. Periksa kembali kode akses yang Anda terima.');
  }

  if (!bundle.portal.active) {
    throw new Error('Akun Anda sedang dinonaktifkan pada periode ini. Hubungi Andika Dwi Wicaksono, Manajer Supervision & Recruitment (supervision.ifl@gmail.com).');
  }

  clearLoginAttempts();
  // Catat riwayat login secara asinkron tanpa menghalangi masuknya anggota
  void recordMemberLoginLog(period.id, codeHash);
  const session = saveMemberSession(period.id, codeHash);
  return { ...bundle, session };
}

export async function submitMemberAssessment(params: {
  periodId: string;
  codeHash: string;
  portal: MemberPortal;
  assignment: PortalAssignmentItem;
  scaleQuestionIds: string[];
  scores: Record<string, number>;
  comment: string;
  currentSubmittedIds: string[];
}): Promise<void> {
  const {
    periodId,
    codeHash,
    portal,
    assignment,
    scaleQuestionIds,
    scores,
    comment,
    currentSubmittedIds,
  } = params;
  const responseRef = doc(db, 'periods', periodId, 'responses', assignment.assignmentId);
  const progressRef = doc(db, 'periods', periodId, 'portal_progress', codeHash);
  const ratingStatusRef = doc(db, 'periods', periodId, 'rating_status', assignment.assignmentId);

  const cleanComment = comment.trim();
  const commentErr = validateComment(cleanComment);
  if (commentErr) {
    throw new Error(commentErr);
  }

  const cleanScores: Record<string, number> = {};
  for (const qId of scaleQuestionIds) {
    const val = scores[qId];
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 1 || val > 5) {
      throw new Error('Semua pertanyaan skala wajib dijawab dengan nilai bulat 1 sampai 5.');
    }
    cleanScores[qId] = val;
  }

  const payload: Record<string, unknown> = {
    assignmentId: assignment.assignmentId,
    evaluatorId: portal.evaluatorId,
    evaluateeId: assignment.evaluateeId,
    relationship: assignment.relationship,
    codeHash,
    scores: cleanScores,
    comment: cleanComment,
    submittedAt: serverTimestamp(),
  };

  // Explicit append guarantees the newly submitted assignmentId is strictly the LAST element
  // so Firestore security rules can verify atomic creation with getAfter()/existsAfter().
  const nextSubmittedIds = [
    ...currentSubmittedIds.filter((id) => id !== assignment.assignmentId),
    assignment.assignmentId,
  ];

  try {
    const batch = writeBatch(db);
    batch.set(responseRef, payload);
    batch.update(progressRef, {
      submittedIds: nextSubmittedIds,
      updatedAt: serverTimestamp(),
    });
    // Store ONLY completion flag without timestamp so submission time cannot be inferred
    batch.set(ratingStatusRef, { completed: true });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}/responses/${assignment.assignmentId}`);
  }
}

// ============================================================
// ADMIN AUTH & REGISTRY
// ============================================================

export async function checkEmailIsAdmin(email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  const lower = email.trim().toLowerCase();
  if (isPrimaryAdminEmail(lower)) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', lower));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function listAdminUsers(): Promise<AdminUser[]> {
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(100)));
    return snap.docs.map((d) => d.data() as AdminUser);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admins');
  }
}

export async function addAdminUser(email: string, addedBy: string): Promise<void> {
  const lower = email.trim().toLowerCase();
  try {
    await setDoc(doc(db, 'admins', lower), {
      email: lower,
      addedBy,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `admins/${lower}`);
  }
}

export async function removeAdminUser(email: string): Promise<void> {
  const lower = email.trim().toLowerCase();
  try {
    await deleteDoc(doc(db, 'admins', lower));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${lower}`);
  }
}

// ============================================================
// ADMIN PERIOD MANAGEMENT
// ============================================================

export async function listPeriods(): Promise<{ periods: Period[]; activePeriodId: string | null }> {
  try {
    const [settingsSnap, periodsSnap] = await Promise.all([
      getDoc(doc(db, 'settings', 'app')),
      getDocs(query(collection(db, 'periods'), limit(50))),
    ]);

    const periods = periodsSnap.docs
      .map((d) => d.data() as Period)
      .sort((a, b) => {
        const at = a.createdAt?.toMillis?.() ?? 0;
        const bt = b.createdAt?.toMillis?.() ?? 0;
        return bt - at;
      });

    const activePeriodId = settingsSnap.exists()
      ? (settingsSnap.data().activePeriodId as string) || null
      : periods[0]?.id ?? null;

    return { periods, activePeriodId };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'periods');
  }
}

export async function ensureInitialPeriod(): Promise<Period> {
  const { periods } = await listPeriods();
  if (periods.length > 0) return periods[0];

  return createPeriod({
    id: DEFAULT_PERIOD_ID,
    name: DEFAULT_PERIOD_NAME,
    deadline: '',
    isOpen: true,
    setAsActive: true,
  });
}

export async function createPeriod(params: {
  id?: string;
  name: string;
  deadline: string;
  isOpen: boolean;
  questions?: string[];
  questionItems?: QuestionItem[];
  openQuestion?: string;
  setAsActive?: boolean;
  cloneMembersFromPeriodId?: string;
}): Promise<Period> {
  const safeId = params.id ? makeSafeId('', params.id).replace(/^-+/, '') : makeSafeId('periode', `${params.name}-${Date.now().toString(36)}`);
  const questionItems =
    params.questionItems && params.questionItems.length > 0
      ? params.questionItems
      : DEFAULT_QUESTION_ITEMS.map((i) => ({ ...i }));
  const synced = syncLegacyPeriodFields(questionItems);
  const questions = params.questions ?? synced.questions;
  const openQuestion = params.openQuestion !== undefined ? params.openQuestion.trim() : synced.openQuestion;

  try {
    const deadlineDate = deadlineDateToWibDate(params.deadline);
    await setDoc(doc(db, 'periods', safeId), {
      id: safeId,
      name: params.name.trim(),
      isOpen: params.isOpen,
      deadline: params.deadline.trim(),
      deadlineAt: deadlineDate ? Timestamp.fromDate(deadlineDate) : null,
      questions,
      questionItems,
      scaleQuestionIds: synced.scaleQuestionIds,
      openQuestion,
      memberCount: 0,
      assignmentCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (params.setAsActive !== false) {
      await setDoc(doc(db, 'settings', 'app'), {
        activePeriodId: safeId,
        updatedAt: serverTimestamp(),
      });
    }

    if (params.cloneMembersFromPeriodId) {
      const [oldEventsSnap, oldMembersSnap] = await Promise.all([
        getDocs(query(collection(db, 'periods', params.cloneMembersFromPeriodId, 'events'), limit(200))),
        getDocs(query(collection(db, 'periods', params.cloneMembersFromPeriodId, 'admin_members'), limit(1000))),
      ]);

      const oldEvents = oldEventsSnap.docs.map((d) => d.data() as AttendanceEvent);
      const eventOps: Array<(batch: WriteBatch) => void> = [];
      for (const ev of oldEvents) {
        eventOps.push((batch) => {
          batch.set(doc(db, 'periods', safeId, 'events', ev.id), {
            id: ev.id,
            name: ev.name.trim().slice(0, 120),
            type: ev.type,
            order: Math.max(0, Math.min(10000, Math.round(ev.order ?? 0))),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
      }
      if (eventOps.length > 0) {
        await commitBatched(eventOps);
      }

      const oldMembers = oldMembersSnap.docs.map((d) => d.data() as AdminMember);
      const clonedMembers: AdminMember[] = [];
      const usedCodes = new Set<string>();
      const ops: Array<(batch: WriteBatch) => void> = [];

      for (const m of oldMembers) {
        const newCode = generateRandomAccessCode(usedCodes);
        usedCodes.add(newCode);
        const newHash = await hashMemberCode(safeId, newCode);
        const clonedKategori = getMemberCategory(m);
        const clonedEventIds = clonedKategori === 'staf' ? getMemberEventIds(m) : [];
        const nextMember: AdminMember = {
          ...m,
          code: newCode,
          codeHash: newHash,
          kategori: clonedKategori,
          eventIds: clonedEventIds,
          joinDate: m.joinDate ?? '',
        };
        clonedMembers.push(nextMember);
        ops.push((batch) => {
          batch.set(doc(db, 'periods', safeId, 'admin_members', m.id), {
            id: m.id,
            code: newCode,
            codeHash: newHash,
            name: m.name,
            role: m.role,
            department: m.department,
            division: m.division,
            email: m.email,
            whatsapp: m.whatsapp ?? '',
            kategori: clonedKategori,
            eventIds: clonedEventIds,
            joinDate: m.joinDate ?? '',
            active: m.active,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
      }

      if (ops.length > 0) {
        await commitBatched(ops);
        await syncPortalsForPeriod(safeId, clonedMembers, [], []);
        await updateDoc(doc(db, 'periods', safeId), {
          memberCount: clonedMembers.length,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const snap = await getDoc(doc(db, 'periods', safeId));
    return snap.data() as Period;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `periods/${safeId}`);
  }
}

export async function setActivePeriodId(periodId: string): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'app'), {
      activePeriodId: periodId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'settings/app');
  }
}

export async function updatePeriodSettings(
  periodId: string,
  patch: Partial<
    Pick<
      Period,
      | 'name'
      | 'isOpen'
      | 'deadline'
      | 'questions'
      | 'questionItems'
      | 'openQuestion'
      | 'allowMemberSeeRaters'
      | 'raterReminderTemplate'
    >
  >
): Promise<Partial<Period>> {
  try {
    const periodRef = doc(db, 'periods', periodId);

    const nextUpdates: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    const localPatch: Partial<Period> = {};

    if (patch.name !== undefined) {
      nextUpdates.name = patch.name.trim();
      localPatch.name = patch.name.trim();
    }
    if (patch.isOpen !== undefined) {
      nextUpdates.isOpen = patch.isOpen;
      localPatch.isOpen = patch.isOpen;
    }
    if (patch.deadline !== undefined) {
      const cleanDeadline = patch.deadline.trim();
      const deadlineDate = deadlineDateToWibDate(cleanDeadline);
      const deadlineTs = deadlineDate ? Timestamp.fromDate(deadlineDate) : null;
      nextUpdates.deadline = cleanDeadline;
      nextUpdates.deadlineAt = deadlineTs;
      localPatch.deadline = cleanDeadline;
      localPatch.deadlineAt = deadlineTs;
    }
    if (patch.questionItems !== undefined) {
      const synced = syncLegacyPeriodFields(patch.questionItems);
      nextUpdates.questionItems = patch.questionItems;
      nextUpdates.questions = synced.questions;
      nextUpdates.scaleQuestionIds = synced.scaleQuestionIds;
      nextUpdates.openQuestion = synced.openQuestion;
      localPatch.questionItems = patch.questionItems;
      localPatch.questions = synced.questions;
      localPatch.scaleQuestionIds = synced.scaleQuestionIds;
      localPatch.openQuestion = synced.openQuestion;
    } else {
      if (patch.questions !== undefined) {
        nextUpdates.questions = patch.questions;
        localPatch.questions = patch.questions;
      }
      if (patch.openQuestion !== undefined) {
        nextUpdates.openQuestion = patch.openQuestion.trim();
        localPatch.openQuestion = patch.openQuestion.trim();
      }
    }
    if (patch.allowMemberSeeRaters !== undefined) {
      nextUpdates.allowMemberSeeRaters = Boolean(patch.allowMemberSeeRaters);
      localPatch.allowMemberSeeRaters = Boolean(patch.allowMemberSeeRaters);
    }
    if (patch.raterReminderTemplate !== undefined) {
      const cleanTpl = patch.raterReminderTemplate.trim().slice(0, 600);
      nextUpdates.raterReminderTemplate = cleanTpl;
      localPatch.raterReminderTemplate = cleanTpl;
    }

    await updateDoc(periodRef, nextUpdates);
    return localPatch;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `periods/${periodId}`);
  }
}

/**
 * Menyelaraskan field deadlineAt pada periode lama yang belum memiliki Timestamp WIB.
 */
export async function syncLegacyPeriodDeadline(period: Period): Promise<Period> {
  if ('deadlineAt' in period && (period.deadlineAt === null || period.deadlineAt !== undefined)) {
    return period;
  }
  const deadlineDate = deadlineDateToWibDate(period.deadline);
  const deadlineTs = deadlineDate ? Timestamp.fromDate(deadlineDate) : null;
  try {
    await updateDoc(doc(db, 'periods', period.id), {
      deadlineAt: deadlineTs,
      updatedAt: serverTimestamp(),
    });
    return { ...period, deadlineAt: deadlineTs };
  } catch {
    return period;
  }
}

// ============================================================
// ADMIN DASHBOARD LOADING & PORTAL SYNC
// ============================================================

export async function loadAdminDashboardData(periodId: string): Promise<AdminDashboardData> {
  try {
    const [periodSnap, membersSnap, assignmentsSnap, responsesSnap, emailLogsSnap] = await Promise.all([
      getDoc(doc(db, 'periods', periodId)),
      getDocs(query(collection(db, 'periods', periodId, 'admin_members'), limit(1000))),
      getDocs(query(collection(db, 'periods', periodId, 'assignments'), limit(5000))),
      getDocs(query(collection(db, 'periods', periodId, 'responses'), limit(5000))),
      getDocs(query(collection(db, 'periods', periodId, 'email_logs'), limit(1000))),
    ]);

    if (!periodSnap.exists()) {
      throw new Error('Periode tidak ditemukan.');
    }

    const members = membersSnap.docs
      .map((d) => d.data() as AdminMember)
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));

    const assignments = assignmentsSnap.docs
      .map((d) => d.data() as Assignment)
      .sort((a, b) => a.evaluatorName.localeCompare(b.evaluatorName, 'id'));

    const responses = responsesSnap.docs.map((d) => d.data() as AssessmentResponse);

    const emailLogs: Record<string, EmailLog> = {};
    for (const d of emailLogsSnap.docs) {
      const log = d.data() as EmailLog;
      emailLogs[log.memberId] = log;
    }

    return {
      period: periodSnap.data() as Period,
      members,
      assignments,
      responses,
      emailLogs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `periods/${periodId}`);
  }
}

async function syncAffectedPortalsForPeriod(params: {
  periodId: string;
  members: AdminMember[];
  assignments: Assignment[];
  responses: AssessmentResponse[];
  portalMemberIds: Set<string>;
  progressMemberIds: Set<string>;
  raterListMemberIds: Set<string>;
  staleCodeHashesToDelete?: string[];
}): Promise<void> {
  const {
    periodId,
    members,
    assignments,
    responses,
    portalMemberIds,
    progressMemberIds,
    raterListMemberIds,
    staleCodeHashesToDelete = [],
  } = params;

  const memberById = new Map<string, AdminMember>();
  members.forEach((m) => memberById.set(m.id, m));

  const validHashes = new Set(members.map((m) => m.codeHash));
  const ops: Array<(batch: WriteBatch) => void> = [];

  for (const oldHash of staleCodeHashesToDelete) {
    if (!validHashes.has(oldHash)) {
      ops.push((batch) => {
        batch.delete(doc(db, 'periods', periodId, 'member_portals', oldHash));
        batch.delete(doc(db, 'periods', periodId, 'portal_progress', oldHash));
        batch.delete(doc(db, 'periods', periodId, 'rater_lists', oldHash));
      });
    }
  }

  // Only index assignments/responses if we actually need to write at least one doc
  const needPortal = portalMemberIds.size > 0 || progressMemberIds.size > 0;
  const needRater = raterListMemberIds.size > 0;

  const assignmentsByEvaluator = new Map<string, PortalAssignmentItem[]>();
  const ratersByEvaluatee = new Map<string, RaterListItem[]>();
  const submittedByEvaluator = new Map<string, string[]>();

  if (needPortal || needRater) {
    for (const asg of assignments) {
      if (needPortal && (portalMemberIds.has(asg.evaluatorId) || progressMemberIds.has(asg.evaluatorId))) {
        const evaluatee = memberById.get(asg.evaluateeId);
        if (evaluatee) {
          const list = assignmentsByEvaluator.get(asg.evaluatorId) ?? [];
          list.push({
            assignmentId: asg.id,
            evaluateeId: evaluatee.id,
            evaluateeName: evaluatee.name,
            evaluateeRole: evaluatee.role,
            evaluateeDept: evaluatee.department,
            evaluateeDivision: evaluatee.division,
            relationship: asg.relationship,
          });
          assignmentsByEvaluator.set(asg.evaluatorId, list);
        }
      }
      if (needRater && raterListMemberIds.has(asg.evaluateeId)) {
        const evaluator = memberById.get(asg.evaluatorId);
        const evaluatee = memberById.get(asg.evaluateeId);
        if (evaluator && evaluatee) {
          const rawWa = normalizeWhatsapp(evaluator.whatsapp);
          const list = ratersByEvaluatee.get(asg.evaluateeId) ?? [];
          list.push({
            assignmentId: asg.id,
            name: evaluator.name,
            whatsapp: isValidWhatsapp(rawWa) ? rawWa : '',
          });
          ratersByEvaluatee.set(asg.evaluateeId, list);
        }
      }
    }
  }

  if (progressMemberIds.size > 0) {
    for (const resp of responses) {
      if (!progressMemberIds.has(resp.evaluatorId)) continue;
      const list = submittedByEvaluator.get(resp.evaluatorId) ?? [];
      list.push(resp.assignmentId);
      submittedByEvaluator.set(resp.evaluatorId, list);
    }
  }

  for (const m of members) {
    const doPortal = portalMemberIds.has(m.id);
    const doProgress = progressMemberIds.has(m.id);
    const doRater = raterListMemberIds.has(m.id);
    if (!doPortal && !doProgress && !doRater) continue;

    const peerList =
      doPortal || doProgress
        ? (assignmentsByEvaluator.get(m.id) ?? []).sort((a, b) =>
            a.evaluateeName.localeCompare(b.evaluateeName, 'id')
          )
        : [];
    const allowedIds = doPortal || doProgress ? peerList.map((p) => p.assignmentId) : [];

    ops.push((batch) => {
      if (doPortal) {
        const ownWaRaw = normalizeWhatsapp(m.whatsapp);
        const ownWa = isValidWhatsapp(ownWaRaw) ? ownWaRaw : '';
        batch.set(doc(db, 'periods', periodId, 'member_portals', m.codeHash), {
          evaluatorId: m.id,
          evaluatorName: m.name,
          role: m.role,
          department: m.department,
          division: m.division,
          ...(ownWa ? { whatsapp: ownWa } : {}),
          active: m.active,
          allowedAssignmentIds: allowedIds,
          assignments: peerList,
          updatedAt: serverTimestamp(),
        });
      }
      if (doProgress) {
        const submittedIds = Array.from(
          new Set((submittedByEvaluator.get(m.id) ?? []).filter((id) => allowedIds.includes(id)))
        );
        batch.set(doc(db, 'periods', periodId, 'portal_progress', m.codeHash), {
          submittedIds,
          updatedAt: serverTimestamp(),
        });
      }
      if (doRater) {
        const raterList = (ratersByEvaluatee.get(m.id) ?? []).sort((a, b) =>
          a.name.localeCompare(b.name, 'id')
        );
        batch.set(doc(db, 'periods', periodId, 'rater_lists', m.codeHash), {
          raters: raterList,
          updatedAt: serverTimestamp(),
        });
      }
    });
  }

  if (ops.length > 0) {
    await commitBatched(ops);
  }
}

export async function syncPortalsForPeriod(
  periodId: string,
  members: AdminMember[],
  assignments: Assignment[],
  responses: AssessmentResponse[],
  staleCodeHashesToDelete: string[] = []
): Promise<void> {
  const allIds = new Set(members.map((m) => m.id));
  await syncAffectedPortalsForPeriod({
    periodId,
    members,
    assignments,
    responses,
    portalMemberIds: allIds,
    progressMemberIds: allIds,
    raterListMemberIds: allIds,
    staleCodeHashesToDelete,
  });
}

async function updatePeriodCounts(
  periodId: string,
  memberCount: number,
  assignmentCount: number
): Promise<void> {
  await updateDoc(doc(db, 'periods', periodId), {
    memberCount,
    assignmentCount,
    updatedAt: serverTimestamp(),
  });
}

// ============================================================
// ADMIN CSV IMPORT (MEMBERS & ASSIGNMENTS)
// ============================================================

export async function importMembersFromPreview(params: {
  periodId: string;
  rows: ParsedMemberRow[];
  existingMembers: AdminMember[];
  existingAssignments: Assignment[];
  existingResponses: AssessmentResponse[];
  replaceExisting: boolean;
  skipKeys?: Set<string>;
  onProgress?: (p: BulkJobProgress) => void;
  onChunkDone?: (completedKeys: string[], failed: BulkJobFailure[]) => void;
}): Promise<{
  nextMembers: AdminMember[];
  nextAssignments: Assignment[];
  completedKeys: string[];
  failed: BulkJobFailure[];
  succeeded: number;
  skipped: number;
  movedRaports: number;
}> {
  const {
    periodId,
    rows,
    existingMembers,
    existingAssignments,
    existingResponses,
    replaceExisting,
    skipKeys,
    onProgress,
    onChunkDone,
  } = params;
  const validRows = rows.filter((r) => r.errors.length === 0);
  const existingById = new Map<string, AdminMember>();
  for (const m of existingMembers) {
    existingById.set(m.id, m);
  }

  const incomingById = new Map<string, AdminMember>();
  for (const row of validRows) {
    const id = await makeMemberId(row.nama, row.email || row.kode);
    const codeHash = await hashMemberCode(periodId, row.kode);
    const existing = existingById.get(id);
    const normalizedWa = normalizeWhatsapp(row.whatsapp);
    const nextKategori: MemberCategory = row.kategori || existing?.kategori || 'staf';
    const nextEventIds =
      nextKategori === 'staf' ? Array.from(new Set(row.eventIds ?? [])) : [];
    incomingById.set(id, {
      id,
      code: row.kode,
      codeHash,
      name: row.nama,
      role: row.jabatan,
      department: row.departemen,
      division: row.divisi,
      email: row.email,
      whatsapp: isValidWhatsapp(normalizedWa) ? normalizedWa : '',
      kategori: nextKategori,
      level: existing?.level !== undefined ? existing.level : resolveMemberLevel({ role: row.jabatan }),
      eventIds: nextEventIds,
      joinDate: row.joinDate !== undefined ? row.joinDate : existing?.joinDate ?? '',
      active: true,
      createdAt: existing?.createdAt,
    });
  }

  const staleHashes: string[] = [];
  const portalIds = new Set<string>();
  const progressIds = new Set<string>();
  const raterListIds = new Set<string>();
  const changedProfileIds = new Set<string>();
  const changedRaterInfoIds = new Set<string>();
  const raportMovePairs: Array<{ oldHash: string; newHash: string }> = [];
  const deleteOps: Array<(batch: WriteBatch) => void> = [];

  if (replaceExisting) {
    for (const old of existingMembers) {
      if (!incomingById.has(old.id)) {
        staleHashes.push(old.codeHash);
        deleteOps.push((batch) => {
          batch.delete(doc(db, 'periods', periodId, 'admin_members', old.id));
        });
      }
    }
  }

  const nextMap = new Map<string, AdminMember>();
  if (!replaceExisting) {
    for (const old of existingMembers) {
      nextMap.set(old.id, old);
    }
  }

  const pendingMemberWrites: Array<{
    memberObj: AdminMember;
    old?: AdminMember;
    newCat: MemberCategory;
    hashChanged: boolean;
  }> = [];

  for (const memberObj of incomingById.values()) {
    nextMap.set(memberObj.id, memberObj);
    const old = existingById.get(memberObj.id);
    const oldCat = old ? getMemberCategory(old) : 'staf';
    const newCat = getMemberCategory(memberObj);
    const oldEvs = old ? [...getMemberEventIds(old)].sort().join('|') : '';
    const newEvs = [...getMemberEventIds(memberObj)].sort().join('|');
    const unchanged =
      !replaceExisting &&
      old &&
      old.code === memberObj.code &&
      old.codeHash === memberObj.codeHash &&
      old.name === memberObj.name &&
      old.role === memberObj.role &&
      old.department === memberObj.department &&
      old.division === memberObj.division &&
      old.email === memberObj.email &&
      (old.whatsapp ?? '') === (memberObj.whatsapp ?? '') &&
      oldCat === newCat &&
      oldEvs === newEvs &&
      (old.joinDate ?? '') === (memberObj.joinDate ?? '') &&
      old.active === memberObj.active;

    if (unchanged) continue;

    const hashChanged = Boolean(old && old.codeHash !== memberObj.codeHash);
    if (hashChanged && old) {
      staleHashes.push(old.codeHash);
      raportMovePairs.push({ oldHash: old.codeHash, newHash: memberObj.codeHash });
    }
    pendingMemberWrites.push({ memberObj, old, newCat, hashChanged });
  }

  // B1: Look up any published raports whose owner's codeHash changed in this import.
  const { opsByOldHash, movedCount: movedRaports } =
    raportMovePairs.length > 0
      ? await buildMovePublishedRaportOps(periodId, raportMovePairs)
      : { opsByOldHash: new Map<string, (batch: WriteBatch) => void>(), movedCount: 0 };

  const writeItems: ResumableItem[] = pendingMemberWrites.map(({ memberObj, old, newCat }) => ({
    key: memberObj.id,
    label: `${memberObj.name} (${memberObj.code})`,
    apply: (batch) => {
      batch.set(doc(db, 'periods', periodId, 'admin_members', memberObj.id), {
        id: memberObj.id,
        code: memberObj.code,
        codeHash: memberObj.codeHash,
        name: memberObj.name,
        role: memberObj.role,
        department: memberObj.department,
        division: memberObj.division,
        email: memberObj.email,
        whatsapp: memberObj.whatsapp ?? '',
        kategori: newCat,
        ...(memberObj.level ? { level: memberObj.level } : { level: '' }),
        eventIds: newCat === 'staf' ? getMemberEventIds(memberObj) : [],
        joinDate: memberObj.joinDate ?? '',
        active: true,
        createdAt: old?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (old && old.codeHash !== memberObj.codeHash) {
        const moveOp = opsByOldHash.get(old.codeHash);
        if (moveOp) moveOp(batch);
      }
    },
  }));

  const runResult = await runChunkedResumable({
    items: writeItems,
    skipKeys,
    phase: 'Menyimpan data anggota',
    onProgress,
    onChunkDone,
  });

  const failedIdSet = new Set(runResult.failed.map((f) => f.id));
  const succeededIds = new Set(runResult.completedKeys);

  for (const { memberObj, old, hashChanged } of pendingMemberWrites) {
    if (failedIdSet.has(memberObj.id)) {
      // Preserve old record in local state if write failed.
      if (old) nextMap.set(memberObj.id, old);
      else nextMap.delete(memberObj.id);
      continue;
    }
    if (!old || hashChanged || replaceExisting) {
      portalIds.add(memberObj.id);
      progressIds.add(memberObj.id);
      raterListIds.add(memberObj.id);
    } else if (succeededIds.has(memberObj.id)) {
      portalIds.add(memberObj.id);
    }

    if (
      !old ||
      old.name !== memberObj.name ||
      old.role !== memberObj.role ||
      old.department !== memberObj.department ||
      old.division !== memberObj.division
    ) {
      changedProfileIds.add(memberObj.id);
    }
    if (!old || old.name !== memberObj.name || (old.whatsapp ?? '') !== (memberObj.whatsapp ?? '')) {
      changedRaterInfoIds.add(memberObj.id);
    }
  }

  // Pindahkan riwayat login anggota yang kodenya berubah pada impor CSV ini.
  if (raportMovePairs.length > 0) {
    await moveLoginLogsForHashPairs(
      periodId,
      raportMovePairs.filter((p) => !failedIdSet.has(pendingMemberWrites.find((w) => w.old?.codeHash === p.oldHash)?.memberObj.id ?? ''))
    );
  }

  // Only delete removed members / old assignments when ALL member writes succeeded (safe resume).
  if (replaceExisting && runResult.failed.length === 0) {
    try {
      if (deleteOps.length > 0) {
        await commitBatched(deleteOps);
      }
      if (existingAssignments.length > 0) {
        await commitBatched(
          existingAssignments.map((a) => (batch) => {
            batch.delete(doc(db, 'periods', periodId, 'assignments', a.id));
          })
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `periods/${periodId}/assignments`);
    }
  }

  const nextMembers = Array.from(nextMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  const nextAssignments =
    replaceExisting && runResult.failed.length === 0 ? [] : existingAssignments;

  if (!replaceExisting || runResult.failed.length > 0) {
    for (const asg of nextAssignments) {
      if (changedProfileIds.has(asg.evaluateeId)) portalIds.add(asg.evaluatorId);
      if (changedRaterInfoIds.has(asg.evaluatorId)) raterListIds.add(asg.evaluateeId);
    }
  }

  try {
    await syncAffectedPortalsForPeriod({
      periodId,
      members: nextMembers,
      assignments: nextAssignments,
      responses: existingResponses,
      portalMemberIds: portalIds,
      progressMemberIds: progressIds,
      raterListMemberIds: raterListIds,
      staleCodeHashesToDelete: runResult.failed.length === 0 ? staleHashes : [],
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}/member_portals`);
  }

  if (nextMembers.length !== existingMembers.length || nextAssignments.length !== existingAssignments.length) {
    try {
      await updatePeriodCounts(periodId, nextMembers.length, nextAssignments.length);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `periods/${periodId}`);
    }
  }

  return {
    nextMembers,
    nextAssignments,
    completedKeys: runResult.completedKeys,
    failed: runResult.failed,
    succeeded: runResult.succeeded,
    skipped: runResult.skipped,
    movedRaports,
  };
}

export async function importAssignmentsFromPreview(params: {
  periodId: string;
  rows: ParsedAssignmentRow[];
  members: AdminMember[];
  existingAssignments: Assignment[];
  existingResponses: AssessmentResponse[];
  replaceExisting: boolean;
  skipKeys?: Set<string>;
  onProgress?: (p: BulkJobProgress) => void;
  onChunkDone?: (completedKeys: string[], failed: BulkJobFailure[]) => void;
}): Promise<{
  nextAssignments: Assignment[];
  completedKeys: string[];
  failed: BulkJobFailure[];
  succeeded: number;
  skipped: number;
}> {
  const {
    periodId,
    rows,
    members,
    existingAssignments,
    existingResponses,
    replaceExisting,
    skipKeys,
    onProgress,
    onChunkDone,
  } = params;
  const validRows = rows.filter((r) => r.errors.length === 0 && r.evaluatorId && r.evaluateeId && r.normalizedRole);

  const memberById = new Map<string, AdminMember>();
  members.forEach((m) => memberById.set(m.id, m));

  const existingById = new Map<string, Assignment>();
  for (const old of existingAssignments) {
    existingById.set(old.id, old);
  }

  const nextMap = new Map<string, Assignment>();
  const affectedPortalIds = new Set<string>();
  const affectedRaterListIds = new Set<string>();
  const incomingIds = new Set<string>();

  if (!replaceExisting) {
    for (const old of existingAssignments) {
      nextMap.set(old.id, old);
    }
  }

  const pendingWrites: Array<{ asg: Assignment; old?: Assignment }> = [];

  for (const row of validRows) {
    const evaluator = memberById.get(row.evaluatorId!);
    const evaluatee = memberById.get(row.evaluateeId!);
    if (!evaluator || !evaluatee) continue;
    const id = await makeAssignmentId(evaluator.id, evaluatee.id);
    incomingIds.add(id);
    const old = existingById.get(id);
    const asg: Assignment = {
      id,
      evaluatorId: evaluator.id,
      evaluatorName: evaluator.name,
      evaluateeId: evaluatee.id,
      evaluateeName: evaluatee.name,
      relationship: row.normalizedRole!,
      createdAt: old?.createdAt,
    };
    nextMap.set(id, asg);

    const unchanged =
      !replaceExisting &&
      old &&
      old.relationship === asg.relationship &&
      old.evaluatorName === asg.evaluatorName &&
      old.evaluateeName === asg.evaluateeName;
    if (unchanged) continue;

    pendingWrites.push({ asg, old });
  }

  const writeItems: ResumableItem[] = pendingWrites.map(({ asg, old }) => ({
    key: asg.id,
    label: `${asg.evaluatorName} → ${asg.evaluateeName} (${asg.relationship})`,
    apply: (batch) => {
      batch.set(doc(db, 'periods', periodId, 'assignments', asg.id), {
        id: asg.id,
        evaluatorId: asg.evaluatorId,
        evaluatorName: asg.evaluatorName,
        evaluateeId: asg.evaluateeId,
        evaluateeName: asg.evaluateeName,
        relationship: asg.relationship,
        createdAt: old?.createdAt ?? serverTimestamp(),
      });
    },
  }));

  const runResult = await runChunkedResumable({
    items: writeItems,
    skipKeys,
    phase: 'Menyimpan pembagian penilai',
    onProgress,
    onChunkDone,
  });

  const failedIdSet = new Set(runResult.failed.map((f) => f.id));
  for (const { asg, old } of pendingWrites) {
    if (failedIdSet.has(asg.id)) {
      if (old) nextMap.set(asg.id, old);
      else nextMap.delete(asg.id);
      continue;
    }
    affectedPortalIds.add(asg.evaluatorId);
    affectedRaterListIds.add(asg.evaluateeId);
  }

  // Only delete stale assignments when all writes succeeded (safe resume).
  if (replaceExisting && runResult.failed.length === 0) {
    const deleteOps: Array<(batch: WriteBatch) => void> = [];
    for (const old of existingAssignments) {
      if (!incomingIds.has(old.id)) {
        affectedPortalIds.add(old.evaluatorId);
        affectedRaterListIds.add(old.evaluateeId);
        deleteOps.push((batch) => {
          batch.delete(doc(db, 'periods', periodId, 'assignments', old.id));
        });
      }
    }
    if (deleteOps.length > 0) {
      try {
        await commitBatched(deleteOps);
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `periods/${periodId}/assignments`);
      }
    }
  } else if (replaceExisting && runResult.failed.length > 0) {
    // Keep existing assignments that weren't replaced yet so nothing is lost on partial failure.
    for (const old of existingAssignments) {
      if (!nextMap.has(old.id)) nextMap.set(old.id, old);
    }
  }

  const nextAssignments = Array.from(nextMap.values()).sort((a, b) =>
    a.evaluatorName.localeCompare(b.evaluatorName, 'id')
  );

  try {
    await syncAffectedPortalsForPeriod({
      periodId,
      members,
      assignments: nextAssignments,
      responses: existingResponses,
      portalMemberIds: affectedPortalIds,
      progressMemberIds: new Set<string>(),
      raterListMemberIds: affectedRaterListIds,
    });
    if (nextAssignments.length !== existingAssignments.length) {
      await updatePeriodCounts(periodId, members.length, nextAssignments.length);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}/assignments`);
  }

  return {
    nextAssignments,
    completedKeys: runResult.completedKeys,
    failed: runResult.failed,
    succeeded: runResult.succeeded,
    skipped: runResult.skipped,
  };
}

// ============================================================
// ADMIN CRUD: MEMBERS, ASSIGNMENTS, CODES, RESET RESPONSE
// ============================================================

export async function saveMember(params: {
  periodId: string;
  member: {
    id?: string;
    code: string;
    name: string;
    role: string;
    department: string;
    division: string;
    email: string;
    whatsapp?: string;
    kategori?: MemberCategory;
    level?: MemberLevel | '';
    eventIds?: string[];
    joinDate?: string;
    active: boolean;
  };
  allMembers: AdminMember[];
  allAssignments: Assignment[];
  allResponses: AssessmentResponse[];
}): Promise<AdminMember> {
  const { periodId, member, allMembers, allAssignments, allResponses } = params;
  const rawNorm = normalizeCodeString(member.code);
  if (!isValidMemberCode(rawNorm)) {
    throw new Error('Kode harus berformat XXXX-XXXX-XXXX (12 karakter).');
  }
  const cleanCode = formatCodeDisplay(rawNorm);
  const conflict = allMembers.find(
    (m) => normalizeCodeString(m.code) === rawNorm && m.id !== member.id
  );
  if (conflict) {
    throw new Error(`Kode ${cleanCode} sudah dipakai oleh ${conflict.name}.`);
  }

  const rawWa = member.whatsapp?.trim() ?? '';
  const cleanWa = normalizeWhatsapp(rawWa);
  if (rawWa && !isValidWhatsapp(cleanWa)) {
    throw new Error('Format nomor WhatsApp tidak valid. Contoh: 081234567890 atau 6281234567890.');
  }

  const cleanName = member.name.trim();
  const cleanRole = member.role.trim();
  const cleanDept = member.department.trim();
  const cleanDiv = member.division.trim();
  const cleanEmail = member.email.trim();

  const id = member.id || (await makeMemberId(cleanName, cleanEmail || cleanCode));
  const existing = allMembers.find((m) => m.id === id);
  const codeHash = await hashMemberCode(periodId, cleanCode);

  const cleanKategori: MemberCategory = member.kategori ?? (existing ? getMemberCategory(existing) : 'staf');
  const cleanEventIds: string[] =
    cleanKategori === 'staf'
      ? Array.from(
          new Set(
            (member.eventIds !== undefined ? member.eventIds : existing ? getMemberEventIds(existing) : []).filter(
              Boolean
            )
          )
        ).slice(0, 50)
      : [];

  const cleanJoinDate = (member.joinDate !== undefined ? member.joinDate : existing?.joinDate ?? '').trim();
  if (cleanJoinDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanJoinDate)) {
    throw new Error('Format tanggal bergabung harus YYYY-MM-DD (mis. 2026-08-15).');
  }

  const cleanLevel: MemberLevel | '' =
    member.level !== undefined
      ? member.level
      : existing?.level !== undefined
        ? existing.level
        : resolveMemberLevel({ role: cleanRole });

  const updatedMember: AdminMember = {
    id,
    code: cleanCode,
    codeHash,
    name: cleanName,
    role: cleanRole,
    department: cleanDept,
    division: cleanDiv,
    email: cleanEmail,
    whatsapp: cleanWa,
    kategori: cleanKategori,
    level: cleanLevel,
    eventIds: cleanEventIds,
    joinDate: cleanJoinDate,
    active: member.active,
    createdAt: existing?.createdAt,
  };

  // Skip no-op write if nothing changed
  const existingCat = existing ? getMemberCategory(existing) : 'staf';
  const existingEvsKey = existing ? [...getMemberEventIds(existing)].sort().join('|') : '';
  const nextEvsKey = [...cleanEventIds].sort().join('|');
  if (
    existing &&
    existing.code === updatedMember.code &&
    existing.codeHash === updatedMember.codeHash &&
    existing.name === updatedMember.name &&
    existing.role === updatedMember.role &&
    existing.department === updatedMember.department &&
    existing.division === updatedMember.division &&
    existing.email === updatedMember.email &&
    (existing.whatsapp ?? '') === (updatedMember.whatsapp ?? '') &&
    existingCat === cleanKategori &&
    (existing.level ?? '') === cleanLevel &&
    existingEvsKey === nextEvsKey &&
    (existing.joinDate ?? '') === cleanJoinDate &&
    existing.active === updatedMember.active
  ) {
    return existing;
  }

  const staleHashes = existing && existing.codeHash !== codeHash ? [existing.codeHash] : [];
  const hashChanged = Boolean(!existing || existing.codeHash !== codeHash);
  const profileChanged =
    !existing ||
    existing.name !== cleanName ||
    existing.role !== cleanRole ||
    existing.department !== cleanDept ||
    existing.division !== cleanDiv;
  const raterInfoChanged =
    !existing || existing.name !== cleanName || (existing.whatsapp ?? '') !== cleanWa;

  try {
    // B1: Atomically update admin_members AND move any published_raports snapshot to the new codeHash.
    const { opsByOldHash } =
      existing && existing.codeHash !== codeHash
        ? await buildMovePublishedRaportOps(periodId, [{ oldHash: existing.codeHash, newHash: codeHash }])
        : { opsByOldHash: new Map<string, (batch: WriteBatch) => void>() };

    const memberBatch = writeBatch(db);
    memberBatch.set(doc(db, 'periods', periodId, 'admin_members', id), {
      id,
      code: cleanCode,
      codeHash,
      name: cleanName,
      role: cleanRole,
      department: cleanDept,
      division: cleanDiv,
      email: cleanEmail,
      whatsapp: cleanWa,
      kategori: cleanKategori,
      level: cleanLevel,
      eventIds: cleanEventIds,
      joinDate: cleanJoinDate,
      active: member.active,
      createdAt: existing?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (existing && existing.codeHash !== codeHash) {
      const moveOp = opsByOldHash.get(existing.codeHash);
      if (moveOp) moveOp(memberBatch);
    }
    await memberBatch.commit();

    const nextMembers = existing
      ? allMembers.map((m) => (m.id === id ? updatedMember : m))
      : [...allMembers, updatedMember];

    // Write ONLY affected member_portals, portal_progress, and rater_lists
    const portalIds = new Set<string>([id]);
    const progressIds = new Set<string>(hashChanged ? [id] : []);
    const raterListIds = new Set<string>(hashChanged ? [id] : []);

    for (const asg of allAssignments) {
      if (profileChanged && asg.evaluateeId === id) portalIds.add(asg.evaluatorId);
      if (raterInfoChanged && asg.evaluatorId === id) raterListIds.add(asg.evaluateeId);
    }

    await syncAffectedPortalsForPeriod({
      periodId,
      members: nextMembers,
      assignments: allAssignments,
      responses: allResponses,
      portalMemberIds: portalIds,
      progressMemberIds: progressIds,
      raterListMemberIds: raterListIds,
      staleCodeHashesToDelete: staleHashes,
    });

    if (existing && existing.codeHash !== codeHash) {
      await moveLoginLogsForHashPairs(periodId, [{ oldHash: existing.codeHash, newHash: codeHash }]);
    }

    if (!existing) {
      await updatePeriodCounts(periodId, nextMembers.length, allAssignments.length);
    }
    return updatedMember;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}/admin_members/${id}`);
  }
}

export async function regenerateSingleMemberCode(params: {
  periodId: string;
  targetMember: AdminMember;
  allMembers: AdminMember[];
  allAssignments: Assignment[];
  allResponses: AssessmentResponse[];
}): Promise<AdminMember> {
  const { periodId, targetMember, allMembers, allAssignments, allResponses } = params;
  const used = new Set(allMembers.map((m) => m.code));
  const newCode = generateRandomAccessCode(used);
  const updated = await saveMember({
    periodId,
    member: {
      id: targetMember.id,
      code: newCode,
      name: targetMember.name,
      role: targetMember.role,
      department: targetMember.department,
      division: targetMember.division,
      email: targetMember.email,
      whatsapp: targetMember.whatsapp ?? '',
      kategori: getMemberCategory(targetMember),
      level: targetMember.level,
      eventIds: getMemberEventIds(targetMember),
      joinDate: targetMember.joinDate ?? '',
      active: targetMember.active,
    },
    allMembers,
    allAssignments,
    allResponses,
  });
  try {
    await deleteDoc(doc(db, 'periods', periodId, 'email_logs', targetMember.id));
  } catch {
    // Ignore if log did not exist
  }
  return updated;
}

export async function createRegenAllPlan(
  periodId: string,
  allMembers: AdminMember[]
): Promise<RegenAllPlanItem[]> {
  const usedCodes = new Set<string>();
  const plan: RegenAllPlanItem[] = [];
  for (const m of allMembers) {
    const newCode = generateRandomAccessCode(usedCodes);
    usedCodes.add(newCode);
    const newHash = await hashMemberCode(periodId, newCode);
    plan.push({
      memberId: m.id,
      name: m.name,
      oldHash: m.codeHash,
      newCode,
      newHash,
    });
  }
  return plan;
}

export async function regenerateAllMemberCodes(params: {
  periodId: string;
  allMembers: AdminMember[];
  allAssignments: Assignment[];
  allResponses: AssessmentResponse[];
  plan?: RegenAllPlanItem[];
  skipKeys?: Set<string>;
  onProgress?: (p: BulkJobProgress) => void;
  onChunkDone?: (completedKeys: string[], failed: BulkJobFailure[]) => void;
}): Promise<{
  nextMembers: AdminMember[];
  plan: RegenAllPlanItem[];
  completedKeys: string[];
  failed: BulkJobFailure[];
  succeeded: number;
  skipped: number;
  movedRaports: number;
}> {
  const {
    periodId,
    allMembers,
    allAssignments,
    allResponses,
    skipKeys,
    onProgress,
    onChunkDone,
  } = params;
  const plan = params.plan && params.plan.length > 0 ? params.plan : await createRegenAllPlan(periodId, allMembers);
  const planById = new Map(plan.map((item) => [item.memberId, item]));
  const memberById = new Map(allMembers.map((m) => [m.id, m]));

  // B1: Look up published raports only for members not yet skipped.
  const movePairs = plan
    .filter((p) => !skipKeys?.has(p.memberId) && p.oldHash !== p.newHash)
    .map((p) => ({ oldHash: p.oldHash, newHash: p.newHash }));
  const { opsByOldHash, movedCount: movedRaports } =
    movePairs.length > 0
      ? await buildMovePublishedRaportOps(periodId, movePairs)
      : { opsByOldHash: new Map<string, (batch: WriteBatch) => void>(), movedCount: 0 };

  const writeItems: ResumableItem[] = [];
  for (const p of plan) {
    const m = memberById.get(p.memberId);
    if (!m) continue;
    const mCat = getMemberCategory(m);
    const mEventIds = mCat === 'staf' ? getMemberEventIds(m) : [];
    writeItems.push({
      key: m.id,
      label: m.name,
      apply: (batch) => {
        batch.set(doc(db, 'periods', periodId, 'admin_members', m.id), {
          id: m.id,
          code: p.newCode,
          codeHash: p.newHash,
          name: m.name,
          role: m.role,
          department: m.department,
          division: m.division,
          email: m.email,
          whatsapp: m.whatsapp ?? '',
          kategori: mCat,
          eventIds: mEventIds,
          joinDate: m.joinDate ?? '',
          active: m.active,
          createdAt: m.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.delete(doc(db, 'periods', periodId, 'email_logs', m.id));
        const moveOp = opsByOldHash.get(p.oldHash);
        if (moveOp) moveOp(batch);
      },
    });
  }

  const runResult = await runChunkedResumable({
    items: writeItems,
    skipKeys,
    phase: 'Mengganti kode akses & memindahkan raport terbit',
    onProgress,
    onChunkDone,
  });

  const failedIdSet = new Set(runResult.failed.map((f) => f.id));
  const completedSet = new Set(runResult.completedKeys);
  const nextMembers: AdminMember[] = [];
  const affectedIds = new Set<string>();
  const staleHashes: string[] = [];

  for (const m of allMembers) {
    const p = planById.get(m.id);
    if (p && !failedIdSet.has(m.id) && completedSet.has(m.id)) {
      const mCat = getMemberCategory(m);
      const mEventIds = mCat === 'staf' ? getMemberEventIds(m) : [];
      nextMembers.push({
        ...m,
        code: p.newCode,
        codeHash: p.newHash,
        kategori: mCat,
        eventIds: mEventIds,
      });
      affectedIds.add(m.id);
      if (p.oldHash !== p.newHash) staleHashes.push(p.oldHash);
    } else {
      nextMembers.push(m);
    }
  }

  try {
    await syncAffectedPortalsForPeriod({
      periodId,
      members: nextMembers,
      assignments: allAssignments,
      responses: allResponses,
      portalMemberIds: affectedIds,
      progressMemberIds: affectedIds,
      raterListMemberIds: affectedIds,
      staleCodeHashesToDelete: staleHashes,
    });
    const succeededHashPairs = plan
      .filter((p) => !failedIdSet.has(p.memberId) && completedSet.has(p.memberId) && p.oldHash !== p.newHash)
      .map((p) => ({ oldHash: p.oldHash, newHash: p.newHash }));
    if (succeededHashPairs.length > 0) {
      await moveLoginLogsForHashPairs(periodId, succeededHashPairs);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}/member_portals`);
  }

  return {
    nextMembers,
    plan,
    completedKeys: runResult.completedKeys,
    failed: runResult.failed,
    succeeded: runResult.succeeded,
    skipped: runResult.skipped,
    movedRaports,
  };
}

export interface LegacyFiveDigitCleanupResult {
  nextMembers: AdminMember[];
  upgradedMembers: Array<{ id: string; name: string; newCode: string }>;
  movedRaports: number;
  deletedStaleDocs: number;
}

/**
 * Membersihkan sisa data kode lama 5 digit secara aman:
 * - Tidak pernah menghapus anggota, jawaban, atau raport.
 * - Jika masih ada anggota dengan kode 5 digit, buatkan kode XXXX-XXXX-XXXX baru,
 *   pindahkan raport terbit & riwayat login, lalu laporkan namanya.
 * - Menghapus dokumen hash yatim di member_portals/portal_progress/rater_lists yang tidak dimiliki anggota aktif.
 */
export async function cleanupLegacyFiveDigitData(params: {
  periodId: string;
  allMembers: AdminMember[];
  allAssignments: Assignment[];
  allResponses: AssessmentResponse[];
}): Promise<LegacyFiveDigitCleanupResult> {
  const { periodId, allMembers, allAssignments, allResponses } = params;
  const legacyRegex = /^[0-9]{5}$/;
  const legacyMembers = allMembers.filter((m) => legacyRegex.test(normalizeCodeString(m.code)));
  const upgradedMembers: Array<{ id: string; name: string; newCode: string }> = [];
  let movedRaports = 0;
  let nextMembers = [...allMembers];

  if (legacyMembers.length > 0) {
    const usedCodes = new Set<string>(allMembers.map((m) => m.code));
    const pairs: Array<{ member: AdminMember; oldHash: string; newCode: string; newHash: string }> = [];
    for (const m of legacyMembers) {
      const newCode = generateRandomAccessCode(usedCodes);
      usedCodes.add(newCode);
      const newHash = await hashMemberCode(periodId, newCode);
      pairs.push({ member: m, oldHash: m.codeHash, newCode, newHash });
      upgradedMembers.push({ id: m.id, name: m.name, newCode });
    }

    const { opsByOldHash, movedCount } = await buildMovePublishedRaportOps(
      periodId,
      pairs.map((p) => ({ oldHash: p.oldHash, newHash: p.newHash }))
    );
    movedRaports = movedCount;

    const ops: Array<(batch: WriteBatch) => void> = [];
    const affectedIds = new Set<string>();
    const staleHashes: string[] = [];
    const pairById = new Map(pairs.map((p) => [p.member.id, p]));

    nextMembers = allMembers.map((m) => {
      const p = pairById.get(m.id);
      if (!p) return m;
      affectedIds.add(m.id);
      staleHashes.push(p.oldHash);
      const mCat = getMemberCategory(m);
      const mEventIds = mCat === 'staf' ? getMemberEventIds(m) : [];
      const moveOp = opsByOldHash.get(p.oldHash);
      ops.push((batch) => {
        batch.set(doc(db, 'periods', periodId, 'admin_members', m.id), {
          id: m.id,
          code: p.newCode,
          codeHash: p.newHash,
          name: m.name,
          role: m.role,
          department: m.department,
          division: m.division,
          email: m.email,
          whatsapp: m.whatsapp ?? '',
          kategori: mCat,
          eventIds: mEventIds,
          joinDate: m.joinDate ?? '',
          active: m.active,
          createdAt: m.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.delete(doc(db, 'periods', periodId, 'email_logs', m.id));
        if (moveOp) moveOp(batch);
      });
      return { ...m, code: p.newCode, codeHash: p.newHash, kategori: mCat, eventIds: mEventIds };
    });

    await commitBatched(ops);
    await syncAffectedPortalsForPeriod({
      periodId,
      members: nextMembers,
      assignments: allAssignments,
      responses: allResponses,
      portalMemberIds: affectedIds,
      progressMemberIds: affectedIds,
      raterListMemberIds: affectedIds,
      staleCodeHashesToDelete: staleHashes,
    });
    await moveLoginLogsForHashPairs(
      periodId,
      pairs.map((p) => ({ oldHash: p.oldHash, newHash: p.newHash }))
    );
  }

  // Hapus dokumen hash yatim (mis. bekas kode 5 digit yang sudah tidak dipakai anggota mana pun)
  const validHashes = new Set(nextMembers.map((m) => m.codeHash));
  const hashCols = ['member_portals', 'portal_progress', 'rater_lists', 'login_stats', 'member_rankings'] as const;
  const deleteOps: Array<(batch: WriteBatch) => void> = [];
  for (const colName of hashCols) {
    try {
      const snap = await getDocs(query(collection(db, 'periods', periodId, colName), limit(2000)));
      for (const d of snap.docs) {
        if (!validHashes.has(d.id)) {
          const ref = d.ref;
          deleteOps.push((batch) => batch.delete(ref));
        }
      }
    } catch {
      // Lanjutkan
    }
  }
  if (deleteOps.length > 0) {
    await commitBatched(deleteOps);
  }

  return {
    nextMembers,
    upgradedMembers,
    movedRaports,
    deletedStaleDocs: deleteOps.length,
  };
}

// ============================================================
// RIWAYAT LOGIN ANGGOTA (HEMAT BACA, TANPA REALTIME LISTENER)
// ============================================================

export interface LoginLogsPageResult {
  logs: LoginLog[];
  lastCursor: QueryDocumentSnapshot | null;
  hasMore: boolean;
}

export async function loadLoginLogsPage(params: {
  periodId: string;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot | null;
}): Promise<LoginLogsPageResult> {
  const { periodId, pageSize = 50, cursor = null } = params;
  try {
    const baseRef = collection(db, 'periods', periodId, 'login_logs');
    const q = cursor
      ? query(
          baseRef,
          orderBy('loggedInAt', 'desc'),
          orderBy(documentId(), 'desc'),
          startAfter(cursor),
          limit(pageSize + 1)
        )
      : query(
          baseRef,
          orderBy('loggedInAt', 'desc'),
          orderBy(documentId(), 'desc'),
          limit(pageSize + 1)
        );
    const snap = await getDocs(q);
    const docs = snap.docs;
    const hasMore = docs.length > pageSize;
    const slice = hasMore ? docs.slice(0, pageSize) : docs;
    const logs: LoginLog[] = slice.map((d) => {
      const data = d.data() as { codeHash?: string; loggedInAt?: LoginLog['loggedInAt'] };
      return {
        id: d.id,
        codeHash: data.codeHash ?? '',
        loggedInAt: data.loggedInAt,
      };
    });
    return {
      logs,
      lastCursor: slice.length > 0 ? slice[slice.length - 1] : null,
      hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `periods/${periodId}/login_logs`);
  }
}

/** Membaca 1 dokumen login terbaru saja untuk kartu ringkasan Beranda. */
export async function loadLatestLoginLog(periodId: string): Promise<LoginLog | null> {
  try {
    const snap = await getDocs(
      query(collection(db, 'periods', periodId, 'login_logs'), orderBy('loggedInAt', 'desc'), limit(1))
    );
    if (snap.empty) return null;
    const d = snap.docs[0];
    const data = d.data() as { codeHash?: string; loggedInAt?: LoginLog['loggedInAt'] };
    return {
      id: d.id,
      codeHash: data.codeHash ?? '',
      loggedInAt: data.loggedInAt,
    };
  } catch {
    return null;
  }
}

export async function loadLoginStats(periodId: string): Promise<Record<string, LoginStat>> {
  try {
    const snap = await getDocs(query(collection(db, 'periods', periodId, 'login_stats'), limit(2000)));
    const map: Record<string, LoginStat> = {};
    for (const d of snap.docs) {
      const data = d.data() as Partial<LoginStat>;
      map[d.id] = {
        codeHash: data.codeHash ?? d.id,
        totalCount: Math.max(0, Number(data.totalCount ?? 0)),
        lastLoginAt: data.lastLoginAt,
        lastLogId: data.lastLogId ?? '',
      };
    }
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `periods/${periodId}/login_stats`);
  }
}

export async function loadLoginLogsForMember(
  periodId: string,
  codeHash: string,
  maxRows = 200
): Promise<LoginLog[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'periods', periodId, 'login_logs'),
        where('codeHash', '==', codeHash),
        limit(maxRows)
      )
    );
    const logs: LoginLog[] = snap.docs.map((d) => {
      const data = d.data() as { codeHash?: string; loggedInAt?: LoginLog['loggedInAt'] };
      return {
        id: d.id,
        codeHash: data.codeHash ?? '',
        loggedInAt: data.loggedInAt,
      };
    });
    logs.sort((a, b) => {
      const ta = a.loggedInAt?.toMillis?.() ?? 0;
      const tb = b.loggedInAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
    return logs;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `periods/${periodId}/login_logs`);
  }
}

/**
 * Menghitung ulang / menyinkronkan login_stats dari seluruh dokumen login_logs yang sudah ada
 * TANPA menghapus dokumen log lama. Berguna untuk memasukkan riwayat lama ke dalam total.
 */
export async function reconcileLoginStatsFromLogs(
  periodId: string,
  existingStats?: Record<string, LoginStat>
): Promise<{ syncedCount: number; stats: Record<string, LoginStat> }> {
  try {
    const snap = await getDocs(query(collection(db, 'periods', periodId, 'login_logs'), limit(5000)));
    const currentStats = existingStats ? { ...existingStats } : await loadLoginStats(periodId);
    const agg = new Map<
      string,
      { count: number; latestLog: LoginLog | null; latestMs: number }
    >();

    for (const d of snap.docs) {
      const data = d.data() as { codeHash?: string; loggedInAt?: LoginLog['loggedInAt'] };
      const hash = data.codeHash;
      if (!hash) continue;
      const ms = data.loggedInAt?.toMillis?.() ?? 0;
      const cur = agg.get(hash) ?? { count: 0, latestLog: null, latestMs: -1 };
      cur.count += 1;
      if (ms >= cur.latestMs) {
        cur.latestMs = ms;
        cur.latestLog = { id: d.id, codeHash: hash, loggedInAt: data.loggedInAt };
      }
      agg.set(hash, cur);
    }

    const ops: Array<(batch: WriteBatch) => void> = [];
    let syncedCount = 0;

    for (const [hash, info] of agg.entries()) {
      const existing = currentStats[hash];
      const existingTotal = existing?.totalCount ?? 0;
      if (!existing || info.count > existingTotal) {
        const nextStat: LoginStat = {
          codeHash: hash,
          totalCount: Math.max(info.count, existingTotal),
          lastLoginAt: info.latestLog?.loggedInAt ?? existing?.lastLoginAt,
          lastLogId: info.latestLog?.id ?? existing?.lastLogId ?? '',
        };
        currentStats[hash] = nextStat;
        const ref = doc(db, 'periods', periodId, 'login_stats', hash);
        ops.push((batch) => {
          batch.set(ref, {
            codeHash: hash,
            totalCount: nextStat.totalCount,
            lastLoginAt: nextStat.lastLoginAt ?? serverTimestamp(),
            lastLogId: nextStat.lastLogId ?? '',
          });
        });
        syncedCount++;
      }
    }

    if (ops.length > 0) {
      await commitBatched(ops);
    }
    return { syncedCount, stats: currentStats };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}/login_stats`);
  }
}

/** Menghitung daftar anggota yang belum pernah login HANYA saat admin menekan tombol. */
export async function computeNeverLoggedInMembers(
  periodId: string,
  members: AdminMember[]
): Promise<AdminMember[]> {
  try {
    const snap = await getDocs(query(collection(db, 'periods', periodId, 'login_logs'), limit(5000)));
    const seenHashes = new Set<string>();
    for (const d of snap.docs) {
      const data = d.data() as { codeHash?: string };
      if (data.codeHash) seenHashes.add(data.codeHash);
    }
    return members.filter((m) => !seenHashes.has(m.codeHash));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `periods/${periodId}/login_logs`);
  }
}

// ============================================================
// STATISTIK KONFIRMASI HAPUS 4 LANGKAH
// ============================================================

export interface DeleteImpactStats {
  periodCount: number;
  memberCount: number;
  responseCount: number;
  publishedRaportCount: number;
}

export async function getDeletePeriodStats(periodId: string): Promise<DeleteImpactStats> {
  const safeCount = async (sub: string) => {
    try {
      const snap = await getCountFromServer(collection(db, 'periods', periodId, sub));
      return snap.data().count;
    } catch {
      return 0;
    }
  };
  const [memberCount, responseCount, publishedRaportCount] = await Promise.all([
    safeCount('admin_members'),
    safeCount('responses'),
    safeCount('published_raports'),
  ]);
  return {
    periodCount: 1,
    memberCount,
    responseCount,
    publishedRaportCount,
  };
}

export async function getDeleteAllStats(): Promise<DeleteImpactStats> {
  try {
    const periodsSnap = await getDocs(query(collection(db, 'periods'), limit(200)));
    let memberCount = 0;
    let responseCount = 0;
    let publishedRaportCount = 0;
    await Promise.all(
      periodsSnap.docs.map(async (pDoc) => {
        const s = await getDeletePeriodStats(pDoc.id);
        memberCount += s.memberCount;
        responseCount += s.responseCount;
        publishedRaportCount += s.publishedRaportCount;
      })
    );
    return {
      periodCount: periodsSnap.size,
      memberCount,
      responseCount,
      publishedRaportCount,
    };
  } catch {
    return { periodCount: 0, memberCount: 0, responseCount: 0, publishedRaportCount: 0 };
  }
}

export async function saveEmailLog(params: {
  periodId: string;
  memberId: string;
  status: EmailLogStatus;
  sentTo: string;
  error?: string;
}): Promise<void> {
  const { periodId, memberId, status, sentTo, error = '' } = params;
  try {
    await setDoc(doc(db, 'periods', periodId, 'email_logs', memberId), {
      memberId,
      status,
      sentTo: sentTo.slice(0, 200),
      error: error.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/email_logs/${memberId}`);
  }
}

export async function loadRaportEmailLogs(periodId: string): Promise<Record<string, EmailLog>> {
  try {
    const snap = await getDocs(
      query(collection(db, 'periods', periodId, 'raport_email_logs'), limit(1000))
    );
    const out: Record<string, EmailLog> = {};
    for (const d of snap.docs) {
      out[d.id] = d.data() as EmailLog;
    }
    return out;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}/raport_email_logs`);
  }
}

export async function saveRaportEmailLog(params: {
  periodId: string;
  memberId: string;
  status: EmailLogStatus;
  sentTo: string;
  error?: string;
}): Promise<void> {
  const { periodId, memberId, status, sentTo, error = '' } = params;
  try {
    await setDoc(doc(db, 'periods', periodId, 'raport_email_logs', memberId), {
      memberId,
      status,
      sentTo: sentTo.slice(0, 200),
      error: error.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `periods/${periodId}/raport_email_logs/${memberId}`
    );
  }
}

export async function deleteSingleMember(params: {
  periodId: string;
  targetMember: AdminMember;
  allMembers: AdminMember[];
  allAssignments: Assignment[];
  allResponses: AssessmentResponse[];
}): Promise<void> {
  const { periodId, targetMember, allMembers, allAssignments, allResponses } = params;
  const affectedAssignments = allAssignments.filter(
    (a) => a.evaluatorId === targetMember.id || a.evaluateeId === targetMember.id
  );
  const affectedIds = new Set(affectedAssignments.map((a) => a.id));
  const ops: Array<(batch: WriteBatch) => void> = [];

  ops.push((batch) => {
    batch.delete(doc(db, 'periods', periodId, 'admin_members', targetMember.id));
    batch.delete(doc(db, 'periods', periodId, 'email_logs', targetMember.id));
    batch.delete(doc(db, 'periods', periodId, 'raport_inputs', targetMember.id));
    batch.delete(doc(db, 'periods', periodId, 'published_raports', targetMember.codeHash));
    batch.delete(doc(db, 'periods', periodId, 'rater_lists', targetMember.codeHash));
    batch.delete(doc(db, 'periods', periodId, 'login_stats', targetMember.codeHash));
    batch.delete(doc(db, 'periods', periodId, 'member_rankings', targetMember.codeHash));
  });
  for (const asg of affectedAssignments) {
    ops.push((batch) => {
      batch.delete(doc(db, 'periods', periodId, 'assignments', asg.id));
      batch.delete(doc(db, 'periods', periodId, 'rating_status', asg.id));
    });
  }
  try {
    const loginSnap = await getDocs(
      query(
        collection(db, 'periods', periodId, 'login_logs'),
        where('codeHash', '==', targetMember.codeHash),
        limit(500)
      )
    );
    for (const d of loginSnap.docs) {
      const ref = d.ref;
      ops.push((batch) => batch.delete(ref));
    }
  } catch {
    // Tetap lanjut menghapus anggota meski query log gagal
  }

  for (const resp of allResponses) {
    if (affectedIds.has(resp.assignmentId)) {
      ops.push((batch) => {
        batch.delete(doc(db, 'periods', periodId, 'responses', resp.assignmentId));
      });
    }
  }

  try {
    await commitBatched(ops);
    const nextMembers = allMembers.filter((m) => m.id !== targetMember.id);
    const nextAssignments = allAssignments.filter((a) => !affectedIds.has(a.id));
    const nextResponses = allResponses.filter((r) => !affectedIds.has(r.assignmentId));

    const portalIds = new Set<string>();
    const progressIds = new Set<string>();
    const raterListIds = new Set<string>();
    for (const asg of affectedAssignments) {
      if (asg.evaluatorId !== targetMember.id) {
        portalIds.add(asg.evaluatorId);
        progressIds.add(asg.evaluatorId);
      }
      if (asg.evaluateeId !== targetMember.id) {
        raterListIds.add(asg.evaluateeId);
      }
    }

    await syncAffectedPortalsForPeriod({
      periodId,
      members: nextMembers,
      assignments: nextAssignments,
      responses: nextResponses,
      portalMemberIds: portalIds,
      progressMemberIds: progressIds,
      raterListMemberIds: raterListIds,
      staleCodeHashesToDelete: [targetMember.codeHash],
    });
    await updatePeriodCounts(periodId, nextMembers.length, nextAssignments.length);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `periods/${periodId}/admin_members/${targetMember.id}`);
  }
}

export async function resetAllPeriodData(periodId: string): Promise<void> {
  const subcollections = [
    'admin_members',
    'assignments',
    'member_portals',
    'portal_progress',
    'rater_lists',
    'rating_status',
    'responses',
    'email_logs',
    'raport_email_logs',
    'raport_config',
    'raport_inputs',
    'published_raports',
    'events',
    'meetings',
    'login_logs',
    'login_stats',
    'ranking_config',
    'member_rankings',
  ] as const;

  const ops: Array<(batch: WriteBatch) => void> = [];
  for (const sub of subcollections) {
    try {
      const snap = await getDocs(query(collection(db, 'periods', periodId, sub), limit(5000)));
      for (const d of snap.docs) {
        const ref = d.ref;
        ops.push((batch) => {
          batch.delete(ref);
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `periods/${periodId}/${sub}`);
    }
  }

  try {
    if (ops.length > 0) {
      await commitBatched(ops);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `periods/${periodId}`);
  }

  try {
    await updatePeriodCounts(periodId, 0, 0);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `periods/${periodId}`);
  }
}

export async function deleteSinglePeriodCompletely(periodId: string): Promise<void> {
  await resetAllPeriodData(periodId);
  try {
    await deleteDoc(doc(db, 'periods', periodId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `periods/${periodId}`);
  }
}

export async function resetEverythingToZero(): Promise<void> {
  const subcollections = [
    'admin_members',
    'assignments',
    'member_portals',
    'portal_progress',
    'rater_lists',
    'rating_status',
    'responses',
    'email_logs',
    'raport_email_logs',
    'raport_config',
    'raport_inputs',
    'published_raports',
    'events',
    'meetings',
    'login_logs',
    'login_stats',
    'ranking_config',
    'member_rankings',
  ] as const;

  let periodsDocs: Awaited<ReturnType<typeof getDocs>>['docs'];
  try {
    const periodsSnap = await getDocs(query(collection(db, 'periods'), limit(200)));
    periodsDocs = periodsSnap.docs;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'periods');
  }

  const ops: Array<(batch: WriteBatch) => void> = [];
  for (const pDoc of periodsDocs) {
    for (const sub of subcollections) {
      try {
        const snap = await getDocs(query(collection(db, 'periods', pDoc.id, sub), limit(5000)));
        for (const d of snap.docs) {
          const ref = d.ref;
          ops.push((batch) => {
            batch.delete(ref);
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `periods/${pDoc.id}/${sub}`);
      }
    }
    const pRef = pDoc.ref;
    ops.push((batch) => {
      batch.delete(pRef);
    });
  }

  try {
    if (ops.length > 0) {
      await commitBatched(ops);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'periods');
  }

  try {
    await deleteDoc(doc(db, 'settings', 'app'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'settings/app');
  }
}

export async function addOrUpdateAssignment(params: {
  periodId: string;
  evaluator: AdminMember;
  evaluatee: AdminMember;
  relationship: RelationshipRole;
  allMembers: AdminMember[];
  allAssignments: Assignment[];
  allResponses: AssessmentResponse[];
}): Promise<Assignment> {
  const { periodId, evaluator, evaluatee, relationship, allMembers, allAssignments, allResponses } = params;
  if (evaluator.id === evaluatee.id) {
    throw new Error('Penilai tidak boleh menilai diri sendiri.');
  }
  const id = await makeAssignmentId(evaluator.id, evaluatee.id);
  const existing = allAssignments.find((a) => a.id === id);

  if (existing && existing.relationship === relationship) {
    return existing;
  }

  try {
    await setDoc(doc(db, 'periods', periodId, 'assignments', id), {
      id,
      evaluatorId: evaluator.id,
      evaluatorName: evaluator.name,
      evaluateeId: evaluatee.id,
      evaluateeName: evaluatee.name,
      relationship,
      createdAt: existing?.createdAt ?? serverTimestamp(),
    });

    const nextObj: Assignment = {
      id,
      evaluatorId: evaluator.id,
      evaluatorName: evaluator.name,
      evaluateeId: evaluatee.id,
      evaluateeName: evaluatee.name,
      relationship,
      createdAt: existing?.createdAt,
    };

    const nextAssignments = existing
      ? allAssignments.map((a) => (a.id === id ? nextObj : a))
      : [...allAssignments, nextObj];

    // Write ONLY the evaluator's portal and the evaluatee's rater_list
    await syncAffectedPortalsForPeriod({
      periodId,
      members: allMembers,
      assignments: nextAssignments,
      responses: allResponses,
      portalMemberIds: new Set<string>([evaluator.id]),
      progressMemberIds: new Set<string>(),
      raterListMemberIds: new Set<string>([evaluatee.id]),
    });

    if (!existing) {
      await updatePeriodCounts(periodId, allMembers.length, nextAssignments.length);
    }
    return nextObj;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}/assignments/${id}`);
  }
}

export async function removeAssignment(params: {
  periodId: string;
  assignmentId: string;
  allMembers: AdminMember[];
  allAssignments: Assignment[];
  allResponses: AssessmentResponse[];
}): Promise<void> {
  const { periodId, assignmentId, allMembers, allAssignments, allResponses } = params;
  const target = allAssignments.find((a) => a.id === assignmentId);
  try {
    await deleteDoc(doc(db, 'periods', periodId, 'assignments', assignmentId));
    const nextAssignments = allAssignments.filter((a) => a.id !== assignmentId);
    await syncAffectedPortalsForPeriod({
      periodId,
      members: allMembers,
      assignments: nextAssignments,
      responses: allResponses,
      portalMemberIds: target ? new Set<string>([target.evaluatorId]) : new Set<string>(),
      progressMemberIds: new Set<string>(),
      raterListMemberIds: target ? new Set<string>([target.evaluateeId]) : new Set<string>(),
    });
    if (target) {
      await updatePeriodCounts(periodId, allMembers.length, nextAssignments.length);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `periods/${periodId}/assignments/${assignmentId}`);
  }
}

export async function resetSingleResponse(params: {
  periodId: string;
  assignmentId: string;
  evaluatorCodeHash?: string;
}): Promise<void> {
  const { periodId, assignmentId, evaluatorCodeHash } = params;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'periods', periodId, 'responses', assignmentId));
    batch.delete(doc(db, 'periods', periodId, 'rating_status', assignmentId));
    if (evaluatorCodeHash) {
      batch.update(doc(db, 'periods', periodId, 'portal_progress', evaluatorCodeHash), {
        submittedIds: arrayRemove(assignmentId),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `periods/${periodId}/responses/${assignmentId}`);
  }
}

// ============================================================
// PENILAIKU (RATER LISTS & COMPLETION STATUS WITHOUT TIMESTAMPS)
// ============================================================

/** Admin backfill: sync rater_lists/{codeHash} & rating_status/{assignmentId} for existing data */
export async function syncRaterStatusesForPeriod(params: {
  periodId: string;
  members: AdminMember[];
  assignments: Assignment[];
  responses: AssessmentResponse[];
}): Promise<{ raterLists: number; completedStatuses: number }> {
  const { periodId, members, assignments, responses } = params;
  await syncPortalsForPeriod(periodId, members, assignments, responses);

  const ops: Array<(batch: WriteBatch) => void> = [];
  const validAssignmentIds = new Set(assignments.map((a) => a.id));
  const seenStatusIds = new Set<string>();

  for (const resp of responses) {
    if (!validAssignmentIds.has(resp.assignmentId) || seenStatusIds.has(resp.assignmentId)) {
      continue;
    }
    seenStatusIds.add(resp.assignmentId);
    const ref = doc(db, 'periods', periodId, 'rating_status', resp.assignmentId);
    ops.push((batch) => {
      batch.set(ref, { completed: true });
    });
  }

  if (ops.length > 0) {
    await commitBatched(ops);
  }

  return {
    raterLists: members.length,
    completedStatuses: seenStatusIds.size,
  };
}

export interface MemberRaterStatusRow {
  assignmentId: string;
  name: string;
  whatsapp: string;
  completed: boolean;
}

export type RaterFetchStatus = 'ok' | 'unsynced' | 'permission_denied' | 'error';

export interface MemberRatersFetchResult {
  status: RaterFetchStatus;
  rows: MemberRaterStatusRow[];
  message?: string;
  fetchedAt?: number;
  fromCache?: boolean;
}

const RATERS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RATERS_CACHE_PREFIX = 'ifl_raters_cache_v1_';
const memRatersCache = new Map<string, { result: MemberRatersFetchResult; fetchedAt: number }>();

function getRatersCacheKey(periodId: string, codeHash: string): string {
  return `${RATERS_CACHE_PREFIX}${periodId}_${codeHash.slice(0, 20)}`;
}

function readRatersCache(periodId: string, codeHash: string): MemberRatersFetchResult | null {
  const key = getRatersCacheKey(periodId, codeHash);
  const now = Date.now();
  const mem = memRatersCache.get(key);
  if (mem && now - mem.fetchedAt < RATERS_CACHE_TTL_MS) {
    return { ...mem.result, fetchedAt: mem.fetchedAt, fromCache: true };
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { result?: MemberRatersFetchResult; fetchedAt?: number };
    if (
      parsed?.result &&
      parsed.result.status === 'ok' &&
      typeof parsed.fetchedAt === 'number' &&
      now - parsed.fetchedAt < RATERS_CACHE_TTL_MS
    ) {
      memRatersCache.set(key, { result: parsed.result, fetchedAt: parsed.fetchedAt });
      return { ...parsed.result, fetchedAt: parsed.fetchedAt, fromCache: true };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeRatersCache(periodId: string, codeHash: string, result: MemberRatersFetchResult): number {
  const fetchedAt = Date.now();
  const key = getRatersCacheKey(periodId, codeHash);
  const entry = { result, fetchedAt };
  memRatersCache.set(key, entry);
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
  return fetchedAt;
}

export function clearMemberRatersCache(periodId?: string, codeHash?: string): void {
  if (periodId && codeHash) {
    const key = getRatersCacheKey(periodId, codeHash);
    memRatersCache.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore
    }
    return;
  }
  memRatersCache.clear();
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(RATERS_CACHE_PREFIX)) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore
  }
}

/** Member fetch with 5-minute cache & explicit status so UI never hides Penilaiku when unsynced or blocked by rules */
export async function fetchMemberRatersStatusDetailed(
  periodId: string,
  codeHash: string,
  options?: { forceRefresh?: boolean }
): Promise<MemberRatersFetchResult> {
  if (!options?.forceRefresh) {
    const cached = readRatersCache(periodId, codeHash);
    if (cached) return cached;
  }

  try {
    const listSnap = await getDoc(doc(db, 'periods', periodId, 'rater_lists', codeHash));
    if (!listSnap.exists()) {
      return {
        status: 'unsynced',
        rows: [],
        message: 'Data penilai belum disinkronkan oleh Supervision & Recruitment (HRD). Minta tombol "Sinkronkan" dijalankan agar daftar penilai muncul di sini.',
      };
    }
    const data = listSnap.data() as RaterListDoc;
    const raters = Array.isArray(data.raters) ? data.raters : [];

    const results = await Promise.all(
      raters.map(async (item) => {
        let completed = false;
        try {
          const stSnap = await getDoc(
            doc(db, 'periods', periodId, 'rating_status', item.assignmentId)
          );
          completed = stSnap.exists() && stSnap.data()?.completed === true;
        } catch {
          completed = false;
        }
        return {
          assignmentId: item.assignmentId,
          name: item.name,
          whatsapp: item.whatsapp ?? '',
          completed,
        };
      })
    );

    const payload: MemberRatersFetchResult = {
      status: 'ok',
      rows: results.sort((a, b) => a.name.localeCompare(b.name, 'id')),
    };
    const fetchedAt = writeRatersCache(periodId, codeHash, payload);
    return { ...payload, fetchedAt, fromCache: false };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    const msg = err instanceof Error ? err.message : String(err);
    if (code === 'permission-denied' || msg.toLowerCase().includes('missing or insufficient permissions')) {
      return {
        status: 'permission_denied',
        rows: [],
        message: 'Akses daftar penilai ditolak oleh aturan keamanan (Firestore rules). Pastikan fitur "Tampilkan Penilaiku" menyala dan rules terbaru sudah diterbitkan oleh Supervision & Recruitment (HRD).',
      };
    }
    return {
      status: 'error',
      rows: [],
      message: 'Daftar penilai belum dapat dimuat saat ini. Coba segarkan halaman beberapa saat lagi.',
    };
  }
}

/** Member fetch: reads ONLY own rater_lists/{codeHash} and rating_status/{assignmentId} (zero list calls) */
export async function fetchMemberRatersStatus(
  periodId: string,
  codeHash: string
): Promise<MemberRaterStatusRow[]> {
  const res = await fetchMemberRatersStatusDetailed(periodId, codeHash);
  if (res.status !== 'ok') {
    if (res.status === 'unsynced') return [];
    throw new Error(res.message || 'Daftar penilai belum dapat dimuat.');
  }
  return res.rows;
}

// ============================================================
// SAMPLE DATA SEEDER (EXPLICIT ADMIN BUTTON ONLY)
// ============================================================

export async function seedSampleDataForPeriod(periodId: string): Promise<void> {
  // Tolak pemuatan data contoh jika periode sudah berisi anggota agar tidak menimpa data asli.
  const existingSnap = await getDocs(query(collection(db, 'periods', periodId, 'admin_members'), limit(1)));
  if (!existingSnap.empty) {
    throw new Error('Data contoh tidak dapat dimuat karena periode ini sudah memiliki anggota.');
  }

  const members: AdminMember[] = [];
  const memberByName = new Map<string, AdminMember>();
  const ops: Array<(batch: WriteBatch) => void> = [];
  const usedCodes = new Set<string>();

  for (const s of SAMPLE_MEMBERS) {
    const id = await makeMemberId(s.nama, s.email);
    const code = generateRandomAccessCode(usedCodes);
    usedCodes.add(code);
    const codeHash = await hashMemberCode(periodId, code);
    const m: AdminMember = {
      id,
      code,
      codeHash,
      name: s.nama,
      role: s.jabatan,
      department: s.departemen,
      division: s.divisi,
      email: s.email,
      active: true,
    };
    members.push(m);
    memberByName.set(m.name.toLowerCase(), m);
    ops.push((batch) => {
      batch.set(doc(db, 'periods', periodId, 'admin_members', id), {
        id,
        code: m.code,
        codeHash: m.codeHash,
        name: m.name,
        role: m.role,
        department: m.department,
        division: m.division,
        email: m.email,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  const assignments: Assignment[] = [];
  for (const a of SAMPLE_ASSIGNMENTS) {
    const ev = memberByName.get(a.nama_penilai.toLowerCase());
    const ee = memberByName.get(a.nama_dinilai.toLowerCase());
    if (!ev || !ee) continue;
    const id = await makeAssignmentId(ev.id, ee.id);
    const asg: Assignment = {
      id,
      evaluatorId: ev.id,
      evaluatorName: ev.name,
      evaluateeId: ee.id,
      evaluateeName: ee.name,
      relationship: a.peran_yang_dinilai,
    };
    assignments.push(asg);
    ops.push((batch) => {
      batch.set(doc(db, 'periods', periodId, 'assignments', id), {
        id,
        evaluatorId: asg.evaluatorId,
        evaluatorName: asg.evaluatorName,
        evaluateeId: asg.evaluateeId,
        evaluateeName: asg.evaluateeName,
        relationship: asg.relationship,
        createdAt: serverTimestamp(),
      });
    });
  }

  try {
    await commitBatched(ops);
    await syncPortalsForPeriod(periodId, members, assignments, []);
    await updatePeriodCounts(periodId, members.length, assignments.length);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}`);
  }
}
