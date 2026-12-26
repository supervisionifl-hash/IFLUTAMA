import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  MessageCircle,
  UserCircle2,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useBranding } from '../lib/BrandingContext';
import { useCopy } from '../lib/CopyContext';
import {
  fetchMemberRatersStatusDetailed,
  type RaterFetchStatus,
} from '../lib/firestoreService';
import { fetchMemberPublishedRaport } from '../lib/raportService';
import type { MemberPortal, Period } from '../lib/types';
import { formatDeadlineId, getInitials, isPeriodClosedNow } from '../lib/utils';
import { AnimatedNumber } from './AnimatedNumber';
import { BrandLogo } from './BrandLogo';
import { MemberPortalHeader, type MemberNavKey } from './MemberPortalHeader';

interface MemberProfileViewProps {
  period: Period;
  codeHash: string;
  portal: MemberPortal;
  submittedCount: number;
  showRankings?: boolean;
  onNavigate: (target: MemberNavKey) => void;
  onLogout: () => void;
}

/** Member Beranda (Home): ordered by priority — urgent task (Nilai Teman), pending raters WA reminder, then Profil Saya & Raport */
export function MemberProfileView({
  period,
  codeHash,
  portal,
  submittedCount,
  showRankings,
  onNavigate,
  onLogout,
}: MemberProfileViewProps) {
  const { branding } = useBranding();
  const { t } = useCopy();
  const [raportPublished, setRaportPublished] = useState<boolean | null>(null);
  const [ratersState, setRatersState] = useState<{
    status: 'loading' | RaterFetchStatus | 'disabled';
    pendingCount: number;
    totalCount: number;
  }>({ status: 'loading', pendingCount: 0, totalCount: 0 });

  const totalCount = portal.assignments.length;
  const remainingPeer = Math.max(0, totalCount - submittedCount);
  const allPeerDone = totalCount > 0 && submittedCount >= totalCount;
  const pct = totalCount > 0 ? Math.round((submittedCount / totalCount) * 100) : 0;
  const ratersEnabled = period.allowMemberSeeRaters !== false;

  useEffect(() => {
    let active = true;
    fetchMemberPublishedRaport(period.id, codeHash).then((r) => {
      if (!active) return;
      setRaportPublished(Boolean(r));
    });
    return () => {
      active = false;
    };
  }, [period.id, codeHash]);

  useEffect(() => {
    let active = true;
    if (!ratersEnabled) {
      setRatersState({ status: 'disabled', pendingCount: 0, totalCount: 0 });
      return;
    }
    fetchMemberRatersStatusDetailed(period.id, codeHash).then((res) => {
      if (!active) return;
      const pending = res.rows.filter((r) => !r.completed).length;
      setRatersState({
        status: res.status,
        pendingCount: pending,
        totalCount: res.rows.length,
      });
    });
    return () => {
      active = false;
    };
  }, [period.id, codeHash, ratersEnabled]);

  const ratersHeadline =
    ratersState.status === 'loading'
      ? 'Memeriksa penilai...'
      : ratersState.status === 'disabled'
        ? 'Dimatikan Supervision & Recruitment (HRD)'
        : ratersState.status === 'unsynced'
          ? 'Belum disinkronkan'
          : ratersState.status === 'permission_denied'
            ? 'Menunggu izin rules'
            : ratersState.status === 'error'
              ? 'Belum dapat dimuat'
              : ratersState.totalCount === 0
                ? 'Belum ada daftar penilai'
                : ratersState.pendingCount === 0
                  ? 'Semua sudah menilaimu'
                  : t('home_raters_pending_tpl', { count: ratersState.pendingCount });

  return (
    <MemberPortalHeader
      active="home"
      memberName={portal.evaluatorName}
      portalTitle={t('app_title')}
      peerBadge={totalCount > 0 ? `${submittedCount}/${totalCount}` : undefined}
      ratersBadge={
        ratersState.status === 'ok' && ratersState.pendingCount > 0
          ? String(ratersState.pendingCount)
          : undefined
      }
      raportReady={Boolean(raportPublished)}
      showRankings={showRankings}
      labels={{
        home: t('nav_home'),
        peer: t('nav_peer'),
        raters: t('nav_raters'),
        profile: t('nav_profile'),
      }}
      onNavigate={onNavigate}
      onLogout={onLogout}
    >

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-mobile-tabbar space-y-5 animate-page-enter">
        {/* Hero Greeting Card (Navy Glass) — One Clear Primary Action */}
        <section
          className="ios-card-navy text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 animate-card-enter"
          style={{ ['--stagger' as string]: 0 }}
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-[22px] bg-white/15 border border-white/25 flex items-center justify-center text-[24px] font-bold shrink-0">
              {getInitials(portal.evaluatorName)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <BrandLogo size="xs" inverted />
                <p className="text-[14px] font-semibold text-[#5EEAD4] truncate">
                  {branding.organizationName || 'Indonesian Future Leaders'}
                </p>
              </div>
              <h1 className="mt-1.5 text-[26px] sm:text-[32px] font-bold tracking-tight leading-tight break-words">
                {t('home_greeting')}, {portal.evaluatorName}
              </h1>
              <p className="mt-1 text-[16px] text-white/85 truncate">
                {period.name}
                {period.deadline ? ` · Tenggat ${formatDeadlineId(period.deadline)}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('peer')}
            className="ios-btn ios-btn-primary w-full md:w-auto shrink-0"
          >
            <span>{allPeerDone ? t('home_peer_btn_done') : t('home_peer_btn_start')}</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </section>

        {/* Priority 1: What to do now (Nilai Teman + "X orang belum menilaimu") */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Card 1: Nilai Teman Progress */}
          <div
            className="ios-card-form p-6 flex flex-col justify-between gap-5 animate-card-enter"
            style={{ ['--stagger' as string]: 1 }}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="w-12 h-12 rounded-[16px] bg-[#ECFDF9] text-[#0B6B63] flex items-center justify-center">
                  <ClipboardCheck className="w-6 h-6" />
                </div>
                {allPeerDone ? (
                  <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[#0B6B63]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Selesai</span>
                  </span>
                ) : (
                  <span className="text-[15px] font-bold text-[#9A3412] tabular-nums">
                    {remainingPeer} menunggu
                  </span>
                )}
              </div>
              <div>
                <h2 className="text-[20px] font-bold text-[#0F2544]">{t('home_peer_title')}</h2>
                <p className="mt-1 text-[16px] text-[#334E68] leading-relaxed">
                  {t('home_peer_desc')}
                </p>
              </div>
              <div className="pt-1 space-y-2">
                <div className="flex items-center justify-between text-[15px] font-bold text-[#0F2544] tabular-nums">
                  <span>
                    <AnimatedNumber value={submittedCount} /> dari {totalCount} teman selesai
                  </span>
                  <span className="text-[#0B6B63]">{pct}%</span>
                </div>
                <div className="h-2.5 w-full bg-[#0F2544]/12 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0B6B63] rounded-full progress-fill"
                    style={{ transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})` }}
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('peer')}
              className="ios-btn ios-btn-secondary w-full sm:w-auto self-start"
            >
              <span>{allPeerDone ? t('home_peer_btn_done') : t('home_peer_btn_start')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Card 2: Mandatory Visible WhatsApp Reminder Card ("X orang belum menilaimu") */}
          <div
            className="ios-card-form p-6 flex flex-col justify-between gap-5 animate-card-enter"
            style={{ ['--stagger' as string]: 2 }}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div
                  className={`w-12 h-12 rounded-[16px] flex items-center justify-center ${
                    ratersState.status === 'ok' && ratersState.pendingCount > 0
                      ? 'bg-[#FEF3C7] text-[#92400E]'
                      : 'bg-[#E8EEF6] text-[#0F2544]'
                  }`}
                >
                  <Users className="w-6 h-6" />
                </div>
                {ratersState.status === 'ok' && ratersState.totalCount > 0 && (
                  <span className="text-[14px] font-bold text-[#0F2544] tabular-nums">
                    {ratersState.totalCount - ratersState.pendingCount}/{ratersState.totalCount} selesai
                  </span>
                )}
              </div>
              <div>
                <h2 className="text-[20px] font-bold text-[#0F2544]">{ratersHeadline}</h2>
                <p className="mt-1.5 text-[16px] text-[#334E68] leading-relaxed">
                  {ratersState.status === 'ok' && ratersState.pendingCount > 0
                    ? 'Kirim pengingat ramah lewat WhatsApp ke rekan yang belum mengisi penilaian untukmu.'
                    : ratersState.status === 'ok' && ratersState.totalCount > 0
                      ? 'Semua rekan yang ditugaskan sudah mengisi penilaian untukmu. Terima kasih!'
                      : 'Lihat daftar penilaimu dan status pengiriman penilaian di menu Penilaiku.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('raters')}
              className="ios-btn ios-btn-navy w-full sm:w-auto self-start"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{t('home_raters_btn')}</span>
            </button>
          </div>
        </section>

        {/* Priority 2: Results & Profile + Period Info */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            className="ios-card-form p-6 flex flex-col justify-between gap-4 animate-card-enter"
            style={{ ['--stagger' as string]: 3 }}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-[16px] bg-[#E8EEF6] text-[#0F2544] flex items-center justify-center shrink-0">
                <UserCircle2 className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[20px] font-bold text-[#0F2544]">{t('home_profile_title')}</h2>
                <p className="mt-1 text-[16px] text-[#334E68] leading-relaxed">
                  {raportPublished
                    ? t('home_profile_desc_ready')
                    : t('home_profile_desc_wait')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="ios-btn ios-btn-secondary w-full sm:w-auto self-start"
            >
              <span>{t('home_profile_btn')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div
            className="ios-card-form p-6 flex items-start gap-3.5 animate-card-enter"
            style={{ ['--stagger' as string]: 4 }}
          >
            <div className="w-12 h-12 rounded-[16px] bg-[#ECFDF9] text-[#0B6B63] flex items-center justify-center shrink-0">
              <CalendarClock className="w-6 h-6" />
            </div>
            <div className="space-y-1 min-w-0">
              <p className="text-[14px] font-semibold text-[#334E68]">Status Periode</p>
              <p className="text-[18px] font-bold text-[#0F2544]">{period.name}</p>
              <p className="text-[16px] text-[#334E68]">
                {isPeriodClosedNow(period) ? 'Sudah ditutup.' : 'Penilaian sedang dibuka.'}{' '}
                {period.deadline ? `Tenggat: ${formatDeadlineId(period.deadline)}.` : ''}
              </p>
              <p className="text-[14px] font-semibold text-[#0B6B63] pt-1">
                {raportPublished === null
                  ? 'Memeriksa status raport...'
                  : raportPublished
                    ? 'Raport sudah terbit dan siap diunduh di Profil Saya.'
                    : 'Raport belum terbit — menunggu Supervision & Recruitment (HRD).'}
              </p>
            </div>
          </div>
        </section>

        <p className="text-center text-[14px] text-[#334E68] pt-2">
          {t('member_closing_text')}
        </p>
      </main>
    </MemberPortalHeader>
  );
}
