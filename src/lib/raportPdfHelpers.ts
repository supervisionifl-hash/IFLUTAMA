import { formatMeetingDateShort, getMeetingEffectiveLabel } from './attendanceUtils';
import { formatKpiMonthKey } from './termRaport';
import type {
  AttendanceDetailGroup,
  AttendanceSummaryDetail,
  KpiMonthDetail,
  PeerItemAverage,
} from './types';

/**
 * Parses a plain numeric value (supports Indonesian comma or dot decimal),
 * returns null for non-numeric or empty strings.
 */
function parsePlainDecimal(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const s = String(raw ?? '').trim();
  if (!s) return null;
  // Strict plain decimal check: optional minus, digits, optional single . or , decimal part.
  // Excludes percentages ("90%"), fractions ("4/5"), labels ("Target 100%"), etc.
  if (!/^-?\d+(?:[.,]\d+)?$/.test(s)) return null;
  const normalized = s.replace(',', '.');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

/**
 * Truncates to at most 2 decimals WITHOUT rounding up (toward zero),
 * strips trailing fractional zeros, and uses Indonesian comma decimal separator.
 * Non-numeric strings are returned verbatim.
 */
export function formatMax2TruncId(
  raw: string | number | null | undefined,
  emptyFallback = '—'
): string {
  if (raw === null || raw === undefined) return emptyFallback;
  const s = typeof raw === 'string' ? raw : String(raw);
  if (typeof raw === 'string' && raw.trim() === '') return emptyFallback;

  const num = parsePlainDecimal(raw);
  if (num === null) return s;

  const epsilon = 1e-9;
  const shifted =
    num >= 0 ? Math.floor((num + epsilon) * 100) : Math.ceil((num - epsilon) * 100);
  const trunc = shifted === 0 ? 0 : shifted / 100;
  const fixed = trunc.toFixed(2);
  const trimmed = fixed.replace(/\.?0+$/, '');
  return trimmed.replace('.', ',');
}

/** Truncates a numeric value to 2 decimals without rounding up (returns numeric value). */
export function truncate2NumVal(val: number): number {
  const epsilon = 1e-9;
  const shifted =
    val >= 0 ? Math.floor((val + epsilon) * 100) : Math.ceil((val - epsilon) * 100);
  const res = shifted / 100;
  return res === 0 ? 0 : res;
}

/**
 * Formats decimal numbers inside formula strings to at most 2 decimals without rounding up
 * (e.g. "80,00 / 1 = 80,00" -> "80 / 1 = 80", "87,72 × 33,33%" stays "87,72 × 33,33%").
 */
export function formatFormulaNumbersMax2(text: string): string {
  if (!text) return '—';
  return text.replace(/-?\d+[.,]\d+/g, (match) => {
    const formatted = formatMax2TruncId(match, match);
    return formatted;
  });
}

/** Replaces broken math symbols with crisp Indonesian prose for grade thresholds. */
export function formatThresholdMinText(min: number): string {
  return `${formatMax2TruncId(min)} ke atas`;
}

export function formatBelowThresholdText(min: number): string {
  return `di bawah ${formatMax2TruncId(min)}`;
}

export interface KpiRecapRow {
  monthKey: string;
  monthShort: string;
  monthLabel: string;
  kpiTotal: string;
  compTotal: string;
  attTotal: string;
  grandScore: string;
  monthlyScore: string;
}

export function buildKpiRecapRows(months: KpiMonthDetail[]): KpiRecapRow[] {
  return months.map((m) => {
    const fmt = formatKpiMonthKey(m.monthKey);
    const grandVal =
      m.grandScoreRaw?.trim() !== '' ? m.grandScoreRaw : m.grandScoreNumeric;
    return {
      monthKey: m.monthKey,
      monthShort: fmt.short,
      monthLabel: fmt.label,
      kpiTotal: formatMax2TruncId(m.kpi.total?.skor),
      compTotal: formatMax2TruncId(m.competences.total?.skor),
      attTotal: formatMax2TruncId(m.attendance.total?.skor),
      grandScore: formatMax2TruncId(grandVal),
      monthlyScore: formatMax2TruncId(m.monthlyScore),
    };
  });
}

export interface KpiFlatItemRow {
  monthKey: string;
  monthShort: string;
  item: string;
  uraian: string;
  goals: string;
  achieved: string;
  skor: string;
}

export function buildKpiFlatItemRows(months: KpiMonthDetail[]): KpiFlatItemRow[] {
  const out: KpiFlatItemRow[] = [];
  for (const m of months) {
    const fmt = formatKpiMonthKey(m.monthKey);
    for (const r of m.kpi.rows) {
      out.push({
        monthKey: m.monthKey,
        monthShort: fmt.short,
        item: r.item,
        uraian: r.uraian,
        goals: r.goals,
        achieved: r.achieved,
        skor: formatMax2TruncId(r.skor, ''),
      });
    }
  }
  return out;
}

export interface KpiFlatAttendanceRow {
  monthKey: string;
  monthShort: string;
  item: string;
  statusHadir: string;
}

export function buildKpiFlatAttendanceRows(
  months: KpiMonthDetail[],
  formatStatus: (raw?: string) => string
): KpiFlatAttendanceRow[] {
  const out: KpiFlatAttendanceRow[] = [];
  for (const m of months) {
    const fmt = formatKpiMonthKey(m.monthKey);
    for (const r of m.attendance.rows) {
      out.push({
        monthKey: m.monthKey,
        monthShort: fmt.short,
        item: r.item,
        statusHadir: formatStatus(r.statusHadir),
      });
    }
  }
  return out;
}

export interface CompetenceMatrixMonthCell {
  achieved: string;
  skor: string;
}

export interface CompetenceMatrixRow {
  key: string;
  aspek: string;
  indikator: string;
  bobot: string;
  target: string;
  byMonth: Record<string, CompetenceMatrixMonthCell>;
}

/**
 * Merges competence rows across months ONLY when (aspek, indikator, bobot, target)
 * are identical (case-sensitive trim & whitespace normalized for matching only;
 * displayed text stays verbatim). If indikator, bobot, or target differs in any month,
 * it appears as a separate row.
 */
export function buildCompetenceMatrix(months: KpiMonthDetail[]): {
  monthCols: Array<{ key: string; short: string; label: string }>;
  rows: CompetenceMatrixRow[];
} {
  const monthCols: Array<{ key: string; short: string; label: string }> = [];
  const rowMap = new Map<string, CompetenceMatrixRow>();
  const rows: CompetenceMatrixRow[] = [];

  const normKeyPart = (s: string) => s.replace(/\s+/g, ' ').trim();

  for (const m of months) {
    if (m.competences.rows.length === 0) continue;
    const fmt = formatKpiMonthKey(m.monthKey);
    monthCols.push({ key: m.monthKey, short: fmt.short, label: fmt.label });

    // Track duplicate keys within the same month so identical rows in one month don't overwrite each other
    const occurrenceInMonth = new Map<string, number>();
    for (const r of m.competences.rows) {
      const baseKey = [
        normKeyPart(r.item),
        normKeyPart(r.uraian),
        normKeyPart(r.bobotItem),
        normKeyPart(r.goals),
      ].join('||');
      const occ = occurrenceInMonth.get(baseKey) ?? 0;
      occurrenceInMonth.set(baseKey, occ + 1);
      const key = occ === 0 ? baseKey : `${baseKey}||#${occ}`;

      let existing = rowMap.get(key);
      if (!existing) {
        existing = {
          key,
          aspek: r.item,
          indikator: r.uraian,
          bobot: r.bobotItem,
          target: r.goals,
          byMonth: {},
        };
        rowMap.set(key, existing);
        rows.push(existing);
      }
      existing.byMonth[m.monthKey] = {
        achieved: formatMax2TruncId(r.achieved, ''),
        skor: formatMax2TruncId(r.skor, ''),
      };
    }
  }

  return { monthCols, rows };
}

export interface VisibleAttendanceInfo {
  visibleGroups: AttendanceDetailGroup[];
  visibleEventNames: string[];
  showDateCol: boolean;
  hasZeroStar: boolean;
  hasDash: boolean;
}

/**
 * Filters out empty groups (events with zero meetings, e.g. GTC x YQ),
 * computes whether any visible row has a date, and detects which symbols appear
 * so the legend only explains symbols actually present in the report.
 */
export function prepareVisibleAttendance(
  attDetail: AttendanceSummaryDetail | null
): VisibleAttendanceInfo {
  if (!attDetail) {
    return {
      visibleGroups: [],
      visibleEventNames: [],
      showDateCol: false,
      hasZeroStar: false,
      hasDash: false,
    };
  }

  const visibleGroups = attDetail.groups.filter((g) => g.items.length > 0);
  const activeEventIds = new Set<string>();
  const activeGroupTitles = new Set<string>();

  let showDateCol = false;
  let hasZeroStar = false;
  let hasDash = false;

  for (const grp of visibleGroups) {
    activeGroupTitles.add(grp.groupTitle.toLowerCase());
    if (grp.groupId.startsWith('ev:')) {
      activeEventIds.add(grp.groupId.slice(3));
    } else if (grp.groupId.startsWith('combo:')) {
      for (const eid of grp.groupId.slice(6).split('+')) {
        if (eid) activeEventIds.add(eid);
      }
    }
    for (const item of grp.items) {
      if (item.date?.trim() && formatMeetingDateShort(item.date) !== '—') {
        showDateCol = true;
      }
      const lbl = getMeetingEffectiveLabel(item);
      if (lbl.attendanceText === '0*' || lbl.activenessText === '0*') {
        hasZeroStar = true;
      }
      if (lbl.attendanceText === '-' || lbl.activenessText === '-') {
        hasDash = true;
      }
    }
  }

  // Keep only events that actually have meetings in visibleGroups
  const visibleEventNames: string[] = [];
  const memberEventIds = attDetail.memberEventIds ?? [];
  const memberEventNames = attDetail.memberEventNames ?? [];
  if (memberEventIds.length === memberEventNames.length && memberEventIds.length > 0) {
    for (let i = 0; i < memberEventIds.length; i += 1) {
      if (activeEventIds.has(memberEventIds[i])) {
        visibleEventNames.push(memberEventNames[i]);
      }
    }
  } else {
    for (const name of memberEventNames) {
      if (activeGroupTitles.has(name.toLowerCase())) {
        visibleEventNames.push(name);
      }
    }
  }

  return {
    visibleGroups,
    visibleEventNames,
    showDateCol,
    hasZeroStar,
    hasDash,
  };
}

export type PeerScoreTag = 'highest' | 'lowest' | 'none';

/**
 * Tags up to 3 highest and up to 3 lowest peer assessment item scores.
 * Guarantees:
 * - Equal displayed scores (truncated to 2 decimals) ALWAYS receive the exact same tag.
 * - No score is ever tagged both highest and lowest.
 * - If all scores are identical, no item receives a tag.
 */
export function classifyPeerScoreTags(items: PeerItemAverage[]): {
  tagsById: Map<string, PeerScoreTag>;
  hasHighest: boolean;
  hasLowest: boolean;
} {
  const tagsById = new Map<string, PeerScoreTag>();
  const scored = items
    .map((it) => ({
      id: it.id,
      val:
        typeof it.average === 'number' && !Number.isNaN(it.average)
          ? truncate2NumVal(it.average)
          : null,
    }))
    .filter((x): x is { id: string; val: number } => x.val !== null);

  if (scored.length === 0) {
    return { tagsById, hasHighest: false, hasLowest: false };
  }

  const allVals = scored.map((x) => x.val).sort((a, b) => b - a);
  const highestVal = allVals[0];
  const lowestVal = allVals[allVals.length - 1];

  if (highestVal === lowestVal) {
    for (const s of scored) tagsById.set(s.id, 'none');
    return { tagsById, hasHighest: false, hasLowest: false };
  }

  // Pick up to 3 positions from top and up to 3 from bottom (capped so small lists don't tag everything)
  const k = Math.min(3, Math.floor(scored.length / 2));
  if (k <= 0) {
    // Only 1 item -> already returned above; safeguard
    for (const s of scored) tagsById.set(s.id, 'none');
    return { tagsById, hasHighest: false, hasLowest: false };
  }

  const topThreshold = allVals[k - 1];
  const bottomThreshold = allVals[allVals.length - k];

  // Ensure a tied boundary value can never belong to both highest and lowest
  let hasHighest = false;
  let hasLowest = false;
  for (const s of scored) {
    const isTop = s.val >= topThreshold;
    const isBot = s.val <= bottomThreshold;
    if (isTop && !isBot) {
      tagsById.set(s.id, 'highest');
      hasHighest = true;
    } else if (isBot && !isTop) {
      tagsById.set(s.id, 'lowest');
      hasLowest = true;
    } else {
      tagsById.set(s.id, 'none');
    }
  }

  return { tagsById, hasHighest, hasLowest };
}

/**
 * Splits an array of months into chunks of maxSize columns so competence matrix tables
 * stay readable even when a period covers > 4 months.
 */
export function chunkColumns<T>(cols: T[], maxSize = 4): T[][] {
  if (cols.length === 0) return [];
  const out: T[][] = [];
  for (let i = 0; i < cols.length; i += maxSize) {
    out.push(cols.slice(i, i + maxSize));
  }
  return out;
}
