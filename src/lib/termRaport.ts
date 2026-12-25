/** Satu masa jabatan kepengurusan = 2 raport. Satu "periode" di aplikasi = satu raport. */
export type RaportNo = 1 | 2;

/** Masa jabatan dimulai Oktober. Agu–Sep (jeda) sudah diarahkan ke masa jabatan berikutnya. */
export function currentTermRaport(now = new Date()): { startYear: number; no: RaportNo } {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  if (m >= 8) return { startYear: y, no: 1 };
  if (m <= 2) return { startYear: y - 1, no: 1 };
  return { startYear: y - 1, no: 2 };
}

export function coverageLabel(startYear: number, no: RaportNo): string {
  return no === 1 ? `Okt ${startYear} – Feb ${startYear + 1}` : `Mar – Jul ${startYear + 1}`;
}

export function periodNameFor(startYear: number, no: RaportNo): string {
  return `Masa Jabatan ${startYear}/${startYear + 1} · Raport ${no} (${coverageLabel(startYear, no)})`;
}

export function parsePeriodName(name: string): { startYear: number; no: RaportNo } | null {
  const m = /(?:Masa\s+Jabatan|Term)\s+(\d{4})\/\d{4}\s*·\s*Raport\s+([12])/i.exec(name ?? '');
  return m ? { startYear: Number(m[1]), no: Number(m[2]) as RaportNo } : null;
}

const MONTH_META = [
  { num: 1, legacyKey: 'jan', label: 'Januari', short: 'Jan', slug: 'jan', tokens: ['januari', 'january', 'jan'] },
  { num: 2, legacyKey: 'feb', label: 'Februari', short: 'Feb', slug: 'feb', tokens: ['februari', 'february', 'feb'] },
  { num: 3, legacyKey: 'mar', label: 'Maret', short: 'Mar', slug: 'mar', tokens: ['maret', 'march', 'mar'] },
  { num: 4, legacyKey: 'apr', label: 'April', short: 'Apr', slug: 'apr', tokens: ['april', 'apr'] },
  { num: 5, legacyKey: 'mei', label: 'Mei', short: 'Mei', slug: 'mei', tokens: ['mei', 'may'] },
  { num: 6, legacyKey: 'jun', label: 'Juni', short: 'Jun', slug: 'jun', tokens: ['juni', 'june', 'jun'] },
  { num: 7, legacyKey: 'jul', label: 'Juli', short: 'Jul', slug: 'jul', tokens: ['juli', 'july', 'jul'] },
  { num: 8, legacyKey: 'agu', label: 'Agustus', short: 'Agu', slug: 'agu', tokens: ['agustus', 'august', 'agu', 'aug'] },
  { num: 9, legacyKey: 'sep', label: 'September', short: 'Sep', slug: 'sep', tokens: ['september', 'sept', 'sep'] },
  { num: 10, legacyKey: 'okt', label: 'Oktober', short: 'Okt', slug: 'okt', tokens: ['oktober', 'october', 'okt', 'oct'] },
  { num: 11, legacyKey: 'nov', label: 'November', short: 'Nov', slug: 'nov', tokens: ['november', 'nov'] },
  { num: 12, legacyKey: 'des', label: 'Desember', short: 'Des', slug: 'des', tokens: ['desember', 'december', 'des', 'dec'] },
] as const;

export type LegacyKpiMonthKey = (typeof MONTH_META)[number]['legacyKey'];

export interface KpiPeriodMonth {
  /** Canonical storage key: "YYYY-MM" (e.g. "2026-10", "2027-02") */
  key: string;
  /** Legacy key for backward compatibility ("okt", "nov", ...) */
  legacyKey: LegacyKpiMonthKey;
  /** Full Indonesian label with year (e.g. "Oktober 2026") */
  label: string;
  /** Short Indonesian label with year (e.g. "Okt 2026") */
  short: string;
  /** CSV column header (e.g. "kpi_okt_2026") */
  col: string;
  year: number;
  monthNum: number;
}

const YM_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isValidKpiMonthKey(key: string): boolean {
  if (YM_REGEX.test(key)) return true;
  return MONTH_META.some((m) => m.legacyKey === key);
}

function buildPeriodMonth(year: number, monthNum: number): KpiPeriodMonth {
  const meta = MONTH_META.find((m) => m.num === monthNum)!;
  const mm = String(monthNum).padStart(2, '0');
  return {
    key: `${year}-${mm}`,
    legacyKey: meta.legacyKey,
    label: `${meta.label} ${year}`,
    short: `${meta.short} ${year}`,
    col: `kpi_${meta.slug}_${year}`,
    year,
    monthNum,
  };
}

/**
 * Returns the exact month-year slots for a period.
 * - Masa Jabatan YYYY/YYYY+1 · Raport 1 -> Okt YYYY – Feb YYYY+1 (lintas tahun!)
 * - Masa Jabatan YYYY/YYYY+1 · Raport 2 -> Mar YYYY+1 – Jul YYYY+1
 * - Any other period name -> 12 months of the detected year (fallback: current year).
 */
export function getKpiMonthsForPeriod(periodName: string): KpiPeriodMonth[] {
  const parsed = parsePeriodName(periodName);
  if (parsed) {
    if (parsed.no === 1) {
      return [
        buildPeriodMonth(parsed.startYear, 10),
        buildPeriodMonth(parsed.startYear, 11),
        buildPeriodMonth(parsed.startYear, 12),
        buildPeriodMonth(parsed.startYear + 1, 1),
        buildPeriodMonth(parsed.startYear + 1, 2),
      ];
    }
    const y2 = parsed.startYear + 1;
    return [
      buildPeriodMonth(y2, 3),
      buildPeriodMonth(y2, 4),
      buildPeriodMonth(y2, 5),
      buildPeriodMonth(y2, 6),
      buildPeriodMonth(y2, 7),
    ];
  }
  const yearMatch = /\b(\d{4})\b/.exec(periodName ?? '');
  const year = yearMatch ? Number(yearMatch[1]) : new Date().getFullYear();
  return MONTH_META.map((m) => buildPeriodMonth(year, m.num));
}

export function formatKpiMonthKey(key: string): { label: string; short: string } {
  const ym = YM_REGEX.exec(key);
  if (ym) {
    const year = Number(ym[1]);
    const monthNum = Number(ym[2]);
    const meta = MONTH_META.find((m) => m.num === monthNum);
    if (meta) {
      return { label: `${meta.label} ${year}`, short: `${meta.short} ${year}` };
    }
  }
  const legacy = MONTH_META.find((m) => m.legacyKey === key);
  if (legacy) {
    return { label: legacy.label, short: legacy.short };
  }
  return { label: key, short: key };
}

/**
 * Returns filled monthly KPI entries sorted chronologically (YYYY-MM ascending, then legacy).
 */
export function getSortedKpiMonthlyEntries(
  monthly?: Record<string, number | null | undefined>
): Array<{ key: string; label: string; short: string; value: number }> {
  if (!monthly) return [];
  const entries: Array<{ key: string; sortKey: string; label: string; short: string; value: number }> = [];
  for (const [key, val] of Object.entries(monthly)) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) continue;
    if (!isValidKpiMonthKey(key)) continue;
    const fmt = formatKpiMonthKey(key);
    let sortKey: string;
    if (YM_REGEX.test(key)) {
      sortKey = `0-${key}`;
    } else {
      const legacyIdx = MONTH_META.findIndex((m) => m.legacyKey === key);
      sortKey = `1-${String(legacyIdx + 1).padStart(2, '0')}`;
    }
    entries.push({ key, sortKey, label: fmt.label, short: fmt.short, value: val });
  }
  entries.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  return entries.map(({ key, label, short, value }) => ({ key, label, short, value }));
}

/**
 * Parses a CSV header into a canonical KPI month key ("YYYY-MM" or legacy mapped into period slots).
 * Supports headers like:
 * - kpi_okt_2026, okt_2026, oktober_2026, kpi_oktober_2026, oct_2026
 * - 2026-10, 2026_10, kpi_2026-10, 10-2026, 10/2026
 * - kpi_oktober, kpi_okt, okt (mapped to the matching period year if periodName matches)
 */
export function parseKpiMonthHeader(
  rawHeader: string,
  periodMonths: KpiPeriodMonth[]
): { key: string; label: string; short: string } | null {
  const h = rawHeader.toLowerCase().trim().replace(/[\s\-/]+/g, '_');
  if (!h) return null;

  // Exclude average/total KPI columns explicitly
  if (/rata|avg|average|final|total|catatan|note|kode|nama/.test(h)) return null;

  // 1. Numeric YYYY_MM (with optional kpi_ / nilai_kpi_ prefix)
  const ymNumeric = /^(?:nilai_)?(?:kpi_)?(\d{4})_(0?[1-9]|1[0-2])$/.exec(h);
  if (ymNumeric) {
    const year = Number(ymNumeric[1]);
    const monthNum = Number(ymNumeric[2]);
    const pm = buildPeriodMonth(year, monthNum);
    return { key: pm.key, label: pm.label, short: pm.short };
  }

  // 2. Numeric MM_YYYY (with optional kpi_ / nilai_kpi_ prefix)
  const myNumeric = /^(?:nilai_)?(?:kpi_)?(0?[1-9]|1[0-2])_(\d{4})$/.exec(h);
  if (myNumeric) {
    const monthNum = Number(myNumeric[1]);
    const year = Number(myNumeric[2]);
    const pm = buildPeriodMonth(year, monthNum);
    return { key: pm.key, label: pm.label, short: pm.short };
  }

  // 3. Named month + explicit year (e.g. kpi_okt_2026, oktober_2026, kpi_feb_2027)
  const namedYear = /^(?:nilai_)?(?:kpi_)?([a-z]+)_(\d{4})$/.exec(h);
  if (namedYear) {
    const token = namedYear[1];
    const year = Number(namedYear[2]);
    const meta = MONTH_META.find((m) => (m.tokens as readonly string[]).includes(token));
    if (meta) {
      const pm = buildPeriodMonth(year, meta.num);
      return { key: pm.key, label: pm.label, short: pm.short };
    }
  }

  // 4. Year + named month (e.g. kpi_2026_okt, 2026_oktober)
  const yearNamed = /^(?:nilai_)?(?:kpi_)?(\d{4})_([a-z]+)$/.exec(h);
  if (yearNamed) {
    const year = Number(yearNamed[1]);
    const token = yearNamed[2];
    const meta = MONTH_META.find((m) => (m.tokens as readonly string[]).includes(token));
    if (meta) {
      const pm = buildPeriodMonth(year, meta.num);
      return { key: pm.key, label: pm.label, short: pm.short };
    }
  }

  // 5. Legacy month-only header (e.g. kpi_oktober, kpi_okt, okt)
  const monthOnly = /^(?:nilai_)?(?:kpi_)?([a-z]+)$/.exec(h);
  if (monthOnly) {
    const token = monthOnly[1];
    const meta = MONTH_META.find((m) => (m.tokens as readonly string[]).includes(token));
    if (meta) {
      const periodSlot = periodMonths.find((pm) => pm.monthNum === meta.num);
      if (periodSlot) {
        return { key: periodSlot.key, label: periodSlot.label, short: periodSlot.short };
      }
      return { key: meta.legacyKey, label: meta.label, short: meta.short };
    }
  }

  return null;
}

/** Reads a month's value from a kpiMonthly map checking canonical YYYY-MM first, then legacy key. */
export function readKpiMonthValue(
  monthly: Record<string, number | null | undefined> | undefined,
  slot: KpiPeriodMonth
): number | null {
  if (!monthly) return null;
  if (slot.key in monthly) {
    const v = monthly[slot.key];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  if (slot.legacyKey in monthly) {
    const v = monthly[slot.legacyKey];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  return null;
}
