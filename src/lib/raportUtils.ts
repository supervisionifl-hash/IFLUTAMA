import {
  computeAttendanceFromMeetings,
  getMemberCategory,
  getMemberEventIds,
  hasCompletedMeetings,
  sortEvents,
} from './attendanceUtils';
import type {
  AdminMember,
  AppBranding,
  AssessmentResponse,
  Assignment,
  AttendanceEvent,
  AttendanceMeeting,
  ComputedRaport,
  DepartmentDriveLinks,
  GradeThreshold,
  LogoBg,
  LogoDisplayConfig,
  LogoFit,
  LogoPdfAlign,
  LogoShape,
  ParsedAttendanceCsvRow,
  ParsedKpiCsvRow,
  PeerItemAverage,
  Period,
  PublishedRaport,
  RaportAttachment,
  RaportConfig,
  RaportInput,
  RaportWeights,
} from './types';
import {
  getKpiMonthsForPeriod,
  getSortedKpiMonthlyEntries,
  isValidKpiMonthKey,
  parseKpiMonthHeader,
} from './termRaport';
import {
  getPeriodQuestionItems,
  getResponseAnswer,
  getResponseScaleMean,
  normalizeCodeString,
  parseCsvMatrix,
} from './utils';

export const DEFAULT_GRADE_THRESHOLDS: GradeThreshold[] = [
  { label: 'Sangat Baik', min: 90 },
  { label: 'Baik', min: 75 },
  { label: 'Cukup', min: 65 },
  { label: 'Kurang', min: 60 },
];

export const DEFAULT_BELOW_THRESHOLD_LABEL = 'Sangat Kurang';

export const DEFAULT_RAPORT_CONFIG: RaportConfig = {
  useEqualWeights: true,
  weights: { kpi: 33.34, attendance: 33.33, peer: 33.33 },
  missingComponentMode: 'divide_filled',
  gradeThresholds: DEFAULT_GRADE_THRESHOLDS,
  belowThresholdLabel: DEFAULT_BELOW_THRESHOLD_LABEL,
  kpiDriveUrl: '',
  attendanceDriveUrl: '',
  departmentLinks: {},
  generalAttachments: [],
};

export const DEFAULT_LOGO_CONFIG: LogoDisplayConfig = {
  shape: 'rounded',
  fit: 'contain',
  padding: 6,
  bg: 'white',
  pdfSize: 64,
  pdfAlign: 'left',
  showInPdfHeader: false,
};

export const DEFAULT_BRANDING: AppBranding = {
  logoDataUrl: '',
  organizationName: 'Indonesian Future Leaders',
  logoShape: DEFAULT_LOGO_CONFIG.shape,
  logoFit: DEFAULT_LOGO_CONFIG.fit,
  logoPadding: DEFAULT_LOGO_CONFIG.padding,
  logoBg: DEFAULT_LOGO_CONFIG.bg,
  logoPdfSize: DEFAULT_LOGO_CONFIG.pdfSize,
  logoPdfAlign: DEFAULT_LOGO_CONFIG.pdfAlign,
  logoShowInPdfHeader: DEFAULT_LOGO_CONFIG.showInPdfHeader,
};

export function resolveLogoDisplayConfig(
  branding?: Partial<AppBranding> | Partial<LogoDisplayConfig> | null
): LogoDisplayConfig {
  if (!branding) return { ...DEFAULT_LOGO_CONFIG };
  const shapeVal =
    ('logoShape' in branding ? branding.logoShape : undefined) ??
    ('shape' in branding ? branding.shape : undefined);
  const fitVal =
    ('logoFit' in branding ? branding.logoFit : undefined) ??
    ('fit' in branding ? branding.fit : undefined);
  const paddingVal =
    ('logoPadding' in branding ? branding.logoPadding : undefined) ??
    ('padding' in branding ? branding.padding : undefined);
  const bgVal =
    ('logoBg' in branding ? branding.logoBg : undefined) ??
    ('bg' in branding ? branding.bg : undefined);
  const pdfSizeVal =
    ('logoPdfSize' in branding ? branding.logoPdfSize : undefined) ??
    ('pdfSize' in branding ? branding.pdfSize : undefined);
  const pdfAlignVal =
    ('logoPdfAlign' in branding ? branding.logoPdfAlign : undefined) ??
    ('pdfAlign' in branding ? branding.pdfAlign : undefined);
  const showHeaderVal =
    ('logoShowInPdfHeader' in branding ? branding.logoShowInPdfHeader : undefined) ??
    ('showInPdfHeader' in branding ? branding.showInPdfHeader : undefined);

  const shape: LogoShape =
    shapeVal === 'circle' || shapeVal === 'square' || shapeVal === 'rounded'
      ? shapeVal
      : DEFAULT_LOGO_CONFIG.shape;
  const fit: LogoFit = fitVal === 'cover' || fitVal === 'contain' ? fitVal : DEFAULT_LOGO_CONFIG.fit;
  const bg: LogoBg = bgVal === 'transparent' || bgVal === 'white' ? bgVal : DEFAULT_LOGO_CONFIG.bg;
  const pdfAlign: LogoPdfAlign =
    pdfAlignVal === 'center' || pdfAlignVal === 'left' ? pdfAlignVal : DEFAULT_LOGO_CONFIG.pdfAlign;
  const padding =
    typeof paddingVal === 'number' && Number.isFinite(paddingVal)
      ? Math.max(0, Math.min(24, Math.round(paddingVal)))
      : DEFAULT_LOGO_CONFIG.padding;
  const pdfSize =
    typeof pdfSizeVal === 'number' && Number.isFinite(pdfSizeVal)
      ? Math.max(36, Math.min(140, Math.round(pdfSizeVal)))
      : DEFAULT_LOGO_CONFIG.pdfSize;
  const showInPdfHeader =
    typeof showHeaderVal === 'boolean' ? showHeaderVal : DEFAULT_LOGO_CONFIG.showInPdfHeader;

  return { shape, fit, padding, bg, pdfSize, pdfAlign, showInPdfHeader };
}

/** Truncate to 2 decimals WITHOUT rounding up (so 89.999 stays 89.99, never becomes 90.00 before grading). */
export function truncate2(val: number): number {
  const epsilon = 1e-9;
  const shifted = val >= 0 ? Math.floor((val + epsilon) * 100) : Math.ceil((val - epsilon) * 100);
  return shifted / 100;
}

export const KPI_MONTHS = [
  { key: 'jan', label: 'Januari', short: 'Jan', col: 'kpi_januari', aliases: ['kpi_januari', 'nilai_kpi_januari', 'januari', 'kpi_jan', 'jan', 'january'] },
  { key: 'feb', label: 'Februari', short: 'Feb', col: 'kpi_februari', aliases: ['kpi_februari', 'nilai_kpi_februari', 'februari', 'kpi_feb', 'feb', 'february'] },
  { key: 'mar', label: 'Maret', short: 'Mar', col: 'kpi_maret', aliases: ['kpi_maret', 'nilai_kpi_maret', 'maret', 'kpi_mar', 'mar', 'march'] },
  { key: 'apr', label: 'April', short: 'Apr', col: 'kpi_april', aliases: ['kpi_april', 'nilai_kpi_april', 'april', 'kpi_apr', 'apr'] },
  { key: 'mei', label: 'Mei', short: 'Mei', col: 'kpi_mei', aliases: ['kpi_mei', 'nilai_kpi_mei', 'mei', 'kpi_may', 'may'] },
  { key: 'jun', label: 'Juni', short: 'Jun', col: 'kpi_juni', aliases: ['kpi_juni', 'nilai_kpi_juni', 'juni', 'kpi_jun', 'jun', 'june'] },
  { key: 'jul', label: 'Juli', short: 'Jul', col: 'kpi_juli', aliases: ['kpi_juli', 'nilai_kpi_juli', 'juli', 'kpi_jul', 'jul', 'july'] },
  { key: 'agu', label: 'Agustus', short: 'Agu', col: 'kpi_agustus', aliases: ['kpi_agustus', 'nilai_kpi_agustus', 'agustus', 'kpi_agu', 'agu', 'aug', 'august'] },
  { key: 'sep', label: 'September', short: 'Sep', col: 'kpi_september', aliases: ['kpi_september', 'nilai_kpi_september', 'september', 'kpi_sep', 'sep'] },
  { key: 'okt', label: 'Oktober', short: 'Okt', col: 'kpi_oktober', aliases: ['kpi_oktober', 'nilai_kpi_oktober', 'oktober', 'kpi_okt', 'okt', 'oct', 'october'] },
  { key: 'nov', label: 'November', short: 'Nov', col: 'kpi_november', aliases: ['kpi_november', 'nilai_kpi_november', 'november', 'kpi_nov', 'nov'] },
  { key: 'des', label: 'Desember', short: 'Des', col: 'kpi_desember', aliases: ['kpi_desember', 'nilai_kpi_desember', 'desember', 'kpi_des', 'des', 'dec', 'december'] },
] as const;

export type KpiMonthKey = (typeof KPI_MONTHS)[number]['key'];

export function computeKpiMonthlyAverage(
  monthly?: Record<string, number | null | undefined>
): { average: number | null; count: number } {
  if (!monthly) return { average: null, count: 0 };
  let sum = 0;
  let count = 0;
  for (const [key, val] of Object.entries(monthly)) {
    if (!isValidKpiMonthKey(key)) continue;
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100) {
      sum += val;
      count += 1;
    }
  }
  if (count === 0) return { average: null, count: 0 };
  return { average: truncate2(sum / count), count };
}

function cleanKpiMonthlySnapshot(
  monthly?: Record<string, number | null | undefined>
): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  if (!monthly) return out;
  for (const entry of getSortedKpiMonthlyEntries(monthly)) {
    out[entry.key] = truncate2(entry.value);
  }
  return out;
}

export function formatRaportScore(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return truncate2(val).toFixed(2).replace('.', ',');
}

export function formatWeightPct(val: number, isEqualMode = false): string {
  if (isEqualMode) return '33,33%';
  return `${truncate2(val).toFixed(2).replace('.', ',')}%`;
}

export function determineGrade(
  score: number | null,
  thresholds: GradeThreshold[],
  belowLabel = DEFAULT_BELOW_THRESHOLD_LABEL
): string {
  if (score === null || Number.isNaN(score)) return 'Belum Ada Nilai';
  const safeScore = truncate2(score);
  const sorted = [...thresholds].sort((a, b) => b.min - a.min);
  for (const t of sorted) {
    if (safeScore >= t.min) return t.label;
  }
  return belowLabel;
}

export function shuffleSecure<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function resolveDriveLinks(department: string, config: RaportConfig): DepartmentDriveLinks {
  const deptKey = Object.keys(config.departmentLinks || {}).find(
    (k) => k.trim().toLowerCase() === department.trim().toLowerCase()
  );
  const override = deptKey ? config.departmentLinks[deptKey] : undefined;
  return {
    kpiUrl: override?.kpiUrl?.trim() || config.kpiDriveUrl?.trim() || '',
    attendanceUrl: override?.attendanceUrl?.trim() || config.attendanceDriveUrl?.trim() || '',
  };
}

export function resolveRaportAttachments(
  department: string,
  config: RaportConfig,
  input?: RaportInput
): RaportAttachment[] {
  const list: RaportAttachment[] = [];
  const deptKey = Object.keys(config.departmentLinks || {}).find(
    (k) => k.trim().toLowerCase() === department.trim().toLowerCase()
  );
  const override = deptKey ? config.departmentLinks[deptKey] : undefined;

  const kpiUrl = override?.kpiUrl?.trim() || config.kpiDriveUrl?.trim() || '';
  if (kpiUrl) {
    list.push({
      id: 'default-kpi',
      title: 'Berkas Mentah Key Performance Indicator (KPI)',
      url: kpiUrl,
      description: override?.kpiUrl?.trim()
        ? `Rekap KPI untuk departemen ${department}.`
        : 'Rekap data dan indikator kinerja individu periode ini.',
      scope: override?.kpiUrl?.trim() ? 'department' : 'general',
    });
  }

  const attendanceUrl = override?.attendanceUrl?.trim() || config.attendanceDriveUrl?.trim() || '';
  if (attendanceUrl) {
    list.push({
      id: 'default-attendance',
      title: 'Berkas Mentah Kehadiran & Keaktifan',
      url: attendanceUrl,
      description: override?.attendanceUrl?.trim()
        ? `Rekap absensi & keaktifan untuk departemen ${department}.`
        : 'Rekap absensi kegiatan serta catatan keaktifan periode ini.',
      scope: override?.attendanceUrl?.trim() ? 'department' : 'general',
    });
  }

  for (const att of config.generalAttachments ?? []) {
    if (att.url?.trim() && att.title?.trim()) {
      list.push({
        id: att.id,
        title: att.title.trim(),
        url: att.url.trim(),
        description: att.description?.trim() || '',
        scope: 'general',
      });
    }
  }

  for (const att of input?.individualAttachments ?? []) {
    if (att.url?.trim() && att.title?.trim()) {
      list.push({
        id: att.id,
        title: att.title.trim(),
        url: att.url.trim(),
        description: att.description?.trim() || '',
        scope: 'individual',
      });
    }
  }

  return list;
}

/** Resolve attachments from a published snapshot, falling back gracefully to legacy driveLinks. */
export function getSnapshotAttachments(snapshot: PublishedRaport): RaportAttachment[] {
  if (Array.isArray(snapshot.attachments)) {
    return snapshot.attachments.filter((a) => a.url?.trim() && a.title?.trim());
  }
  const fallback: RaportAttachment[] = [];
  if (snapshot.driveLinks?.kpiUrl?.trim()) {
    fallback.push({
      id: 'legacy-kpi',
      title: 'Berkas Mentah Key Performance Indicator (KPI)',
      url: snapshot.driveLinks.kpiUrl.trim(),
      description: `Rekap data KPI untuk ${snapshot.department || 'periode ini'}.`,
      scope: 'general',
    });
  }
  if (snapshot.driveLinks?.attendanceUrl?.trim()) {
    fallback.push({
      id: 'legacy-attendance',
      title: 'Berkas Mentah Kehadiran & Keaktifan',
      url: snapshot.driveLinks.attendanceUrl.trim(),
      description: `Rekap absensi & keaktifan untuk ${snapshot.department || 'periode ini'}.`,
      scope: 'general',
    });
  }
  return fallback;
}

export function hasUnpublishedRaportChanges(
  computed: ComputedRaport,
  published?: PublishedRaport
): boolean {
  if (!published) return false;
  const sameScore = (a: number | null | undefined, b: number | null | undefined) => {
    const na = a === null || a === undefined ? null : truncate2(a);
    const nb = b === null || b === undefined ? null : truncate2(b);
    return na === nb;
  };
  if (!sameScore(computed.kpiScore, published.kpiScore)) return true;
  const compMonthly = JSON.stringify(cleanKpiMonthlySnapshot(computed.kpiMonthly));
  const pubMonthly = JSON.stringify(cleanKpiMonthlySnapshot(published.kpiMonthly));
  if (compMonthly !== pubMonthly) return true;
  if ((computed.kpiNote ?? '') !== (published.superiorNote ?? '')) return true;
  if (!sameScore(computed.attendanceRaw, published.attendanceRaw)) return true;
  if (!sameScore(computed.activenessRaw, published.activenessRaw)) return true;
  if (!sameScore(computed.attendanceComponent, published.attendanceComponent)) return true;
  if ((computed.attendanceMode ?? 'legacy') !== (published.attendanceMode ?? 'legacy')) return true;
  if (computed.memberCategory !== (published.memberCategory ?? 'staf')) return true;
  if (
    JSON.stringify(computed.memberEventNames ?? []) !==
    JSON.stringify(published.memberEventNames ?? [])
  ) {
    return true;
  }
  if (
    computed.attendanceMode === 'meetings' &&
    JSON.stringify(computed.attendanceDetail ?? null) !==
      JSON.stringify(published.attendanceDetail ?? null)
  ) {
    return true;
  }
  if (!sameScore(computed.peerOverrideScore, published.peerOverrideScore)) return true;
  if ((computed.missingComponentMode ?? 'divide_filled') !== (published.missingComponentMode ?? 'divide_filled')) return true;
  if (!sameScore(computed.finalScore, published.finalScore)) return true;
  if (computed.grade !== published.grade) return true;
  const pubAtts = getSnapshotAttachments(published);
  if (computed.resolvedAttachments.length !== pubAtts.length) return true;
  for (let i = 0; i < computed.resolvedAttachments.length; i++) {
    const a = computed.resolvedAttachments[i];
    const b = pubAtts[i];
    if (a.title !== b.title || a.url !== b.url || (a.description ?? '') !== (b.description ?? '')) {
      return true;
    }
  }
  return false;
}

export function sanitizePdfFilename(periodName: string, memberName: string): string {
  const clean = (s: string) =>
    s
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
  const p = clean(periodName) || 'Periode';
  const m = clean(memberName) || 'Anggota';
  return `Raport_IFL_${p}_${m}.pdf`;
}

export function isValidHttpUrl(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return true;
  try {
    const u = new URL(clean);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function computeRaportForMember(params: {
  member: AdminMember;
  period: Period;
  input?: RaportInput;
  assignments: Assignment[];
  responses: AssessmentResponse[];
  config: RaportConfig;
  events?: AttendanceEvent[];
  meetings?: AttendanceMeeting[];
}): ComputedRaport {
  const { member, period, input, assignments, responses, config, events = [], meetings = [] } = params;
  const questionItems = getPeriodQuestionItems(period);
  const scaleItems = questionItems.filter((q) => q.type === 'scale');
  const textItems = questionItems.filter((q) => q.type === 'text');

  // 1. KPI Individu (average of filled monthly KPIs if available, else direct/legacy kpiScore)
  const kpiMonthlyClean = cleanKpiMonthlySnapshot(input?.kpiMonthly);
  const monthlyAvg = computeKpiMonthlyAverage(kpiMonthlyClean);
  const kpiScore =
    monthlyAvg.average !== null
      ? monthlyAvg.average
      : input?.kpiScore !== null && input?.kpiScore !== undefined && !Number.isNaN(input.kpiScore)
        ? truncate2(input.kpiScore)
        : null;
  const kpiNote = input?.kpiNote ?? '';

  // 2. Kehadiran & Keaktifan
  // If period has at least one meeting with status "selesai", compute from meetings.
  // Otherwise fallback to legacy attendanceScore & activenessScore.
  const memberCategory = getMemberCategory(member);
  const memberEventIds = getMemberEventIds(member);
  const sortedEvs = sortEvents(events);
  const evById = new Map(sortedEvs.map((e) => [e.id, e]));
  const memberEventNames = memberEventIds
    .map((id) => evById.get(id)?.name)
    .filter((n): n is string => Boolean(n));

  let attendanceMode: 'meetings' | 'legacy' = 'legacy';
  let attendanceDetail = null;
  let attendanceRaw: number | null = null;
  let activenessRaw: number | null = null;
  let attendanceComponent: number | null = null;

  if (hasCompletedMeetings(meetings)) {
    attendanceMode = 'meetings';
    const detail = computeAttendanceFromMeetings({ member, events, meetings });
    attendanceDetail = detail;
    attendanceRaw = detail.attendanceAvg;
    activenessRaw = detail.activenessAvg;
    attendanceComponent = detail.componentScore;
  } else {
    attendanceRaw =
      input?.attendanceScore !== null &&
      input?.attendanceScore !== undefined &&
      !Number.isNaN(input.attendanceScore)
        ? truncate2(input.attendanceScore)
        : null;
    activenessRaw =
      input?.activenessScore !== null &&
      input?.activenessScore !== undefined &&
      !Number.isNaN(input.activenessScore)
        ? truncate2(input.activenessScore)
        : null;

    if (attendanceRaw !== null && activenessRaw !== null) {
      attendanceComponent = truncate2((attendanceRaw + activenessRaw) / 2);
    } else if (attendanceRaw !== null) {
      attendanceComponent = attendanceRaw;
    } else if (activenessRaw !== null) {
      attendanceComponent = activenessRaw;
    }
  }

  // 3. Peer Assessment (automatic from existing responses)
  const expectedCount = assignments.filter((a) => a.evaluateeId === member.id).length;
  const memberResponses = responses.filter((r) => r.evaluateeId === member.id);
  const raterCount = memberResponses.length;

  const submissionMeans = memberResponses
    .map((r) => getResponseScaleMean(r, questionItems))
    .filter((v): v is number => v !== null && !Number.isNaN(v));

  const peerRawMean =
    submissionMeans.length > 0
      ? submissionMeans.reduce((sum, v) => sum + v, 0) / submissionMeans.length
      : null;

  const peerAutoScore = peerRawMean !== null ? truncate2(peerRawMean * 20) : null;
  const peerOverrideScore =
    input?.peerOverrideScore !== null &&
    input?.peerOverrideScore !== undefined &&
    !Number.isNaN(input.peerOverrideScore)
      ? truncate2(input.peerOverrideScore)
      : null;
  const peerOverridden = peerOverrideScore !== null;
  const peerScore = peerOverridden ? peerOverrideScore : peerAutoScore;

  const peerItemAverages: PeerItemAverage[] = scaleItems.map((item, idx) => {
    const vals = memberResponses
      .map((r) => getResponseAnswer(r, item, idx))
      .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
    const avg = vals.length > 0 ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
    return {
      id: item.id,
      label: item.text,
      average: avg !== null ? truncate2(avg) : null,
      count: vals.length,
    };
  });

  // Verbatim peer open messages (NO filtering, NO summarizing, NO editing!)
  const peerMessagesVerbatim: string[] = [];
  for (const resp of memberResponses) {
    const parts: string[] = [];
    for (const ti of textItems) {
      const val = getResponseAnswer(resp, ti);
      if (typeof val === 'string' && val.length > 0) {
        parts.push(val);
      }
    }
    if (parts.length > 0) {
      peerMessagesVerbatim.push(parts.join('\n\n'));
    } else if (typeof resp.comment === 'string' && resp.comment.length > 0) {
      peerMessagesVerbatim.push(resp.comment);
    }
  }

  // Availability & weights according to per-period missingComponentMode (C4)
  const missingMode = config.missingComponentMode === 'divide_3' ? 'divide_3' : 'divide_filled';
  const available: Array<'kpi' | 'attendance' | 'peer'> = [];
  const missing: string[] = [];
  if (kpiScore !== null) available.push('kpi');
  else missing.push('Key Performance Indicator (KPI)');
  if (attendanceComponent !== null) available.push('attendance');
  else missing.push('Kehadiran & Keaktifan');
  if (peerScore !== null) available.push('peer');
  else missing.push('Peer Assessment');

  const rawWeight: RaportWeights = config.useEqualWeights
    ? { kpi: 1 / 3, attendance: 1 / 3, peer: 1 / 3 }
    : {
        kpi: Math.max(0, config.weights.kpi),
        attendance: Math.max(0, config.weights.attendance),
        peer: Math.max(0, config.weights.peer),
      };

  const totalRawWeight = rawWeight.kpi + rawWeight.attendance + rawWeight.peer;
  const availableWeightSum = available.reduce((s, key) => s + rawWeight[key], 0);
  const normalizedWeights: RaportWeights = { kpi: 0, attendance: 0, peer: 0 };

  let finalScore: number | null = null;
  const formulaParts: string[] = [];

  if (missingMode === 'divide_3') {
    if (available.length > 0 && totalRawWeight > 0) {
      normalizedWeights.kpi = (rawWeight.kpi / totalRawWeight) * 100;
      normalizedWeights.attendance = (rawWeight.attendance / totalRawWeight) * 100;
      normalizedWeights.peer = (rawWeight.peer / totalRawWeight) * 100;

      const kVal = kpiScore ?? 0;
      const aVal = attendanceComponent ?? 0;
      const pVal = peerScore ?? 0;

      const wk = rawWeight.kpi / totalRawWeight;
      const wa = rawWeight.attendance / totalRawWeight;
      const wp = rawWeight.peer / totalRawWeight;

      const weightedSum = kVal * wk + aVal * wa + pVal * wp;
      if (wk > 0) formulaParts.push(`(${formatRaportScore(kVal)} × ${formatWeightPct(wk * 100, config.useEqualWeights)})`);
      if (wa > 0) formulaParts.push(`(${formatRaportScore(aVal)} × ${formatWeightPct(wa * 100, config.useEqualWeights)})`);
      if (wp > 0) formulaParts.push(`(${formatRaportScore(pVal)} × ${formatWeightPct(wp * 100, config.useEqualWeights)})`);
      finalScore = truncate2(weightedSum);
    }
  } else if (available.length > 0 && availableWeightSum > 0) {
    for (const key of available) {
      normalizedWeights[key] = (rawWeight[key] / availableWeightSum) * 100;
    }
    let weightedSum = 0;
    if (kpiScore !== null && rawWeight.kpi > 0) {
      const w = rawWeight.kpi / availableWeightSum;
      weightedSum += kpiScore * w;
      formulaParts.push(`(${formatRaportScore(kpiScore)} × ${formatWeightPct(w * 100, false)})`);
    }
    if (attendanceComponent !== null && rawWeight.attendance > 0) {
      const w = rawWeight.attendance / availableWeightSum;
      weightedSum += attendanceComponent * w;
      formulaParts.push(`(${formatRaportScore(attendanceComponent)} × ${formatWeightPct(w * 100, false)})`);
    }
    if (peerScore !== null && rawWeight.peer > 0) {
      const w = rawWeight.peer / availableWeightSum;
      weightedSum += peerScore * w;
      formulaParts.push(`(${formatRaportScore(peerScore)} × ${formatWeightPct(w * 100, false)})`);
    }
    finalScore = truncate2(weightedSum);
  }

  const grade = determineGrade(finalScore, config.gradeThresholds, config.belowThresholdLabel);
  const formulaText =
    formulaParts.length > 0
      ? `${formulaParts.join(' + ')} = ${formatRaportScore(finalScore)}`
      : 'Belum ada komponen nilai yang tersedia.';

  return {
    member,
    kpiScore,
    kpiMonthly: kpiMonthlyClean,
    kpiNote,
    attendanceRaw,
    activenessRaw,
    attendanceComponent,
    attendanceMode,
    attendanceDetail,
    memberCategory,
    memberEventIds,
    memberEventNames,
    peerRawMean: peerRawMean !== null ? truncate2(peerRawMean) : null,
    peerAutoScore,
    peerOverrideScore,
    peerOverridden,
    peerScore,
    peerRaterCount: raterCount,
    peerExpectedCount: expectedCount,
    peerItemAverages,
    peerMessagesVerbatim,
    availableComponents: available,
    missingComponents: missing,
    incompleteData: missing.length > 0,
    configuredWeights: config.useEqualWeights
      ? { kpi: 33.34, attendance: 33.33, peer: 33.33 }
      : { ...config.weights },
    normalizedWeights,
    useEqualWeights: config.useEqualWeights,
    missingComponentMode: missingMode,
    formulaText,
    finalScore,
    grade,
    resolvedDriveLinks: resolveDriveLinks(member.department, config),
    resolvedAttachments: resolveRaportAttachments(member.department, config, input),
  };
}

export function buildPublishedSnapshot(params: {
  computed: ComputedRaport;
  period: Period;
  config: RaportConfig;
  branding: AppBranding;
  existing?: PublishedRaport;
  publishedBy: string;
  hasKpiDetails?: boolean;
  extraKpiMessages?: string[];
}): Omit<PublishedRaport, 'publishedAt'> {
  const {
    computed,
    period,
    config,
    branding,
    existing,
    publishedBy,
    hasKpiDetails,
    extraKpiMessages,
  } = params;
  const hasEmail = Boolean(
    computed.member.email?.trim() &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(computed.member.email.trim())
  );
  // Gabungkan semua pesan untuk anggota (lembar KPI, catatan atasan tersimpan tanpa duplikat persis, dan peer assessment),
  // lalu acak urutannya tanpa menyimpan sumber, pengirim, jabatan, atau bulan di dokumen terbit.
  const normMsgKey = (s: string) => s.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const kpiTexts = (extraKpiMessages ?? []).filter(
    (m) => typeof m === 'string' && m.trim().length > 0
  );
  const kpiKeySet = new Set(kpiTexts.map(normMsgKey));
  const combinedMessages: string[] = [...kpiTexts];
  if (typeof computed.kpiNote === 'string' && computed.kpiNote.trim().length > 0) {
    if (!kpiKeySet.has(normMsgKey(computed.kpiNote))) {
      combinedMessages.push(computed.kpiNote);
    }
  }
  for (const pm of computed.peerMessagesVerbatim) {
    if (typeof pm === 'string' && pm.trim().length > 0) {
      combinedMessages.push(pm);
    }
  }
  const shuffledMessages = shuffleSecure(combinedMessages);

  return {
    memberId: computed.member.id,
    codeHash: computed.member.codeHash,
    periodId: period.id,
    periodName: period.name,
    name: computed.member.name,
    role: computed.member.role,
    department: computed.member.department,
    division: computed.member.division,
    hasEmail,
    status: 'published',
    version: (existing?.version ?? 0) + 1,
    kpiScore: computed.kpiScore,
    kpiMonthly: cleanKpiMonthlySnapshot(computed.kpiMonthly),
    hasKpiDetails: Boolean(hasKpiDetails),
    attendanceRaw: computed.attendanceRaw,
    activenessRaw: computed.activenessRaw,
    attendanceComponent: computed.attendanceComponent,
    attendanceMode: computed.attendanceMode,
    attendanceDetail: computed.attendanceDetail,
    memberCategory: computed.memberCategory,
    memberEventNames: computed.memberEventNames,
    peerRawMean: computed.peerRawMean,
    peerOverrideScore: computed.peerOverrideScore,
    peerOverridden: computed.peerOverridden,
    peerScore: computed.peerScore,
    peerRaterCount: computed.peerRaterCount,
    peerExpectedCount: computed.peerExpectedCount,
    peerItemAverages: computed.peerItemAverages,
    configuredWeights: computed.configuredWeights,
    normalizedWeights: computed.normalizedWeights,
    useEqualWeights: computed.useEqualWeights,
    missingComponentMode: computed.missingComponentMode ?? 'divide_filled',
    incompleteData: computed.incompleteData,
    missingComponents: computed.missingComponents,
    formulaText: computed.formulaText,
    finalScore: computed.finalScore,
    grade: computed.grade,
    gradeThresholds: config.gradeThresholds.map((t) => ({ ...t })),
    belowThresholdLabel: config.belowThresholdLabel,
    superiorNote: '',
    peerMessages: shuffledMessages,
    driveLinks: {
      kpiUrl: computed.resolvedDriveLinks.kpiUrl ?? '',
      attendanceUrl: computed.resolvedDriveLinks.attendanceUrl ?? '',
    },
    attachments: computed.resolvedAttachments.map((a) => ({
      id: a.id,
      title: a.title ?? '',
      url: a.url ?? '',
      description: a.description ?? '',
      scope: a.scope ?? 'general',
    })),
    logoDataUrl: branding.logoDataUrl || '',
    logoConfig: resolveLogoDisplayConfig(branding),
    organizationName: branding.organizationName || 'Indonesian Future Leaders',
    publishedBy: publishedBy || '',
  };
}

// ============================================================
// CSV PARSING & VALIDATION (KPI & KEHADIRAN/KEAKTIFAN)
// ============================================================

function parseNumericScore(raw: string): { value: number | null; error?: string } {
  const clean = raw.trim().replace(',', '.');
  if (!clean) return { value: null };
  const num = Number(clean);
  if (Number.isNaN(num)) {
    return { value: null, error: `"${raw}" bukan angka valid.` };
  }
  if (num < 0 || num > 100) {
    return { value: null, error: `Nilai ${num} di luar rentang 0–100.` };
  }
  return { value: truncate2(num) };
}

export function parseAndValidateKpiCsv(
  rawText: string,
  members: AdminMember[],
  periodName = ''
): { headerError?: string; rows: ParsedKpiCsvRow[]; errorCount: number; warningCount: number } {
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

  // Detect any optional year-month or legacy monthly KPI columns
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

  if (idxKode === -1 || idxNama === -1 || (idxNilai === -1 && monthCols.length === 0)) {
    return {
      headerError:
        'Header CSV tidak sesuai. Pastikan memuat kolom: kode, nama, kolom bulan (mis. kpi_okt_2026) dan/atau rata_rata_kpi (atau nilai_kpi), serta catatan_atasan.',
      rows: [],
      errorCount: 1,
      warningCount: 0,
    };
  }

  const byCode = new Map(members.map((m) => [normalizeCodeString(m.code), m]));
  const seenCodes = new Set<string>();
  const parsed: ParsedKpiCsvRow[] = [];
  let errorCount = 0;
  let warningCount = 0;

  rows.forEach((cols, i) => {
    const kode = normalizeCodeString(cols[idxKode] ?? '');
    const nama = (cols[idxNama] ?? '').trim();
    const nilaiRaw = idxNilai !== -1 ? (cols[idxNilai] ?? '').trim() : '';
    const catatan = idxCatatan !== -1 ? (cols[idxCatatan] ?? '') : '';

    const errors: string[] = [];
    const warnings: string[] = [];

    if (!kode) {
      errors.push('Kode kosong.');
    } else if (seenCodes.has(kode)) {
      errors.push(`Baris ganda untuk kode "${kode}".`);
    } else {
      seenCodes.add(kode);
    }

    const matched = byCode.get(kode);
    if (kode && !matched) {
      errors.push(`Kode "${kode}" tidak dikenal di daftar anggota.`);
    } else if (matched && nama && matched.name.trim().toLowerCase() !== nama.toLowerCase()) {
      errors.push(`Nama tidak cocok (di sistem: "${matched.name}").`);
    }

    let monthlyValues: Record<string, number | null> = {};
    const filledMonthLabels: string[] = [];
    let finalScore: number | null = null;
    let displayRaw = nilaiRaw;

    if (monthCols.length > 0) {
      for (const mc of monthCols) {
        const cellRaw = (cols[mc.idx] ?? '').trim();
        if (!cellRaw) continue;
        const mRes = parseNumericScore(cellRaw);
        if (mRes.error) {
          errors.push(`KPI ${mc.short}: ${mRes.error}`);
        } else if (mRes.value !== null) {
          monthlyValues[mc.key] = mRes.value;
          filledMonthLabels.push(mc.short);
        }
      }
      const avgRes = computeKpiMonthlyAverage(monthlyValues);
      if (avgRes.count > 0) {
        finalScore = avgRes.average;
        displayRaw = avgRes.average !== null ? formatRaportScore(avgRes.average) : '';
        if (nilaiRaw) {
          const directRes = parseNumericScore(nilaiRaw);
          if (
            !directRes.error &&
            directRes.value !== null &&
            finalScore !== null &&
            Math.abs(directRes.value - finalScore) > 0.05
          ) {
            warnings.push(
              `Rata-rata bulan (${formatRaportScore(finalScore)}) berbeda dari kolom rata_rata_kpi (${formatRaportScore(directRes.value)}); nilai dihitung dari rincian bulan.`
            );
          }
        }
      } else if (nilaiRaw) {
        monthlyValues = {};
        const directRes = parseNumericScore(nilaiRaw);
        if (directRes.error) {
          errors.push(`Rata-rata KPI: ${directRes.error}`);
        } else {
          finalScore = directRes.value;
          displayRaw = directRes.value !== null ? formatRaportScore(directRes.value) : '';
        }
      } else {
        warnings.push('Belum ada nilai KPI bulanan maupun rata-rata (akan ditandai belum lengkap).');
      }
    } else {
      const scoreRes = parseNumericScore(nilaiRaw);
      if (scoreRes.error) {
        errors.push(`KPI: ${scoreRes.error}`);
      } else if (scoreRes.value === null) {
        warnings.push('Nilai KPI kosong (akan ditandai belum lengkap).');
      } else {
        finalScore = scoreRes.value;
        displayRaw = formatRaportScore(scoreRes.value);
      }
    }

    if (errors.length > 0) errorCount++;
    if (warnings.length > 0) warningCount++;

    parsed.push({
      rowIndex: i + 2,
      kode,
      nama,
      nilai_kpi: displayRaw,
      catatan_atasan: catatan,
      parsedScore: finalScore,
      monthlyValues,
      filledMonthLabels,
      matchedMemberId: matched?.id,
      errors,
      warnings,
    });
  });

  return { rows: parsed, errorCount, warningCount };
}

export function parseAndValidateAttendanceCsv(
  rawText: string,
  members: AdminMember[]
): { headerError?: string; rows: ParsedAttendanceCsvRow[]; errorCount: number; warningCount: number } {
  const { headers, rows } = parseCsvMatrix(rawText);
  const idxKode = headers.indexOf('kode');
  const idxNama = headers.indexOf('nama');
  const idxKehadiran = headers.indexOf('nilai_kehadiran');
  const idxKeaktifan = headers.indexOf('nilai_keaktifan');

  if (idxKode === -1 || idxNama === -1 || idxKehadiran === -1 || idxKeaktifan === -1) {
    return {
      headerError:
        'Header CSV tidak sesuai. Pastikan memuat kolom: kode, nama, nilai_kehadiran, nilai_keaktifan.',
      rows: [],
      errorCount: 1,
      warningCount: 0,
    };
  }

  const byCode = new Map(members.map((m) => [normalizeCodeString(m.code), m]));
  const seenCodes = new Set<string>();
  const parsed: ParsedAttendanceCsvRow[] = [];
  let errorCount = 0;
  let warningCount = 0;

  rows.forEach((cols, i) => {
    const kode = normalizeCodeString(cols[idxKode] ?? '');
    const nama = (cols[idxNama] ?? '').trim();
    const kehadiranRaw = (cols[idxKehadiran] ?? '').trim();
    const keaktifanRaw = (cols[idxKeaktifan] ?? '').trim();

    const errors: string[] = [];
    const warnings: string[] = [];

    if (!kode) {
      errors.push('Kode kosong.');
    } else if (seenCodes.has(kode)) {
      errors.push(`Baris ganda untuk kode "${kode}".`);
    } else {
      seenCodes.add(kode);
    }

    const matched = byCode.get(kode);
    if (kode && !matched) {
      errors.push(`Kode "${kode}" tidak dikenal di daftar anggota.`);
    } else if (matched && nama && matched.name.trim().toLowerCase() !== nama.toLowerCase()) {
      errors.push(`Nama tidak cocok (di sistem: "${matched.name}").`);
    }

    const attRes = parseNumericScore(kehadiranRaw);
    if (attRes.error) errors.push(`Kehadiran: ${attRes.error}`);
    const actRes = parseNumericScore(keaktifanRaw);
    if (actRes.error) errors.push(`Keaktifan: ${actRes.error}`);

    if (!attRes.error && !actRes.error && attRes.value === null && actRes.value === null) {
      warnings.push('Kedua nilai kosong (akan ditandai belum lengkap).');
    } else if (attRes.value === null || actRes.value === null) {
      warnings.push('Salah satu nilai kosong; komponen dihitung dari nilai yang tersedia.');
    }

    if (errors.length > 0) errorCount++;
    if (warnings.length > 0) warningCount++;

    parsed.push({
      rowIndex: i + 2,
      kode,
      nama,
      nilai_kehadiran: kehadiranRaw,
      nilai_keaktifan: keaktifanRaw,
      parsedAttendance: attRes.value,
      parsedActiveness: actRes.value,
      matchedMemberId: matched?.id,
      errors,
      warnings,
    });
  });

  return { rows: parsed, errorCount, warningCount };
}

/** Compress uploaded image file to small PNG/WebP data URL suitable for Firestore (< 220KB) and PDF rendering. */
export async function compressLogoFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (PNG, JPG, atau WebP).');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Format gambar tidak didukung.'));
    el.src = dataUrl;
  });

  const maxDim = 320;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const compressed = canvas.toDataURL('image/png');
  if (compressed.length > 260000) {
    throw new Error('Ukuran logo setelah dikompresi terlalu besar. Gunakan gambar logo yang lebih sederhana.');
  }
  return compressed;
}
