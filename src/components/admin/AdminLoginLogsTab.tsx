import {
  ArrowLeft,
  ArrowUpDown,
  Download,
  History,
  Loader2,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { formatReadableError } from '../../lib/firebase';
import {
  loadLoginLogsForMember,
  loadLoginLogsPage,
  loadLoginStats,
  reconcileLoginStatsFromLogs,
} from '../../lib/firestoreService';
import type { AdminMember, LoginLog, LoginStat } from '../../lib/types';
import { downloadCsvFile, formatDateTimeWib } from '../../lib/utils';

interface AdminLoginLogsTabProps {
  periodId: string;
  periodName: string;
  members: AdminMember[];
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type LogSubTab = 'rekap' | 'detail';
type RekapSortKey = 'total_desc' | 'total_asc' | 'last_desc' | 'name_asc';

const PAGE_SIZE = 50;

function toMillis(input: unknown): number {
  if (!input) return 0;
  if (input instanceof Date) return input.getTime();
  if (typeof (input as { toMillis?: () => number }).toMillis === 'function') {
    return (input as { toMillis: () => number }).toMillis();
  }
  if (typeof (input as { seconds?: number }).seconds === 'number') {
    return (input as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export function AdminLoginLogsTab({
  periodId,
  periodName,
  members,
  onNotify,
}: AdminLoginLogsTabProps) {
  const [activeTab, setActiveTab] = useState<LogSubTab>('rekap');

  // Rekap state (from login_stats)
  const [statsMap, setStatsMap] = useState<Record<string, LoginStat>>({});
  const [loadingStats, setLoadingStats] = useState(false);
  const [syncingLegacy, setSyncingLegacy] = useState(false);
  const [rekapLoadedOnce, setRekapLoadedOnce] = useState(false);
  const [rekapSearch, setRekapSearch] = useState('');
  const [rekapSort, setRekapSort] = useState<RekapSortKey>('total_desc');
  const [rekapLastUpdated, setRekapLastUpdated] = useState<Date | null>(null);

  // Detail state (50 terbaru + Muat lagi)
  const [logs, setLogs] = useState<LoginLog[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [detailLoadedOnce, setDetailLoadedOnce] = useState(false);
  const [detailSearch, setDetailSearch] = useState('');
  const [detailLastUpdated, setDetailLastUpdated] = useState<Date | null>(null);

  // Member filter view (when clicking a member's name)
  const [selectedMember, setSelectedMember] = useState<AdminMember | null>(null);
  const [memberLogs, setMemberLogs] = useState<LoginLog[]>([]);
  const [loadingMemberLogs, setLoadingMemberLogs] = useState(false);

  const memberByHash = useMemo(() => {
    const map = new Map<string, AdminMember>();
    for (const m of members) {
      map.set(m.codeHash, m);
    }
    return map;
  }, [members]);

  const loadRekap = useCallback(
    async (allowAutoReconcile = false) => {
      setLoadingStats(true);
      try {
        const stats = await loadLoginStats(periodId);
        // Bila belum ada login_stats sama sekali (migrasi awal dari data lama), hitung otomatis 1x tanpa menghapus log lama
        if (allowAutoReconcile && Object.keys(stats).length === 0) {
          const reconciled = await reconcileLoginStatsFromLogs(periodId, stats);
          setStatsMap(reconciled.stats);
          if (reconciled.syncedCount > 0) {
            onNotify('success', `Riwayat login lama disinkronkan (${reconciled.syncedCount} anggota).`);
          }
        } else {
          setStatsMap(stats);
        }
        setRekapLastUpdated(new Date());
        setRekapLoadedOnce(true);
      } catch (err) {
        onNotify('error', formatReadableError(err));
      } finally {
        setLoadingStats(false);
      }
    },
    [periodId, onNotify]
  );

  const loadDetailInitial = useCallback(async () => {
    setLoadingDetail(true);
    try {
      const res = await loadLoginLogsPage({ periodId, pageSize: PAGE_SIZE, cursor: null });
      setLogs(res.logs);
      setCursor(res.lastCursor);
      setHasMore(res.hasMore);
      setDetailLastUpdated(new Date());
      setDetailLoadedOnce(true);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setLoadingDetail(false);
    }
  }, [periodId, onNotify]);

  // Reset loaded flags when period changes
  useEffect(() => {
    setRekapLoadedOnce(false);
    setDetailLoadedOnce(false);
    setSelectedMember(null);
    setMemberLogs([]);
    setStatsMap({});
    setLogs([]);
    setCursor(null);
    setHasMore(false);
  }, [periodId]);

  // Muat hanya sekali saat tab dibuka (tanpa realtime listener)
  useEffect(() => {
    if (activeTab === 'rekap' && !rekapLoadedOnce) {
      void loadRekap(true);
    } else if (activeTab === 'detail' && !detailLoadedOnce) {
      void loadDetailInitial();
    }
  }, [activeTab, rekapLoadedOnce, detailLoadedOnce, loadRekap, loadDetailInitial]);

  const handleSyncLegacy = async () => {
    setSyncingLegacy(true);
    try {
      const res = await reconcileLoginStatsFromLogs(periodId, statsMap);
      setStatsMap(res.stats);
      setRekapLastUpdated(new Date());
      if (res.syncedCount > 0) {
        onNotify('success', `Berhasil menyinkronkan ${res.syncedCount} anggota dari riwayat login lama.`);
      } else {
        onNotify('success', 'Total login sudah sinkron dengan seluruh catatan riwayat.');
      }
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSyncingLegacy(false);
    }
  };

  const handleLoadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await loadLoginLogsPage({ periodId, pageSize: PAGE_SIZE, cursor });
      setLogs((prev) => {
        const seen = new Set(prev.map((l) => l.id));
        return [...prev, ...res.logs.filter((l) => !seen.has(l.id))];
      });
      setCursor(res.lastCursor);
      setHasMore(res.hasMore);
      setDetailLastUpdated(new Date());
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const handleOpenMemberHistory = async (member: AdminMember) => {
    setSelectedMember(member);
    setLoadingMemberLogs(true);
    try {
      const list = await loadLoginLogsForMember(periodId, member.codeHash, 250);
      setMemberLogs(list);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setLoadingMemberLogs(false);
    }
  };

  const rekapRows = useMemo(() => {
    const q = rekapSearch.trim().toLowerCase();
    const list = members.map((member) => {
      const stat = statsMap[member.codeHash];
      const total = stat?.totalCount ?? 0;
      const lastMs = toMillis(stat?.lastLoginAt);
      return {
        member,
        total,
        lastMs,
        lastWib: stat?.lastLoginAt ? formatDateTimeWib(stat.lastLoginAt) : 'Belum pernah',
      };
    });

    const filtered = list.filter((row) => {
      if (!q) return true;
      return (
        row.member.name.toLowerCase().includes(q) ||
        row.member.department.toLowerCase().includes(q) ||
        row.member.role.toLowerCase().includes(q)
      );
    });

    filtered.sort((a, b) => {
      if (rekapSort === 'total_desc') {
        if (b.total !== a.total) return b.total - a.total;
        return a.member.name.localeCompare(b.member.name, 'id');
      }
      if (rekapSort === 'total_asc') {
        if (a.total !== b.total) return a.total - b.total;
        return a.member.name.localeCompare(b.member.name, 'id');
      }
      if (rekapSort === 'last_desc') {
        if (b.lastMs !== a.lastMs) return b.lastMs - a.lastMs;
        return a.member.name.localeCompare(b.member.name, 'id');
      }
      return a.member.name.localeCompare(b.member.name, 'id');
    });

    return filtered;
  }, [members, statsMap, rekapSearch, rekapSort]);

  const detailRows = useMemo(() => {
    const q = detailSearch.trim().toLowerCase();
    return logs
      .map((log) => {
        const m = memberByHash.get(log.codeHash);
        return {
          id: log.id,
          member: m ?? null,
          name: m?.name ?? 'Anggota tidak ditemukan / sudah dihapus',
          department: m?.department ?? '—',
          role: m?.role ?? '—',
          timeWib: formatDateTimeWib(log.loggedInAt),
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.name.toLowerCase().includes(q) ||
          row.department.toLowerCase().includes(q)
        );
      });
  }, [logs, memberByHash, detailSearch]);

  const rekapTotals = useMemo(() => {
    let never = 0;
    let totalLogins = 0;
    for (const m of members) {
      const c = statsMap[m.codeHash]?.totalCount ?? 0;
      totalLogins += c;
      if (c === 0) never++;
    }
    return { never, totalLogins, loggedIn: members.length - never };
  }, [members, statsMap]);

  const safePeriodSlug =
    periodName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || periodId;

  const handleExportRekapCsv = () => {
    if (rekapRows.length === 0) {
      onNotify('error', 'Tidak ada data rekap untuk diekspor.');
      return;
    }
    const headers = ['Nama Anggota', 'Departemen', 'Jabatan', 'Total Login', 'Login Terakhir (WIB)'];
    const dataRows = rekapRows.map((r) => [
      r.member.name,
      r.member.department,
      r.member.role,
      r.total,
      r.lastWib,
    ]);
    downloadCsvFile(`rekap-login-${safePeriodSlug}.csv`, headers, dataRows);
    onNotify('success', `Berhasil mengekspor ${rekapRows.length} baris rekap login.`);
  };

  const handleExportDetailCsv = () => {
    if (detailRows.length === 0) {
      onNotify('error', 'Belum ada data detail login untuk diekspor.');
      return;
    }
    const headers = ['Nama Anggota', 'Departemen', 'Jabatan', 'Waktu Login (WIB)'];
    const dataRows = detailRows.map((r) => [r.name, r.department, r.role, r.timeWib]);
    downloadCsvFile(`detail-login-${safePeriodSlug}.csv`, headers, dataRows);
    onNotify('success', `Berhasil mengekspor ${detailRows.length} baris detail login.`);
  };

  const handleExportMemberCsv = () => {
    if (!selectedMember || memberLogs.length === 0) return;
    const headers = ['Nama Anggota', 'Departemen', 'Waktu Login (WIB)'];
    const dataRows = memberLogs.map((l) => [
      selectedMember.name,
      selectedMember.department,
      formatDateTimeWib(l.loggedInAt),
    ]);
    const memberSlug = selectedMember.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24);
    downloadCsvFile(`riwayat-login-${memberSlug}.csv`, headers, dataRows);
  };

  const handleRefresh = () => {
    if (selectedMember) {
      void handleOpenMemberHistory(selectedMember);
    } else if (activeTab === 'rekap') {
      void loadRekap(false);
    } else {
      void loadDetailInitial();
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Subtabs */}
      <section className="ios-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-[19px] font-bold text-[#0F2544] flex items-center gap-2">
              <History className="w-5 h-5 text-[#0B6B63]" />
              <span>Riwayat Login Anggota</span>
            </h2>
            <p className="text-[14px] text-[#334E68]">
              Mencatat setiap login berhasil memakai kode akses (tanpa menyimpan kode). Refresh saat sesi aktif tidak dihitung.
            </p>
            <p className="text-[12px] text-[#52637A] font-medium">
              {selectedMember
                ? `Menampilkan riwayat khusus: ${selectedMember.name}`
                : activeTab === 'rekap'
                  ? rekapLastUpdated
                    ? `Terakhir dimuat: ${formatDateTimeWib(rekapLastUpdated)} · Total ${rekapTotals.totalLogins} login (${rekapTotals.loggedIn} pernah, ${rekapTotals.never} belum pernah)`
                    : 'Belum dimuat.'
                  : detailLastUpdated
                    ? `Terakhir dimuat: ${formatDateTimeWib(detailLastUpdated)} · ${logs.length} baris dimuat`
                    : 'Belum dimuat.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={loadingStats || loadingDetail || loadingMemberLogs}
              className="ios-btn ios-btn-secondary min-h-[42px] text-[14px]"
            >
              <RefreshCw
                className={`w-4 h-4 ${
                  loadingStats || loadingDetail || loadingMemberLogs ? 'animate-spin' : ''
                }`}
              />
              <span>Muat ulang</span>
            </button>
            {activeTab === 'rekap' && !selectedMember && (
              <button
                type="button"
                onClick={handleSyncLegacy}
                disabled={syncingLegacy || loadingStats}
                className="ios-btn ios-btn-secondary min-h-[42px] text-[14px]"
                title="Hitung ulang total dari seluruh riwayat login yang sudah tersimpan tanpa menghapus data lama"
              >
                {syncingLegacy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Users className="w-4 h-4" />
                )}
                <span>Sinkronkan data lama</span>
              </button>
            )}
            <button
              type="button"
              onClick={
                selectedMember
                  ? handleExportMemberCsv
                  : activeTab === 'rekap'
                    ? handleExportRekapCsv
                    : handleExportDetailCsv
              }
              disabled={
                selectedMember
                  ? memberLogs.length === 0
                  : activeTab === 'rekap'
                    ? rekapRows.length === 0
                    : detailRows.length === 0
              }
              className="ios-btn ios-btn-primary min-h-[42px] text-[14px]"
            >
              <Download className="w-4 h-4" />
              <span>Ekspor CSV</span>
            </button>
          </div>
        </div>

        {/* Subtab Switcher */}
        {!selectedMember && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(
              [
                { key: 'rekap', label: `Rekap (${members.length})` },
                { key: 'detail', label: 'Detail' },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`min-h-[42px] px-4 rounded-full text-[14px] font-semibold transition-colors cursor-pointer press-scale ${
                  activeTab === t.key
                    ? 'bg-[#0F2544] text-white shadow-sm'
                    : 'bg-white text-[#334E68] border border-[#0F2544]/10 hover:bg-[#F8FAFC]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {/* Search & Sort Controls */}
        {!selectedMember && activeTab === 'rekap' && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[#52637A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={rekapSearch}
                onChange={(e) => setRekapSearch(e.target.value)}
                placeholder="Cari nama, departemen, atau jabatan..."
                className="ios-input pl-10 min-h-[42px] text-[14px]"
              />
            </div>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-[#334E68]">
              <ArrowUpDown className="w-4 h-4 text-[#52637A]" />
              <span>Urutkan:</span>
              <select
                value={rekapSort}
                onChange={(e) => setRekapSort(e.target.value as RekapSortKey)}
                className="ios-input min-h-[42px] py-1.5 px-3 text-[14px] w-auto"
              >
                <option value="total_desc">Total terbanyak</option>
                <option value="total_asc">Total tersedikit (0 dulu)</option>
                <option value="last_desc">Login terakhir</option>
                <option value="name_asc">Nama (A–Z)</option>
              </select>
            </label>
          </div>
        )}

        {!selectedMember && activeTab === 'detail' && (
          <div className="relative max-w-sm">
            <Search className="w-4 h-4 text-[#52637A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={detailSearch}
              onChange={(e) => setDetailSearch(e.target.value)}
              placeholder="Cari nama anggota atau departemen..."
              className="ios-input pl-10 min-h-[42px] text-[14px]"
            />
          </div>
        )}
      </section>

      {/* Riwayat Khusus 1 Anggota (saat nama diklik) */}
      {selectedMember ? (
        <section className="ios-card overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#0F2544]/10 flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC]">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedMember(null);
                  setMemberLogs([]);
                }}
                className="ios-btn ios-btn-secondary min-h-[38px] px-3 text-[13px]"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali</span>
              </button>
              <div className="min-w-0">
                <h3 className="text-[16px] font-bold text-[#0F2544] truncate">
                  {selectedMember.name}
                </h3>
                <p className="text-[13px] text-[#52637A] truncate">
                  {selectedMember.department || '—'} · {selectedMember.role || '—'} ·{' '}
                  {statsMap[selectedMember.codeHash]?.totalCount ?? memberLogs.length} total login
                </p>
              </div>
            </div>
          </div>

          {loadingMemberLogs ? (
            <div className="p-10 flex items-center justify-center gap-2 text-[14px] text-[#334E68]">
              <Loader2 className="w-5 h-5 animate-spin text-[#0B6B63]" />
              <span>Memuat riwayat login {selectedMember.name}...</span>
            </div>
          ) : memberLogs.length === 0 ? (
            <div className="p-10 text-center text-[14px] text-[#52637A]">
              Anggota ini belum pernah tercatat login pada periode ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[14px]">
                <thead>
                  <tr className="bg-[#0F2544]/90 text-white text-[13px]">
                    <th className="py-3 px-4 font-semibold w-16">#</th>
                    <th className="py-3 px-4 font-semibold">Waktu Login (WIB)</th>
                    <th className="py-3 px-4 font-semibold">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0F2544]/10">
                  {memberLogs.map((log, idx) => {
                    const isLegacy = log.id.startsWith(`${log.codeHash}_`);
                    return (
                      <tr key={log.id} className="hover:bg-white/45">
                        <td className="py-3 px-4 text-[#52637A] tabular-nums">{idx + 1}</td>
                        <td className="py-3 px-4 font-mono text-[13px] text-[#0B6B63] whitespace-nowrap">
                          {formatDateTimeWib(log.loggedInAt)}
                        </td>
                        <td className="py-3 px-4 text-[13px] text-[#52637A]">
                          {isLegacy ? 'Riwayat lama (per hari)' : 'Login tercatat'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : activeTab === 'rekap' ? (
        /* Tab Rekap */
        <section className="ios-card overflow-hidden">
          {loadingStats ? (
            <div className="p-10 flex items-center justify-center gap-2 text-[14px] text-[#334E68]">
              <Loader2 className="w-5 h-5 animate-spin text-[#0B6B63]" />
              <span>Memuat rekap login anggota...</span>
            </div>
          ) : rekapRows.length === 0 ? (
            <div className="p-10 text-center text-[14px] text-[#52637A]">
              Tidak ada anggota yang cocok dengan pencarian.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[14px]">
                <thead>
                  <tr className="bg-[#0F2544]/90 text-white text-[13px]">
                    <th className="py-3 px-4 font-semibold">Nama Anggota</th>
                    <th className="py-3 px-4 font-semibold">Departemen</th>
                    <th className="py-3 px-4 font-semibold text-right">Total Login</th>
                    <th className="py-3 px-4 font-semibold">Login Terakhir (WIB)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0F2544]/10">
                  {rekapRows.map((row) => (
                    <tr key={row.member.id} className="hover:bg-white/45">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => void handleOpenMemberHistory(row.member)}
                          className="font-semibold text-[#0F2544] hover:text-[#0B6B63] underline decoration-[#0B6B63]/40 text-left cursor-pointer"
                        >
                          {row.member.name}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-[#334E68]">
                        {row.member.department || '—'}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold">
                        <span
                          className={
                            row.total === 0 ? 'text-[#92400E]' : 'text-[#0B6B63]'
                          }
                        >
                          {row.total}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[13px] text-[#334E68] whitespace-nowrap">
                        {row.lastWib}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        /* Tab Detail */
        <section className="ios-card overflow-hidden">
          {loadingDetail ? (
            <div className="p-10 flex items-center justify-center gap-2 text-[14px] text-[#334E68]">
              <Loader2 className="w-5 h-5 animate-spin text-[#0B6B63]" />
              <span>Memuat 50 riwayat login terbaru...</span>
            </div>
          ) : detailRows.length === 0 ? (
            <div className="p-10 text-center space-y-1">
              <p className="text-[16px] font-bold text-[#0F2544]">
                {detailSearch.trim()
                  ? 'Nama tidak ditemukan pada data yang sudah dimuat.'
                  : 'Belum ada riwayat login tercatat.'}
              </p>
              <p className="text-[14px] text-[#52637A]">
                {hasMore
                  ? 'Tekan "Muat lagi" untuk mencari di halaman berikutnya.'
                  : 'Riwayat akan muncul otomatis saat anggota berhasil masuk ke portal.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[14px]">
                <thead>
                  <tr className="bg-[#0F2544]/90 text-white text-[13px]">
                    <th className="py-3 px-4 font-semibold">Nama Anggota</th>
                    <th className="py-3 px-4 font-semibold">Departemen</th>
                    <th className="py-3 px-4 font-semibold">Jabatan</th>
                    <th className="py-3 px-4 font-semibold">Waktu Login (WIB)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0F2544]/10">
                  {detailRows.map((row) => (
                    <tr key={row.id} className="hover:bg-white/45">
                      <td className="py-3 px-4">
                        {row.member ? (
                          <button
                            type="button"
                            onClick={() => void handleOpenMemberHistory(row.member!)}
                            className="font-semibold text-[#0F2544] hover:text-[#0B6B63] underline decoration-[#0B6B63]/40 text-left cursor-pointer"
                          >
                            {row.name}
                          </button>
                        ) : (
                          <span className="text-[#52637A]">{row.name}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#334E68]">{row.department}</td>
                      <td className="py-3 px-4 text-[#334E68]">{row.role}</td>
                      <td className="py-3 px-4 font-mono text-[13px] text-[#0B6B63] whitespace-nowrap">
                        {row.timeWib}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {hasMore && !loadingDetail && (
            <div className="p-4 border-t border-[#0F2544]/10 flex justify-center">
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="ios-btn ios-btn-secondary min-h-[42px] text-[14px]"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Memuat...</span>
                  </>
                ) : (
                  <span>Muat lagi (50 berikutnya)</span>
                )}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
