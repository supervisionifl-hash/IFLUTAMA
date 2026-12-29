import { truncate2 } from './raportUtils';
import type {
  AdminMember,
  ComputedIncompleteRankingMember,
  ComputedRankDeptItem,
  ComputedRankMemberItem,
  ComputedRankings,
  DeptRankingFormula,
  MemberLevel,
  PublishedDeptRankEntry,
  PublishedMemberRankEntry,
  PublishedMemberRankingSnapshot,
  PublishedOwnRankSummary,
  PublishedRaport,
  RankingCategoryKey,
  RankingConfig,
} from './types';

export const MEMBER_LEVEL_OPTIONS: MemberLevel[] = [
  'Executive Director',
  'Direktur',
  'Manajer',
  'Staff',
];

export const DEFAULT_RANKING_CONFIG: RankingConfig = {
  deptFormula: 'all_members',
  displayMode: 'full',
  showScores: true,
  includeIncompleteByDefault: false,
  memberOverrides: {},
  categoryOverrides: {},
  isPublished: false,
  publishedAt: null,
  publishedBy: '',
  publishedSignature: '',
};

/**
 * Deteksi otomatis level anggota dari teks jabatan (role).
 * Jabatan yang tidak dikenali dikembalikan sebagai '' agar admin meninjau langsung,
 * tidak pernah ditebak menjadi Staff atau lainnya.
 */
export function detectMemberLevel(role: string): MemberLevel | '' {
  const clean = (role || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!clean) return '';

  // 1. Executive Director (cek paling dulu agar tidak tertukar dengan "Direktur")
  if (
    /\bexecutive\s+director\b/.test(clean) ||
    /\bexec\.?\s+director\b/.test(clean) ||
    /\bdirektur\s+eksekutif\b/.test(clean) ||
    clean === 'ed'
  ) {
    return 'Executive Director';
  }

  // 2. Direktur
  if (/\bdirektur\b/.test(clean) || /\bdirector\b/.test(clean)) {
    return 'Direktur';
  }

  // 3. Manajer
  if (
    /\bmanajer\b/.test(clean) ||
    /\bmanager\b/.test(clean) ||
    /\bhead\s+of\b/.test(clean) ||
    /\bmgr\b/.test(clean)
  ) {
    return 'Manajer';
  }

  // 4. Staff
  if (
    /\bstaff\b/.test(clean) ||
    /\bstaf\b/.test(clean) ||
    /\bassociate\b/.test(clean) ||
    /\bofficer\b/.test(clean)
  ) {
    return 'Staff';
  }

  // Tidak dikenali -> jangan tebak
  return '';
}

export function resolveMemberLevel(member: Pick<AdminMember, 'role' | 'level'>): MemberLevel | '' {
  if (
    member.level === 'Executive Director' ||
    member.level === 'Direktur' ||
    member.level === 'Manajer' ||
    member.level === 'Staff'
  ) {
    return member.level;
  }
  return detectMemberLevel(member.role);
}

/** Round to 2 decimal places for display/comparison stability. */
function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Standard competition ranking (1, 1, 3): nilai yang sama mendapat peringkat sama.
 */
export function assignCompetitionRanks<T>(
  items: T[],
  getScore: (item: T) => number
): Array<{ item: T; rank: number; isTie: boolean }> {
  const sorted = [...items].sort((a, b) => getScore(b) - getScore(a));
  const counts = new Map<number, number>();
  for (const it of sorted) {
    const sc = round2(getScore(it));
    counts.set(sc, (counts.get(sc) ?? 0) + 1);
  }

  let currentRank = 0;
  let prevScore: number | null = null;
  return sorted.map((item, idx) => {
    const sc = round2(getScore(item));
    if (prevScore === null || sc !== prevScore) {
      currentRank = idx + 1;
      prevScore = sc;
    }
    return {
      item,
      rank: currentRank,
      isTie: (counts.get(sc) ?? 0) > 1,
    };
  });
}

function getEffectiveMemberScore(raport: PublishedRaport): number | null {
  if (typeof raport.finalScore === 'number' && Number.isFinite(raport.finalScore)) {
    return round2(raport.finalScore);
  }
  return null;
}

function applyManualOrderToMemberItems(
  autoRanked: ComputedRankMemberItem[],
  orderedIds?: string[],
  note?: string
): ComputedRankMemberItem[] {
  if (!orderedIds || orderedIds.length === 0) return autoRanked;
  const byId = new Map(autoRanked.map((x) => [x.memberId, x]));
  const result: ComputedRankMemberItem[] = [];
  const placed = new Set<string>();

  for (const id of orderedIds) {
    const item = byId.get(id);
    if (!item || placed.has(id)) continue;
    placed.add(id);
    result.push({ ...item, isManual: true, manualNote: note || item.manualNote });
  }
  for (const item of autoRanked) {
    if (!placed.has(item.memberId)) {
      result.push(item);
    }
  }

  // Re-assign sequential ranks reflecting manual ordering
  return result.map((item, idx) => ({
    ...item,
    rank: idx + 1,
    isTie: false,
  }));
}

function applyManualOrderToDeptItems(
  autoRanked: ComputedRankDeptItem[],
  orderedDepts?: string[],
  note?: string
): ComputedRankDeptItem[] {
  if (!orderedDepts || orderedDepts.length === 0) return autoRanked;
  const byDept = new Map(autoRanked.map((x) => [x.department, x]));
  const result: ComputedRankDeptItem[] = [];
  const placed = new Set<string>();

  for (const dept of orderedDepts) {
    const item = byDept.get(dept);
    if (!item || placed.has(dept)) continue;
    placed.add(dept);
    result.push({ ...item, isManual: true, manualNote: note || item.manualNote });
  }
  for (const item of autoRanked) {
    if (!placed.has(item.department)) {
      result.push(item);
    }
  }

  return result.map((item, idx) => ({
    ...item,
    rank: idx + 1,
    isTie: false,
  }));
}

/**
 * Tanda tangan ringkas dari seluruh raport terbit (memberId, codeHash, version, finalScore).
 * Dipakai untuk mendeteksi bila raport berubah setelah peringkat diterbitkan.
 */
export function getPublishedRaportsSignature(
  publishedByCodeHash: Record<string, PublishedRaport>
): string {
  const entries = Object.values(publishedByCodeHash)
    .filter((r) => r.status === 'published')
    .map((r) => `${r.memberId}:${r.codeHash}:${r.version}:${r.finalScore ?? 'null'}:${r.incompleteData ? 1 : 0}`)
    .sort();
  return entries.join('|');
}

export interface IncludeAllCandidate {
  memberId: string;
  name: string;
  department: string;
  score: number;
  reason: 'excluded' | 'incomplete' | 'both';
}

/**
 * Mengembalikan daftar anggota yang akan diikutkan oleh tombol "Ikutkan Semua":
 * - Anggota yang dikecualikan manual ATAU raport-nya berstatus belum lengkap
 * - Wajib sudah memiliki nilai akhir numerik di raport terbit
 * - Anggota berkategori "tidak_dinilai" tetap TIDAK diikutkan
 */
export function getIncludeAllCandidates(params: {
  members: AdminMember[];
  publishedByCodeHash: Record<string, PublishedRaport>;
  config: RankingConfig;
}): IncludeAllCandidate[] {
  const { members, publishedByCodeHash, config } = params;
  const raportByMemberId = new Map<string, PublishedRaport>();
  for (const r of Object.values(publishedByCodeHash)) {
    if (r.status === 'published') {
      raportByMemberId.set(r.memberId, r);
    }
  }

  const candidates: IncludeAllCandidate[] = [];
  for (const member of members) {
    if (member.kategori === 'tidak_dinilai') continue;
    const raport = raportByMemberId.get(member.id) ?? publishedByCodeHash[member.codeHash];
    if (!raport || raport.status !== 'published') continue;
    const score = getEffectiveMemberScore(raport);
    if (score === null) continue;

    const override = config.memberOverrides[member.id];
    const isExcluded = Boolean(override?.excluded);
    const isIncompleteUnincluded = Boolean(
      raport.incompleteData && !config.includeIncompleteByDefault && !override?.includeIncomplete
    );
    if (!isExcluded && !isIncompleteUnincluded) continue;

    const reason: IncludeAllCandidate['reason'] =
      isExcluded && isIncompleteUnincluded
        ? 'both'
        : isExcluded
          ? 'excluded'
          : 'incomplete';

    candidates.push({
      memberId: member.id,
      name: member.name,
      department: (member.department || '').trim(),
      score,
      reason,
    });
  }
  return candidates.sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

/**
 * Menghasilkan konfigurasi peringkat baru dengan seluruh kandidat diikutkan.
 */
export function applyIncludeAllOverrides(
  config: RankingConfig,
  candidates: IncludeAllCandidate[]
): RankingConfig {
  const nextMemberOverrides = { ...config.memberOverrides };
  for (const c of candidates) {
    const prev = nextMemberOverrides[c.memberId];
    nextMemberOverrides[c.memberId] = {
      ...prev,
      excluded: false,
      ...(c.reason === 'incomplete' || c.reason === 'both' ? { includeIncomplete: true } : {}),
    };
  }
  return {
    ...config,
    memberOverrides: nextMemberOverrides,
  };
}

function makeMemberRankItem(
  member: AdminMember,
  level: MemberLevel | '',
  raport: PublishedRaport,
  score: number,
  rank: number,
  isTie: boolean,
  manualNote?: string,
  isManual = false
): ComputedRankMemberItem {
  return {
    memberId: member.id,
    codeHash: member.codeHash,
    name: member.name,
    role: member.role,
    department: (member.department || '').trim(),
    division: (member.division || '').trim(),
    level,
    score: round2(score),
    rank,
    isTie,
    incompleteData: Boolean(raport.incompleteData),
    isManual,
    ...(manualNote ? { manualNote } : {}),
    sourceBreakdown: {
      finalScore: raport.finalScore,
      kpiScore: raport.kpiScore,
      attendanceComponent: raport.attendanceComponent,
      peerScore: raport.peerScore,
      version: raport.version,
    },
  };
}

/**
 * Menghitung seluruh 5 kategori peringkat dari raport yang SUDAH TERBIT.
 * Tidak pernah membuat rumus nilai akhir baru; hanya memakai `publishedRaport.finalScore`.
 */
export function computeRankings(params: {
  members: AdminMember[];
  publishedByCodeHash: Record<string, PublishedRaport>;
  config: RankingConfig;
}): ComputedRankings {
  const { members, publishedByCodeHash, config } = params;
  const raportByMemberId = new Map<string, PublishedRaport>();
  for (const r of Object.values(publishedByCodeHash)) {
    if (r.status === 'published') {
      raportByMemberId.set(r.memberId, r);
    }
  }

  const deptSet = new Set<string>();
  const unrecognizedLevelMembers: Array<{ memberId: string; name: string; role: string }> = [];
  const incompleteMembers: ComputedIncompleteRankingMember[] = [];
  const unpublishedRaportMemberIds: string[] = [];
  const excludedByAdminIds: string[] = [];
  let excludedTidakDinilaiCount = 0;

  interface EligibleEntry {
    member: AdminMember;
    level: MemberLevel | '';
    raport: PublishedRaport;
    score: number;
    department: string;
    manualNote?: string;
  }

  const eligible: EligibleEntry[] = [];
  let hasAnyManualOverride =
    Object.values(config.categoryOverrides).some(
      (c) =>
        (c?.orderedIds && c.orderedIds.length > 0) ||
        (c?.staffWinnersByDept && Object.keys(c.staffWinnersByDept).length > 0)
    ) ||
    Object.values(config.memberOverrides).some(
      (o) => Boolean(o.excluded) || Boolean(o.includeIncomplete)
    );

  for (const member of members) {
    const level = resolveMemberLevel(member);
    const department = (member.department || '').trim();
    const isTidakDinilai = member.kategori === 'tidak_dinilai';

    // Executive Director bukan bagian dari departemen mana pun
    if (level !== 'Executive Director' && department && !isTidakDinilai) {
      deptSet.add(department);
    }

    if (isTidakDinilai) {
      excludedTidakDinilaiCount++;
      continue;
    }

    if (!level) {
      unrecognizedLevelMembers.push({
        memberId: member.id,
        name: member.name,
        role: member.role,
      });
    }

    const override = config.memberOverrides[member.id];
    if (override?.excluded) {
      excludedByAdminIds.push(member.id);
      continue;
    }

    const raport = raportByMemberId.get(member.id) ?? publishedByCodeHash[member.codeHash];
    if (!raport || raport.status !== 'published') {
      unpublishedRaportMemberIds.push(member.id);
      continue;
    }

    const score = getEffectiveMemberScore(raport);
    if (raport.incompleteData || score === null) {
      const includedManually = Boolean(
        score !== null && (config.includeIncompleteByDefault || override?.includeIncomplete)
      );
      incompleteMembers.push({
        memberId: member.id,
        name: member.name,
        role: member.role,
        department,
        level,
        finalScore: score,
        missingComponents: raport.missingComponents ?? [],
        includedManually,
      });
      if (!includedManually || score === null) {
        continue;
      }
    }

    eligible.push({
      member,
      level,
      raport,
      score,
      department,
      manualNote: override?.note,
    });
  }

  const departments = Array.from(deptSet).sort((a, b) => a.localeCompare(b, 'id'));
  const departmentCountWarning = departments.length !== 6;

  // 1. Anggota Terbaik (semua anggota eligible termasuk Executive Director)
  const anggotaAuto = assignCompetitionRanks(eligible, (e) => e.score).map(
    ({ item, rank, isTie }) =>
      makeMemberRankItem(item.member, item.level, item.raport, item.score, rank, isTie, item.manualNote)
  );
  const anggotaOverride = config.categoryOverrides.anggota_terbaik;
  const anggotaTerbaik = applyManualOrderToMemberItems(
    anggotaAuto,
    anggotaOverride?.orderedIds,
    anggotaOverride?.note
  );

  // 2. Staff Terbaik (1 staff nilai tertinggi per departemen; jika seri, tampilkan semua juara bersama!)
  const staffOverride = config.categoryOverrides.staff_terbaik;
  const staffCandidates: Array<{
    entry: EligibleEntry;
    isManual: boolean;
    manualNote?: string;
  }> = [];

  for (const dept of departments) {
    const deptStaff = eligible.filter((e) => e.level === 'Staff' && e.department === dept);
    if (deptStaff.length === 0) continue;

    const manualWinnerId = staffOverride?.staffWinnersByDept?.[dept];
    const manualWinner = manualWinnerId
      ? deptStaff.find((s) => s.member.id === manualWinnerId)
      : undefined;

    if (manualWinner) {
      hasAnyManualOverride = true;
      staffCandidates.push({
        entry: manualWinner,
        isManual: true,
        manualNote: staffOverride?.note,
      });
    } else {
      const topScore = Math.max(...deptStaff.map((s) => round2(s.score)));
      const winners = deptStaff.filter((s) => round2(s.score) === topScore);
      for (const w of winners) {
        staffCandidates.push({ entry: w, isManual: false, manualNote: w.manualNote });
      }
    }
  }

  const staffAuto = assignCompetitionRanks(staffCandidates, (c) => c.entry.score).map(
    ({ item, rank, isTie }) =>
      makeMemberRankItem(
        item.entry.member,
        item.entry.level,
        item.entry.raport,
        item.entry.score,
        rank,
        isTie,
        item.manualNote,
        item.isManual
      )
  );
  const staffTerbaik = applyManualOrderToMemberItems(
    staffAuto,
    staffOverride?.orderedIds,
    staffOverride?.note
  );

  // 3. Manajer Terbaik (lintas departemen)
  const manajerEligible = eligible.filter((e) => e.level === 'Manajer');
  const manajerAuto = assignCompetitionRanks(manajerEligible, (e) => e.score).map(
    ({ item, rank, isTie }) =>
      makeMemberRankItem(item.member, item.level, item.raport, item.score, rank, isTie, item.manualNote)
  );
  const manajerOverride = config.categoryOverrides.manajer_terbaik;
  const manajerTerbaik = applyManualOrderToMemberItems(
    manajerAuto,
    manajerOverride?.orderedIds,
    manajerOverride?.note
  );

  // 4. Direktur Terbaik (lintas departemen, TIDAK termasuk Executive Director)
  const direkturEligible = eligible.filter((e) => e.level === 'Direktur');
  const direkturAuto = assignCompetitionRanks(direkturEligible, (e) => e.score).map(
    ({ item, rank, isTie }) =>
      makeMemberRankItem(item.member, item.level, item.raport, item.score, rank, isTie, item.manualNote)
  );
  const direkturOverride = config.categoryOverrides.direktur_terbaik;
  const direkturTerbaik = applyManualOrderToMemberItems(
    direkturAuto,
    direkturOverride?.orderedIds,
    direkturOverride?.note
  );

  // 5. Departemen Terbaik (Executive Director TIDAK ikut departemen mana pun)
  const deptRawList: Array<{
    department: string;
    score: number;
    memberCount: number;
    staffCount: number;
    dirmanCount: number;
    staffAvg: number | null;
    dirmanAvg: number | null;
  }> = [];

  for (const dept of departments) {
    const deptMembers = eligible.filter(
      (e) => e.level !== 'Executive Director' && e.department === dept
    );
    if (deptMembers.length === 0) continue;

    const staffScores = deptMembers.filter((e) => e.level === 'Staff').map((e) => e.score);
    const dirmanScores = deptMembers
      .filter((e) => e.level === 'Direktur' || e.level === 'Manajer')
      .map((e) => e.score);

    const avg = (arr: number[]) =>
      arr.length > 0 ? truncate2(arr.reduce((sum, v) => sum + v, 0) / arr.length) : null;

    const staffAvg = avg(staffScores);
    const dirmanAvg = avg(dirmanScores);

    let deptScore: number;
    if (config.deptFormula === 'split_staff_dirman') {
      const parts = [staffAvg, dirmanAvg].filter((v): v is number => v !== null);
      deptScore = parts.length > 0 ? truncate2(parts.reduce((s, v) => s + v, 0) / parts.length) : 0;
    } else {
      deptScore = truncate2(deptMembers.reduce((sum, e) => sum + e.score, 0) / deptMembers.length);
    }

    deptRawList.push({
      department: dept,
      score: deptScore,
      memberCount: deptMembers.length,
      staffCount: staffScores.length,
      dirmanCount: dirmanScores.length,
      staffAvg,
      dirmanAvg,
    });
  }

  const deptAuto: ComputedRankDeptItem[] = assignCompetitionRanks(deptRawList, (d) => d.score).map(
    ({ item, rank, isTie }) => ({
      ...item,
      rank,
      isTie,
      formulaUsed: config.deptFormula,
      isManual: false,
    })
  );
  const deptOverride = config.categoryOverrides.departemen_terbaik;
  const departemenTerbaik = applyManualOrderToDeptItems(
    deptAuto,
    deptOverride?.orderedIds,
    deptOverride?.note
  );

  return {
    departments,
    departmentCountWarning,
    unrecognizedLevelMembers,
    incompleteMembers,
    excludedTidakDinilaiCount,
    excludedByAdminIds,
    unpublishedRaportMemberIds,
    anggotaTerbaik,
    staffTerbaik,
    manajerTerbaik,
    direkturTerbaik,
    departemenTerbaik,
    hasAnyManualOverride,
    signature: getPublishedRaportsSignature(publishedByCodeHash),
  };
}

/**
 * Filter baris untuk tampilan anggota saat displayMode === 'top3'.
 * Data di luar peringkat 3 TIDAK disertakan sama sekali (bukan sekadar disembunyikan di CSS).
 */
function trimTop3<T extends { rank: number }>(items: T[], displayMode: 'full' | 'top3'): T[] {
  if (displayMode === 'full') return items;
  return items.filter((item) => item.rank <= 3);
}

/**
 * Membangun snapshot peringkat khusus untuk SATU anggota.
 * - Bila displayMode === 'top3', baris di luar peringkat 3 tidak dikirim ke perangkat anggota.
 * - Bila showScores === false, field `score` tidak dikirim sama sekali ke perangkat anggota.
 */
export function buildPublishedMemberRankingSnapshot(params: {
  periodId: string;
  periodName: string;
  member: AdminMember;
  computed: ComputedRankings;
  config: RankingConfig;
  publishedBy: string;
}): PublishedMemberRankingSnapshot {
  const { periodId, periodName, member, computed, config, publishedBy } = params;
  const memberDept = (member.department || '').trim();
  const memberLevel = resolveMemberLevel(member);

  const mapMemberEntries = (
    items: ComputedRankMemberItem[],
    applyTop3: boolean
  ): PublishedMemberRankEntry[] => {
    const sliced = applyTop3 ? trimTop3(items, config.displayMode) : items;
    return sliced.map((item) => {
      const entry: PublishedMemberRankEntry = {
        rank: item.rank,
        isTie: item.isTie,
        name: item.name,
        role: item.role,
        department: item.department,
        level: item.level,
        ...(item.memberId === member.id ? { isSelf: true } : {}),
        ...(memberLevel !== 'Executive Director' && memberDept && item.department === memberDept
          ? { isOwnDepartment: true }
          : {}),
      };
      if (config.showScores) {
        entry.score = item.score;
      }
      return entry;
    });
  };

  const mapDeptEntries = (items: ComputedRankDeptItem[]): PublishedDeptRankEntry[] => {
    const sliced = trimTop3(items, config.displayMode);
    return sliced.map((item) => {
      const entry: PublishedDeptRankEntry = {
        rank: item.rank,
        isTie: item.isTie,
        department: item.department,
        memberCount: item.memberCount,
        ...(memberLevel !== 'Executive Director' && memberDept && item.department === memberDept
          ? { isOwnDepartment: true }
          : {}),
      };
      if (config.showScores) {
        entry.score = item.score;
      }
      return entry;
    });
  };

  // Ringkasan posisi anggota sendiri (hanya posisi milik dirinya sendiri, tidak membocorkan peringkat orang lain di luar top 3)
  const ownAnggota = computed.anggotaTerbaik.find((x) => x.memberId === member.id);
  const ownStaffWin = computed.staffTerbaik.find((x) => x.memberId === member.id);
  const ownManajer = computed.manajerTerbaik.find((x) => x.memberId === member.id);
  const ownDirektur = computed.direkturTerbaik.find((x) => x.memberId === member.id);
  const ownDept =
    memberLevel !== 'Executive Director' && memberDept
      ? computed.departemenTerbaik.find((d) => d.department === memberDept)
      : undefined;
  const ownIncomplete = computed.incompleteMembers.find((x) => x.memberId === member.id);

  const ownSummary: PublishedOwnRankSummary = {};
  if (ownAnggota) {
    ownSummary.anggotaRank = ownAnggota.rank;
    ownSummary.anggotaTotal = computed.anggotaTerbaik.length;
    if (config.showScores) {
      ownSummary.anggotaScore = ownAnggota.score;
    }
  }
  if (ownStaffWin) {
    ownSummary.roleCategory = 'staff_terbaik';
    ownSummary.roleCategoryRank = ownStaffWin.rank;
    ownSummary.roleCategoryTotal = computed.staffTerbaik.length;
    ownSummary.isDepartmentWinner = true;
  } else if (ownManajer) {
    ownSummary.roleCategory = 'manajer_terbaik';
    ownSummary.roleCategoryRank = ownManajer.rank;
    ownSummary.roleCategoryTotal = computed.manajerTerbaik.length;
  } else if (ownDirektur) {
    ownSummary.roleCategory = 'direktur_terbaik';
    ownSummary.roleCategoryRank = ownDirektur.rank;
    ownSummary.roleCategoryTotal = computed.direkturTerbaik.length;
  }
  if (ownDept) {
    ownSummary.departmentRank = ownDept.rank;
    ownSummary.departmentTotal = computed.departemenTerbaik.length;
  }
  if (ownIncomplete && !ownIncomplete.includedManually) {
    ownSummary.incompleteData = true;
  }
  if (computed.excludedByAdminIds.includes(member.id) || member.kategori === 'tidak_dinilai') {
    ownSummary.excluded = true;
  }

  return {
    periodId,
    periodName,
    codeHash: member.codeHash,
    memberName: member.name,
    memberDepartment: memberDept,
    memberLevel,
    displayMode: config.displayMode,
    showScores: config.showScores,
    deptFormula: config.deptFormula,
    categories: {
      anggota_terbaik: mapMemberEntries(computed.anggotaTerbaik, true),
      // Staff Terbaik adalah 1 pemenang per departemen (6 departemen), tetap ikuti top3 jika admin memilih top3
      staff_terbaik: mapMemberEntries(computed.staffTerbaik, true),
      manajer_terbaik: mapMemberEntries(computed.manajerTerbaik, true),
      direktur_terbaik: mapMemberEntries(computed.direkturTerbaik, true),
      departemen_terbaik: mapDeptEntries(computed.departemenTerbaik),
    },
    ownSummary,
    publishedBy,
  };
}

export const RANKING_CATEGORY_LABELS: Record<RankingCategoryKey, string> = {
  anggota_terbaik: 'Anggota Terbaik',
  staff_terbaik: 'Staff Terbaik',
  manajer_terbaik: 'Manajer Terbaik',
  direktur_terbaik: 'Direktur Terbaik',
  departemen_terbaik: 'Departemen Terbaik',
};
