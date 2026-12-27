import {
  ChevronRight,
  ClipboardCheck,
  Home,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Trophy,
  UserCircle2,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useCopy } from '../lib/CopyContext';
import { useLiquidTheme } from '../lib/LiquidThemeContext';
import { useAutoHideSidebar } from '../lib/useAutoHideSidebar';
import { BrandLogo } from './BrandLogo';
import { LiquidSummaryPanel } from './LiquidSummaryPanel';
import { FloatingBottomTabBar, SegmentedGlassTabs, type SlidingTabItem } from './SlidingTabBar';

export type MemberNavKey = 'home' | 'peer' | 'raters' | 'profile' | 'rankings';

interface MemberPortalHeaderProps {
  active: MemberNavKey;
  memberName: string;
  logoDataUrl?: string;
  portalTitle?: string;
  peerBadge?: string;
  ratersBadge?: string;
  raportReady?: boolean;
  showRankings?: boolean;
  labels?: Partial<Record<MemberNavKey, string>>;
  onNavigate: (target: MemberNavKey) => void;
  onLogout: () => void;
  children?: ReactNode;
}

export function MemberPortalHeader({
  active,
  memberName,
  logoDataUrl,
  portalTitle,
  peerBadge,
  ratersBadge,
  raportReady,
  labels,
  onNavigate,
  onLogout,
  children,
}: MemberPortalHeaderProps) {
  const { t } = useCopy();
  const { isLiquid } = useLiquidTheme();
  const sidebar = useAutoHideSidebar('ifl_sidebar_member_mode_v1');

  const navItems: Array<SlidingTabItem<MemberNavKey>> = [
    { key: 'home', label: labels?.home || t('nav_home') || 'Beranda', icon: Home },
    { key: 'peer', label: labels?.peer || t('nav_peer') || 'Nilai Teman', icon: ClipboardCheck, badge: peerBadge },
    { key: 'raters', label: labels?.raters || t('nav_raters') || 'Penilaiku', icon: Users, badge: ratersBadge },
    { key: 'rankings', label: labels?.rankings || 'Peringkat', icon: Trophy },
    { key: 'profile', label: labels?.profile || t('nav_profile') || 'Profil Saya', icon: UserCircle2, dot: Boolean(raportReady) },
  ];

  const activeLabel = navItems.find((item) => item.key === active)?.label ?? 'Beranda';

  const handleDesktopNav = (target: MemberNavKey) => {
    onNavigate(target);
    if (!sidebar.isPinned) {
      sidebar.closeTemporarily();
    }
  };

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
            aria-label="Tampilkan menu anggota"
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
          <button
            type="button"
            onClick={() => handleDesktopNav('home')}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer press-scale"
          >
            <BrandLogo
              size="sm"
              brandingOverride={logoDataUrl ? { logoDataUrl } : undefined}
            />
            <div className="min-w-0">
              <span className="block text-[15px] font-bold text-[#0F2544] tracking-tight truncate">
                {portalTitle || t('app_title')}
              </span>
              <span className="block text-[13px] text-[#334E68]">Portal Anggota</span>
            </div>
          </button>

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

        <nav className="flex-1 p-3.5 space-y-1.5 overflow-y-auto" aria-label="Menu Anggota">
          <p className="px-3 pb-1 text-[13px] font-semibold text-[#334E68]">Menu Utama</p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleDesktopNav(item.key)}
                className={`w-full min-h-[46px] px-3.5 rounded-full text-[15px] flex items-center gap-3 press-scale transition-all duration-200 cursor-pointer ${
                  isActive
                    ? `bg-[#0F2544] text-white font-semibold shadow-sm ${isLiquid ? 'lq-nav-active' : ''}`
                    : 'text-[#0F2544] font-medium hover:bg-[#0F2544]/[0.08] hover:translate-x-0.5'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="flex-1 text-left truncate">{item.label}</span>
                {item.badge ? (
                  <span
                    className={`text-[13px] font-semibold tabular-nums shrink-0 ${
                      isActive ? 'text-[#5EEAD4]' : 'text-[#334E68]'
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : item.dot ? (
                  <span
                    aria-label="Raport tersedia"
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isActive ? 'bg-[#5EEAD4]' : 'bg-[#0B6B63]'
                    }`}
                  />
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#0F2544]/[0.08] space-y-1.5">
          <p className="text-[14px] font-semibold text-[#0F2544] truncate px-2 pb-1">
            {memberName}
          </p>
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[44px] px-3.5 rounded-full text-[14px] font-semibold text-[#991B1B] hover:bg-[#FEF2F2] flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>{t('nav_logout')}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 glass-header safe-top-pad">
          <div
            className={`w-full mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 transition-all duration-300 ${
              sidebar.isPinned ? 'max-w-5xl' : 'max-w-7xl'
            }`}
          >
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
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="flex lg:hidden items-center gap-3 min-w-0 cursor-pointer shrink-0 press-scale"
              >
                <BrandLogo
                  size="sm"
                  brandingOverride={logoDataUrl ? { logoDataUrl } : undefined}
                />
                <span className="text-[16px] font-bold text-[#0F2544] tracking-tight truncate">
                  {portalTitle || t('app_title')}
                </span>
              </button>
              <span className="hidden lg:block text-[20px] font-bold text-[#0F2544] tracking-tight truncate">
                {activeLabel}
              </span>
            </div>

            <div className="hidden md:flex lg:hidden">
              <SegmentedGlassTabs
                items={navItems}
                active={active}
                onSelect={onNavigate}
                ariaLabel="Menu Anggota"
              />
            </div>

            <div className="flex lg:hidden items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[44px] px-3.5 rounded-full flex items-center gap-1.5 text-[15px] font-semibold text-[#0F2544] hover:bg-[#0F2544]/[0.08] cursor-pointer press-scale"
              >
                <LogOut className="w-[18px] h-[18px]" />
                <span>{t('nav_logout')}</span>
              </button>
            </div>
          </div>
        </header>

        {children}
      </div>

      {/* Desktop Right Summary Panel (Liquid Glass only — Klasik stays untouched) */}
      {isLiquid && (
        <LiquidSummaryPanel
          kicker="Portal Anggota"
          title={memberName}
          subtitle={activeLabel}
          stats={[
            { label: 'Nilai Teman', value: peerBadge || '—' },
            { label: 'Penilaiku', value: ratersBadge || '—' },
            {
              label: 'Raport',
              value: raportReady ? 'Tersedia' : 'Proses',
              accent: Boolean(raportReady),
            },
          ]}
        />
      )}

      {/* Mobile Floating Bottom Tab Bar (unchanged) */}
      <FloatingBottomTabBar
        items={navItems}
        active={active}
        onSelect={onNavigate}
        ariaLabel="Navigasi Utama Anggota"
      />
    </div>
  );
}
