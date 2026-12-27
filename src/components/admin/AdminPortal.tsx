import { TermRaportPicker } from './TermRaportPicker';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  ArrowLeft,
  CalendarCheck,
  ChevronRight,
  ClipboardList,
  FileBarChart2,
  FolderPlus,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
  RefreshCw,
  Settings,
  Target,
  Users,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from 'react';
import { DEFAULT_PERIOD_NAME } from '../../lib/constants';
import { useCopy } from '../../lib/CopyContext';
import { useLiquidTheme } from '../../lib/LiquidThemeContext';
import { auth, signInAdminWithGoogle } from '../../lib/adminAuth';
import { formatReadableError } from '../../lib/firebase';
import {
  checkEmailIsAdmin,
  createPeriod,
  listPeriods,
  loadAdminDashboardData,
  setActivePeriodId,
  syncLegacyPeriodDeadline,
} from '../../lib/firestoreService';
import type { AdminDashboardData, Period } from '../../lib/types';
import { useAutoHideSidebar } from '../../lib/useAutoHideSidebar';
import { BrandLogo } from '../BrandLogo';
import { LiquidSummaryPanel } from '../LiquidSummaryPanel';
import { Modal } from '../Modal';
import { AppBootSkeleton, ContentCardSkeleton } from '../Skeleton';
import { FloatingBottomTabBar, type SlidingTabItem } from '../SlidingTabBar';
import { AdminLoginView } from './AdminLoginView';
import type { OverviewQuickTarget } from './AdminOverviewTab';

const AdminAppearanceTab = lazy(() =>
  import('./AdminAppearanceTab').then((m) => ({ default: m.AdminAppearanceTab }))
);
const AdminCopyTab = lazy(() =>
  import('./AdminCopyTab').then((m) => ({ default: m.AdminCopyTab }))
);
const AdminDataTab = lazy(() =>
  import('./AdminDataTab').then((m) => ({ default: m.AdminDataTab }))
);
const AdminLoginLogsTab = lazy(() =>
  import('./AdminLoginLogsTab').then((m) => ({ default: m.AdminLoginLogsTab }))
);
const AdminMonitoringTab = lazy(() =>
  import('./AdminMonitoringTab').then((m) => ({ default: m.AdminMonitoringTab }))
);
const AdminOverviewTab = lazy(() =>
  import('./AdminOverviewTab').then((m) => ({ default: m.AdminOverviewTab }))
);
const AdminRaportTab = lazy(() =>
  import('./AdminRaportTab').then((m) => ({ default: m.AdminRaportTab }))
);
const AdminResultsTab = lazy(() =>
  import('./AdminResultsTab').then((m) => ({ default: m.AdminResultsTab }))
);
const AdminSettingsTab = lazy(() =>
  import('./AdminSettingsTab').then((m) => ({ default: m.AdminSettingsTab }))
);

interface AdminPortalProps {
  onBackHome: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type AdminTab =
  | 'overview'
  | 'members'
  | 'attendance'
  | 'kpi'
  | 'peer'
  | 'raport'
  | 'settings';

type MembersSubTab = 'data' | 'codes' | 'login_logs';
type PeerSubTab = 'assignments' | 'questions' | 'status' | 'monitoring' | 'results' | 'raters';
type SettingsSubTab = 'period' | 'admin' | 'email_template' | 'identity' | 'appearance' | 'danger';
type MobileNavKey = 'overview' | 'members' | 'raport' | 'more';

const NAV_ITEMS: Array<{
  key: AdminTab;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: 'overview', label: 'Beranda', description: 'Ringkasan 6 indikator utama HRD', icon: LayoutDashboard },
  { key: 'members', label: 'Anggota', description: 'Data, kode akses, & riwayat login', icon: Users },
  { key: 'attendance', label: 'Kehadiran & Keaktifan', description: 'Program/Event, pertemuan, & impor', icon: CalendarCheck },
  { key: 'kpi', label: 'KPI', description: 'Impor CSV & rekap bulanan', icon: Target },
  { key: 'peer', label: 'Peer Assessment', description: 'Penilai, pertanyaan, tenggat, progres, & nilai', icon: ClipboardList },
  { key: 'raport', label: 'Raport', description: 'Rekap, terbit, bobot, lampiran, & email', icon: FileBarChart2 },
  { key: 'settings', label: 'Pengaturan', description: 'Periode, admin HRD, template, tampilan, & hapus', icon: Settings },
];

const MORE_KEYS: AdminTab[] = ['attendance', 'kpi', 'peer', 'settings'];

export function AdminPortal({ onBackHome, onNotify }: AdminPortalProps) {
  const { t } = useCopy();
  const { isLiquid } = useLiquidTheme();
  const sidebar = useAutoHideSidebar('ifl_sidebar_admin_mode_v1');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [membersSub, setMembersSub] = useState<MembersSubTab>('data');
  const [peerSub, setPeerSub] = useState<PeerSubTab>('assignments');
  const [settingsSub, setSettingsSub] = useState<SettingsSubTab>('period');
  const [moreOpen, setMoreOpen] = useState(false);

  const [periods, setPeriods] = useState<Period[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(null);
  const [dashboardData, setDashboardData] = useState<AdminDashboardData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [firstPeriodName, setFirstPeriodName] = useState(DEFAULT_PERIOD_NAME);
  const [firstPeriodDeadline, setFirstPeriodDeadline] = useState('');
  const [creatingFirst, setCreatingFirst] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser && currentUser.emailVerified) {
        const allowed = await checkEmailIsAdmin(currentUser.email);
        setIsAdmin(allowed);
      } else {
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshPeriod = useCallback(async (targetId?: string) => {
    setLoadingData(true);
    setDataError(null);
    try {
      const { periods: list, activePeriodId } = await listPeriods();
      setPeriods(list);

      if (list.length === 0) {
        setSelectedPeriodId(null);
        setDashboardData(null);
        return;
      }

      const nextId =
        targetId && list.some((p) => p.id === targetId)
          ? targetId
          : activePeriodId && list.some((p) => p.id === activePeriodId)
            ? activePeriodId
            : list[0].id;
      setSelectedPeriodId(nextId);
      const loaded = await loadAdminDashboardData(nextId);
      setDashboardData(loaded);

      // Backfill deadlineAt WIB timestamp for legacy periods that only have string deadline
      syncLegacyPeriodDeadline(loaded.period)
        .then((syncedPeriod) => {
          if (syncedPeriod !== loaded.period) {
            setDashboardData((prev) =>
              prev && prev.period.id === loaded.period.id
                ? { ...prev, period: syncedPeriod }
                : prev
            );
            setPeriods((prevList) =>
              prevList.map((p) =>
                p.id === loaded.period.id ? syncedPeriod : p
              )
            );
          }
        })
        .catch(() => {
          // Non-fatal: admin can re-save deadline manually if needed
        });
    } catch (err) {
      setDataError(formatReadableError(err));
    } finally {
      setLoadingData(false);
    }
  }, []);

  const patchDashboardData = useCallback(
    (updater: (prev: AdminDashboardData) => AdminDashboardData) => {
      setDashboardData((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        if (next.period !== prev.period) {
          setPeriods((prevList) =>
            prevList.map((p) => (p.id === next.period.id ? next.period : p))
          );
        }
        return next;
      });
    },
    []
  );

  useEffect(() => {
    if (!authReady || !user || !isAdmin) return;
    refreshPeriod();
  }, [authReady, user, isAdmin, refreshPeriod]);

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInAdminWithGoogle();
    } catch (err) {
      setAuthError(formatReadableError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setMoreOpen(false);
    await signOut(auth);
    setDashboardData(null);
    setPeriods([]);
    setSelectedPeriodId(null);
  };

  const handleSwitchPeriod = async (nextId: string) => {
    setSelectedPeriodId(nextId);
    await refreshPeriod(nextId);
  };

  const handleSetActiveForMembers = async () => {
    if (!selectedPeriodId) return;
    try {
      await setActivePeriodId(selectedPeriodId);
      onNotify('success', 'Periode aktif untuk anggota berhasil diperbarui.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const handleCreateFirstPeriod = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = firstPeriodName.trim();
    if (!cleanName) {
      onNotify('error', 'Isi nama periode dulu sebelum membuat.');
      return;
    }
    setCreatingFirst(true);
    try {
      const created = await createPeriod({
        name: cleanName,
        deadline: firstPeriodDeadline,
        isOpen: true,
        setAsActive: true,
      });
      setFirstPeriodDeadline('');
      setTab('overview');
      await refreshPeriod(created.id);
      onNotify('success', `Periode "${created.name}" berhasil dibuat.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setCreatingFirst(false);
    }
  };

  const handleResetAllDone = async () => {
    setPeriods([]);
    setSelectedPeriodId(null);
    setDashboardData(null);
    setTab('overview');
    await refreshPeriod();
  };

  const handlePeriodDeleted = async (deletedPeriodId: string) => {
    const { periods: remaining, activePeriodId } = await listPeriods();
    setPeriods(remaining);
    if (remaining.length === 0) {
      setSelectedPeriodId(null);
      setDashboardData(null);
      setTab('overview');
      return;
    }
    const nextActiveId =
      activePeriodId === deletedPeriodId || !activePeriodId
        ? remaining[0].id
        : activePeriodId;
    if (activePeriodId === deletedPeriodId || !remaining.some((p) => p.id === activePeriodId)) {
      await setActivePeriodId(nextActiveId);
    }
    await refreshPeriod(nextActiveId);
  };

  const selectTab = (next: AdminTab) => {
    if (
      periods.length === 0 &&
      next !== 'overview' &&
      !(next === 'settings' && (settingsSub === 'appearance' || settingsSub === 'identity'))
    ) {
      return;
    }
    setTab(next);
    setMoreOpen(false);
    if (!sidebar.isPinned) {
      sidebar.closeTemporarily();
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOverviewNavigate = (target: OverviewQuickTarget) => {
    if (target === 'members') {
      setMembersSub('data');
      selectTab('members');
    } else if (target === 'login_logs') {
      setMembersSub('login_logs');
      selectTab('members');
    } else if (target === 'attendance') {
      selectTab('attendance');
    } else if (target === 'kpi') {
      selectTab('kpi');
    } else if (target === 'peer_monitoring') {
      setPeerSub('monitoring');
      selectTab('peer');
    } else if (target === 'raport') {
      selectTab('raport');
    }
  };

  const mobileItems: Array<SlidingTabItem<MobileNavKey>> = [
    { key: 'overview', label: 'Beranda', icon: LayoutDashboard },
    { key: 'members', label: 'Anggota', icon: Users },
    { key: 'raport', label: 'Raport', icon: FileBarChart2 },
    { key: 'more', label: 'Lainnya', icon: MoreHorizontal },
  ];

  const activeMobileKey: MobileNavKey =
    MORE_KEYS.includes(tab) || moreOpen
      ? 'more'
      : tab === 'members'
        ? 'members'
        : tab === 'raport'
          ? 'raport'
          : 'overview';

  if (!authReady) {
    return <AppBootSkeleton />;
  }

  if (!user) {
    return (
      <AdminLoginView
        loading={authLoading}
        error={authError}
        unauthorizedEmail={null}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        onBackHome={onBackHome}
      />
    );
  }

  if (!isAdmin) {
    return (
      <AdminLoginView
        loading={false}
        error={null}
        unauthorizedEmail={user.email ?? 'Akun tidak dikenal'}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        onBackHome={onBackHome}
      />
    );
  }

  const activeLabel =
    periods.length === 0
      ? 'Mulai dari Awal'
      : NAV_ITEMS.find((i) => i.key === tab)?.label ?? 'Beranda';

  const tabFallback = (
    <div className="space-y-4">
      <ContentCardSkeleton rows={3} />
    </div>
  );

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row">
      {/* Desktop Left-Edge Hover Sensor (only when sidebar is unpinned) */}
      {!sidebar.isPinned && (
        <>
          <div
            aria-hidden="true"
            onMouseEnter={sidebar.handleEdgeEnter}
            className="hidden lg:block fixed left-0 top-0 bottom-0 w-4 z-40"
          />
          <button
            type="button"
            onMouseEnter={sidebar.handleEdgeEnter}
            onClick={sidebar.openTemporarily}
            aria-label="Tampilkan menu Portal HRD"
            title="Arahkan kursor atau klik untuk membuka menu"
            className={`sidebar-edge-handle hidden lg:flex fixed left-0 z-40 w-5 h-20 rounded-r-full items-center justify-center text-[#0F2544] cursor-pointer ${
              sidebar.isHovered ? 'opacity-0 pointer-events-none' : 'opacity-90'
            }`}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </>
      )}

      {/* Desktop Liquid Glass Sidebar (7 Portal HRD Items) */}
      <aside
        onMouseEnter={sidebar.handleSidebarEnter}
        onMouseLeave={sidebar.handleSidebarLeave}
        className={`hidden lg:flex lg:flex-col lg:w-72 lg:shrink-0 h-dvh sidebar-drawer ${
          sidebar.isPinned
            ? 'glass-sidebar sticky top-0 translate-x-0 opacity-100'
            : `glass-sidebar-floating fixed left-0 top-0 bottom-0 z-50 ${
                sidebar.isHovered
                  ? 'translate-x-0 opacity-100'
                  : '-translate-x-full opacity-0 pointer-events-none'
              }`
        }`}
      >
        <div className="px-4 h-16 flex items-center justify-between gap-2 border-b border-[#0F2544]/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size="sm" />
            <div className="min-w-0">
              <span className="block text-[15px] font-bold text-[#0F2544] tracking-tight truncate">
                {t('app_title')}
              </span>
              <span className="block text-[13px] text-[#334E68]">Portal HRD</span>
            </div>
          </div>

          <button
            type="button"
            onClick={sidebar.togglePin}
            aria-label={sidebar.isPinned ? 'Sembunyikan menu (mode otomatis)' : 'Sematkan menu'}
            title={
              sidebar.isPinned
                ? 'Sembunyikan menu (muncul saat kursor ke tepi kiri)'
                : 'Sematkan menu agar selalu tampil'
            }
            className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center cursor-pointer press-scale transition-colors ${
              sidebar.isPinned
                ? 'text-[#334E68] hover:text-[#0F2544] hover:bg-[#0F2544]/[0.08]'
                : 'bg-[#0F2544]/10 text-[#0F2544] hover:bg-[#0F2544]/16'
            }`}
          >
            {sidebar.isPinned ? (
              <PanelLeftClose className="w-[18px] h-[18px]" />
            ) : (
              <Pin className="w-[18px] h-[18px]" />
            )}
          </button>
        </div>

        <nav className="flex-1 p-3.5 space-y-1.5 overflow-y-auto" aria-label="Menu Portal HRD">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            const disabled = periods.length === 0 && item.key !== 'overview';
            return (
              <button
                key={item.key}
                type="button"
                disabled={disabled}
                onClick={() => selectTab(item.key)}
                className={`w-full min-h-[48px] px-3.5 rounded-full text-[15px] flex items-center gap-3 press-scale transition-all duration-200 ${
                  active
                    ? `bg-[#0F2544] text-white font-semibold shadow-sm cursor-pointer ${isLiquid ? 'lq-nav-active' : ''}`
                    : disabled
                      ? 'text-[#334E68]/50 cursor-not-allowed'
                      : 'text-[#0F2544] font-medium hover:bg-[#0F2544]/[0.08] hover:translate-x-0.5 cursor-pointer'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#0F2544]/[0.08] space-y-1.5">
          <p className="text-[13px] text-[#52637A] truncate px-2 pb-1">{user.email}</p>
          <button
            type="button"
            onClick={onBackHome}
            className="w-full min-h-[44px] px-3.5 rounded-full text-[14px] font-semibold text-[#334E68] hover:text-[#0F2544] hover:bg-[#0F2544]/[0.06] flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Portal Anggota</span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[44px] px-3.5 rounded-full text-[14px] font-semibold text-[#991B1B] hover:bg-[#FEF2F2] flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Liquid Glass Header */}
        <header className="sticky top-0 z-30 glass-header safe-top-pad">
          <div className="px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {!sidebar.isPinned && (
                <button
                  type="button"
                  onMouseEnter={sidebar.handleEdgeEnter}
                  onClick={sidebar.openTemporarily}
                  aria-label="Buka menu samping"
                  title="Buka menu (atau arahkan kursor ke tepi kiri)"
                  className="hidden lg:inline-flex w-10 h-10 rounded-full border border-white/70 bg-white/65 hover:bg-white/90 text-[#0F2544] items-center justify-center shrink-0 cursor-pointer press-scale transition-colors"
                >
                  <PanelLeftOpen className="w-[18px] h-[18px]" />
                </button>
              )}
              <div className="lg:hidden">
                <BrandLogo size="sm" />
              </div>
              <h1 className="text-[18px] sm:text-[20px] font-bold text-[#0F2544] tracking-tight truncate">
                {activeLabel}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {periods.length > 0 && (
                <select
                  aria-label="Pilih periode"
                  value={selectedPeriodId ?? ''}
                  onChange={(e) => handleSwitchPeriod(e.target.value)}
                  className="min-h-[44px] max-w-[148px] sm:max-w-[220px] px-3.5 rounded-full border border-white/60 bg-white/55 text-[14px] font-semibold text-[#0F2544]"
                >
                  {periods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => refreshPeriod(selectedPeriodId ?? undefined)}
                disabled={loadingData}
                className="min-h-[44px] min-w-[44px] px-3 rounded-full border border-white/60 bg-white/55 hover:bg-white/75 text-[#0F2544] inline-flex items-center justify-center gap-2 text-[14px] font-semibold cursor-pointer disabled:opacity-50 press-scale"
                aria-label="Segarkan data"
              >
                <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Segarkan</span>
              </button>
            </div>
          </div>
        </header>

        {/* Tab body */}
        <main
          className={`flex-1 w-full mx-auto px-4 sm:px-6 pt-5 pb-mobile-tabbar animate-page-enter transition-all duration-300 ${
            sidebar.isPinned ? 'max-w-6xl' : 'max-w-7xl'
          }`}
          key={tab}
        >
          {dataError && (
            <div className="mb-5 p-4 rounded-[20px] bg-[#FEF2F2] border border-[#FECACA] text-[15px] text-[#991B1B]">
              {dataError}
            </div>
          )}

          {loadingData && !dashboardData ? (
            <div className="space-y-5">
              <ContentCardSkeleton rows={2} />
              <ContentCardSkeleton rows={3} />
            </div>
          ) : periods.length === 0 ? (
            <section className="max-w-xl mx-auto ios-card p-7 sm:p-9 space-y-5 animate-card-enter">
              <div className="w-14 h-14 rounded-[18px] bg-[#E8EEF6] text-[#0F2544] flex items-center justify-center">
                <FolderPlus className="w-7 h-7" />
              </div>
              <div>
                <h2 className="text-[26px] font-bold text-[#0F2544] tracking-tight">
                  Mulai dari awal
                </h2>
                <p className="mt-2 text-[16px] text-[#4A5D75] leading-relaxed">
                  Belum ada data tersimpan. Buat periode pertama untuk mulai menambahkan anggota dan mengatur penilaian.
                </p>
              </div>

              <form onSubmit={handleCreateFirstPeriod} className="space-y-4 pt-4 border-t border-[#0F2544]/[0.08]">
                <div>
                  <label htmlFor="first-period-name" className="block text-[14px] font-semibold text-[#334E68] mb-2">
                    Nama periode
                  </label>
                  <TermRaportPicker value={firstPeriodName} onChange={setFirstPeriodName} />
                  <input
                    id="first-period-name"
                    required
                    value={firstPeriodName}
                    onChange={(e) => setFirstPeriodName(e.target.value)}
                    placeholder="Atau ketik nama sendiri"
                    className="ios-input"
                  />
                </div>
                <div>
                  <label htmlFor="first-period-deadline" className="block text-[14px] font-semibold text-[#334E68] mb-2">
                    Tenggat waktu (opsional, 23.59 WIB)
                  </label>
                  <input
                    id="first-period-deadline"
                    type="date"
                    value={firstPeriodDeadline}
                    onChange={(e) => setFirstPeriodDeadline(e.target.value)}
                    className="ios-input"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingFirst}
                  className="ios-btn ios-btn-primary w-full"
                >
                  <Plus className="w-5 h-5" />
                  <span>{creatingFirst ? 'Membuat periode...' : 'Buat Periode Baru'}</span>
                </button>
              </form>
            </section>
          ) : dashboardData ? (
            <Suspense fallback={tabFallback}>
              {periods.length > 1 && (
                <div className="mb-4 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={handleSetActiveForMembers}
                    className="min-h-[44px] px-3 text-[14px] font-semibold text-[#0B6B63] hover:text-[#0F2544] underline underline-offset-4 cursor-pointer"
                  >
                    Jadikan &ldquo;{dashboardData.period.name}&rdquo; aktif untuk anggota
                  </button>
                </div>
              )}

              {/* 1. Beranda */}
              {tab === 'overview' && (
                <AdminOverviewTab
                  data={dashboardData}
                  onGoToData={() => {
                    setMembersSub('data');
                    selectTab('members');
                  }}
                  onNavigate={handleOverviewNavigate}
                  onRefresh={() => refreshPeriod(dashboardData.period.id)}
                  onPatchData={patchDashboardData}
                  onNotify={onNotify}
                />
              )}

              {/* 2. Anggota */}
              {tab === 'members' && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-[28px] font-bold text-[#0F2544] tracking-tight">Anggota</h2>
                    <p className="mt-1 text-[16px] text-[#4A5D75]">
                      Kelola data anggota, kode akses &amp; undangan email, serta riwayat login harian.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Menu Anggota">
                    {(
                      [
                        { key: 'data', label: 'Data Anggota' },
                        { key: 'codes', label: 'Kode Akses & Undangan' },
                        { key: 'login_logs', label: 'Riwayat Login' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        role="tab"
                        aria-selected={membersSub === s.key}
                        onClick={() => setMembersSub(s.key)}
                        className={`min-h-[44px] px-4 rounded-full text-[14px] font-semibold whitespace-nowrap shrink-0 cursor-pointer press-scale transition-colors ${
                          membersSub === s.key
                            ? `bg-[#0F2544] text-white shadow-sm ${isLiquid ? 'lq-nav-active' : ''}`
                            : 'bg-white text-[#334E68] border border-[#0F2544]/10 hover:bg-[#F8FAFC]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  {membersSub === 'data' && (
                    <AdminDataTab
                      data={dashboardData}
                      mode="members_only"
                      initialSubTab="members"
                      onRefresh={() => refreshPeriod(dashboardData.period.id)}
                      onPatchData={patchDashboardData}
                      onNotify={onNotify}
                    />
                  )}
                  {membersSub === 'codes' && (
                    <AdminSettingsTab
                      data={dashboardData}
                      currentAdminEmail={user.email ?? ''}
                      totalPeriodsCount={periods.length}
                      initialGroup="email"
                      hideGroupBar
                      onRefresh={() => refreshPeriod(dashboardData.period.id)}
                      onPatchData={patchDashboardData}
                      onSwitchPeriod={handleSwitchPeriod}
                      onResetAllDone={handleResetAllDone}
                      onPeriodDeleted={handlePeriodDeleted}
                      onNotify={onNotify}
                    />
                  )}
                  {membersSub === 'login_logs' && (
                    <AdminLoginLogsTab
                      periodId={dashboardData.period.id}
                      periodName={dashboardData.period.name}
                      members={dashboardData.members}
                      onNotify={onNotify}
                    />
                  )}
                </div>
              )}

              {/* 3. Kehadiran & Keaktifan */}
              {tab === 'attendance' && (
                <AdminRaportTab
                  data={dashboardData}
                  currentAdminEmail={user.email ?? ''}
                  sectionMode="attendance"
                  onNotify={onNotify}
                />
              )}

              {/* 4. KPI */}
              {tab === 'kpi' && (
                <AdminRaportTab
                  data={dashboardData}
                  currentAdminEmail={user.email ?? ''}
                  sectionMode="kpi"
                  onNotify={onNotify}
                />
              )}

              {/* 5. Peer Assessment */}
              {tab === 'peer' && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-[28px] font-bold text-[#0F2544] tracking-tight">Peer Assessment</h2>
                    <p className="mt-1 text-[16px] text-[#4A5D75]">
                      Atur pembagian penilai, pertanyaan, status &amp; tenggat, pantau progres, lihat nilai &amp; komentar, serta pengaturan Penilaiku.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Menu Peer Assessment">
                    {(
                      [
                        { key: 'assignments', label: 'Pembagian Penilai' },
                        { key: 'questions', label: 'Pertanyaan' },
                        { key: 'status', label: 'Status & Tenggat' },
                        { key: 'monitoring', label: 'Progres & Pengingat' },
                        { key: 'results', label: 'Nilai & Komentar' },
                        { key: 'raters', label: 'Pengaturan Penilaiku' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        role="tab"
                        aria-selected={peerSub === s.key}
                        onClick={() => setPeerSub(s.key)}
                        className={`min-h-[44px] px-4 rounded-full text-[14px] font-semibold whitespace-nowrap shrink-0 cursor-pointer press-scale transition-colors ${
                          peerSub === s.key
                            ? `bg-[#0F2544] text-white shadow-sm ${isLiquid ? 'lq-nav-active' : ''}`
                            : 'bg-white text-[#334E68] border border-[#0F2544]/10 hover:bg-[#F8FAFC]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  {peerSub === 'assignments' && (
                    <AdminDataTab
                      data={dashboardData}
                      mode="assignments_only"
                      initialSubTab="assignments"
                      onRefresh={() => refreshPeriod(dashboardData.period.id)}
                      onPatchData={patchDashboardData}
                      onNotify={onNotify}
                    />
                  )}
                  {peerSub === 'questions' && (
                    <AdminSettingsTab
                      data={dashboardData}
                      currentAdminEmail={user.email ?? ''}
                      totalPeriodsCount={periods.length}
                      initialGroup="peer_questions"
                      hideGroupBar
                      onRefresh={() => refreshPeriod(dashboardData.period.id)}
                      onPatchData={patchDashboardData}
                      onSwitchPeriod={handleSwitchPeriod}
                      onResetAllDone={handleResetAllDone}
                      onPeriodDeleted={handlePeriodDeleted}
                      onNotify={onNotify}
                    />
                  )}
                  {peerSub === 'status' && (
                    <AdminSettingsTab
                      data={dashboardData}
                      currentAdminEmail={user.email ?? ''}
                      totalPeriodsCount={periods.length}
                      initialGroup="peer_status"
                      hideGroupBar
                      onRefresh={() => refreshPeriod(dashboardData.period.id)}
                      onPatchData={patchDashboardData}
                      onSwitchPeriod={handleSwitchPeriod}
                      onResetAllDone={handleResetAllDone}
                      onPeriodDeleted={handlePeriodDeleted}
                      onNotify={onNotify}
                    />
                  )}
                  {peerSub === 'monitoring' && (
                    <AdminMonitoringTab data={dashboardData} onNotify={onNotify} />
                  )}
                  {peerSub === 'results' && (
                    <AdminResultsTab
                      data={dashboardData}
                      onRefresh={() => refreshPeriod(dashboardData.period.id)}
                      onPatchData={patchDashboardData}
                      onNotify={onNotify}
                    />
                  )}
                  {peerSub === 'raters' && (
                    <AdminSettingsTab
                      data={dashboardData}
                      currentAdminEmail={user.email ?? ''}
                      totalPeriodsCount={periods.length}
                      initialGroup="peer_raters"
                      hideGroupBar
                      onRefresh={() => refreshPeriod(dashboardData.period.id)}
                      onPatchData={patchDashboardData}
                      onSwitchPeriod={handleSwitchPeriod}
                      onResetAllDone={handleResetAllDone}
                      onPeriodDeleted={handlePeriodDeleted}
                      onNotify={onNotify}
                    />
                  )}
                </div>
              )}

              {/* 6. Raport */}
              {tab === 'raport' && (
                <AdminRaportTab
                  data={dashboardData}
                  currentAdminEmail={user.email ?? ''}
                  sectionMode="raport"
                  onNotify={onNotify}
                />
              )}

              {/* 7. Pengaturan */}
              {tab === 'settings' && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-[28px] font-bold text-[#0F2544] tracking-tight">Pengaturan</h2>
                    <p className="mt-1 text-[16px] text-[#4A5D75]">
                      Kelola periode, admin HRD, template email, teks &amp; logo, tampilan, dan penghapusan data berisiko tinggi.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Menu Pengaturan">
                    {(
                      [
                        { key: 'period', label: 'Periode' },
                        { key: 'admin', label: 'Admin HRD' },
                        { key: 'email_template', label: 'Template Email' },
                        { key: 'identity', label: 'Teks & Identitas' },
                        { key: 'appearance', label: 'Tampilan' },
                        { key: 'danger', label: 'Zona Berbahaya' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        role="tab"
                        aria-selected={settingsSub === s.key}
                        onClick={() => setSettingsSub(s.key)}
                        className={`min-h-[44px] px-4 rounded-full text-[14px] font-semibold whitespace-nowrap shrink-0 cursor-pointer press-scale transition-colors ${
                          settingsSub === s.key
                            ? s.key === 'danger'
                              ? 'bg-[#B91C1C] text-white shadow-sm'
                              : `bg-[#0F2544] text-white shadow-sm ${isLiquid ? 'lq-nav-active' : ''}`
                            : s.key === 'danger'
                              ? 'bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] hover:bg-[#FEE2E2]'
                              : 'bg-white text-[#334E68] border border-[#0F2544]/10 hover:bg-[#F8FAFC]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  {(settingsSub === 'period' ||
                    settingsSub === 'admin' ||
                    settingsSub === 'email_template' ||
                    settingsSub === 'danger') && (
                    <AdminSettingsTab
                      data={dashboardData}
                      currentAdminEmail={user.email ?? ''}
                      totalPeriodsCount={periods.length}
                      initialGroup={settingsSub}
                      hideGroupBar
                      onRefresh={() => refreshPeriod(dashboardData.period.id)}
                      onPatchData={patchDashboardData}
                      onSwitchPeriod={handleSwitchPeriod}
                      onResetAllDone={handleResetAllDone}
                      onPeriodDeleted={handlePeriodDeleted}
                      onNotify={onNotify}
                    />
                  )}

                  {settingsSub === 'identity' && (
                    <div className="space-y-6">
                      <AdminSettingsTab
                        data={dashboardData}
                        currentAdminEmail={user.email ?? ''}
                        totalPeriodsCount={periods.length}
                        initialGroup="logo"
                        hideGroupBar
                        onRefresh={() => refreshPeriod(dashboardData.period.id)}
                        onPatchData={patchDashboardData}
                        onSwitchPeriod={handleSwitchPeriod}
                        onResetAllDone={handleResetAllDone}
                        onPeriodDeleted={handlePeriodDeleted}
                        onNotify={onNotify}
                      />
                      <AdminCopyTab
                        periodName={dashboardData.period.name}
                        onNotify={onNotify}
                      />
                    </div>
                  )}

                  {settingsSub === 'appearance' && (
                    <AdminAppearanceTab
                      periodName={dashboardData.period.name}
                      onNotify={onNotify}
                    />
                  )}
                </div>
              )}
            </Suspense>
          ) : null}
        </main>
      </div>

      {/* Desktop Right Summary Panel (Liquid Glass only — Klasik stays untouched) */}
      {isLiquid && (
        <LiquidSummaryPanel
          kicker="Portal HRD"
          title={dashboardData?.period.name || 'Belum ada periode'}
          subtitle={activeLabel}
          stats={[
            { label: 'Anggota', value: dashboardData ? String(dashboardData.members.length) : '0' },
            { label: 'Penugasan', value: dashboardData ? String(dashboardData.assignments.length) : '0' },
            {
              label: 'Respon Masuk',
              value: dashboardData ? String(dashboardData.responses.length) : '0',
              accent: Boolean(dashboardData && dashboardData.responses.length > 0),
            },
          ]}
          actionLabel={periods.length > 0 ? 'Pengaturan Tampilan' : undefined}
          onAction={
            periods.length > 0
              ? () => {
                  setSettingsSub('appearance');
                  selectTab('settings');
                }
              : undefined
          }
        />
      )}

      {/* Mobile Floating Bottom Tab Bar: Beranda, Anggota, Raport, Lainnya */}
      {periods.length > 0 && (
        <FloatingBottomTabBar
          items={mobileItems}
          active={activeMobileKey}
          ariaLabel="Navigasi Portal HRD"
          onSelect={(key) => {
            if (key === 'more') {
              setMoreOpen(true);
            } else {
              selectTab(key);
            }
          }}
        />
      )}

      {/* Mobile "Lainnya" Liquid Glass Bottom Sheet */}
      <Modal
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Menu Lainnya"
        size="md"
        mobileOnly
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onBackHome();
              }}
              className="ios-btn ios-btn-secondary w-full text-[15px]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Portal Anggota</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="ios-btn ios-btn-danger w-full text-[15px]"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar</span>
            </button>
          </div>
        }
      >
        <div className="bg-white/60 rounded-[22px] divide-y divide-[#0F2544]/[0.08] overflow-hidden border border-[#0F2544]/10">
          {NAV_ITEMS.filter((i) => MORE_KEYS.includes(i.key)).map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => selectTab(item.key)}
                className={`w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer press-scale ${
                  active ? 'bg-[#ECFDF9]/85' : 'hover:bg-white/75'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${
                      active ? 'bg-[#0D9488] text-white' : 'bg-white/80 text-[#0F2544]'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[16px] font-semibold text-[#0F2544]">{item.label}</p>
                    <p className="text-[13px] text-[#334E68] truncate">{item.description}</p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#52637A] shrink-0" />
              </button>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}
