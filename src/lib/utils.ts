import {
  CODE_REGEX,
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
  item: QuestionItem
): number | string | undefined {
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
  for (const item of scaleItems) {
    const val = getResponseAnswer(resp, item);
    if (typeof val === 'number' && !Number.isNaN(val)) {
      sum += val;
      count++;
    }
  }
  if (count === 0) return null;
  return sum / count;
}

export function syncLegacyPeriodFields(items: QuestionItem[]): {
  questions: string[];
  openQuestion: string;
} {
  const scaleTexts = items.filter((i) => i.type === 'scale').map((i) => i.text.trim());
  const firstText = items.find((i) => i.type === 'text')?.text.trim() || DEFAULT_OPEN_QUESTION;
  return {
    questions: scaleTexts.length > 0 ? scaleTexts : DEFAULT_QUESTIONS.slice(0, 0),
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

export async function hashMemberCode(periodId: string, rawCode: string): Promise<string> {
  const cleanCode = rawCode.trim();
  return sha256Hex(`IFL_PA_V1:${periodId}:${cleanCode}`);
}

export function normalizeCodeString(raw: string): string {
  const trimmed = raw.trim().replace(/^['"`]/, '').replace(/['"`]$/, '');
  return trimmed;
}

export function generateRandom5DigitCode(existingCodes: Set<string>): string {
  const array = new Uint32Array(1);
  for (let attempt = 0; attempt < 10000; attempt++) {
    crypto.getRandomValues(array);
    const num = array[0] % 100000;
    const candidate = String(num).padStart(5, '0');
    if (!existingCodes.has(candidate)) {
      return candidate;
    }
  }
  throw new Error('Tidak dapat membuat kode unik 5 digit baru.');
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
  if (/^[-–—.,!?;: ]*$/.test(normalized) || DISALLOWED_COMMENTS.has(normalized)) {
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
  const parsed = new Date(isoDate.length === 10 ? `${isoDate}T23:59:59` : isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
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
  return `Halo, Leaders ${evaluatorName}! Pengingat ramah untuk mengisi Peer Assessment IFL (${periodName}). Saat ini masih tersisa ${remainingCount} dari ${totalCount} rekan yang perlu dinilai${deadlineText}. Mohon isi dengan jujur, objektif, dan membangun menggunakan kode unik 5 digit kamu. Terima kasih! Salam, Supervision & Recruitment (HRD).`;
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
  return { headers, rows: matrix.slice(1) };
}

export function isValid5DigitCode(code: string): boolean {
  return CODE_REGEX.test(code.trim());
}

export function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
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

