import {
  CODE_ALPHABET,
  CODE_LENGTH,
  CODE_NORMALIZED_REGEX,
  DEFAULT_OPEN_QUESTION,
  DEFAULT_QUESTION_ITEMS,
  DEFAULT_QUESTIONS,
  DRAFT_STORAGE_PREFIX,
  LOCKOUT_DURATION_MS,
  LOGIN_ATTEMPT_KEY,
  MAX_LOGIN_ATTEMPTS,
} from './constants';
import type { AssessmentResponse, DraftAssessment, Period, QuestionItem, RelationshipRole } from './types';

export function getPeriodQuestionItems(period: Pick<Period, 'questionItems' | 'questions' | 'openQuestion'>): QuestionItem[] {
  if (Array.isArray(period.questionItems) && period.questionItems.length > 0) {
    return period.questionItems;
  }
  if (Array.isArray(period.questions) && period.questions.length > 0) {
    const items: QuestionItem[] = period.questions.map((text, idx) => ({
      id: `q${idx + 1}`,
      text,
      type: 'scale',
      required: true,
    }));
    if (period.openQuestion?.trim()) {
      items.push({
        id: 'open_comment',
        text: period.openQuestion.trim(),
        type: 'text',
        required: true,
      });
    }
    return items;
  }
  return DEFAULT_QUESTION_ITEMS.map((item) => ({ ...item }));
}

export function getResponseAnswer(
  resp: AssessmentResponse,
  item: QuestionItem,
  scaleIndex?: number
): number | string | undefined {
  if (item.type === 'scale') {
    if (resp.scores && item.id in resp.scores) {
      const val = resp.scores[item.id];
      if (typeof val === 'number') return val;
    }
    if (resp.scores && typeof scaleIndex === 'number') {
      const posKey = `q${scaleIndex + 1}`;
      if (posKey in resp.scores && typeof resp.scores[posKey] === 'number') {
        return resp.scores[posKey];
      }
    }
  }
  if (resp.answers && item.id in resp.answers) {
    return resp.answers[item.id];
  }
  if (item.type === 'scale') {
    const legacy = (resp as unknown as Record<string, unknown>)[item.id];
    if (typeof legacy === 'number') return legacy;
  }
  if (item.type === 'text' && (item.id === 'open_comment' || item.id === 'comment')) {
    return resp.comment;
  }
  return undefined;
}

export function getResponseScaleMean(resp: AssessmentResponse, items: QuestionItem[]): number | null {
  const scaleItems = items.filter((q) => q.type === 'scale');
  if (scaleItems.length === 0) return null;
  let sum = 0;
  let count = 0;
  scaleItems.forEach((item, idx) => {
    const val = getResponseAnswer(resp, item, idx);
    if (typeof val === 'number' && !Number.isNaN(val)) {
      sum += val;
      count++;
    }
  });
  if (count === 0) return null;
  return sum / count;
}

export function syncLegacyPeriodFields(items: QuestionItem[]): {
  questions: string[];
  scaleQuestionIds: string[];
  openQuestion: string;
} {
  const scaleItems = items.filter((i) => i.type === 'scale');
  const scaleTexts = scaleItems.map((i) => i.text.trim());
  const scaleQuestionIds = scaleItems.map((i) => i.id);
  const firstText = items.find((i) => i.type === 'text')?.text.trim() || DEFAULT_OPEN_QUESTION;
  return {
    questions: scaleTexts.length > 0 ? scaleTexts : DEFAULT_QUESTIONS.slice(0, 0),
    scaleQuestionIds,
    openQuestion: firstText,
  };
}

export async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Normalizes an access code for comparison and hashing:
 * strips surrounding quotes, whitespace, and hyphens, then uppercases.
 */
export function normalizeCodeString(raw: string): string {
  const stripped = String(raw ?? '')
    .trim()
    .replace(/^['"`]+/, '')
    .replace(/['"`]+$/, '')
    .replace(/[\s-]+/g, '')
    .toUpperCase();
  return stripped;
}

/** Formats a valid 12-char code as XXXX-XXXX-XXXX. */
export function formatCodeDisplay(raw: string): string {
  const norm = normalizeCodeString(raw);
  if (CODE_NORMALIZED_REGEX.test(norm)) {
    return `${norm.slice(0, 4)}-${norm.slice(4, 8)}-${norm.slice(8, 12)}`;
  }
  return norm;
}

export function isValidMemberCode(raw: string): boolean {
  return CODE_NORMALIZED_REGEX.test(normalizeCodeString(raw));
}

export async function hashMemberCode(periodId: string, rawCode: string): Promise<string> {
  const cleanCode = normalizeCodeString(rawCode);
  return sha256Hex(`IFL_PA_V1:${periodId}:${cleanCode}`);
}

/** Generates an unbiased random 12-character code formatted XXXX-XXXX-XXXX using Web Crypto API. */
export function generateRandomAccessCode(existingCodes: Set<string>): string {
  const existingNorm = new Set<string>();
  for (const c of existingCodes) {
    existingNorm.add(normalizeCodeString(c));
  }
  const alphaLen = CODE_ALPHABET.length; // 31
  const maxValidByte = Math.floor(256 / alphaLen) * alphaLen; // 248 (no modulo bias)
  const buf = new Uint8Array(CODE_LENGTH * 2);

  for (let attempt = 0; attempt < 10000; attempt++) {
    let chars = '';
    while (chars.length < CODE_LENGTH) {
      crypto.getRandomValues(buf);
      for (let i = 0; i < buf.length && chars.length < CODE_LENGTH; i++) {
        const b = buf[i];
        if (b < maxValidByte) {
          chars += CODE_ALPHABET[b % alphaLen];
        }
      }
    }
    if (!existingNorm.has(chars)) {
      return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
    }
  }
  throw new Error('Tidak dapat membuat kode akses baru.');
}

export function makeSafeId(prefix: string, seed: string): string {
  const slug = seed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const base = slug || 'item';
  return `${prefix}-${base}`.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 120);
}

export async function makeAssignmentId(evaluatorId: string, evaluateeId: string): Promise<string> {
  const digest = await sha256Hex(`${evaluatorId}::${evaluateeId}`);
  return `asg-${digest.slice(0, 24)}`;
}

export async function makeMemberId(name: string, seed: string): Promise<string> {
  const digest = await sha256Hex(`${name.toLowerCase().trim()}::${seed}`);
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return `mbr-${slug || 'anggota'}-${digest.slice(0, 10)}`;
}

const DISALLOWED_COMMENTS = new Set([
  '-',
  'tidak ada',
  'tdk ada',
  'ga ada',
  'gak ada',
  'gk ada',
  'n/a',
  'na',
  'none',
  'kosong',
  'nihil',
  'no comment',
]);

export function validateComment(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 'Komentar wajib diisi.';
  }
  if (trimmed.length < 3) {
    return 'Komentar terlalu singkat (minimal 3 karakter).';
  }
  if (trimmed.length > 3000) {
    return 'Komentar maksimal 3000 karakter.';
  }
  const normalized = trimmed.toLowerCase().replace(/\s+/g, ' ');
  const stripped = normalized.replace(/[-–—.,!?;:\s]+$/g, '').trim();
  if (/^[-–—.,!?;: ]*$/.test(normalized) || DISALLOWED_COMMENTS.has(normalized) || DISALLOWED_COMMENTS.has(stripped)) {
    return 'Mohon tuliskan feedback yang bermakna (bukan "-", "tidak ada", atau kosong).';
  }
  return null;
}

export function normalizeRelationship(raw: string): RelationshipRole | undefined {
  const clean = raw.trim().toLowerCase();
  if (clean === 'atasan' || clean === 'superior' || clean === 'leader') return 'Atasan';
  if (clean === 'teman sebaya' || clean === 'sebaya' || clean === 'peer' || clean === 'rekan') return 'Teman Sebaya';
  if (clean === 'bawahan' || clean === 'subordinate' || clean === 'staff' || clean === 'anggota') return 'Bawahan';
  return undefined;
}

export function formatDeadlineId(isoDate: string): string {
  if (!isoDate) return 'Belum diatur';
  const parsed = new Date(isoDate.length === 10 ? `${isoDate}T23:59:59+07:00` : isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });
}

/**
 * Mengonversi tanggal tenggat (YYYY-MM-DD) menjadi Date akhir hari WIB (23:59:59+07:00).
 * Tenggat kosong berarti periode tidak dikunci otomatis.
 */
export function deadlineDateToWibDate(deadline: string | null | undefined): Date | null {
  const clean = String(deadline ?? '').trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const parsed = new Date(`${clean}T23:59:59+07:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(clean);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getPeriodDeadlineMs(period: Pick<Period, 'deadline' | 'deadlineAt'> | null | undefined): number | null {
  if (!period) return null;
  const ts = period.deadlineAt as { toMillis?: () => number; seconds?: number } | Date | null | undefined;
  if (ts) {
    if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
      const ms = (ts as { toMillis: () => number }).toMillis();
      if (Number.isFinite(ms)) return ms;
    } else if (ts instanceof Date) {
      const ms = ts.getTime();
      if (Number.isFinite(ms)) return ms;
    } else if (typeof (ts as { seconds?: number }).seconds === 'number') {
      return (ts as { seconds: number }).seconds * 1000;
    }
  }
  const fallbackDate = deadlineDateToWibDate(period.deadline);
  return fallbackDate ? fallbackDate.getTime() : null;
}

/** True jika periode ditutup manual (isOpen === false) atau tenggat WIB sudah lewat. */
export function isPeriodClosedNow(
  period: Pick<Period, 'isOpen' | 'deadline' | 'deadlineAt'> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!period) return true;
  if (!period.isOpen) return true;
  const deadlineMs = getPeriodDeadlineMs(period);
  if (deadlineMs !== null && nowMs > deadlineMs) return true;
  return false;
}

/** Kunci tanggal UTC (YYYY-MM-DD) yang selaras dengan request.time di firestore.rules. */
export function utcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildLoginLogDocId(codeHash: string, date: Date = new Date()): string {
  return `${codeHash}_${utcDateKey(date)}`;
}

/** Format timestamp ke tampilan WIB (dd MMM yyyy, HH.mm WIB). */
export function formatDateTimeWib(input: unknown): string {
  if (!input) return '—';
  let date: Date | null = null;
  if (input instanceof Date) {
    date = input;
  } else if (typeof (input as { toDate?: () => Date }).toDate === 'function') {
    date = (input as { toDate: () => Date }).toDate();
  } else if (typeof (input as { seconds?: number }).seconds === 'number') {
    date = new Date((input as { seconds: number }).seconds * 1000);
  } else if (typeof input === 'number' || typeof input === 'string') {
    date = new Date(input);
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  const formatted = date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  });
  return `${formatted} WIB`;
}

export function formatPercent(done: number, total: number): string {
  if (total <= 0) return '0%';
  return `${Math.round((done / total) * 100)}%`;
}

export function formatScore(val: number | null): string {
  if (val === null || Number.isNaN(val)) return '—';
  return val.toFixed(2).replace('.', ',');
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function buildReminderMessage(
  evaluatorName: string,
  remainingCount: number,
  totalCount: number,
  deadline: string,
  periodName: string
): string {
  const deadlineText = deadline ? ` sebelum ${formatDeadlineId(deadline)}` : '';
  return `Halo, Leaders ${evaluatorName}! Pengingat ramah untuk mengisi Peer Assessment IFL (${periodName}). Saat ini masih tersisa ${remainingCount} dari ${totalCount} rekan yang perlu dinilai${deadlineText}. Mohon isi dengan jujur, objektif, dan membangun menggunakan kode akses kamu. Terima kasih! Salam, Supervision & Recruitment (HRD).`;
}

// --- Local rate limit tracking (UX guard paired with Firestore rules) ---
interface LoginAttemptState {
  count: number;
  lockUntil: number;
}

export function getLoginAttemptState(): LoginAttemptState {
  try {
    const raw = localStorage.getItem(LOGIN_ATTEMPT_KEY);
    if (!raw) return { count: 0, lockUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<LoginAttemptState>;
    const count = typeof parsed.count === 'number' ? parsed.count : 0;
    const lockUntil = typeof parsed.lockUntil === 'number' ? parsed.lockUntil : 0;
    if (lockUntil > 0 && Date.now() >= lockUntil) {
      localStorage.removeItem(LOGIN_ATTEMPT_KEY);
      return { count: 0, lockUntil: 0 };
    }
    return { count, lockUntil };
  } catch {
    return { count: 0, lockUntil: 0 };
  }
}

export function recordFailedLoginAttempt(): LoginAttemptState {
  const current = getLoginAttemptState();
  const nextCount = current.count + 1;
  const nextState: LoginAttemptState = {
    count: nextCount >= MAX_LOGIN_ATTEMPTS ? 0 : nextCount,
    lockUntil: nextCount >= MAX_LOGIN_ATTEMPTS ? Date.now() + LOCKOUT_DURATION_MS : 0,
  };
  try {
    localStorage.setItem(LOGIN_ATTEMPT_KEY, JSON.stringify(nextState));
  } catch {
    // Ignore storage error
  }
  return nextState;
}

export function clearLoginAttempts(): void {
  try {
    localStorage.removeItem(LOGIN_ATTEMPT_KEY);
  } catch {
    // Ignore
  }
}

export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

// --- Draft storage (kept locally for instant autosave & zero wasted Firestore writes) ---
export function loadDraft(periodId: string, codeHash: string, assignmentId: string): DraftAssessment | null {
  try {
    const raw = localStorage.getItem(`${DRAFT_STORAGE_PREFIX}${periodId}_${codeHash.slice(0, 12)}_${assignmentId}`);
    if (!raw) return null;
    return JSON.parse(raw) as DraftAssessment;
  } catch {
    return null;
  }
}

export function saveDraft(
  periodId: string,
  codeHash: string,
  assignmentId: string,
  draft: DraftAssessment
): void {
  try {
    localStorage.setItem(
      `${DRAFT_STORAGE_PREFIX}${periodId}_${codeHash.slice(0, 12)}_${assignmentId}`,
      JSON.stringify(draft)
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function deleteDraft(periodId: string, codeHash: string, assignmentId: string): void {
  try {
    localStorage.removeItem(`${DRAFT_STORAGE_PREFIX}${periodId}_${codeHash.slice(0, 12)}_${assignmentId}`);
  } catch {
    // Ignore
  }
}

// --- CSV Parsing (BOM-safe, comma/semicolon auto-detect, quoted fields preserved) ---
export function parseCsvMatrix(rawText: string): { headers: string[]; rows: string[][] } {
  const cleaned = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = cleaned.split('\n').find((line) => line.trim().length > 0) || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        matrix.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    matrix.push(row);
  }

  if (matrix.length === 0) return { headers: [], rows: [] };
  const headers = matrix[0].map((h) => h.toLowerCase().trim().replace(/\s+/g, '_'));
  const rows = matrix.slice(1).map((r) => r.map((cell) => unescapeCsvFormulaPrefix(cell)));
  return { headers, rows };
}

/**
 * Mengembalikan nilai asli sel CSV yang sebelumnya dinetralkan dengan tanda kutip tunggal
 * di depan karakter formula (=, @, \t, +, -) agar impor ulang tetap terbaca sama persis.
 */
export function unescapeCsvFormulaPrefix(cell: string): string {
  if (cell.length >= 2 && cell.startsWith("'")) {
    const next = cell[1];
    if (next === '=' || next === '@' || next === '\t' || next === '+' || next === '-') {
      return cell.slice(1);
    }
  }
  return cell;
}

const VALID_SIGNED_NUMBER_REGEX = /^[+-]?\d+([.,]\d+)?$/;
const VALID_PHONE_REGEX = /^\+?\d[\d\s\-()]{6,20}$/;

/**
 * Mengamankan sel CSV dari formula injection di Excel/Sheets.
 * Sel berawalan =, @, atau tab selalu dinetralkan dengan prefix '.
 * Sel berawalan + atau - dinetralkan KECUALI merupakan angka atau nomor telepon yang valid.
 */
export function escapeCsvCell(value: string | number | boolean): string {
  let str = String(value ?? '');
  if (str.length > 0) {
    const first = str[0];
    if (first === '=' || first === '@' || first === '\t') {
      str = `'${str}`;
    } else if (first === '+' || first === '-') {
      const trimmed = str.trim();
      const isPlainNumber = VALID_SIGNED_NUMBER_REGEX.test(trimmed);
      const isPhone = first === '+' && VALID_PHONE_REGEX.test(trimmed);
      if (!isPlainNumber && !isPhone) {
        str = `'${str}`;
      }
    }
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsvFile(filename: string, headers: string[], rows: (string | number | boolean)[][]): void {
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================
// WHATSAPP & PENGINGAT PENILAIKU HELPERS
// ============================================================

export const DEFAULT_RATER_WA_TEMPLATE =
  'Halo {nama}, kamu belum mengisi penilaian untukku di Portal IFL ({periode}). Tolong diisi sebelum {tenggat} ya. Terima kasih! - {namaku}';

/**
 * Normalize Indonesian phone numbers to international digits-only format (628xxxx).
 * Returns '' if empty; returns digits-only normalized string otherwise (use isValidWhatsapp to verify).
 */
export function normalizeWhatsapp(raw: string | undefined | null): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  let digits = trimmed.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('0062')) digits = digits.slice(2);
  else if (digits.startsWith('08')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  else if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  return digits;
}

export function isValidWhatsapp(normalized: string): boolean {
  if (!normalized) return true; // optional field
  return /^628[0-9]{7,13}$/.test(normalized);
}

export function buildMemberRaterWaMessage(params: {
  template?: string;
  raterName: string;
  myName: string;
  periodName: string;
  deadline: string;
}): string {
  const tpl = params.template?.trim() || DEFAULT_RATER_WA_TEMPLATE;
  const deadlineLabel = params.deadline ? formatDeadlineId(params.deadline) : 'tenggat yang ditentukan';
  return tpl
    .replace(/\{nama\}/gi, params.raterName)
    .replace(/\{namaku\}/gi, params.myName)
    .replace(/\{periode\}/gi, params.periodName)
    .replace(/\{tenggat\}/gi, deadlineLabel);
}

const RATER_REMIND_KEY_PREFIX = 'ifl_rater_remind_v1_';
const RATER_REMIND_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function getRaterReminderLastSent(periodId: string, assignmentId: string): number {
  try {
    const raw = localStorage.getItem(`${RATER_REMIND_KEY_PREFIX}${periodId}_${assignmentId}`);
    if (!raw) return 0;
    const ts = Number(raw);
    return Number.isFinite(ts) ? ts : 0;
  } catch {
    return 0;
  }
}

export function isRaterReminderOnCooldown(periodId: string, assignmentId: string): boolean {
  const last = getRaterReminderLastSent(periodId, assignmentId);
  if (!last) return false;
  return Date.now() - last < RATER_REMIND_COOLDOWN_MS;
}

export function recordRaterReminderSent(periodId: string, assignmentId: string): void {
  try {
    localStorage.setItem(`${RATER_REMIND_KEY_PREFIX}${periodId}_${assignmentId}`, String(Date.now()));
  } catch {
    // Ignore storage quota errors
  }
}

