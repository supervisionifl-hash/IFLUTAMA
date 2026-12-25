import {
  AlertTriangle,
  Download,
  Eye,
  MessageSquare,
  RotateCcw,
  Search,
  User,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatReadableError } from '../../lib/firebase';
import { resetSingleResponse } from '../../lib/firestoreService';
import type { AdminDashboardData, AdminMember, AssessmentResponse, QuestionItem } from '../../lib/types';
import {
  downloadCsvFile,
  formatScore,
  getPeriodQuestionItems,
  getResponseAnswer,
  getResponseScaleMean,
} from '../../lib/utils';
import { ConfirmModal } from '../ConfirmModal';
import { Modal } from '../Modal';

interface AdminResultsTabProps {
  data: AdminDashboardData;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: AdminDashboardData) => AdminDashboardData) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

interface SubmissionDetail {
  resp: AssessmentResponse;
  evaluator?: AdminMember;
  mean: number | null;
  scaleValues: Array<{ item: QuestionItem; value: number | undefined; index: number }>;
  textValues: Array<{ item: QuestionItem; value: string }>;
}

export function AdminResultsTab({ data, onRefresh, onPatchData, onNotify }: AdminResultsTabProps) {
  const { period, members, assignments, responses } = data;
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [onlyLowRaters, setOnlyLowRaters] = useState(false);
  const [resetTarget, setResetTarget] = useState<{
    assignmentId: string;
    evaluateeName: string;
    evaluatorName: string;
    evaluatorCodeHash?: string;
  } | null>(null);
  const [resetting, setResetting] = useState(false);

  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const questionItems = useMemo(() => getPeriodQuestionItems(period), [period]);
  const scaleItems = useMemo(
    () => questionItems.filter((q) => q.type === 'scale'),
    [questionItems]
  );
  const textItems = useMemo(
    () => questionItems.filter((q) => q.type === 'text'),
    [questionItems]
  );

  const resultRows = useMemo(() => {
    const respByEvaluatee = new Map<string, AssessmentResponse[]>();
    for (const r of responses) {
      const list = respByEvaluatee.get(r.evaluateeId) ?? [];
      list.push(r);
      respByEvaluatee.set(r.evaluateeId, list);
    }

    const assignedCountByEvaluatee = new Map<string, number>();
    for (const a of assignments) {
      assignedCountByEvaluatee.set(a.evaluateeId, (assignedCountByEvaluatee.get(a.evaluateeId) ?? 0) + 1);
    }

    return members
      .map((m) => {
        const list = respByEvaluatee.get(m.id) ?? [];
        const count = list.length;
        const expected = assignedCountByEvaluatee.get(m.id) ?? 0;

        const submissionMeans = list
          .map((r) => getResponseScaleMean(r, questionItems))
          .filter((v): v is number => v !== null);
        const finalAvg =
          submissionMeans.length > 0
            ? submissionMeans.reduce((sum, v) => sum + v, 0) / submissionMeans.length
            : null;

        const itemAvgs = scaleItems.map((item) => {
          const vals = list
            .map((r) => getResponseAnswer(r, item))
            .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
          if (vals.length === 0) return null;
          return vals.reduce((sum, v) => sum + v, 0) / vals.length;
        });

        const submissions: SubmissionDetail[] = list
          .map((resp) => {
            const evaluator = memberById.get(resp.evaluatorId);
            const mean = getResponseScaleMean(resp, questionItems);
            const scaleValues = scaleItems.map((item, index) => {
              const raw = getResponseAnswer(resp, item);
              return {
                item,
                index,
                value: typeof raw === 'number' ? raw : undefined,
              };
            });
            const textValues = textItems
              .map((item) => {
                const raw = getResponseAnswer(resp, item);
                return {
                  item,
                  value: typeof raw === 'string' ? raw.trim() : '',
                };
              })
              .filter((t) => t.value.length > 0);
            // Fallback for legacy single comment if no text item matched
            if (textValues.length === 0 && resp.comment?.trim()) {
              textValues.push({
                item: { id: 'open_comment', text: period.openQuestion || 'Komentar', type: 'text', required: true },
                value: resp.comment.trim(),
              });
            }
            return {
              resp,
              evaluator,
              mean,
              scaleValues,
              textValues,
            };
          })
          .sort((a, b) =>
            (a.evaluator?.name ?? a.resp.evaluatorId).localeCompare(
              b.evaluator?.name ?? b.resp.evaluatorId,
              'id'
            )
          );

        return {
          member: m,
          count,
          expected,
          isLowRaters: count < 3,
          finalAvg,
          itemAvgs,
          submissions,
        };
      })
      .filter((r) => r.expected > 0 || r.count > 0)
      .sort((a, b) => a.member.name.localeCompare(b.member.name, 'id'));
  }, [members, assignments, responses, questionItems, scaleItems, textItems, memberById, period.openQuestion]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resultRows.filter((row) => {
      if (onlyLowRaters && !row.isLowRaters) return false;
      if (q) {
        return (
          row.member.name.toLowerCase().includes(q) ||
          row.member.department.toLowerCase().includes(q) ||
          row.member.division.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [resultRows, search, onlyLowRaters]);

  const expandedRow = useMemo(
    () => (expandedId ? resultRows.find((r) => r.member.id === expandedId) ?? null : null),
    [expandedId, resultRows]
  );

  const handleExportSummaryCsv = () => {
    const headers = [
      'Nama Dinilai',
      'Jabatan',
      'Departemen',
      'Divisi',
      'Jumlah Penilai Masuk',
      'Total Penilai Ditugaskan',
      'Catatan Penilai',
      ...scaleItems.map((item, i) => `Rata-rata Q${i + 1} (${item.text.slice(0, 40)})`),
      'Rata-rata Akhir',
      'Komentar & Jawaban Teks (Dengan Nama Penilai)',
    ];
    const rows = resultRows.map((r) => [
      r.member.name,
      r.member.role,
      r.member.department,
      r.member.division,
      r.count,
      r.expected,
      r.isLowRaters ? 'Kurang dari 3 penilai' : 'Cukup',
      ...r.itemAvgs.map((v) => (v !== null ? v.toFixed(2) : '')),
      r.finalAvg !== null ? r.finalAvg.toFixed(2) : '',
      r.submissions
        .map((sub) => {
          const evName = sub.evaluator?.name ?? sub.resp.evaluatorId;
          const texts = sub.textValues.map((tv) => tv.value).join('; ');
          return `[${evName} - ${sub.resp.relationship}] ${texts}`;
        })
        .filter((s) => s.trim().length > 0)
        .join(' | '),
    ]);
    downloadCsvFile(`ringkasan-hasil-${period.id}.csv`, headers, rows);
    onNotify('success', 'CSV ringkasan hasil penilaian berhasil diunduh.');
  };

  const handleExportDetailedCsv = () => {
    const headers = [
      'Nama Penilai',
      'Departemen Penilai',
      'Divisi Penilai',
      'Nama Dinilai',
      'Departemen Dinilai',
      'Divisi Dinilai',
      'Peran yang Dinilai',
      ...questionItems.map((q, i) => `${q.type === 'scale' ? 'Skala' : 'Teks'} ${i + 1}: ${q.text}`),
      'Rata-rata Penilaian Ini',
      'Waktu Kirim',
    ];
    const rows: Array<Array<string | number>> = [];
    for (const r of resultRows) {
      for (const sub of r.submissions) {
        const submittedDate = sub.resp.submittedAt?.toDate?.();
        rows.push([
          sub.evaluator?.name ?? sub.resp.evaluatorId,
          sub.evaluator?.department ?? '',
          sub.evaluator?.division ?? '',
          r.member.name,
          r.member.department,
          r.member.division,
          sub.resp.relationship,
          ...questionItems.map((q) => {
            const val = getResponseAnswer(sub.resp, q);
            if (val === undefined) {
              if (q.type === 'text' && q.id === 'open_comment') return sub.resp.comment ?? '';
              return '';
            }
            return val;
          }),
          sub.mean !== null ? sub.mean.toFixed(2) : '',
          submittedDate ? submittedDate.toLocaleString('id-ID') : '',
        ]);
      }
    }
    downloadCsvFile(`detail-penilaian-${period.id}.csv`, headers, rows);
    onNotify('success', 'CSV detail penilaian per penilai berhasil diunduh.');
  };

  const handleConfirmReset = async () => {
    if (!resetTarget) return;
    setResetting(true);
    try {
      const targetAssignmentId = resetTarget.assignmentId;
      const targetEvaluateeName = resetTarget.evaluateeName;
      await resetSingleResponse({
        periodId: period.id,
        assignmentId: targetAssignmentId,
        evaluatorCodeHash: resetTarget.evaluatorCodeHash,
      });
      setResetTarget(null);
      if (onPatchData) {
        onPatchData((prev) => ({
          ...prev,
          responses: prev.responses.filter((r) => r.assignmentId !== targetAssignmentId),
        }));
      } else {
        await onRefresh();
      }
      onNotify('success', `Penilaian untuk ${targetEvaluateeName} telah direset.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama anggota dinilai..."
              className="w-full sm:w-64 min-h-[40px] pl-9 pr-3 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#0F2544] focus:outline-none focus:border-[#0D9488]"
            />
          </div>

          <button
            type="button"
            onClick={() => setOnlyLowRaters((prev) => !prev)}
            className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              onlyLowRaters
                ? 'bg-[#FFFBEB] border-[#F59E0B] text-[#92400E]'
                : 'bg-white border-[#CBD5E1] text-[#334E68] hover:bg-[#F8FAFC]'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Tampilkan &lt; 3 penilai</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportSummaryCsv}
            disabled={resultRows.length === 0}
            className="min-h-[40px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F2544] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor Ringkasan CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportDetailedCsv}
            disabled={responses.length === 0}
            className="min-h-[40px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor Detail per Penilai CSV</span>
          </button>
        </div>
      </div>

      {/* Results Info Line */}
      <p className="text-xs text-[#4A607A]">
        Khusus admin: identitas penilai, nilai per butir, dan seluruh komentar ditampilkan secara lengkap
        (tidak anonim). Anggota tetap tidak dapat melihat nilai maupun komentar rekan lain.
      </p>

      {/* Results List */}
      <div className="ios-card overflow-hidden">
        {resultRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            Belum ada hasil penilaian untuk ditampilkan.
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            Tidak ada anggota yang sesuai dengan filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DCE3EC] bg-[#F8FAFC] text-xs font-semibold text-[#4A607A]">
                  <th className="py-3 px-4">Anggota Dinilai</th>
                  <th className="py-3 px-4 hidden md:table-cell">Departemen</th>
                  <th className="py-3 px-4 text-right">Nilai Masuk</th>
                  <th className="py-3 px-4 text-right">Rata-rata Akhir</th>
                  <th className="py-3 px-4 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7] text-sm">
                {filtered.map((row) => (
                  <tr key={row.member.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#0F2544]">{row.member.name}</span>
                        {row.isLowRaters && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 rounded-md">
                            <AlertTriangle className="w-3 h-3" />
                            <span>&lt; 3 penilai</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        {row.member.role || 'Anggota'}
                        <span className="md:hidden">
                          {row.member.department ? ` · ${row.member.department}` : ''}
                        </span>
                      </p>
                    </td>
                    <td className="py-3.5 px-4 hidden md:table-cell text-xs text-[#4A607A]">
                      {row.member.department || '—'}
                      {row.member.division ? ` · ${row.member.division}` : ''}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-[#0F2544] tabular-nums whitespace-nowrap">
                      {row.count} / {row.expected}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-base font-bold text-[#0D9488] tabular-nums whitespace-nowrap">
                      {formatScore(row.finalAvg)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setExpandedId(row.member.id)}
                        className="min-h-[36px] px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F4F7FA] text-xs font-semibold text-[#334E68] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Lihat Detail</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Detail Nilai Anggota */}
      <Modal
        open={Boolean(expandedRow)}
        onClose={() => setExpandedId(null)}
        title={expandedRow ? `Rincian Nilai · ${expandedRow.member.name}` : 'Rincian Nilai Anggota'}
        subtitle={
          expandedRow
            ? `${[
                expandedRow.member.role || 'Anggota',
                expandedRow.member.department,
                expandedRow.member.division,
              ]
                .filter(Boolean)
                .join(' · ')} · ${expandedRow.count}/${expandedRow.expected} penilaian masuk · Rata-rata ${formatScore(expandedRow.finalAvg)}`
            : undefined
        }
        size="4xl"
        footer={
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-[#64748B]">
              Khusus admin: identitas penilai ditampilkan lengkap.
            </span>
            <button
              type="button"
              onClick={() => setExpandedId(null)}
              className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#334E68] cursor-pointer"
            >
              Tutup
            </button>
          </div>
        }
      >
        {expandedRow && (
          expandedRow.count === 0 ? (
            <p className="text-sm text-[#64748B]">Belum ada nilai masuk untuk anggota ini.</p>
          ) : (
            <div className="space-y-6">
              {/* Per-item Averages (Scale Items) */}
              {scaleItems.length > 0 && (
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-[#0F2544] mb-3">
                    Rata-rata Tiap Butir Skala (1–5 · dari {expandedRow.count} penilaian)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {scaleItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className="bg-white border border-[#DCE3EC] rounded-xl p-3 flex items-start justify-between gap-3"
                      >
                        <p className="text-xs sm:text-sm text-[#4A607A] leading-snug">
                          <span className="font-mono font-semibold text-[#0F2544] mr-1.5">
                            Q{idx + 1}.
                          </span>
                          {item.text}
                        </p>
                        <span className="font-mono text-sm font-bold text-[#0D9488] shrink-0 tabular-nums">
                          {formatScore(expandedRow.itemAvgs[idx])}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Non-Anonymous Submissions Per Evaluator */}
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-[#0F2544] mb-3">
                  Detail Penilaian per Penilai (Terlihat Lengkap untuk Admin)
                </h4>
                <div className="space-y-3">
                  {expandedRow.submissions.map((sub) => {
                    const evName = sub.evaluator?.name ?? sub.resp.evaluatorId;
                    const evMeta = [
                      sub.evaluator?.role,
                      sub.evaluator?.department,
                      sub.evaluator?.division,
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    const submittedDate = sub.resp.submittedAt?.toDate?.();

                    return (
                      <div
                        key={sub.resp.assignmentId}
                        className="bg-white border border-[#DCE3EC] rounded-xl p-4 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-2.5 border-b border-[#EDF2F7]">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-[#E8EEF6] text-[#0F2544] flex items-center justify-center shrink-0 mt-0.5">
                              <User className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-sm font-bold text-[#0F2544]">
                                  {evName}
                                </span>
                                <span className="text-xs font-semibold text-[#0D9488]">
                                  · {sub.resp.relationship}
                                </span>
                              </div>
                              {evMeta && (
                                <p className="text-xs text-[#64748B] truncate">{evMeta}</p>
                              )}
                              {submittedDate && (
                                <p className="text-[11px] text-[#64748B] mt-0.5">
                                  Dikirim {submittedDate.toLocaleString('id-ID')}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            {sub.mean !== null && (
                              <div className="text-right">
                                <p className="text-[10px] uppercase tracking-wide text-[#64748B] font-semibold">
                                  Rata-rata
                                </p>
                                <p className="font-mono text-base font-bold text-[#0D9488] tabular-nums leading-tight">
                                  {formatScore(sub.mean)}
                                </p>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setResetTarget({
                                  assignmentId: sub.resp.assignmentId,
                                  evaluateeName: expandedRow.member.name,
                                  evaluatorName: evName,
                                  evaluatorCodeHash: sub.evaluator?.codeHash,
                                })
                              }
                              className="min-h-[36px] px-3 rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-xs font-semibold text-[#B91C1C] inline-flex items-center gap-1 cursor-pointer"
                              title="Reset penilaian ini agar penilai dapat mengirim ulang"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reset</span>
                            </button>
                          </div>
                        </div>

                        {sub.scaleValues.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {sub.scaleValues.map((sv) => (
                              <div
                                key={sv.item.id}
                                title={`Q${sv.index + 1}: ${sv.item.text}`}
                                className="px-2.5 py-1 rounded-lg bg-[#F4F7FA] border border-[#E2E8F0] text-xs inline-flex items-center gap-1.5 tabular-nums"
                              >
                                <span className="font-mono font-semibold text-[#4A607A]">
                                  Q{sv.index + 1}
                                </span>
                                <span className="font-mono font-bold text-[#0F2544]">
                                  {sv.value ?? '—'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {sub.textValues.length > 0 && (
                          <div className="space-y-2 pt-1">
                            {sub.textValues.map((tv, tidx) => (
                              <div
                                key={`${tv.item.id}-${tidx}`}
                                className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3"
                              >
                                <p className="text-xs font-semibold text-[#4A607A] flex items-center gap-1.5 mb-1">
                                  <MessageSquare className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                                  <span>{tv.item.text}</span>
                                </p>
                                <p className="text-sm text-[#0F2544] leading-relaxed whitespace-pre-wrap">
                                  {tv.value}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(resetTarget)}
        title="Reset Penilaian?"
        description={
          resetTarget
            ? `Apakah Anda yakin ingin menghapus penilaian dari "${resetTarget.evaluatorName}" untuk "${resetTarget.evaluateeName}"? Penilai tersebut nantinya dapat mengisi ulang.`
            : ''
        }
        confirmLabel="Ya, Reset Penilaian"
        danger
        loading={resetting}
        onConfirm={handleConfirmReset}
        onCancel={() => setResetTarget(null)}
      />
    </div>
  );
}
