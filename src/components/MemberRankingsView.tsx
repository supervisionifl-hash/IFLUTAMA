import { Award, Building2, Lock, Star, Trophy } from 'lucide-react';
import { useState } from 'react';
import { useCopy } from '../lib/CopyContext';
import { RANKING_CATEGORY_LABELS } from '../lib/rankingUtils';
import type {
  Period,
  PublishedMemberRankingSnapshot,
  RankingCategoryKey,
} from '../lib/types';
import { formatDateTimeWib } from '../lib/utils';
import { MemberPortalHeader, type MemberNavKey } from './MemberPortalHeader';

interface MemberRankingsViewProps {
  period: Period;
  memberName: string;
  peerBadge?: string;
  raportReady?: boolean;
  snapshot: PublishedMemberRankingSnapshot | null;
  onNavigate: (target: MemberNavKey) => void;
  onLogout: () => void;
}

const CATEGORY_ORDER: RankingCategoryKey[] = [
  'anggota_terbaik',
  'staff_terbaik',
  'manajer_terbaik',
  'direktur_terbaik',
  'departemen_terbaik',
];

function fmtScore(val?: number): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return val.toFixed(2).replace('.', ',');
}

export function MemberRankingsView({
  period,
  memberName,
  peerBadge,
  raportReady,
  snapshot,
  onNavigate,
  onLogout,
}: MemberRankingsViewProps) {
  const { t } = useCopy();
  const [activeCategory, setActiveCategory] = useState<RankingCategoryKey>('anggota_terbaik');

  const categoryLabels: Record<RankingCategoryKey, string> = {
    anggota_terbaik: t('rankings_cat_anggota') || RANKING_CATEGORY_LABELS.anggota_terbaik,
    staff_terbaik: t('rankings_cat_staff') || RANKING_CATEGORY_LABELS.staff_terbaik,
    manajer_terbaik: t('rankings_cat_manajer') || RANKING_CATEGORY_LABELS.manajer_terbaik,
    direktur_terbaik: t('rankings_cat_direktur') || RANKING_CATEGORY_LABELS.direktur_terbaik,
    departemen_terbaik: t('rankings_cat_departemen') || RANKING_CATEGORY_LABELS.departemen_terbaik,
  };

  if (!snapshot) {
    return (
      <MemberPortalHeader
        active="rankings"
        memberName={memberName}
        peerBadge={peerBadge}
        raportReady={raportReady}
        showRankings
        onNavigate={onNavigate}
        onLogout={onLogout}
      >
        <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 pt-6 pb-28 lg:pb-12">
          <section className="ios-card p-5 sm:p-6 space-y-5">
            <div className="flex items-start gap-3">
              <span className="w-11 h-11 rounded-[16px] bg-[#E8EEF6] text-[#0F2544] flex items-center justify-center shrink-0">
                <Trophy className="w-5 h-5" />
              </span>
              <div>
                <h1 className="text-[20px] font-bold text-[#0F2544]">
                  {t('rankings_title')} {period.name}
                </h1>
                <p className="text-[14px] text-[#334E68] mt-0.5">
                  {t('rankings_subtitle')}
                </p>
              </div>
            </div>

            <div className="rounded-[20px] bg-white/80 border border-[#0F2544]/12 p-6 flex items-start gap-3.5">
              <Lock className="w-6 h-6 text-[#0F2544] shrink-0 mt-0.5" />
              <div>
                <p className="text-[16px] font-bold text-[#0F2544]">{t('rankings_unpublished_title')}</p>
                <p className="mt-1 text-[16px] text-[#334E68] leading-relaxed">
                  {t('rankings_unpublished_desc')} ({period.name})
                </p>
              </div>
            </div>
          </section>
        </main>
      </MemberPortalHeader>
    );
  }

  const { ownSummary } = snapshot;

  return (
    <MemberPortalHeader
      active="rankings"
      memberName={memberName}
      peerBadge={peerBadge}
      raportReady={raportReady}
      showRankings
      onNavigate={onNavigate}
      onLogout={onLogout}
    >
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 pt-6 pb-28 lg:pb-12 space-y-5">
        {/* Header Card */}
        <section className="ios-card p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[22px] sm:text-[24px] font-bold text-[#0F2544] flex items-center gap-2">
                <Trophy className="w-6 h-6 text-[#B45309]" />
                <span>{t('rankings_title')} {period.name}</span>
              </h1>
              <p className="text-[14px] text-[#334E68] mt-1">
                {snapshot.displayMode === 'top3'
                  ? t('rankings_top3_desc')
                  : t('rankings_full_desc')}
                {snapshot.publishedAt ? ` · Diterbitkan ${formatDateTimeWib(snapshot.publishedAt)}` : ''}
              </p>
            </div>
            {snapshot.displayMode === 'top3' && (
              <span className="px-3 py-1 rounded-full bg-[#FEF3C7] text-[#92400E] text-[12px] font-bold">
                {t('rankings_top3_badge')}
              </span>
            )}
          </div>

          {/* Own position highlight */}
          {(ownSummary.anggotaRank || ownSummary.departmentRank || ownSummary.incompleteData || ownSummary.excluded) && (
            <div className="p-4 rounded-2xl bg-[#ECFDF9] border border-[#99F6E4] flex flex-wrap items-center gap-4 text-[14px]">
              <Star className="w-5 h-5 text-[#0B6B63] shrink-0" />
              {ownSummary.excluded ? (
                <p className="text-[#334E68]">
                  Akunmu tidak diikutsertakan pada perhitungan peringkat periode ini.
                </p>
              ) : ownSummary.incompleteData ? (
                <p className="text-[#334E68]">
                  Komponen nilaimu belum lengkap sehingga belum masuk dalam urutan peringkat.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  {ownSummary.anggotaRank && (
                    <div>
                      <span className="text-[12px] text-[#334E68] block">Posisi Anggota Terbaik</span>
                      <span className="font-bold text-[#0F2544]">
                        #{ownSummary.anggotaRank}
                        {ownSummary.anggotaTotal ? ` dari ${ownSummary.anggotaTotal}` : ''}
                      </span>
                    </div>
                  )}
                  {ownSummary.isDepartmentWinner && (
                    <div>
                      <span className="text-[12px] text-[#334E68] block">Staff Terbaik Departemen</span>
                      <span className="font-bold text-[#0B6B63]">Pemenang Departemenmu!</span>
                    </div>
                  )}
                  {ownSummary.departmentRank && snapshot.memberDepartment && (
                    <div>
                      <span className="text-[12px] text-[#334E68] block">
                        Departemen ({snapshot.memberDepartment})
                      </span>
                      <span className="font-bold text-[#0F2544]">
                        #{ownSummary.departmentRank}
                        {ownSummary.departmentTotal ? ` dari ${ownSummary.departmentTotal}` : ''}
                      </span>
                    </div>
                  )}
                  {snapshot.showScores && typeof ownSummary.anggotaScore === 'number' && (
                    <div>
                      <span className="text-[12px] text-[#334E68] block">Nilai Akhir Kamu</span>
                      <span className="font-bold text-[#0B6B63] tabular-nums">
                        {fmtScore(ownSummary.anggotaScore)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {CATEGORY_ORDER.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`min-h-[42px] px-4 rounded-full text-[14px] font-semibold whitespace-nowrap shrink-0 cursor-pointer press-scale ${
                activeCategory === cat
                  ? 'bg-[#0F2544] text-white shadow-sm'
                  : 'bg-white text-[#334E68] border border-[#0F2544]/10 hover:bg-[#F8FAFC]'
              }`}
            >
              {categoryLabels[cat]}
            </button>
          ))}
        </div>

        {/* Category List */}
        <section className="ios-card overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#0F2544]/10 bg-[#F8FAFC] flex items-center gap-2">
            {activeCategory === 'departemen_terbaik' ? (
              <Building2 className="w-5 h-5 text-[#0B6B63]" />
            ) : (
              <Award className="w-5 h-5 text-[#0B6B63]" />
            )}
            <h2 className="text-[17px] font-bold text-[#0F2544]">
              {categoryLabels[activeCategory]}
            </h2>
          </div>

          {activeCategory === 'departemen_terbaik' ? (
            snapshot.categories.departemen_terbaik.length === 0 ? (
              <div className="p-10 text-center text-[14px] text-[#52637A]">
                {t('rankings_empty_cat')}
              </div>
            ) : (
              <div className="divide-y divide-[#0F2544]/10">
                {snapshot.categories.departemen_terbaik.map((dept) => (
                  <div
                    key={dept.department}
                    className={`px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 ${
                      dept.isOwnDepartment ? 'bg-[#ECFDF9]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span
                        className={`w-11 h-11 rounded-full shrink-0 flex items-center justify-center font-bold text-[14px] ${
                          dept.rank === 1
                            ? 'bg-[#FEF3C7] text-[#92400E]'
                            : dept.rank === 2
                              ? 'bg-[#E2E8F0] text-[#334155]'
                              : dept.rank === 3
                                ? 'bg-[#FFEDD5] text-[#9A3412]'
                                : 'bg-[#F1F5F9] text-[#0F2544]'
                        }`}
                      >
                        {dept.isTie ? `=#${dept.rank}` : `#${dept.rank}`}
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold text-[#0F2544] truncate">
                          {dept.department}
                          {dept.isOwnDepartment && (
                            <span className="ml-2 text-[12px] font-semibold text-[#0B6B63]">
                              (Departemenmu)
                            </span>
                          )}
                        </p>
                        <p className="text-[12px] text-[#52637A]">
                          {dept.memberCount} anggota
                        </p>
                      </div>
                    </div>
                    {snapshot.showScores && (
                      <span className="font-bold text-[#0B6B63] text-[16px] tabular-nums shrink-0">
                        {fmtScore(dept.score)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : snapshot.categories[activeCategory].length === 0 ? (
            <div className="p-10 text-center text-[14px] text-[#52637A]">
              {t('rankings_empty_cat')}
            </div>
          ) : (
            <div className="divide-y divide-[#0F2544]/10">
              {snapshot.categories[activeCategory].map((entry, idx) => (
                <div
                  key={`${entry.name}_${idx}`}
                  className={`px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 ${
                    entry.isSelf ? 'bg-[#ECFDF9]' : ''
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-11 h-11 rounded-full shrink-0 flex items-center justify-center font-bold text-[14px] ${
                        entry.rank === 1
                          ? 'bg-[#FEF3C7] text-[#92400E]'
                          : entry.rank === 2
                            ? 'bg-[#E2E8F0] text-[#334155]'
                            : entry.rank === 3
                              ? 'bg-[#FFEDD5] text-[#9A3412]'
                              : 'bg-[#F1F5F9] text-[#0F2544]'
                      }`}
                    >
                      {entry.isTie ? `=#${entry.rank}` : `#${entry.rank}`}
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-[#0F2544] truncate">
                        {entry.name}
                        {entry.isSelf && (
                          <span className="ml-2 text-[12px] font-semibold text-[#0B6B63]">
                            (Kamu)
                          </span>
                        )}
                      </p>
                      <p className="text-[12px] text-[#52637A] truncate">
                        {entry.role || '—'} ·{' '}
                        {entry.level === 'Executive Director'
                          ? 'Non-departemen'
                          : entry.department || '—'}
                      </p>
                    </div>
                  </div>
                  {snapshot.showScores && (
                    <span className="font-bold text-[#0B6B63] text-[16px] tabular-nums shrink-0">
                      {fmtScore(entry.score)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </MemberPortalHeader>
  );
}
