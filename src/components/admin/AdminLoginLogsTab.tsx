import { Download, History, Loader2, RefreshCw, Search, UserX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { formatReadableError } from '../../lib/firebase';
import {
  computeNeverLoggedInMembers,
  loadLoginLogsPage,
} from '../../lib/firestoreService';
import type { AdminMember, LoginLog } from '../../lib/types';
import { downloadCsvFile, formatDateTimeWib } from '../../lib/utils';

interface AdminLoginLogsTabProps {
  periodId: string;
  periodName: string;
  members: AdminMember[];
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const PAGE_SIZE = 50;

export function AdminLoginLogsTab({
  periodId,
  periodName,
  members,
  onNotify,
}: AdminLoginLogsTabProps) {
  const [logs, setLogs] = useState<LoginLog[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [search, setSearch] = useState('');

  // Daftar "Belum pernah login" dihitung HANYA saat admin menekan tombol
  const [neverLoggedIn, setNeverLoggedIn] = useState<AdminMember[] | null>(null);
  const [checkingNever, setCheckingNever] = useState(false);

  const memberByHash = useMemo(() => {
    const map = new Map<string, AdminMember>();
    for (const m of members) {
      map.set(m.codeHash, m);
    }
    return map;
  }, [members]);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    try {
      const res = await loadLoginLogsPage({ periodId, pageSize: PAGE_SIZE, cursor: null });
      setLogs(res.logs);
      setCursor(res.lastCursor);
      setHasMore(res.hasMore);
      setLastUpdatedAt(new Date());
      setNeverLoggedIn(null);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setLoading(false);
    }
  }, [periodId, onNotify]);

  // Hanya dimuat sekali saat tab dibuka (tanpa realtime listener agar hemat kuota Firebase)
  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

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
      setLastUpdatedAt(new Date());
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const handleCheckNeverLoggedIn = async () => {
    setCheckingNever(true);
    try {
      const list = await computeNeverLoggedInMembers(periodId, members);
      setNeverLoggedIn(list);
      onNotify('success', `Ditemukan ${list.length} anggota yang belum pernah login.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setCheckingNever(false);
    }
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs
      .map((log) => {
        const m = memberByHash.get(log.codeHash);
        const dateSuffixIdx = log.id.lastIndexOf('_');
        const utcDate = dateSuffixIdx > 0 ? log.id.slice(dateSuffixIdx + 1) : '';
        return {
          id: log.id,
          name: m?.name ?? 'Anggota tidak ditemukan / sudah dihapus',
          department: m?.department ?? '—',
          role: m?.role ?? '—',
          utcDate,
          timeWib: formatDateTimeWib(log.loggedInAt),
          matched: Boolean(m),
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.name.toLowerCase().includes(q) ||
          row.department.toLowerCase().includes(q)
        );
      });
  }, [logs, memberByHash, search]);

  const handleExportCsv = () => {
    if (rows.length === 0) {
      onNotify('error', 'Belum ada data riwayat login untuk diekspor.');
      return;
    }
    const headers = ['Nama Anggota', 'Departemen', 'Jabatan', 'Waktu Login (WIB)', 'Tanggal UTC'];
    const dataRows = rows.map((r) => [r.name, r.department, r.role, r.timeWib, r.utcDate]);
    const safePeriod = periodName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || periodId;
    downloadCsvFile(`riwayat-login-${safePeriod}.csv`, headers, dataRows);
    onNotify('success', `Berhasil mengekspor ${rows.length} baris riwayat login.`);
  };

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <section className="ios-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-[19px] font-bold text-[#0F2544] flex items-center gap-2">
              <History className="w-5 h-5 text-[#0B6B63]" />
              <span>Riwayat Login Anggota</span>
            </h2>
            <p className="text-[14px] text-[#334E68]">
              Mencatat login berhasil maksimal 1 kali per anggota per hari (UTC) tanpa menyimpan kode akses. Waktu ditampilkan dalam WIB.
            </p>
            {lastUpdatedAt && (
              <p className="text-[12px] text-[#52637A] font-medium">
                Terakhir dimuat: {formatDateTimeWib(lastUpdatedAt)} · {logs.length} baris dimuat
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadInitial}
              disabled={loading}
              className="ios-btn ios-btn-secondary min-h-[42px] text-[14px]"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Muat ulang</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={rows.length === 0}
              className="ios-btn ios-btn-secondary min-h-[42px] text-[14px]"
            >
              <Download className="w-4 h-4" />
              <span>Ekspor CSV</span>
            </button>
            <button
              type="button"
              onClick={handleCheckNeverLoggedIn}
              disabled={checkingNever}
              className="ios-btn ios-btn-primary min-h-[42px] text-[14px]"
            >
              {checkingNever ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserX className="w-4 h-4" />
              )}
              <span>Belum pernah login</span>
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-[#52637A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama anggota atau departemen..."
            className="ios-input pl-10 min-h-[42px] text-[14px]"
          />
        </div>
      </section>

      {/* Hasil "Belum pernah login" (on demand) */}
      {neverLoggedIn !== null && (
        <section className="ios-card p-5 space-y-3 border border-[#FDE68A] bg-[#FFFBEB]/80">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[16px] font-bold text-[#92400E]">
              Anggota belum pernah login ({neverLoggedIn.length} dari {members.length})
            </h3>
            <button
              type="button"
              onClick={() => setNeverLoggedIn(null)}
              className="text-[13px] font-semibold text-[#92400E] underline cursor-pointer"
            >
              Tutup
            </button>
          </div>
          {neverLoggedIn.length === 0 ? (
            <p className="text-[14px] text-[#0B6B63] font-medium">
              Semua anggota sudah pernah login setidaknya sekali pada periode ini.
            </p>
          ) : (
            <div className="max-h-60 overflow-y-auto divide-y divide-[#FDE68A]/70 rounded-[14px] bg-white/80 border border-[#FDE68A]">
              {neverLoggedIn.map((m) => (
                <div key={m.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-[14px]">
                  <span className="font-semibold text-[#0F2544] truncate">{m.name}</span>
                  <span className="text-[#52637A] shrink-0 text-[13px]">{m.department || '—'}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Tabel Riwayat Login */}
      <section className="ios-card overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-[14px] text-[#334E68]">
            <Loader2 className="w-5 h-5 animate-spin text-[#0B6B63]" />
            <span>Memuat 50 riwayat login terbaru...</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-[16px] font-bold text-[#0F2544]">
              {search.trim() ? 'Nama tidak ditemukan pada data yang sudah dimuat.' : 'Belum ada riwayat login tercatat.'}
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
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-white/45">
                    <td className="py-3 px-4 font-semibold text-[#0F2544]">{row.name}</td>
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

        {hasMore && !loading && (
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
    </div>
  );
}
