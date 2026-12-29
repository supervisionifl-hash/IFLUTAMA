import type { Timestamp } from 'firebase/firestore';

export type RelationshipRole = 'Atasan' | 'Teman Sebaya' | 'Bawahan';

export interface AdminUser {
  email: string;
  addedBy: string;
  createdAt?: Timestamp;
}

export type QuestionType = 'scale' | 'text';

export interface QuestionItem {
  id: string;
  text: string;
  type: QuestionType;
  required: boolean;
}

export interface Period {
  id: string;
  name: string;
  isOpen: boolean;
  deadline: string;
  deadlineAt?: Timestamp | null;
  questions: string[];
  questionItems?: QuestionItem[];
  scaleQuestionIds?: string[];
  openQuestion: string;
  allowMemberSeeRaters?: boolean;
  raterReminderTemplate?: string;
  memberCount: number;
  assignmentCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type MemberCategory = 'staf' | 'dirman' | 'tidak_dinilai';
export type AttendanceEventType = 'program' | 'projek';
export type MeetingType = 'event' | 'bersama' | 'dirman';
export type MeetingRequirement = 'wajib' | 'tidak_wajib';
export type MeetingStatus = 'draf' | 'selesai';

export interface AttendanceEvent {
  id: string;
  name: string;
  type: AttendanceEventType;
  order: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MeetingAttendanceEntry {
  attendance: number | null;
  activeness: number | null;
  present?: boolean | null;
  excluded?: boolean;
}

export interface AttendanceMeeting {
  id: string;
  name: string;
  date: string;
  order: number;
  jenis: MeetingType;
  eventIds: string[];
  sifat: MeetingRequirement;
  includeDirman: boolean;
  status: MeetingStatus;
  entries: Record<string, MeetingAttendanceEntry>;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AttendanceDetailItem {
  meetingId: string;
  meetingName: string;
  date: string;
  sifat: MeetingRequirement;
  jenis: MeetingType;
  eventNames: string[];
  present: boolean | null;
  attendanceValue: number | null;
  activenessValue: number | null;
  attendanceMissingZero: boolean;
  activenessMissingZero: boolean;
  counted: boolean;
  excluded?: boolean;
  excludedReason?: 'excluded' | 'before_join' | null;
}

export interface AttendanceDetailGroup {
  groupId: string;
  groupTitle: string;
  groupType: 'program' | 'projek' | 'bersama' | 'dirman';
  items: AttendanceDetailItem[];
  subtotalAttendance: number | null;
  subtotalActiveness: number | null;
  countedCount: number;
}

export interface AttendanceSummaryDetail {
  mode: 'meetings' | 'legacy';
  memberCategory: MemberCategory;
  memberEventIds: string[];
  memberEventNames: string[];
  groups: AttendanceDetailGroup[];
  countedCount: number;
  attendanceSum: number;
  activenessSum: number;
  attendanceAvg: number | null;
  activenessAvg: number | null;
  componentScore: number | null;
  attendanceFormula: string;
  activenessFormula: string;
  componentFormula: string;
}

export type MemberLevel = 'Executive Director' | 'Direktur' | 'Manajer' | 'Staff';

export interface AdminMember {
  id: string;
  code: string;
  codeHash: string;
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
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Assignment {
  id: string;
  evaluatorId: string;
  evaluatorName: string;
  evaluateeId: string;
  evaluateeName: string;
  relationship: RelationshipRole;
  createdAt?: Timestamp;
}

export interface PortalAssignmentItem {
  assignmentId: string;
  evaluateeId: string;
  evaluateeName: string;
  evaluateeRole: string;
  evaluateeDept: string;
  evaluateeDivision: string;
  relationship: RelationshipRole;
}

export interface MemberPortal {
  evaluatorId: string;
  evaluatorName: string;
  role: string;
  department: string;
  division: string;
  whatsapp?: string;
  active: boolean;
  allowedAssignmentIds: string[];
  assignments: PortalAssignmentItem[];
  updatedAt?: Timestamp;
}

export interface PortalProgress {
  submittedIds: string[];
  updatedAt?: Timestamp;
}

export interface LoginLog {
  id: string;
  codeHash: string;
  loggedInAt?: Timestamp;
}

export interface LoginStat {
  codeHash: string;
  totalCount: number;
  lastLoginAt?: Timestamp;
  lastLogId?: string;
}

export interface RaterListItem {
  assignmentId: string;
  name: string;
  whatsapp: string;
}

export interface RaterListDoc {
  raters: RaterListItem[];
  updatedAt?: Timestamp;
}

export interface RatingStatusDoc {
  completed: boolean;
}

export interface AssessmentScores {
  q1?: number;
  q2?: number;
  q3?: number;
  q4?: number;
  q5?: number;
  q6?: number;
  q7?: number;
  q8?: number;
  q9?: number;
  q10?: number;
  q11?: number;
  q12?: number;
}

export interface AssessmentResponse extends AssessmentScores {
  assignmentId: string;
  evaluatorId: string;
  evaluateeId: string;
  relationship: RelationshipRole;
  codeHash: string;
  scores?: Record<string, number>;
  answers?: Record<string, number | string>;
  comment: string;
  submittedAt?: Timestamp;
}

export interface MemberSession {
  periodId: string;
  codeHash: string;
  expiresAt: number;
}

export interface DraftAssessment {
  answers?: Record<string, number | string>;
  scores?: Partial<Record<keyof AssessmentScores, number>>;
  comment: string;
  updatedAt: number;
}

export interface ParsedMemberRow {
  rowIndex: number;
  kode: string;
  nama: string;
  jabatan: string;
  departemen: string;
  divisi: string;
  email: string;
  whatsapp: string;
  kategori: MemberCategory;
  kategoriRaw: string;
  eventRaw: string;
  eventIds: string[];
  eventNames: string[];
  joinDate?: string;
  errors: string[];
  warnings: string[];
}

export interface ParsedAssignmentRow {
  rowIndex: number;
  nama_penilai: string;
  nama_dinilai: string;
  peran_yang_dinilai: string;
  normalizedRole?: RelationshipRole;
  evaluatorId?: string;
  evaluateeId?: string;
  errors: string[];
  warnings: string[];
}

export type EmailLogStatus = 'sent' | 'tidak terkirim' | 'failed';

export interface EmailLog {
  memberId: string;
  status: EmailLogStatus;
  sentTo: string;
  error: string;
  updatedAt?: Timestamp;
}

export interface AdminDashboardData {
  period: Period;
  members: AdminMember[];
  assignments: Assignment[];
  responses: AssessmentResponse[];
  emailLogs: Record<string, EmailLog>;
}

// ============================================================
// RAPORT ANGGOTA IFL TYPES
// ============================================================

export type LogoShape = 'rounded' | 'circle' | 'square';
export type LogoFit = 'contain' | 'cover';
export type LogoBg = 'white' | 'transparent';
export type LogoPdfAlign = 'left' | 'center';

export interface LogoDisplayConfig {
  shape: LogoShape;
  fit: LogoFit;
  padding: number;
  bg: LogoBg;
  pdfSize: number;
  pdfAlign: LogoPdfAlign;
  showInPdfHeader: boolean;
}

export interface AppBranding {
  logoDataUrl: string;
  organizationName: string;
  logoShape?: LogoShape;
  logoFit?: LogoFit;
  logoPadding?: number;
  logoBg?: LogoBg;
  logoPdfSize?: number;
  logoPdfAlign?: LogoPdfAlign;
  logoShowInPdfHeader?: boolean;
  updatedAt?: Timestamp;
}

export interface GradeThreshold {
  label: string;
  min: number;
}

export interface RaportWeights {
  kpi: number;
  attendance: number;
  peer: number;
}

export interface DepartmentDriveLinks {
  kpiUrl: string;
  attendanceUrl: string;
}

export interface RaportAttachment {
  id: string;
  title: string;
  url: string;
  description?: string;
  scope?: 'general' | 'department' | 'individual';
}

export type MissingComponentMode = 'divide_filled' | 'divide_3';

export interface RaportConfig {
  useEqualWeights: boolean;
  weights: RaportWeights;
  missingComponentMode?: MissingComponentMode;
  gradeThresholds: GradeThreshold[];
  belowThresholdLabel: string;
  kpiDriveUrl: string;
  attendanceDriveUrl: string;
  departmentLinks: Record<string, DepartmentDriveLinks>;
  generalAttachments?: RaportAttachment[];
  updatedAt?: Timestamp;
}

export type KpiComponentKey = 'kpi' | 'competences' | 'attendance';

export interface KpiDetailRow {
  item: string;
  uraian: string;
  bobotItem: string;
  goals: string;
  achieved: string;
  skor: string;
  statusHadir: string;
}

export interface KpiDetailTotalRow {
  label: string;
  bobotKomponen: string;
  uraian: string;
  goals: string;
  achieved: string;
  skor: string;
}

export interface KpiComponentSection {
  key: KpiComponentKey;
  title: string;
  bobotKomponen: string;
  rows: KpiDetailRow[];
  total: KpiDetailTotalRow | null;
}

export type KpiMessageDirection = 'atasan_ke_bawahan' | 'bawahan_ke_atasan';

export interface KpiSheetMessage {
  id: string;
  direction: KpiMessageDirection;
  recipientMemberId: string;
  text: string;
}

export interface KpiMonthDetail {
  monthKey: string;
  kpi: KpiComponentSection;
  competences: KpiComponentSection;
  attendance: KpiComponentSection;
  grandScoreRaw: string;
  grandScoreLabel: string;
  grandScoreNumeric: number | null;
  monthlyScore: number | null;
  messages?: KpiSheetMessage[];
  importedAt?: string;
}

export interface KpiMemberDetails {
  memberId: string;
  months: Record<string, KpiMonthDetail>;
  updatedAt?: Timestamp;
}

export interface PublishedKpiDetails {
  codeHash: string;
  memberId: string;
  periodId: string;
  months: Record<string, KpiMonthDetail>;
  updatedAt?: Timestamp;
}

export interface RaportInput {
  memberId: string;
  kpiScore: number | null;
  kpiMonthly?: Record<string, number | null>;
  kpiDetailMonths?: string[];
  kpiNote: string;
  attendanceScore: number | null;
  activenessScore: number | null;
  peerOverrideScore?: number | null;
  individualAttachments?: RaportAttachment[];
  updatedAt?: Timestamp;
}

export interface PeerItemAverage {
  id: string;
  label: string;
  average: number | null;
  count: number;
}

export interface ComputedRaport {
  member: AdminMember;
  kpiScore: number | null;
  kpiMonthly?: Record<string, number | null>;
  kpiNote: string;
  attendanceRaw: number | null;
  activenessRaw: number | null;
  attendanceComponent: number | null;
  attendanceMode: 'meetings' | 'legacy';
  attendanceDetail: AttendanceSummaryDetail | null;
  memberCategory: MemberCategory;
  memberEventIds: string[];
  memberEventNames: string[];
  peerRawMean: number | null;
  peerAutoScore: number | null;
  peerOverrideScore: number | null;
  peerOverridden: boolean;
  peerScore: number | null;
  peerRaterCount: number;
  peerExpectedCount: number;
  peerItemAverages: PeerItemAverage[];
  peerMessagesVerbatim: string[];
  availableComponents: Array<'kpi' | 'attendance' | 'peer'>;
  missingComponents: string[];
  incompleteData: boolean;
  configuredWeights: RaportWeights;
  normalizedWeights: RaportWeights;
  useEqualWeights: boolean;
  missingComponentMode?: MissingComponentMode;
  formulaText: string;
  finalScore: number | null;
  grade: string;
  resolvedDriveLinks: DepartmentDriveLinks;
  resolvedAttachments: RaportAttachment[];
}

export interface PublishedRaport {
  memberId: string;
  codeHash: string;
  periodId: string;
  periodName: string;
  name: string;
  role: string;
  department: string;
  division: string;
  hasEmail: boolean;
  status: 'published';
  version: number;
  // Frozen snapshot values
  kpiScore: number | null;
  kpiMonthly?: Record<string, number | null>;
  hasKpiDetails?: boolean;
  attendanceRaw: number | null;
  activenessRaw: number | null;
  attendanceComponent: number | null;
  attendanceMode?: 'meetings' | 'legacy';
  attendanceDetail?: AttendanceSummaryDetail | null;
  memberCategory?: MemberCategory;
  memberEventNames?: string[];
  peerRawMean: number | null;
  peerOverrideScore?: number | null;
  peerOverridden?: boolean;
  peerScore: number | null;
  peerRaterCount: number;
  peerExpectedCount: number;
  peerItemAverages: PeerItemAverage[];
  configuredWeights: RaportWeights;
  normalizedWeights: RaportWeights;
  useEqualWeights: boolean;
  missingComponentMode?: MissingComponentMode;
  incompleteData: boolean;
  missingComponents: string[];
  formulaText: string;
  finalScore: number | null;
  grade: string;
  gradeThresholds: GradeThreshold[];
  belowThresholdLabel: string;
  superiorNote: string;
  peerMessages: string[];
  driveLinks: DepartmentDriveLinks;
  attachments?: RaportAttachment[];
  logoDataUrl: string;
  logoConfig?: LogoDisplayConfig;
  organizationName: string;
  publishedBy: string;
  publishedAt?: Timestamp;
}

export interface ParsedKpiCsvRow {
  rowIndex: number;
  kode: string;
  nama: string;
  nilai_kpi: string;
  catatan_atasan: string;
  parsedScore: number | null;
  directScore?: number | null;
  monthlyValues?: Record<string, number | null>;
  filledMonthLabels?: string[];
  matchedMemberId?: string;
  matchedMemberName?: string;
  matchedDepartment?: string;
  detailConflictMonths?: string[];
  prevKpiScore?: number | null;
  prevMonthlyValues?: Record<string, number | null>;
  prevNote?: string;
  errors: string[];
  warnings: string[];
}

export interface ParsedAttendanceCsvRow {
  rowIndex: number;
  kode: string;
  nama: string;
  nilai_kehadiran: string;
  nilai_keaktifan: string;
  parsedAttendance: number | null;
  parsedActiveness: number | null;
  matchedMemberId?: string;
  errors: string[];
  warnings: string[];
}

export interface ParsedMeetingCsvRow {
  rowIndex: number;
  kode: string;
  nama: string;
  memberId?: string;
  rawAtt: string;
  rawAct: string;
  rawHadir: string;
  attendance: number | null;
  activeness: number | null;
  present: boolean | null;
  errors: string[];
  warnings: string[];
}

export interface ParsedEventCsvRow {
  rowIndex: number;
  name: string;
  typeRaw: string;
  type: AttendanceEventType;
  order: number;
  action: 'create' | 'update';
  matchedEventId?: string;
  errors: string[];
  warnings: string[];
}

export interface ParsedMeetingListCsvRow {
  rowIndex: number;
  name: string;
  dateRaw: string;
  date: string;
  order: number;
  jenisRaw: string;
  jenis: MeetingType;
  eventRaw: string;
  eventIds: string[];
  eventNames: string[];
  sifatRaw: string;
  sifat: MeetingRequirement;
  includeDirmanRaw: string;
  includeDirman: boolean;
  statusRaw: string;
  status: MeetingStatus;
  action: 'create' | 'update';
  matchedMeetingId?: string;
  errors: string[];
  warnings: string[];
}

export interface EventAttendanceCsvColumn {
  meetingId: string;
  meetingName: string;
  sifat: MeetingRequirement;
  attendanceHeader?: string;
  activenessHeader?: string;
  presentHeader?: string;
  attendanceColIdx: number;
  activenessColIdx: number;
  presentColIdx: number;
}

export interface EventAttendanceCsvCell {
  meetingId: string;
  isParticipant: boolean;
  skipped: boolean;
  rawAtt: string;
  rawAct: string;
  rawHadir: string;
  attendance: number | null;
  activeness: number | null;
  present: boolean | null;
}

export interface ParsedEventAttendanceCsvRow {
  rowIndex: number;
  kode: string;
  nama: string;
  memberId?: string;
  cells: Record<string, EventAttendanceCsvCell>;
  errors: string[];
  warnings: string[];
}

// ============================================================
// PERINGKAT PERIODE TYPES
// ============================================================

export type DeptRankingFormula = 'all_members' | 'split_staff_dirman';
export type RankingDisplayMode = 'full' | 'top3';
export type RankingCategoryKey =
  | 'anggota_terbaik'
  | 'staff_terbaik'
  | 'manajer_terbaik'
  | 'direktur_terbaik'
  | 'departemen_terbaik';

export interface RankingMemberOverride {
  excluded?: boolean;
  includeIncomplete?: boolean;
  note?: string;
}

export interface RankingCategoryManualOverride {
  /** Daftar ID (memberId atau nama departemen untuk departemen_terbaik) yang dipilih/diurutkan manual. */
  orderedIds?: string[];
  /** Pemenang manual per departemen untuk kategori staff_terbaik (key: department, value: memberId). */
  staffWinnersByDept?: Record<string, string>;
  note?: string;
}

export interface RankingConfig {
  deptFormula: DeptRankingFormula;
  displayMode: RankingDisplayMode;
  showScores: boolean;
  includeIncompleteByDefault: boolean;
  memberOverrides: Record<string, RankingMemberOverride>;
  categoryOverrides: Partial<Record<RankingCategoryKey, RankingCategoryManualOverride>>;
  isPublished: boolean;
  publishedAt?: Timestamp | null;
  publishedBy?: string;
  publishedSignature?: string;
  updatedAt?: Timestamp;
}

export interface ComputedRankMemberItem {
  memberId: string;
  codeHash: string;
  name: string;
  role: string;
  department: string;
  division: string;
  level: MemberLevel | '';
  score: number;
  rank: number;
  isTie: boolean;
  incompleteData: boolean;
  isManual: boolean;
  manualNote?: string;
  sourceBreakdown: {
    finalScore: number | null;
    kpiScore: number | null;
    attendanceComponent: number | null;
    peerScore: number | null;
    version: number;
  };
}

export interface ComputedRankDeptItem {
  department: string;
  score: number;
  rank: number;
  isTie: boolean;
  memberCount: number;
  staffCount: number;
  dirmanCount: number;
  staffAvg: number | null;
  dirmanAvg: number | null;
  formulaUsed: DeptRankingFormula;
  isManual: boolean;
  manualNote?: string;
}

export interface ComputedIncompleteRankingMember {
  memberId: string;
  name: string;
  role: string;
  department: string;
  level: MemberLevel | '';
  finalScore: number | null;
  missingComponents: string[];
  includedManually: boolean;
}

export interface ComputedRankings {
  departments: string[];
  departmentCountWarning: boolean;
  unrecognizedLevelMembers: Array<{ memberId: string; name: string; role: string }>;
  incompleteMembers: ComputedIncompleteRankingMember[];
  excludedTidakDinilaiCount: number;
  excludedByAdminIds: string[];
  unpublishedRaportMemberIds: string[];
  anggotaTerbaik: ComputedRankMemberItem[];
  staffTerbaik: ComputedRankMemberItem[];
  manajerTerbaik: ComputedRankMemberItem[];
  direkturTerbaik: ComputedRankMemberItem[];
  departemenTerbaik: ComputedRankDeptItem[];
  hasAnyManualOverride: boolean;
  signature: string;
}

export interface PublishedMemberRankEntry {
  rank: number;
  isTie: boolean;
  name: string;
  role: string;
  department: string;
  level: MemberLevel | '';
  /** Disertakan HANYA bila showScores === true saat diterbitkan. */
  score?: number;
  isSelf?: boolean;
  isOwnDepartment?: boolean;
}

export interface PublishedDeptRankEntry {
  rank: number;
  isTie: boolean;
  department: string;
  memberCount: number;
  /** Disertakan HANYA bila showScores === true saat diterbitkan. */
  score?: number;
  isOwnDepartment?: boolean;
}

export interface PublishedOwnRankSummary {
  anggotaRank?: number;
  anggotaTotal?: number;
  anggotaScore?: number;
  roleCategory?: 'staff_terbaik' | 'manajer_terbaik' | 'direktur_terbaik';
  roleCategoryRank?: number;
  roleCategoryTotal?: number;
  departmentRank?: number;
  departmentTotal?: number;
  isDepartmentWinner?: boolean;
  incompleteData?: boolean;
  excluded?: boolean;
}

export interface PublishedMemberRankingSnapshot {
  periodId: string;
  periodName: string;
  codeHash: string;
  memberName: string;
  memberDepartment: string;
  memberLevel: MemberLevel | '';
  displayMode: RankingDisplayMode;
  showScores: boolean;
  deptFormula: DeptRankingFormula;
  categories: {
    anggota_terbaik: PublishedMemberRankEntry[];
    staff_terbaik: PublishedMemberRankEntry[];
    manajer_terbaik: PublishedMemberRankEntry[];
    direktur_terbaik: PublishedMemberRankEntry[];
    departemen_terbaik: PublishedDeptRankEntry[];
  };
  ownSummary: PublishedOwnRankSummary;
  publishedAt?: Timestamp;
  publishedBy: string;
}

