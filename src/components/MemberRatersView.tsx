import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  EyeOff,
  MessageCircle,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCopy } from '../lib/CopyContext';
import {
  fetchMemberRatersStatusDetailed,
  type MemberRaterStatusRow,
  type RaterFetchStatus,
} from '../lib/firestoreService';
import type { Period } from '../lib/types';
import {
  buildMemberRaterWaMessage,
  isPeriodClosedNow,
  isRaterReminderOnCooldown,
  isValidWhatsapp,
  normalizeWhatsapp,
  recordRaterReminderSent,
} from '../lib/utils';
import { AnimatedNumber } from './AnimatedNumber';
import { MemberPortalHeader, type MemberNavKey } from './MemberPortalHeader';
import { ContentCardSkeleton } from './Skeleton';

interface MemberRatersViewProps {
  period: Period;
  codeHash: string;
  memberName: string;
  peerBadge?: string;
  showRankings?: boolean;
  onNavigate: (target: MemberNavKey) => void;
  onLogout: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function MemberRatersView({
  period,
  codeHash,
  memberName,
  peerBadge,
  showRankings,
  onNavigate,
  onLogout,
  onNotify,
}: MemberRatersViewProps) {
  const { t } = useCopy();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchStatus, setFetchStatus] = useState<RaterFetchStatus>('ok');
  const [rows, setRows] = useState<MemberRaterStatusRow[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [remindedTick, setRemindedTick] = useState(0);

  const featureDisabled = period.allowMemberSeeRaters === false;

  const loadRaters = useCallback(
    async (forceRefresh = false) => {
      if (featureDisabled) {
        setLoading(false);
        setRefreshing(false);
        setRows([]);
        setStatusMessage(null);
        setFetchedAt(null);
        return;
      }
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setStatusMessage(null);
      const res = await fetchMemberRatersStatusDetailed(period.id, codeHash, {
        forceRefresh,
      });
      setFetchStatus(res.status);
      setRows(res.rows);
      setStatusMessage(res.message ?? null);
      if (res.fetchedAt) setFetchedAt(res.fetchedAt);
      setLoading(false);
      setRefreshing(false);
      if (forceRefresh && res.status === 'ok') {
        onNotify('success', 'Status Penilaiku berhasil diperbarui.');
      }
    },
    [period.id, codeHash, featureDisabled, onNotify]
  );

  useEffect(() => {
    void loadRaters(false);
  }, [loadRaters]);

  const updatedLabel = useMemo(() => {
    if (!fetchedAt) return null;
    try {
      return new Date(fetchedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [fetchedAt]);

  const { pending, completed } = useMemo(() => {
    const p: MemberRaterStatusRow[] = [];
    const c: MemberRaterStatusRow[] = [];
    for (const r of rows) {
      if (r.completed) c.push(r);
      else p.push(r);
    }
    return { pending: p, completed: c };
  }, [rows]);

  const total = rows.length;
  const doneCount = completed.length;
  const ratio = total > 0 ? Math.min(1, doneCount / total) : 0;

  const cooldownMap = useMemo(() => {
    void remindedTick;
    const map = new Map<string, boolean>();
    for (const r of pending) {
      map.set(r.assignmentId, isRaterReminderOnCooldown(period.id, r.assignmentId));
    }
    return map;
  }, [pending, period.id, remindedTick]);

  const handleMarkReminded = (rater: MemberRaterStatusRow) => {
    recordRaterReminderSent(period.id, rater.assignmentId);
    setRemindedTick((tick) => tick + 1);
    onNotify('success', `Membuka WhatsApp untuk mengingatkan ${rater.name}.`);
  };

  return (
    <MemberPortalHeader
      active="raters"
      memberName={memberName}
      peerBadge={peerBadge}
      showRankings={showRankings}
      onNavigate={onNavigate}
      onLogout={onLogout}
    >

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-mobile-tabbar space-y-5 animate-page-enter">
        {/* Hero Summary */}
        <section
          className="ios-card-navy text-white p-6 sm:p-7 space-y-5 animate-card-enter"
          style={{ ['--stagger' as string]: 0 }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-[13px] font-semibold text-[#5EEAD4]">{period.name}</p>
              <h1 className="mt-1 text-[28px] sm:text-[32px] font-bold tracking-tight leading-tight">
                {t('raters_title')}
              </h1>
              <p className="mt-1.5 text-[16px] text-white/85 max-w-lg leading-relaxed">
                {t('raters_desc')}
              </p>
            </div>
            {!featureDisabled && fetchStatus === 'ok' && (
              <div className="shrink-0 sm:text-right">
                <p className="text-[13px] text-white/80">{t('raters_done_heading')}</p>
                <p className="text-[36px] font-bold leading-none tabular-nums mt-1">
                  <AnimatedNumber value={doneCount} decimals={0} />
                  <span className="text-[22px] text-white/75 font-semibold"> / {total}</span>
                </p>
              </div>
            )}
          </div>

          {!featureDisabled && fetchStatus === 'ok' && (
            <div className="space-y-2.5">
              <div className="w-full h-3 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#2DD4BF] progress-fill"
                  style={{ transform: `scaleX(${ratio})` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[14px] font-medium text-white/90">
                  {total === 0
                    ? 'Belum ada daftar penilai yang ditugaskan untukmu.'
                    : `${doneCount} dari ${total} sudah menilaimu`}
                  {updatedLabel ? (
                    <span className="text-white/75 font-normal">
                      {' '}· Diperbarui {updatedLabel} (tersimpan 5 menit)
                    </span>
                  ) : null}
                </p>
                <button
                  type="button"
                  disabled={loading || refreshing}
                  onClick={() => void loadRaters(true)}
                  className="min-h-[40px] px-3.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 press-scale transition-colors"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>{refreshing ? 'Menyegarkan...' : 'Segarkan'}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {featureDisabled ? (
          <section className="ios-card p-7 sm:p-8 text-center space-y-3">
            <div className="w-14 h-14 mx-auto rounded-[18px] bg-white/75 text-[#0F2544] flex items-center justify-center">
              <EyeOff className="w-7 h-7" />
            </div>
            <h2 className="text-[20px] font-bold text-[#0F2544]">
              Fitur Penilaiku sedang dinonaktifkan Supervision &amp; Recruitment (HRD)
            </h2>
            <p className="text-[16px] text-[#1E3454] max-w-lg mx-auto leading-relaxed">
              Supervision &amp; Recruitment (HRD) sedang menyembunyikan daftar penilai untuk periode ini. Menu ini tetap
              tersedia dan akan menampilkan daftar begitu saklar
              &ldquo;Tampilkan Penilaiku&rdquo; dinyalakan kembali.
            </p>
          </section>
        ) : loading ? (
          <ContentCardSkeleton rows={4} />
        ) : fetchStatus !== 'ok' ? (
          <section className="ios-card p-7 sm:p-8 text-center space-y-4">
            <div
              className={`w-14 h-14 mx-auto rounded-[18px] flex items-center justify-center ${
                fetchStatus === 'unsynced'
                  ? 'bg-[#FEF3C7] text-[#92400E]'
                  : 'bg-[#FEE2E2] text-[#991B1B]'
              }`}
            >
              <AlertTriangle className="w-7 h-7" />
            </div>
            <div className="space-y-2 max-w-xl mx-auto">
              <h2 className="text-[20px] font-bold text-[#0F2544]">
                {fetchStatus === 'unsynced'
                  ? 'Data penilai belum disinkronkan'
                  : fetchStatus === 'permission_denied'
                    ? 'Akses daftar penilai belum diizinkan'
                    : 'Daftar penilai belum dapat dimuat'}
              </h2>
              <p className="text-[16px] text-[#1E3454] leading-relaxed">
                {statusMessage ||
                  'Minta Supervision & Recruitment (HRD) menekan tombol "Sinkronkan" dan memastikan aturan keamanan (Firestore rules) terbaru sudah diterbitkan.'}
              </p>
            </div>
            <div className="pt-1">
              <button
                type="button"
                disabled={loading || refreshing}
                onClick={() => void loadRaters(true)}
                className="ios-btn ios-btn-secondary inline-flex items-center gap-2"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
            </div>
          </section>
        ) : total === 0 ? (
          <section className="ios-card p-8 text-center space-y-3">
            <div className="w-14 h-14 mx-auto rounded-[18px] bg-white/70 text-[#0F2544] flex items-center justify-center">
              <Users className="w-7 h-7" />
            </div>
            <h2 className="text-[20px] font-bold text-[#0F2544]">Belum ada daftar penilai</h2>
            <p className="text-[16px] text-[#1E3454]">
              Daftar penilai akan tampil di sini setelah Supervision &amp; Recruitment (HRD) menyelesaikan pembagian dan
              sinkronisasi data.
            </p>
          </section>
        ) : (
          <div className="space-y-5">
            {/* Belum menilai (paling atas) */}
            <section
              className="ios-card p-5 sm:p-6 space-y-4 animate-card-enter"
              style={{ ['--stagger' as string]: 1 }}
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[20px] font-bold text-[#0F2544] flex items-center gap-2">
                  <Clock className="w-5 h-5 text-[#92400E]" />
                  <span>
                    {t('raters_pending_heading')} ({pending.length})
                  </span>
                </h2>
                {isPeriodClosedNow(period) && (
                  <span className="text-[14px] font-semibold text-[#334E68]">Sudah ditutup</span>
                )}
              </div>

              {pending.length === 0 ? (
                <p className="text-[16px] text-[#0B6B63] font-semibold">
                  Semua penilai sudah menyelesaikan penilaian untukmu.
                </p>
              ) : (
                <div className="divide-y divide-[#0F2544]/[0.1] rounded-[20px] bg-white/70 border border-[#0F2544]/[0.1] overflow-hidden">
                  {pending.map((rater) => {
                    const waDigits = normalizeWhatsapp(rater.whatsapp);
                    const hasValidWa = Boolean(waDigits) && isValidWhatsapp(waDigits);
                    const onCooldown = Boolean(cooldownMap.get(rater.assignmentId));
                    const waText = buildMemberRaterWaMessage({
                      template:
                        period.raterReminderTemplate?.trim() || t('raters_wa_default_tpl'),
                      raterName: rater.name,
                      myName: memberName,
                      periodName: period.name,
                      deadline: period.deadline,
                    });
                    const waHref = hasValidWa
                      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(waText)}`
                      : '';

                    return (
                      <div
                        key={rater.assignmentId}
                        className="px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-[16px] font-semibold text-[#0F2544] break-words">
                            {rater.name}
                          </p>
                          <p className="text-[14px] font-semibold text-[#92400E]">
                            {t('raters_pending_heading')}
                          </p>
                        </div>

                        {!isPeriodClosedNow(period) && (
                          <div className="shrink-0">
                            {!hasValidWa ? (
                              <button
                                type="button"
                                disabled
                                className="min-h-[44px] px-4 rounded-full bg-white/85 border border-[#0F2544]/20 text-[#1E3454] text-[14px] font-semibold cursor-not-allowed"
                              >
                                {t('raters_no_wa_btn')}
                              </button>
                            ) : onCooldown ? (
                              <button
                                type="button"
                                disabled
                                className="min-h-[44px] px-4 rounded-full bg-white/85 border border-[#0F2544]/20 text-[#1E3454] text-[14px] font-semibold cursor-not-allowed"
                              >
                                Sudah diingatkan (24 jam)
                              </button>
                            ) : (
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleMarkReminded(rater)}
                                className="min-h-[44px] px-4 rounded-full bg-[#047857] hover:bg-[#065F46] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 press-scale transition-colors"
                              >
                                <MessageCircle className="w-4 h-4 shrink-0" />
                                <span>{t('raters_wa_btn')}</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Sudah menilai */}
            <section
              className="ios-card p-5 sm:p-6 space-y-4 animate-card-enter"
              style={{ ['--stagger' as string]: 2 }}
            >
              <h2 className="text-[20px] font-bold text-[#0F2544] flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-[#0B6B63]" />
                <span>
                  {t('raters_done_heading')} ({completed.length})
                </span>
              </h2>

              {completed.length === 0 ? (
                <p className="text-[16px] text-[#334E68]">
                  Belum ada penilaian yang masuk saat ini.
                </p>
              ) : (
                <div className="divide-y divide-[#0F2544]/[0.1] rounded-[20px] bg-white/70 border border-[#0F2544]/[0.1] overflow-hidden">
                  {completed.map((rater) => (
                    <div
                      key={rater.assignmentId}
                      className="px-4 py-4 flex items-center justify-between gap-3"
                    >
                      <p className="text-[16px] font-semibold text-[#0F2544] break-words">
                        {rater.name}
                      </p>
                      <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#0B6B63] shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{t('raters_done_heading')}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </MemberPortalHeader>
  );
}
