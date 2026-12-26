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

export interface RaportInput {
  memberId: string;
  kpiScore: number | null;
  kpiMonthly?: Record<string, number | null>;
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
  monthlyValues?: Record<string, number | null>;
  filledMonthLabels?: string[];
  matchedMemberId?: string;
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
