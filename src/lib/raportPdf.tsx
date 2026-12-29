import {
  Circle,
  Document,
  Font,
  G,
  Image,
  Line,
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
import { DEFAULT_COPY_MAP } from './copyDefaults';
import { getAllPdfBackdrops, type PdfBackdropVariant } from './pdfBackdrop';
import {
  formatMeetingDateShort,
  formatNumId,
  getAttendanceSectionTitle,
  getMeetingEffectiveLabel,
  MEMBER_CATEGORY_LABELS,
} from './attendanceUtils';
import { formatStatusHadirId } from './kpiDetailUtils';
import {
  formatRaportScore,
  formatWeightPct,
  getSnapshotAttachments,
  sanitizePdfFilename,
} from './raportUtils';
import { formatKpiMonthKey, getSortedKpiMonthlyEntries } from './termRaport';
import type { KpiComponentSection, KpiMemberDetails, PeerItemAverage, PublishedRaport } from './types';

// Reference editorial palette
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
const WHITE_TRANSLUCENT = 'rgba(255, 255, 255, 0.78)';
const AMBER_BG = '#FFF8E6';
const AMBER_BORDER = '#E5C46D';
const AMBER_INK = '#744A00';

const A4_W = 595.28;
const A4_H = 841.89;
const PAD_X = 48;

function getLocalFontUrl(filename: string): string {
  const base = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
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

interface TocPages {
  profil: number;
  ringkasan: number;
  kpiDetail: number;
  kehadiran: number;
  aspek: number;
  pesan: number;
  lampiran: number;
  penutup: number;
}

interface RaportDocumentProps {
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

function createStyles(fontFamily: string) {
  return StyleSheet.create({
    page: {
      position: 'relative',
      backgroundColor: PAGE_BG,
      fontFamily,
      color: INK,
      paddingTop: 42,
      paddingBottom: 52,
      paddingHorizontal: PAD_X,
    },
    bgImage: {
      position: 'absolute',
      top: 0,
      left: 0,
      width: A4_W,
      height: A4_H,
    },
    // Minimal top-left brand header (text only, no icon)
    brandBar: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 18,
    },
    brandName: {
      fontSize: 11,
      fontWeight: 500,
      color: INK,
      letterSpacing: 0.1,
    },
    // Minimal page footer (>= 9pt)
    footer: {
      position: 'absolute',
      left: PAD_X,
      right: PAD_X,
      bottom: 20,
      borderTopWidth: 0.6,
      borderTopColor: 'rgba(30,30,30,0.16)',
      paddingTop: 6,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    footerText: {
      fontSize: 9,
      color: INK_MUTED,
    },
    footerPage: {
      fontSize: 9.5,
      fontWeight: 700,
      color: INK,
    },
    // Headings & section dot bullets
    pageTitle: {
      fontSize: 29,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.12,
      marginBottom: 10,
    },
    sectionBulletRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      marginBottom: 9,
    },
    bulletDotNavy: {
      width: 7.5,
      height: 7.5,
      borderRadius: 99,
      backgroundColor: NAVY,
    },
    bulletDotPurple: {
      width: 7.5,
      height: 7.5,
      borderRadius: 99,
      backgroundColor: PURPLE,
    },
    sectionBulletText: {
      fontSize: 12,
      fontWeight: 700,
      color: INK,
    },
    lead: {
      fontSize: 11,
      color: INK_SOFT,
      lineHeight: 1.48,
      marginBottom: 14,
      maxWidth: 460,
    },
    // ===== PAGE 1: COVER (enlarged bold title matching reference) =====
    coverWrap: {
      flex: 1,
      justifyContent: 'space-between',
    },
    coverHero: {
      marginTop: 42,
    },
    coverTitleTop: {
      fontSize: 60,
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
      fontSize: 60,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.0,
      letterSpacing: -1.1,
    },
    coverSideText: {
      flex: 1,
      fontSize: 11,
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
      maxWidth: 230,
    },
    coverMetaLabel: {
      fontSize: 9.5,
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
      fontSize: 9.5,
      color: INK_SOFT,
      marginTop: 2,
      lineHeight: 1.35,
    },
    // ===== PAGE 2: DAFTAR ISI =====
    tocTitle: {
      fontSize: 30,
      fontWeight: 700,
      color: INK,
      marginBottom: 18,
    },
    tocRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 13,
      borderBottomWidth: 0.75,
      borderBottomColor: RULE,
      gap: 12,
    },
    tocLabelWrap: {
      flex: 1,
    },
    tocLabel: {
      fontSize: 12.5,
      fontWeight: 700,
      color: INK,
    },
    tocSub: {
      fontSize: 9.5,
      color: INK_MUTED,
      marginTop: 2,
    },
    tocPageNum: {
      fontSize: 12.5,
      fontWeight: 700,
      color: INK,
      minWidth: 28,
      textAlign: 'right',
    },
    tocNoteBand: {
      marginTop: 'auto',
      marginBottom: 12,
      backgroundColor: NAVY,
      borderRadius: 6,
      paddingVertical: 16,
      paddingHorizontal: 20,
    },
    tocNoteTitle: {
      fontSize: 10,
      fontWeight: 700,
      color: '#F1CEF2',
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: 6,
    },
    tocNoteText: {
      fontSize: 11,
      color: '#FFFFFF',
      lineHeight: 1.46,
    },
    // ===== PAGE 3: PROFIL (emphasis on large member name, no initials box) =====
    profileHeaderBlock: {
      marginBottom: 20,
      paddingBottom: 16,
      borderBottomWidth: 0.75,
      borderBottomColor: RULE,
    },
    profileRule: {
      width: 56,
      height: 4,
      backgroundColor: NAVY,
      marginTop: 2,
      marginBottom: 14,
    },
    profileMemberName: {
      fontSize: 32,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.12,
      letterSpacing: -0.5,
      marginBottom: 6,
    },
    profileMemberRole: {
      fontSize: 12,
      fontWeight: 500,
      color: NAVY,
      lineHeight: 1.38,
      marginBottom: 12,
    },
    profileGreeting: {
      fontSize: 11,
      color: INK_SOFT,
      lineHeight: 1.5,
      maxWidth: 490,
    },
    warnBox: {
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: 6,
      backgroundColor: AMBER_BG,
      borderWidth: 0.75,
      borderColor: AMBER_BORDER,
      marginBottom: 12,
    },
    warnText: {
      fontSize: 9.5,
      color: AMBER_INK,
      lineHeight: 1.4,
    },
    miniBarItem: {
      marginBottom: 10,
    },
    miniBarHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 3,
    },
    miniBarLabel: {
      fontSize: 11,
      fontWeight: 700,
      color: INK,
    },
    miniBarPct: {
      fontSize: 10.5,
      fontWeight: 700,
      color: INK,
    },
    pillBarTrack: {
      width: '100%',
      height: 11,
      borderRadius: 999,
      backgroundColor: NAVY,
      overflow: 'hidden',
    },
    pillBarFill: {
      height: 11,
      borderRadius: 999,
      backgroundColor: PURPLE,
    },
    bigNumbersRow: {
      flexDirection: 'row',
      gap: 28,
      marginTop: 6,
      marginBottom: 16,
      paddingTop: 2,
    },
    bigNumCol: {
      flex: 1,
    },
    bigNumValue: {
      fontSize: 40,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.04,
      marginBottom: 4,
    },
    bigNumValuePurple: {
      fontSize: 32,
      fontWeight: 700,
      color: NAVY,
      lineHeight: 1.12,
      marginBottom: 4,
    },
    bigNumCaption: {
      fontSize: 9.5,
      color: INK_MUTED,
      lineHeight: 1.4,
    },
    profileMetaRow: {
      flexDirection: 'row',
      borderTopWidth: 0.75,
      borderTopColor: RULE,
      paddingTop: 12,
      gap: 14,
    },
    profileMetaItem: {
      flex: 1,
    },
    metaLabel: {
      fontSize: 9,
      color: INK_MUTED,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 2,
    },
    metaValue: {
      fontSize: 10.5,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.3,
    },
    // ===== PAGE 4: RINGKASAN KINERJA =====
    compRow: {
      marginBottom: 16,
    },
    compHeadRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 6,
      gap: 12,
    },
    compLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
    },
    circleIconPurple: {
      width: 34,
      height: 34,
      borderRadius: 999,
      backgroundColor: PURPLE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    circleIconNavy: {
      width: 34,
      height: 34,
      borderRadius: 999,
      backgroundColor: NAVY,
      alignItems: 'center',
      justifyContent: 'center',
    },
    compTitle: {
      fontSize: 13,
      fontWeight: 700,
      color: INK,
    },
    compSubWeight: {
      fontSize: 9.5,
      color: INK_MUTED,
      marginTop: 1,
    },
    compScoreBig: {
      fontSize: 22,
      fontWeight: 700,
      color: INK,
    },
    pillBarTrackLarge: {
      width: '100%',
      height: 15,
      borderRadius: 999,
      backgroundColor: NAVY,
      overflow: 'hidden',
      marginBottom: 6,
    },
    pillBarFillLarge: {
      height: 15,
      borderRadius: 999,
      backgroundColor: PURPLE,
    },
    compExplain: {
      fontSize: 11,
      color: INK_SOFT,
      lineHeight: 1.44,
    },
    kpiMonthGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
      marginTop: 8,
    },
    kpiMonthChip: {
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 6,
      backgroundColor: WHITE_TRANSLUCENT,
      borderWidth: 0.7,
      borderColor: RULE,
      minWidth: 74,
    },
    kpiMonthLabel: {
      fontSize: 9,
      color: INK_MUTED,
      marginBottom: 2,
    },
    kpiMonthValue: {
      fontSize: 11.5,
      fontWeight: 700,
      color: NAVY,
    },
    twoColInfoRow: {
      flexDirection: 'row',
      gap: 18,
      marginTop: 8,
      paddingTop: 14,
      borderTopWidth: 0.75,
      borderTopColor: RULE,
    },
    infoColLeft: {
      flex: 1.08,
    },
    infoColRight: {
      flex: 0.92,
    },
    formulaBox: {
      backgroundColor: WHITE_TRANSLUCENT,
      borderLeftWidth: 3.5,
      borderLeftColor: NAVY,
      padding: 12,
      borderRadius: 4,
    },
    formulaLabel: {
      fontSize: 9.5,
      fontWeight: 700,
      color: NAVY,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginBottom: 5,
    },
    formulaText: {
      fontSize: 11,
      color: INK,
      lineHeight: 1.44,
    },
    thresholdGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 6,
    },
    thresholdPill: {
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: 4,
      backgroundColor: WHITE_TRANSLUCENT,
      borderWidth: 0.6,
      borderColor: RULE,
      flexDirection: 'row',
      gap: 4,
      alignItems: 'center',
    },
    thresholdGrade: {
      fontSize: 9.5,
      fontWeight: 700,
      color: NAVY,
    },
    thresholdMin: {
      fontSize: 9,
      color: INK_MUTED,
    },
    // ===== KEHADIRAN & KEAKTIFAN DETAIL TABLE =====
    attMetaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 16,
      marginBottom: 12,
      paddingBottom: 9,
      borderBottomWidth: 0.75,
      borderBottomColor: RULE,
    },
    attMetaItem: {
      minWidth: 140,
    },
    attTableHeader: {
      flexDirection: 'row',
      backgroundColor: NAVY,
      paddingVertical: 7,
      paddingHorizontal: 8,
      borderRadius: 4,
      marginBottom: 4,
    },
    attTh: {
      fontSize: 9,
      fontWeight: 700,
      color: '#FFFFFF',
    },
    attGroupHeader: {
      backgroundColor: NAVY_TINT,
      paddingVertical: 5,
      paddingHorizontal: 8,
      marginTop: 7,
      borderLeftWidth: 3,
      borderLeftColor: NAVY,
    },
    attGroupTitle: {
      fontSize: 9.5,
      fontWeight: 700,
      color: NAVY,
    },
    attTr: {
      flexDirection: 'row',
      paddingVertical: 5.5,
      paddingHorizontal: 8,
      borderBottomWidth: 0.5,
      borderBottomColor: RULE_LIGHT,
      backgroundColor: 'rgba(255, 255, 255, 0.72)',
    },
    attTrSubtotal: {
      flexDirection: 'row',
      paddingVertical: 5.5,
      paddingHorizontal: 8,
      borderBottomWidth: 0.9,
      borderBottomColor: RULE,
      backgroundColor: PURPLE_TINT,
    },
    attTd: {
      fontSize: 9,
      color: INK,
      lineHeight: 1.32,
    },
    attTdBold: {
      fontSize: 9,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.32,
    },
    attColMeeting: {
      width: '38%',
      paddingRight: 6,
    },
    attColDate: {
      width: '20%',
      paddingRight: 6,
    },
    attColSifat: {
      width: '16%',
      paddingRight: 6,
    },
    attColNum: {
      width: '13%',
      textAlign: 'right',
    },
    attSummaryCard: {
      marginTop: 14,
      padding: 12,
      borderRadius: 6,
      backgroundColor: WHITE_TRANSLUCENT,
      borderLeftWidth: 3.5,
      borderLeftColor: NAVY,
      gap: 4,
    },
    attSummaryLine: {
      fontSize: 9.5,
      color: INK,
      lineHeight: 1.42,
    },
    attLegendText: {
      marginTop: 5,
      paddingTop: 5,
      borderTopWidth: 0.5,
      borderTopColor: RULE_LIGHT,
      fontSize: 8.5,
      color: INK_MUTED,
      lineHeight: 1.38,
    },
    // ===== RINCIAN KPI PER BULAN =====
    kpiRunningMeta: {
      fontSize: 8.5,
      fontWeight: 700,
      color: PURPLE_DARK,
      textTransform: 'uppercase',
      letterSpacing: 0.7,
      marginBottom: 4,
    },
    kpiMonthBanner: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: NAVY_TINT,
      borderLeftWidth: 3.5,
      borderLeftColor: NAVY,
      paddingVertical: 7,
      paddingHorizontal: 10,
      borderRadius: 4,
      marginBottom: 10,
    },
    kpiMonthBannerTitle: {
      fontSize: 12,
      fontWeight: 700,
      color: NAVY,
    },
    kpiMonthBannerSub: {
      fontSize: 9,
      color: INK_SOFT,
      marginTop: 1,
    },
    kpiSectionTitleRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: 'rgba(255,255,255,0.82)',
      borderBottomWidth: 1.2,
      borderBottomColor: NAVY,
      paddingVertical: 5,
      paddingHorizontal: 8,
      marginBottom: 3,
    },
    kpiSectionTitle: {
      fontSize: 10.5,
      fontWeight: 700,
      color: NAVY,
    },
    kpiSectionWeight: {
      fontSize: 9,
      fontWeight: 700,
      color: PURPLE_DARK,
    },
    kpiTableHeader: {
      flexDirection: 'row',
      backgroundColor: NAVY,
      paddingVertical: 6,
      paddingHorizontal: 7,
      borderRadius: 3,
      marginBottom: 2,
    },
    kpiTh: {
      fontSize: 8.2,
      fontWeight: 700,
      color: '#FFFFFF',
    },
    kpiTr: {
      flexDirection: 'row',
      paddingVertical: 5,
      paddingHorizontal: 7,
      borderBottomWidth: 0.5,
      borderBottomColor: RULE_LIGHT,
      backgroundColor: 'rgba(255, 255, 255, 0.78)',
    },
    kpiTrTotal: {
      flexDirection: 'row',
      paddingVertical: 6,
      paddingHorizontal: 7,
      borderTopWidth: 0.8,
      borderTopColor: NAVY,
      borderBottomWidth: 1,
      borderBottomColor: NAVY,
      backgroundColor: PURPLE_TINT,
    },
    kpiTd: {
      fontSize: 8.2,
      color: INK,
      lineHeight: 1.32,
    },
    kpiTdBold: {
      fontSize: 8.3,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.32,
    },
    // Key Performance Indicators 50% (5 cols)
    kpiColItem: { width: '22%', paddingRight: 5 },
    kpiColAction: { width: '32%', paddingRight: 5 },
    kpiColGoals: { width: '18%', paddingRight: 5 },
    kpiColAchieved: { width: '18%', paddingRight: 5 },
    kpiColSkor: { width: '10%', textAlign: 'right' },
    // Competences 30% (6 cols)
    compColAspek: { width: '18%', paddingRight: 5 },
    compColIndikator: { width: '28%', paddingRight: 5 },
    compColBobot: { width: '10%', paddingRight: 4, textAlign: 'right' },
    compColGoals: { width: '17%', paddingRight: 5 },
    compColAchieved: { width: '17%', paddingRight: 5 },
    compColSkor: { width: '10%', textAlign: 'right' },
    // Attendance 20% (2 cols)
    kpiAttColName: { width: '74%', paddingRight: 6 },
    kpiAttColStatus: { width: '26%', textAlign: 'right' },
    kpiGrandScoreCard: {
      marginTop: 12,
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: 6,
      backgroundColor: NAVY,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    kpiGrandScoreLabel: {
      fontSize: 10.5,
      fontWeight: 700,
      color: '#FFFFFF',
    },
    kpiGrandScoreSub: {
      fontSize: 8.2,
      color: '#DCE6EE',
      marginTop: 1,
    },
    kpiGrandScoreValue: {
      fontSize: 18,
      fontWeight: 700,
      color: '#FFFFFF',
    },
    // ===== PAGE 5: RINCIAN PER ASPEK =====
    legendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 18,
      marginBottom: 10,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    legendDotPurple: {
      width: 8,
      height: 8,
      borderRadius: 99,
      backgroundColor: PURPLE,
    },
    legendDotNavy: {
      width: 8,
      height: 8,
      borderRadius: 99,
      backgroundColor: NAVY,
    },
    legendText: {
      fontSize: 9.5,
      color: INK_SOFT,
      fontWeight: 500,
    },
    svgChartWrap: {
      marginBottom: 14,
      backgroundColor: 'rgba(255,255,255,0.46)',
      borderRadius: 8,
      paddingTop: 10,
      paddingBottom: 6,
      paddingHorizontal: 6,
      borderWidth: 0.6,
      borderColor: RULE_LIGHT,
    },
    // Horizontal fallback when >8 aspects so labels remain >= 11pt cleanly
    hChartWrap: {
      marginBottom: 14,
    },
    hBarRow: {
      marginBottom: 9,
    },
    hBarLabelRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 3,
      gap: 8,
    },
    hBarLabel: {
      fontSize: 11,
      color: INK,
      flex: 1,
      lineHeight: 1.3,
    },
    hBarVal: {
      fontSize: 10,
      fontWeight: 700,
      color: NAVY,
    },
    hBarTrack: {
      width: '100%',
      height: 10,
      borderRadius: 999,
      backgroundColor: NAVY_TINT,
      overflow: 'hidden',
    },
    hBarFillPurple: {
      height: 10,
      borderRadius: 999,
      backgroundColor: PURPLE,
    },
    hBarFillNavy: {
      height: 10,
      borderRadius: 999,
      backgroundColor: NAVY,
    },
    focusTwoCol: {
      flexDirection: 'row',
      gap: 22,
      marginTop: 10,
      paddingTop: 14,
      borderTopWidth: 0.75,
      borderTopColor: RULE,
    },
    focusCol: {
      flex: 1,
    },
    focusHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 8,
    },
    focusBigStat: {
      fontSize: 26,
      fontWeight: 700,
      color: INK,
    },
    focusTitle: {
      fontSize: 12,
      fontWeight: 700,
      color: INK,
      marginBottom: 7,
    },
    focusItemRow: {
      paddingVertical: 6,
      borderBottomWidth: 0.6,
      borderBottomColor: RULE_LIGHT,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: 8,
    },
    focusItemText: {
      fontSize: 11,
      color: INK_SOFT,
      flex: 1,
      lineHeight: 1.36,
    },
    focusScorePurple: {
      fontSize: 11,
      fontWeight: 700,
      color: PURPLE_DARK,
    },
    focusScoreNavy: {
      fontSize: 11,
      fontWeight: 700,
      color: NAVY,
    },
    // ===== PAGE 6: PESAN TEMAN (strictly anonymous 2-column grid) =====
    supBlock: {
      backgroundColor: WHITE_TRANSLUCENT,
      borderLeftWidth: 3.5,
      borderLeftColor: PURPLE,
      paddingVertical: 11,
      paddingHorizontal: 15,
      marginBottom: 16,
    },
    supLabel: {
      fontSize: 9.5,
      fontWeight: 700,
      color: PURPLE_DARK,
      textTransform: 'uppercase',
      letterSpacing: 0.7,
      marginBottom: 4,
    },
    supText: {
      fontSize: 11,
      color: INK,
      lineHeight: 1.48,
    },
    msgPairRow: {
      flexDirection: 'row',
      gap: 22,
      marginBottom: 16,
    },
    msgCol: {
      flex: 1,
      borderBottomWidth: 0.6,
      borderBottomColor: RULE_LIGHT,
      paddingBottom: 11,
    },
    msgColSpacer: {
      flex: 1,
    },
    msgBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 6,
    },
    msgCirclePurple: {
      width: 24,
      height: 24,
      borderRadius: 999,
      backgroundColor: PURPLE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    msgCircleNavy: {
      width: 24,
      height: 24,
      borderRadius: 999,
      backgroundColor: NAVY,
      alignItems: 'center',
      justifyContent: 'center',
    },
    msgCircleNum: {
      fontSize: 9,
      fontWeight: 700,
      color: '#FFFFFF',
    },
    msgMeta: {
      fontSize: 10,
      fontWeight: 700,
      color: INK,
    },
    msgBody: {
      fontSize: 11,
      color: INK_SOFT,
      lineHeight: 1.48,
    },
    emptyBlock: {
      paddingVertical: 16,
      paddingHorizontal: 16,
      backgroundColor: WHITE_TRANSLUCENT,
      borderRadius: 6,
      borderWidth: 0.6,
      borderColor: RULE_LIGHT,
    },
    emptyText: {
      fontSize: 11,
      color: INK_MUTED,
      lineHeight: 1.46,
    },
    // Attachments page
    linkRow: {
      paddingVertical: 12,
      borderBottomWidth: 0.75,
      borderBottomColor: RULE,
    },
    linkHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: 8,
      marginBottom: 4,
    },
    linkTitle: {
      fontSize: 12,
      fontWeight: 700,
      color: INK,
      flex: 1,
    },
    linkScope: {
      fontSize: 9,
      fontWeight: 700,
      color: NAVY,
      textTransform: 'uppercase',
    },
    linkDesc: {
      fontSize: 11,
      color: INK_SOFT,
      marginBottom: 3,
      lineHeight: 1.42,
    },
    linkUrl: {
      fontSize: 9.5,
      color: PURPLE_DARK,
      textDecoration: 'underline',
    },
    // ===== PAGE 7: PENUTUP =====
    closingWrap: {
      flex: 1,
      justifyContent: 'flex-end',
      paddingBottom: 28,
    },
    closingTitle: {
      fontSize: 56,
      fontWeight: 700,
      color: INK,
      lineHeight: 1.02,
      letterSpacing: -0.9,
      marginBottom: 14,
    },
    closingDesc: {
      fontSize: 11.5,
      color: INK_SOFT,
      lineHeight: 1.5,
      maxWidth: 410,
      marginBottom: 26,
    },
    closingHeading: {
      fontSize: 15,
      fontWeight: 700,
      color: INK,
      marginBottom: 14,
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
      width: 26,
      height: 26,
      borderRadius: 999,
      backgroundColor: INK,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 7,
    },
    contactLabel: {
      fontSize: 10,
      fontWeight: 700,
      color: INK,
      marginBottom: 3,
    },
    contactValue: {
      fontSize: 9.5,
      color: INK_SOFT,
      lineHeight: 1.4,
    },
  });
}

function TargetIconWhite() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={8} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Circle cx={12} cy={12} r={4} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Circle cx={12} cy={12} r={1.6} fill="#FFFFFF" />
    </Svg>
  );
}

function CalendarIconWhite() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24">
      <Rect x={4} y={6} width={16} height={14} rx={2.5} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Path d="M4 10H20M8 4V7M16 4V7" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

function UsersIconWhite() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24">
      <Circle cx={9} cy={9} r={3.1} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Path d="M3.5 19C3.5 16.3 6 14.2 9 14.2C12 14.2 14.5 16.3 14.5 19" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" fill="none" />
      <Circle cx={16.5} cy={10} r={2.3} stroke="#FFFFFF" strokeWidth={1.8} fill="none" />
      <Path d="M16.5 14.6C18.8 14.6 20.5 16.1 20.5 18.6" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

function TrendUpIconWhite() {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24">
      <Path d="M12 18V6M6.5 11.5L12 6L17.5 11.5" stroke="#FFFFFF" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

function FocusIconWhite() {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24">
      <Path d="M12 6V18M6.5 12.5L12 18L17.5 12.5" stroke="#FFFFFF" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

function MailIconWhite() {
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24">
      <Rect x={3} y={6} width={18} height={12} rx={2} stroke="#FFFFFF" strokeWidth={2} fill="none" />
      <Path d="M3.5 7L12 13L20.5 7" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

function BuildingIconWhite() {
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24">
      <Path d="M5 20V5L13 3V20M13 9H19V20M3 20H21" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

function CalendarMiniWhite() {
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24">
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

function wrapSvgLabel(label: string, maxCharsPerLine: number): [string, string | null] {
  const clean = label.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxCharsPerLine) return [clean, null];
  const words = clean.split(' ');
  let line1 = '';
  let idx = 0;
  while (idx < words.length) {
    const candidate = line1 ? `${line1} ${words[idx]}` : words[idx];
    if (candidate.length <= maxCharsPerLine || !line1) {
      line1 = candidate;
      idx += 1;
    } else {
      break;
    }
  }
  const rest = words.slice(idx).join(' ').trim();
  if (!rest) return [line1, null];
  const line2 = rest.length > maxCharsPerLine ? `${rest.slice(0, maxCharsPerLine - 1).trim()}…` : rest;
  return [line1, line2];
}

/**
 * Renders the vertical bar chart in a SINGLE SVG coordinate space so Y-axis labels,
 * gridlines, bars, zero baseline, and numeric values are mathematically aligned.
 */
function ExactVerticalBarChart({
  items,
  maxScale,
  yTicks,
  strongestIds,
  fontFamily,
}: {
  items: PeerItemAverage[];
  maxScale: number;
  yTicks: number[];
  strongestIds: Set<string>;
  fontFamily: string;
}) {
  const chartW = A4_W - PAD_X * 2 - 12;
  const chartH = 248;
  const plotLeft = 36;
  const plotRight = chartW - 10;
  const plotTop = 26;
  const plotBottom = 198;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;
  const count = Math.max(1, items.length);
  const slotW = plotW / count;
  const barW = Math.min(38, Math.max(18, slotW * 0.56));
  const maxChars = count <= 4 ? 16 : count <= 6 ? 12 : 9;

  return (
    <Svg width={chartW} height={chartH} viewBox={`0 0 ${chartW} ${chartH}`}>
      {/* Horizontal gridlines & Y-axis labels share exact y(val) */}
      {yTicks.map((tick) => {
        const y = plotBottom - (tick / maxScale) * plotH;
        const isZero = tick === 0;
        return (
          <G key={tick}>
            <Line
              x1={plotLeft}
              y1={y}
              x2={plotRight}
              y2={y}
              stroke={isZero ? '#7E8691' : '#D2D7DC'}
              strokeWidth={isZero ? 1 : 0.6}
            />
            <Text
              x={plotLeft - 7}
              y={y + 3.2}
              style={{
                fill: INK_MUTED,
                fontSize: 9,
                fontFamily,
                textAnchor: 'end',
              }}
            >
              {String(tick)}
            </Text>
          </G>
        );
      })}

      {/* Bars, exact top labels, and wrapped X-axis labels */}
      {items.map((item, idx) => {
        const rawAvg = typeof item.average === 'number' && !Number.isNaN(item.average) ? item.average : 0;
        const clamped = Math.max(0, Math.min(maxScale, rawAvg));
        const barH = (clamped / maxScale) * plotH;
        const centerX = plotLeft + slotW * idx + slotW / 2;
        const barX = centerX - barW / 2;
        const barY = plotBottom - barH;
        const isStrong = strongestIds.has(item.id);
        const [line1, line2] = wrapSvgLabel(item.label, maxChars);

        return (
          <G key={item.id || idx}>
            {barH > 0.5 && (
              <Rect
                x={barX}
                y={barY}
                width={barW}
                height={barH}
                rx={3.5}
                ry={3.5}
                fill={isStrong ? PURPLE : NAVY}
              />
            )}
            {/* Square off bottom corners cleanly on baseline 0 */}
            {barH > 6 && (
              <Rect
                x={barX}
                y={plotBottom - 4}
                width={barW}
                height={4}
                fill={isStrong ? PURPLE : NAVY}
              />
            )}
            <Text
              x={centerX}
              y={Math.max(12, barY - 6)}
              style={{
                fill: INK,
                fontSize: 9.5,
                fontFamily,
                fontWeight: 700,
                textAnchor: 'middle',
              }}
            >
              {formatRaportScore(rawAvg)}
            </Text>
            <Text
              x={centerX}
              y={plotBottom + 15}
              style={{
                fill: INK_SOFT,
                fontSize: 9,
                fontFamily,
                textAnchor: 'middle',
              }}
            >
              {line1}
            </Text>
            {line2 ? (
              <Text
                x={centerX}
                y={plotBottom + 26}
                style={{
                  fill: INK_SOFT,
                  fontSize: 9,
                  fontFamily,
                  textAnchor: 'middle',
                }}
              >
                {line2}
              </Text>
            ) : null}
          </G>
        );
      })}
    </Svg>
  );
}

function translateKpiComponentLabelId(raw: string, fallbackTitle: string): string {
  const clean = raw.trim();
  const low = clean.toLowerCase();
  if (!clean) return fallbackTitle;
  if (low === 'key performance indicators' || low === 'key performance indicator' || low === 'kpi') {
    return 'Indikator Kinerja Utama (KPI)';
  }
  if (low === 'competences' || low === 'competencies' || low === 'competency') {
    return 'Kompetensi';
  }
  if (low === 'attendance' || low === 'kehadiran departemen/divisi') {
    return 'Kehadiran Departemen/Divisi';
  }
  return clean;
}

function translateKpiGrandLabelId(raw?: string): string {
  const clean = String(raw ?? '').trim();
  if (!clean || clean.toLowerCase() === 'grand score') return 'Nilai Akhir KPI';
  return clean;
}

function translateKpiTotalLabelId(raw?: string): string {
  const clean = String(raw ?? '').trim();
  const low = clean.toLowerCase();
  if (low === 'total competences' || low === 'total competencies') return 'Total Kompetensi';
  if (low === 'total attendance') return 'Total Kehadiran Departemen/Divisi';
  if (low === 'grand score') return 'Nilai Akhir KPI';
  return clean;
}

function formatKpiSectionHeading(section: KpiComponentSection, fallbackTitle: string, fallbackWeight: string): string {
  const title = translateKpiComponentLabelId(section.title ?? '', fallbackTitle);
  const weight = section.bobotKomponen?.trim() || fallbackWeight;
  if (!weight) return title;
  if (title.toLowerCase().includes(weight.toLowerCase())) return title;
  return `${title} ${weight}`;
}

function RaportPdfDocument({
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

  // Split cover title nicely like "Annual Report" / "2025."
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
  const attDetail =
    snapshot.attendanceMode === 'meetings' && snapshot.attendanceDetail
      ? snapshot.attendanceDetail
      : null;
  const hasAttendanceDetail = Boolean(attDetail);
  const attSectionTitle = getAttendanceSectionTitle(snapshot.memberCategory ?? attDetail?.memberCategory);
  const kpiDetailMonths = Object.values(kpiDetails?.months ?? {}).sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );
  const hasKpiDetailPages = kpiDetailMonths.length > 0;

  // Real peer item averages ONLY (zero fabricated bars/numbers)
  const validItems: PeerItemAverage[] = (snapshot.peerItemAverages ?? []).filter(
    (item) => typeof item.average === 'number' && !Number.isNaN(item.average)
  );
  const maxScale = validItems.some((i) => (i.average ?? 0) > 5) ? 100 : 5;
  const sortedByScore = [...validItems].sort((a, b) => (b.average ?? 0) - (a.average ?? 0));
  const strongestItems = sortedByScore.slice(0, Math.min(3, Math.ceil(sortedByScore.length / 2)));
  const strongestIds = new Set(strongestItems.map((i) => i.id));
  const improveItems = [...sortedByScore]
    .reverse()
    .filter((i) => !strongestIds.has(i.id))
    .slice(0, 3);
  const topAvg = strongestItems[0]?.average ?? null;
  const lowAvg = improveItems[0]?.average ?? null;

  const useVerticalChart = validItems.length > 0 && validItems.length <= 8;
  const yTicks =
    maxScale === 5 ? [5, 4, 3, 2, 1, 0] : [100, 80, 60, 40, 20, 0];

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
      title: txt('pdf_comp_kpi_title'),
      score: snapshot.kpiScore,
      weight: snapshot.normalizedWeights.kpi,
      explain:
        snapshot.kpiScore !== null
          ? monthlyKpiEntries.length > 0
            ? `Rata-rata capaian Indikator Kinerja Utama (KPI) dari ${monthlyKpiEntries.length} bulan yang dinilai oleh atasan.`
            : 'Capaian target kerja dan tanggung jawab utama berdasarkan penilaian atasan.'
          : 'Data Indikator Kinerja Utama (KPI) belum tersedia pada periode ini sehingga tidak dihitung sebagai 0.',
      icon: 'target' as const,
    },
    {
      key: 'att',
      num: '02',
      title: txt('pdf_comp_att_title'),
      score: snapshot.attendanceComponent,
      weight: snapshot.normalizedWeights.attendance,
      explain:
        snapshot.attendanceComponent !== null
          ? `Gabungan kehadiran (${
              snapshot.attendanceRaw !== null ? formatRaportScore(snapshot.attendanceRaw) : '—'
            }) dan keaktifan (${
              snapshot.activenessRaw !== null ? formatRaportScore(snapshot.activenessRaw) : '—'
            }) selama periode berjalan.`
          : 'Data kehadiran dan keaktifan belum tersedia pada periode ini.',
      icon: 'calendar' as const,
    },
    {
      key: 'peer',
      num: '03',
      title: txt('pdf_comp_peer_title'),
      score: snapshot.peerScore,
      weight: snapshot.normalizedWeights.peer,
      explain:
        snapshot.peerScore !== null
          ? snapshot.peerOverridden
            ? 'Nilai evaluasi sejawat telah disesuaikan oleh admin.'
            : `Rata-rata dari ${snapshot.peerRaterCount} penilai${
                snapshot.peerExpectedCount > 0 ? ` (dari ${snapshot.peerExpectedCount} penugasan)` : ''
              }.`
          : txt('pdf_peer_empty_msg'),
      icon: 'users' as const,
    },
  ];

  const tocItems: Array<{ title: string; sub: string; page: number }> = [
    {
      title: txt('pdf_profile_title'),
      sub: `${txt('pdf_score_final_label')} & ${txt('pdf_score_grade_label')}`,
      page: tocPages.profil,
    },
    {
      title: txt('pdf_summary_title'),
      sub: `${txt('pdf_comp_kpi_title')}, ${txt('pdf_comp_att_title')}, ${txt('pdf_comp_peer_title')}`,
      page: tocPages.ringkasan,
    },
  ];
  if (hasKpiDetailPages) {
    tocItems.push({
      title: 'Rincian KPI per Bulan',
      sub: 'Indikator Kinerja Utama (KPI) 50%, Kompetensi 30%, Kehadiran Departemen/Divisi (KPI 20%) & Nilai Akhir KPI',
      page: tocPages.kpiDetail,
    });
  }
  if (hasAttendanceDetail) {
    tocItems.push({
      title: attSectionTitle,
      sub: 'Tabel rincian pertemuan, subtotal, dan rumus perhitungan',
      page: tocPages.kehadiran,
    });
  }
  tocItems.push(
    {
      title: txt('pdf_aspects_title'),
      sub: `${txt('pdf_aspects_strength_title')} & ${txt('pdf_aspects_improve_title')}`,
      page: tocPages.aspek,
    },
    {
      title: txt('pdf_sec2_title'),
      sub: txt('pdf_peer_msg_title'),
      page: tocPages.pesan,
    }
  );
  if (hasAttachments) {
    tocItems.push({
      title: txt('pdf_sec3_title'),
      sub: txt('pdf_attach_link_title'),
      page: tocPages.lampiran,
    });
  }
  tocItems.push({
    title: txt('pdf_closing_title'),
    sub: orgName,
    page: tocPages.penutup,
  });

  const track = (key: keyof TocPages) =>
    onTrackPage
      ? ({ pageNumber }: { pageNumber: number }) => {
          onTrackPage(key, pageNumber);
          return null;
        }
      : undefined;

  return (
    <Document title={`${rawCoverTitle} — ${snapshot.name}`} author={orgName}>
      {/* ===== HALAMAN 1: SAMPUL (Ref Page 1) ===== */}
      <Page size="A4" style={styles.page}>
        <PageBackdrop src={backdrops.cover} style={styles.bgImage} />
        <View style={styles.coverWrap}>
          <View>
            <BrandHeader styles={styles} orgName={orgName} />
            <View style={styles.coverHero}>
              <Text style={styles.coverTitleTop}>{coverTitleTop}</Text>
              <View style={styles.coverYearRow}>
                <Text style={coverTitleYear.length > 6 ? [styles.coverYear, { fontSize: 40 }] : styles.coverYear}>
                  {coverTitleYear}
                </Text>
                <Text style={styles.coverSideText}>{txt('pdf_toc_desc')}</Text>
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
              <Text style={styles.coverMetaLabel}>Periode &amp; {txt('pdf_label_published')}</Text>
              <Text style={styles.coverMetaValue}>{snapshot.periodName}</Text>
              <Text style={styles.coverMetaSub}>{publishedDate}</Text>
            </View>
          </View>
        </View>
      </Page>

      {/* ===== HALAMAN 2: DAFTAR ISI (Ref Page 2) ===== */}
      <Page size="A4" style={styles.page}>
        <PageBackdrop src={backdrops.toc} style={styles.bgImage} />
        <BrandHeader styles={styles} orgName={orgName} />

        <Text style={styles.tocTitle}>{txt('pdf_toc_title')}</Text>

        {tocItems.map((item) => (
          <View key={item.title} style={styles.tocRow}>
            <View style={styles.tocLabelWrap}>
              <Text style={styles.tocLabel}>{item.title}</Text>
              <Text style={styles.tocSub}>{item.sub}</Text>
            </View>
            <Text style={styles.tocPageNum}>{String(item.page).padStart(2, '0')}</Text>
          </View>
        ))}

        <View style={styles.tocNoteBand} wrap={false}>
          <Text style={styles.tocNoteTitle}>{txt('pdf_confidential_title')}</Text>
          <Text style={styles.tocNoteText}>{txt('pdf_confidential_note')}</Text>
        </View>

        <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
      </Page>

      {/* ===== HALAMAN 3: PROFIL (Ref Page 3) ===== */}
      <Page size="A4" style={styles.page}>
        <PageBackdrop src={backdrops.profile} style={styles.bgImage} />
        <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('profil')} />
        <BrandHeader styles={styles} orgName={orgName} />

        <View style={styles.profileHeaderBlock}>
          <Text style={styles.pageTitle}>{txt('pdf_profile_title')}</Text>
          <View style={styles.profileRule} />
          <Text style={styles.profileMemberName}>{snapshot.name}</Text>
          <Text style={styles.profileMemberRole}>{roleLine}</Text>
          <Text style={styles.profileGreeting}>{txt('pdf_profile_greeting')}</Text>
        </View>

        {snapshot.incompleteData && (
          <View style={styles.warnBox}>
            <Text style={styles.warnText}>
              Catatan: Sebagian komponen ({snapshot.missingComponents.join(', ')}) belum tersedia sehingga tidak dihitung sebagai 0. Bobot disesuaikan proporsional dari komponen yang tersedia.
            </Text>
          </View>
        )}

        <View style={styles.sectionBulletRow}>
          <View style={styles.bulletDotNavy} />
          <Text style={styles.sectionBulletText}>{txt('pdf_summary_title')}</Text>
        </View>

        {componentRows.map((comp) => {
          const pct = comp.score !== null ? Math.max(0, Math.min(100, comp.score)) : 0;
          return (
            <View key={comp.key} style={styles.miniBarItem}>
              <View style={styles.miniBarHead}>
                <Text style={styles.miniBarLabel}>
                  {comp.num}. {comp.title}
                </Text>
                <Text style={styles.miniBarPct}>
                  {comp.score !== null ? formatRaportScore(comp.score) : '—'}
                </Text>
              </View>
              <View style={styles.pillBarTrack}>
                <View style={[styles.pillBarFill, { width: `${pct}%` }]} />
              </View>
            </View>
          );
        })}

        <View style={[styles.sectionBulletRow, { marginTop: 12 }]}>
          <View style={styles.bulletDotNavy} />
          <Text style={styles.sectionBulletText}>{txt('pdf_profile_kicker')}</Text>
        </View>

        <View style={styles.bigNumbersRow}>
          <View style={styles.bigNumCol}>
            <Text style={styles.bigNumValue}>
              {snapshot.finalScore !== null ? formatRaportScore(snapshot.finalScore) : '—'}
            </Text>
            <Text style={styles.bigNumCaption}>
              {txt('pdf_score_final_label')} · Skala 0–100 (Versi {snapshot.version})
            </Text>
          </View>
          <View style={styles.bigNumCol}>
            <Text style={styles.bigNumValuePurple}>{snapshot.grade || '—'}</Text>
            <Text style={styles.bigNumCaption}>
              {txt('pdf_score_grade_label')} · {formatPeriodLabel(snapshot.periodName)}
            </Text>
          </View>
        </View>

        <View style={styles.profileMetaRow}>
          <View style={styles.profileMetaItem}>
            <Text style={styles.metaLabel}>{txt('pdf_label_role')}</Text>
            <Text style={styles.metaValue}>{snapshot.role || '—'}</Text>
          </View>
          <View style={styles.profileMetaItem}>
            <Text style={styles.metaLabel}>{txt('pdf_label_department')}</Text>
            <Text style={styles.metaValue}>{snapshot.department || '—'}</Text>
          </View>
          <View style={styles.profileMetaItem}>
            <Text style={styles.metaLabel}>{txt('pdf_label_division')}</Text>
            <Text style={styles.metaValue}>{snapshot.division || '—'}</Text>
          </View>
          <View style={styles.profileMetaItem}>
            <Text style={styles.metaLabel}>{txt('pdf_label_published')}</Text>
            <Text style={styles.metaValue}>{publishedDate}</Text>
          </View>
        </View>

        <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
      </Page>

      {/* ===== HALAMAN 4: RINGKASAN KINERJA (Ref Page 3 bars + Page 4 circles) ===== */}
      <Page size="A4" style={styles.page} wrap>
        <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
        <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('ringkasan')} />
        <BrandHeader styles={styles} orgName={orgName} />

        <Text style={styles.pageTitle}>{txt('pdf_summary_title')}</Text>
        <Text style={styles.lead}>{txt('pdf_sec1_desc')}</Text>

        <View style={styles.sectionBulletRow}>
          <View style={styles.bulletDotNavy} />
          <Text style={styles.sectionBulletText}>Komponen Penilaian</Text>
        </View>

        {componentRows.map((comp) => {
          const pct = comp.score !== null ? Math.max(0, Math.min(100, comp.score)) : 0;
          return (
            <View key={comp.key} style={styles.compRow} wrap={false}>
              <View style={styles.compHeadRow}>
                <View style={styles.compLeft}>
                  <View style={comp.icon === 'calendar' ? styles.circleIconNavy : styles.circleIconPurple}>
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
                <Text style={styles.compScoreBig}>
                  {comp.score !== null ? formatRaportScore(comp.score) : '—'}
                </Text>
              </View>

              <View style={styles.pillBarTrackLarge}>
                <View style={[styles.pillBarFillLarge, { width: `${pct}%` }]} />
              </View>
              <Text style={styles.compExplain}>{comp.explain}</Text>
              {comp.key === 'kpi' && monthlyKpiEntries.length > 0 ? (
                <View style={styles.kpiMonthGrid}>
                  {monthlyKpiEntries.map((entry) => (
                    <View key={entry.key} style={styles.kpiMonthChip}>
                      <Text style={styles.kpiMonthLabel}>{entry.short}</Text>
                      <Text style={styles.kpiMonthValue}>{formatRaportScore(entry.value)}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}

        <View style={styles.twoColInfoRow} wrap={false}>
          <View style={styles.infoColLeft}>
            <View style={styles.formulaBox}>
              <Text style={styles.formulaLabel}>{txt('pdf_formula_title')}</Text>
              <Text style={styles.formulaText}>{snapshot.formulaText || '—'}</Text>
            </View>
          </View>
          <View style={styles.infoColRight}>
            <Text style={styles.formulaLabel}>{txt('pdf_threshold_title')}</Text>
            {sortedThresholds.length > 0 ? (
              <View style={styles.thresholdGrid}>
                {sortedThresholds.map((th) => (
                  <View key={th.label} style={styles.thresholdPill}>
                    <Text style={styles.thresholdGrade}>{th.label}</Text>
                    <Text style={styles.thresholdMin}>≥ {th.min}</Text>
                  </View>
                ))}
                <View style={styles.thresholdPill}>
                  <Text style={styles.thresholdGrade}>{snapshot.belowThresholdLabel || 'Kurang'}</Text>
                  <Text style={styles.thresholdMin}>
                    &lt; {sortedThresholds[sortedThresholds.length - 1]?.min ?? 0}
                  </Text>
                </View>
              </View>
            ) : (
              <Text style={styles.compExplain}>—</Text>
            )}
          </View>
        </View>

        <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
      </Page>

      {/* ===== RINCIAN KPI PER BULAN (TIAP KOMPONEN DI HALAMAN TERSENDIRI AGAR HEADER FIXED SELALU TEPAT) ===== */}
      {kpiDetailMonths.flatMap((monthDetail, mIdx) => {
        const monthFmt = formatKpiMonthKey(monthDetail.monthKey);
        const sections: Array<{
          kind: 'kpi' | 'competences' | 'attendance';
          section: KpiComponentSection;
          heading: string;
          fallbackWeight: string;
        }> = [
          {
            kind: 'kpi',
            section: monthDetail.kpi,
            heading: formatKpiSectionHeading(monthDetail.kpi, 'Indikator Kinerja Utama (KPI)', '50%'),
            fallbackWeight: '50%',
          },
          {
            kind: 'competences',
            section: monthDetail.competences,
            heading: formatKpiSectionHeading(monthDetail.competences, 'Kompetensi', '30%'),
            fallbackWeight: '30%',
          },
          {
            kind: 'attendance',
            section: monthDetail.attendance,
            heading: 'Kehadiran Departemen/Divisi (KPI 20%)',
            fallbackWeight: '20%',
          },
        ];
        const visibleSections = sections.filter(
          (s) => s.section.rows.length > 0 || s.section.total !== null
        );
        const hasGrand =
          Boolean(monthDetail.grandScoreRaw?.trim()) || Boolean(monthDetail.grandScoreLabel?.trim());

        const renderGrandCard = () =>
          hasGrand ? (
            <View style={styles.kpiGrandScoreCard} wrap={false}>
              <View>
                <Text style={styles.kpiGrandScoreLabel}>
                  {translateKpiGrandLabelId(monthDetail.grandScoreLabel)}
                </Text>
                <Text style={styles.kpiGrandScoreSub}>
                  {monthFmt.label} · Nilai sesuai data CSV
                </Text>
              </View>
              <Text style={styles.kpiGrandScoreValue}>
                {monthDetail.grandScoreRaw !== '' ? monthDetail.grandScoreRaw : '—'}
              </Text>
            </View>
          ) : null;

        if (visibleSections.length === 0) {
          return (
            <Page key={`kpi-empty-${monthDetail.monthKey}`} size="A4" style={styles.page}>
              <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
              {mIdx === 0 && (
                <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('kpiDetail')} />
              )}
              <BrandHeader styles={styles} orgName={orgName} />
              <Text style={styles.pageTitle}>Rincian KPI · {monthFmt.label}</Text>
              {renderGrandCard()}
              {!hasGrand && (
                <View style={styles.emptyBlock}>
                  <Text style={styles.emptyText}>Belum ada baris rincian KPI untuk bulan ini.</Text>
                </View>
              )}
              <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
            </Page>
          );
        }

        return visibleSections.map((entry, sIdx) => {
          const isFirstOfMonth = sIdx === 0;
          const isLastOfMonth = sIdx === visibleSections.length - 1;
          const sec = entry.section;
          const shouldTrack = mIdx === 0 && sIdx === 0;

          return (
            <Page
              key={`kpi-${monthDetail.monthKey}-${entry.kind}`}
              size="A4"
              style={styles.page}
              wrap
            >
              <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
              {shouldTrack && (
                <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('kpiDetail')} />
              )}
              <BrandHeader styles={styles} orgName={orgName} />

              {isFirstOfMonth ? (
                <>
                  <Text style={styles.pageTitle}>Rincian KPI per Bulan</Text>
                  <View style={styles.kpiMonthBanner}>
                    <View>
                      <Text style={styles.kpiMonthBannerTitle}>{monthFmt.label}</Text>
                      <Text style={styles.kpiMonthBannerSub}>
                        {snapshot.name} · Rincian komponen sesuai CSV
                      </Text>
                    </View>
                    {hasGrand && (
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.kpiRunningMeta, { marginBottom: 0 }]}>
                          {translateKpiGrandLabelId(monthDetail.grandScoreLabel)}
                        </Text>
                        <Text style={{ fontSize: 13, fontWeight: 700, color: NAVY }}>
                          {monthDetail.grandScoreRaw !== '' ? monthDetail.grandScoreRaw : '—'}
                        </Text>
                      </View>
                    )}
                  </View>
                </>
              ) : null}

              {/* Repeating header per continuation page for this exact component table */}
              <View fixed>
                <Text style={styles.kpiRunningMeta}>
                  Rincian KPI · {monthFmt.label}
                </Text>
                <View style={styles.kpiSectionTitleRow}>
                  <Text style={styles.kpiSectionTitle}>{entry.heading}</Text>
                  <Text style={styles.kpiSectionWeight}>
                    {sec.bobotKomponen?.trim() || entry.fallbackWeight}
                  </Text>
                </View>

                {entry.kind === 'kpi' && (
                  <View style={styles.kpiTableHeader}>
                    <Text style={[styles.kpiTh, styles.kpiColItem]}>KPI</Text>
                    <Text style={[styles.kpiTh, styles.kpiColAction]}>Langkah Aksi</Text>
                    <Text style={[styles.kpiTh, styles.kpiColGoals]}>Target</Text>
                    <Text style={[styles.kpiTh, styles.kpiColAchieved]}>Capaian</Text>
                    <Text style={[styles.kpiTh, styles.kpiColSkor]}>Skor</Text>
                  </View>
                )}

                {entry.kind === 'competences' && (
                  <View style={styles.kpiTableHeader}>
                    <Text style={[styles.kpiTh, styles.compColAspek]}>Aspek</Text>
                    <Text style={[styles.kpiTh, styles.compColIndikator]}>Indikator</Text>
                    <Text style={[styles.kpiTh, styles.compColBobot]}>Bobot</Text>
                    <Text style={[styles.kpiTh, styles.compColGoals]}>Target</Text>
                    <Text style={[styles.kpiTh, styles.compColAchieved]}>Capaian</Text>
                    <Text style={[styles.kpiTh, styles.compColSkor]}>Skor</Text>
                  </View>
                )}

                {entry.kind === 'attendance' && (
                  <>
                    <Text
                      style={{
                        fontSize: 7.8,
                        color: INK_MUTED,
                        marginBottom: 4,
                        lineHeight: 1.3,
                      }}
                    >
                      Kehadiran kegiatan departemen/divisi sesuai CSV anggota pada bulan ini (terpisah dari komponen Kehadiran &amp; Keaktifan untuk program, projek, dan event bersama).
                    </Text>
                    <View style={styles.kpiTableHeader}>
                      <Text style={[styles.kpiTh, styles.kpiAttColName]}>Nama Kegiatan</Text>
                      <Text style={[styles.kpiTh, styles.kpiAttColStatus]}>Status</Text>
                    </View>
                  </>
                )}
              </View>

              {/* Verbatim rows (zero recalculation or text alteration) */}
              {sec.rows.map((row, rIdx) => {
                if (entry.kind === 'kpi') {
                  return (
                    <View key={rIdx} style={styles.kpiTr} wrap={false}>
                      <Text style={[styles.kpiTd, styles.kpiColItem]}>{row.item}</Text>
                      <Text style={[styles.kpiTd, styles.kpiColAction]}>{row.uraian}</Text>
                      <Text style={[styles.kpiTd, styles.kpiColGoals]}>{row.goals}</Text>
                      <Text style={[styles.kpiTd, styles.kpiColAchieved]}>{row.achieved}</Text>
                      <Text style={[styles.kpiTd, styles.kpiColSkor]}>{row.skor}</Text>
                    </View>
                  );
                }
                if (entry.kind === 'competences') {
                  return (
                    <View key={rIdx} style={styles.kpiTr} wrap={false}>
                      <Text style={[styles.kpiTd, styles.compColAspek]}>{row.item}</Text>
                      <Text style={[styles.kpiTd, styles.compColIndikator]}>{row.uraian}</Text>
                      <Text style={[styles.kpiTd, styles.compColBobot]}>{row.bobotItem}</Text>
                      <Text style={[styles.kpiTd, styles.compColGoals]}>{row.goals}</Text>
                      <Text style={[styles.kpiTd, styles.compColAchieved]}>{row.achieved}</Text>
                      <Text style={[styles.kpiTd, styles.compColSkor]}>{row.skor}</Text>
                    </View>
                  );
                }
                return (
                  <View key={rIdx} style={styles.kpiTr} wrap={false}>
                    <Text style={[styles.kpiTd, styles.kpiAttColName]}>{row.item}</Text>
                    <Text style={[styles.kpiTd, styles.kpiAttColStatus]}>
                      {formatStatusHadirId(row.statusHadir)}
                    </Text>
                  </View>
                );
              })}

              {/* Verbatim component total row */}
              {sec.total && entry.kind === 'kpi' && (
                <View style={styles.kpiTrTotal} wrap={false}>
                  <Text style={[styles.kpiTdBold, styles.kpiColItem]}>
                    {translateKpiTotalLabelId(sec.total.label)}
                  </Text>
                  <Text style={[styles.kpiTdBold, styles.kpiColAction]}>{sec.total.uraian}</Text>
                  <Text style={[styles.kpiTdBold, styles.kpiColGoals]}>{sec.total.goals}</Text>
                  <Text style={[styles.kpiTdBold, styles.kpiColAchieved]}>{sec.total.achieved}</Text>
                  <Text style={[styles.kpiTdBold, styles.kpiColSkor]}>{sec.total.skor}</Text>
                </View>
              )}
              {sec.total && entry.kind === 'competences' && (
                <View style={styles.kpiTrTotal} wrap={false}>
                  <Text style={[styles.kpiTdBold, styles.compColAspek]}>
                    {translateKpiTotalLabelId(sec.total.label)}
                  </Text>
                  <Text style={[styles.kpiTdBold, styles.compColIndikator]}>{sec.total.uraian}</Text>
                  <Text style={[styles.kpiTdBold, styles.compColBobot]}>{sec.total.bobotKomponen}</Text>
                  <Text style={[styles.kpiTdBold, styles.compColGoals]}>{sec.total.goals}</Text>
                  <Text style={[styles.kpiTdBold, styles.compColAchieved]}>{sec.total.achieved}</Text>
                  <Text style={[styles.kpiTdBold, styles.compColSkor]}>{sec.total.skor}</Text>
                </View>
              )}
              {sec.total && entry.kind === 'attendance' && (
                <View style={styles.kpiTrTotal} wrap={false}>
                  <Text style={[styles.kpiTdBold, styles.kpiAttColName]}>
                    {translateKpiTotalLabelId(sec.total.label)}
                  </Text>
                  <Text style={[styles.kpiTdBold, styles.kpiAttColStatus]}>{sec.total.skor}</Text>
                </View>
              )}

              {/* Verbatim Grand Score summary band at the end of the month */}
              {isLastOfMonth && renderGrandCard()}

              <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
            </Page>
          );
        });
      })}

      {/* ===== RINCIAN KEHADIRAN & KEAKTIFAN (HANYA MODE PERTEMUAN) ===== */}
      {attDetail && (
        <Page size="A4" style={styles.page} wrap>
          <PageBackdrop src={backdrops.summary} style={styles.bgImage} />
          <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('kehadiran')} />
          <BrandHeader styles={styles} orgName={orgName} />

          <Text style={styles.pageTitle}>{attSectionTitle}</Text>

          <View style={styles.attMetaRow}>
            <View style={styles.attMetaItem}>
              <Text style={styles.metaLabel}>{txt('pdf_att_label_category')}</Text>
              <Text style={styles.metaValue}>
                {MEMBER_CATEGORY_LABELS[attDetail.memberCategory]}
              </Text>
            </View>
            <View style={[styles.attMetaItem, { flex: 1 }]}>
              <Text style={styles.metaLabel}>{txt('pdf_att_label_events')}</Text>
              <Text style={styles.metaValue}>
                {attDetail.memberCategory !== 'staf'
                  ? '—'
                  : attDetail.memberEventNames.length > 0
                    ? attDetail.memberEventNames.join(', ')
                    : txt('pdf_att_no_events')}
              </Text>
            </View>
          </View>

          {attDetail.groups.length === 0 ? (
            <View style={styles.emptyBlock}>
              <Text style={styles.emptyText}>
                {txt('pdf_att_empty')}
              </Text>
            </View>
          ) : (
            <View>
              {/* Repeating Table Header across page breaks */}
              <View style={styles.attTableHeader} fixed>
                <Text style={[styles.attTh, styles.attColMeeting]}>{txt('pdf_att_th_meeting')}</Text>
                <Text style={[styles.attTh, styles.attColDate]}>{txt('pdf_att_th_date')}</Text>
                <Text style={[styles.attTh, styles.attColSifat]}>{txt('pdf_att_th_type')}</Text>
                <Text style={[styles.attTh, styles.attColNum]}>{txt('pdf_att_th_attendance')}</Text>
                <Text style={[styles.attTh, styles.attColNum]}>{txt('pdf_att_th_activeness')}</Text>
              </View>

              {attDetail.groups.map((grp) => (
                <View key={grp.groupId}>
                  <View style={styles.attGroupHeader} wrap={false}>
                    <Text style={styles.attGroupTitle}>{grp.groupTitle}</Text>
                  </View>
                  {grp.items.map((item) => {
                    const lbl = getMeetingEffectiveLabel(item);
                    return (
                      <View key={item.meetingId} style={styles.attTr} wrap={false}>
                        <Text style={[styles.attTd, styles.attColMeeting]}>
                          {item.meetingName}
                          {item.excludedReason === 'before_join'
                            ? ' (Sebelum bergabung)'
                            : item.excludedReason === 'excluded'
                              ? ' (Dikecualikan)'
                              : ''}
                        </Text>
                        <Text style={[styles.attTd, styles.attColDate]}>
                          {formatMeetingDateShort(item.date)}
                        </Text>
                        <Text style={[styles.attTd, styles.attColSifat]}>
                          {item.sifat === 'wajib' ? txt('pdf_att_type_mandatory') : txt('pdf_att_type_optional')}
                        </Text>
                        <Text style={[styles.attTd, styles.attColNum]}>
                          {lbl.attendanceText}
                        </Text>
                        <Text style={[styles.attTd, styles.attColNum]}>
                          {lbl.activenessText}
                        </Text>
                      </View>
                    );
                  })}
                  <View style={styles.attTrSubtotal} wrap={false}>
                    <Text style={[styles.attTdBold, { width: '74%', paddingRight: 6 }]}>
                      Subtotal {grp.groupTitle} ({grp.countedCount} dihitung · informasi)
                    </Text>
                    <Text style={[styles.attTdBold, styles.attColNum]}>
                      {grp.subtotalAttendance !== null ? formatNumId(grp.subtotalAttendance) : '-'}
                    </Text>
                    <Text style={[styles.attTdBold, styles.attColNum]}>
                      {grp.subtotalActiveness !== null ? formatNumId(grp.subtotalActiveness) : '-'}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          <View style={styles.attSummaryCard} wrap={false}>
            <Text style={styles.formulaLabel}>{txt('pdf_att_summary_title')}</Text>
            <Text style={styles.attSummaryLine}>
              Jumlah pertemuan yang dihitung: {attDetail.countedCount} (rata-rata gabungan datar dari seluruh pertemuan yang dihitung, bukan dirata-rata per event).
            </Text>
            <Text style={styles.attSummaryLine}>
              Rata-rata Kehadiran: {attDetail.attendanceFormula}
            </Text>
            <Text style={styles.attSummaryLine}>
              Rata-rata Keaktifan: {attDetail.activenessFormula}
            </Text>
            <Text style={styles.attSummaryLine}>
              Nilai Komponen: {attDetail.componentFormula}
            </Text>
            <Text style={styles.attLegendText}>
              {txt('pdf_att_legend')}
            </Text>
          </View>

          <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
        </Page>
      )}

      {/* ===== HALAMAN 5: RINCIAN PER ASPEK (exact SVG vertical bar chart + 2-col highlights) ===== */}
      <Page size="A4" style={styles.page} wrap>
        <PageBackdrop src={backdrops.aspects} style={styles.bgImage} />
        <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('aspek')} />
        <BrandHeader styles={styles} orgName={orgName} />

        <Text style={styles.pageTitle}>{txt('pdf_aspects_title')}</Text>
        <View style={styles.sectionBulletRow}>
          <View style={styles.bulletDotNavy} />
          <Text style={styles.sectionBulletText}>
            {txt('pdf_aspects_kicker')} (Skala 0–{maxScale})
          </Text>
        </View>

        {validItems.length === 0 ? (
          <View style={styles.emptyBlock}>
            <Text style={styles.emptyText}>
              {txt('pdf_aspects_empty')}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={styles.legendDotPurple} />
                <Text style={styles.legendText}>{txt('pdf_aspects_strength_title')}</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={styles.legendDotNavy} />
                <Text style={styles.legendText}>{txt('pdf_aspects_improve_title')}</Text>
              </View>
            </View>

            {useVerticalChart ? (
              <View style={styles.svgChartWrap} wrap={false}>
                <ExactVerticalBarChart
                  items={validItems}
                  maxScale={maxScale}
                  yTicks={yTicks}
                  strongestIds={strongestIds}
                  fontFamily={fontFamily}
                />
              </View>
            ) : (
              <View style={styles.hChartWrap}>
                {validItems.map((item, idx) => {
                  const avg = item.average ?? 0;
                  const pct = Math.max(2, Math.min(100, (avg / maxScale) * 100));
                  const isStrong = strongestIds.has(item.id);
                  return (
                    <View key={item.id || idx} style={styles.hBarRow} wrap={false}>
                      <View style={styles.hBarLabelRow}>
                        <Text style={styles.hBarLabel}>{item.label}</Text>
                        <Text style={styles.hBarVal}>
                          {formatRaportScore(avg)}/{maxScale}
                        </Text>
                      </View>
                      <View style={styles.hBarTrack}>
                        <View
                          style={[
                            isStrong ? styles.hBarFillPurple : styles.hBarFillNavy,
                            { width: `${pct}%` },
                          ]}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {/* 2-column strengths & needs-improvement block (Ref Page 7 style) */}
            <View style={styles.focusTwoCol} wrap={false}>
              <View style={styles.focusCol}>
                <View style={styles.focusHead}>
                  <View style={styles.circleIconPurple}>
                    <TrendUpIconWhite />
                  </View>
                  <Text style={styles.focusBigStat}>
                    {topAvg !== null ? formatRaportScore(topAvg) : '—'}
                  </Text>
                </View>
                <Text style={styles.focusTitle}>{txt('pdf_aspects_strength_title')}</Text>
                <View style={[styles.pillBarTrack, { marginBottom: 10 }]}>
                  <View
                    style={[
                      styles.pillBarFill,
                      { width: `${topAvg !== null ? Math.min(100, (topAvg / maxScale) * 100) : 0}%` },
                    ]}
                  />
                </View>
                {strongestItems.map((item) => (
                  <View key={item.id} style={styles.focusItemRow}>
                    <Text style={styles.focusItemText}>{item.label}</Text>
                    <Text style={styles.focusScorePurple}>{formatRaportScore(item.average)}</Text>
                  </View>
                ))}
              </View>

              <View style={styles.focusCol}>
                <View style={styles.focusHead}>
                  <View style={styles.circleIconNavy}>
                    <FocusIconWhite />
                  </View>
                  <Text style={styles.focusBigStat}>
                    {lowAvg !== null ? formatRaportScore(lowAvg) : '—'}
                  </Text>
                </View>
                <Text style={styles.focusTitle}>{txt('pdf_aspects_improve_title')}</Text>
                <View style={[styles.pillBarTrack, { marginBottom: 10 }]}>
                  <View
                    style={[
                      styles.pillBarFill,
                      { width: `${lowAvg !== null ? Math.min(100, (lowAvg / maxScale) * 100) : 0}%` },
                    ]}
                  />
                </View>
                {improveItems.length === 0 ? (
                  <Text style={styles.emptyText}>{txt('pdf_aspects_improve_empty')}</Text>
                ) : (
                  improveItems.map((item) => (
                    <View key={item.id} style={styles.focusItemRow}>
                      <Text style={styles.focusItemText}>{item.label}</Text>
                      <Text style={styles.focusScoreNavy}>{formatRaportScore(item.average)}</Text>
                    </View>
                  ))
                )}
              </View>
            </View>
          </>
        )}

        <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
      </Page>

      {/* ===== HALAMAN PESAN UNTUK ANDA (Satu daftar acak tanpa sumber, pengirim, jabatan, atau bulan) ===== */}
      <Page size="A4" style={styles.page} wrap>
        <PageBackdrop src={backdrops.messages} style={styles.bgImage} />
        <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('pesan')} />
        <BrandHeader styles={styles} orgName={orgName} />

        <Text style={styles.pageTitle}>{txt('pdf_sec2_title') || 'Pesan untuk Anda'}</Text>
        <Text style={[styles.lead, { marginBottom: 14 }]}>
          {txt('pdf_sec2_desc') || 'Seluruh pesan ditampilkan apa adanya dalam urutan acak.'}
        </Text>

        <View style={styles.sectionBulletRow}>
          <View style={styles.bulletDotPurple} />
          <Text style={styles.sectionBulletText}>
            Pesan untuk Anda ({unifiedMessages.length})
          </Text>
        </View>

        {unifiedMessages.length === 0 ? (
          <View style={styles.emptyBlock}>
            <Text style={styles.emptyText}>
              {txt('pdf_peer_msg_empty') || 'Belum ada pesan untuk Anda pada periode ini.'}
            </Text>
          </View>
        ) : (
          unifiedMessages.map((msgText, idx) => (
            <View
              key={idx}
              wrap
              style={{
                borderBottomWidth: 0.6,
                borderBottomColor: RULE_LIGHT,
                paddingBottom: 12,
                marginBottom: 14,
              }}
            >
              <View style={styles.msgBadgeRow} wrap={false}>
                <View
                  style={idx % 2 === 0 ? styles.msgCirclePurple : styles.msgCircleNavy}
                >
                  <Text style={styles.msgCircleNum}>
                    {String(idx + 1).padStart(2, '0')}
                  </Text>
                </View>
              </View>
              <Text style={styles.msgBody}>{msgText}</Text>
            </View>
          ))
        )}

        <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
      </Page>

      {/* ===== LAMPIRAN (OPSIONAL, HANYA JIKA ADA TAUTAN NYATA) ===== */}
      {hasAttachments && (
        <Page size="A4" style={styles.page} wrap>
          <PageBackdrop src={backdrops.aspects} style={styles.bgImage} />
          <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('lampiran')} />
          <BrandHeader styles={styles} orgName={orgName} />

          <Text style={styles.pageTitle}>{txt('pdf_attach_link_title')}</Text>
          <Text style={styles.lead}>{txt('pdf_sec3_desc')}</Text>

          {attachments.map((att) => (
            <View key={att.id} style={styles.linkRow} wrap={false}>
              <View style={styles.linkHead}>
                <Text style={styles.linkTitle}>{att.title}</Text>
                <Text style={styles.linkScope}>
                  {att.scope === 'individual'
                    ? txt('pdf_attach_scope_personal')
                    : att.scope === 'department'
                      ? txt('pdf_attach_scope_dept')
                      : txt('pdf_attach_scope_general')}
                </Text>
              </View>
              {att.description ? <Text style={styles.linkDesc}>{att.description}</Text> : null}
              <Link src={att.url} style={styles.linkUrl}>
                {att.url}
              </Link>
            </View>
          ))}

          <View style={[styles.tocNoteBand, { marginTop: 24 }]} wrap={false}>
            <Text style={styles.tocNoteText}>{txt('pdf_attach_note')}</Text>
          </View>

          <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
        </Page>
      )}

      {/* ===== HALAMAN 7: PENUTUP (Ref Page 10: "Thank You!") ===== */}
      <Page size="A4" style={styles.page}>
        <PageBackdrop src={backdrops.closing} style={styles.bgImage} />
        <Text style={{ position: 'absolute', opacity: 0, fontSize: 1 }} render={track('penutup')} />

        <View style={styles.closingWrap}>
          <BrandHeader styles={styles} orgName={orgName} />
          <Text style={styles.closingTitle}>{txt('pdf_closing_title')}</Text>
          <Text style={styles.closingDesc}>{txt('pdf_closing_desc')}</Text>

          <Text style={styles.closingHeading}>{txt('pdf_closing_contact_heading')}</Text>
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
              <Text style={styles.contactLabel}>{txt('pdf_closing_help_label')}</Text>
              <Text style={styles.contactValue}>{txt('pdf_closing_contact')}</Text>
            </View>
            <View style={styles.contactItem}>
              <View style={styles.contactIconCircle}>
                <CalendarMiniWhite />
              </View>
              <Text style={styles.contactLabel}>{txt('pdf_label_published')}</Text>
              <Text style={styles.contactValue}>
                {snapshot.periodName} · {publishedDate}
              </Text>
            </View>
          </View>
        </View>

        <PageFooter styles={styles} leftText={txt('pdf_footer_left')} />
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
  // Gambar unggahan (Tampilan > Sampul PDF / Halaman Isi PDF) menggantikan latar bawaan
  if (appearancePdf?.coverTemplate) backdrops.cover = appearancePdf.coverTemplate;
  if (appearancePdf?.pageTemplate) {
    for (const v of ['toc', 'profile', 'summary', 'aspects', 'messages'] as const) {
      backdrops[v] = appearancePdf.pageTemplate;
    }
  }
  const hasAttachments = getSnapshotAttachments(snapshot).length > 0;
  const hasAttDetail = snapshot.attendanceMode === 'meetings' && Boolean(snapshot.attendanceDetail);
  const kpiDetailCount = Object.keys(kpiDetails?.months ?? {}).length;
  const kpiOffset = kpiDetailCount > 0 ? kpiDetailCount * 3 : 0;
  const attOffset = hasAttDetail ? 1 : 0;
  const tracker: TocPages = {
    profil: 3,
    ringkasan: 4,
    kpiDetail: kpiDetailCount > 0 ? 5 : 0,
    kehadiran: hasAttDetail ? 5 + kpiOffset : 0,
    aspek: 5 + kpiOffset + attOffset,
    pesan: 6 + kpiOffset + attOffset,
    lampiran: hasAttachments ? 7 + kpiOffset + attOffset : 0,
    penutup: (hasAttachments ? 8 : 7) + kpiOffset + attOffset,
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
    // Fall back to default page estimates if Pass 1 hits an unexpected error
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
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function downloadSingleRaportPdf(
  snapshot: PublishedRaport,
  appearancePdf?: AppearancePdfOptions,
  pdfCopy?: Record<string, string>,
  kpiDetails?: KpiMemberDetails | null
): Promise<void> {
  const blob = await generateRaportPdfBlob(snapshot, appearancePdf, pdfCopy, kpiDetails);
  triggerBlobDownload(blob, sanitizePdfFilename(snapshot.periodName, snapshot.name));
}

export async function downloadRaportsZip(params: {
  periodName: string;
  snapshots: PublishedRaport[];
  appearancePdf?: AppearancePdfOptions;
  pdfCopy?: Record<string, string>;
  kpiDetailsByMemberId?: Record<string, KpiMemberDetails>;
  onProgress?: (done: number, total: number, currentName: string) => void;
}): Promise<void> {
  const { periodName, snapshots, appearancePdf, pdfCopy, kpiDetailsByMemberId, onProgress } = params;
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();

  for (let i = 0; i < snapshots.length; i++) {
    const snap = snapshots[i];
    onProgress?.(i + 1, snapshots.length, snap.name);
    const blob = await generateRaportPdfBlob(
      snap,
      appearancePdf,
      pdfCopy,
      kpiDetailsByMemberId?.[snap.memberId] ?? null
    );
    const filename = sanitizePdfFilename(periodName, snap.name);
    zip.file(filename, blob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const safePeriod = periodName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Periode';
  triggerBlobDownload(zipBlob, `Raport_IFL_${safePeriod}_Semua.zip`);
}
