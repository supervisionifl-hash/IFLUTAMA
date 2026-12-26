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
import type {
  AdminMember,
  AttendanceEvent,
  AttendanceMeeting,
  Period,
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

testBaseAttendanceSpec();
testC1JoinDate();
testC2Excluded();
testC3UnfilledMandatory();
testC4MissingComponentMode();
testCopyCodeUrlAndValidation();
testDeadlineWibLock();
testCsvFormulaNeutralization();
testLoginLogDocId();
console.log('\nSemua tes unit lulus!');
