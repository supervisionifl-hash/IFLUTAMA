import {
  Circle,
  Document,
  Font,
  G,
  Image,
  Link,
  Page,
  Path,
  pdf,
  Rect,
  StyleSheet,
  Svg,
  Text,
  View,
} from '@react-pdf/renderer';
import type { AppearancePdfOptions } from './appearanceService';
import {
  formatMeetingDateShort,
  getAttendanceSectionTitle,
  getMeetingEffectiveLabel,
  MEMBER_CATEGORY_LABELS,
} from './attendanceUtils';
import { DEFAULT_COPY_MAP } from './copyDefaults';
import { formatStatusHadirId } from './kpiDetailUtils';
import { getAllPdfBackdrops, type PdfBackdropVariant } from './pdfBackdrop';
import {
  buildCompetenceMatrix,
  buildKpiFlatAttendanceRows,
  buildKpiFlatItemRows,
  buildKpiRecapRows,
  chunkColumns,
  classifyPeerScoreTags,
  formatBelowThresholdText,
  formatFormulaNumbersMax2,
  formatMax2TruncId,
  formatThresholdMinText,
  prepareVisibleAttendance,
  truncate2NumVal,
  type CompetenceMatrixRow,
  type KpiFlatAttendanceRow,
  type KpiFlatItemRow,
  type KpiRecapRow,
} from './raportPdfHelpers';
import {
  formatWeightPct,
  getSnapshotAttachments,
  sanitizePdfFilename,
} from './raportUtils';
import { getSortedKpiMonthlyEntries } from './termRaport';
import type { KpiMemberDetails, PeerItemAverage, PublishedRaport } from './types';

// Reference editorial palette (preserved)
const PAGE_BG = '#F2F2F2';
const INK = '#1E1E1E';
const INK_SOFT = '#3D3D3D';
const INK_MUTED = '#595959';
const NAVY = '#063A5E';
const NAVY_TINT = '#DCE6EE';
const PURPLE = '#BD5FC0';
const PURPLE_DARK = '#8C358F';
const PURPLE_TINT = '#F4E6F5';
const RULE = '#C8CCD0';
const RULE_LIGHT = '#D8DCE0';
const WHITE_TRANSLUCENT = 'rgba(255, 255, 255, 0.80)';
const AMBER_BG = '#FFF8E6';
const AMBER_BORDER = '#E5C46D';
const AMBER_INK = '#744A00';

const A4_W = 595.28;
const A4_H = 841.89;
const PAD_X = 44;
const USABLE_H = 695; // conservative usable body height per A4 page (pt)

function getLocalFontUrl(filename: string): string {
  const base =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  return `${base}/fonts/${filename}`;
}

let fontsInitialized = false;
let activeFontFamily = 'Helvetica';

async function canLoadFontUrl(url: string): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(url, { method: 'HEAD', signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

export async function ensurePdfFonts(): Promise<string> {
  if (fontsInitialized) return activeFontFamily;
  fontsInitialized = true;

  const regUrl = getLocalFontUrl('RedHatDisplay-Regular.ttf');
  const medUrl = getLocalFontUrl('RedHatDisplay-Medium.ttf');
  const boldUrl = getLocalFontUrl('RedHatDisplay-Bold.ttf');

  const [hasReg, hasMed, hasBold] = await Promise.all([
    canLoadFontUrl(regUrl),
    canLoadFontUrl(medUrl),
    canLoadFontUrl(boldUrl),
  ]);

  if (hasReg && hasBold) {
    try {
      const fonts: Array<{ src: string; fontWeight: number | 'normal' | 'bold' }> = [
        { src: regUrl, fontWeight: 400 },
        { src: boldUrl, fontWeight: 700 },
      ];
      if (hasMed) {
        fonts.push({ src: medUrl, fontWeight: 500 });
      }
      Font.register({
        family: 'RedHatDisplayIFL',
        fonts,
      });
      activeFontFamily = 'RedHatDisplayIFL';
    } catch {
      activeFontFamily = 'Helvetica';
    }
  } else {
    activeFontFamily = 'Helvetica';
  }

  Font.registerHyphenationCallback((word) => [word]);
  return activeFontFamily;
}

export interface TocPages {
  ringkasan: number;
  kpi: number;
  kehadiran: number;
  sejawat: number;
  pesan: number;
  lampiran: number;
  penutup: number;
}

export interface RaportDocumentProps {
  snapshot: PublishedRaport;
  fontFamily: string;
  tocPages: TocPages;
  backdrops: Partial<Record<PdfBackdropVariant, string>>;
  pdfCopy?: Record<string, string>;
  kpiDetails?: KpiMemberDetails | null;
  onTrackPage?: (section: keyof TocPages, pageNumber: number) => void;
}

function extractYear(periodName: string, publishedAt?: { toDate?: () => Date }): string {
  const m = String(periodName ?? '').match(/\b(\d{4}(?:\/\d{4})?)\b/);
  if (m) return m[1];
  try {
    const dt = publishedAt?.toDate ? publishedAt.toDate() : new Date();
    if (dt && !Number.isNaN(dt.getTime())) return String(dt.getFullYear());
  } catch {
    // Fallback below
  }
  return String(new Date().getFullYear());
}

function formatPeriodLabel(periodName: string): string {
  const clean = String(periodName ?? '').trim();
  if (!clean) return 'Periode —';
  return /^(periode|term|masa\s+jabatan)\b/i.test(clean) ? clean : `Periode ${clean}`;
}

function formatDateId(publishedAt?: { toDate?: () => Date }): string {
  try {
    const dt = publishedAt?.toDate ? publishedAt.toDate() : new Date();
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(dt);
  } catch {
    return new Date().toLocaleDateString('id-ID');
  }
}

function estimateLines(text: string, charsPerLine: number): number {
  const raw = String(text ?? '');
  if (!raw) return 1;
  return raw
    .split(/\r?\n/)
    .reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / Math.max(8, charsPerLine))), 0);
}

function estimateKpiItemsHeight(rows: KpiFlatItemRow[]): number {
  if (rows.length === 0) return 0;
  let h = 44; // heading + table header
  for (const r of rows) {
    const maxL = Math.max(
      estimateLines(r.item, 18),
      estimateLines(r.uraian, 32),
      estimateLines(r.goals, 16),
      estimateLines(r.achieved, 16)
    );
    h += maxL * 10.5 + 9;
  }
  return h;
}

function estimateCompetenceMatrixHeight(rows: CompetenceMatrixRow[], monthCount: number): number {
  if (rows.length === 0) return 0;
  const chunks = Math.max(1, Math.ceil(monthCount / 4));
  let h = 0;
  for (let c = 0; c < chunks; c += 1) {
    h += 50; // heading + table header
    for (const r of rows) {
      const maxL = Math.max(
        estimateLines(r.aspek, 14),
        estimateLines(r.indikator, 22),
        estimateLines(r.target, 12),
        2
      );
      h += maxL * 10.5 + 9;
    }
  }
  return h;
}

function estimateKpiAttHeight(rows: KpiFlatAttendanceRow[]): number {
  if (rows.length === 0) return 0;
  let h = 54; // heading + note + table header
  for (const r of rows) {
    h += estimateLines(r.item, 56) * 10.5 + 8;
  }
  return h;
}

function createStyles(fontFamily: string) {
  return StyleSheet.create({
    page: {
      position: 'relative',
      backgroundColor: PAGE_BG,
      fontFamily,
      color: INK,
      paddingTop: 38,
      paddingBottom: 46,
      paddingHorizontal: PAD_X,
    },
    bgImage: {
      position: 'absolute',
      top: 0,
      left: 0,
      width: A4_W,
      height: A4_H,
    },
    brandBar: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 14,
    },
    brandName: {
      fontSize: 10.5,
      fontWeight: 500,
      color: INK,
      letterSpacing: 0.1,
    },
    footer: {
      position: 'absolute',
      left: PAD_X,
      right: PAD_X,
      bottom: 18,
      borderTopWidth: 0.6,
      borderTopColor: 'rgba(30,30,30,0.16)',
      paddingTop: 5,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    footerText: {
      fontSize: 8.5,
      color: INK_MUTED,
    },
    footerPage: {
      fontSize: 9,
      fontWeight: 700,
      color: INK,
    },
    pageTitle: {
      fontSize: 24,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.12,
      marginBottom: 6,
    },
    pageLead: {
      fontSize: 9.8,
      color: INK_SOFT,
      lineHeight: 1.4,
      marginBottom: 11,
    },
    sectionBulletRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 7,
    },
    bulletDotNavy: {
      width: 6.5,
      height: 6.5,
      borderRadius: 99,
      backgroundColor: NAVY,
    },
    bulletDotPurple: {
      width: 6.5,
      height: 6.5,
      borderRadius: 99,
      backgroundColor: PURPLE,
    },
    sectionBulletText: {
      fontSize: 11,
      fontWeight: 700,
      color: INK,
    },
    // ===== COVER =====
    coverWrap: {
      flex: 1,
      justifyContent: 'space-between',
    },
    coverHero: {
      marginTop: 42,
    },
    coverTitleTop: {
      fontSize: 58,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.0,
      letterSpacing: -1.1,
    },
    coverYearRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 18,
      marginTop: 6,
      marginBottom: 22,
    },
    coverYear: {
      fontSize: 58,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.0,
      letterSpacing: -1.1,
    },
    coverSideText: {
      flex: 1,
      fontSize: 10.5,
      color: INK_SOFT,
      lineHeight: 1.45,
      maxWidth: 235,
      paddingTop: 6,
    },
    coverRule: {
      width: 86,
      height: 5,
      backgroundColor: INK,
      marginBottom: 12,
    },
    coverBottomCols: {
      flexDirection: 'row',
      gap: 32,
      paddingBottom: 12,
    },
    coverCol: {
      maxWidth: 240,
    },
    coverMetaLabel: {
      fontSize: 9.2,
      color: INK_SOFT,
      marginBottom: 3,
    },
    coverMetaValue: {
      fontSize: 13,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.25,
    },
    coverMetaSub: {
      fontSize: 9.2,
      color: INK_SOFT,
      marginTop: 2,
      lineHeight: 1.35,
    },
    // ===== DAFTAR ISI (clean, no repetitive subtitles, no Kerahasiaan box) =====
    tocTitle: {
      fontSize: 28,
      fontWeight: 700,
      color: INK,
      marginBottom: 18,
    },
    tocRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 14,
      borderBottomWidth: 0.75,
      borderBottomColor: RULE,
      gap: 12,
    },
    tocLabel: {
      fontSize: 12.5,
      fontWeight: 700,
      color: INK,
    },
    tocPageNum: {
      fontSize: 12.5,
      fontWeight: 700,
      color: NAVY,
      minWidth: 28,
      textAlign: 'right',
    },
    // ===== RINGKASAN (merged Profil + Ringkasan Kinerja) =====
    summaryHeroCard: {
      paddingBottom: 12,
      marginBottom: 12,
      borderBottomWidth: 0.75,
      borderBottomColor: RULE,
    },
    profileRule: {
      width: 48,
      height: 3.5,
      backgroundColor: NAVY,
      marginTop: 2,
      marginBottom: 9,
    },
    profileMemberName: {
      fontSize: 26,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.12,
      letterSpacing: -0.4,
      marginBottom: 3,
    },
    profileMemberRole: {
      fontSize: 10.5,
      fontWeight: 500,
      color: NAVY,
      lineHeight: 1.35,
      marginBottom: 5,
    },
    profileGreeting: {
      fontSize: 9.6,
      color: INK_SOFT,
      lineHeight: 1.4,
      marginBottom: 10,
    },
    profileMetaRow: {
      flexDirection: 'row',
      backgroundColor: WHITE_TRANSLUCENT,
      borderRadius: 6,
      borderWidth: 0.6,
      borderColor: RULE_LIGHT,
      paddingVertical: 8,
      paddingHorizontal: 11,
      gap: 12,
    },
    profileMetaItem: {
      flex: 1,
    },
    metaLabel: {
      fontSize: 7.8,
      color: INK_MUTED,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 2,
    },
    metaValue: {
      fontSize: 9.5,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.28,
    },
    warnBox: {
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 5,
      backgroundColor: AMBER_BG,
      borderWidth: 0.75,
      borderColor: AMBER_BORDER,
      marginBottom: 12,
    },
    warnText: {
      fontSize: 8.8,
      color: AMBER_INK,
      lineHeight: 1.38,
    },
    scoreBanner: {
      flexDirection: 'row',
      gap: 14,
      marginBottom: 14,
    },
    scoreBoxNavy: {
      flex: 1,
      backgroundColor: NAVY,
      borderRadius: 7,
      paddingVertical: 13,
      paddingHorizontal: 15,
    },
    scoreBoxLight: {
      flex: 1,
      backgroundColor: WHITE_TRANSLUCENT,
      borderRadius: 7,
      borderWidth: 0.8,
      borderColor: RULE,
      paddingVertical: 13,
      paddingHorizontal: 15,
    },
    scoreBoxLabelLight: {
      fontSize: 8.2,
      color: '#DCE6EE',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginBottom: 4,
    },
    scoreBoxValWhite: {
      fontSize: 34,
      fontWeight: 700,
      color: '#FFFFFF',
      lineHeight: 1.04,
      marginBottom: 3,
    },
    scoreBoxSubLight: {
      fontSize: 8.5,
      color: '#DCE6EE',
    },
    scoreBoxLabelDark: {
      fontSize: 8.2,
      color: INK_MUTED,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginBottom: 4,
    },
    scoreBoxValNavy: {
      fontSize: 28,
      fontWeight: 700,
      color: NAVY,
      lineHeight: 1.12,
      marginBottom: 3,
    },
    scoreBoxSubDark: {
      fontSize: 8.5,
      color: INK_SOFT,
    },
    compRow: {
      marginBottom: 13,
    },
    compHeadRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
      gap: 10,
    },
    compLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flex: 1,
    },
    circleIconPurple: {
      width: 28,
      height: 28,
      borderRadius: 999,
      backgroundColor: PURPLE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    circleIconNavy: {
      width: 28,
      height: 28,
      borderRadius: 999,
      backgroundColor: NAVY,
      alignItems: 'center',
      justifyContent: 'center',
    },
    compTitle: {
      fontSize: 11.2,
      fontWeight: 700,
      color: INK,
    },
    compSubWeight: {
      fontSize: 8.4,
      color: INK_MUTED,
      marginTop: 1,
    },
    compScoreBig: {
      fontSize: 18,
      fontWeight: 700,
      color: INK,
    },
    pillBarTrack: {
      width: '100%',
      height: 10,
      borderRadius: 999,
      backgroundColor: NAVY,
      overflow: 'hidden',
      marginBottom: 4,
    },
    pillBarFill: {
      height: 10,
      borderRadius: 999,
      backgroundColor: PURPLE,
    },
    compExplain: {
      fontSize: 8.9,
      color: INK_SOFT,
      lineHeight: 1.38,
    },
    twoColInfoRow: {
      flexDirection: 'row',
      gap: 14,
      marginTop: 8,
      paddingTop: 12,
      borderTopWidth: 0.75,
      borderTopColor: RULE,
    },
    infoColLeft: {
      flex: 1.06,
    },
    infoColRight: {
      flex: 0.94,
    },
    formulaBox: {
      backgroundColor: WHITE_TRANSLUCENT,
      borderLeftWidth: 3.5,
      borderLeftColor: NAVY,
      paddingVertical: 10,
      paddingHorizontal: 11,
      borderRadius: 4,
    },
    formulaLabel: {
      fontSize: 8.5,
      fontWeight: 700,
      color: NAVY,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 4,
    },
    formulaText: {
      fontSize: 9.8,
      color: INK,
      lineHeight: 1.42,
    },
    thresholdTable: {
      borderRadius: 4,
      borderWidth: 0.6,
      borderColor: RULE,
      backgroundColor: WHITE_TRANSLUCENT,
      overflow: 'hidden',
    },
    thresholdRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 4.5,
      paddingHorizontal: 9,
      borderBottomWidth: 0.5,
      borderBottomColor: RULE_LIGHT,
    },
    thresholdRowLast: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 4.5,
      paddingHorizontal: 9,
    },
    thresholdGrade: {
      fontSize: 9,
      fontWeight: 700,
      color: NAVY,
    },
    thresholdRange: {
      fontSize: 8.8,
      color: INK_SOFT,
    },
    // ===== SHARED COMPACT TABLES (KPI & KEHADIRAN) =====
    subHeadingRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      borderBottomWidth: 1.1,
      borderBottomColor: NAVY,
      paddingBottom: 3,
      marginTop: 11,
      marginBottom: 4,
    },
    subHeadingText: {
      fontSize: 10.5,
      fontWeight: 700,
      color: NAVY,
    },
    subHeadingNote: {
      fontSize: 8,
      color: INK_MUTED,
    },
    tableHeader: {
      flexDirection: 'row',
      backgroundColor: NAVY,
      paddingVertical: 5.5,
      paddingHorizontal: 6,
      borderRadius: 3,
      marginBottom: 1,
    },
    th: {
      fontSize: 7.9,
      fontWeight: 700,
      color: '#FFFFFF',
      lineHeight: 1.25,
    },
    tr: {
      flexDirection: 'row',
      paddingVertical: 4.5,
      paddingHorizontal: 6,
      borderBottomWidth: 0.5,
      borderBottomColor: RULE_LIGHT,
      backgroundColor: 'rgba(255, 255, 255, 0.78)',
    },
    trAlt: {
      flexDirection: 'row',
      paddingVertical: 4.5,
      paddingHorizontal: 6,
      borderBottomWidth: 0.5,
      borderBottomColor: RULE_LIGHT,
      backgroundColor: 'rgba(255, 255, 255, 0.52)',
    },
    trTotal: {
      flexDirection: 'row',
      paddingVertical: 5.5,
      paddingHorizontal: 6,
      borderTopWidth: 0.8,
      borderTopColor: NAVY,
      borderBottomWidth: 0.9,
      borderBottomColor: NAVY,
      backgroundColor: PURPLE_TINT,
    },
    td: {
      fontSize: 7.9,
      color: INK,
      lineHeight: 1.32,
    },
    tdMuted: {
      fontSize: 7.6,
      color: INK_MUTED,
      lineHeight: 1.28,
    },
    tdBold: {
      fontSize: 8,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.3,
    },
    // KPI recap cols
    rkColMonth: { width: '21%', paddingRight: 4 },
    rkColNum: { width: '15.8%', textAlign: 'right', paddingLeft: 3 },
    // KPI flat item cols
    kiColMonth: { width: '10%', paddingRight: 4 },
    kiColItem: { width: '20%', paddingRight: 5 },
    kiColAction: { width: '32%', paddingRight: 5 },
    kiColGoals: { width: '15%', paddingRight: 5 },
    kiColAchieved: { width: '15%', paddingRight: 4 },
    kiColSkor: { width: '8%', textAlign: 'right' },
    // KPI dept/div attendance flat cols
    kaColMonth: { width: '16%', paddingRight: 5 },
    kaColActivity: { width: '64%', paddingRight: 5 },
    kaColStatus: { width: '20%', textAlign: 'right' },
    // ===== KEHADIRAN & KEAKTIFAN =====
    attMetaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 16,
      marginBottom: 10,
      paddingBottom: 7,
      borderBottomWidth: 0.75,
      borderBottomColor: RULE,
    },
    attMetaItem: {
      minWidth: 120,
    },
    attGroupHeader: {
      backgroundColor: NAVY_TINT,
      paddingVertical: 4.5,
      paddingHorizontal: 7,
      marginTop: 8,
      borderLeftWidth: 3,
      borderLeftColor: NAVY,
    },
    attGroupTitle: {
      fontSize: 9.2,
      fontWeight: 700,
      color: NAVY,
    },
    attSummaryCard: {
      marginTop: 12,
      padding: 11,
      borderRadius: 6,
      backgroundColor: WHITE_TRANSLUCENT,
      borderLeftWidth: 3.5,
      borderLeftColor: NAVY,
      gap: 3.5,
    },
    attSummaryLine: {
      fontSize: 9,
      color: INK,
      lineHeight: 1.38,
    },
    attLegendText: {
      marginTop: 4,
      paddingTop: 4,
      borderTopWidth: 0.5,
      borderTopColor: RULE_LIGHT,
      fontSize: 8.1,
      color: INK_MUTED,
      lineHeight: 1.35,
    },
    // ===== PENILAIAN SEJAWAT (1 single page, no duplicate Poin Terkuat) =====
    legendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      marginBottom: 9,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    legendDotPurple: {
      width: 7.5,
      height: 7.5,
      borderRadius: 99,
      backgroundColor: PURPLE,
    },
    legendDotNavy: {
      width: 7.5,
      height: 7.5,
      borderRadius: 99,
      backgroundColor: NAVY,
    },
    legendText: {
      fontSize: 8.8,
      color: INK_SOFT,
      fontWeight: 500,
    },
    peerListWrap: {
      backgroundColor: WHITE_TRANSLUCENT,
      borderRadius: 6,
      borderWidth: 0.6,
      borderColor: RULE,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    peerRow: {
      paddingVertical: 6.5,
      borderBottomWidth: 0.5,
      borderBottomColor: RULE_LIGHT,
    },
    peerRowDense: {
      paddingVertical: 4.5,
      borderBottomWidth: 0.5,
      borderBottomColor: RULE_LIGHT,
    },
    peerRowLast: {
      paddingVertical: 6.5,
    },
    peerTopLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 3,
    },
    peerQuestion: {
      flex: 1,
      fontSize: 9.2,
      color: INK,
      lineHeight: 1.28,
    },
    peerQuestionDense: {
      flex: 1,
      fontSize: 8.2,
      color: INK,
      lineHeight: 1.24,
    },
    peerRightMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    peerTagHigh: {
      backgroundColor: PURPLE_TINT,
      borderRadius: 999,
      paddingVertical: 1.5,
      paddingHorizontal: 6,
      fontSize: 7.2,
      fontWeight: 700,
      color: PURPLE_DARK,
    },
    peerTagLow: {
      backgroundColor: NAVY_TINT,
      borderRadius: 999,
      paddingVertical: 1.5,
      paddingHorizontal: 6,
      fontSize: 7.2,
      fontWeight: 700,
      color: NAVY,
    },
    peerScoreText: {
      fontSize: 9.2,
      fontWeight: 700,
      color: NAVY,
      minWidth: 44,
      textAlign: 'right',
    },
    peerTrack: {
      width: '100%',
      height: 6.5,
      borderRadius: 999,
      backgroundColor: '#E5EAF0',
      overflow: 'hidden',
    },
    peerFillHigh: {
      height: 6.5,
      borderRadius: 999,
      backgroundColor: PURPLE,
    },
    peerFillLow: {
      height: 6.5,
      borderRadius: 999,
      backgroundColor: NAVY,
    },
    peerFillNeutral: {
      height: 6.5,
      borderRadius: 999,
      backgroundColor: '#6C849A',
    },
    // ===== PESAN UNTUK ANDA =====
    msgItem: {
      borderBottomWidth: 0.6,
      borderBottomColor: RULE_LIGHT,
      paddingBottom: 11,
      marginBottom: 12,
    },
    msgBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      marginBottom: 5,
    },
    msgCirclePurple: {
      width: 22,
      height: 22,
      borderRadius: 999,
      backgroundColor: PURPLE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    msgCircleNavy: {
      width: 22,
      height: 22,
      borderRadius: 999,
      backgroundColor: NAVY,
      alignItems: 'center',
      justifyContent: 'center',
    },
    msgCircleNum: {
      fontSize: 8.5,
      fontWeight: 700,
      color: '#FFFFFF',
    },
    msgBody: {
      fontSize: 10.2,
      color: INK,
      lineHeight: 1.48,
    },
    emptyBlock: {
      paddingVertical: 14,
      paddingHorizontal: 14,
      backgroundColor: WHITE_TRANSLUCENT,
      borderRadius: 6,
      borderWidth: 0.6,
      borderColor: RULE_LIGHT,
    },
    emptyText: {
      fontSize: 9.8,
      color: INK_MUTED,
      lineHeight: 1.44,
    },
    // ===== LAMPIRAN =====
    linkRow: {
      paddingVertical: 10,
      borderBottomWidth: 0.75,
      borderBottomColor: RULE,
    },
    linkHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: 8,
      marginBottom: 3,
    },
    linkTitle: {
      fontSize: 11,
      fontWeight: 700,
      color: INK,
      flex: 1,
    },
    linkScope: {
      fontSize: 8.2,
      fontWeight: 700,
      color: NAVY,
      textTransform: 'uppercase',
    },
    linkDesc: {
      fontSize: 9.8,
      color: INK_SOFT,
      marginBottom: 2,
      lineHeight: 1.4,
    },
    linkUrl: {
      fontSize: 8.8,
      color: PURPLE_DARK,
      textDecoration: 'underline',
    },
    noteBand: {
      marginTop: 18,
      backgroundColor: NAVY,
      borderRadius: 6,
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    noteBandText: {
      fontSize: 9.8,
      color: '#FFFFFF',
      lineHeight: 1.42,
    },
    // ===== PENUTUP =====
    closingWrap: {
      flex: 1,
      justifyContent: 'flex-end',
      paddingBottom: 24,
    },
    closingTitle: {
      fontSize: 52,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.02,
      letterSpacing: -0.9,
      marginBottom: 12,
    },
    closingDesc: {
      fontSize: 11,
      color: INK_SOFT,
      lineHeight: 1.48,
      maxWidth: 410,
      marginBottom: 24,
    },
    closingHeading: {
      fontSize: 14,
      fontWeight: 700,
      color: INK,
      marginBottom: 12,
    },
    contactGrid: {
      flexDirection: 'row',
      gap: 20,
      alignItems: 'flex-start',
    },
    contactItem: {
      flex: 1,
    },
    contactIconCircle: {
      width: 24,
      height: 24,
      borderRadius: 999,
      backgroundColor: INK,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 6,
    },
    contactLabel: {
      fontSize: 9.5,
      fontWeight: 700,
      color: INK,
      marginBottom: 2,
    },
    contactValue: {
      fontSize: 9,
      color: INK_SOFT,
      lineHeight: 1.38,
    },
  });
}

function TargetIconWhite() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={8} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Circle cx={12} cy={12} r={4} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Circle cx={12} cy={12} r={1.6} fill="#FFFFFF" />
    </Svg>
  );
}

function CalendarIconWhite() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24">
      <Rect x={4} y={6} width={16} height={14} rx={2.5} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Path d="M4 10H20M8 4V7M16 4V7" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

function UsersIconWhite() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24">
      <Circle cx={9} cy={9} r={3.1} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Path d="M3.5 19C3.5 16.3 6 14.2 9 14.2C12 14.2 14.5 16.3 14.5 19" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" fill="none" />
      <Circle cx={16.5} cy={10} r={2.3} stroke="#FFFFFF" strokeWidth={1.8} fill="none" />
      <Path d="M16.5 14.6C18.8 14.6 20.5 16.1 20.5 18.6" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

function MailIconWhite() {
  return (
    <Svg width={11} height={11} viewBox="0 0 24 24">
      <Rect x={3} y={6} width={18} height={12} rx={2} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Path d="M3.5 7L12 13L20.5 7" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

function BuildingIconWhite() {
  return (
    <Svg width={11} height={11} viewBox="0 0 24 24">
      <Path d="M5 20V5L13 3V20M13 9H19V20M3 20H21" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

function CalendarMiniWhite() {
  return (
    <Svg width={11} height={11} viewBox="0 0 24 24">
      <Rect x={4} y={6} width={16} height={14} rx={2} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Path d="M4 10H20M8 4V7M16 4V7" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

function PageBackdrop({
  src,
  style,
}: {
  src?: string;
  style: { position: 'absolute'; top: number; left: number; width: number; height: number };
}) {
  if (!src) return null;
  return <Image src={src} style={style} fixed />;
}

function BrandHeader({
  styles,
  orgName,
}: {
  styles: ReturnType<typeof createStyles>;
  orgName: string;
}) {
  return (
    <View style={styles.brandBar} fixed>
      <Text style={styles.brandName}>{orgName}</Text>
    </View>
  );
}

function PageFooter({
  styles,
  leftText,
}: {
  styles: ReturnType<typeof createStyles>;
  leftText: string;
}) {
  return (
    <View style={styles.footer} fixed>
      <Text style={styles.footerText}>{leftText}</Text>
      <Text
        style={styles.footerPage}
        render={({ pageNumber }) => String(pageNumber).padStart(2, '0')}
      />
    </View>
  );
}

function renderKpiRecapTable(
  styles: ReturnType<typeof createStyles>,
  recapRows: KpiRecapRow[],
  kpiScorePeriod: number | null
) {
  return (
    <View wrap={false} style={{ marginBottom: 8 }}>
      <View style={styles.subHeadingRow}>
        <Text style={styles.subHeadingText}>Rekap per Bulan</Text>
        <Text style={styles.subHeadingNote}>Skala rincian: 0–10 · Nilai raport: 0–100</Text>
      </View>
      <View style={styles.tableHeader}>
        <Text style={[styles.th, styles.rkColMonth]}>Bulan</Text>
        <Text style={[styles.th, styles.rkColNum]}>KPI (50%)</Text>
        <Text style={[styles.th, styles.rkColNum]}>Kompetensi (30%)</Text>
        <Text style={[styles.th, styles.rkColNum]}>Kehadiran Dept/Div (20%)</Text>
        <Text style={[styles.th, styles.rkColNum]}>Nilai Akhir KPI (0–10)</Text>
        <Text style={[styles.th, styles.rkColNum]}>Nilai KPI (0–100)</Text>
      </View>
      {recapRows.map((row, idx) => (
        <View key={row.monthKey} style={idx % 2 === 0 ? styles.tr : styles.trAlt} wrap={false}>
          <Text style={[styles.tdBold, styles.rkColMonth]}>{row.monthLabel}</Text>
          <Text style={[styles.td, styles.rkColNum]}>{row.kpiTotal}</Text>
          <Text style={[styles.td, styles.rkColNum]}>{row.compTotal}</Text>
          <Text style={[styles.td, styles.rkColNum]}>{row.attTotal}</Text>
          <Text style={[styles.tdBold, styles.rkColNum]}>{row.grandScore}</Text>
          <Text style={[styles.tdBold, styles.rkColNum, { color: NAVY }]}>{row.monthlyScore}</Text>
        </View>
      ))}
      <View style={styles.trTotal} wrap={false}>
        <Text style={[styles.tdBold, { width: '84.2%', paddingRight: 4 }]}>
          Rata-rata Nilai KPI Periode (skala 0–100)
        </Text>
        <Text style={[styles.tdBold, styles.rkColNum, { color: NAVY }]}>
          {formatMax2TruncId(kpiScorePeriod)}
        </Text>
      </View>
    </View>
  );
}

function renderKpiItemsTable(
  styles: ReturnType<typeof createStyles>,
  rows: KpiFlatItemRow[],
  fixedHeader: boolean
) {
  if (rows.length === 0) return null;
  const headerBlock = (
    <View fixed={fixedHeader}>
      <View style={styles.subHeadingRow} minPresenceAhead={40}>
        <Text style={styles.subHeadingText}>Rincian Item KPI per Bulan</Text>
        <Text style={styles.subHeadingNote}>Skala skor: 0–10</Text>
      </View>
      <View style={styles.tableHeader}>
        <Text style={[styles.th, styles.kiColMonth]}>Bulan</Text>
        <Text style={[styles.th, styles.kiColItem]}>KPI</Text>
        <Text style={[styles.th, styles.kiColAction]}>Langkah Aksi</Text>
        <Text style={[styles.th, styles.kiColGoals]}>Target</Text>
        <Text style={[styles.th, styles.kiColAchieved]}>Capaian</Text>
        <Text style={[styles.th, styles.kiColSkor]}>Skor</Text>
      </View>
    </View>
  );
  return (
    <View style={{ marginBottom: 8 }}>
      {headerBlock}
      {rows.map((row, idx) => (
        <View
          key={`${row.monthKey}-${idx}`}
          style={idx % 2 === 0 ? styles.tr : styles.trAlt}
          wrap={false}
        >
          <Text style={[styles.tdBold, styles.kiColMonth]}>{row.monthShort}</Text>
          <Text style={[styles.td, styles.kiColItem]}>{row.item}</Text>
          <Text style={[styles.td, styles.kiColAction]}>{row.uraian}</Text>
          <Text style={[styles.td, styles.kiColGoals]}>{row.goals}</Text>
          <Text style={[styles.td, styles.kiColAchieved]}>{row.achieved}</Text>
          <Text style={[styles.tdBold, styles.kiColSkor]}>{row.skor || '—'}</Text>
        </View>
      ))}
    </View>
  );
}

function renderCompetenceMatrixSection(
  styles: ReturnType<typeof createStyles>,
  monthCols: Array<{ key: string; short: string; label: string }>,
  rows: CompetenceMatrixRow[],
  fixedHeader: boolean
) {
  if (rows.length === 0 || monthCols.length === 0) return null;
  const chunks = chunkColumns(monthCols, 4);

  return (
    <View style={{ marginBottom: 8 }}>
      {chunks.map((chunk, cIdx) => {
        const metaPct = chunk.length <= 2 ? 64 : chunk.length === 3 ? 55 : 48;
        const perMonthPct = (100 - metaPct) / chunk.length;
        const aspekW = `${(metaPct * 0.28).toFixed(2)}%`;
        const indW = `${(metaPct * 0.42).toFixed(2)}%`;
        const bobotW = `${(metaPct * 0.13).toFixed(2)}%`;
        const targetW = `${(metaPct * 0.17).toFixed(2)}%`;
        const mW = `${perMonthPct.toFixed(2)}%`;

        const chunkRows = rows.filter((r) => chunk.some((mc) => Boolean(r.byMonth[mc.key])));

        return (
          <View key={`comp-chunk-${cIdx}`} style={{ marginBottom: cIdx < chunks.length - 1 ? 8 : 0 }}>
            <View fixed={fixedHeader && chunks.length === 1}>
              <View style={styles.subHeadingRow} minPresenceAhead={44}>
                <Text style={styles.subHeadingText}>
                  Kompetensi{chunks.length > 1 ? ` (${chunk.map((m) => m.short).join(', ')})` : ''}
                </Text>
                <Text style={styles.subHeadingNote}>
                  Bobot 30% · Capaian / Skor per bulan
                </Text>
              </View>
              <View style={styles.tableHeader}>
                <Text style={[styles.th, { width: aspekW, paddingRight: 4 }]}>Aspek</Text>
                <Text style={[styles.th, { width: indW, paddingRight: 4 }]}>Indikator</Text>
                <Text style={[styles.th, { width: bobotW, paddingRight: 3, textAlign: 'right' }]}>Bobot</Text>
                <Text style={[styles.th, { width: targetW, paddingRight: 3, textAlign: 'right' }]}>Target</Text>
                {chunk.map((mc) => (
                  <Text key={mc.key} style={[styles.th, { width: mW, textAlign: 'right', paddingLeft: 3 }]}>
                    {mc.short}
                    {'\n'}
                    Cap. / Skor
                  </Text>
                ))}
              </View>
            </View>

            {chunkRows.map((row, rIdx) => (
              <View key={row.key} style={rIdx % 2 === 0 ? styles.tr : styles.trAlt} wrap={false}>
                <Text style={[styles.td, { width: aspekW, paddingRight: 4 }]}>{row.aspek}</Text>
                <Text style={[styles.td, { width: indW, paddingRight: 4 }]}>{row.indikator}</Text>
                <Text style={[styles.td, { width: bobotW, paddingRight: 3, textAlign: 'right' }]}>
                  {row.bobot || '—'}
                </Text>
                <Text style={[styles.td, { width: targetW, paddingRight: 3, textAlign: 'right' }]}>
                  {row.target || '—'}
                </Text>
                {chunk.map((mc) => {
                  const cell = row.byMonth[mc.key];
                  if (!cell) {
                    return (
                      <Text key={mc.key} style={[styles.tdMuted, { width: mW, textAlign: 'right', paddingLeft: 3 }]}>
                        —
                      </Text>
                    );
                  }
                  const hasBoth = Boolean(cell.achieved) && Boolean(cell.skor);
                  return (
                    <Text key={mc.key} style={[styles.td, { width: mW, textAlign: 'right', paddingLeft: 3 }]}>
                      {hasBoth
                        ? `${cell.achieved} / ${cell.skor}`
                        : cell.skor || cell.achieved || '—'}
                    </Text>
                  );
                })}
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

function renderKpiAttendanceTable(
  styles: ReturnType<typeof createStyles>,
  rows: KpiFlatAttendanceRow[],
  fixedHeader: boolean
) {
  if (rows.length === 0) return null;
  return (
    <View style={{ marginBottom: 6 }}>
      <View fixed={fixedHeader}>
        <View style={styles.subHeadingRow} minPresenceAhead={44}>
          <Text style={styles.subHeadingText}>Kehadiran Departemen/Divisi</Text>
          <Text style={styles.subHeadingNote}>
            Bobot 20% dalam KPI · Terpisah dari Kehadiran &amp; Keaktifan
          </Text>
        </View>
        <View style={styles.tableHeader}>
          <Text style={[styles.th, styles.kaColMonth]}>Bulan</Text>
          <Text style={[styles.th, styles.kaColActivity]}>Kegiatan</Text>
          <Text style={[styles.th, styles.kaColStatus]}>Status</Text>
        </View>
      </View>
      {rows.map((row, idx) => (
        <View
          key={`${row.monthKey}-${idx}`}
          style={idx % 2 === 0 ? styles.tr : styles.trAlt}
          wrap={false}
        >
          <Text style={[styles.tdBold, styles.kaColMonth]}>{row.monthShort}</Text>
          <Text style={[styles.td, styles.kaColActivity]}>{row.item}</Text>
          <Text style={[styles.td, styles.kaColStatus]}>{row.statusHadir || '—'}</Text>
        </View>
      ))}
    </View>
  );
}

export function RaportPdfDocument({
  snapshot,
  fontFamily,
  tocPages,
  backdrops,
  pdfCopy,
  kpiDetails,
  onTrackPage,
}: RaportDocumentProps) {
  const styles = createStyles(fontFamily);
  const txt = (key: string) => {
    const val = pdfCopy?.[key]?.trim();
    return val || DEFAULT_COPY_MAP[key] || '';
  };

  const orgName = snapshot.organizationName || 'Indonesian Future Leaders';
  const publishedDate = formatDateId(snapshot.publishedAt);
  const yearStr = extractYear(snapshot.periodName, snapshot.publishedAt);

  // Split cover title cleanly
  const rawCoverTitle = txt('pdf_cover_title_tpl').replace(/\{tahun\}/g, yearStr).trim();
  const yearTokenMatch = rawCoverTitle.match(new RegExp(`(${yearStr}\\.?)$`));
  const coverTitleTop = yearTokenMatch
    ? rawCoverTitle.slice(0, yearTokenMatch.index).trim() || txt('pdf_doc_title')
    : rawCoverTitle;
  const coverTitleYear = yearTokenMatch ? yearTokenMatch[1] : `${yearStr}.`;

  const roleLine =
    [snapshot.role, snapshot.department, snapshot.division].filter(Boolean).join(' · ') || 'Anggota';

  const attachments = getSnapshotAttachments(snapshot);
  const hasAttachments = attachments.length > 0;

  // Attendance & Activeness (component 2 — isolated from KPI dept/div attendance)
  const attDetail =
    snapshot.attendanceMode === 'meetings' && snapshot.attendanceDetail
      ? snapshot.attendanceDetail
      : null;
  const attInfo = prepareVisibleAttendance(attDetail);
  const hasAttendanceSection = Boolean(attDetail);
  const attSectionTitle = getAttendanceSectionTitle(
    snapshot.memberCategory ?? attDetail?.memberCategory
  );

  // KPI detail data (component 1)
  const kpiDetailMonths = Object.values(kpiDetails?.months ?? {}).sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );
  const recapRows = buildKpiRecapRows(kpiDetailMonths);
  const kpiItemRows = buildKpiFlatItemRows(kpiDetailMonths);
  const competenceMatrix = buildCompetenceMatrix(kpiDetailMonths);
  const kpiAttRows = buildKpiFlatAttendanceRows(kpiDetailMonths, formatStatusHadirId);
  const hasKpiSection = kpiDetailMonths.length > 0;

  // Smart KPI pagination so small sections share a page while tall tables keep fixed repeating headers
  const recapEstH = recapRows.length > 0 ? 52 + (recapRows.length + 1) * 18 : 0;
  const itemsEstH = estimateKpiItemsHeight(kpiItemRows);
  const compEstH = estimateCompetenceMatrixHeight(
    competenceMatrix.rows,
    competenceMatrix.monthCols.length
  );
  const kpiAttEstH = estimateKpiAttHeight(kpiAttRows);
  const kpiHeaderBlockH = 56;
  const allKpiFitOnePage =
    kpiHeaderBlockH + recapEstH + itemsEstH + compEstH + kpiAttEstH <= USABLE_H - 10;
  const compAndAttFitOnePage = compEstH + kpiAttEstH <= USABLE_H - 16;

  // Peer assessment items (1 single page, ties share the exact same tag)
  const validItems: PeerItemAverage[] = (snapshot.peerItemAverages ?? []).filter(
    (item) => typeof item.average === 'number' && !Number.isNaN(item.average)
  );
  const maxScale = validItems.some((i) => (i.average ?? 0) > 5) ? 100 : 5;
  const peerTags = classifyPeerScoreTags(validItems);
  const peerDense = validItems.length > 10;

  // Unified verbatim shuffled messages (single list, fold legacy superiorNote if present)
  const rawPeerMessages = (snapshot.peerMessages ?? []).filter((m) => m.trim().length > 0);
  const legacySupNote =
    typeof snapshot.superiorNote === 'string' && snapshot.superiorNote.trim().length > 0
      ? snapshot.superiorNote
      : '';
  const normMsgKey = (s: string) => s.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const unifiedMessages: string[] = [...rawPeerMessages];
  if (legacySupNote && !new Set(rawPeerMessages.map(normMsgKey)).has(normMsgKey(legacySupNote))) {
    unifiedMessages.push(legacySupNote);
  }

  const sortedThresholds = [...(snapshot.gradeThresholds ?? [])].sort((a, b) => b.min - a.min);
  const monthlyKpiEntries = getSortedKpiMonthlyEntries(snapshot.kpiMonthly);

  const componentRows = [
    {
      key: 'kpi',
      num: '01',
      title: 'Indikator Kinerja Utama (KPI)',
      score: snapshot.kpiScore,
      weight: snapshot.normalizedWeights.kpi,
      explain:
        snapshot.kpiScore !== null
          ? monthlyKpiEntries.length > 0
            ? `Skala raport 0–100 · Rincian bulanan: ${monthlyKpiEntries
                .map((e) => `${e.short}: ${formatMax2TruncId(e.value)}`)
                .join(' · ')}`
            : 'Skala raport 0–100 berdasarkan penilaian atasan.'
          : 'Data belum tersedia pada periode ini sehingga tidak dihitung sebagai 0.',
      icon: 'target' as const,
    },
    {
      key: 'att',
      num: '02',
      title: 'Kehadiran & Keaktifan',
      score: snapshot.attendanceComponent,
      weight: snapshot.normalizedWeights.attendance,
      explain:
        snapshot.attendanceComponent !== null
          ? `Skala 0–100 · Kehadiran: ${formatMax2TruncId(snapshot.attendanceRaw)} · Keaktifan: ${formatMax2TruncId(snapshot.activenessRaw)}`
          : 'Data belum tersedia pada periode ini sehingga tidak dihitung sebagai 0.',
      icon: 'calendar' as const,
    },
    {
      key: 'peer',
      num: '03',
      title: 'Penilaian Sejawat',
      score: snapshot.peerScore,
      weight: snapshot.normalizedWeights.peer,
      explain:
        snapshot.peerScore !== null
          ? snapshot.peerOverridden
            ? 'Skala 0–100 · Nilai disesuaikan oleh admin.'
            : `Skala 0–100 · Rata-rata dari ${snapshot.peerRaterCount} penilai${
                snapshot.peerExpectedCount > 0 ? ` (dari ${snapshot.peerExpectedCount} penugasan)` : ''
              }.`
          : 'Belum ada penilaian sejawat yang masuk pada periode ini.',
      icon: 'users' as const,
    },
  ];

  // Clean Daftar Isi (NO repetitive subtitles, NO Kerahasiaan box)
  const tocItems: Array<{ title: string; page: number }> = [
    { title: 'Ringkasan', page: tocPages.ringkasan },
  ];
  if (hasKpiSection) {
    tocItems.push({ title: 'Indikator Kinerja Utama (KPI)', page: tocPages.kpi });
  }
  if (hasAttendanceSection) {
    tocItems.push({ title: attSectionTitle, page: tocPages.kehadiran });
  }
  tocItems.push(
    { title: 'Penilaian Sejawat', page: tocPages.sejawat },
    { title: 'Pesan untuk Anda', page: tocPages.pesan }
  );
  if (hasAttachments) {
    tocItems.push({ title: 'Tautan Dokumen Pendukung', page: tocPages.lampiran });
  }
  tocItems.push({ title: 'Penutup', page: tocPages.penutup });

  const track = (key: keyof TocPages) =>
    onTrackPage
      ? ({ pageNumber }: { pageNumber: number }) => {
          onTrackPage(key, pageNumber);
          return null;
        }
      : undefined;

  // Dynamic column widths for Kehadiran & Keaktifan (hide Tanggal if all empty)
  const attColWidths = attInfo.showDateCol
    ? {
        meeting: '38%',
        date: '18%',
        sifat: '16%',
        num: '14%',
        subLabel: '72%',
      }
    : {
        meeting: '52%',
        date: '0%',
        sifat: '18%',
        num: '15%',
        subLabel: '70%',
      };

  // Conditional symbol legend (only list symbols that actually appear!)
  const legendParts: string[] = [];
  if (attInfo.hasZeroStar) {
    legendParts.push('"0*" = pertemuan wajib tanpa data (dihitung 0)');
  }
  if (attInfo.hasDash) {
    legendParts.push('"-" = tidak dihitung');
  }
  const conditionalAttLegend =
    legendParts.length > 0 ? `Keterangan simbol: ${legendParts.join('; ')}.` : '';

  const footerText = txt('pdf_footer_left');

  // Dynamic peer closing line using formal Anda (avoiding any legacy "kamu")
  const coverIntroText = 'Ringkasan capaian kinerja, kehadiran, dan penilaian rekan Anda periode ini.';

  return (
    <Document title={`${rawCoverTitle} — ${snapshot.name}`} author={orgName}>
      {/* ===== 1. SAMPUL ===== */}
      <Page size="A4" style={styles.page}>
        <PageBackdrop src={backdrops.cover} style={styles.bgImage} />
        <View style={styles.coverWrap}>
          <View>
            <BrandHeader styles={styles} orgName={orgName} />
            <View style={styles.coverHero}>
              <Text style={styles.coverTitleTop}>{coverTitleTop}</Text>
              <View style={styles.coverYearRow}>
                <Text
                  style={
                    coverTitleYear.length > 6
                      ? [styles.coverYear, { fontSize: 38 }]
                      : styles.coverYear
                  }
                >
                  {coverTitleYear}
                </Text>
                <Text style={styles.coverSideText}>{coverIntroText}</Text>
              </View>
              <View style={styles.coverRule} />
            </View>
          </View>

          <View style={styles.coverBottomCols}>
            <View style={styles.coverCol}>
              <Text style={styles.coverMetaLabel}>Disiapkan untuk</Text>
              <Text style={styles.coverMetaValue}>{snapshot.name}</Text>
              <Text style={styles.coverMetaSub}>{roleLine}</Text>
            </View>
            <View style={styles.coverCol}>
              <Text style={styles.coverMetaLabel}>Periode &amp; Tanggal Terbit</Text>
              <Text style={styles.coverMetaValue}>{snapshot.periodName}</Text>
              <Text style={styles.coverMetaSub}>{publishedDate}</Text>
            </View>
          </View>
        </View>
      </Page>

      {/* ===== 2. DAFTAR ISI (Ringkas, tanpa subjudul ulang & tanpa kotak Kerahasiaan) ===== */}
      <Page size="A4" style={styles.page}>
        <PageBackdrop src={backdrops.toc} style={styles.bgImage} />
        <BrandHeader styles={styles} orgName={orgName} />

        <Text style={styles.tocTitle}>Daftar Isi</Text>

        {tocItems.map((item) => (
          <View key={item.title} style={styles.tocRow}>
            <Text style={styles.tocLabel}>{item.title}</Text>
            <Text style={styles.tocPageNum}>{String(item.page).padStart(2, '0')}</Text>
          </View>
        ))}

        <PageFooter styles={styles} leftText={footerText} />
      </Page>

      {/* ===== 3. RINGKASAN (Gabungan Profil Anggota + Ringkasan Kinerja) ===== */}
      <Page size="A4" style={styles.page}>
        <PageBackdrop src={backdrops.profile} style={styles.bgImage} />
        <Text
          style={{ position: 'absolute', opacity: 0, fontSize: 1 }}
          render={track('ringkasan')}
        />
        <BrandHeader styles={styles} orgName={orgName} />

        <View style={styles.summaryHeroCard}>
          <Text style={styles.pageTitle}>Ringkasan</Text>
          <View style={styles.profileRule} />
          <Text style={styles.profileMemberName}>{snapshot.name}</Text>
          <Text style={styles.profileMemberRole}>{roleLine}</Text>
          <Text style={styles.profileGreeting}>
            Terima kasih atas kontribusi Anda sepanjang {formatPeriodLabel(snapshot.periodName).toLowerCase()}.
          </Text>

          <View style={styles.profileMetaRow}>
            <View style={styles.profileMetaItem}>
              <Text style={styles.metaLabel}>Jabatan</Text>
              <Text style={styles.metaValue}>{snapshot.role || '—'}</Text>
            </View>
            <View style={styles.profileMetaItem}>
              <Text style={styles.metaLabel}>Departemen</Text>
              <Text style={styles.metaValue}>{snapshot.department || '—'}</Text>
            </View>
            <View style={styles.profileMetaItem}>
              <Text style={styles.metaLabel}>Divisi</Text>
              <Text style={styles.metaValue}>{snapshot.division || '—'}</Text>
            </View>
            <View style={styles.profileMetaItem}>
              <Text style={styles.metaLabel}>Tanggal Terbit</Text>
              <Text style={styles.metaValue}>{publishedDate}</Text>
            </View>
          </View>
        </View>

        {snapshot.incompleteData && (
          <View style={styles.warnBox}>
            <Text style={styles.warnText}>
              Catatan: Sebagian komponen ({snapshot.missingComponents.join(', ')}) belum tersedia sehingga tidak dihitung sebagai 0.
            </Text>
          </View>
        )}

        <View style={styles.scoreBanner}>
          <View style={styles.scoreBoxNavy}>
            <Text style={styles.scoreBoxLabelLight}>Nilai Akhir</Text>
            <Text style={styles.scoreBoxValWhite}>
              {formatMax2TruncId(snapshot.finalScore)}
            </Text>
            <Text style={styles.scoreBoxSubLight}>Skala 0–100</Text>
          </View>
          <View style={styles.scoreBoxLight}>
            <Text style={styles.scoreBoxLabelDark}>Predikat</Text>
            <Text style={styles.scoreBoxValNavy}>{snapshot.grade || '—'}</Text>
            <Text style={styles.scoreBoxSubDark}>{formatPeriodLabel(snapshot.periodName)}</Text>
          </View>
        </View>

        <View style={styles.sectionBulletRow}>
          <View style={styles.bulletDotNavy} />
          <Text style={styles.sectionBulletText}>Nilai per Komponen</Text>
        </View>

        {componentRows.map((comp) => {
          const pct = comp.score !== null ? Math.max(0, Math.min(100, truncate2NumVal(comp.score))) : 0;
          return (
            <View key={comp.key} style={styles.compRow} wrap={false}>
              <View style={styles.compHeadRow}>
                <View style={styles.compLeft}>
                  <View
                    style={
                      comp.icon === 'calendar' ? styles.circleIconNavy : styles.circleIconPurple
                    }
                  >
                    {comp.icon === 'target' ? (
                      <TargetIconWhite />
                    ) : comp.icon === 'calendar' ? (
                      <CalendarIconWhite />
                    ) : (
                      <UsersIconWhite />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.compTitle}>
                      {comp.num}. {comp.title}
                    </Text>
                    <Text style={styles.compSubWeight}>
                      Bobot aktif: {comp.weight > 0 ? formatWeightPct(comp.weight, false) : '—'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.compScoreBig}>{formatMax2TruncId(comp.score)}</Text>
              </View>
              <View style={styles.pillBarTrack}>
                <View style={[styles.pillBarFill, { width: `${pct}%` }]} />
              </View>
              <Text style={styles.compExplain}>{comp.explain}</Text>
            </View>
          );
        })}

        <View style={styles.twoColInfoRow} wrap={false}>
          <View style={styles.infoColLeft}>
            <View style={styles.formulaBox}>
              <Text style={styles.formulaLabel}>Rumus Perhitungan Nilai Akhir</Text>
              <Text style={styles.formulaText}>
                {formatFormulaNumbersMax2(snapshot.formulaText || '—')}
              </Text>
            </View>
          </View>
          <View style={styles.infoColRight}>
            <Text style={styles.formulaLabel}>Batas Predikat</Text>
            {sortedThresholds.length > 0 ? (
              <View style={styles.thresholdTable}>
                {sortedThresholds.map((th) => (
                  <View key={th.label} style={styles.thresholdRow}>
                    <Text style={styles.thresholdGrade}>{th.label}</Text>
                    <Text style={styles.thresholdRange}>{formatThresholdMinText(th.min)}</Text>
                  </View>
                ))}
                <View style={styles.thresholdRowLast}>
                  <Text style={styles.thresholdGrade}>
                    {snapshot.belowThresholdLabel || 'Kurang'}
                  </Text>
                  <Text style={styles.thresholdRange}>
                    {formatBelowThresholdText(sortedThresholds[sortedThresholds.length - 1]?.min ?? 0)}
                  </Text>
                </View>
              </View>
            ) : (
              <Text style={styles.compExplain}>—</Text>
            )}
          </View>
        </View>

        <PageFooter styles={styles} leftText={footerText} />
      </Page>

      {/* ===== 4. INDIKATOR KINERJA UTAMA (KPI) — Satu bagian ringkas ===== */}
      {hasKpiSection && allKpiFitOnePage && (
        <Page size="A4" style={styles.page} wrap>
          <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
          <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('kpi')} />
          <BrandHeader styles={styles} orgName={orgName} />

          <Text style={styles.pageTitle}>Indikator Kinerja Utama (KPI)</Text>
          <Text style={styles.pageLead}>
            Rincian bulanan menggunakan skala 0–10 dan dikonversi ke skala 0–100 (Nilai Akhir KPI × 10) untuk nilai raport.
          </Text>

          {renderKpiRecapTable(styles, recapRows, snapshot.kpiScore)}
          {renderKpiItemsTable(styles, kpiItemRows, false)}
          {renderCompetenceMatrixSection(styles, competenceMatrix.monthCols, competenceMatrix.rows, false)}
          {renderKpiAttendanceTable(styles, kpiAttRows, false)}

          <PageFooter styles={styles} leftText={footerText} />
        </Page>
      )}

      {hasKpiSection && !allKpiFitOnePage && (
        <>
          {/* KPI flow page A: Rekap + Item KPI (repeating column header when Item KPI spans pages) */}
          <Page size="A4" style={styles.page} wrap>
            <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
            <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('kpi')} />
            <BrandHeader styles={styles} orgName={orgName} />

            <Text style={styles.pageTitle}>Indikator Kinerja Utama (KPI)</Text>
            <Text style={styles.pageLead}>
              Rincian bulanan menggunakan skala 0–10 dan dikonversi ke skala 0–100 (Nilai Akhir KPI × 10) untuk nilai raport.
            </Text>

            {renderKpiRecapTable(styles, recapRows, snapshot.kpiScore)}
            {renderKpiItemsTable(styles, kpiItemRows, kpiItemRows.length > 0)}

            <PageFooter styles={styles} leftText={footerText} />
          </Page>

          {/* KPI flow page B: Kompetensi + Kehadiran Departemen/Divisi (combined if they fit on 1 page) */}
          {(competenceMatrix.rows.length > 0 || kpiAttRows.length > 0) &&
            (compAndAttFitOnePage ? (
              <Page size="A4" style={styles.page} wrap>
                <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
                <BrandHeader styles={styles} orgName={orgName} />

                <Text style={styles.pageTitle}>Indikator Kinerja Utama (KPI) — Lanjutan</Text>
                {renderCompetenceMatrixSection(
                  styles,
                  competenceMatrix.monthCols,
                  competenceMatrix.rows,
                  false
                )}
                {renderKpiAttendanceTable(styles, kpiAttRows, false)}

                <PageFooter styles={styles} leftText={footerText} />
              </Page>
            ) : (
              <>
                {competenceMatrix.rows.length > 0 && (
                  <Page size="A4" style={styles.page} wrap>
                    <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
                    <BrandHeader styles={styles} orgName={orgName} />

                    <Text style={styles.pageTitle}>Kompetensi</Text>
                    {renderCompetenceMatrixSection(
                      styles,
                      competenceMatrix.monthCols,
                      competenceMatrix.rows,
                      true
                    )}

                    <PageFooter styles={styles} leftText={footerText} />
                  </Page>
                )}
                {kpiAttRows.length > 0 && (
                  <Page size="A4" style={styles.page} wrap>
                    <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
                    <BrandHeader styles={styles} orgName={orgName} />

                    <Text style={styles.pageTitle}>Kehadiran Departemen/Divisi</Text>
                    {renderKpiAttendanceTable(styles, kpiAttRows, true)}

                    <PageFooter styles={styles} leftText={footerText} />
                  </Page>
                )}
              </>
            ))}
        </>
      )}

      {/* ===== 5. KEHADIRAN & KEAKTIFAN (Program/Projek/Event Bersama — terpisah dari KPI) ===== */}
      {hasAttendanceSection && attDetail && (
        <Page size="A4" style={styles.page} wrap>
          <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
          <Text
            style={{ position: 'absolute', opacity: 0, fontSize: 1 }}
            render={track('kehadiran')}
          />
          <BrandHeader styles={styles} orgName={orgName} />

          <Text style={styles.pageTitle}>{attSectionTitle}</Text>

          <View style={styles.attMetaRow}>
            <View style={styles.attMetaItem}>
              <Text style={styles.metaLabel}>Kategori</Text>
              <Text style={styles.metaValue}>
                {MEMBER_CATEGORY_LABELS[attDetail.memberCategory]}
              </Text>
            </View>
            {attDetail.memberCategory === 'staf' && (
              <View style={[styles.attMetaItem, { flex: 1 }]}>
                <Text style={styles.metaLabel}>Acara yang Diikuti</Text>
                <Text style={styles.metaValue}>
                  {attInfo.visibleEventNames.length > 0
                    ? attInfo.visibleEventNames.join(', ')
                    : 'Belum ada pertemuan terlaksana'}
                </Text>
              </View>
            )}
          </View>

          {attInfo.visibleGroups.length === 0 ? (
            <View style={styles.emptyBlock}>
              <Text style={styles.emptyText}>
                Belum ada pertemuan selesai yang diikuti pada periode ini.
              </Text>
            </View>
          ) : (
            <View>
              {attInfo.visibleGroups.map((grp) => (
                <View key={grp.groupId} style={{ marginBottom: 8 }}>
                  <View style={styles.attGroupHeader} wrap={false} minPresenceAhead={36}>
                    <Text style={styles.attGroupTitle}>{grp.groupTitle}</Text>
                  </View>
                  <View style={styles.tableHeader} wrap={false}>
                    <Text style={[styles.th, { width: attColWidths.meeting, paddingRight: 5 }]}>
                      Pertemuan
                    </Text>
                    {attInfo.showDateCol && (
                      <Text style={[styles.th, { width: attColWidths.date, paddingRight: 5 }]}>
                        Tanggal
                      </Text>
                    )}
                    <Text style={[styles.th, { width: attColWidths.sifat, paddingRight: 5 }]}>
                      Sifat
                    </Text>
                    <Text style={[styles.th, { width: attColWidths.num, textAlign: 'right' }]}>
                      Kehadiran
                    </Text>
                    <Text style={[styles.th, { width: attColWidths.num, textAlign: 'right' }]}>
                      Keaktifan
                    </Text>
                  </View>
                  {grp.items.map((item, idx) => {
                    const lbl = getMeetingEffectiveLabel(item);
                    const attDisp = formatMax2TruncId(lbl.attendanceText, lbl.attendanceText);
                    const actDisp = formatMax2TruncId(lbl.activenessText, lbl.activenessText);
                    return (
                      <View
                        key={item.meetingId}
                        style={idx % 2 === 0 ? styles.tr : styles.trAlt}
                        wrap={false}
                      >
                        <Text style={[styles.td, { width: attColWidths.meeting, paddingRight: 5 }]}>
                          {item.meetingName}
                          {item.excludedReason === 'before_join'
                            ? ' (Sebelum bergabung)'
                            : item.excludedReason === 'excluded'
                              ? ' (Dikecualikan)'
                              : ''}
                        </Text>
                        {attInfo.showDateCol && (
                          <Text style={[styles.td, { width: attColWidths.date, paddingRight: 5 }]}>
                            {formatMeetingDateShort(item.date)}
                          </Text>
                        )}
                        <Text style={[styles.td, { width: attColWidths.sifat, paddingRight: 5 }]}>
                          {item.sifat === 'wajib' ? 'Wajib' : 'Tidak Wajib'}
                        </Text>
                        <Text style={[styles.td, { width: attColWidths.num, textAlign: 'right' }]}>
                          {attDisp}
                        </Text>
                        <Text style={[styles.td, { width: attColWidths.num, textAlign: 'right' }]}>
                          {actDisp}
                        </Text>
                      </View>
                    );
                  })}
                  <View style={styles.trTotal} wrap={false}>
                    <Text style={[styles.tdBold, { width: attColWidths.subLabel, paddingRight: 5 }]}>
                      Subtotal {grp.groupTitle} ({grp.countedCount} dihitung)
                    </Text>
                    <Text style={[styles.tdBold, { width: attColWidths.num, textAlign: 'right' }]}>
                      {grp.subtotalAttendance !== null
                        ? formatMax2TruncId(grp.subtotalAttendance)
                        : '-'}
                    </Text>
                    <Text style={[styles.tdBold, { width: attColWidths.num, textAlign: 'right' }]}>
                      {grp.subtotalActiveness !== null
                        ? formatMax2TruncId(grp.subtotalActiveness)
                        : '-'}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          <View style={styles.attSummaryCard} wrap={false}>
            <Text style={styles.formulaLabel}>Ringkasan Perhitungan</Text>
            <Text style={styles.attSummaryLine}>
              Jumlah pertemuan yang dihitung: {attDetail.countedCount}
            </Text>
            <Text style={styles.attSummaryLine}>
              Rata-rata Kehadiran: {formatFormulaNumbersMax2(attDetail.attendanceFormula)}
            </Text>
            <Text style={styles.attSummaryLine}>
              Rata-rata Keaktifan: {formatFormulaNumbersMax2(attDetail.activenessFormula)}
            </Text>
            <Text style={styles.attSummaryLine}>
              Nilai Komponen: {formatFormulaNumbersMax2(attDetail.componentFormula)}
            </Text>
            {conditionalAttLegend ? (
              <Text style={styles.attLegendText}>{conditionalAttLegend}</Text>
            ) : null}
          </View>

          <PageFooter styles={styles} leftText={footerText} />
        </Page>
      )}

      {/* ===== 6. PENILAIAN SEJAWAT (Satu halaman, semua pertanyaan sekali saja, penanda 3 tertinggi & 3 terendah) ===== */}
      <Page size="A4" style={styles.page}>
        <PageBackdrop src={backdrops.aspects} style={styles.bgImage} />
        <Text
          style={{ position: 'absolute', opacity: 0, fontSize: 1 }}
          render={track('sejawat')}
        />
        <BrandHeader styles={styles} orgName={orgName} />

        <Text style={styles.pageTitle}>Penilaian Sejawat</Text>
        <Text style={styles.pageLead}>
          {snapshot.peerScore !== null
            ? snapshot.peerOverridden
              ? `Skala pertanyaan 0–${maxScale} · Nilai akhir komponen disesuaikan admin menjadi ${formatMax2TruncId(snapshot.peerScore)} (skala 0–100).`
              : `Skala pertanyaan 0–${maxScale} · Rata-rata dari ${snapshot.peerRaterCount} penilai${
                  snapshot.peerExpectedCount > 0 ? ` (dari ${snapshot.peerExpectedCount} penugasan)` : ''
                } · Nilai akhir komponen: ${formatMax2TruncId(snapshot.peerScore)} (skala 0–100).`
            : 'Belum ada penilaian sejawat yang masuk pada periode ini.'}
        </Text>

        {validItems.length === 0 ? (
          <View style={styles.emptyBlock}>
            <Text style={styles.emptyText}>
              Belum ada rincian skor per pertanyaan penilaian sejawat pada periode ini.
            </Text>
          </View>
        ) : (
          <>
            {(peerTags.hasHighest || peerTags.hasLowest) && (
              <View style={styles.legendRow}>
                {peerTags.hasHighest && (
                  <View style={styles.legendItem}>
                    <View style={styles.legendDotPurple} />
                    <Text style={styles.legendText}>
                      Tertinggi (3 skor tertinggi, termasuk nilai seri)
                    </Text>
                  </View>
                )}
                {peerTags.hasLowest && (
                  <View style={styles.legendItem}>
                    <View style={styles.legendDotNavy} />
                    <Text style={styles.legendText}>
                      Terendah (3 skor terendah, termasuk nilai seri)
                    </Text>
                  </View>
                )}
              </View>
            )}

            <View style={styles.peerListWrap}>
              {validItems.map((item, idx) => {
                const avg = typeof item.average === 'number' ? item.average : 0;
                const pct = Math.max(0, Math.min(100, (avg / maxScale) * 100));
                const tag = peerTags.tagsById.get(item.id) ?? 'none';
                const isLast = idx === validItems.length - 1;
                const rowStyle = isLast
                  ? [styles.peerRowLast, peerDense ? { paddingVertical: 4.5 } : {}]
                  : peerDense
                    ? styles.peerRowDense
                    : styles.peerRow;

                return (
                  <View key={item.id || idx} style={rowStyle} wrap={false}>
                    <View style={styles.peerTopLine}>
                      <Text style={peerDense ? styles.peerQuestionDense : styles.peerQuestion}>
                        {idx + 1}. {item.label}
                      </Text>
                      <View style={styles.peerRightMeta}>
                        {tag === 'highest' && <Text style={styles.peerTagHigh}>Tertinggi</Text>}
                        {tag === 'lowest' && <Text style={styles.peerTagLow}>Terendah</Text>}
                        <Text style={styles.peerScoreText}>
                          {formatMax2TruncId(avg)} / {maxScale}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.peerTrack}>
                      <View
                        style={[
                          tag === 'highest'
                            ? styles.peerFillHigh
                            : tag === 'lowest'
                              ? styles.peerFillLow
                              : styles.peerFillNeutral,
                          { width: `${pct}%` },
                        ]}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          </>
        )}

        <PageFooter styles={styles} leftText={footerText} />
      </Page>

      {/* ===== 7. PESAN UNTUK ANDA (Satu judul saja, satu daftar acak apa adanya, wrappable) ===== */}
      <Page size="A4" style={styles.page} wrap>
        <PageBackdrop src={backdrops.messages} style={styles.bgImage} />
        <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('pesan')} />
        <BrandHeader styles={styles} orgName={orgName} />

        <Text style={styles.pageTitle}>Pesan untuk Anda</Text>
        <Text style={styles.pageLead}>
          {unifiedMessages.length > 0
            ? `${unifiedMessages.length} pesan ditampilkan apa adanya dalam urutan acak.`
            : 'Belum ada pesan untuk Anda pada periode ini.'}
        </Text>

        {unifiedMessages.length === 0 ? (
          <View style={styles.emptyBlock}>
            <Text style={styles.emptyText}>
              Belum ada pesan untuk Anda pada periode ini.
            </Text>
          </View>
        ) : (
          unifiedMessages.map((msgText, idx) => (
            <View key={idx} style={styles.msgItem} wrap>
              <View style={styles.msgBadgeRow} wrap={false}>
                <View style={idx % 2 === 0 ? styles.msgCirclePurple : styles.msgCircleNavy}>
                  <Text style={styles.msgCircleNum}>{String(idx + 1).padStart(2, '0')}</Text>
                </View>
              </View>
              <Text style={styles.msgBody}>{msgText}</Text>
            </View>
          ))
        )}

        <PageFooter styles={styles} leftText={footerText} />
      </Page>

      {/* ===== LAMPIRAN (Opsional, hanya jika ada tautan nyata) ===== */}
      {hasAttachments && (
        <Page size="A4" style={styles.page} wrap>
          <PageBackdrop src={backdrops.aspects} style={styles.bgImage} />
          <Text
            style={{ position: 'absolute', opacity: 0, fontSize: 1 }}
            render={track('lampiran')}
          />
          <BrandHeader styles={styles} orgName={orgName} />

          <Text style={styles.pageTitle}>Tautan Dokumen Pendukung</Text>
          <Text style={styles.pageLead}>Dokumen pendukung terkait periode penilaian ini.</Text>

          {attachments.map((att) => (
            <View key={att.id} style={styles.linkRow} wrap={false}>
              <View style={styles.linkHead}>
                <Text style={styles.linkTitle}>{att.title}</Text>
                <Text style={styles.linkScope}>
                  {att.scope === 'individual'
                    ? 'Pribadi'
                    : att.scope === 'department'
                      ? 'Departemen'
                      : 'Umum'}
                </Text>
              </View>
              {att.description ? <Text style={styles.linkDesc}>{att.description}</Text> : null}
              <Link src={att.url} style={styles.linkUrl}>
                {att.url}
              </Link>
            </View>
          ))}

          <View style={styles.noteBand} wrap={false}>
            <Text style={styles.noteBandText}>
              Tautan berkas dikelola oleh Supervision &amp; Recruitment (HRD).
            </Text>
          </View>

          <PageFooter styles={styles} leftText={footerText} />
        </Page>
      )}

      {/* ===== 8. PENUTUP ===== */}
      <Page size="A4" style={styles.page}>
        <PageBackdrop src={backdrops.closing} style={styles.bgImage} />
        <Text
          style={{ position: 'absolute', opacity: 0, fontSize: 1 }}
          render={track('penutup')}
        />

        <View style={styles.closingWrap}>
          <BrandHeader styles={styles} orgName={orgName} />
          <Text style={styles.closingTitle}>{txt('pdf_closing_title')}</Text>
          <Text style={styles.closingDesc}>{txt('pdf_closing_desc')}</Text>

          <Text style={styles.closingHeading}>Kontak Organisasi</Text>
          <View style={styles.contactGrid}>
            <View style={styles.contactItem}>
              <View style={styles.contactIconCircle}>
                <BuildingIconWhite />
              </View>
              <Text style={styles.contactLabel}>{orgName}</Text>
              <Text style={styles.contactValue}>{txt('pdf_cover_footer_left')}</Text>
            </View>
            <View style={styles.contactItem}>
              <View style={styles.contactIconCircle}>
                <MailIconWhite />
              </View>
              <Text style={styles.contactLabel}>Informasi &amp; Bantuan</Text>
              <Text style={styles.contactValue}>{txt('pdf_closing_contact')}</Text>
            </View>
            <View style={styles.contactItem}>
              <View style={styles.contactIconCircle}>
                <CalendarMiniWhite />
              </View>
              <Text style={styles.contactLabel}>Tanggal Terbit</Text>
              <Text style={styles.contactValue}>
                {snapshot.periodName} · {publishedDate}
              </Text>
            </View>
          </View>
        </View>

        <PageFooter styles={styles} leftText={footerText} />
      </Page>
    </Document>
  );
}

/** Generate PDF blob with two-pass TOC page resolution so Daftar Isi page numbers are always exact. */
export async function generateRaportPdfBlob(
  snapshot: PublishedRaport,
  appearancePdf?: AppearancePdfOptions,
  pdfCopy?: Record<string, string>,
  kpiDetails?: KpiMemberDetails | null
): Promise<Blob> {
  const fontFamily = await ensurePdfFonts();
  const backdrops = getAllPdfBackdrops();
  if (appearancePdf?.coverTemplate) backdrops.cover = appearancePdf.coverTemplate;
  if (appearancePdf?.pageTemplate) {
    for (const v of ['toc', 'profile', 'summary', 'aspects', 'messages'] as const) {
      backdrops[v] = appearancePdf.pageTemplate;
    }
  }
  const hasAttachments = getSnapshotAttachments(snapshot).length > 0;
  const hasAttDetail = snapshot.attendanceMode === 'meetings' && Boolean(snapshot.attendanceDetail);
  const hasKpi = Object.keys(kpiDetails?.months ?? {}).length > 0;

  const tracker: TocPages = {
    ringkasan: 3,
    kpi: hasKpi ? 4 : 0,
    kehadiran: hasAttDetail ? (hasKpi ? 5 : 4) : 0,
    sejawat: (hasKpi ? 5 : 4) + (hasAttDetail ? 1 : 0),
    pesan: (hasKpi ? 6 : 5) + (hasAttDetail ? 1 : 0),
    lampiran: hasAttachments ? (hasKpi ? 7 : 6) + (hasAttDetail ? 1 : 0) : 0,
    penutup: (hasKpi ? 7 : 6) + (hasAttDetail ? 1 : 0) + (hasAttachments ? 1 : 0),
  };

  try {
    await pdf(
      <RaportPdfDocument
        snapshot={snapshot}
        fontFamily={fontFamily}
        tocPages={tracker}
        backdrops={backdrops}
        pdfCopy={pdfCopy}
        kpiDetails={kpiDetails}
        onTrackPage={(section, pageNumber) => {
          tracker[section] = pageNumber;
        }}
      />
    ).toBlob();
  } catch {
    // Fall back to estimates if Pass 1 hits an unexpected error
  }

  return pdf(
    <RaportPdfDocument
      snapshot={snapshot}
      fontFamily={fontFamily}
      tocPages={tracker}
      backdrops={backdrops}
      pdfCopy={pdfCopy}
      kpiDetails={kpiDetails}
    />
  ).toBlob();
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function buildRaportFilename(snapshot: PublishedRaport): string {
  return sanitizePdfFilename(snapshot.periodName, snapshot.name);
}

export async function downloadSingleRaportPdf(
  snapshot: PublishedRaport,
  appearancePdf?: AppearancePdfOptions,
  pdfCopy?: Record<string, string>,
  kpiDetails?: KpiMemberDetails | null
): Promise<void> {
  const blob = await generateRaportPdfBlob(snapshot, appearancePdf, pdfCopy, kpiDetails);
  triggerBlobDownload(blob, buildRaportFilename(snapshot));
}

export interface DownloadRaportsZipOptions {
  periodName: string;
  snapshots: PublishedRaport[];
  appearancePdf?: AppearancePdfOptions;
  pdfCopy?: Record<string, string>;
  kpiDetailsByMemberId?: Record<string, KpiMemberDetails | null | undefined>;
  onProgress?: (done: number, total: number, currentName: string) => void;
}

export async function downloadRaportsZip(options: DownloadRaportsZipOptions): Promise<void> {
  const { periodName, snapshots, appearancePdf, pdfCopy, kpiDetailsByMemberId, onProgress } = options;
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (let i = 0; i < snapshots.length; i++) {
    const snap = snapshots[i];
    onProgress?.(i, snapshots.length, snap.name);
    const blob = await generateRaportPdfBlob(
      snap,
      appearancePdf,
      pdfCopy,
      kpiDetailsByMemberId?.[snap.memberId] ?? null
    );
    const baseName = buildRaportFilename(snap);
    const seen = usedNames.get(baseName) ?? 0;
    usedNames.set(baseName, seen + 1);
    const fileName = seen === 0 ? baseName : baseName.replace(/\.pdf$/i, `_${seen + 1}.pdf`);
    zip.file(fileName, blob);
  }
  onProgress?.(snapshots.length, snapshots.length, 'Mengemas ZIP');

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const safePeriod =
    periodName
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'Periode';
  triggerBlobDownload(zipBlob, `Raport_IFL_${safePeriod}.zip`);
}
