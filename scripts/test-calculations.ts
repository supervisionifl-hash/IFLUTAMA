import assert from 'node:assert/strict';
import { Timestamp } from 'firebase/firestore';
import {
  computeAttendanceFromMeetings,
  getUnfilledMandatoryMeetings,
} from '../src/lib/attendanceUtils';
import {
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
import type {
  AdminMember,
  AttendanceEvent,
  AttendanceMeeting,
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
  // (90 + 90 + 80) / 3 = 86.67
  assert.equal(cSplitAll.departemenTerbaik[0].score, 86.67);
  // avg(avg(90,90)=90, avg(80)=80) = 85
  assert.equal(cSplitFormula.departemenTerbaik[0].score, 85);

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
console.log('\nSemua tes unit lulus!');
