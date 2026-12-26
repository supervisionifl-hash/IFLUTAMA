import { Check } from 'lucide-react';
import { useCopy } from '../lib/CopyContext';
import { MemberPortalHeader, type MemberNavKey } from './MemberPortalHeader';

interface MemberCompleteViewProps {
  periodName: string;
  evaluatorName: string;
  totalCount: number;
  showRatersMenu?: boolean;
  showRankings?: boolean;
  onViewList: () => void;
  onNavigate: (target: MemberNavKey) => void;
  onLogout: () => void;
}

export function MemberCompleteView({
  periodName,
  evaluatorName,
  totalCount,
  showRankings,
  onViewList,
  onNavigate,
  onLogout,
}: MemberCompleteViewProps) {
  const { t } = useCopy();
  return (
    <MemberPortalHeader
      active="peer"
      memberName={evaluatorName}
      peerBadge={`${totalCount}/${totalCount}`}
      showRankings={showRankings}
      onNavigate={onNavigate}
      onLogout={onLogout}
    >

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 pt-8 pb-mobile-tabbar animate-page-enter">
        <div className="w-full max-w-lg ios-card-form p-8 sm:p-10 text-center animate-card-enter">
          <div className="w-20 h-20 mx-auto rounded-full bg-[#0B6B63] text-white flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(11,107,99,0.55)] animate-check-pop">
            <Check className="w-11 h-11" strokeWidth={3} />
          </div>

          <p className="mt-6 text-[15px] font-semibold text-[#0B6B63]">
            {periodName} · Selesai
          </p>
          <h1 className="mt-2 text-[28px] sm:text-[32px] font-bold text-[#0F2544] tracking-tight leading-tight">
            {t('complete_title')}, {evaluatorName}!
          </h1>
          <p className="mt-3 text-[16px] text-[#1E3454] leading-relaxed">
            Semua <strong className="text-[#0F2544] tabular-nums">{totalCount}</strong> penilaian
            temanmu sudah terkirim dengan aman.
          </p>
          <p className="mt-5 pt-5 border-t border-[#0F2544]/10 text-[14px] text-[#334E68]">
            {t('member_closing_text')}
          </p>

          <div className="mt-7 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
            <button
              type="button"
              onClick={onViewList}
              className="ios-btn ios-btn-secondary"
            >
              {t('complete_btn_list')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="ios-btn ios-btn-primary"
            >
              {t('complete_btn_profile')}
            </button>
          </div>
        </div>
      </main>
    </MemberPortalHeader>
  );
}
