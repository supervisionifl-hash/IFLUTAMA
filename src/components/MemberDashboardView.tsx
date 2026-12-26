import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  CATME_INTRO,
  CATME_NOTES,
  CATME_REFERENCE,
  CATME_REFERENCE_DOI,
  CATME_TABLE_ROWS,
} from '../lib/constants';
import { useCopy } from '../lib/CopyContext';
import type { MemberPortal, Period, PortalAssignmentItem } from '../lib/types';
import { formatDeadlineId, formatPercent, getInitials, isPeriodClosedNow } from '../lib/utils';
import { AnimatedNumber } from './AnimatedNumber';
import { MemberPortalHeader, type MemberNavKey } from './MemberPortalHeader';

interface MemberDashboardViewProps {
  period: Period;
  portal: MemberPortal;
  submittedIds: string[];
  showRankings?: boolean;
  onSelectAssignment: (assignment: PortalAssignmentItem) => void;
  onNavigate?: (target: MemberNavKey) => void;
  onBackProfile?: () => void;
  onLogout: () => void;
}

type StatusFilter = 'all' | 'pending' | 'done';

export function MemberDashboardView({
  period,
  portal,
  submittedIds,
  showRankings,
  onSelectAssignment,
  onNavigate,
  onBackProfile,
  onLogout,
}: MemberDashboardViewProps) {
  const { t } = useCopy();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [instrumentOpen, setInstrumentOpen] = useState(true);

  const submittedSet = useMemo(() => new Set(submittedIds), [submittedIds]);
  const periodClosed = isPeriodClosedNow(period);
  const totalCount = portal.assignments.length;
  const doneCount = useMemo(
    () => portal.assignments.filter((a) => submittedSet.has(a.assignmentId)).length,
    [portal.assignments, submittedSet]
  );
  const pendingCount = Math.max(0, totalCount - doneCount);
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const nextPending = useMemo(
    () => portal.assignments.find((a) => !submittedSet.has(a.assignmentId)) ?? null,
    [portal.assignments, submittedSet]
  );

  const filteredAssignments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return portal.assignments.filter((item) => {
      const isDone = submittedSet.has(item.assignmentId);
      if (statusFilter === 'pending' && isDone) return false;
      if (statusFilter === 'done' && !isDone) return false;
      if (q) {
        return (
          item.evaluateeName.toLowerCase().includes(q) ||
          item.evaluateeDept.toLowerCase().includes(q) ||
          item.evaluateeDivision.toLowerCase().includes(q) ||
          item.relationship.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [portal.assignments, searchQuery, statusFilter, submittedSet]);

  const filterTabs: Array<{ key: StatusFilter; label: string }> = [
    { key: 'all', label: `Semua (${totalCount})` },
    { key: 'pending', label: `Belum (${pendingCount})` },
    { key: 'done', label: `Sudah (${doneCount})` },
  ];
  const filterIdx = Math.max(
    0,
    filterTabs.findIndex((t) => t.key === statusFilter)
  );

  return (
    <MemberPortalHeader
      active="peer"
      memberName={portal.evaluatorName}
      peerBadge={totalCount > 0 ? `${doneCount}/${totalCount}` : undefined}
      showRankings={showRankings}
      onNavigate={(target) => {
        if (onNavigate) onNavigate(target);
        else if (target === 'home' && onBackProfile) onBackProfile();
      }}
      onLogout={onLogout}
    >

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-mobile-tabbar space-y-5 animate-page-enter">
        {/* Greeting & Progress Card (Navy Glass) */}
        <section
          className="ios-card-navy text-white p-6 sm:p-8 animate-card-enter"
          style={{ ['--stagger' as string]: 0 }}
        >
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl">
              <p className="text-[13px] font-semibold text-[#5EEAD4]">
                {period.name}
                {period.deadline ? ` · Tenggat ${formatDeadlineId(period.deadline)}` : ''}
                {periodClosed ? ' · Sudah ditutup' : ''}
              </p>
              <h1 className="mt-2 text-[28px] sm:text-[32px] font-bold tracking-tight leading-tight">
                {t('home_greeting')}, {portal.evaluatorName}
              </h1>
              <p className="mt-3 text-[16px] text-white/85 leading-relaxed">
                {t('peer_intro')}
              </p>
            </div>

            {nextPending && !periodClosed && (
              <button
                type="button"
                onClick={() => onSelectAssignment(nextPending)}
                className="ios-btn ios-btn-primary w-full lg:w-auto shrink-0"
              >
                <span>{doneCount === 0 ? 'Mulai Nilai Teman' : 'Lanjut Menilai'}</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="mt-7 pt-5 border-t border-white/15">
            <div className="flex items-baseline justify-between gap-4 mb-2.5">
              <span className="text-[15px] font-medium text-white/90">
                <strong className="text-white tabular-nums">
                  <AnimatedNumber value={doneCount} />
                </strong>{' '}
                dari <strong className="text-white tabular-nums">{totalCount}</strong> teman sudah dinilai
              </span>
              <span className="text-[15px] font-mono font-semibold text-[#5EEAD4] tabular-nums">
                {formatPercent(doneCount, totalCount)}
              </span>
            </div>
            <div className="w-full h-2.5 bg-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#14B8A6] rounded-full progress-fill"
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})` }}
              />
            </div>
          </div>
        </section>

        {periodClosed && (
          <div className="rounded-[20px] bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] p-4 text-[15px] flex items-start gap-3">
            <Clock className="w-5 h-5 shrink-0 mt-0.5" />
            <p>
              <strong>Sudah ditutup.</strong>{' '}
              {!period.isOpen
                ? 'Periode penilaian sedang ditutup oleh Supervision & Recruitment (HRD).'
                : `Tenggat pengisian (${formatDeadlineId(period.deadline)} pukul 23.59 WIB) telah berakhir.`}{' '}
              Kamu tetap bisa melihat daftar teman, tapi pengiriman nilai baru sudah dinonaktifkan.
            </p>
          </div>
        )}

        {/* Collapsible CATME-B Instrument Information (content preserved verbatim) */}
        <section
          className="ios-card overflow-hidden animate-card-enter"
          style={{ ['--stagger' as string]: 1 }}
        >
          <button
            type="button"
            onClick={() => setInstrumentOpen((prev) => !prev)}
            aria-expanded={instrumentOpen}
            className="w-full min-h-[64px] px-5 sm:px-6 py-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/35 transition-colors press-scale"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[12px] bg-[#ECFDF9] text-[#0B6B63] flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[17px] font-bold text-[#0F2544]">
                  Tentang Instrumen Penilaian
                </h2>
                <p className="text-[13px] text-[#52637A]">
                  {instrumentOpen ? 'Ketuk untuk meringkas' : 'Ketuk untuk membuka sumber indikator & referensi CATME-B'}
                </p>
              </div>
            </div>
            <ChevronDown
              className={`w-5 h-5 text-[#52637A] shrink-0 transition-transform duration-300 ${
                instrumentOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          <div className="disclosure-body" data-open={instrumentOpen ? 'true' : 'false'}>
            <div className="disclosure-inner">
              <div className="px-5 sm:px-6 pb-6 pt-2 space-y-5 border-t border-[#0F2544]/[0.07]">
                <p className="text-[15px] text-[#334E68] leading-relaxed">{CATME_INTRO}</p>

                {/* Mobile card rows */}
                <div className="sm:hidden divide-y divide-[#0F2544]/10 rounded-[16px] border border-white/55 overflow-hidden">
                  {CATME_TABLE_ROWS.map((row) => (
                    <div key={row.number} className="p-3.5 bg-white/40 flex items-baseline justify-between gap-3">
                      <span className="font-mono text-[14px] font-bold text-[#0B6B63] tabular-nums whitespace-nowrap">
                        No. {row.number}
                      </span>
                      <span className="text-[14px] text-[#0F2544] text-right">{row.source}</span>
                    </div>
                  ))}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto border border-white/55 rounded-[16px] bg-white/35">
                  <table className="w-full text-left border-collapse text-[15px]">
                    <thead>
                      <tr className="bg-[#0F2544]/85 text-white text-[14px] font-semibold">
                        <th className="py-3 px-4 w-48">Nomor Pertanyaan</th>
                        <th className="py-3 px-4">Sumber Indikator</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0F2544]/10">
                      {CATME_TABLE_ROWS.map((row) => (
                        <tr key={row.number} className="hover:bg-white/45">
                          <td className="py-3 px-4 font-mono text-[14px] font-semibold text-[#0B6B63] tabular-nums whitespace-nowrap">
                            {row.number}
                          </td>
                          <td className="py-3 px-4 text-[#0F2544]">{row.source}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-2">
                  <h3 className="text-[14px] font-bold text-[#0F2544]">Catatan Penyusunan:</h3>
                  <ul className="list-disc pl-5 space-y-1.5 text-[14px] text-[#334E68] leading-relaxed">
                    {CATME_NOTES.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>

                <div className="pt-4 border-t border-[#0F2544]/[0.07] text-[13px] text-[#52637A] leading-relaxed">
                  <p className="font-semibold text-[#334E68] mb-1">Referensi:</p>
                  <p>
                    {CATME_REFERENCE}{' '}
                    <a
                      href={CATME_REFERENCE_DOI}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#0B6B63] hover:text-[#0F2544] underline underline-offset-2 break-all"
                    >
                      {CATME_REFERENCE_DOI}
                    </a>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Search & Filter Toolbar */}
        <section className="space-y-4 animate-card-enter" style={{ ['--stagger' as string]: 2 }}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-[20px] font-bold text-[#0F2544]">
              {t('peer_list_title')}
              <span className="ml-2 text-[15px] font-normal text-[#52637A] tabular-nums">
                {filteredAssignments.length} dari {totalCount}
              </span>
            </h2>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative">
                <Search className="w-5 h-5 text-[#52637A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama teman..."
                  className="ios-input sm:w-56 pl-11"
                />
              </div>

              {/* Sliding Capsule Filter */}
              <div
                className="relative grid grid-cols-3 p-1 rounded-full bg-white/35 border border-white/50"
                role="tablist"
                aria-label="Filter status penilaian"
              >
                <span
                  aria-hidden="true"
                  className="glass-capsule absolute top-1 bottom-1 left-1 rounded-full pointer-events-none transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    width: 'calc((100% - 8px) / 3)',
                    transform: `translate3d(${filterIdx * 100}%, 0, 0)`,
                  }}
                />
                {filterTabs.map((tab) => {
                  const active = statusFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStatusFilter(tab.key)}
                      className={`relative z-10 min-h-[40px] px-3 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer tabular-nums press-scale ${
                        active ? 'text-[#0F2544]' : 'text-[#4A5D75] hover:text-[#0F2544]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Peer List Cards */}
          {totalCount === 0 ? (
            <div className="ios-card p-8 text-center">
              <p className="text-[17px] font-bold text-[#0F2544]">Belum ada teman yang perlu dinilai.</p>
              <p className="mt-1.5 text-[15px] text-[#52637A]">
                Kalau ini tidak sesuai, hubungi tim Supervision &amp; Recruitment (HRD) ya.
              </p>
            </div>
          ) : filteredAssignments.length === 0 ? (
            <div className="ios-card p-8 text-center">
              <p className="text-[17px] font-bold text-[#0F2544]">Nama tidak ditemukan.</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
                className="mt-4 ios-btn ios-btn-secondary"
              >
                Tampilkan semua teman
              </button>
            </div>
          ) : (
            <div className="ios-card divide-y divide-[#0F2544]/10 overflow-hidden">
              {filteredAssignments.map((item, idx) => {
                const isDone = submittedSet.has(item.assignmentId);
                return (
                  <button
                    key={item.assignmentId}
                    type="button"
                    onClick={() => onSelectAssignment(item)}
                    className="w-full min-h-[76px] px-4 sm:px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-white/40 active:bg-white/55 transition-colors cursor-pointer press-scale animate-card-enter"
                    style={{ ['--stagger' as string]: Math.min(idx, 8) }}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-12 h-12 rounded-full flex items-center justify-center text-[15px] font-bold shrink-0 ${
                          isDone
                            ? 'bg-[#E6F6F4] text-[#0B6B63]'
                            : 'bg-[#E8EEF6] text-[#0F2544]'
                        }`}
                      >
                        {getInitials(item.evaluateeName)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[16px] font-semibold text-[#0F2544] truncate">
                          {item.evaluateeName}
                        </p>
                        <p className="mt-0.5 text-[13px] text-[#52637A] truncate">
                          {item.relationship}
                          {item.evaluateeDept ? ` · ${item.evaluateeDept}` : ''}
                          {item.evaluateeDivision ? ` · ${item.evaluateeDivision}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isDone ? (
                        <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#0B6B63]">
                          <CheckCircle2 className="w-5 h-5" />
                          <span>Sudah</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#9A3412]">
                          <Clock className="w-4 h-4" />
                          <span>Belum</span>
                        </span>
                      )}
                      <ChevronRight className="w-5 h-5 text-[#6B7C93]" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <p className="text-center text-[13px] text-[#334E68] pt-1">{t('member_closing_text')}</p>
      </main>
    </MemberPortalHeader>
  );
}
