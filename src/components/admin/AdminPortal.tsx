import { TermRaportPicker } from './TermRaportPicker';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  FileBarChart2,
  FolderPlus,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
  RefreshCw,
  Settings,
  Type,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { DEFAULT_PERIOD_NAME } from '../../lib/constants';
import { useCopy } from '../../lib/CopyContext';
import { auth, signInAdminWithGoogle } from '../../lib/adminAuth';
import { formatReadableError } from '../../lib/firebase';
import {
  checkEmailIsAdmin,
  createPeriod,
  listPeriods,
  loadAdminDashboardData,
  seedSampleDataForPeriod,
  setActivePeriodId,
} from '../../lib/firestoreService';
import type { AdminDashboardData, Period } from '../../lib/types';
import { useAutoHideSidebar } from '../../lib/useAutoHideSidebar';
import { BrandLogo } from '../BrandLogo';
import { Modal } from '../Modal';
import { AppBootSkeleton, ContentCardSkeleton } from '../Skeleton';
import { FloatingBottomTabBar, type SlidingTabItem } from '../SlidingTabBar';
import { AdminAppearanceTab } from './AdminAppearanceTab';
import { AdminCopyTab } from './AdminCopyTab';
import { AdminDataTab } from './AdminDataTab';
import { AdminLoginView } from './AdminLoginView';
import { AdminMonitoringTab } from './AdminMonitoringTab';
import { AdminOverviewTab } from './AdminOverviewTab';
import { AdminRaportTab } from './AdminRaportTab';
import { AdminResultsTab } from './AdminResultsTab';
import { AdminSettingsTab } from './AdminSettingsTab';

interface AdminPortalProps {
  onBackHome: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type AdminTab =
  | 'overview'
  | 'members'
  | 'assignments'
  | 'periods'
  | 'monitoring'
  | 'results'
  | 'raport'
  | 'appearance'
  | 'copy'
  | 'settings';
type MobileNavKey = 'overview' | 'members' | 'monitoring' | 'more';

const NAV_ITEMS: Array<{
  key: AdminTab;
  label: string;
  description: string;
  group: 'Utama' | 'Kelola' | 'Pantau' | 'Pengaturan';
  icon: typeof LayoutDashboard;
}> = [
  { key: 'overview', label: 'Beranda', description: 'Ringkasan periode & tenggat', group: 'Utama', icon: LayoutDashboard },
  { key: 'members', label: 'Anggota', description: 'Daftar anggota, WA, & impor CSV', group: 'Kelola', icon: Users },
  { key: 'assignments', label: 'Pembagian', description: 'Siapa menilai siapa', group: 'Kelola', icon: ClipboardList },
  { key: 'periods', label: 'Periode', description: 'Tenggat, status, & pertanyaan', group: 'Kelola', icon: CalendarClock },
  { key: 'monitoring', label: 'Progres', description: 'Pantau siapa yang belum mengisi', group: 'Pantau', icon: BarChart3 },
  { key: 'results', label: 'Nilai', description: 'Skor & komentar dari penilai', group: 'Pantau', icon: BarChart3 },
  { key: 'raport', label: 'Raport', description: 'Hitung nilai, terbit, & PDF', group: 'Pantau', icon: FileBarChart2 },
  { key: 'appearance', label: 'Tampilan', description: 'Efek kaca, foto latar, & PDF', group: 'Pengaturan', icon: Palette },
  { key: 'copy', label: 'Teks & Identitas', description: 'Nama, logo, semua teks & PDF', group: 'Pengaturan', icon: Type },
  { key: 'settings', label: 'Aturan Nilai', description: 'Email, kode, admin, & Penilaiku', group: 'Pengaturan', icon: Settings },
];

const NAV_GROUPS = ['Utama', 'Kelola', 'Pantau', 'Pengaturan'] as const;

const MORE_KEYS: AdminTab[] = ['assignments', 'periods', 'results', 'raport', 'appearance', 'copy', 'settings'];

export function AdminPortal({ onBackHome, onNotify }: AdminPortalProps) {
  const { t } = useCopy();
  const sidebar = useAutoHideSidebar('ifl_sidebar_admin_mode_v1');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [moreOpen, setMoreOpen] = useState(false);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(null);
  const [dashboardData, setDashboardData] = useState<AdminDashboardData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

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

  const handleSeedSample = async () => {
    if (!selectedPeriodId) return;
    setSeeding(true);
    try {
      await seedSampleDataForPeriod(selectedPeriodId);
      await refreshPeriod(selectedPeriodId);
      onNotify('success', 'Data contoh (6 anggota termasuk kode 00101) berhasil dimuat.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSeeding(false);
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
    if (periods.length === 0 && next !== 'overview' && next !== 'appearance' && next !== 'copy') return;
    setTab(next);
    setMoreOpen(false);
    if (!sidebar.isPinned) {
      sidebar.closeTemporarily();
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const mobileItems: Array<SlidingTabItem<MobileNavKey>> = [
    { key: 'overview', label: 'Beranda', icon: LayoutDashboard },
    { key: 'members', label: 'Kelola', icon: Users },
    { key: 'monitoring', label: 'Pantau', icon: BarChart3 },
    { key: 'more', label: 'Lainnya', icon: MoreHorizontal },
  ];

  const activeMobileKey: MobileNavKey = MORE_KEYS.includes(tab) || moreOpen ? 'more' : tab === 'members' ? 'members' : tab === 'monitoring' ? 'monitoring' : 'overview';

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
            aria-label="Tampilkan menu Supervision & Recruitment (HRD)"
            title="Arahkan kursor atau klik untuk membuka menu"
            className={`sidebar-edge-handle hidden lg:flex fixed left-0 z-40 w-5 h-20 rounded-r-full items-center justify-center text-[#0F2544] cursor-pointer ${
              sidebar.isHovered ? 'opacity-0 pointer-events-none' : 'opacity-90'
            }`}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </>
      )}

      {/* Desktop Liquid Glass Sidebar (Pinned by default, floating auto-hide when unpinned) */}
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
              <span className="block text-[13px] text-[#334E68]">{t('admin_subtitle')}</span>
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

        <nav className="flex-1 p-3.5 space-y-5 overflow-y-auto" aria-label="Menu Supervision & Recruitment (HRD)">
          {NAV_GROUPS.map((group) => {
            const groupLabel =
              group === 'Utama'
                ? t('admin_group_main')
                : group === 'Kelola'
                  ? t('admin_group_manage')
                  : group === 'Pantau'
                    ? t('admin_group_monitor')
                    : t('admin_group_settings');
            return (
            <div key={group} className="space-y-1">
              <p className="px-3 text-[13px] font-semibold text-[#334E68]">
                {groupLabel}
              </p>
              {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                const Icon = item.icon;
                const active = tab === item.key;
                const disabled =
                  periods.length === 0 && item.key !== 'overview' && item.key !== 'appearance' && item.key !== 'copy';
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={disabled}
                    onClick={() => selectTab(item.key)}
                    className={`w-full min-h-[46px] px-3.5 rounded-full text-[15px] flex items-center gap-3 press-scale transition-all duration-200 ${
                      active
                        ? 'bg-[#0F2544] text-white font-semibold shadow-sm cursor-pointer'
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
            </div>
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
          ) : tab === 'appearance' ? (
            <AdminAppearanceTab
              periodName={dashboardData?.period.name ?? DEFAULT_PERIOD_NAME}
              onNotify={onNotify}
            />
          ) : tab === 'copy' ? (
            <AdminCopyTab
              periodName={dashboardData?.period.name ?? DEFAULT_PERIOD_NAME}
              onNotify={onNotify}
            />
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
                    Tenggat waktu (opsional)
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
            <>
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

              {tab === 'overview' && (
                <AdminOverviewTab
                  data={dashboardData}
                  seeding={seeding}
                  onSeedSample={handleSeedSample}
                  onGoToData={() => selectTab('members')}
                  onRefresh={() => refreshPeriod(dashboardData.period.id)}
                  onPatchData={patchDashboardData}
                  onNotify={onNotify}
                />
              )}
              {tab === 'monitoring' && (
                <AdminMonitoringTab data={dashboardData} onNotify={onNotify} />
              )}
              {tab === 'results' && (
                <AdminResultsTab
                  data={dashboardData}
                  onRefresh={() => refreshPeriod(dashboardData.period.id)}
                  onPatchData={patchDashboardData}
                  onNotify={onNotify}
                />
              )}
              {tab === 'raport' && (
                <AdminRaportTab
                  data={dashboardData}
                  currentAdminEmail={user.email ?? ''}
                  onNotify={onNotify}
                />
              )}
              {(tab === 'members' || tab === 'assignments') && (
                <AdminDataTab
                  data={dashboardData}
                  initialSubTab={tab === 'assignments' ? 'assignments' : 'members'}
                  onRefresh={() => refreshPeriod(dashboardData.period.id)}
                  onPatchData={patchDashboardData}
                  onResetAllDone={handleResetAllDone}
                  onNotify={onNotify}
                />
              )}
              {(tab === 'periods' || tab === 'settings') && (
                <AdminSettingsTab
                  data={dashboardData}
                  currentAdminEmail={user.email ?? ''}
                  totalPeriodsCount={periods.length}
                  initialGroup={tab === 'periods' ? 'period' : 'all'}
                  onRefresh={() => refreshPeriod(dashboardData.period.id)}
                  onPatchData={patchDashboardData}
                  onSwitchPeriod={handleSwitchPeriod}
                  onResetAllDone={handleResetAllDone}
                  onPeriodDeleted={handlePeriodDeleted}
                  onNotify={onNotify}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Mobile Floating Bottom Tab Bar */}
      {periods.length > 0 && (
        <FloatingBottomTabBar
          items={mobileItems}
          active={activeMobileKey}
          ariaLabel="Navigasi Supervision & Recruitment (HRD)"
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
