import { resolveMemberLevel } from './rankingUtils';
import { computeKpiMonthlyAverage, shuffleSecure, truncate2 } from './raportUtils';
import { formatKpiMonthKey, getKpiMonthsForPeriod, parseKpiMonthHeader } from './termRaport';
import type {
  AdminMember,
  KpiComponentKey,
  KpiComponentSection,
  KpiMemberDetails,
  KpiMessageDirection,
  KpiMonthDetail,
  KpiSheetMessage,
  ParsedKpiCsvRow,
  RaportInput,
} from './types';
import { normalizeCodeString, parseCsvMatrix } from './utils';

export const EMPTY_DEPT_LABEL = '(Tanpa Departemen)';

export const KPI_EVALUATOR_GUIDE = [
  { role: 'Direktur', evaluator: 'Direktur Eksekutif' },
  { role: 'Manajer', evaluator: 'Direktur' },
  { role: 'Staf', evaluator: 'Manajer' },
  { role: 'Direktur Eksekutif', evaluator: 'Semua Direktur dan Manajer' },
] as const;

/** Translates stored MemberLevel values into Bahasa Indonesia for display ONLY (never changes DB values). */
export function formatMemberLevelId(level?: string): string {
  if (level === 'Executive Director') return 'Direktur Eksekutif';
  if (level === 'Staff') return 'Staf';
  return level || '';
}

/** Translates Attendance status values into Bahasa Indonesia for display (keeps unknown custom values intact). */
export function formatStatusHadirId(raw?: string): string {
  const clean = String(raw ?? '').trim().toLowerCase();
  if (!clean) return '';
  if (clean === 'present' || clean === 'hadir') return 'Hadir';
  if (clean === 'excused' || clean === 'izin' || clean === 'ijin') return 'Izin';
  if (clean === 'absent' || clean === 'tidak hadir' || clean === 'absen' || clean === 'alpha') {
    return 'Tidak Hadir';
  }
  return String(raw ?? '');
}

export const KPI_DETAIL_CSV_HEADERS = [
  'nama',
  'bulan',
  'komponen',
  'bobot_komponen',
  'tipe',
  'item',
  'uraian',
  'bobot_item',
  'goals',
  'achieved',
  'skor',
  'status_hadir',
] as const;

const YM_STRICT_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Returns canonical department key for a member (empty department grouped cleanly). */
export function getMemberDepartmentKey(member: Pick<AdminMember, 'department'>): string {
  const trimmed = (member.department ?? '').trim();
  return trimmed || EMPTY_DEPT_LABEL;
}

/** Returns sorted unique department list derived from members. */
export function getUniqueDepartments(members: AdminMember[]): string[] {
  const set = new Set<string>();
  for (const m of members) {
    set.add(getMemberDepartmentKey(m));
  }
  return Array.from(set).sort((a, b) => {
    if (a === EMPTY_DEPT_LABEL) return 1;
    if (b === EMPTY_DEPT_LABEL) return -1;
    return a.localeCompare(b, 'id');
  });
}

/**
 * Normalizes a full name for resilient matching:
 * - unifies curly/smart single & double quotes to straight ASCII quotes
 * - collapses repeated whitespace/newlines to a single space
 * - trims and lowercases
 */
export function normalizeMemberName(raw: string): string {
  return String(raw ?? '')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u02BC`´]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export interface MemberMatchResult {
  member?: AdminMember;
  error?: string;
}

/**
 * Matches a CSV row to a member inside `selectedDepartment`:
 * - If `rawCode` is filled: match strictly by normalized code.
 * - Otherwise: match by normalized full name (case-, whitespace-, quote-insensitive).
 * Unknown, duplicate, or cross-department matches always return an explicit error.
 */
export function matchMemberForDepartment(params: {
  rawCode: string;
  rawName: string;
  allMembers: AdminMember[];
  selectedDepartment: string;
}): MemberMatchResult {
  const { rawCode, rawName, allMembers, selectedDepartment } = params;
  const code = normalizeCodeString(rawCode);
  const nameRaw = String(rawName ?? '').trim();
  const normName = normalizeMemberName(nameRaw);

  if (code) {
    const matchesByCode = allMembers.filter((m) => normalizeCodeString(m.code) === code);
    if (matchesByCode.length === 0) {
      return { error: `Kode "${code}" tidak dikenal di daftar anggota.` };
    }
    if (matchesByCode.length > 1) {
      return { error: `Kode "${code}" ganda di daftar anggota.` };
    }
    const matched = matchesByCode[0];
    const dept = getMemberDepartmentKey(matched);
    if (dept !== selectedDepartment) {
      return {
        error: `Anggota "${matched.name}" (kode ${code}) berasal dari departemen "${dept}", bukan "${selectedDepartment}".`,
      };
    }
    if (normName && normalizeMemberName(matched.name) !== normName) {
      return {
        error: `Nama "${nameRaw}" tidak cocok dengan kode "${code}" (di sistem: "${matched.name}").`,
      };
    }
    return { member: matched };
  }

  // Fallback: match by normalized full name
  if (!normName) {
    return { error: 'Kode dan nama sama-sama kosong.' };
  }

  const allMatches = allMembers.filter((m) => normalizeMemberName(m.name) === normName);
  if (allMatches.length === 0) {
    return { error: `Nama "${nameRaw}" tidak dikenal di daftar anggota.` };
  }

  const inDept = allMatches.filter((m) => getMemberDepartmentKey(m) === selectedDepartment);
  const otherDept = allMatches.filter((m) => getMemberDepartmentKey(m) !== selectedDepartment);

  if (inDept.length === 0 && otherDept.length > 0) {
    const depts = Array.from(new Set(otherDept.map((m) => getMemberDepartmentKey(m)))).join(', ');
    return {
      error: `Anggota "${otherDept[0].name}" berasal dari departemen "${depts}", bukan "${selectedDepartment}".`,
    };
  }

  if (inDept.length > 1) {
    return {
      error: `Nama "${nameRaw}" ganda di departemen "${selectedDepartment}" (${inDept.length} anggota). Isi kolom kode untuk membedakan.`,
    };
  }

  if (inDept.length === 1 && otherDept.length > 0) {
    const otherDepts = Array.from(new Set(otherDept.map((m) => getMemberDepartmentKey(m)))).join(', ');
    return {
      error: `Nama "${nameRaw}" ganda di lintas departemen ("${selectedDepartment}" & "${otherDepts}"). Isi kolom kode untuk membedakan.`,
    };
  }

  return { member: inDept[0] };
}

/** Parses Nilai Akhir KPI (Grand Score) on 0–10 scale. Blank -> null; '0' -> 0. */
export function parseGrandScore(raw: string): { value: number | null; error?: string } {
  const clean = String(raw ?? '').trim().replace(',', '.');
  if (!clean) return { value: null };
  const num = Number(clean);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    return { value: null, error: `Nilai Akhir KPI "${raw}" bukan angka valid.` };
  }
  if (num < 0 || num > 10) {
    return { value: null, error: `Nilai Akhir KPI ${num} di luar rentang 0–10.` };
  }
  return { value: num };
}

/** Converts a Nilai Akhir KPI / Grand Score (0–10) to a monthly KPI score (0–100) using truncate2. */
export function grandScoreToMonthlyKpi(grandScore: number | null): number | null {
  if (grandScore === null || !Number.isFinite(grandScore)) return null;
  if (grandScore < 0 || grandScore > 10) return null;
  return truncate2(grandScore * 10);
}

/** Checks if a given (memberId, monthKey) already has imported KPI detail data. */
export function hasKpiDetailForMonth(
  memberId: string,
  monthKey: string,
  existingInputs: Record<string, RaportInput>,
  existingDetails?: Record<string, KpiMemberDetails>
): boolean {
  if (existingDetails?.[memberId]?.months?.[monthKey]) return true;
  const list = existingInputs[memberId]?.kpiDetailMonths;
  if (Array.isArray(list) && list.includes(monthKey)) return true;
  return false;
}

/** Computes a per-department × per-month KPI status matrix for the admin import page. */
export interface DeptMonthStatusCell {
  monthKey: string;
  short: string;
  filledCount: number;
  detailCount: number;
  summaryOnlyCount: number;
  totalMembers: number;
}

export interface DeptImportStatusRow {
  department: string;
  totalMembers: number;
  cells: DeptMonthStatusCell[];
}

export function buildDepartmentKpiStatusMatrix(params: {
  members: AdminMember[];
  periodName: string;
  inputs: Record<string, RaportInput>;
  details?: Record<string, KpiMemberDetails>;
}): DeptImportStatusRow[] {
  const { members, periodName, inputs, details } = params;
  const departments = getUniqueDepartments(members);
  const periodMonths = getKpiMonthsForPeriod(periodName);

  return departments.map((dept) => {
    const deptMembers = members.filter((m) => getMemberDepartmentKey(m) === dept);
    const cells: DeptMonthStatusCell[] = periodMonths.map((slot) => {
      let filledCount = 0;
      let detailCount = 0;
      let summaryOnlyCount = 0;

      for (const m of deptMembers) {
        const inp = inputs[m.id];
        const monthly = inp?.kpiMonthly;
        const hasDetail =
          hasKpiDetailForMonth(m.id, slot.key, inputs, details) ||
          hasKpiDetailForMonth(m.id, slot.legacyKey, inputs, details);
        const rawVal =
          monthly && slot.key in monthly
            ? monthly[slot.key]
            : monthly && slot.legacyKey in monthly
              ? monthly[slot.legacyKey]
              : null;
        const hasNumeric = typeof rawVal === 'number' && Number.isFinite(rawVal);

        if (hasDetail) {
          detailCount++;
          filledCount++;
        } else if (hasNumeric) {
          summaryOnlyCount++;
          filledCount++;
        }
      }

      return {
        monthKey: slot.key,
        short: slot.short,
        filledCount,
        detailCount,
        summaryOnlyCount,
        totalMembers: deptMembers.length,
      };
    });

    return {
      department: dept,
      totalMembers: deptMembers.length,
      cells,
    };
  });
}

// ============================================================
// SUMMARY KPI CSV (PER DEPARTMENT, OPTIONAL KODE, NON-DESTRUCTIVE)
// ============================================================

function parseNumericScore0To100(raw: string): { value: number | null; error?: string } {
  const clean = raw.trim().replace(',', '.');
  if (!clean) return { value: null };
  const num = Number(clean);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    return { value: null, error: `"${raw}" bukan angka valid.` };
  }
  if (num < 0 || num > 100) {
    return { value: null, error: `Nilai ${num} di luar rentang 0–100.` };
  }
  return { value: truncate2(num) };
}

export interface KpiSummaryChangeEntry {
  memberId: string;
  memberName: string;
  monthKey: string;
  monthShort: string;
  oldValue: number | null;
  newValue: number;
  kind: 'new' | 'changed' | 'unchanged' | 'conflict_detail';
}

export interface KpiSummaryPreviewResult {
  headerError?: string;
  department: string;
  rows: ParsedKpiCsvRow[];
  errorCount: number;
  warningCount: number;
  matchedCount: number;
  missingMembers: AdminMember[];
  updatedMonths: Array<{ key: string; short: string; label: string }>;
  changes: KpiSummaryChangeEntry[];
  detailConflicts: Array<{
    memberId: string;
    memberName: string;
    monthKey: string;
    monthShort: string;
    detailScore: number | null;
    csvScore: number;
  }>;
  allErrors: Array<{ rowIndex: number; label: string; messages: string[] }>;
}

export function parseAndValidateKpiSummaryCsv(params: {
  rawText: string;
  allMembers: AdminMember[];
  selectedDepartment: string;
  periodName: string;
  existingInputs: Record<string, RaportInput>;
  existingDetails?: Record<string, KpiMemberDetails>;
}): KpiSummaryPreviewResult {
  const { rawText, allMembers, selectedDepartment, periodName, existingInputs, existingDetails } = params;
  const deptMembers = allMembers.filter((m) => getMemberDepartmentKey(m) === selectedDepartment);

  const emptyResult = (headerError: string): KpiSummaryPreviewResult => ({
    headerError,
    department: selectedDepartment,
    rows: [],
    errorCount: 1,
    warningCount: 0,
    matchedCount: 0,
    missingMembers: deptMembers,
    updatedMonths: [],
    changes: [],
    detailConflicts: [],
    allErrors: [{ rowIndex: 1, label: 'Header CSV', messages: [headerError] }],
  });

  const { headers, rows } = parseCsvMatrix(rawText);
  const normalizedHeaders = headers.map((h) => h.toLowerCase().trim().replace(/[\s\-/]+/g, '_'));
  const idxKode = normalizedHeaders.indexOf('kode');
  const idxNama = normalizedHeaders.indexOf('nama');
  const idxNilai = normalizedHeaders.findIndex((h) =>
    ['rata_rata_kpi', 'rata_kpi', 'kpi_rata_rata', 'nilai_kpi', 'skor_kpi', 'kpi_akhir', 'kpi'].includes(h)
  );
  const idxCatatan = normalizedHeaders.findIndex((h) =>
    ['catatan_atasan', 'catatan', 'catatan_kpi'].includes(h)
  );

  const periodMonths = getKpiMonthsForPeriod(periodName);
  const monthCols: Array<{ key: string; short: string; label: string; idx: number }> = [];
  const seenMonthKeys = new Set<string>();
  headers.forEach((rawH, idx) => {
    if (idx === idxKode || idx === idxNama || idx === idxNilai || idx === idxCatatan) return;
    const parsed = parseKpiMonthHeader(rawH, periodMonths);
    if (parsed && !seenMonthKeys.has(parsed.key)) {
      seenMonthKeys.add(parsed.key);
      monthCols.push({ key: parsed.key, short: parsed.short, label: parsed.label, idx });
    }
  });

  if (idxNama === -1 || (idxNilai === -1 && monthCols.length === 0)) {
    return emptyResult(
      'Header CSV ringkas tidak sesuai. Minimal memuat kolom: nama, dan kolom bulan (mis. kpi_okt_2026) dan/atau rata_rata_kpi (kolom kode dan catatan_atasan bersifat opsional).'
    );
  }

  const seenMemberIds = new Set<string>();
  const matchedMemberIds = new Set<string>();
  const updatedMonthsMap = new Map<string, { key: string; short: string; label: string }>();
  const changes: KpiSummaryChangeEntry[] = [];
  const detailConflicts: KpiSummaryPreviewResult['detailConflicts'] = [];
  const allErrors: KpiSummaryPreviewResult['allErrors'] = [];
  const parsed: ParsedKpiCsvRow[] = [];
  let errorCount = 0;
  let warningCount = 0;

  rows.forEach((cols, i) => {
    const rowIndex = i + 2;
    const rawKode = idxKode !== -1 ? (cols[idxKode] ?? '') : '';
    const kode = normalizeCodeString(rawKode);
    const nama = (cols[idxNama] ?? '').trim();
    const nilaiRaw = idxNilai !== -1 ? (cols[idxNilai] ?? '').trim() : '';
    const catatan = idxCatatan !== -1 ? (cols[idxCatatan] ?? '') : '';

    const errors: string[] = [];
    const warnings: string[] = [];

    const matchRes = matchMemberForDepartment({
      rawCode: rawKode,
      rawName: nama,
      allMembers,
      selectedDepartment,
    });
    const matched = matchRes.member;
    if (matchRes.error) {
      errors.push(matchRes.error);
    } else if (matched) {
      if (seenMemberIds.has(matched.id)) {
        errors.push(`Baris ganda untuk anggota "${matched.name}".`);
      } else {
        seenMemberIds.add(matched.id);
      }
    }

    const monthlyValues: Record<string, number | null> = {};
    const filledMonthLabels: string[] = [];
    const rowConflictMonths: string[] = [];
    let directScore: number | null = null;
    let finalScore: number | null = null;
    let displayRaw = nilaiRaw;

    const prev = matched ? existingInputs[matched.id] : undefined;
    const prevMonthly = prev?.kpiMonthly ?? {};

    if (monthCols.length > 0) {
      for (const mc of monthCols) {
        const cellRaw = (cols[mc.idx] ?? '').trim();
        if (!cellRaw) continue; // Sel kosong tidak boleh menghapus data yang tersimpan
        const mRes = parseNumericScore0To100(cellRaw);
        if (mRes.error) {
          errors.push(`KPI ${mc.short}: ${mRes.error}`);
        } else if (mRes.value !== null) {
          monthlyValues[mc.key] = mRes.value;
          filledMonthLabels.push(mc.short);

          if (matched && errors.length === 0) {
            updatedMonthsMap.set(mc.key, { key: mc.key, short: mc.short, label: mc.label });
            const hasDetail = hasKpiDetailForMonth(matched.id, mc.key, existingInputs, existingDetails);
            const oldVal =
              typeof prevMonthly[mc.key] === 'number' && Number.isFinite(prevMonthly[mc.key])
                ? truncate2(prevMonthly[mc.key] as number)
                : null;

            if (hasDetail) {
              rowConflictMonths.push(mc.key);
              detailConflicts.push({
                memberId: matched.id,
                memberName: matched.name,
                monthKey: mc.key,
                monthShort: mc.short,
                detailScore: oldVal,
                csvScore: mRes.value,
              });
              changes.push({
                memberId: matched.id,
                memberName: matched.name,
                monthKey: mc.key,
                monthShort: mc.short,
                oldValue: oldVal,
                newValue: mRes.value,
                kind: 'conflict_detail',
              });
            } else {
              const kind =
                oldVal === null ? 'new' : Math.abs(oldVal - mRes.value) > 0.001 ? 'changed' : 'unchanged';
              changes.push({
                memberId: matched.id,
                memberName: matched.name,
                monthKey: mc.key,
                monthShort: mc.short,
                oldValue: oldVal,
                newValue: mRes.value,
                kind,
              });
            }
          }
        }
      }

      if (rowConflictMonths.length > 0) {
        const labels = rowConflictMonths.map((k) => formatKpiMonthKey(k).short).join(', ');
        warnings.push(`Bulan ${labels} sudah memiliki rincian KPI (tidak ditimpa kecuali dicentang).`);
      }

      const avgRes = computeKpiMonthlyAverage(monthlyValues);
      if (avgRes.count > 0) {
        finalScore = avgRes.average;
        displayRaw = avgRes.average !== null ? avgRes.average.toFixed(2).replace('.', ',') : '';
      } else if (nilaiRaw) {
        const dRes = parseNumericScore0To100(nilaiRaw);
        if (dRes.error) {
          errors.push(`Rata-rata KPI: ${dRes.error}`);
        } else {
          directScore = dRes.value;
          finalScore = dRes.value;
          displayRaw = dRes.value !== null ? dRes.value.toFixed(2).replace('.', ',') : '';
        }
      } else if (!catatan.trim()) {
        warnings.push('Semua sel bulan dan catatan kosong; data tersimpan tidak akan berubah.');
      }
    } else {
      if (nilaiRaw) {
        const scoreRes = parseNumericScore0To100(nilaiRaw);
        if (scoreRes.error) {
          errors.push(`KPI: ${scoreRes.error}`);
        } else {
          directScore = scoreRes.value;
          finalScore = scoreRes.value;
          displayRaw = scoreRes.value !== null ? scoreRes.value.toFixed(2).replace('.', ',') : '';
        }
      } else if (!catatan.trim()) {
        warnings.push('Nilai KPI dan catatan kosong; data tersimpan tidak akan berubah.');
      }
    }

    if (matched && errors.length === 0) {
      matchedMemberIds.add(matched.id);
    }
    if (errors.length > 0) {
      errorCount++;
      allErrors.push({ rowIndex, label: nama || kode || `Baris ${rowIndex}`, messages: errors });
    }
    if (warnings.length > 0) warningCount++;

    parsed.push({
      rowIndex,
      kode,
      nama,
      nilai_kpi: displayRaw,
      catatan_atasan: catatan,
      parsedScore: finalScore,
      directScore,
      monthlyValues,
      filledMonthLabels,
      matchedMemberId: matched?.id,
      matchedMemberName: matched?.name,
      matchedDepartment: matched ? getMemberDepartmentKey(matched) : undefined,
      detailConflictMonths: rowConflictMonths,
      prevKpiScore: prev?.kpiScore ?? null,
      prevMonthlyValues: prev?.kpiMonthly,
      prevNote: prev?.kpiNote ?? '',
      errors,
      warnings,
    });
  });

  const missingMembers = deptMembers.filter((m) => !matchedMemberIds.has(m.id));
  const updatedMonths = Array.from(updatedMonthsMap.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );

  return {
    department: selectedDepartment,
    rows: parsed,
    errorCount,
    warningCount,
    matchedCount: matchedMemberIds.size,
    missingMembers,
    updatedMonths,
    changes,
    detailConflicts,
    allErrors,
  };
}

/**
 * Computes the non-destructive merged KPI payload for a single member from a summary CSV row.
 * - Never deletes months missing or blank in CSV.
 * - Never clears existing kpiNote when CSV note cell is blank.
 * - Skips months with KPI details unless `overwriteDetailMonths` is true.
 */
export function mergeSummaryKpiInput(params: {
  row: ParsedKpiCsvRow;
  prev?: RaportInput;
  overwriteDetailMonths: boolean;
  existingDetailMonths: string[];
}): {
  kpiScore: number | null;
  kpiMonthly: Record<string, number | null>;
  kpiDetailMonths: string[];
  kpiNote: string;
  overwrittenDetailMonths: string[];
} {
  const { row, prev, overwriteDetailMonths, existingDetailMonths } = params;
  const conflictSet = new Set(row.detailConflictMonths ?? []);
  const detailSet = new Set(existingDetailMonths);
  const nextMonthly: Record<string, number | null> = { ...(prev?.kpiMonthly ?? {}) };
  const overwrittenDetailMonths: string[] = [];

  for (const [monthKey, val] of Object.entries(row.monthlyValues ?? {})) {
    if (val === null || val === undefined || !Number.isFinite(val)) continue;
    if (conflictSet.has(monthKey) || detailSet.has(monthKey)) {
      if (!overwriteDetailMonths) {
        continue; // Lindungi bulan yang sudah punya rincian
      }
      overwrittenDetailMonths.push(monthKey);
      detailSet.delete(monthKey);
    }
    nextMonthly[monthKey] = truncate2(val);
  }

  const nextNote = row.catatan_atasan.trim().length > 0 ? row.catatan_atasan : (prev?.kpiNote ?? '');
  const avgRes = computeKpiMonthlyAverage(nextMonthly);
  const nextKpiScore =
    avgRes.count > 0
      ? avgRes.average
      : row.directScore !== null && row.directScore !== undefined
        ? truncate2(row.directScore)
        : (prev?.kpiScore ?? null);

  return {
    kpiScore: nextKpiScore,
    kpiMonthly: nextMonthly,
    kpiDetailMonths: Array.from(detailSet).sort(),
    kpiNote: nextNote,
    overwrittenDetailMonths,
  };
}

// ============================================================
// DETAIL KPI CSV (RINCIAN PER KOMPONEN & GRAND SCORE)
// ============================================================

type DetailComponentClass = KpiComponentKey | 'grand' | 'message';

function classifyComponent(rawKomponen: string, rawItem: string): DetailComponentClass | null {
  const k = rawKomponen.trim().toLowerCase();
  const it = rawItem.trim().toLowerCase();
  if (k === 'pesan' || k === 'message') {
    return 'message';
  }
  if (
    /grand\s*(score|total)|total\s*akhir|nilai\s*akhir(\s*kpi)?/.test(k) ||
    /grand\s*(score|total)|nilai\s*akhir\s*kpi/.test(it)
  ) {
    return 'grand';
  }
  if (/kpi|key\s*performance|indikator\s*kinerja\s*utama/.test(k)) return 'kpi';
  if (/competenc|kompetens/.test(k)) return 'competences';
  if (/attend|kehadiran|absen/.test(k)) return 'attendance';
  return null;
}

export function classifyMessageDirection(rawItem: string): KpiMessageDirection | null {
  const norm = String(rawItem ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (norm === 'atasan ke bawahan') return 'atasan_ke_bawahan';
  if (norm === 'bawahan ke atasan') return 'bawahan_ke_atasan';
  return null;
}

export interface SuperiorMatchResult {
  status: 'auto' | 'ambiguous' | 'none';
  candidates: AdminMember[];
  matchedMember?: AdminMember;
}

/**
 * Resolves the direct superior(s) for a member based on org structure:
 * - Staff -> Manajer in same department & division (fallback: same department)
 * - Manajer -> Direktur in same department
 * - Direktur -> Direktur Eksekutif (Executive Director)
 * - Executive Director / unrecognized -> none (admin selects manually)
 */
export function resolveSuperiorCandidates(
  member: AdminMember,
  allMembers: AdminMember[]
): SuperiorMatchResult {
  const level = resolveMemberLevel(member);
  const deptKey = getMemberDepartmentKey(member);
  const divNorm = (member.division ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

  let candidates: AdminMember[] = [];
  if (level === 'Staff') {
    const deptManagers = allMembers.filter(
      (m) =>
        m.id !== member.id &&
        resolveMemberLevel(m) === 'Manajer' &&
        getMemberDepartmentKey(m) === deptKey
    );
    if (divNorm) {
      const sameDivManagers = deptManagers.filter(
        (m) => (m.division ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === divNorm
      );
      candidates = sameDivManagers.length > 0 ? sameDivManagers : deptManagers;
    } else {
      candidates = deptManagers;
    }
  } else if (level === 'Manajer') {
    candidates = allMembers.filter(
      (m) =>
        m.id !== member.id &&
        resolveMemberLevel(m) === 'Direktur' &&
        getMemberDepartmentKey(m) === deptKey
    );
  } else if (level === 'Direktur') {
    candidates = allMembers.filter(
      (m) => m.id !== member.id && resolveMemberLevel(m) === 'Executive Director'
    );
  }

  if (candidates.length === 1) {
    return { status: 'auto', candidates, matchedMember: candidates[0] };
  }
  if (candidates.length > 1) {
    return { status: 'ambiguous', candidates };
  }
  return { status: 'none', candidates: [] };
}

/** Strips admin-only sheet messages before saving KPI detail snapshots to published_kpi_details. */
export function stripKpiMessagesFromMonths(
  months?: Record<string, KpiMonthDetail>
): Record<string, KpiMonthDetail> {
  const out: Record<string, KpiMonthDetail> = {};
  if (!months) return out;
  for (const [monthKey, detail] of Object.entries(months)) {
    const { messages: _omitted, ...cleanDetail } = detail;
    out[monthKey] = cleanDetail;
  }
  return out;
}

/**
 * Collects and merges ALL messages addressed to `memberId`:
 * - KPI sheet messages from EVERY owner & EVERY month where recipientMemberId === memberId
 * - Saved `superiorNote` (deduplicated against exact KPI message matches)
 * - Peer assessment comments (always kept verbatim)
 * Returns a pure flat string[] with NO sender, source, role, or month metadata.
 */
export function collectMergedMessagesForMember(params: {
  memberId: string;
  kpiDetailsMap?: Record<string, KpiMemberDetails>;
  superiorNote?: string;
  peerMessages?: string[];
  shuffle?: boolean;
}): string[] {
  const { memberId, kpiDetailsMap, superiorNote, peerMessages, shuffle = false } = params;
  const normKey = (s: string) => s.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();

  const kpiTexts: string[] = [];
  const kpiKeys = new Set<string>();
  if (kpiDetailsMap) {
    for (const memberDetail of Object.values(kpiDetailsMap)) {
      if (!memberDetail?.months) continue;
      for (const monthDetail of Object.values(memberDetail.months)) {
        for (const msg of monthDetail.messages ?? []) {
          if (msg.recipientMemberId !== memberId) continue;
          if (typeof msg.text !== 'string' || msg.text.trim().length === 0) continue;
          kpiTexts.push(msg.text);
          kpiKeys.add(normKey(msg.text));
        }
      }
    }
  }

  const combined: string[] = [...kpiTexts];

  if (typeof superiorNote === 'string' && superiorNote.trim().length > 0) {
    if (!kpiKeys.has(normKey(superiorNote))) {
      combined.push(superiorNote);
    }
  }

  for (const pm of peerMessages ?? []) {
    if (typeof pm === 'string' && pm.trim().length > 0) {
      combined.push(pm);
    }
  }

  return shuffle ? shuffleSecure(combined) : combined;
}

function emptySection(key: KpiComponentKey, defaultTitle: string, defaultWeight: string): KpiComponentSection {
  return {
    key,
    title: defaultTitle,
    bobotKomponen: defaultWeight,
    rows: [],
    total: null,
  };
}

export interface KpiPendingMessagePreview {
  msgId: string;
  entryKey: string;
  rowIndex: number;
  sheetOwnerId: string;
  sheetOwnerName: string;
  monthKey: string;
  monthShort: string;
  direction: KpiMessageDirection;
  directionLabel: string;
  text: string;
  status: 'auto' | 'ambiguous' | 'none';
  autoRecipientId: string;
  autoRecipientName: string;
  candidates: AdminMember[];
}

export interface KpiDetailMemberMonthPreview {
  memberId: string;
  memberName: string;
  monthKey: string;
  monthShort: string;
  monthLabel: string;
  detail: KpiMonthDetail;
  rowCount: number;
  messageCount: number;
  oldMonthlyScore: number | null;
  newMonthlyScore: number | null;
  isReplace: boolean;
}

export interface KpiDetailPreviewResult {
  headerError?: string;
  department: string;
  entries: KpiDetailMemberMonthPreview[];
  pendingMessages: KpiPendingMessagePreview[];
  messageSummaryByRecipient: Array<{ memberId: string; memberName: string; count: number }>;
  totalMessages: number;
  errorCount: number;
  warningCount: number;
  totalRows: number;
  matchedCount: number;
  missingMembers: AdminMember[];
  updatedMonths: Array<{ key: string; short: string; label: string }>;
  allErrors: Array<{ rowIndex: number; label: string; messages: string[] }>;
  warnings: string[];
}

export function parseAndValidateKpiDetailCsv(params: {
  rawText: string;
  allMembers: AdminMember[];
  selectedDepartment: string;
  existingInputs: Record<string, RaportInput>;
  existingDetails?: Record<string, KpiMemberDetails>;
}): KpiDetailPreviewResult {
  const { rawText, allMembers, selectedDepartment, existingInputs, existingDetails } = params;
  const deptMembers = allMembers.filter((m) => getMemberDepartmentKey(m) === selectedDepartment);

  const emptyResult = (headerError: string): KpiDetailPreviewResult => ({
    headerError,
    department: selectedDepartment,
    entries: [],
    pendingMessages: [],
    messageSummaryByRecipient: [],
    totalMessages: 0,
    errorCount: 1,
    warningCount: 0,
    totalRows: 0,
    matchedCount: 0,
    missingMembers: deptMembers,
    updatedMonths: [],
    allErrors: [{ rowIndex: 1, label: 'Header CSV', messages: [headerError] }],
    warnings: [],
  });

  const { headers, rows } = parseCsvMatrix(rawText);
  const normH = headers.map((h) => h.toLowerCase().trim().replace(/[\s\-/]+/g, '_'));
  const idxOf = (name: string) => normH.indexOf(name);

  const idxKode = idxOf('kode');
  const idxNama = idxOf('nama');
  const idxBulan = idxOf('bulan');
  const idxKomponen = idxOf('komponen');
  const idxBobotKomp = idxOf('bobot_komponen');
  const idxTipe = idxOf('tipe');
  const idxItem = idxOf('item');
  const idxUraian = idxOf('uraian');
  const idxBobotItem = idxOf('bobot_item');
  const idxGoals = idxOf('goals');
  const idxAchieved = idxOf('achieved');
  const idxSkor = idxOf('skor');
  const idxStatusHadir = idxOf('status_hadir');

  const requiredCols: Array<[string, number]> = [
    ['nama', idxNama],
    ['bulan', idxBulan],
    ['komponen', idxKomponen],
    ['bobot_komponen', idxBobotKomp],
    ['tipe', idxTipe],
    ['item', idxItem],
    ['uraian', idxUraian],
    ['bobot_item', idxBobotItem],
    ['goals', idxGoals],
    ['achieved', idxAchieved],
    ['skor', idxSkor],
    ['status_hadir', idxStatusHadir],
  ];
  const missingCols = requiredCols.filter(([, idx]) => idx === -1).map(([name]) => name);
  if (missingCols.length > 0) {
    return emptyResult(
      `Header CSV rincian KPI tidak lengkap. Kolom yang belum ada: ${missingCols.join(', ')}.`
    );
  }

  const allErrors: KpiDetailPreviewResult['allErrors'] = [];
  const warnings: string[] = [];
  const pendingMessages: KpiPendingMessagePreview[] = [];
  const grouped = new Map<
    string,
    {
      member: AdminMember;
      monthKey: string;
      detail: KpiMonthDetail;
      rowCount: number;
      hasError: boolean;
      hasScoreRows: boolean;
    }
  >();
  const matchedMemberIds = new Set<string>();
  const updatedMonthsMap = new Map<string, { key: string; short: string; label: string }>();
  const seenImportedAt = new Date().toISOString();
  let msgSeq = 0;

  rows.forEach((cols, i) => {
    const rowIndex = i + 2;
    const rawKode = idxKode !== -1 ? (cols[idxKode] ?? '') : '';
    const nama = cols[idxNama] ?? '';
    const bulan = (cols[idxBulan] ?? '').trim();
    const komponen = cols[idxKomponen] ?? '';
    const bobotKomponen = cols[idxBobotKomp] ?? '';
    const tipeRaw = (cols[idxTipe] ?? '').trim().toLowerCase();
    const item = cols[idxItem] ?? '';
    const uraian = cols[idxUraian] ?? '';
    const bobotItem = cols[idxBobotItem] ?? '';
    const goals = cols[idxGoals] ?? '';
    const achieved = cols[idxAchieved] ?? '';
    const skor = cols[idxSkor] ?? '';
    const statusHadir = cols[idxStatusHadir] ?? '';

    const rowErrors: string[] = [];
    const matchRes = matchMemberForDepartment({
      rawCode: rawKode,
      rawName: nama,
      allMembers,
      selectedDepartment,
    });
    if (matchRes.error) rowErrors.push(matchRes.error);

    if (!YM_STRICT_REGEX.test(bulan)) {
      rowErrors.push(`Format bulan "${bulan}" tidak valid (wajib YYYY-MM, contoh: 2026-10).`);
    }

    if (tipeRaw !== 'rincian' && tipeRaw !== 'total' && tipeRaw !== 'pesan') {
      rowErrors.push(`Kolom tipe "${cols[idxTipe] ?? ''}" harus berisi "rincian", "total", atau "pesan".`);
    }

    const compClass = classifyComponent(komponen, item);
    if (!compClass) {
      rowErrors.push(
        `Komponen "${komponen}" tidak dikenali (gunakan Indikator Kinerja Utama (KPI), Kompetensi, Kehadiran Departemen/Divisi, Nilai Akhir KPI, atau Pesan).`
      );
    }

    let messageDir: KpiMessageDirection | null = null;
    if (compClass === 'message' || tipeRaw === 'pesan') {
      if (compClass !== 'message') {
        rowErrors.push(`Baris bertipe "pesan" harus memakai komponen "Pesan".`);
      }
      if (tipeRaw !== 'pesan') {
        rowErrors.push(`Baris berkomponen "Pesan" harus memakai tipe "pesan".`);
      }
      messageDir = classifyMessageDirection(item);
      if (!messageDir) {
        rowErrors.push(`Kolom item untuk Pesan harus berisi "Atasan ke Bawahan" atau "Bawahan ke Atasan".`);
      }
      if (!uraian.trim()) {
        rowErrors.push('Kolom uraian untuk baris Pesan tidak boleh kosong.');
      }
    }

    let grandNumeric: number | null = null;
    if (compClass === 'grand') {
      const gRes = parseGrandScore(skor);
      if (gRes.error) {
        rowErrors.push(gRes.error);
      } else {
        grandNumeric = gRes.value;
      }
    }

    if (rowErrors.length > 0) {
      allErrors.push({
        rowIndex,
        label: nama.trim() || rawKode.trim() || `Baris ${rowIndex}`,
        messages: rowErrors,
      });
      if (matchRes.member && YM_STRICT_REGEX.test(bulan)) {
        const gKey = `${matchRes.member.id}__${bulan}`;
        const existingGrp = grouped.get(gKey);
        if (existingGrp) existingGrp.hasError = true;
      }
      return;
    }

    const member = matchRes.member!;
    const gKey = `${member.id}__${bulan}`;
    let grp = grouped.get(gKey);
    if (!grp) {
      grp = {
        member,
        monthKey: bulan,
        detail: {
          monthKey: bulan,
          kpi: emptySection('kpi', 'Indikator Kinerja Utama (KPI)', '50%'),
          competences: emptySection('competences', 'Kompetensi', '30%'),
          attendance: emptySection('attendance', 'Kehadiran Departemen/Divisi', '20%'),
          grandScoreRaw: '',
          grandScoreLabel: 'Nilai Akhir KPI',
          grandScoreNumeric: null,
          monthlyScore: null,
          messages: [],
          importedAt: seenImportedAt,
        },
        rowCount: 0,
        hasError: false,
        hasScoreRows: false,
      };
      grouped.set(gKey, grp);
    }
    grp.rowCount += 1;

    if (compClass === 'message' && messageDir) {
      msgSeq += 1;
      const msgId = `msg_${bulan}_${msgSeq}`;
      const fmt = formatKpiMonthKey(bulan);

      if (messageDir === 'atasan_ke_bawahan') {
        const msgObj: KpiSheetMessage = {
          id: msgId,
          direction: messageDir,
          recipientMemberId: member.id,
          text: uraian,
        };
        grp.detail.messages = [...(grp.detail.messages ?? []), msgObj];
        pendingMessages.push({
          msgId,
          entryKey: gKey,
          rowIndex,
          sheetOwnerId: member.id,
          sheetOwnerName: member.name,
          monthKey: bulan,
          monthShort: fmt.short,
          direction: messageDir,
          directionLabel: 'Atasan ke Bawahan',
          text: uraian,
          status: 'auto',
          autoRecipientId: member.id,
          autoRecipientName: member.name,
          candidates: [member],
        });
      } else {
        const supRes = resolveSuperiorCandidates(member, allMembers);
        const autoRecId = supRes.status === 'auto' && supRes.matchedMember ? supRes.matchedMember.id : '';
        const autoRecName = supRes.status === 'auto' && supRes.matchedMember ? supRes.matchedMember.name : '';
        const msgObj: KpiSheetMessage = {
          id: msgId,
          direction: messageDir,
          recipientMemberId: autoRecId,
          text: uraian,
        };
        grp.detail.messages = [...(grp.detail.messages ?? []), msgObj];
        pendingMessages.push({
          msgId,
          entryKey: gKey,
          rowIndex,
          sheetOwnerId: member.id,
          sheetOwnerName: member.name,
          monthKey: bulan,
          monthShort: fmt.short,
          direction: messageDir,
          directionLabel: 'Bawahan ke Atasan',
          text: uraian,
          status: supRes.status,
          autoRecipientId: autoRecId,
          autoRecipientName: autoRecName,
          candidates: supRes.candidates,
        });
      }
      return;
    }

    grp.hasScoreRows = true;

    if (compClass === 'grand') {
      grp.detail.grandScoreRaw = skor;
      grp.detail.grandScoreLabel = item.trim() || komponen.trim() || 'Nilai Akhir KPI';
      grp.detail.grandScoreNumeric = grandNumeric;
      grp.detail.monthlyScore = grandScoreToMonthlyKpi(grandNumeric);
      return;
    }

    if (!compClass || compClass === 'message') return;
    const section = grp.detail[compClass];
    if (bobotKomponen.trim()) section.bobotKomponen = bobotKomponen;
    if (komponen.trim() && section.rows.length === 0 && !section.total) {
      section.title = komponen;
    }

    if (tipeRaw === 'total') {
      section.total = {
        label: item.trim() || `Total ${section.title}`,
        bobotKomponen,
        uraian,
        goals,
        achieved,
        skor,
      };
    } else {
      section.rows.push({
        item,
        uraian,
        bobotItem,
        goals,
        achieved,
        skor,
        statusHadir,
      });
    }
  });

  const memberById = new Map(allMembers.map((m) => [m.id, m]));
  const recCounts = new Map<string, { memberId: string; memberName: string; count: number }>();

  const entries: KpiDetailMemberMonthPreview[] = [];
  const validEntryKeys = new Set<string>();
  for (const grp of grouped.values()) {
    if (grp.hasError) {
      warnings.push(
        `Rincian ${grp.member.name} (${formatKpiMonthKey(grp.monthKey).short}) dilewati karena ada baris error pada grup yang sama.`
      );
      continue;
    }
    const fmt = formatKpiMonthKey(grp.monthKey);
    const prev = existingInputs[grp.member.id];
    const prevDetailMonth = existingDetails?.[grp.member.id]?.months?.[grp.monthKey];
    const oldVal =
      prev?.kpiMonthly && typeof prev.kpiMonthly[grp.monthKey] === 'number'
        ? truncate2(prev.kpiMonthly[grp.monthKey] as number)
        : typeof prevDetailMonth?.monthlyScore === 'number'
          ? truncate2(prevDetailMonth.monthlyScore)
          : null;
    const isReplace = Boolean(prevDetailMonth);

    if (grp.hasScoreRows && grp.detail.grandScoreRaw === '' && grp.detail.monthlyScore === null) {
      warnings.push(
        `${grp.member.name} (${fmt.short}): baris Nilai Akhir KPI kosong atau belum ada, sehingga bulan ini tidak dihitung ke rata-rata KPI.`
      );
    }

    const msgCount = grp.detail.messages?.length ?? 0;
    for (const msg of grp.detail.messages ?? []) {
      const recId = msg.recipientMemberId || '';
      const recKey = recId || '__pending__';
      const recName = recId ? (memberById.get(recId)?.name ?? recId) : 'Perlu dipilih admin';
      const cur = recCounts.get(recKey) ?? { memberId: recId, memberName: recName, count: 0 };
      cur.count += 1;
      recCounts.set(recKey, cur);
    }

    validEntryKeys.add(`${grp.member.id}__${grp.monthKey}`);
    matchedMemberIds.add(grp.member.id);
    updatedMonthsMap.set(grp.monthKey, { key: grp.monthKey, short: fmt.short, label: fmt.label });
    entries.push({
      memberId: grp.member.id,
      memberName: grp.member.name,
      monthKey: grp.monthKey,
      monthShort: fmt.short,
      monthLabel: fmt.label,
      detail: grp.detail,
      rowCount: grp.rowCount,
      messageCount: msgCount,
      oldMonthlyScore: oldVal,
      newMonthlyScore: grp.detail.monthlyScore,
      isReplace,
    });
  }

  const filteredPending = pendingMessages.filter((pm) => validEntryKeys.has(pm.entryKey));
  const messageSummaryByRecipient = Array.from(recCounts.values()).sort((a, b) => {
    if (!a.memberId && b.memberId) return -1;
    if (a.memberId && !b.memberId) return 1;
    return a.memberName.localeCompare(b.memberName, 'id');
  });

  entries.sort((a, b) => {
    const mCmp = a.monthKey.localeCompare(b.monthKey);
    if (mCmp !== 0) return mCmp;
    return a.memberName.localeCompare(b.memberName, 'id');
  });

  const missingMembers = deptMembers.filter((m) => !matchedMemberIds.has(m.id));
  const updatedMonths = Array.from(updatedMonthsMap.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );

  return {
    department: selectedDepartment,
    entries,
    pendingMessages: filteredPending,
    messageSummaryByRecipient,
    totalMessages: filteredPending.length,
    errorCount: allErrors.length,
    warningCount: warnings.length,
    totalRows: rows.length,
    matchedCount: matchedMemberIds.size,
    missingMembers,
    updatedMonths,
    allErrors,
    warnings,
  };
}
