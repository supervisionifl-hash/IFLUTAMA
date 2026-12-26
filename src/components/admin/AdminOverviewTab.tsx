import { collection, getCountFromServer } from 'firebase/firestore';
import {
  BarChart3,
  Calendar,
  CalendarCheck,
  Check,
  ChevronRight,
  Clock,
  Database,
  FileBarChart2,
  Lock,
  Pencil,
  Target,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { db, formatReadableError } from '../../lib/firebase';
import { loadLatestLoginLog, updatePeriodSettings } from '../../lib/firestoreService';
import type { AdminDashboardData, LoginLog } from '../../lib/types';
import {
  formatDateTimeWib,
  formatDeadlineId,
  formatPercent,
  getPeriodQuestionItems,
  isPeriodClosedNow,
} from '../../lib/utils';
import { AnimatedNumber } from '../AnimatedNumber';

export type OverviewQuickTarget =
  | 'members'
  | 'login_logs'
  | 'attendance'
  | 'kpi'
  | 'peer_monitoring'
  | 'raport';

interface AdminOverviewTabProps {
  data: AdminDashboardData;
  seeding: boolean;
  onSeedSample: () => void;
  onGoToData: () => void;
  onNavigate?: (target: OverviewQuickTarget) => void;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: AdminDashboardData) => AdminDashboardData) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function AdminOverviewTab({
  data,
  seeding,
  onSeedSample,
  onGoToData,
  onNavigate,
  onRefresh,
  onPatchData,
  onNotify,
}: AdminOverviewTabProps) {
  const { period, members, assignments, responses } = data;

  const [editingDeadline, setEditingDeadline] = useState(false);
  const [deadlineDraft, setDeadlineDraft] = useState(period.deadline);
  const [savingDeadline, setSavingDeadline] = useState(false);
  const [togglingOpen, setTogglingOpen] = useState(false);

  // Lightweight overview counts (1 aggregation read per collection, no doc payloads)
  const [counts, setCounts] = useState<{
    events: number | null;
    meetings: number | null;
    kpiInputs: number | null;
    publishedRaports: number | null;
  }>({ events: null, meetings: null, kpiInputs: null, publishedRaports: null });
  const [latestLogin, setLatestLogin] = useState<LoginLog | null>(null);
  const [latestLoginLoaded, setLatestLoginLoaded] = useState(false);

  useEffect(() => {
    setDeadlineDraft(period.deadline);
    setEditingDeadline(false);
  }, [period.id, period.deadline]);

  useEffect(() => {
    let active = true;
    setLatestLoginLoaded(false);
    Promise.all([
      getCountFromServer(collection(db, 'periods', period.id, 'events')).then((s) => s.data().count).catch(() => null),
      getCountFromServer(collection(db, 'periods', period.id, 'meetings')).then((s) => s.data().count).catch(() => null),
      getCountFromServer(collection(db, 'periods', period.id, 'raport_inputs')).then((s) => s.data().count).catch(() => null),
      getCountFromServer(collection(db, 'periods', period.id, 'published_raports')).then((s) => s.data().count).catch(() => null),
      loadLatestLoginLog(period.id).catch(() => null),
    ]).then(([eventsCount, meetingsCount, kpiCount, publishedCount, lastLog]) => {
      if (!active) return;
      setCounts({
        events: eventsCount,
        meetings: meetingsCount,
        kpiInputs: kpiCount,
        publishedRaports: publishedCount,
      });
      setLatestLogin(lastLog);
      setLatestLoginLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [period.id, members.length]);

  const submittedIds = useMemo(() => new Set(responses.map((r) => r.assignmentId)), [responses]);
  const totalAssignments = assignments.length;
  const doneAssignments = useMemo(
    () => assignments.filter((a) => submittedIds.has(a.id)).length,
    [assignments, submittedIds]
  );
  const pendingAssignments = Math.max(0, totalAssignments - doneAssignments);
  const overallPct = totalAssignments > 0 ? Math.round((doneAssignments / totalAssignments) * 100) : 0;
  const questionCount = useMemo(() => getPeriodQuestionItems(period).length, [period]);

  const departmentStats = useMemo(() => {
    const memberById = new Map(members.map((m) => [m.id, m]));
    const stats = new Map<string, { name: string; total: number; done: number }>();

    for (const asg of assignments) {
      const evaluator = memberById.get(asg.evaluatorId);
      const dept = evaluator?.department?.trim() || 'Tanpa Departemen';
      const entry = stats.get(dept) ?? { name: dept, total: 0, done: 0 };
      entry.total += 1;
      if (submittedIds.has(asg.id)) entry.done += 1;
      stats.set(dept, entry);
    }

    return Array.from(stats.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [members, assignments, submittedIds]);

  const activeMembersCount = useMemo(() => members.filter((m) => m.active).length, [members]);
  const closedNow = isPeriodClosedNow(period);
  const memberByHash = useMemo(() => new Map(members.map((m) => [m.codeHash, m])), [members]);
  const latestLoginMemberName = latestLogin
    ? memberByHash.get(latestLogin.codeHash)?.name ?? 'Anggota'
    : null;

  const handleCardClick = (target: OverviewQuickTarget) => {
    if (onNavigate) {
      onNavigate(target);
    } else if (target === 'members' || target === 'login_logs') {
      onGoToData();
    }
  };

  const handleSaveDeadline = async (nextDeadline: string) => {
    setSavingDeadline(true);
    try {
      const localPatch = await updatePeriodSettings(period.id, { deadline: nextDeadline });
      setEditingDeadline(false);
      if (onPatchData) {
        onPatchData((prev) => ({ ...prev, period: { ...prev.period, ...localPatch } }));
      } else {
        await onRefresh();
      }
      onNotify(
        'success',
        nextDeadline ? `Tenggat diubah ke ${formatDeadlineId(nextDeadline)}.` : 'Tenggat dihapus.'
      );
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingDeadline(false);
    }
  };

  const handleToggleOpen = async () => {
    setTogglingOpen(true);
    try {
      const nextOpen = !period.isOpen;
      const localPatch = await updatePeriodSettings(period.id, { isOpen: nextOpen });
      if (onPatchData) {
        onPatchData((prev) => ({ ...prev, period: { ...prev.period, ...localPatch } }));
      } else {
        await onRefresh();
      }
      onNotify('success', nextOpen ? 'Periode dibuka kembali.' : 'Periode ditutup sementara.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setTogglingOpen(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Period Summary Hero */}
      <section className="ios-card p-6 sm:p-7 space-y-5 animate-card-enter" style={{ ['--stagger' as string]: 0 }}>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <h2 className="text-[24px] sm:text-[28px] font-bold text-[#0F2544] tracking-tight leading-tight">
              {period.name}
            </h2>
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] text-[#4A5D75]">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {!closedNow ? (
                  <>
                    <Unlock className="w-4 h-4 text-[#0D9488]" />
                    <span className="text-[#0B6B63]">Dibuka</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4 text-[#B45309]" />
                    <span className="text-[#92400E]">Sudah ditutup</span>
                  </>
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-4 h-4" />
                <span>Tenggat: {formatDeadlineId(period.deadline)}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{activeMembersCount} anggota</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{questionCount} pertanyaan</span>
            </p>
          </div>

          <div className="text-left sm:text-right shrink-0">
            <p className="text-[13px] font-medium text-[#52637A]">Capaian Peer</p>
            <p className="text-[32px] font-bold text-[#0F2544] tabular-nums leading-none mt-1">
              <AnimatedNumber value={overallPct} />%
            </p>
          </div>
        </div>

        <div className="w-full h-2.5 bg-white/40 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#0D9488] rounded-full progress-fill"
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, overallPct / 100))})` }}
          />
        </div>

        {/* Inline quick controls */}
        <div className="pt-4 border-t border-[#0F2544]/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {editingDeadline ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                id="quick-deadline"
                type="date"
                value={deadlineDraft}
                onChange={(e) => setDeadlineDraft(e.target.value)}
                aria-label="Tanggal tenggat"
                className="ios-input w-auto"
              />
              <button
                type="button"
                disabled={savingDeadline}
                onClick={() => handleSaveDeadline(deadlineDraft)}
                className="ios-btn ios-btn-primary text-[15px]"
              >
                <Check className="w-4 h-4" />
                <span>Simpan</span>
              </button>
              {period.deadline && (
                <button
                  type="button"
                  disabled={savingDeadline}
                  onClick={() => handleSaveDeadline('')}
                  className="ios-btn ios-btn-secondary text-[#B91C1C] border-[#FECACA] text-[15px]"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Hapus</span>
                </button>
              )}
              <button
                type="button"
                disabled={savingDeadline}
                onClick={() => {
                  setDeadlineDraft(period.deadline);
                  setEditingDeadline(false);
                }}
                className="ios-btn ios-btn-secondary text-[15px]"
              >
                <X className="w-4 h-4" />
                <span>Batal</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditingDeadline(true)}
              className="ios-btn ios-btn-secondary self-start text-[15px]"
            >
              <Pencil className="w-4 h-4 text-[#0D9488]" />
              <span>{period.deadline ? 'Ubah Tenggat' : 'Atur Tenggat'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={togglingOpen}
            onClick={handleToggleOpen}
            className={`ios-btn self-start sm:self-auto text-[15px] ${
              period.isOpen
                ? 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]'
                : 'bg-[#ECFDF9] text-[#0B6B63] border border-[#99F6E4]'
            }`}
          >
            {period.isOpen ? (
              <>
                <Lock className="w-4 h-4" />
                <span>Tutup Periode</span>
              </>
            ) : (
              <>
                <Unlock className="w-4 h-4" />
                <span>Buka Periode</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* 6 Balanced Clickable Portal HRD Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
        <button
          type="button"
          onClick={() => handleCardClick('members')}
          className="ios-card p-5 text-left hover:bg-white/80 transition-colors cursor-pointer group animate-card-enter flex flex-col justify-between gap-2"
          style={{ ['--stagger' as string]: 1 }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#52637A]">
              <Users className="w-4 h-4 text-[#0D9488]" />
              <span>Jumlah Anggota</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0F2544] transition-colors" />
          </div>
          <p className="text-[28px] sm:text-[32px] font-bold text-[#0F2544] tabular-nums leading-none">
            <AnimatedNumber value={members.length} />
          </p>
          <p className="text-[13px] text-[#52637A] tabular-nums">
            {activeMembersCount} aktif · {departmentStats.length} departemen
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCardClick('attendance')}
          className="ios-card p-5 text-left hover:bg-white/80 transition-colors cursor-pointer group animate-card-enter flex flex-col justify-between gap-2"
          style={{ ['--stagger' as string]: 2 }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#52637A]">
              <CalendarCheck className="w-4 h-4 text-[#0D9488]" />
              <span>Kehadiran &amp; Keaktifan</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0F2544] transition-colors" />
          </div>
          <p className="text-[28px] sm:text-[32px] font-bold text-[#0F2544] tabular-nums leading-none">
            {counts.meetings !== null ? <AnimatedNumber value={counts.meetings} /> : '—'}
          </p>
          <p className="text-[13px] text-[#52637A] tabular-nums">
            {counts.meetings !== null ? `pertemuan · ${counts.events ?? 0} event` : 'Buka untuk kelola pertemuan'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCardClick('kpi')}
          className="ios-card p-5 text-left hover:bg-white/80 transition-colors cursor-pointer group animate-card-enter flex flex-col justify-between gap-2"
          style={{ ['--stagger' as string]: 3 }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#52637A]">
              <Target className="w-4 h-4 text-[#0D9488]" />
              <span>KPI</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0F2544] transition-colors" />
          </div>
          <p className="text-[28px] sm:text-[32px] font-bold text-[#0F2544] tabular-nums leading-none">
            {counts.kpiInputs !== null ? <AnimatedNumber value={counts.kpiInputs} /> : '—'}
          </p>
          <p className="text-[13px] text-[#52637A] tabular-nums">
            {counts.kpiInputs !== null
              ? `dari ${members.length} anggota tercatat`
              : 'Impor CSV & rekap bulanan'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCardClick('peer_monitoring')}
          className="ios-card p-5 text-left hover:bg-white/80 transition-colors cursor-pointer group animate-card-enter flex flex-col justify-between gap-2"
          style={{ ['--stagger' as string]: 4 }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#52637A]">
              <BarChart3 className="w-4 h-4 text-[#0D9488]" />
              <span>Progres Peer</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0F2544] transition-colors" />
          </div>
          <p className="text-[28px] sm:text-[32px] font-bold text-[#0D9488] tabular-nums leading-none">
            <AnimatedNumber value={overallPct} />%
          </p>
          <p className="text-[13px] text-[#52637A] tabular-nums">
            {doneAssignments}/{totalAssignments} selesai ({formatPercent(pendingAssignments, totalAssignments)} tersisa)
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCardClick('raport')}
          className="ios-card p-5 text-left hover:bg-white/80 transition-colors cursor-pointer group animate-card-enter flex flex-col justify-between gap-2"
          style={{ ['--stagger' as string]: 5 }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#52637A]">
              <FileBarChart2 className="w-4 h-4 text-[#0D9488]" />
              <span>Status Raport</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0F2544] transition-colors" />
          </div>
          <p className="text-[28px] sm:text-[32px] font-bold text-[#0F2544] tabular-nums leading-none">
            {counts.publishedRaports !== null ? <AnimatedNumber value={counts.publishedRaports} /> : '—'}
          </p>
          <p className="text-[13px] text-[#52637A] tabular-nums">
            {counts.publishedRaports !== null
              ? `terbit dari ${members.length} anggota`
              : 'Buka untuk kelola & terbit'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCardClick('login_logs')}
          className="ios-card p-5 text-left hover:bg-white/80 transition-colors cursor-pointer group animate-card-enter flex flex-col justify-between gap-2"
          style={{ ['--stagger' as string]: 6 }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#52637A]">
              <Clock className="w-4 h-4 text-[#0D9488]" />
              <span>Login Terakhir</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0F2544] transition-colors" />
          </div>
          <p className="text-[18px] sm:text-[20px] font-bold text-[#0F2544] leading-snug truncate">
            {!latestLoginLoaded
              ? 'Memuat...'
              : latestLoginMemberName ?? 'Belum ada login'}
          </p>
          <p className="text-[13px] text-[#52637A] tabular-nums truncate">
            {!latestLoginLoaded
              ? 'Riwayat login harian'
              : latestLogin?.loggedInAt
                ? formatDateTimeWib(latestLogin.loggedInAt)
                : 'Klik untuk lihat riwayat login'}
          </p>
        </button>
      </section>

      {/* Empty State */}
      {members.length === 0 && (
        <section className="ios-card p-7 sm:p-9 text-center animate-card-enter">
          <div className="w-14 h-14 mx-auto rounded-[18px] bg-[#E8EEF6] text-[#0F2544] flex items-center justify-center">
            <Database className="w-7 h-7" />
          </div>
          <h3 className="mt-4 text-[22px] font-bold text-[#0F2544]">
            Belum ada data anggota
          </h3>
          <p className="mt-2 text-[16px] text-[#4A5D75] max-w-lg mx-auto leading-relaxed">
            Unggah file <span className="font-mono text-[14px]">anggota.csv</span> dan{' '}
            <span className="font-mono text-[14px]">pembagian.csv</span> di menu{' '}
            <strong>Anggota</strong>, atau coba muat data contoh dulu.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
            <button
              type="button"
              onClick={onGoToData}
              className="ios-btn ios-btn-navy"
            >
              Buka Menu Anggota
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedSample}
              className="ios-btn ios-btn-secondary text-[#0B6B63]"
            >
              {seeding ? 'Memuat contoh...' : 'Muat Data Contoh (6 Anggota)'}
            </button>
          </div>
        </section>
      )}

      {/* Progress per Department */}
      {departmentStats.length > 0 && (
        <section className="ios-card overflow-hidden animate-card-enter" style={{ ['--stagger' as string]: 5 }}>
          <div className="px-5 sm:px-6 py-4 border-b border-[#0F2544]/[0.08] flex items-center justify-between gap-4">
            <h3 className="text-[18px] font-bold text-[#0F2544]">
              Progres per Departemen
            </h3>
            <span className="text-[13px] text-[#52637A]">Dari penilai</span>
          </div>
          <div className="divide-y divide-[#0F2544]/[0.07]">
            {departmentStats.map((dept) => {
              const pct = dept.total > 0 ? Math.round((dept.done / dept.total) * 100) : 0;
              return (
                <div key={dept.name} className="px-5 sm:px-6 py-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[16px] font-semibold text-[#0F2544]">{dept.name}</span>
                    <div className="flex items-center gap-3 text-[14px] tabular-nums">
                      <span className="text-[#52637A]">
                        {dept.done} / {dept.total}
                      </span>
                      <span className="font-mono font-bold text-[#0F2544] w-12 text-right">
                        {pct}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-2.5 bg-[#E8EEF6] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full progress-fill ${
                        pct === 100 ? 'bg-[#0D9488]' : 'bg-[#0F2544]'
                      }`}
                      style={{ transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
