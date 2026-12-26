import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Lock,
  Save,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { SCALE_LABELS } from '../lib/constants';
import { useCopy } from '../lib/CopyContext';
import { formatReadableError } from '../lib/firebase';
import { submitMemberAssessment } from '../lib/firestoreService';
import type {
  MemberPortal,
  Period,
  PortalAssignmentItem,
  QuestionItem,
} from '../lib/types';
import {
  deleteDraft,
  formatDeadlineId,
  getInitials,
  getPeriodQuestionItems,
  isPeriodClosedNow,
  loadDraft,
  saveDraft,
  validateComment,
} from '../lib/utils';

interface MemberAssessmentViewProps {
  period: Period;
  codeHash: string;
  portal: MemberPortal;
  assignment: PortalAssignmentItem;
  alreadySubmitted: boolean;
  submittedCount: number;
  currentSubmittedIds: string[];
  totalCount: number;
  hasNextPending: boolean;
  onBack: () => void;
  onSubmitted: (assignmentId: string) => void;
}

/** Single-page peer assessment form with transparent Liquid Glass cards, draft autosave, progress bar, and missing-item highlight */
export function MemberAssessmentView({
  period,
  codeHash,
  portal,
  assignment,
  alreadySubmitted,
  submittedCount,
  currentSubmittedIds,
  totalCount,
  hasNextPending,
  onBack,
  onSubmitted,
}: MemberAssessmentViewProps) {
  const { t } = useCopy();
  const periodClosed = isPeriodClosedNow(period);
  const questionItems: QuestionItem[] = useMemo(() => getPeriodQuestionItems(period), [period]);
  const [answers, setAnswers] = useState<Record<string, number | string>>({});
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMissing, setShowMissing] = useState(false);
  const [poppingKey, setPoppingKey] = useState<string | null>(null);
  const hydratedRef = useRef(false);
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});

  // Load saved draft when opening a peer
  useEffect(() => {
    hydratedRef.current = false;
    setError(null);
    setShowMissing(false);
    setPoppingKey(null);
    if (alreadySubmitted) {
      setAnswers({});
      setDraftSavedAt(null);
      hydratedRef.current = true;
      return;
    }
    const existingDraft = loadDraft(period.id, codeHash, assignment.assignmentId);
    if (existingDraft) {
      if (existingDraft.answers && Object.keys(existingDraft.answers).length > 0) {
        setAnswers(existingDraft.answers);
      } else {
        const migrated: Record<string, number | string> = {};
        if (existingDraft.scores) {
          for (const [k, v] of Object.entries(existingDraft.scores)) {
            if (typeof v === 'number') migrated[k] = v;
          }
        }
        if (existingDraft.comment) {
          const firstText = questionItems.find((q) => q.type === 'text');
          if (firstText) migrated[firstText.id] = existingDraft.comment;
        }
        setAnswers(migrated);
      }
      setDraftSavedAt(existingDraft.updatedAt || null);
    } else {
      setAnswers({});
      setDraftSavedAt(null);
    }
    hydratedRef.current = true;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [period.id, codeHash, assignment.assignmentId, alreadySubmitted, questionItems]);

  // Autosave draft locally on change
  useEffect(() => {
    if (!hydratedRef.current || alreadySubmitted) return;
    const hasAnyInput = Object.values(answers).some((v) =>
      typeof v === 'number' ? true : String(v ?? '').trim().length > 0
    );
    if (!hasAnyInput) return;
    const timer = window.setTimeout(() => {
      const updatedAt = Date.now();
      saveDraft(period.id, codeHash, assignment.assignmentId, {
        answers,
        comment: '',
        updatedAt,
      });
      setDraftSavedAt(updatedAt);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [answers, period.id, codeHash, assignment.assignmentId, alreadySubmitted]);

  const isItemAnswered = (item: QuestionItem): boolean => {
    const val = answers[item.id];
    if (item.type === 'scale') return typeof val === 'number' && val >= 1 && val <= 5;
    if (typeof val !== 'string') return false;
    return item.required ? validateComment(val) === null : val.trim().length > 0;
  };

  const getItemError = (item: QuestionItem): string | null => {
    const val = answers[item.id];
    if (item.type === 'scale') {
      if (item.required && typeof val !== 'number') {
        return 'Pilih salah satu angka 1 sampai 5.';
      }
      return null;
    }
    const text = typeof val === 'string' ? val : '';
    if (!item.required && !text.trim()) return null;
    if (item.required) return validateComment(text);
    return text.length > 3000 ? 'Jawaban maksimal 3000 karakter.' : null;
  };

  const requiredItems = useMemo(
    () => questionItems.filter((q) => q.required),
    [questionItems]
  );
  const answeredRequiredCount = useMemo(
    () => requiredItems.filter(isItemAnswered).length,
    [requiredItems, answers]
  );
  const answeredCount = useMemo(
    () => questionItems.filter(isItemAnswered).length,
    [questionItems, answers]
  );
  const missingItems = useMemo(
    () => requiredItems.filter((q) => getItemError(q) !== null),
    [requiredItems, answers]
  );
  const progressRatio =
    questionItems.length > 0 ? answeredCount / questionItems.length : 0;

  const handleSelectScore = (id: string, value: number) => {
    setAnswers((prev) => ({ ...prev, [id]: value }));
    const k = `${id}:${value}`;
    setPoppingKey(k);
    if (error) setError(null);
    window.setTimeout(() => setPoppingKey((prev) => (prev === k ? null : prev)), 260);
  };

  const handleChangeText = (id: string, value: string) => {
    setAnswers((prev) => ({ ...prev, [id]: value }));
    if (error) setError(null);
  };

  const scrollToQuestion = (id: string) => {
    const el = itemRefs.current[id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (alreadySubmitted || periodClosed || submitting) return;

    const firstInvalid = questionItems.find((item) => getItemError(item) !== null);
    if (firstInvalid) {
      const invalidCount = questionItems.filter((item) => getItemError(item) !== null).length;
      setShowMissing(true);
      setError(
        `Masih ada ${invalidCount} pertanyaan wajib yang belum lengkap. Lihat tanda merah di formulir ya.`
      );
      scrollToQuestion(firstInvalid.id);
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const scaleItems = questionItems.filter((q) => q.type === 'scale');
      const scaleQuestionIds = scaleItems.map((q) => q.id);
      const scores: Record<string, number> = {};
      for (const item of scaleItems) {
        const val = answers[item.id];
        scores[item.id] = Math.trunc(Number(val));
      }
      const firstTextItem = questionItems.find((q) => q.type === 'text');
      const primaryComment = firstTextItem ? String(answers[firstTextItem.id] ?? '').trim() : '';

      await submitMemberAssessment({
        periodId: period.id,
        codeHash,
        portal,
        assignment,
        scaleQuestionIds,
        scores,
        comment: primaryComment,
        currentSubmittedIds,
      });

      deleteDraft(period.id, codeHash, assignment.assignmentId);
      onSubmitted(assignment.assignmentId);
    } catch (err) {
      setError(formatReadableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const ctaLabel = hasNextPending ? t('form_submit_next_btn') : t('form_submit_last_btn');

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Sticky Transparent Liquid Glass Top Header */}
      <header className="sticky top-0 z-30 glass-header safe-top-pad">
        <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] -ml-2 px-3 rounded-full flex items-center gap-1.5 text-[16px] font-semibold text-[#0F2544] hover:bg-[#0F2544]/[0.06] cursor-pointer press-scale"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>Daftar</span>
          </button>

          <p className="text-[14px] font-semibold text-[#0F2544] truncate tabular-nums">
            {submittedCount} dari {totalCount} teman selesai
          </p>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pt-5 pb-32 sm:pb-14 space-y-5 animate-page-enter">
        {/* Peer Subject Summary (Navy Glass) */}
        <section className="ios-card-navy text-white p-5 sm:p-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-[16px] bg-white/15 border border-white/25 flex items-center justify-center text-[16px] font-bold shrink-0">
              {getInitials(assignment.evaluateeName)}
            </div>
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-[#5EEAD4] truncate">
                {assignment.relationship}
                {assignment.evaluateeDept ? ` · ${assignment.evaluateeDept}` : ''}
                {assignment.evaluateeDivision ? ` · ${assignment.evaluateeDivision}` : ''}
              </p>
              <h1 className="text-[22px] sm:text-[24px] font-bold tracking-tight truncate">
                {assignment.evaluateeName}
              </h1>
            </div>
          </div>

          {!alreadySubmitted && draftSavedAt && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[14px] font-medium text-[#99F6E4] shrink-0">
              <Save className="w-4 h-4" />
              <span>Draf tersimpan</span>
            </span>
          )}
        </section>

        {alreadySubmitted ? (
          <section className="ios-card-form p-8 text-center animate-card-enter">
            <div className="w-16 h-16 mx-auto rounded-full bg-[#E6F6F4] text-[#0B6B63] flex items-center justify-center animate-check-pop">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h2 className="mt-4 text-[22px] font-bold text-[#0F2544]">Nilai sudah terkirim</h2>
            <p className="mt-2 text-[16px] text-[#334E68] max-w-md mx-auto leading-relaxed">
              Kamu sudah menilai <strong className="text-[#0F2544]">{assignment.evaluateeName}</strong>.
              Jawaban tersimpan aman dan tidak bisa diubah lagi.
            </p>
            <button
              type="button"
              onClick={onBack}
              className="mt-6 ios-btn ios-btn-primary"
            >
              Kembali ke Daftar Teman
            </button>
          </section>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {periodClosed && (
              <div className="rounded-[20px] bg-[#FFFBEB] border border-[#FDE68A] text-[#78350F] p-4 text-[16px] flex items-start gap-3">
                <Lock className="w-5 h-5 shrink-0 mt-0.5" />
                <p>
                  <strong>Sudah ditutup.</strong>{' '}
                  {!period.isOpen
                    ? 'Periode penilaian sedang ditutup.'
                    : `Tenggat pengisian (${formatDeadlineId(period.deadline)} pukul 23.59 WIB) telah berakhir.`}{' '}
                  Kamu belum bisa mengirim jawaban sekarang.
                </p>
              </div>
            )}

            {/* Compact Progress & Quick Jump Helper */}
            <section className="ios-card-form p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[16px] font-bold text-[#0F2544] tabular-nums">
                  Progres: {answeredCount} dari {questionItems.length} soal terisi
                </p>
                <div className="flex items-center gap-3 text-[14px] font-medium">
                  {draftSavedAt && (
                    <span className="sm:hidden inline-flex items-center gap-1 text-[#0B6B63]">
                      <Save className="w-4 h-4" />
                      <span>Draf aman</span>
                    </span>
                  )}
                  <span className="text-[#334E68] tabular-nums">
                    Wajib: {answeredRequiredCount}/{requiredItems.length}
                  </span>
                </div>
              </div>

              <div className="w-full h-2.5 bg-[#0F2544]/[0.12] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0D9488] rounded-full progress-fill"
                  style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, progressRatio))})` }}
                />
              </div>

              <div
                className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5"
                aria-label="Lompat ke nomor pertanyaan"
              >
                {questionItems.map((q, idx) => {
                  const answered = isItemAnswered(q);
                  const invalid = showMissing && getItemError(q) !== null;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => scrollToQuestion(q.id)}
                      className={`min-w-[38px] h-9 px-2 rounded-full text-[14px] font-bold tabular-nums shrink-0 cursor-pointer press-scale border transition-colors ${
                        invalid
                          ? 'bg-[#FEE2E2] border-[#DC2626] text-[#991B1B]'
                          : answered
                            ? 'bg-[#CCFBF1] border-[#0D9488]/40 text-[#0B6B63]'
                            : 'bg-white border-[#0F2544]/20 text-[#0F2544] hover:border-[#0B6B63]'
                      }`}
                      aria-label={`Soal ${idx + 1}${invalid ? ' belum lengkap' : answered ? ' sudah terisi' : ''}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              {missingItems.length > 0 && showMissing && (
                <p className="text-[14px] font-semibold text-[#991B1B]">
                  Ketuk angka berwarna merah untuk langsung melompat ke soal yang belum diisi.
                </p>
              )}
            </section>

            {/* Scale Guide Legend */}
            <section className="ios-card-form px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-[14px] text-[#0F2544]">
              <span className="font-semibold">Panduan skala nilai:</span>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#334E68]">
                {[1, 2, 3, 4, 5].map((n) => (
                  <span key={n}>
                    <strong className="text-[#0F2544] tabular-nums">{n}</strong> = {SCALE_LABELS[n].full}
                  </span>
                ))}
              </div>
            </section>

            {/* All Questions Displayed on One Scrollable Page */}
            <div className="space-y-4">
              {questionItems.map((item, idx) => {
                const val = answers[item.id];
                const itemErr = showMissing ? getItemError(item) : null;
                const answered = isItemAnswered(item);

                return (
                  <section
                    key={item.id}
                    ref={(el) => {
                      itemRefs.current[item.id] = el;
                    }}
                    className={`ios-card-form p-5 sm:p-6 space-y-4 scroll-mt-24 transition-shadow ${
                      itemErr ? 'ring-2 ring-[#DC2626]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-full text-[15px] font-bold tabular-nums flex items-center justify-center shrink-0 mt-0.5 ${
                            itemErr
                              ? 'bg-[#DC2626] text-white'
                              : answered
                                ? 'bg-[#0B6B63] text-white'
                                : 'bg-[#0F2544] text-white'
                          }`}
                        >
                          {answered && !itemErr ? <Check className="w-4 h-4" strokeWidth={2.8} /> : idx + 1}
                        </span>
                        <div className="min-w-0">
                          <h2 className="text-[17px] sm:text-[18px] font-bold text-[#0F2544] leading-snug">
                            {item.text}
                          </h2>
                          <p className="mt-1 text-[14px] text-[#334E68]">
                            {item.type === 'text'
                              ? item.required
                                ? 'Wajib diisi dengan catatan membangun.'
                                : 'Opsional — boleh dikosongkan.'
                              : item.required
                                ? 'Wajib pilih angka 1 sampai 5.'
                                : 'Opsional.'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {item.type === 'scale' ? (
                      <div
                        className="grid grid-cols-5 gap-2 sm:gap-3"
                        role="radiogroup"
                        aria-label={`Pertanyaan ${idx + 1}: ${item.text}`}
                      >
                        {[1, 2, 3, 4, 5].map((num) => {
                          const active = val === num;
                          const isPopping = poppingKey === `${item.id}:${num}`;
                          return (
                            <button
                              key={num}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              aria-label={`${num} - ${SCALE_LABELS[num].full}`}
                              disabled={periodClosed || submitting}
                              onClick={() => handleSelectScore(item.id, num)}
                              className={`min-h-[68px] sm:min-h-[76px] px-1.5 py-2.5 rounded-[16px] border flex flex-col items-center justify-center gap-1 cursor-pointer press-scale disabled:opacity-50 transition-colors ${
                                active
                                  ? 'bg-[#0B6B63] border-[#0B6B63] text-white shadow-sm'
                                  : 'bg-white/85 border-[#0F2544]/20 text-[#0F2544] hover:border-[#0B6B63] hover:bg-[#ECFDF9]'
                              } ${isPopping ? 'animate-scale-pop' : ''}`}
                            >
                              <span className="text-[20px] font-bold tabular-nums leading-none">
                                {num}
                              </span>
                              <span
                                className={`text-[12px] leading-tight text-center font-medium hidden sm:block ${
                                  active ? 'text-white' : 'text-[#334E68]'
                                }`}
                              >
                                {SCALE_LABELS[num].full}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <textarea
                          rows={4}
                          maxLength={3000}
                          disabled={periodClosed || submitting}
                          value={typeof val === 'string' ? val : ''}
                          onChange={(e) => handleChangeText(item.id, e.target.value)}
                          placeholder="Tulis ceritamu di sini..."
                          className="ios-input py-3.5 min-h-[128px] resize-y leading-relaxed"
                        />
                        <div className="flex items-center justify-between gap-2 text-[14px] text-[#334E68]">
                          <span>{t('form_secret_hint')}</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {typeof val === 'string' ? val.length : 0}/3000
                          </span>
                        </div>
                      </div>
                    )}

                    {itemErr && (
                      <p className="text-[14px] font-semibold text-[#991B1B] flex items-center gap-1.5" role="alert">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{itemErr}</span>
                      </p>
                    )}
                  </section>
                );
              })}
            </div>

            {error && (
              <div
                className="flex items-start gap-2.5 p-4 rounded-[18px] bg-[#FEF2F2] border border-[#FECACA] text-[16px] text-[#991B1B]"
                role="alert"
              >
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Desktop Submit Row */}
            <div className="hidden sm:flex items-center justify-between gap-4 pt-2">
              <button
                type="button"
                onClick={onBack}
                className="ios-btn ios-btn-secondary"
              >
                <ArrowLeft className="w-5 h-5" />
                <span>Kembali ke Daftar</span>
              </button>

              <button
                type="submit"
                disabled={periodClosed || submitting}
                className="ios-btn ios-btn-primary min-w-[220px]"
              >
                <span>{submitting ? 'Mengirim...' : ctaLabel}</span>
                {!submitting && <ArrowRight className="w-5 h-5" />}
              </button>
            </div>
          </form>
        )}
      </main>

      {/* Mobile Liquid Glass Bottom Action Bar */}
      {!alreadySubmitted && (
        <div className="sm:hidden fixed inset-x-3 safe-bottom-bar z-30 glass-bar rounded-full p-2 flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="ios-btn ios-btn-secondary shrink-0 px-4"
            aria-label="Kembali ke daftar teman"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>Daftar</span>
          </button>

          <button
            type="button"
            disabled={periodClosed || submitting}
            onClick={() => handleSubmit()}
            className="ios-btn ios-btn-primary flex-1 px-4"
          >
            <span>{submitting ? 'Mengirim...' : ctaLabel}</span>
            {!submitting && <ArrowRight className="w-5 h-5 shrink-0" />}
          </button>
        </div>
      )}
    </div>
  );
}
