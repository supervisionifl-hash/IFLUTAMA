import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Info,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { formatReadableError } from '../../lib/firebase';
import {
  buildDepartmentKpiStatusMatrix,
  formatStatusHadirId,
  getMemberDepartmentKey,
  getUniqueDepartments,
  KPI_DETAIL_CSV_HEADERS,
  KPI_EVALUATOR_GUIDE,
  mergeSummaryKpiInput,
  parseAndValidateKpiDetailCsv,
  parseAndValidateKpiSummaryCsv,
  type KpiDetailPreviewResult,
  type KpiSummaryPreviewResult,
} from '../../lib/kpiDetailUtils';
import {
  batchUpsertKpiDetails,
  batchUpsertKpiInputs,
  removeKpiDetailMonths,
} from '../../lib/raportService';
import { computeKpiMonthlyAverage, formatRaportScore, truncate2 } from '../../lib/raportUtils';
import { getKpiMonthsForPeriod, readKpiMonthValue } from '../../lib/termRaport';
import type { AdminMember, KpiMemberDetails, Period, RaportInput } from '../../lib/types';
import { downloadCsvFile } from '../../lib/utils';
import { Modal } from '../Modal';

interface AdminKpiImportSectionProps {
  period: Period;
  members: AdminMember[];
  inputs: Record<string, RaportInput>;
  kpiDetailsMap: Record<string, KpiMemberDetails>;
  onSaved: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function makeSlugDept(dept: string): string {
  return (
    dept
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'departemen'
  );
}

export function AdminKpiImportSection({
  period,
  members,
  inputs,
  kpiDetailsMap,
  onSaved,
  onNotify,
}: AdminKpiImportSectionProps) {
  const departments = useMemo(() => getUniqueDepartments(members), [members]);
  const periodMonths = useMemo(() => getKpiMonthsForPeriod(period.name), [period.name]);

  const [selectedDept, setSelectedDept] = useState<string>(() => departments[0] ?? '');

  useEffect(() => {
    if (departments.length === 0) {
      setSelectedDept('');
    } else if (!selectedDept || !departments.includes(selectedDept)) {
      setSelectedDept(departments[0]);
    }
  }, [departments, selectedDept]);

  const deptMembers = useMemo(
    () => members.filter((m) => getMemberDepartmentKey(m) === selectedDept),
    [members, selectedDept]
  );

  const statusMatrix = useMemo(
    () =>
      buildDepartmentKpiStatusMatrix({
        members,
        periodName: period.name,
        inputs,
        details: kpiDetailsMap,
      }),
    [members, period.name, inputs, kpiDetailsMap]
  );

  // --- Summary KPI CSV state ---
  const [summaryPreview, setSummaryPreview] = useState<KpiSummaryPreviewResult | null>(null);
  const [overwriteDetailConfirmed, setOverwriteDetailConfirmed] = useState(false);
  const [savingSummary, setSavingSummary] = useState(false);
  const [summarySaveError, setSummarySaveError] = useState<string | null>(null);

  // --- Detail KPI CSV state ---
  const [detailPreview, setDetailPreview] = useState<KpiDetailPreviewResult | null>(null);
  const [expandedDetailKey, setExpandedDetailKey] = useState<string | null>(null);
  const [messageRecipientOverrides, setMessageRecipientOverrides] = useState<Record<string, string>>({});
  const [savingDetail, setSavingDetail] = useState(false);
  const [detailSaveError, setDetailSaveError] = useState<string | null>(null);

  const defaultTemplateMonth = periodMonths[0]?.key ?? `${new Date().getFullYear()}-10`;

  // --- Download Templates per Department ---
  const handleDownloadSummaryTemplate = () => {
    if (!selectedDept || deptMembers.length === 0) return;
    downloadCsvFile(
      `template-kpi-ringkas-${makeSlugDept(selectedDept)}-${period.id}.csv`,
      ['kode', 'nama', ...periodMonths.map((m) => m.col), 'rata_rata_kpi', 'catatan_atasan'],
      deptMembers.map((m) => {
        const inp = inputs[m.id];
        const monthCells = periodMonths.map((mo) => {
          const mv = readKpiMonthValue(inp?.kpiMonthly, mo);
          return mv !== null ? truncate2(mv).toFixed(2) : '';
        });
        const avgRes = computeKpiMonthlyAverage(inp?.kpiMonthly);
        const avgVal = avgRes.average !== null ? avgRes.average : inp?.kpiScore ?? null;
        const avgCell = avgVal !== null ? truncate2(avgVal).toFixed(2) : '';
        return [m.code, m.name, ...monthCells, avgCell, inp?.kpiNote ?? ''];
      })
    );
    onNotify(
      'success',
      `Template KPI ringkas departemen "${selectedDept}" (${deptMembers.length} anggota) berhasil diunduh.`
    );
  };

  const handleDownloadDetailTemplate = () => {
    if (!selectedDept || deptMembers.length === 0) return;
    const starterRows: (string | number | boolean)[][] = [];
    for (const m of deptMembers) {
      starterRows.push(
        [
          m.name,
          defaultTemplateMonth,
          'Indikator Kinerja Utama (KPI)',
          '50%',
          'rincian',
          'Contoh KPI 1',
          'Isi langkah aksi di sini',
          '',
          'Target 100%',
          '90%',
          '9',
          '',
        ],
        [
          m.name,
          defaultTemplateMonth,
          'Indikator Kinerja Utama (KPI)',
          '50%',
          'total',
          'Total KPI',
          '',
          '',
          '',
          '',
          '9,0',
          '',
        ],
        [
          m.name,
          defaultTemplateMonth,
          'Kompetensi',
          '30%',
          'rincian',
          'Komunikasi',
          'Menyampaikan laporan tepat waktu',
          '100%',
          '5',
          '4',
          '4',
          '',
        ],
        [
          m.name,
          defaultTemplateMonth,
          'Kompetensi',
          '30%',
          'total',
          'Total Kompetensi',
          '',
          '',
          '',
          '',
          '8,0',
          '',
        ],
        [
          m.name,
          defaultTemplateMonth,
          'Kehadiran Departemen/Divisi',
          '20%',
          'rincian',
          'Rapat Departemen 1',
          '',
          '',
          '',
          '',
          '',
          'Hadir',
        ],
        [
          m.name,
          defaultTemplateMonth,
          'Kehadiran Departemen/Divisi',
          '20%',
          'total',
          'Total Kehadiran Departemen/Divisi',
          '',
          '',
          '',
          '',
          '10',
          '',
        ],
        [
          m.name,
          defaultTemplateMonth,
          'Nilai Akhir KPI',
          '',
          'total',
          'Nilai Akhir KPI',
          '',
          '',
          '',
          '',
          '8,9',
          '',
        ],
        [
          m.name,
          defaultTemplateMonth,
          'Pesan',
          '',
          'pesan',
          'Atasan ke Bawahan',
          'Contoh pesan dari atasan untuk pemilik lembar.',
          '',
          '',
          '',
          '',
          '',
        ],
        [
          m.name,
          defaultTemplateMonth,
          'Pesan',
          '',
          'pesan',
          'Bawahan ke Atasan',
          'Contoh pesan dari pemilik lembar untuk atasan.',
          '',
          '',
          '',
          '',
          '',
        ]
      );
    }
    downloadCsvFile(
      `template-kpi-rincian-${makeSlugDept(selectedDept)}-${period.id}.csv`,
      [...KPI_DETAIL_CSV_HEADERS],
      starterRows
    );
    onNotify(
      'success',
      `Template rincian KPI departemen "${selectedDept}" (${deptMembers.length} anggota) berhasil diunduh.`
    );
  };

  // --- File handlers ---
  const handleSummaryFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedDept) return;
    const reader = new FileReader();
    reader.onload = () => {
      setSummarySaveError(null);
      setOverwriteDetailConfirmed(false);
      setSummaryPreview(
        parseAndValidateKpiSummaryCsv({
          rawText: String(reader.result ?? ''),
          allMembers: members,
          selectedDepartment: selectedDept,
          periodName: period.name,
          existingInputs: inputs,
          existingDetails: kpiDetailsMap,
        })
      );
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleDetailFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedDept) return;
    const reader = new FileReader();
    reader.onload = () => {
      setDetailSaveError(null);
      setExpandedDetailKey(null);
      setMessageRecipientOverrides({});
      setDetailPreview(
        parseAndValidateKpiDetailCsv({
          rawText: String(reader.result ?? ''),
          allMembers: members,
          selectedDepartment: selectedDept,
          existingInputs: inputs,
          existingDetails: kpiDetailsMap,
        })
      );
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const memberById = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members]
  );

  const pendingNeedingChoice = useMemo(
    () => (detailPreview?.pendingMessages ?? []).filter((pm) => pm.status !== 'auto'),
    [detailPreview]
  );

  const unresolvedMessageCount = useMemo(
    () =>
      pendingNeedingChoice.filter((pm) => !(messageRecipientOverrides[pm.msgId] ?? '').trim()).length,
    [pendingNeedingChoice, messageRecipientOverrides]
  );

  const effectiveMessageSummary = useMemo(() => {
    if (!detailPreview) return [];
    const counts = new Map<string, { memberId: string; memberName: string; count: number }>();
    for (const pm of detailPreview.pendingMessages) {
      const chosenId =
        pm.status === 'auto'
          ? pm.autoRecipientId
          : (messageRecipientOverrides[pm.msgId] ?? '').trim();
      const key = chosenId || '__pending__';
      const label = chosenId ? (memberById.get(chosenId)?.name ?? chosenId) : 'Perlu dipilih admin';
      const cur = counts.get(key) ?? { memberId: chosenId, memberName: label, count: 0 };
      cur.count += 1;
      counts.set(key, cur);
    }
    return Array.from(counts.values()).sort((a, b) => {
      if (!a.memberId && b.memberId) return -1;
      if (a.memberId && !b.memberId) return 1;
      return a.memberName.localeCompare(b.memberName, 'id');
    });
  }, [detailPreview, memberById, messageRecipientOverrides]);

  // --- Save handlers ---
  const handleSaveSummaryCsv = async () => {
    if (!summaryPreview) return;
    const validRows = summaryPreview.rows.filter(
      (r) => r.errors.length === 0 && r.matchedMemberId
    );
    if (validRows.length === 0) {
      setSummarySaveError('Tidak ada baris valid untuk disimpan.');
      return;
    }

    setSummarySaveError(null);
    setSavingSummary(true);
    try {
      const updates: Array<{
        memberId: string;
        kpiScore: number | null;
        kpiMonthly: Record<string, number | null>;
        kpiDetailMonths: string[];
        kpiNote: string;
      }> = [];
      const detailRemovals: Array<{ memberId: string; monthKeys: string[] }> = [];

      for (const row of validRows) {
        const memberId = row.matchedMemberId!;
        const prev = inputs[memberId];
        const existingDetailMonths = Array.from(
          new Set([
            ...(prev?.kpiDetailMonths ?? []),
            ...Object.keys(kpiDetailsMap[memberId]?.months ?? {}),
          ])
        );

        const merged = mergeSummaryKpiInput({
          row,
          prev,
          overwriteDetailMonths: overwriteDetailConfirmed,
          existingDetailMonths,
        });

        // Skip if row truly had nothing to update (all blank / all protected)
        const prevMonthlyJson = JSON.stringify(prev?.kpiMonthly ?? {});
        const nextMonthlyJson = JSON.stringify(merged.kpiMonthly);
        const noteChanged = (prev?.kpiNote ?? '') !== merged.kpiNote;
        const scoreChanged = (prev?.kpiScore ?? null) !== merged.kpiScore;
        const detailListChanged =
          JSON.stringify(prev?.kpiDetailMonths ?? []) !== JSON.stringify(merged.kpiDetailMonths);

        if (prevMonthlyJson === nextMonthlyJson && !noteChanged && !scoreChanged && !detailListChanged) {
          continue;
        }

        updates.push({
          memberId,
          kpiScore: merged.kpiScore,
          kpiMonthly: merged.kpiMonthly,
          kpiDetailMonths: merged.kpiDetailMonths,
          kpiNote: merged.kpiNote,
        });

        if (merged.overwrittenDetailMonths.length > 0) {
          detailRemovals.push({
            memberId,
            monthKeys: merged.overwrittenDetailMonths,
          });
        }
      }

      if (updates.length === 0) {
        setSummarySaveError(
          'Tidak ada perubahan baru untuk disimpan (semua sel kosong atau bulan sudah dilindungi rincian KPI).'
        );
        return;
      }

      if (detailRemovals.length > 0) {
        await removeKpiDetailMonths({
          periodId: period.id,
          removals: detailRemovals,
          existingDetails: kpiDetailsMap,
        });
      }
      await batchUpsertKpiInputs(period.id, updates, inputs);
      await onSaved();
      setSummaryPreview(null);
      setOverwriteDetailConfirmed(false);
      onNotify(
        'success',
        `${updates.length} data KPI ringkas departemen "${summaryPreview.department}" berhasil disimpan.`
      );
    } catch (err) {
      const msg = formatReadableError(err);
      setSummarySaveError(msg);
      onNotify('error', msg);
    } finally {
      setSavingSummary(false);
    }
  };

  const handleSaveDetailCsv = async () => {
    if (!detailPreview) return;
    if (detailPreview.entries.length === 0) {
      setDetailSaveError('Tidak ada grup rincian KPI valid untuk disimpan.');
      return;
    }
    if (unresolvedMessageCount > 0) {
      setDetailSaveError(
        `Masih ada ${unresolvedMessageCount} pesan "Bawahan ke Atasan" yang penerimanya belum dipilih.`
      );
      return;
    }

    setDetailSaveError(null);
    setSavingDetail(true);
    try {
      await batchUpsertKpiDetails({
        periodId: period.id,
        entries: detailPreview.entries.map((entry) => {
          const nextMessages = entry.detail.messages?.map((msg) => {
            const overrideId = (messageRecipientOverrides[msg.id] ?? '').trim();
            return overrideId ? { ...msg, recipientMemberId: overrideId } : msg;
          });
          return {
            memberId: entry.memberId,
            monthKey: entry.monthKey,
            detail: nextMessages ? { ...entry.detail, messages: nextMessages } : entry.detail,
          };
        }),
        existingInputs: inputs,
        existingDetails: kpiDetailsMap,
      });
      await onSaved();
      const count = detailPreview.entries.length;
      const dept = detailPreview.department;
      setDetailPreview(null);
      setExpandedDetailKey(null);
      setMessageRecipientOverrides({});
      onNotify(
        'success',
        `${count} rincian KPI bulanan departemen "${dept}" berhasil disimpan.`
      );
    } catch (err) {
      const msg = formatReadableError(err);
      setDetailSaveError(msg);
      onNotify('error', msg);
    } finally {
      setSavingDetail(false);
    }
  };

  const summaryValidCount =
    summaryPreview?.rows.filter((r) => r.errors.length === 0 && r.matchedMemberId).length ?? 0;

  return (
    <div className="space-y-5">
      {/* 1. Penilai KPI Info (Point 8) */}
      <section className="ios-card p-5 sm:p-6 space-y-3">
        <div className="flex items-start gap-2.5">
          <Info className="w-5 h-5 text-[#0D9488] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-[#0F2544]">
              Ketentuan Penilai KPI
            </h3>
            <p className="mt-0.5 text-xs sm:text-sm text-[#4A607A]">
              Pastikan CSV KPI yang diunggah sesuai dengan alur penilaian berikut:
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {KPI_EVALUATOR_GUIDE.map((item) => (
            <div
              key={item.role}
              className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] px-3.5 py-2.5"
            >
              <p className="text-xs font-bold text-[#0F2544]">{item.role}</p>
              <p className="mt-0.5 text-xs text-[#4A607A]">
                Dinilai oleh <strong className="text-[#0F2544]">{item.evaluator}</strong>
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Pilih Departemen (Point 1) */}
      <section className="ios-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1 flex-1 min-w-0">
            <label
              htmlFor="kpi-dept-select"
              className="text-sm sm:text-base font-bold text-[#0F2544] flex items-center gap-2"
            >
              <Building2 className="w-4 h-4 text-[#0D9488]" />
              <span>Pilih Departemen untuk Impor KPI</span>
            </label>
            <p className="text-xs text-[#4A607A]">
              Impor hanya mengubah anggota di departemen yang dipilih. Data departemen lain tidak
              akan diubah atau dihapus.
            </p>
          </div>
          <div className="w-full sm:w-72 shrink-0">
            <select
              id="kpi-dept-select"
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              disabled={departments.length === 0}
              className="ios-input min-h-[42px] text-sm font-semibold"
            >
              {departments.length === 0 ? (
                <option value="">Belum ada anggota</option>
              ) : (
                departments.map((dept) => {
                  const cnt = members.filter((m) => getMemberDepartmentKey(m) === dept).length;
                  return (
                    <option key={dept} value={dept}>
                      {dept} ({cnt} anggota)
                    </option>
                  );
                })
              )}
            </select>
          </div>
        </div>

        {/* Two Import Modes side by side */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          {/* A. Impor KPI Ringkas */}
          <div className="rounded-2xl border border-[#DCE3EC] bg-[#F8FAFC] p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#0F2544]" />
                <h4 className="text-sm font-bold text-[#0F2544]">
                  A. Impor KPI Ringkas (CSV)
                </h4>
              </div>
              <p className="text-xs text-[#4A607A] leading-relaxed">
                Kolom:{' '}
                <span className="font-mono">
                  kode (opsional), nama, {periodMonths.map((m) => m.col).join(', ')}, catatan_atasan
                </span>
                . Sel bulan atau catatan yang kosong tidak menghapus data tersimpan. Bulan yang
                sudah memiliki rincian KPI tidak ditimpa tanpa konfirmasi.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!selectedDept || deptMembers.length === 0}
                onClick={handleDownloadSummaryTemplate}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>Unduh Templat Ringkas</span>
              </button>
              <label
                className={`min-h-[40px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs font-semibold inline-flex items-center gap-1.5 ${
                  !selectedDept || deptMembers.length === 0
                    ? 'opacity-50 pointer-events-none'
                    : 'cursor-pointer'
                }`}
              >
                <Upload className="w-4 h-4" />
                <span>Pilih CSV Ringkas</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={handleSummaryFile}
                  disabled={!selectedDept || deptMembers.length === 0}
                />
              </label>
            </div>
          </div>

          {/* B. Impor Rincian KPI */}
          <div className="rounded-2xl border border-[#0D9488]/30 bg-[#ECFDF9]/60 p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0D9488]" />
                <h4 className="text-sm font-bold text-[#0F2544]">
                  B. Impor Rincian KPI (CSV)
                </h4>
              </div>
              <p className="text-xs text-[#4A607A] leading-relaxed">
                Kolom:{' '}
                <span className="font-mono">{KPI_DETAIL_CSV_HEADERS.join(', ')}</span>. Format
                bulan <span className="font-mono">YYYY-MM</span>. Nilai KPI bulanan ={' '}
                <strong>Nilai Akhir KPI × 10</strong> (0 dihitung 0, kosong tidak dihitung). Menerima
                istilah Indonesia maupun Inggris (contoh: <em>Hadir/Present</em>,{' '}
                <em>Izin/Excused</em>, <em>Tidak Hadir/Absent</em>). Baris{' '}
                <span className="font-mono">komponen=Pesan, tipe=pesan</span> menyimpan pesan{' '}
                <em>Atasan ke Bawahan</em> atau <em>Bawahan ke Atasan</em> tanpa ikut dihitung.
                Impor ulang hanya mengganti anggota dan bulan yang sama (termasuk pesannya).{' '}
                <strong>Kehadiran Departemen/Divisi</strong> terpisah dari komponen Kehadiran
                &amp; Keaktifan program/projek/event bersama.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!selectedDept || deptMembers.length === 0}
                onClick={handleDownloadDetailTemplate}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#0D9488]/40 bg-white hover:bg-[#ECFDF9] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>Unduh Templat Rincian</span>
              </button>
              <label
                className={`min-h-[40px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1.5 ${
                  !selectedDept || deptMembers.length === 0
                    ? 'opacity-50 pointer-events-none'
                    : 'cursor-pointer'
                }`}
              >
                <Upload className="w-4 h-4" />
                <span>Pilih CSV Rincian</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={handleDetailFile}
                  disabled={!selectedDept || deptMembers.length === 0}
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Status Impor Tiap Departemen per Bulan (Point 1) */}
      <section className="ios-card p-5 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#0F2544] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0D9488]" />
              <span>Status Impor KPI per Departemen &amp; Bulan</span>
            </h3>
            <p className="text-xs text-[#4A607A]">
              Klik baris departemen untuk memilihnya. Label <strong>R</strong> = punya rincian
              KPI, <strong>S</strong> = hanya ringkas.
            </p>
          </div>
        </div>

        {statusMatrix.length === 0 ? (
          <p className="text-xs text-[#4A607A] py-4 text-center">Belum ada data anggota.</p>
        ) : (
          <div className="overflow-x-auto border border-[#DCE3EC] rounded-xl bg-white">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#F8FAFC] border-b border-[#DCE3EC]">
                <tr>
                  <th className="py-2.5 px-3 font-semibold text-[#334E68]">Departemen</th>
                  <th className="py-2.5 px-3 font-semibold text-[#334E68] text-center">Anggota</th>
                  {periodMonths.map((pm) => (
                    <th key={pm.key} className="py-2.5 px-3 font-semibold text-[#334E68] text-center whitespace-nowrap">
                      {pm.short}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                {statusMatrix.map((row) => {
                  const isSelected = row.department === selectedDept;
                  return (
                    <tr
                      key={row.department}
                      onClick={() => setSelectedDept(row.department)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#ECFDF9]' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-semibold text-[#0F2544] whitespace-nowrap">
                        {row.department}
                        {isSelected && (
                          <span className="ml-2 text-xs font-semibold text-[#0D9488]">(dipilih)</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums text-[#334E68]">
                        {row.totalMembers}
                      </td>
                      {row.cells.map((cell) => {
                        const complete =
                          cell.totalMembers > 0 && cell.filledCount === cell.totalMembers;
                        const partial = cell.filledCount > 0 && !complete;
                        return (
                          <td key={cell.monthKey} className="py-2 px-3 text-center whitespace-nowrap">
                            <div
                              className={`inline-flex flex-col items-center px-2 py-1 rounded-lg border text-xs tabular-nums ${
                                complete
                                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                                  : partial
                                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                              }`}
                            >
                              <span className="font-bold">
                                {cell.filledCount}/{cell.totalMembers}
                              </span>
                              {(cell.detailCount > 0 || cell.summaryOnlyCount > 0) && (
                                <span className="text-xs font-medium">
                                  {cell.detailCount > 0 ? `${cell.detailCount}R` : ''}
                                  {cell.detailCount > 0 && cell.summaryOnlyCount > 0 ? ' · ' : ''}
                                  {cell.summaryOnlyCount > 0 ? `${cell.summaryOnlyCount}S` : ''}
                                </span>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* === MODAL PRATINJAU IMPOR KPI RINGKAS === */}
      <Modal
        open={Boolean(summaryPreview)}
        onClose={() => {
          if (!savingSummary) {
            setSummaryPreview(null);
            setSummarySaveError(null);
          }
        }}
        title={`Pratinjau Impor KPI Ringkas — ${summaryPreview?.department ?? ''}`}
        subtitle={
          summaryPreview && !summaryPreview.headerError
            ? `${summaryPreview.matchedCount} anggota cocok · ${summaryPreview.missingMembers.length} belum di CSV · ${summaryPreview.errorCount} error`
            : 'Periksa validasi berkas sebelum menyimpan.'
        }
        size="4xl"
        busy={savingSummary}
        footer={
          summaryPreview && !summaryPreview.headerError ? (
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                <span className="text-[#0F766E]">{summaryValidCount} baris valid</span>
                {summaryPreview.errorCount > 0 && (
                  <span className="text-[#B91C1C]">{summaryPreview.errorCount} error</span>
                )}
                {summaryPreview.detailConflicts.length > 0 && (
                  <span className="text-[#B45309]">
                    {summaryPreview.detailConflicts.length} bentrok rincian
                  </span>
                )}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingSummary}
                  onClick={() => setSummaryPreview(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#334E68] cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={savingSummary || summaryValidCount === 0}
                  onClick={handleSaveSummaryCsv}
                  className="min-h-[40px] px-5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingSummary ? 'Menyimpan...' : 'Simpan Data Valid'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSummaryPreview(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm font-medium text-[#334E68] cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )
        }
      >
        {summaryPreview && (
          <div className="space-y-4">
            {summarySaveError && (
              <div
                className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs sm:text-sm text-[#991B1B] flex items-start gap-2"
                role="alert"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Gagal menyimpan: {summarySaveError}</span>
              </div>
            )}

            {summaryPreview.headerError ? (
              <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{summaryPreview.headerError}</span>
              </div>
            ) : (
              <>
                {/* Ringkasan Pratinjau */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3">
                    <p className="text-xs text-[#4A607A]">Anggota Cocok</p>
                    <p className="text-lg font-bold text-[#0F2544] tabular-nums">
                      {summaryPreview.matchedCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3">
                    <p className="text-xs text-[#4A607A]">Belum di CSV</p>
                    <p className="text-lg font-bold text-[#0F2544] tabular-nums">
                      {summaryPreview.missingMembers.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3">
                    <p className="text-xs text-[#4A607A]">Bulan Diperbarui</p>
                    <p className="text-xs font-bold text-[#0F2544] mt-1">
                      {summaryPreview.updatedMonths.length > 0
                        ? summaryPreview.updatedMonths.map((m) => m.short).join(', ')
                        : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3">
                    <p className="text-xs text-[#4A607A]">Error Validasi</p>
                    <p
                      className={`text-lg font-bold tabular-nums ${
                        summaryPreview.errorCount > 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'
                      }`}
                    >
                      {summaryPreview.errorCount}
                    </p>
                  </div>
                </div>

                {/* Daftar anggota departemen yang belum ada di CSV */}
                {summaryPreview.missingMembers.length > 0 && (
                  <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] space-y-1">
                    <p className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        Anggota {summaryPreview.department} belum ada di CSV (
                        {summaryPreview.missingMembers.length}):
                      </span>
                    </p>
                    <p>{summaryPreview.missingMembers.map((m) => m.name).join(', ')}</p>
                  </div>
                )}

                {/* Konfirmasi bentrok rincian KPI */}
                {summaryPreview.detailConflicts.length > 0 && (
                  <div className="rounded-xl border border-[#F59E0B]/40 bg-[#FFFBEB] p-3.5 space-y-2 text-xs text-[#78350F]">
                    <p className="font-bold">
                      {summaryPreview.detailConflicts.length} nilai bulan bentrok dengan rincian
                      KPI yang sudah tersimpan:
                    </p>
                    <p>
                      {summaryPreview.detailConflicts
                        .slice(0, 8)
                        .map(
                          (c) =>
                            `${c.memberName} (${c.monthShort}: rincian ${formatRaportScore(c.detailScore)} vs CSV ${formatRaportScore(c.csvScore)})`
                        )
                        .join(' · ')}
                      {summaryPreview.detailConflicts.length > 8
                        ? ` · +${summaryPreview.detailConflicts.length - 8} lainnya`
                        : ''}
                    </p>
                    <label className="flex items-start gap-2 pt-1 cursor-pointer font-semibold text-[#0F2544]">
                      <input
                        type="checkbox"
                        checked={overwriteDetailConfirmed}
                        onChange={(e) => setOverwriteDetailConfirmed(e.target.checked)}
                        className="mt-0.5 rounded border-[#94A3B8]"
                      />
                      <span>
                        Ya, timpa bulan yang sudah memiliki rincian KPI (rincian bulan tersebut
                        akan dihapus agar selaras dengan nilai ringkas baru).
                      </span>
                    </label>
                  </div>
                )}

                {/* Daftar Semua Error */}
                {summaryPreview.allErrors.length > 0 && (
                  <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 space-y-1.5 text-xs text-[#991B1B]">
                    <p className="font-bold">
                      Semua Error ({summaryPreview.allErrors.length} baris — tidak akan disimpan):
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5 max-h-40 overflow-y-auto">
                      {summaryPreview.allErrors.map((e) => (
                        <li key={`${e.rowIndex}-${e.label}`}>
                          <strong>
                            Baris {e.rowIndex} ({e.label}):
                          </strong>{' '}
                          {e.messages.join(' ')}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Perubahan Nilai (lama -> baru) */}
                {summaryPreview.changes.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold text-[#0F2544]">
                      Nilai yang Berubah / Ditambahkan ({summaryPreview.changes.length} sel)
                    </h4>
                    <div className="overflow-x-auto border border-[#DCE3EC] rounded-xl bg-white max-h-56 overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-[#F8FAFC] border-b border-[#DCE3EC] sticky top-0">
                          <tr>
                            <th className="py-2 px-3 font-semibold text-[#334E68]">Anggota</th>
                            <th className="py-2 px-3 font-semibold text-[#334E68]">Bulan</th>
                            <th className="py-2 px-3 font-semibold text-[#334E68] text-right">
                              Sebelumnya
                            </th>
                            <th className="py-2 px-3 font-semibold text-[#334E68] text-right">
                              Baru
                            </th>
                            <th className="py-2 px-3 font-semibold text-[#334E68]">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EDF2F7]">
                          {summaryPreview.changes.map((ch) => (
                            <tr key={`${ch.memberId}-${ch.monthKey}`}>
                              <td className="py-2 px-3 font-medium text-[#0F2544]">
                                {ch.memberName}
                              </td>
                              <td className="py-2 px-3 text-[#4A607A] whitespace-nowrap">
                                {ch.monthShort}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-[#64748B]">
                                {ch.oldValue !== null ? formatRaportScore(ch.oldValue) : '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#0F2544]">
                                {formatRaportScore(ch.newValue)}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                {ch.kind === 'conflict_detail' ? (
                                  <span className="font-semibold text-[#B45309]">
                                    {overwriteDetailConfirmed
                                      ? 'Timpa rincian'
                                      : 'Dilindungi (rincian)'}
                                  </span>
                                ) : ch.kind === 'new' ? (
                                  <span className="font-semibold text-[#0F766E]">Baru</span>
                                ) : ch.kind === 'changed' ? (
                                  <span className="font-semibold text-[#2563EB]">Berubah</span>
                                ) : (
                                  <span className="text-[#64748B]">Tetap</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Tabel baris CSV */}
                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold text-[#0F2544]">
                    Daftar Baris CSV ({summaryPreview.rows.length})
                  </h4>
                  <div className="overflow-x-auto border border-[#DCE3EC] rounded-xl bg-white max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#F8FAFC] border-b border-[#DCE3EC] sticky top-0">
                        <tr>
                          <th className="py-2 px-3 font-semibold text-[#334E68]">Baris</th>
                          <th className="py-2 px-3 font-semibold text-[#334E68]">Kode</th>
                          <th className="py-2 px-3 font-semibold text-[#334E68]">Nama</th>
                          <th className="py-2 px-3 font-semibold text-[#334E68]">Bulan Terisi</th>
                          <th className="py-2 px-3 font-semibold text-[#334E68] text-right">
                            Catatan
                          </th>
                          <th className="py-2 px-3 font-semibold text-[#334E68]">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {summaryPreview.rows.map((r) => (
                          <tr
                            key={r.rowIndex}
                            className={r.errors.length > 0 ? 'bg-[#FEF2F2]/60' : ''}
                          >
                            <td className="py-2 px-3 font-mono">{r.rowIndex}</td>
                            <td className="py-2 px-3 font-mono">{r.kode || '—'}</td>
                            <td className="py-2 px-3 font-medium text-[#0F2544]">
                              {r.nama || '—'}
                            </td>
                            <td className="py-2 px-3 text-[#334E68]">
                              {r.filledMonthLabels && r.filledMonthLabels.length > 0
                                ? r.filledMonthLabels.join(', ')
                                : r.directScore !== null && r.directScore !== undefined
                                  ? `Langsung (${formatRaportScore(r.directScore)})`
                                  : 'Kosong'}
                            </td>
                            <td className="py-2 px-3 text-right text-[#4A607A]">
                              {r.catatan_atasan.trim() ? 'Diperbarui' : 'Tetap'}
                            </td>
                            <td className="py-2 px-3">
                              {r.errors.length > 0 ? (
                                <span className="text-[#B91C1C] font-medium">
                                  {r.errors.join(' ')}
                                </span>
                              ) : r.warnings.length > 0 ? (
                                <span className="text-[#B45309]">{r.warnings.join(' ')}</span>
                              ) : (
                                <span className="text-[#0F766E] font-medium">Siap</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* === MODAL PRATINJAU IMPOR RINCIAN KPI === */}
      <Modal
        open={Boolean(detailPreview)}
        onClose={() => {
          if (!savingDetail) {
            setDetailPreview(null);
            setDetailSaveError(null);
          }
        }}
        title={`Pratinjau Impor Rincian KPI — ${detailPreview?.department ?? ''}`}
        subtitle={
          detailPreview && !detailPreview.headerError
            ? `${detailPreview.entries.length} grup anggota×bulan (${detailPreview.totalRows} baris) · ${detailPreview.errorCount} error`
            : 'Periksa validasi berkas rincian KPI sebelum menyimpan.'
        }
        size="4xl"
        busy={savingDetail}
        footer={
          detailPreview && !detailPreview.headerError ? (
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                <span className="text-[#0F766E]">
                  {detailPreview.entries.length} grup siap disimpan
                </span>
                {detailPreview.errorCount > 0 && (
                  <span className="text-[#B91C1C]">{detailPreview.errorCount} error</span>
                )}
                {detailPreview.warningCount > 0 && (
                  <span className="text-[#B45309]">{detailPreview.warningCount} peringatan</span>
                )}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingDetail}
                  onClick={() => setDetailPreview(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#334E68] cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={
                    savingDetail ||
                    detailPreview.entries.length === 0 ||
                    unresolvedMessageCount > 0
                  }
                  onClick={handleSaveDetailCsv}
                  className="min-h-[40px] px-5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingDetail
                    ? 'Menyimpan...'
                    : unresolvedMessageCount > 0
                      ? `Pilih ${unresolvedMessageCount} Penerima Pesan`
                      : 'Simpan Rincian Valid'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setDetailPreview(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm font-medium text-[#334E68] cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )
        }
      >
        {detailPreview && (
          <div className="space-y-4">
            {detailSaveError && (
              <div
                className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs sm:text-sm text-[#991B1B] flex items-start gap-2"
                role="alert"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Gagal menyimpan: {detailSaveError}</span>
              </div>
            )}

            {detailPreview.headerError ? (
              <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{detailPreview.headerError}</span>
              </div>
            ) : (
              <>
                {/* Summary KPI cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3">
                    <p className="text-xs text-[#4A607A]">Anggota Cocok</p>
                    <p className="text-lg font-bold text-[#0F2544] tabular-nums">
                      {detailPreview.matchedCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3">
                    <p className="text-xs text-[#4A607A]">Belum di CSV</p>
                    <p className="text-lg font-bold text-[#0F2544] tabular-nums">
                      {detailPreview.missingMembers.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3">
                    <p className="text-xs text-[#4A607A]">Bulan Diperbarui</p>
                    <p className="text-xs font-bold text-[#0F2544] mt-1">
                      {detailPreview.updatedMonths.length > 0
                        ? detailPreview.updatedMonths.map((m) => m.short).join(', ')
                        : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3">
                    <p className="text-xs text-[#4A607A]">Error Validasi</p>
                    <p
                      className={`text-lg font-bold tabular-nums ${
                        detailPreview.errorCount > 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'
                      }`}
                    >
                      {detailPreview.errorCount}
                    </p>
                  </div>
                </div>

                {detailPreview.missingMembers.length > 0 && (
                  <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] space-y-1">
                    <p className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        Anggota {detailPreview.department} belum ada di CSV (
                        {detailPreview.missingMembers.length}):
                      </span>
                    </p>
                    <p>{detailPreview.missingMembers.map((m) => m.name).join(', ')}</p>
                  </div>
                )}

                {detailPreview.warnings.length > 0 && (
                  <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] space-y-1">
                    <p className="font-bold">Peringatan ({detailPreview.warnings.length}):</p>
                    <ul className="list-disc pl-4 space-y-0.5 max-h-32 overflow-y-auto">
                      {detailPreview.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {detailPreview.allErrors.length > 0 && (
                  <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B] space-y-1.5">
                    <p className="font-bold">
                      Semua Error ({detailPreview.allErrors.length} baris):
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5 max-h-40 overflow-y-auto">
                      {detailPreview.allErrors.map((e) => (
                        <li key={`${e.rowIndex}-${e.label}`}>
                          <strong>
                            Baris {e.rowIndex} ({e.label}):
                          </strong>{' '}
                          {e.messages.join(' ')}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {detailPreview.totalMessages > 0 && (
                  <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-[#0F2544]">
                        Ringkasan Pesan dari Lembar KPI ({detailPreview.totalMessages} pesan)
                      </p>
                      {unresolvedMessageCount > 0 && (
                        <span className="font-semibold text-[#B45309]">
                          {unresolvedMessageCount} pesan perlu dipilih penerimanya
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {effectiveMessageSummary.map((item) => (
                        <span
                          key={item.memberId || '__pending__'}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                            item.memberId
                              ? 'bg-white border-[#DCE3EC] text-[#0F2544]'
                              : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                          }`}
                        >
                          <span>{item.memberName}</span>
                          <strong className="tabular-nums">{item.count} pesan</strong>
                        </span>
                      ))}
                    </div>

                    {pendingNeedingChoice.length > 0 && (
                      <div className="pt-2 border-t border-[#DCE3EC] space-y-2">
                        <p className="font-semibold text-[#92400E]">
                          Tentukan penerima untuk pesan &ldquo;Bawahan ke Atasan&rdquo; yang
                          belum pasti:
                        </p>
                        <div className="space-y-2 max-h-56 overflow-y-auto">
                          {pendingNeedingChoice.map((pm) => {
                            const selectedId = messageRecipientOverrides[pm.msgId] ?? '';
                            const candidateList =
                              pm.candidates.length > 0 ? pm.candidates : members.filter((m) => m.id !== pm.sheetOwnerId);
                            return (
                              <div
                                key={pm.msgId}
                                className="rounded-lg border border-[#FDE68A] bg-white p-2.5 space-y-1.5"
                              >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[#0F2544]">
                                      Pemilik lembar: {pm.sheetOwnerName} ({pm.monthShort})
                                    </p>
                                    <p className="text-xs text-[#4A607A]">
                                      {pm.status === 'ambiguous'
                                        ? `Ditemukan ${pm.candidates.length} kandidat atasan. Pilih penerima:`
                                        : 'Atasan otomatis tidak ditemukan di struktur organisasi. Pilih penerima:'}
                                    </p>
                                  </div>
                                  <select
                                    value={selectedId}
                                    onChange={(e) =>
                                      setMessageRecipientOverrides((prev) => ({
                                        ...prev,
                                        [pm.msgId]: e.target.value,
                                      }))
                                    }
                                    className="ios-input min-h-[38px] text-xs w-full sm:w-64 shrink-0"
                                  >
                                    <option value="">-- Pilih penerima --</option>
                                    {candidateList.map((cand) => (
                                      <option key={cand.id} value={cand.id}>
                                        {cand.name}
                                        {cand.role ? ` (${cand.role})` : ''}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <p className="text-xs text-[#334E68] bg-[#F8FAFC] rounded px-2 py-1.5 whitespace-pre-line line-clamp-3">
                                  {pm.text}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Member x Month grouped table */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#0F2544]">
                    Ringkasan Rincian per Anggota &amp; Bulan (klik baris untuk lihat isi)
                  </p>
                  <div className="border border-[#DCE3EC] rounded-xl bg-white divide-y divide-[#EDF2F7] max-h-80 overflow-y-auto">
                    {detailPreview.entries.length === 0 ? (
                      <p className="p-4 text-xs text-[#4A607A] text-center">
                        Tidak ada grup valid untuk disimpan.
                      </p>
                    ) : (
                      detailPreview.entries.map((entry) => {
                        const key = `${entry.memberId}__${entry.monthKey}`;
                        const isOpen = expandedDetailKey === key;
                        return (
                          <div key={key}>
                            <button
                              type="button"
                              onClick={() => setExpandedDetailKey(isOpen ? null : key)}
                              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] cursor-pointer"
                            >
                              <div className="min-w-0">
                                <p className="text-xs sm:text-sm font-semibold text-[#0F2544] flex flex-wrap items-center gap-2">
                                  <span>{entry.memberName}</span>
                                  <span className="text-xs font-normal text-[#4A607A]">
                                    {entry.monthShort}
                                  </span>
                                  {entry.isReplace ? (
                                    <span className="text-xs font-semibold text-[#2563EB]">
                                      Ganti rincian bulan ini
                                    </span>
                                  ) : (
                                    <span className="text-xs font-semibold text-[#0F766E]">
                                      Baru
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-[#4A607A] mt-0.5">
                                  KPI: {entry.detail.kpi.rows.length} baris · Kompetensi:{' '}
                                  {entry.detail.competences.rows.length} baris · Kehadiran
                                  Dept/Divisi: {entry.detail.attendance.rows.length} baris
                                  {entry.messageCount > 0
                                    ? ` · Pesan: ${entry.messageCount}`
                                    : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <div className="text-right">
                                  <p className="text-xs font-mono text-[#4A607A]">
                                    Nilai Akhir: <strong>{entry.detail.grandScoreRaw || '—'}</strong>
                                  </p>
                                  <p className="text-xs font-mono font-bold text-[#0F2544] tabular-nums">
                                    {entry.oldMonthlyScore !== null
                                      ? `${formatRaportScore(entry.oldMonthlyScore)} → `
                                      : ''}
                                    {entry.newMonthlyScore !== null
                                      ? formatRaportScore(entry.newMonthlyScore)
                                      : 'Tidak dihitung'}
                                  </p>
                                </div>
                                {isOpen ? (
                                  <ChevronUp className="w-4 h-4 text-[#64748B]" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-[#64748B]" />
                                )}
                              </div>
                            </button>
                            {isOpen && (
                              <div className="px-4 pb-3 pt-1 bg-[#F8FAFC] border-t border-[#EDF2F7] space-y-2 text-xs">
                                {(['kpi', 'competences', 'attendance'] as const).map((ck) => {
                                  const sec = entry.detail[ck];
                                  return (
                                    <div key={ck} className="space-y-1">
                                      <p className="font-bold text-[#0F2544]">
                                        {ck === 'attendance'
                                          ? 'Kehadiran Departemen/Divisi (KPI 20%)'
                                          : `${sec.title} (${sec.bobotKomponen || '—'})`}
                                        {sec.total && (
                                          <span className="ml-2 font-mono text-[#0D9488]">
                                            Total: {sec.total.skor || '—'}
                                          </span>
                                        )}
                                      </p>
                                      {sec.rows.length > 0 && (
                                        <ul className="pl-4 list-disc space-y-0.5 text-[#334E68]">
                                          {sec.rows.map((rr, rIdx) => (
                                            <li key={rIdx} className="whitespace-pre-line">
                                              <strong>{rr.item}</strong>
                                              {rr.uraian ? ` — ${rr.uraian}` : ''}
                                              {ck === 'attendance' && rr.statusHadir
                                                ? ` [${formatStatusHadirId(rr.statusHadir)}]`
                                                : rr.skor
                                                  ? ` (skor: ${rr.skor})`
                                                  : ''}
                                            </li>
                                          ))}
                                        </ul>
                                      )}
                                    </div>
                                  );
                                })}
                                <p className="font-semibold text-[#0F2544] pt-1 border-t border-[#DCE3EC] flex items-center gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[#0D9488]" />
                                  <span>
                                    {entry.detail.grandScoreLabel || 'Nilai Akhir KPI'}:{' '}
                                    {entry.detail.grandScoreRaw || '(kosong)'}
                                    {entry.detail.monthlyScore !== null
                                      ? ` → Nilai KPI bulanan: ${formatRaportScore(entry.detail.monthlyScore)}`
                                      : ' → Bulan ini tidak dihitung'}
                                  </span>
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
