import assert from 'node:assert/strict';
import { Timestamp } from 'firebase/firestore';
import {
  computeAttendanceFromMeetings,
  getUnfilledMandatoryMeetings,
} from '../src/lib/attendanceUtils';
import {
  buildPublishedSnapshot,
  computeRaportForMember,
  DEFAULT_RAPORT_CONFIG,
} from '../src/lib/raportUtils';
import { parseCopyCodeHash } from '../src/components/CopyCodeDialog';
import { buildCopyUrl } from '../src/lib/emailTemplate';
import {
  buildLoginLogDocId,
  deadlineDateToWibDate,
  escapeCsvCell,
  isPeriodClosedNow,
  isValidMemberCode,
  parseCsvMatrix,
  unescapeCsvFormulaPrefix,
  utcDateKey,
} from '../src/lib/utils';
import {
  applyIncludeAllOverrides,
  buildPublishedMemberRankingSnapshot,
  computeRankings,
  DEFAULT_RANKING_CONFIG,
  detectMemberLevel,
  getIncludeAllCandidates,
} from '../src/lib/rankingUtils';
import {
  buildDepartmentKpiStatusMatrix,
  collectMergedMessagesForMember,
  formatMemberLevelId,
  formatStatusHadirId,
  grandScoreToMonthlyKpi,
  matchMemberForDepartment,
  mergeSummaryKpiInput,
  normalizeMemberName,
  parseAndValidateKpiDetailCsv,
  parseAndValidateKpiSummaryCsv,
  parseGrandScore,
  stripKpiMessagesFromMonths,
} from '../src/lib/kpiDetailUtils';
import {
  buildCompetenceMatrix,
  buildKpiFlatAttendanceRows,
  buildKpiFlatItemRows,
  buildKpiRecapRows,
  classifyPeerScoreTags,
  formatBelowThresholdText,
  formatFormulaNumbersMax2,
  formatMax2TruncId,
  formatThresholdMinText,
  prepareVisibleAttendance,
} from '../src/lib/raportPdfHelpers';
import type {
  AdminMember,
  AttendanceEvent,
  AttendanceMeeting,
  KpiMemberDetails,
  Period,
  PublishedRaport,
  RankingConfig,
  RaportConfig,
  RaportInput,
} from '../src/lib/types';

function makeMember(overrides: Partial<AdminMember> = {}): AdminMember {
  const zeroTs = Timestamp.fromMillis(0);
  return {
    id: overrides.id ?? 'm1',
    code: overrides.code ?? '7K3M-9P2X-4W8Q',
    codeHash: overrides.codeHash ?? 'hash-m1',
    name: overrides.name ?? 'Budi Santoso',
    role: overrides.role ?? 'Staff',
    department: overrides.department ?? 'Human Resources',
    division: overrides.division ?? 'S&R',
    email: overrides.email ?? 'budi@example.com',
    whatsapp: overrides.whatsapp ?? '',
    kategori: overrides.kategori ?? 'staf',
    eventIds: overrides.eventIds ?? ['ev-ap1', 'ev-gtg'],
    joinDate: overrides.joinDate ?? '',
    active: overrides.active ?? true,
    createdAt: zeroTs,
    updatedAt: zeroTs,
  };
}

const period: Period = {
  id: 'p1',
  name: 'Q1 2026',
  isOpen: true,
  deadline: '',
  questions: [],
  questionItems: [],
  openQuestion: '',
  memberCount: 1,
  assignmentCount: 0,
};

const events: AttendanceEvent[] = [
  { id: 'ev-ap1', name: 'Aku Pintar 1', type: 'program', order: 1 },
  { id: 'ev-gtg', name: 'GTG', type: 'projek', order: 2 },
];

function testBaseAttendanceSpec() {
  const m = makeMember();
  const meetings: AttendanceMeeting[] = [
    {
      id: 'mt1',
      name: 'AP1 P1',
      date: '2026-01-10',
      order: 1,
      jenis: 'event',
      eventIds: ['ev-ap1'],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: { m1: { attendance: 100, activeness: 80, present: null } },
    },
    {
      id: 'mt2',
      name: 'AP1 P2',
      date: '2026-01-20',
      order: 2,
      jenis: 'event',
      eventIds: ['ev-ap1'],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: {}, // kosong -> 0/0
    },
    {
      id: 'mt3',
      name: 'GTG P1',
      date: '2026-01-25',
      order: 3,
      jenis: 'event',
      eventIds: ['ev-gtg'],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: { m1: { attendance: 100, activeness: 90, present: null } },
    },
    {
      id: 'mt4',
      name: 'Bersama Wajib',
      date: '2026-02-01',
      order: 4,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: { m1: { attendance: 100, activeness: 90, present: null } },
    },
    {
      id: 'mt5',
      name: 'Bersama Opsional A',
      date: '2026-02-05',
      order: 5,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'tidak_wajib',
      includeDirman: false,
      status: 'selesai',
      entries: { m1: { attendance: null, activeness: null, present: true } },
    },
    {
      id: 'mt6',
      name: 'Bersama Opsional B',
      date: '2026-02-10',
      order: 6,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'tidak_wajib',
      includeDirman: false,
      status: 'selesai',
      entries: { m1: { attendance: null, activeness: null, present: false } },
    },
  ];

  const detail = computeAttendanceFromMeetings({ member: m, events, meetings });
  assert.equal(detail.countedCount, 5);
  assert.equal(detail.attendanceAvg, 80);
  assert.equal(detail.activenessAvg, 72);
  assert.equal(detail.componentScore, 76);
  console.log('✓ Spec dasar kehadiran & keaktifan (80,00 / 72,00 / 76,00)');
}

function testC1JoinDate() {
  const m = makeMember({ joinDate: '2026-02-01' });
  const meetings: AttendanceMeeting[] = [
    {
      id: 'mt-before',
      name: 'Sebelum Gabung',
      date: '2026-01-15',
      order: 1,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: {}, // kosong, harus diabaikan karena sebelum joinDate
    },
    {
      id: 'mt-same',
      name: 'Tepat Gabung',
      date: '2026-02-01',
      order: 2,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: { m1: { attendance: 100, activeness: 80, present: null } },
    },
    {
      id: 'mt-after',
      name: 'Setelah Gabung',
      date: '2026-02-10',
      order: 3,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: { m1: { attendance: 80, activeness: 60, present: null } },
    },
  ];

  const detail = computeAttendanceFromMeetings({ member: m, events, meetings });
  assert.equal(detail.countedCount, 2);
  assert.equal(detail.attendanceAvg, 90);
  assert.equal(detail.activenessAvg, 70);
  assert.equal(detail.componentScore, 80);

  const items = detail.groups.flatMap((g) => g.items);
  const beforeItem = items.find((i) => i.meetingId === 'mt-before');
  assert.ok(beforeItem);
  assert.equal(beforeItem.counted, false);
  assert.equal(beforeItem.excluded, true);
  assert.equal(beforeItem.excludedReason, 'before_join');

  // Kosong berarti sejak awal
  const mEarly = makeMember({ joinDate: '' });
  const earlyDetail = computeAttendanceFromMeetings({ member: mEarly, events, meetings });
  assert.equal(earlyDetail.countedCount, 3);
  assert.equal(earlyDetail.attendanceAvg, 60);
  console.log('✓ C1 joinDate (pertemuan sebelum gabung diabaikan, kosong = sejak awal)');
}

function testC2Excluded() {
  const m = makeMember();
  const meetings: AttendanceMeeting[] = [
    {
      id: 'mt1',
      name: 'Wajib Normal',
      date: '2026-01-10',
      order: 1,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: { m1: { attendance: 100, activeness: 80, present: null } },
    },
    {
      id: 'mt2',
      name: 'Wajib Dikecualikan',
      date: '2026-01-20',
      order: 2,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: { m1: { attendance: null, activeness: null, present: null, excluded: true } },
    },
    {
      id: 'mt3',
      name: 'Wajib Kosong (0)',
      date: '2026-01-30',
      order: 3,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: {},
    },
  ];

  const detail = computeAttendanceFromMeetings({ member: m, events, meetings });
  assert.equal(detail.countedCount, 2);
  assert.equal(detail.attendanceAvg, 50);
  assert.equal(detail.activenessAvg, 40);
  assert.equal(detail.componentScore, 45);

  const items = detail.groups.flatMap((g) => g.items);
  const exItem = items.find((i) => i.meetingId === 'mt2');
  assert.ok(exItem);
  assert.equal(exItem.excluded, true);
  assert.equal(exItem.excludedReason, 'excluded');
  assert.equal(exItem.counted, false);
  console.log('✓ C2 excluded per anggota per pertemuan (tidak dihitung, alasan excluded)');
}

function testC3UnfilledMandatory() {
  const m1 = makeMember({ id: 'm1', name: 'Budi', joinDate: '2026-01-15' });
  const m2 = makeMember({ id: 'm2', name: 'Siti', joinDate: '' });
  const meetings: AttendanceMeeting[] = [
    {
      id: 'mt-early',
      name: 'P1 Sebelum Gabung Budi',
      date: '2026-01-10',
      order: 1,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: {
        m2: { attendance: 90, activeness: null, present: null }, // Siti kurang keaktifan
      },
    },
    {
      id: 'mt-main',
      name: 'P2 Utama',
      date: '2026-02-01',
      order: 2,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'selesai',
      entries: {
        m1: { attendance: null, activeness: null, present: null, excluded: true }, // C2 dikecualikan
        m2: { attendance: null, activeness: null, present: null }, // Siti kosong semua
      },
    },
    {
      id: 'mt-opt',
      name: 'P3 Opsional',
      date: '2026-02-05',
      order: 3,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'tidak_wajib',
      includeDirman: false,
      status: 'selesai',
      entries: {},
    },
    {
      id: 'mt-draft',
      name: 'P4 Draf',
      date: '2026-02-10',
      order: 4,
      jenis: 'bersama',
      eventIds: [],
      sifat: 'wajib',
      includeDirman: false,
      status: 'draf',
      entries: {},
    },
  ];

  const unfilled = getUnfilledMandatoryMeetings({ members: [m1, m2], meetings });
  assert.equal(unfilled.length, 2);
  assert.deepEqual(
    unfilled.map((u) => ({
      memberId: u.memberId,
      meetingId: u.meetingId,
      att: u.missingAttendance,
      act: u.missingActiveness,
    })),
    [
      { memberId: 'm2', meetingId: 'mt-early', att: false, act: true },
      { memberId: 'm2', meetingId: 'mt-main', att: true, act: true },
    ]
  );
  console.log('✓ C3 unfilled mandatory list (mengabaikan C1, C2, tidak wajib, dan draf)');
}

function testC4MissingComponentMode() {
  const m = makeMember();
  // Hanya punya KPI = 90; Kehadiran & Peer kosong
  const input: RaportInput = {
    memberId: m.id,
    kpiScore: 90,
    kpiNote: '',
    attendanceScore: null,
    activenessScore: null,
    updatedAt: Timestamp.fromMillis(0),
  };

  // Equal weights — divide_filled -> 90 / 1 = 90
  const cfgEqualFilled: RaportConfig = {
    ...DEFAULT_RAPORT_CONFIG,
    useEqualWeights: true,
    missingComponentMode: 'divide_filled',
  };
  const r1 = computeRaportForMember({
    member: m,
    period,
    input,
    assignments: [],
    responses: [],
    config: cfgEqualFilled,
    events: [],
    meetings: [],
  });
  assert.equal(r1.finalScore, 90);
  assert.equal(r1.missingComponentMode, 'divide_filled');

  // Equal weights — divide_3 -> (90 + 0 + 0) / 3 = 30
  const cfgEqualDivide3: RaportConfig = {
    ...DEFAULT_RAPORT_CONFIG,
    useEqualWeights: true,
    missingComponentMode: 'divide_3',
  };
  const r2 = computeRaportForMember({
    member: m,
    period,
    input,
    assignments: [],
    responses: [],
    config: cfgEqualDivide3,
    events: [],
    meetings: [],
  });
  assert.equal(r2.finalScore, 30);
  assert.equal(r2.missingComponentMode, 'divide_3');
  assert.ok(r2.formulaText.includes('0,00'), `Expected 0,00 in formulaText: ${r2.formulaText}`);

  // Custom weights (50/20/30) — divide_filled -> 90
  const cfgCustomFilled: RaportConfig = {
    ...DEFAULT_RAPORT_CONFIG,
    useEqualWeights: false,
    weights: { kpi: 50, attendance: 20, peer: 30 },
    missingComponentMode: 'divide_filled',
  };
  const r3 = computeRaportForMember({
    member: m,
    period,
    input,
    assignments: [],
    responses: [],
    config: cfgCustomFilled,
    events: [],
    meetings: [],
  });
  assert.equal(r3.finalScore, 90);

  // Custom weights (50/20/30) — divide_3 -> 90 * 0.5 + 0 * 0.2 + 0 * 0.3 = 45
  const cfgCustomDivide3: RaportConfig = {
    ...DEFAULT_RAPORT_CONFIG,
    useEqualWeights: false,
    weights: { kpi: 50, attendance: 20, peer: 30 },
    missingComponentMode: 'divide_3',
  };
  const r4 = computeRaportForMember({
    member: m,
    period,
    input,
    assignments: [],
    responses: [],
    config: cfgCustomDivide3,
    events: [],
    meetings: [],
  });
  assert.equal(r4.finalScore, 45);
  assert.ok(r4.formulaText.includes('50,00%'), `Expected 50,00% in formulaText: ${r4.formulaText}`);
  assert.ok(r4.formulaText.includes('0,00'), `Expected 0,00 in formulaText: ${r4.formulaText}`);

  // Semua 3 kosong -> null bahkan saat divide_3
  const rEmpty = computeRaportForMember({
    member: m,
    period,
    input: undefined,
    assignments: [],
    responses: [],
    config: cfgCustomDivide3,
    events: [],
    meetings: [],
  });
  assert.equal(rEmpty.finalScore, null);
  console.log('✓ C4 missingComponentMode (divide_filled vs divide_3, bobot sama & kustom, serta semua kosong)');
}

function testCopyCodeUrlAndValidation() {
  const sampleCode = '7K3M-9P2X-4W8Q';
  const url = buildCopyUrl('https://portal.ifl.org/', sampleCode);
  const hash = url.slice(url.indexOf('#'));
  assert.equal(parseCopyCodeHash(hash), sampleCode);

  // Tolerant lowercase/spaces/no hyphens
  assert.equal(parseCopyCodeHash('#salin=7k3m%209p2x4w8q'), sampleCode);

  // Reject 5-digit legacy codes
  assert.equal(parseCopyCodeHash('#salin=00101'), '');
  assert.equal(parseCopyCodeHash('#salin=12345'), '');
  assert.equal(isValidMemberCode('00101'), false);
  assert.equal(isValidMemberCode('12345'), false);
  assert.equal(isValidMemberCode(sampleCode), true);
  assert.equal(isValidMemberCode('7k3m9p2x4w8q'), true);
  console.log('✓ CopyCodeDialog + buildCopyUrl round-trip & penolakan kode 5 digit');
}

function testDeadlineWibLock() {
  assert.equal(deadlineDateToWibDate(''), null);
  const d = deadlineDateToWibDate('2026-12-31');
  assert.ok(d instanceof Date);
  // 2026-12-31T23:59:59+07:00 == 2026-12-31T16:59:59Z
  assert.equal(d.toISOString(), '2026-12-31T16:59:59.000Z');

  assert.equal(
    isPeriodClosedNow({ isOpen: true, deadline: '' }, Date.UTC(2026, 5, 1)),
    false
  );
  assert.equal(
    isPeriodClosedNow({ isOpen: false, deadline: '' }, Date.UTC(2026, 5, 1)),
    true
  );
  assert.equal(
    isPeriodClosedNow(
      { isOpen: true, deadline: '2026-12-31' },
      Date.parse('2026-12-31T16:59:58.000Z')
    ),
    false
  );
  assert.equal(
    isPeriodClosedNow(
      { isOpen: true, deadline: '2026-12-31' },
      Date.parse('2026-12-31T17:00:00.000Z')
    ),
    true
  );
  console.log('✓ Tenggat otomatis WIB (23:59:59+07:00) & status Sudah ditutup');
}

function testCsvFormulaNeutralization() {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('@cmd'), "'@cmd");
  assert.equal(escapeCsvCell('\tfoo'), "'\tfoo");
  assert.equal(escapeCsvCell('+FORMULA()'), "'+FORMULA()");
  assert.equal(escapeCsvCell('-cmd'), "'-cmd");

  // Numbers & phone numbers remain clean
  assert.equal(escapeCsvCell('-12.5'), '-12.5');
  assert.equal(escapeCsvCell('+5'), '+5');
  assert.equal(escapeCsvCell('+6281234567890'), '+6281234567890');

  // Round-trip through parseCsvMatrix / unescapeCsvFormulaPrefix
  assert.equal(unescapeCsvFormulaPrefix("'=SUM(A1:A2)"), '=SUM(A1:A2)');
  assert.equal(unescapeCsvFormulaPrefix("'-cmd"), '-cmd');
  const csv = `catatan,telepon\n${escapeCsvCell('=1+1')},${escapeCsvCell('+6281234567890')}\n`;
  const matrix = parseCsvMatrix(csv);
  assert.deepEqual(matrix.headers, ['catatan', 'telepon']);
  assert.equal(matrix.rows[0][0], '=1+1');
  assert.equal(matrix.rows[0][1], '+6281234567890');
  console.log('✓ escapeCsvCell netralisasi formula & impor ulang CSV tanpa rusak');
}

function testLoginLogDocId() {
  const hash = 'a'.repeat(64);
  const ts = new Date('2026-12-26T18:30:00.000Z');
  assert.equal(utcDateKey(ts), '2026-12-26');
  const docId = buildLoginLogDocId(hash, ts);
  assert.equal(docId, `${hash}_2026-12-26`);
  assert.match(docId, /^[0-9a-f]{64}_\d{4}-\d{2}-\d{2}$/);
  console.log('✓ Format ID login_logs harian UTC (<64-hex>_YYYY-MM-DD)');
}

function makePublishedRaport(
  member: AdminMember,
  finalScore: number | null,
  incompleteData = false
): PublishedRaport {
  return {
    memberId: member.id,
    codeHash: member.codeHash,
    periodId: 'p1',
    periodName: 'Q1 2026',
    name: member.name,
    role: member.role,
    department: member.department,
    division: member.division,
    hasEmail: true,
    status: 'published',
    version: 1,
    kpiScore: finalScore,
    attendanceRaw: finalScore,
    activenessRaw: finalScore,
    attendanceComponent: finalScore,
    peerRawMean: finalScore !== null ? finalScore / 20 : null,
    peerScore: finalScore,
    peerRaterCount: 3,
    peerExpectedCount: 3,
    peerItemAverages: [],
    configuredWeights: { kpi: 33.33, attendance: 33.33, peer: 33.34 },
    normalizedWeights: { kpi: 33.33, attendance: 33.33, peer: 33.34 },
    useEqualWeights: true,
    incompleteData,
    missingComponents: incompleteData ? ['Peer Assessment'] : [],
    formulaText: '',
    finalScore,
    grade: 'A',
    gradeThresholds: [],
    belowThresholdLabel: 'D',
    superiorNote: '',
    peerMessages: [],
    driveLinks: { kpiUrl: '', attendanceUrl: '' },
    logoDataUrl: '',
    organizationName: 'IFL',
    publishedBy: 'supervision.ifl@gmail.com',
  };
}

function testLevelDetectionStrict() {
  assert.equal(detectMemberLevel('Executive Director'), 'Executive Director');
  assert.equal(detectMemberLevel('Direktur Eksekutif'), 'Executive Director');
  assert.equal(detectMemberLevel('Direktur Program'), 'Direktur');
  assert.equal(detectMemberLevel('Director of HR'), 'Direktur');
  assert.equal(detectMemberLevel('Manajer Supervision & Recruitment'), 'Manajer');
  assert.equal(detectMemberLevel('Head of Media'), 'Manajer');
  assert.equal(detectMemberLevel('Staff Finance'), 'Staff');
  assert.equal(detectMemberLevel('Staf Operasional'), 'Staff');
  // Tidak dikenali -> jangan tebak!
  assert.equal(detectMemberLevel('Koordinator Khusus'), '');
  assert.equal(detectMemberLevel('Volunteer'), '');
  assert.equal(detectMemberLevel(''), '');
  console.log('✓ Peringkat: deteksi level otomatis tanpa menebak jabatan tak dikenal');
}

function testRankingsCoreCategoriesAndRules() {
  const ed = makeMember({
    id: 'ed1',
    codeHash: 'h-ed1',
    name: 'Ayu ED',
    role: 'Executive Director',
    department: 'Executive',
  });
  const d1 = makeMember({
    id: 'd1',
    codeHash: 'h-d1',
    name: 'Dina Dir',
    role: 'Direktur Program',
    department: 'HRD',
  });
  const m1 = makeMember({
    id: 'man1',
    codeHash: 'h-man1',
    name: 'Raka Mgr',
    role: 'Manajer S&R',
    department: 'HRD',
  });
  const s1 = makeMember({
    id: 'st1',
    codeHash: 'h-st1',
    name: 'Budi Staff HRD',
    role: 'Staff HRD',
    department: 'HRD',
  });
  const s2 = makeMember({
    id: 'st2',
    codeHash: 'h-st2',
    name: 'Citra Staff HRD',
    role: 'Staff HRD',
    department: 'HRD',
  });
  const s3 = makeMember({
    id: 'st3',
    codeHash: 'h-st3',
    name: 'Eka Staff Media',
    role: 'Staff Media',
    department: 'Media',
  });
  const sInc = makeMember({
    id: 'st-inc',
    codeHash: 'h-st-inc',
    name: 'Fajar Incomplete',
    role: 'Staff Media',
    department: 'Media',
  });
  const td = makeMember({
    id: 'td1',
    codeHash: 'h-td1',
    name: 'Gina NonDinilai',
    role: 'Staff Media',
    department: 'Media',
    kategori: 'tidak_dinilai',
  });

  const members = [ed, d1, m1, s1, s2, s3, sInc, td];
  const publishedMap: Record<string, PublishedRaport> = {
    [ed.codeHash]: makePublishedRaport(ed, 95),
    [d1.codeHash]: makePublishedRaport(d1, 90),
    [m1.codeHash]: makePublishedRaport(m1, 90), // SERI dengan d1!
    [s1.codeHash]: makePublishedRaport(s1, 80),
    [s2.codeHash]: makePublishedRaport(s2, 70),
    [s3.codeHash]: makePublishedRaport(s3, 88),
    [sInc.codeHash]: makePublishedRaport(sInc, 99, true), // incomplete!
    [td.codeHash]: makePublishedRaport(td, 100), // tidak_dinilai!
  };

  // 1) Rumus all_members
  const cAll = computeRankings({
    members,
    publishedByCodeHash: publishedMap,
    config: { ...DEFAULT_RANKING_CONFIG, deptFormula: 'all_members' },
  });

  // Departemen terbaca hanya HRD & Media (2 != 6 -> warning true; Executive tidak masuk!)
  assert.deepEqual(cAll.departments, ['HRD', 'Media']);
  assert.equal(cAll.departmentCountWarning, true);
  assert.equal(cAll.excludedTidakDinilaiCount, 1);

  // Incomplete dipisah dan tidak ikut peringkat default
  assert.equal(cAll.incompleteMembers.length, 1);
  assert.equal(cAll.incompleteMembers[0].memberId, 'st-inc');
  assert.ok(!cAll.anggotaTerbaik.some((x) => x.memberId === 'st-inc'));
  assert.ok(!cAll.anggotaTerbaik.some((x) => x.memberId === 'td1'));

  // Executive Director masuk Anggota Terbaik #1, TAPI tidak masuk Direktur / Staff / Departemen
  assert.equal(cAll.anggotaTerbaik[0].memberId, 'ed1');
  assert.equal(cAll.anggotaTerbaik[0].rank, 1);
  assert.ok(!cAll.direkturTerbaik.some((x) => x.memberId === 'ed1'));
  assert.deepEqual(
    cAll.direkturTerbaik.map((x) => x.memberId),
    ['d1']
  );

  // Nilai seri = peringkat sama (1, 2, 2, 4)
  assert.deepEqual(
    cAll.anggotaTerbaik.map((x) => ({ id: x.memberId, rank: x.rank, tie: x.isTie })),
    [
      { id: 'ed1', rank: 1, tie: false },
      { id: 'd1', rank: 2, tie: true },
      { id: 'man1', rank: 2, tie: true },
      { id: 'st3', rank: 4, tie: false },
      { id: 'st1', rank: 5, tie: false },
      { id: 'st2', rank: 6, tie: false },
    ]
  );

  // Staff Terbaik: 1 tertinggi per departemen (HRD -> st1 (80), Media -> st3 (88))
  assert.deepEqual(
    cAll.staffTerbaik.map((x) => ({ dept: x.department, id: x.memberId, rank: x.rank })),
    [
      { dept: 'Media', id: 'st3', rank: 1 },
      { dept: 'HRD', id: 'st1', rank: 2 },
    ]
  );

  // HRD all_members = (90 + 90 + 80 + 70) / 4 = 82.5; Media = 88
  const hrdAll = cAll.departemenTerbaik.find((d) => d.department === 'HRD');
  assert.ok(hrdAll);
  assert.equal(hrdAll.score, 82.5);

  // 2) Rumus split_staff_dirman: HRD = avg(avg(90,90)=90, avg(80,70)=75) = 82.5 -> mari bedakan skor
  const publishedSplit: Record<string, PublishedRaport> = {
    ...publishedMap,
    [s2.codeHash]: makePublishedRaport(s2, 60),
  };
  // HRD all_members = (90 + 90 + 80 + 60) / 4 = 80
  // HRD split = avg(avg(90,90)=90, avg(80,60)=70) = 80 — pakai 1 staff + 2 dirman biar beda!
  const cSplitAll = computeRankings({
    members: [d1, m1, s1],
    publishedByCodeHash: publishedSplit,
    config: { ...DEFAULT_RANKING_CONFIG, deptFormula: 'all_members' },
  });
  const cSplitFormula = computeRankings({
    members: [d1, m1, s1],
    publishedByCodeHash: publishedSplit,
    config: { ...DEFAULT_RANKING_CONFIG, deptFormula: 'split_staff_dirman' },
  });
  // (90 + 90 + 80) / 3 = 86.6666... -> truncate2 = 86.66
  assert.equal(cSplitAll.departemenTerbaik[0].score, 86.66);
  // avg(avg(90,90)=90, avg(80)=80) = 85
  assert.equal(cSplitFormula.departemenTerbaik[0].score, 85);

  // Uji truncate2 pada split_staff_dirman (staffAvg = (80+80+82)/3 = 80.6666 -> 80.66, dirmanAvg = 90 -> (80.66+90)/2 = 85.33)
  const sExtra = makeMember({
    id: 'st-extra',
    codeHash: 'h-st-extra',
    name: 'Extra Staff HRD',
    role: 'Staff HRD',
    department: 'HRD',
  });
  const cSplitTrunc = computeRankings({
    members: [d1, s1, s2, sExtra],
    publishedByCodeHash: {
      [d1.codeHash]: makePublishedRaport(d1, 90),
      [s1.codeHash]: makePublishedRaport(s1, 80),
      [s2.codeHash]: makePublishedRaport(s2, 80),
      [sExtra.codeHash]: makePublishedRaport(sExtra, 82),
    },
    config: { ...DEFAULT_RANKING_CONFIG, deptFormula: 'split_staff_dirman' },
  });
  assert.equal(cSplitTrunc.departemenTerbaik[0].staffAvg, 80.66);
  assert.equal(cSplitTrunc.departemenTerbaik[0].dirmanAvg, 90);
  assert.equal(cSplitTrunc.departemenTerbaik[0].score, 85.33);

  // 3) Manual override + pemotongan data top3 & showScores: false
  const manualCfg: RankingConfig = {
    ...DEFAULT_RANKING_CONFIG,
    displayMode: 'top3',
    showScores: false,
    categoryOverrides: {
      staff_terbaik: {
        staffWinnersByDept: { HRD: 'st2' },
        note: 'Pilihan juri',
      },
      anggota_terbaik: {
        orderedIds: ['st1', 'ed1', 'd1', 'man1', 'st3', 'st2'],
        note: 'Urutan manual',
      },
    },
  };
  const cManual = computeRankings({
    members,
    publishedByCodeHash: publishedMap,
    config: manualCfg,
  });
  assert.equal(cManual.hasAnyManualOverride, true);
  assert.equal(cManual.anggotaTerbaik[0].memberId, 'st1');
  assert.equal(cManual.anggotaTerbaik[0].isManual, true);
  assert.ok(cManual.staffTerbaik.some((x) => x.department === 'HRD' && x.memberId === 'st2' && x.isManual));

  // Snapshot anggota yang dikirim ke perangkat:
  // - top3 memotong baris rank > 3
  // - showScores: false MENGHAPUS key `score` sepenuhnya
  const snap = buildPublishedMemberRankingSnapshot({
    periodId: 'p1',
    periodName: 'Q1 2026',
    member: s2, // rank #6 di urutan manual
    computed: cManual,
    config: manualCfg,
    publishedBy: 'supervision.ifl@gmail.com',
  });
  assert.equal(snap.categories.anggota_terbaik.length, 3);
  for (const row of snap.categories.anggota_terbaik) {
    assert.equal('score' in row, false, 'score must NOT be sent when showScores is false');
  }
  assert.equal(snap.ownSummary.anggotaRank, 6);
  assert.equal('anggotaScore' in snap.ownSummary, false);

  console.log('✓ Peringkat: 5 kategori, nilai seri, ED, incomplete, 2 rumus dept, override manual, & pemotongan top3/showScores');
}

function testIncludeAllRankingsRule() {
  const ed = makeMember({ id: 'ed', codeHash: 'h-ed', name: 'ED', role: 'Executive Director', department: '', level: 'Executive Director' });
  const excluded = makeMember({ id: 'ex', codeHash: 'h-ex', name: 'Excluded', department: 'HRD', role: 'Staff', level: 'Staff' });
  const inc = makeMember({ id: 'inc', codeHash: 'h-inc', name: 'Incomplete', department: 'HRD', role: 'Staff', level: 'Staff' });
  const incNull = makeMember({ id: 'null', codeHash: 'h-null', name: 'NoScore', department: 'HRD', role: 'Staff', level: 'Staff' });
  const td = makeMember({ id: 'td', codeHash: 'h-td', name: 'TidakDinilai', department: 'HRD', role: 'Staff', level: 'Staff', kategori: 'tidak_dinilai' });

  const publishedMap: Record<string, PublishedRaport> = {
    'h-ed': makePublishedRaport(ed, 95, true),
    'h-ex': makePublishedRaport(excluded, 88, false),
    'h-inc': makePublishedRaport(inc, 75, true),
    'h-null': { ...makePublishedRaport(incNull, 0, true), finalScore: null },
    'h-td': makePublishedRaport(td, 99, false),
  };

  const cfg: RankingConfig = {
    ...DEFAULT_RANKING_CONFIG,
    memberOverrides: {
      ex: { excluded: true, note: 'test' },
    },
  };

  const candidates = getIncludeAllCandidates({
    members: [ed, excluded, inc, incNull, td],
    publishedByCodeHash: publishedMap,
    config: cfg,
  });

  const candidateIds = candidates.map((c) => c.memberId).sort();
  assert.deepEqual(candidateIds, ['ed', 'ex', 'inc']);

  const nextCfg = applyIncludeAllOverrides(cfg, candidates);
  const computed = computeRankings({
    members: [ed, excluded, inc, incNull, td],
    publishedByCodeHash: publishedMap,
    config: nextCfg,
  });

  // Semua 3 kandidat masuk Anggota Terbaik, tidak_dinilai & null score tetap tidak masuk
  assert.deepEqual(
    computed.anggotaTerbaik.map((x) => x.memberId),
    ['ed', 'ex', 'inc']
  );
  // ED tetap HANYA di Anggota Terbaik (bukan Direktur, Staff, atau Departemen)
  assert.equal(computed.direkturTerbaik.length, 0);
  assert.equal(computed.departemenTerbaik[0].memberCount, 2);

  console.log('✓ Ikutkan Semua: menyertakan dikecualikan/belum lengkap bernilai akhir, tidak_dinilai & null tetap dikecualikan, ED tetap hanya di Anggota Terbaik');
}

function testKpiNameNormalizationAndMatching() {
  assert.equal(normalizeMemberName("  Siti   Nur\u2019aini  \u201CPro\u201D "), `siti nur'aini "pro"`);

  const m1 = makeMember({ id: 'h1', code: 'AAAA-BBBB-CCCC', name: "Siti Nur'aini", department: 'HRD' });
  const m2 = makeMember({ id: 'h2', code: 'DDDD-EEEE-FFFF', name: 'Budi Santoso', department: 'HRD' });
  const m3 = makeMember({ id: 'h3', code: 'GGGG-HHHH-JJJJ', name: 'Budi Santoso', department: 'HRD' }); // ganda dalam dept
  const m4 = makeMember({ id: 'm1', code: 'KKKK-LLLL-MMMM', name: 'Rina Media', department: 'Media' });
  const m5 = makeMember({ id: 'm2', code: 'NNNN-PPPP-QQQQ', name: 'Dedi Ganda', department: 'HRD' });
  const m6 = makeMember({ id: 'm3', code: 'RRRR-SSSS-TTTT', name: 'Dedi Ganda', department: 'Media' }); // ganda lintas dept
  const all = [m1, m2, m3, m4, m5, m6];

  // Cocok nama beda spasi ganda, huruf besar, dan tanda petik keriting
  const okName = matchMemberForDepartment({
    rawCode: '',
    rawName: '  SITI   NUR\u2019AINI ',
    allMembers: all,
    selectedDepartment: 'HRD',
  });
  assert.equal(okName.member?.id, 'h1');
  assert.equal(okName.error, undefined);

  // Prioritas kode untuk membedakan nama ganda
  const okCode = matchMemberForDepartment({
    rawCode: 'dddd-eeee-ffff',
    rawName: 'Budi Santoso',
    allMembers: all,
    selectedDepartment: 'HRD',
  });
  assert.equal(okCode.member?.id, 'h2');

  // Nama tidak dikenal
  const unknown = matchMemberForDepartment({
    rawCode: '',
    rawName: 'Orang Asing',
    allMembers: all,
    selectedDepartment: 'HRD',
  });
  assert.ok(unknown.error?.includes('tidak dikenal'));

  // Nama ganda dalam departemen
  const dupInDept = matchMemberForDepartment({
    rawCode: '',
    rawName: 'Budi Santoso',
    allMembers: all,
    selectedDepartment: 'HRD',
  });
  assert.ok(dupInDept.error?.includes('ganda di departemen'));

  // Nama ganda lintas departemen
  const dupCross = matchMemberForDepartment({
    rawCode: '',
    rawName: 'Dedi Ganda',
    allMembers: all,
    selectedDepartment: 'HRD',
  });
  assert.ok(dupCross.error?.includes('lintas departemen'));

  // Anggota departemen lain ditolak
  const wrongDept = matchMemberForDepartment({
    rawCode: '',
    rawName: 'Rina Media',
    allMembers: all,
    selectedDepartment: 'HRD',
  });
  assert.ok(wrongDept.error?.includes('berasal dari departemen'));

  console.log('✓ KPI: normalisasi nama & pencocokan per departemen (kode prioritas, ganda, lintas dept, tak dikenal)');
}

function testKpiSummaryMergeNonDestructiveAndDetailProtection() {
  const m1 = makeMember({ id: 'h1', code: 'AAAA-BBBB-CCCC', name: 'Ani HRD', department: 'HRD' });
  const m2 = makeMember({ id: 'h2', code: 'DDDD-EEEE-FFFF', name: 'Bima HRD', department: 'HRD' });
  const mOther = makeMember({ id: 'm1', code: 'GGGG-HHHH-JJJJ', name: 'Cici Media', department: 'Media' });

  const existingInputs: Record<string, RaportInput> = {
    h1: {
      memberId: 'h1',
      kpiScore: 80,
      kpiMonthly: { '2026-10': 85, '2026-11': 75 },
      kpiDetailMonths: ['2026-10'],
      kpiNote: 'Catatan lama tetap aman',
      attendanceScore: null,
      activenessScore: null,
    },
  };
  const existingDetails: Record<string, KpiMemberDetails> = {
    h1: {
      memberId: 'h1',
      months: {
        '2026-10': {
          monthKey: '2026-10',
          kpi: { key: 'kpi', title: 'Key Performance Indicators', bobotKomponen: '50%', rows: [], total: null },
          competences: { key: 'competences', title: 'Competences', bobotKomponen: '30%', rows: [], total: null },
          attendance: { key: 'attendance', title: 'Attendance', bobotKomponen: '20%', rows: [], total: null },
          grandScoreRaw: '8.5',
          grandScoreLabel: 'Grand Score',
          grandScoreNumeric: 8.5,
          monthlyScore: 85,
        },
      },
    },
  };

  // CSV tanpa kolom kode, sel kpi_nov_2026 & catatan_atasan kosong, ada konflik di 2026-10
  const csv = [
    'nama,kpi_okt_2026,kpi_nov_2026,catatan_atasan',
    'Ani HRD,70,,',
    'Cici Media,90,90,Salah dept',
  ].join('\n');

  const preview = parseAndValidateKpiSummaryCsv({
    rawText: csv,
    allMembers: [m1, m2, mOther],
    selectedDepartment: 'HRD',
    periodName: 'Q4 2026',
    existingInputs,
    existingDetails,
  });

  assert.equal(preview.matchedCount, 1);
  assert.equal(preview.missingMembers.length, 1);
  assert.equal(preview.missingMembers[0].id, 'h2'); // Bima HRD tidak ada di CSV
  assert.equal(preview.errorCount, 1); // Cici Media lintas dept
  assert.equal(preview.detailConflicts.length, 1);
  assert.equal(preview.detailConflicts[0].monthKey, '2026-10');

  // Merge TANPA konfirmasi timpa -> 2026-10 (detail), 2026-11 (kosong), dan catatan lama tetap terjaga
  const safeMerge = mergeSummaryKpiInput({
    row: preview.rows[0],
    prev: existingInputs.h1,
    overwriteDetailMonths: false,
    existingDetailMonths: ['2026-10'],
  });
  assert.equal(safeMerge.kpiMonthly['2026-10'], 85);
  assert.equal(safeMerge.kpiMonthly['2026-11'], 75);
  assert.equal(safeMerge.kpiNote, 'Catatan lama tetap aman');
  assert.deepEqual(safeMerge.kpiDetailMonths, ['2026-10']);

  // Merge DENGAN konfirmasi timpa -> 2026-10 ditimpa, 2026-11 & catatan tetap aman
  const overwriteMerge = mergeSummaryKpiInput({
    row: preview.rows[0],
    prev: existingInputs.h1,
    overwriteDetailMonths: true,
    existingDetailMonths: ['2026-10'],
  });
  assert.equal(overwriteMerge.kpiMonthly['2026-10'], 70);
  assert.equal(overwriteMerge.kpiMonthly['2026-11'], 75);
  assert.equal(overwriteMerge.kpiNote, 'Catatan lama tetap aman');
  assert.equal(overwriteMerge.kpiScore, 72.5);
  assert.deepEqual(overwriteMerge.overwrittenDetailMonths, ['2026-10']);

  console.log('✓ KPI ringkas: impor non-destruktif, perlindungan bulan ber-rincian, & daftar anggota dept yang belum ada');
}

function testKpiDetailCsvParsingAndGrandScore() {
  // Grand Score: 0 -> 0, blank -> null (tidak dihitung), 8.45 -> 84.50
  assert.deepEqual(parseGrandScore('0'), { value: 0 });
  assert.deepEqual(parseGrandScore('   '), { value: null });
  assert.equal(grandScoreToMonthlyKpi(0), 0);
  assert.equal(grandScoreToMonthlyKpi(null), null);
  assert.equal(grandScoreToMonthlyKpi(8.45), 84.5);

  const m1 = makeMember({ id: 'h1', name: "Ani Nur'aini", department: 'HRD' });
  const m2 = makeMember({ id: 'h2', name: 'Budi HRD', department: 'HRD' });

  const csv = [
    'nama,bulan,komponen,bobot_komponen,tipe,item,uraian,bobot_item,goals,achieved,skor,status_hadir',
    '"Ani   Nur\u2019aini",2026-10,Key Performance Indicators,50%,rincian,"KPI 1, ""Utama""","Baris 1\nBaris 2, lengkap",,100%,95%,9.5,',
    'Ani Nur\'aini,2026-10,Key Performance Indicators,50%,total,Total KPI,,,,95%,4.75,',
    'Ani Nur\'aini,2026-10,Competences,30%,rincian,Komunikasi,Aktif di rapat,15%,4,4,8,',
    'Ani Nur\'aini,2026-10,Competences,30%,total,Total Competences,,,,4,2.40,',
    'Ani Nur\'aini,2026-10,Attendance,20%,rincian,Rapat Umum,,,,, ,Present',
    'Ani Nur\'aini,2026-10,Attendance,20%,rincian,Evaluasi,,,,, ,Excused',
    'Ani Nur\'aini,2026-10,Attendance,20%,total,Total Attendance,,,,,1.30,',
    'Ani Nur\'aini,2026-10,Grand Score,,total,Grand Score,,,,,8.45,',
    // Grand Score = 0 harus tetap terhitung 0 (bukan null!)
    'Budi HRD,2026-10,Grand Score,,total,Grand Score,,,,,0,',
    // Grand Score kosong -> monthlyScore null (tidak ikut rata-rata)
    'Budi HRD,2026-11,Grand Score,,total,Grand Score,,,,,,',
  ].join('\n');

  const existingDetails: Record<string, KpiMemberDetails> = {
    h1: {
      memberId: 'h1',
      months: {
        '2026-10': {
          monthKey: '2026-10',
          kpi: { key: 'kpi', title: 'KPI', bobotKomponen: '50%', rows: [], total: null },
          competences: { key: 'competences', title: 'Competences', bobotKomponen: '30%', rows: [], total: null },
          attendance: { key: 'attendance', title: 'Attendance', bobotKomponen: '20%', rows: [], total: null },
          grandScoreRaw: '7.00',
          grandScoreLabel: 'Grand Score',
          grandScoreNumeric: 7,
          monthlyScore: 70,
        },
        '2026-09': {
          monthKey: '2026-09',
          kpi: { key: 'kpi', title: 'KPI', bobotKomponen: '50%', rows: [], total: null },
          competences: { key: 'competences', title: 'Competences', bobotKomponen: '30%', rows: [], total: null },
          attendance: { key: 'attendance', title: 'Attendance', bobotKomponen: '20%', rows: [], total: null },
          grandScoreRaw: '8.00',
          grandScoreLabel: 'Grand Score',
          grandScoreNumeric: 8,
          monthlyScore: 80,
        },
      },
    },
  };

  const res = parseAndValidateKpiDetailCsv({
    rawText: csv,
    allMembers: [m1, m2],
    selectedDepartment: 'HRD',
    existingInputs: {},
    existingDetails,
  });

  assert.equal(res.errorCount, 0, JSON.stringify(res.allErrors));
  assert.equal(res.matchedCount, 2);
  assert.equal(res.entries.length, 3);

  const aniOct = res.entries.find((e) => e.memberId === 'h1' && e.monthKey === '2026-10');
  assert.ok(aniOct);
  assert.equal(aniOct.isReplace, true);
  assert.equal(aniOct.oldMonthlyScore, 70);
  assert.equal(aniOct.newMonthlyScore, 84.5);
  assert.equal(aniOct.detail.grandScoreRaw, '8.45');
  assert.equal(aniOct.detail.kpi.rows[0].item, 'KPI 1, "Utama"');
  assert.equal(aniOct.detail.kpi.rows[0].uraian, 'Baris 1\nBaris 2, lengkap');
  assert.equal(aniOct.detail.kpi.total?.skor, '4.75');
  assert.equal(aniOct.detail.competences.rows[0].bobotItem, '15%');
  assert.equal(aniOct.detail.attendance.rows[0].statusHadir, 'Present');
  assert.equal(aniOct.detail.attendance.rows[1].statusHadir, 'Excused');

  const budiOct = res.entries.find((e) => e.memberId === 'h2' && e.monthKey === '2026-10');
  assert.ok(budiOct);
  assert.equal(budiOct.isReplace, false);
  assert.equal(budiOct.detail.grandScoreRaw, '0');
  assert.equal(budiOct.detail.grandScoreNumeric, 0);
  assert.equal(budiOct.newMonthlyScore, 0);

  const budiNov = res.entries.find((e) => e.memberId === 'h2' && e.monthKey === '2026-11');
  assert.ok(budiNov);
  assert.equal(budiNov.detail.grandScoreNumeric, null);
  assert.equal(budiNov.newMonthlyScore, null);

  // Matriks status departemen × bulan membedakan Rincian (R) vs Ringkas (S)
  const matrix = buildDepartmentKpiStatusMatrix({
    members: [m1, m2],
    periodName: 'Q4 2026',
    inputs: {
      h1: {
        memberId: 'h1',
        kpiScore: 80,
        kpiMonthly: { '2026-10': 84.5, '2026-11': 76 },
        kpiDetailMonths: ['2026-10'],
        kpiNote: '',
        attendanceScore: null,
        activenessScore: null,
      },
      h2: {
        memberId: 'h2',
        kpiScore: 0,
        kpiMonthly: { '2026-10': 0 },
        kpiDetailMonths: [],
        kpiNote: '',
        attendanceScore: null,
        activenessScore: null,
      },
    },
    details: existingDetails,
  });
  assert.equal(matrix.length, 1);
  const octCell = matrix[0].cells.find((c) => c.monthKey === '2026-10');
  const novCell = matrix[0].cells.find((c) => c.monthKey === '2026-11');
  assert.equal(octCell?.detailCount, 1);
  assert.equal(octCell?.summaryOnlyCount, 1);
  assert.equal(octCell?.filledCount, 2);
  assert.equal(novCell?.detailCount, 0);
  assert.equal(novCell?.summaryOnlyCount, 1);

  console.log('✓ KPI rincian CSV: koma/kutip/baris baru verbatim, Grand Score 0 vs kosong, ×10, isReplace, & matriks status dept');
}

function testKpiAttendanceDynamicPerMemberAndIsolated() {
  const m1 = makeMember({ id: 'h1', name: 'Ani HRD', department: 'HRD', division: 'S&R' });
  const m2 = makeMember({ id: 'h2', name: 'Budi HRD', department: 'HRD', division: 'L&D' });
  const csv = [
    'nama,bulan,komponen,bobot_komponen,tipe,item,uraian,bobot_item,goals,achieved,skor,status_hadir',
    'Ani HRD,2026-10,Attendance,20%,rincian,Rapat Departemen HRD 1,,,,, ,Present',
    'Ani HRD,2026-10,Attendance,20%,rincian,Rapat Divisi S&R 1,,,,, ,Excused',
    'Ani HRD,2026-10,Attendance,20%,total,Total Attendance,,,,,1.50,',
    'Ani HRD,2026-10,Grand Score,,total,Grand Score,,,,,8.00,',
    'Budi HRD,2026-10,Attendance,20%,rincian,Rapat Divisi L&D 1,,,,, ,Present',
    'Budi HRD,2026-10,Attendance,20%,total,Total Attendance,,,,,2.00,',
    'Budi HRD,2026-10,Grand Score,,total,Grand Score,,,,,9.00,',
  ].join('\n');

  const res = parseAndValidateKpiDetailCsv({
    rawText: csv,
    allMembers: [m1, m2],
    selectedDepartment: 'HRD',
    existingInputs: {},
  });
  assert.equal(res.errorCount, 0);

  const ani = res.entries.find((e) => e.memberId === 'h1');
  const budi = res.entries.find((e) => e.memberId === 'h2');
  assert.ok(ani && budi);
  assert.deepEqual(
    ani.detail.attendance.rows.map((r) => ({ item: r.item, status: r.statusHadir })),
    [
      { item: 'Rapat Departemen HRD 1', status: 'Present' },
      { item: 'Rapat Divisi S&R 1', status: 'Excused' },
    ]
  );
  // Budi tidak boleh otomatis mendapat kegiatan Ani sebagai Absent
  assert.deepEqual(
    budi.detail.attendance.rows.map((r) => ({ item: r.item, status: r.statusHadir })),
    [{ item: 'Rapat Divisi L&D 1', status: 'Present' }]
  );

  // Perhitungan komponen Kehadiran & Keaktifan (program/projek/event bersama) tidak terpengaruh
  const computed = computeRaportForMember({
    member: budi.memberId === 'h2' ? m2 : m1,
    period,
    input: {
      memberId: 'h2',
      kpiScore: budi.newMonthlyScore,
      kpiMonthly: { '2026-10': budi.newMonthlyScore },
      kpiDetailMonths: ['2026-10'],
      kpiNote: '',
      attendanceScore: 70,
      activenessScore: 60,
    },
    assignments: [],
    responses: [],
    config: DEFAULT_RAPORT_CONFIG,
    events: [],
    meetings: [],
  });
  assert.equal(computed.kpiScore, 90);
  assert.equal(computed.attendanceRaw, 70);
  assert.equal(computed.activenessRaw, 60);
  assert.equal(computed.attendanceComponent, 65);

  console.log('✓ KPI Attendance dept/divisi: dinamis per anggota tanpa auto-Absent & terpisah penuh dari Kehadiran & Keaktifan');
}

function testKpiMessagesIndonesianAndPublishMerge() {
  // Label tampilan Bahasa Indonesia tanpa mengubah nilai tersimpan
  assert.equal(formatMemberLevelId('Executive Director'), 'Direktur Eksekutif');
  assert.equal(formatMemberLevelId('Staff'), 'Staf');
  assert.equal(formatMemberLevelId('Direktur'), 'Direktur');
  assert.equal(formatStatusHadirId('Present'), 'Hadir');
  assert.equal(formatStatusHadirId('Hadir'), 'Hadir');
  assert.equal(formatStatusHadirId('Excused'), 'Izin');
  assert.equal(formatStatusHadirId('Izin'), 'Izin');
  assert.equal(formatStatusHadirId('Absent'), 'Tidak Hadir');
  assert.equal(formatStatusHadirId('Tidak Hadir'), 'Tidak Hadir');

  // Struktur organisasi untuk pencocokan penerima "Bawahan ke Atasan"
  const ed = makeMember({ id: 'ed1', name: 'Raka ED', role: 'Executive Director', department: '', division: '' });
  const dir = makeMember({ id: 'd1', name: 'Dina Dir', role: 'Direktur HRD', department: 'HRD', division: '' });
  const mgr1 = makeMember({ id: 'mgr1', name: 'Mira Mgr', role: 'Manajer S&R', department: 'HRD', division: 'S&R' });
  const mgr2 = makeMember({ id: 'mgr2', name: 'Miko Mgr', role: 'Manajer L&D', department: 'HRD', division: 'L&D' });
  const staff1 = makeMember({ id: 's1', name: 'Siti Staf', role: 'Staff S&R', department: 'HRD', division: 'S&R' });
  const staffAmb = makeMember({ id: 's2', name: 'Surya Staf', role: 'Staff General', department: 'HRD', division: 'Umum' });
  const all = [ed, dir, mgr1, mgr2, staff1, staffAmb];

  // CSV memakai istilah Indonesia + baris Pesan + pesan tidak memengaruhi skor
  const csv = [
    'nama,bulan,komponen,bobot_komponen,tipe,item,uraian,bobot_item,goals,achieved,skor,status_hadir',
    'Siti Staf,2026-10,Indikator Kinerja Utama (KPI),50%,rincian,KPI 1,Aksi 1,,100%,100%,10,',
    'Siti Staf,2026-10,Kompetensi,30%,rincian,Komunikasi,Baik,100%,5,5,5,',
    'Siti Staf,2026-10,Kehadiran Departemen/Divisi,20%,rincian,Rapat S&R,,,,, ,Hadir',
    'Siti Staf,2026-10,Kehadiran Departemen/Divisi,20%,rincian,Rapat HRD,,,,, ,Izin',
    'Siti Staf,2026-10,Kehadiran Departemen/Divisi,20%,rincian,Rapat Ekstra,,,,, ,Tidak Hadir',
    'Siti Staf,2026-10,Nilai Akhir KPI,,total,Nilai Akhir KPI,,,,,8.75,',
    // Pesan Atasan ke Bawahan -> ditujukan ke pemilik lembar (s1)
    'Siti Staf,2026-10,Pesan,,pesan,Atasan ke Bawahan,"Keep up the good work, Siti!",,,,,',
    // Pesan Bawahan ke Atasan -> otomatis ke mgr1 (Manajer HRD / S&R)
    'Siti Staf,2026-10,Pesan,,pesan,Bawahan ke Atasan,"Terima kasih atas bimbingannya, Kak Mira.",,,,,',
    // Pesan Bawahan ke Atasan ambigu (Surya divisi Umum, ada 2 Manajer di HRD -> harus dipilih admin)
    'Surya Staf,2026-10,Pesan,,pesan,Bawahan ke Atasan,"Mohon arahan untuk kuartal depan.",,,,,',
    'Surya Staf,2026-10,Nilai Akhir KPI,,total,Nilai Akhir KPI,,,,,8.00,',
  ].join('\n');

  const res = parseAndValidateKpiDetailCsv({
    rawText: csv,
    allMembers: all,
    selectedDepartment: 'HRD',
    existingInputs: {},
  });

  assert.equal(res.errorCount, 0, JSON.stringify(res.allErrors));
  const sitiEntry = res.entries.find((e) => e.memberId === 's1');
  const suryaEntry = res.entries.find((e) => e.memberId === 's2');
  assert.ok(sitiEntry && suryaEntry);
  // Pesan tidak ikut dihitung ke nilai KPI
  assert.equal(sitiEntry.newMonthlyScore, 87.5);
  assert.equal(sitiEntry.detail.messages?.length, 2);
  assert.equal(sitiEntry.detail.messages?.[0].recipientMemberId, 's1');
  assert.equal(sitiEntry.detail.messages?.[1].recipientMemberId, 'mgr1');
  assert.equal(sitiEntry.detail.attendance.rows.length, 3);
  assert.equal(formatStatusHadirId(sitiEntry.detail.attendance.rows[0].statusHadir), 'Hadir');
  assert.equal(formatStatusHadirId(sitiEntry.detail.attendance.rows[1].statusHadir), 'Izin');
  assert.equal(formatStatusHadirId(sitiEntry.detail.attendance.rows[2].statusHadir), 'Tidak Hadir');

  // Ambiguous message harus ditandai status='ambiguous' dengan 2 kandidat Manajer HRD
  const ambMsg = res.pendingMessages.find((pm) => pm.sheetOwnerId === 's2');
  assert.ok(ambMsg);
  assert.equal(ambMsg.status, 'ambiguous');
  assert.equal(ambMsg.candidates.length, 2);

  // stripKpiMessagesFromMonths menghapus properti messages agar tidak masuk published_kpi_details
  const stripped = stripKpiMessagesFromMonths({ '2026-10': sitiEntry.detail });
  assert.equal('messages' in stripped['2026-10'], false);

  // collectMergedMessagesForMember mengumpulkan pesan untuk penerima & dedup persis dengan superiorNote
  const detailsMap: Record<string, KpiMemberDetails> = {
    s1: { memberId: 's1', months: { '2026-10': sitiEntry.detail } },
  };
  const mergedForSiti = collectMergedMessagesForMember({
    memberId: 's1',
    kpiDetailsMap: detailsMap,
    superiorNote: '  Keep up the good work, Siti!  ',
    peerMessages: ['Semangat terus Siti!'],
    shuffle: false,
  });
  // Duplikat persis dengan superiorNote hanya muncul sekali
  assert.deepEqual(mergedForSiti, ['Keep up the good work, Siti!', 'Semangat terus Siti!']);

  const mergedForMgr = collectMergedMessagesForMember({
    memberId: 'mgr1',
    kpiDetailsMap: detailsMap,
    shuffle: false,
  });
  assert.deepEqual(mergedForMgr, ['Terima kasih atas bimbingannya, Kak Mira.']);

  // buildPublishedSnapshot menggabungkan & mengosongkan superiorNote pada dokumen terbit
  const computed = computeRaportForMember({
    member: staff1,
    period,
    input: {
      memberId: 's1',
      kpiScore: 87.5,
      kpiMonthly: { '2026-10': 87.5 },
      kpiDetailMonths: ['2026-10'],
      kpiNote: 'Keep up the good work, Siti!',
      attendanceScore: 90,
      activenessScore: 90,
    },
    assignments: [],
    responses: [
      {
        assignmentId: 'a1',
        evaluatorId: 'mgr1',
        evaluateeId: 's1',
        relationship: 'Atasan',
        codeHash: 'a'.repeat(64),
        scores: { q1: 4 },
        comment: 'Hebat dan teliti.',
        submittedAt: Timestamp.fromMillis(1),
      },
    ],
    config: DEFAULT_RAPORT_CONFIG,
    events: [],
    meetings: [],
  });

  const snap = buildPublishedSnapshot({
    computed,
    period,
    config: DEFAULT_RAPORT_CONFIG,
    branding: { organizationName: 'IFL', logoDataUrl: '' },
    publishedBy: 'admin@test.local',
    hasKpiDetails: true,
    extraKpiMessages: collectMergedMessagesForMember({
      memberId: 's1',
      kpiDetailsMap: detailsMap,
      shuffle: false,
    }),
  });

  assert.equal(snap.superiorNote, '');
  assert.deepEqual(
    [...snap.peerMessages].sort(),
    ['Hebat dan teliti.', 'Keep up the good work, Siti!'].sort()
  );

  console.log('✓ Bahasa Indonesia, pesan lembar KPI, pencocokan atasan, strip privasi, dedup superiorNote, & gabung/acak terbit');
}

function testRaportPdfHelpers() {
  // 1. Maksimal 2 desimal tanpa pembulatan ke atas & tanpa nol buntut
  assert.equal(formatMax2TruncId(8.952), '8,95');
  assert.equal(formatMax2TruncId(8.363666667), '8,36');
  assert.equal(formatMax2TruncId(9.002), '9');
  assert.equal(formatMax2TruncId('85.00'), '85');
  assert.equal(formatMax2TruncId('84.50'), '84,5');
  assert.equal(formatMax2TruncId('8,999'), '8,99');
  assert.equal(formatMax2TruncId(0), '0');
  assert.equal(formatMax2TruncId('Target 100%'), 'Target 100%'); // verbatim non-numeric
  assert.equal(formatMax2TruncId(''), '—');
  assert.equal(
    formatFormulaNumbersMax2('(87,720 × 33,33%) + (90,00 × 33,33%) = 87,579'),
    '(87,72 × 33,33%) + (90 × 33,33%) = 87,57'
  );

  // 2. Batas predikat berupa teks Indonesia (bukan simbol >= atau <)
  assert.equal(formatThresholdMinText(90), '90 ke atas');
  assert.equal(formatThresholdMinText(85.5), '85,5 ke atas');
  assert.equal(formatBelowThresholdText(60), 'di bawah 60');

  // 3. Rekap, item KPI, matriks Kompetensi (gabung jika sama, pisah jika indikator/bobot/target beda)
  const kpiMonths: KpiMemberDetails['months'] = {
    '2026-10': {
      monthKey: '2026-10',
      kpi: {
        key: 'kpi',
        title: 'KPI',
        bobotKomponen: '50%',
        rows: [{ item: 'KPI A', uraian: 'Step 1', bobotItem: '', goals: '100%', achieved: '90%', skor: '9.00', statusHadir: '' }],
        total: { label: 'Total KPI', bobotKomponen: '50%', uraian: '', goals: '', achieved: '', skor: '4.50' },
      },
      competences: {
        key: 'competences',
        title: 'Kompetensi',
        bobotKomponen: '30%',
        rows: [
          { item: 'Komunikasi', uraian: 'Lapor tepat waktu', bobotItem: '15%', goals: '5', achieved: '4.00', skor: '8.00', statusHadir: '' },
          { item: 'Disiplin', uraian: 'Hadir tepat waktu', bobotItem: '15%', goals: '5', achieved: '5', skor: '10', statusHadir: '' },
        ],
        total: { label: 'Total Kompetensi', bobotKomponen: '30%', uraian: '', goals: '', achieved: '', skor: '2.70' },
      },
      attendance: {
        key: 'attendance',
        title: 'Attendance',
        bobotKomponen: '20%',
        rows: [{ item: 'Rapat Divisi', uraian: '', bobotItem: '', goals: '', achieved: '', skor: '', statusHadir: 'Present' }],
        total: { label: 'Total', bobotKomponen: '20%', uraian: '', goals: '', achieved: '', skor: '2.00' },
      },
      grandScoreRaw: '8.952',
      grandScoreLabel: 'Grand Score',
      grandScoreNumeric: 8.952,
      monthlyScore: 89.52,
    },
    '2026-11': {
      monthKey: '2026-11',
      kpi: {
        key: 'kpi',
        title: 'KPI',
        bobotKomponen: '50%',
        rows: [{ item: 'KPI A', uraian: 'Step 2', bobotItem: '', goals: '100%', achieved: '85%', skor: '8.50', statusHadir: '' }],
        total: { label: 'Total KPI', bobotKomponen: '50%', uraian: '', goals: '', achieved: '', skor: '4.25' },
      },
      competences: {
        key: 'competences',
        title: 'Kompetensi',
        bobotKomponen: '30%',
        rows: [
          // Identik dengan Okt -> harus digabung 1 baris
          { item: 'Komunikasi', uraian: 'Lapor tepat waktu', bobotItem: '15%', goals: '5', achieved: '5.00', skor: '9.559', statusHadir: '' },
          // Target berubah dari 5 menjadi 4 -> harus dipisah jadi baris berbeda!
          { item: 'Disiplin', uraian: 'Hadir tepat waktu', bobotItem: '15%', goals: '4', achieved: '4', skor: '9.0', statusHadir: '' },
        ],
        total: { label: 'Total Kompetensi', bobotKomponen: '30%', uraian: '', goals: '', achieved: '', skor: '2.65' },
      },
      attendance: {
        key: 'attendance',
        title: 'Attendance',
        bobotKomponen: '20%',
        rows: [{ item: 'Rapat Dept', uraian: '', bobotItem: '', goals: '', achieved: '', skor: '', statusHadir: 'Excused' }],
        total: { label: 'Total', bobotKomponen: '20%', uraian: '', goals: '', achieved: '', skor: '1.80' },
      },
      grandScoreRaw: '8.363666667',
      grandScoreLabel: 'Grand Score',
      grandScoreNumeric: 8.363666667,
      monthlyScore: 83.63,
    },
  };
  const sortedMonths = Object.values(kpiMonths).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  const recap = buildKpiRecapRows(sortedMonths);
  assert.equal(recap.length, 2);
  assert.equal(recap[0].grandScore, '8,95');
  assert.equal(recap[1].grandScore, '8,36');
  assert.equal(recap[0].kpiTotal, '4,5');
  assert.equal(recap[0].attTotal, '2');

  const items = buildKpiFlatItemRows(sortedMonths);
  assert.equal(items.length, 2);
  assert.equal(items[0].skor, '9');
  assert.equal(items[1].skor, '8,5');

  const matrix = buildCompetenceMatrix(sortedMonths);
  assert.equal(matrix.monthCols.length, 2);
  assert.equal(matrix.rows.length, 3); // Komunikasi digabung (1), Disiplin dipisah karena target 5 vs 4 (2)
  const komRow = matrix.rows.find((r) => r.aspek === 'Komunikasi');
  assert.ok(komRow);
  assert.equal(komRow.byMonth['2026-10'].achieved, '4');
  assert.equal(komRow.byMonth['2026-10'].skor, '8');
  assert.equal(komRow.byMonth['2026-11'].achieved, '5');
  assert.equal(komRow.byMonth['2026-11'].skor, '9,55');

  const flatAtt = buildKpiFlatAttendanceRows(sortedMonths, (s) => (s === 'Present' ? 'Hadir' : s === 'Excused' ? 'Izin' : s || ''));
  assert.deepEqual(
    flatAtt.map((a) => ({ m: a.monthShort, item: a.item, status: a.statusHadir })),
    [
      { m: 'Okt 2026', item: 'Rapat Divisi', status: 'Hadir' },
      { m: 'Nov 2026', item: 'Rapat Dept', status: 'Izin' },
    ]
  );

  // 4. Kehadiran & Keaktifan: sembunyikan acara kosong (GTC x YQ), kolom Tanggal jika semua kosong, & legenda simbol kondisional
  const attInfo = prepareVisibleAttendance({
    mode: 'meetings',
    memberCategory: 'staf',
    memberEventIds: ['e1', 'e2'],
    memberEventNames: ['Aku Pintar 1', 'GTC x YQ'],
    groups: [
      {
        groupId: 'ev:e1',
        groupTitle: 'Aku Pintar 1',
        groupType: 'program',
        items: [
          {
            meetingId: 'm1',
            meetingName: 'Rapat 1',
            date: '',
            sifat: 'wajib',
            jenis: 'event',
            eventNames: ['Aku Pintar 1'],
            present: true,
            attendanceValue: 90,
            activenessValue: 80,
            attendanceMissingZero: false,
            activenessMissingZero: false,
            counted: true,
            excluded: false,
          },
        ],
        countedCount: 1,
        subtotalAttendance: 90,
        subtotalActiveness: 80,
      },
      {
        groupId: 'ev:e2',
        groupTitle: 'GTC x YQ',
        groupType: 'projek',
        items: [],
        countedCount: 0,
        subtotalAttendance: null,
        subtotalActiveness: null,
      },
    ],
    countedCount: 1,
    attendanceSum: 90,
    activenessSum: 80,
    attendanceAvg: 90,
    activenessAvg: 80,
    componentScore: 85,
    attendanceFormula: '90 / 1 = 90',
    activenessFormula: '80 / 1 = 80',
    componentFormula: '(90 + 80) / 2 = 85',
  });
  assert.equal(attInfo.visibleGroups.length, 1);
  assert.deepEqual(attInfo.visibleEventNames, ['Aku Pintar 1']);
  assert.equal(attInfo.showDateCol, false);
  assert.equal(attInfo.hasZeroStar, false);
  assert.equal(attInfo.hasDash, false);

  // 5. Penilaian Sejawat: 3 tertinggi & 3 terendah, skor seri dapat penanda identik
  const peerRes = classifyPeerScoreTags([
    { id: 'q1', label: 'Q1', average: 5, count: 3 },
    { id: 'q2', label: 'Q2', average: 4.8, count: 3 },
    { id: 'q3', label: 'Q3', average: 4.8, count: 3 },
    { id: 'q4', label: 'Q4', average: 4.2, count: 3 },
    { id: 'q5', label: 'Q5', average: 3.9, count: 3 },
    { id: 'q6', label: 'Q6', average: 3.5, count: 3 },
    { id: 'q7', label: 'Q7', average: 3.5, count: 3 },
  ]);
  assert.equal(peerRes.tagsById.get('q1'), 'highest');
  assert.equal(peerRes.tagsById.get('q2'), 'highest');
  assert.equal(peerRes.tagsById.get('q3'), 'highest');
  assert.equal(peerRes.tagsById.get('q4'), 'none');
  assert.equal(peerRes.tagsById.get('q5'), 'lowest');
  assert.equal(peerRes.tagsById.get('q6'), 'lowest');
  assert.equal(peerRes.tagsById.get('q7'), 'lowest');

  // Semua nilai sama -> tidak ada penanda
  const sameRes = classifyPeerScoreTags([
    { id: 'a', label: 'A', average: 4.5, count: 2 },
    { id: 'b', label: 'B', average: 4.5, count: 2 },
  ]);
  assert.equal(sameRes.hasHighest, false);
  assert.equal(sameRes.hasLowest, false);

  console.log('✓ Helper PDF raport: maks 2 desimal tanpa pembulatan, teks batas predikat, matriks Kompetensi, visibilitas acara/tanggal/simbol, & penanda seri Penilaian Sejawat');
}

testBaseAttendanceSpec();
testC1JoinDate();
testC2Excluded();
testC3UnfilledMandatory();
testC4MissingComponentMode();
testCopyCodeUrlAndValidation();
testDeadlineWibLock();
testCsvFormulaNeutralization();
testLoginLogDocId();
testLevelDetectionStrict();
testRankingsCoreCategoriesAndRules();
testIncludeAllRankingsRule();
testKpiNameNormalizationAndMatching();
testKpiSummaryMergeNonDestructiveAndDetailProtection();
testKpiDetailCsvParsingAndGrandScore();
testKpiAttendanceDynamicPerMemberAndIsolated();
testKpiMessagesIndonesianAndPublishMerge();
testRaportPdfHelpers();
console.log('\nSemua tes unit lulus!');
