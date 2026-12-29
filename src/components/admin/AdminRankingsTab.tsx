import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  RotateCcw,
  Save,
  Send,
  Trophy,
  Undo2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatReadableError } from '../../lib/firebase';
import { formatMemberLevelId } from '../../lib/kpiDetailUtils';
import {
  loadRankingConfig,
  publishRankingSnapshots,
  saveRankingConfig,
  unpublishRankings,
} from '../../lib/rankingService';
import {
  applyIncludeAllOverrides,
  buildPublishedMemberRankingSnapshot,
  computeRankings,
  DEFAULT_RANKING_CONFIG,
  getIncludeAllCandidates,
  RANKING_CATEGORY_LABELS,
} from '../../lib/rankingUtils';
import type {
  AdminMember,
  DeptRankingFormula,
  PublishedRaport,
  RankingCategoryKey,
  RankingConfig,
  RankingDisplayMode,
} from '../../lib/types';
import { downloadCsvFile, formatDateTimeWib } from '../../lib/utils';
import { ConfirmModal } from '../ConfirmModal';
import { Modal } from '../Modal';

interface AdminRankingsTabProps {
  periodId: string;
  periodName: string;
  members: AdminMember[];
  publishedMap: Record<string, PublishedRaport>;
  currentAdminEmail: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const CATEGORY_ORDER: RankingCategoryKey[] = [
  'anggota_terbaik',
  'staff_terbaik',
  'manajer_terbaik',
  'direktur_terbaik',
  'departemen_terbaik',
];

function fmtScore(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(2).replace('.', ',');
}

export function AdminRankingsTab({
  periodId,
  periodName,
  members,
  publishedMap,
  currentAdminEmail,
  onNotify,
}: AdminRankingsTabProps) {
  const [config, setConfig] = useState<RankingConfig>(DEFAULT_RANKING_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [activeCategory, setActiveCategory] = useState<RankingCategoryKey>('anggota_terbaik');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [confirmIncludeAll, setConfirmIncludeAll] = useState(false);
  const [excludeTargetId, setExcludeTargetId] = useState('');
  const [excludeNote, setExcludeNote] = useState('');

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const cfg = await loadRankingConfig(periodId);
      setConfig(cfg);
      setDirty(false);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setLoading(false);
    }
  }, [periodId, onNotify]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const computed = useMemo(
    () =>
      computeRankings({
        members,
        publishedByCodeHash: publishedMap,
        config,
      }),
    [members, publishedMap, config]
  );

  const includeAllCandidates = useMemo(
    () =>
      getIncludeAllCandidates({
        members,
        publishedByCodeHash: publishedMap,
        config,
      }),
    [members, publishedMap, config]
  );

  const isStaleAfterPublish =
    config.isPublished &&
    Boolean(config.publishedSignature) &&
    config.publishedSignature !== computed.signature;

  const updateConfig = (updater: (prev: RankingConfig) => RankingConfig) => {
    setConfig((prev) => updater(prev));
    setDirty(true);
  };

  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      await saveRankingConfig(periodId, config);
      setDirty(false);
      onNotify('success', 'Pengaturan peringkat berhasil disimpan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const count = await publishRankingSnapshots({
        periodId,
        periodName,
        members,
        computed,
        config,
        adminEmail: currentAdminEmail,
      });
      setConfig((prev) => ({
        ...prev,
        isPublished: true,
        publishedBy: currentAdminEmail,
        publishedSignature: computed.signature,
      }));
      setDirty(false);
      setConfirmPublish(false);
      onNotify('success', `Peringkat berhasil diterbitkan ke ${count} anggota.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublish = async () => {
    setPublishing(true);
    try {
      await unpublishRankings(periodId, config);
      setConfig((prev) => ({
        ...prev,
        isPublished: false,
        publishedAt: null,
        publishedBy: '',
        publishedSignature: '',
      }));
      setConfirmUnpublish(false);
      onNotify('success', 'Peringkat berhasil ditarik dari portal anggota.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setPublishing(false);
    }
  };

  const handleMoveItem = (cat: RankingCategoryKey, idx: number, dir: -1 | 1) => {
    const currentIds =
      cat === 'departemen_terbaik'
        ? computed.departemenTerbaik.map((d) => d.department)
        : cat === 'anggota_terbaik'
          ? computed.anggotaTerbaik.map((m) => m.memberId)
          : cat === 'staff_terbaik'
            ? computed.staffTerbaik.map((m) => m.memberId)
            : cat === 'manajer_terbaik'
              ? computed.manajerTerbaik.map((m) => m.memberId)
              : computed.direkturTerbaik.map((m) => m.memberId);

    const target = idx + dir;
    if (target < 0 || target >= currentIds.length) return;
    const next = [...currentIds];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;

    updateConfig((prev) => ({
      ...prev,
      categoryOverrides: {
        ...prev.categoryOverrides,
        [cat]: {
          ...prev.categoryOverrides[cat],
          orderedIds: next,
        },
      },
    }));
  };

  const handleResetCategory = (cat: RankingCategoryKey) => {
    updateConfig((prev) => {
      const nextCatOverrides = { ...prev.categoryOverrides };
      delete nextCatOverrides[cat];
      return { ...prev, categoryOverrides: nextCatOverrides };
    });
    onNotify('success', `Kategori ${RANKING_CATEGORY_LABELS[cat]} dikembalikan ke urutan otomatis.`);
  };

  const handleResetAllAuto = () => {
    updateConfig((prev) => ({
      ...prev,
      memberOverrides: {},
      categoryOverrides: {},
    }));
    onNotify('success', 'Seluruh peringkat dikembalikan ke hitungan otomatis.');
  };

  const handleConfirmIncludeAll = () => {
    const count = includeAllCandidates.length;
    if (count === 0) {
      setConfirmIncludeAll(false);
      return;
    }
    updateConfig((prev) => applyIncludeAllOverrides(prev, includeAllCandidates));
    setConfirmIncludeAll(false);
    onNotify(
      'success',
      `${count} anggota diikutkan ke peringkat. Jangan lupa klik Simpan Draf atau Terbitkan Ulang.`
    );
  };

  const handleExcludeMember = () => {
    if (!excludeTargetId) return;
    updateConfig((prev) => ({
      ...prev,
      memberOverrides: {
        ...prev.memberOverrides,
        [excludeTargetId]: {
          ...prev.memberOverrides[excludeTargetId],
          excluded: true,
          note: excludeNote.trim(),
        },
      },
    }));
    setExcludeTargetId('');
    setExcludeNote('');
  };

  const handleIncludeMemberBack = (memberId: string) => {
    updateConfig((prev) => {
      const next = { ...prev.memberOverrides };
      if (next[memberId]) {
        next[memberId] = { ...next[memberId], excluded: false };
      }
      return { ...prev, memberOverrides: next };
    });
  };

  const handleToggleIncludeIncomplete = (memberId: string, nextVal: boolean) => {
    updateConfig((prev) => ({
      ...prev,
      memberOverrides: {
        ...prev.memberOverrides,
        [memberId]: {
          ...prev.memberOverrides[memberId],
          includeIncomplete: nextVal,
        },
      },
    }));
  };

  const handleSetStaffWinnerForDept = (dept: string, memberId: string) => {
    updateConfig((prev) => {
      const cur = prev.categoryOverrides.staff_terbaik ?? {};
      const nextMap = { ...(cur.staffWinnersByDept ?? {}) };
      if (!memberId) delete nextMap[dept];
      else nextMap[dept] = memberId;
      return {
        ...prev,
        categoryOverrides: {
          ...prev.categoryOverrides,
          staff_terbaik: {
            ...cur,
            staffWinnersByDept: nextMap,
            orderedIds: undefined,
          },
        },
      };
    });
  };

  const handleExportCsv = () => {
    const headers = [
      'Kategori',
      'Peringkat',
      'Seri',
      'Nama / Departemen',
      'Departemen',
      'Level',
      'Nilai Akhir',
      'KPI',
      'Kehadiran & Keaktifan',
      'Peer',
      'Perubahan Manual',
      'Catatan',
    ];
    const rows: Array<Array<string | number>> = [];
    const pushMemberList = (cat: RankingCategoryKey, list: typeof computed.anggotaTerbaik) => {
      for (const item of list) {
        rows.push([
          RANKING_CATEGORY_LABELS[cat],
          item.rank,
          item.isTie ? 'Ya' : 'Tidak',
          item.name,
          item.department,
          item.level,
          fmtScore(item.score),
          fmtScore(item.sourceBreakdown.kpiScore),
          fmtScore(item.sourceBreakdown.attendanceComponent),
          fmtScore(item.sourceBreakdown.peerScore),
          item.isManual ? 'Ya' : 'Tidak',
          item.manualNote ?? '',
        ]);
      }
    };
    pushMemberList('anggota_terbaik', computed.anggotaTerbaik);
    pushMemberList('staff_terbaik', computed.staffTerbaik);
    pushMemberList('manajer_terbaik', computed.manajerTerbaik);
    pushMemberList('direktur_terbaik', computed.direkturTerbaik);
    for (const d of computed.departemenTerbaik) {
      rows.push([
        RANKING_CATEGORY_LABELS.departemen_terbaik,
        d.rank,
        d.isTie ? 'Ya' : 'Tidak',
        d.department,
        d.department,
        `${d.memberCount} anggota`,
        fmtScore(d.score),
        '—',
        '—',
        '—',
        d.isManual ? 'Ya' : 'Tidak',
        d.manualNote ?? '',
      ]);
    }
    const safeSlug = periodName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || periodId;
    downloadCsvFile(`peringkat-${safeSlug}.csv`, headers, rows);
    onNotify('success', `Berhasil mengekspor ${rows.length} baris peringkat.`);
  };

  const previewSnapshot = useMemo(() => {
    const sampleMember = members[0];
    if (!sampleMember) return null;
    return buildPublishedMemberRankingSnapshot({
      periodId,
      periodName,
      member: sampleMember,
      computed,
      config,
      publishedBy: currentAdminEmail,
    });
  }, [members, periodId, periodName, computed, config, currentAdminEmail]);

  const publishedCount = useMemo(
    () => Object.values(publishedMap).filter((r) => r.status === 'published').length,
    [publishedMap]
  );

  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  if (loading) {
    return (
      <div className="ios-card p-10 flex items-center justify-center gap-2 text-[14px] text-[#334E68]">
        <Loader2 className="w-5 h-5 animate-spin text-[#0B6B63]" />
        <span>Memuat pengaturan peringkat...</span>
      </div>
    );
  }

  const activeList =
    activeCategory === 'anggota_terbaik'
      ? computed.anggotaTerbaik
      : activeCategory === 'staff_terbaik'
        ? computed.staffTerbaik
        : activeCategory === 'manajer_terbaik'
          ? computed.manajerTerbaik
          : computed.direkturTerbaik;

  const activeOverride = config.categoryOverrides[activeCategory];

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <section className="ios-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-[19px] font-bold text-[#0F2544] flex items-center gap-2">
              <Trophy className="w-5 h-5 text-[#B45309]" />
              <span>Peringkat Periode</span>
            </h2>
            <p className="text-[14px] text-[#334E68]">
              Dihitung dari nilai akhir raport yang <strong>sudah terbit</strong> ({publishedCount} raport terbit). Mengubah urutan peringkat tidak mengubah nilai raport.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-[13px]">
              <span
                className={`font-semibold ${
                  config.isPublished ? 'text-[#0B6B63]' : 'text-[#52637A]'
                }`}
              >
                {config.isPublished ? '● Sudah diterbitkan' : '○ Belum diterbitkan'}
              </span>
              {config.isPublished && config.publishedAt && (
                <span className="text-[#52637A]">
                  ({formatDateTimeWib(config.publishedAt)})
                </span>
              )}
              {computed.hasAnyManualOverride && (
                <span className="text-[#92400E] font-semibold">
                  · Ada penyesuaian manual (hanya terlihat admin)
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={saving || !dirty}
              className="ios-btn ios-btn-secondary min-h-[42px] text-[14px]"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{dirty ? 'Simpan Draf' : 'Tersimpan'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              disabled={publishedCount === 0}
              className="ios-btn ios-btn-secondary min-h-[42px] text-[14px]"
            >
              <Eye className="w-4 h-4" />
              <span>Pratinjau</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={computed.anggotaTerbaik.length === 0}
              className="ios-btn ios-btn-secondary min-h-[42px] text-[14px]"
            >
              <Download className="w-4 h-4" />
              <span>Ekspor CSV</span>
            </button>
            {config.isPublished && (
              <button
                type="button"
                onClick={() => setConfirmUnpublish(true)}
                disabled={publishing}
                className="ios-btn min-h-[42px] px-4 rounded-full bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] text-[14px] font-semibold cursor-pointer"
              >
                <Undo2 className="w-4 h-4" />
                <span>Tarik</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmPublish(true)}
              disabled={publishing || publishedCount === 0}
              className="ios-btn ios-btn-primary min-h-[42px] text-[14px]"
            >
              <Send className="w-4 h-4" />
              <span>{config.isPublished ? 'Terbitkan Ulang' : 'Terbitkan'}</span>
            </button>
          </div>
        </div>

        {/* Stale warning */}
        {isStaleAfterPublish && (
          <div className="p-3.5 rounded-2xl bg-[#FEF3C7] border border-[#F59E0B] text-[13px] text-[#92400E] flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p>
              Ada raport terbit yang berubah sejak peringkat terakhir diterbitkan. Silakan periksa lalu klik <strong>Terbitkan Ulang</strong> agar tampilan anggota tetap mutakhir.
            </p>
          </div>
        )}

        {/* Warnings: department count != 6 and unrecognized levels */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[13px]">
          <div
            className={`p-3.5 rounded-2xl border space-y-1 ${
              computed.departmentCountWarning
                ? 'bg-[#FFFBEB] border-[#F59E0B] text-[#92400E]'
                : 'bg-[#F8FAFC] border-[#DCE3EC] text-[#334E68]'
            }`}
          >
            <p className="font-bold flex items-center gap-1.5">
              {computed.departmentCountWarning ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#0B6B63] shrink-0" />
              )}
              <span>
                Departemen terbaca: {computed.departments.length}
                {computed.departmentCountWarning ? ' (seharusnya 6)' : ''}
              </span>
            </p>
            <p className="text-[12px]">
              {computed.departments.length > 0
                ? computed.departments.join(', ')
                : 'Belum ada departemen terbaca.'}
            </p>
          </div>

          <div
            className={`p-3.5 rounded-2xl border space-y-1 ${
              computed.unrecognizedLevelMembers.length > 0
                ? 'bg-[#FFFBEB] border-[#F59E0B] text-[#92400E]'
                : 'bg-[#F8FAFC] border-[#DCE3EC] text-[#334E68]'
            }`}
          >
            <p className="font-bold flex items-center gap-1.5">
              {computed.unrecognizedLevelMembers.length > 0 ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#0B6B63] shrink-0" />
              )}
              <span>
                {computed.unrecognizedLevelMembers.length > 0
                  ? `${computed.unrecognizedLevelMembers.length} anggota level belum dikenali`
                  : 'Semua level anggota dikenali'}
              </span>
            </p>
            <p className="text-[12px]">
              {computed.unrecognizedLevelMembers.length > 0
                ? `Periksa di menu Anggota: ${computed.unrecognizedLevelMembers
                    .slice(0, 5)
                    .map((m) => `${m.name} (${m.role || 'kosong'})`)
                    .join(', ')}${computed.unrecognizedLevelMembers.length > 5 ? '…' : ''}`
                : `Anggota "tidak dinilai" dikecualikan: ${computed.excludedTidakDinilaiCount} orang.`}
            </p>
          </div>
        </div>

        {/* Settings Controls */}
        <div className="pt-2 border-t border-[#0F2544]/10 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="block text-[13px] font-bold text-[#0F2544]">
              Rumus Departemen Terbaik
            </label>
            <select
              value={config.deptFormula}
              onChange={(e) =>
                updateConfig((prev) => ({
                  ...prev,
                  deptFormula: e.target.value as DeptRankingFormula,
                }))
              }
              className="ios-input min-h-[42px] text-[14px]"
            >
              <option value="all_members">Rata-rata semua anggota</option>
              <option value="split_staff_dirman">Rata-rata dari (rerata Staf &amp; rerata Dirman)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[13px] font-bold text-[#0F2544]">
              Tampilan ke Anggota
            </label>
            <select
              value={config.displayMode}
              onChange={(e) =>
                updateConfig((prev) => ({
                  ...prev,
                  displayMode: e.target.value as RankingDisplayMode,
                }))
              }
              className="ios-input min-h-[42px] text-[14px]"
            >
              <option value="full">Urutan lengkap</option>
              <option value="top3">Top 3 saja (sisanya tidak dikirim)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[13px] font-bold text-[#0F2544]">
              Angka Nilai di Anggota
            </label>
            <label className="flex items-center gap-2.5 min-h-[42px] px-3.5 rounded-xl bg-white border border-[#CBD5E1] cursor-pointer text-[14px] text-[#0F2544]">
              <input
                type="checkbox"
                checked={config.showScores}
                onChange={(e) =>
                  updateConfig((prev) => ({ ...prev, showScores: e.target.checked }))
                }
                className="w-4 h-4 accent-[#0B6B63]"
              />
              <span>Tampilkan angka nilai</span>
            </label>
          </div>
        </div>
      </section>

      {/* Category Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {CATEGORY_ORDER.map((cat) => {
            const hasManual =
              Boolean(config.categoryOverrides[cat]?.orderedIds?.length) ||
              (cat === 'staff_terbaik' &&
                Boolean(
                  Object.keys(config.categoryOverrides.staff_terbaik?.staffWinnersByDept ?? {})
                    .length
                ));
            return (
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
                {RANKING_CATEGORY_LABELS[cat]}
                {hasManual ? ' *' : ''}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConfirmIncludeAll(true)}
            disabled={includeAllCandidates.length === 0}
            className="ios-btn ios-btn-secondary min-h-[38px] px-3 text-[13px] text-[#0B6B63]"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>
              Ikutkan Semua
              {includeAllCandidates.length > 0 ? ` (${includeAllCandidates.length})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={handleResetAllAuto}
            disabled={!computed.hasAnyManualOverride}
            className="ios-btn ios-btn-secondary min-h-[38px] px-3 text-[13px]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Kembalikan semua ke otomatis</span>
          </button>
        </div>
      </div>

      {/* Active Category Table */}
      <section className="ios-card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#0F2544]/10 flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC]">
          <div>
            <h3 className="text-[16px] font-bold text-[#0F2544] flex items-center gap-2">
              <Award className="w-4 h-4 text-[#0B6B63]" />
              <span>{RANKING_CATEGORY_LABELS[activeCategory]}</span>
            </h3>
            {activeCategory === 'direktur_terbaik' && (
              <p className="text-[12px] text-[#52637A]">
                Direktur Eksekutif tidak ikut kategori Direktur, Staf, maupun Departemen.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(activeOverride?.orderedIds?.length ||
              (activeCategory === 'staff_terbaik' &&
                Object.keys(activeOverride?.staffWinnersByDept ?? {}).length > 0)) && (
              <button
                type="button"
                onClick={() => handleResetCategory(activeCategory)}
                className="ios-btn ios-btn-secondary min-h-[36px] px-3 text-[12px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Kembalikan ke otomatis</span>
              </button>
            )}
          </div>
        </div>

        {/* Manual Note for active category */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#0F2544]/10 bg-white/70 flex flex-col sm:flex-row sm:items-center gap-2 text-[13px]">
          <span className="font-semibold text-[#334E68] shrink-0">
            Catatan alasan admin (opsional):
          </span>
          <input
            type="text"
            value={activeOverride?.note ?? ''}
            onChange={(e) =>
              updateConfig((prev) => ({
                ...prev,
                categoryOverrides: {
                  ...prev.categoryOverrides,
                  [activeCategory]: {
                    ...prev.categoryOverrides[activeCategory],
                    note: e.target.value,
                  },
                },
              }))
            }
            placeholder="Mis. penentuan pemenang berdasarkan kontribusi proyek utama..."
            className="ios-input min-h-[38px] text-[13px] flex-1"
          />
        </div>

        {/* Staff per department winner picker */}
        {activeCategory === 'staff_terbaik' && computed.departments.length > 0 && (
          <div className="p-4 border-b border-[#0F2544]/10 bg-[#F8FAFC]/60 space-y-2">
            <p className="text-[12px] font-bold text-[#334E68]">
              Pilih pemenang manual per departemen (kosongkan untuk otomatis nilai tertinggi):
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {computed.departments.map((dept) => {
                const deptStaff = computed.anggotaTerbaik.filter(
                  (m) => m.level === 'Staff' && m.department === dept
                );
                const selectedId = config.categoryOverrides.staff_terbaik?.staffWinnersByDept?.[dept] ?? '';
                return (
                  <label key={dept} className="text-[12px] space-y-1">
                    <span className="font-semibold text-[#0F2544] block truncate">{dept}</span>
                    <select
                      value={selectedId}
                      onChange={(e) => handleSetStaffWinnerForDept(dept, e.target.value)}
                      className="ios-input min-h-[36px] text-[12px] py-1"
                    >
                      <option value="">Otomatis (tertinggi)</option>
                      {deptStaff.map((s) => (
                        <option key={s.memberId} value={s.memberId}>
                          {s.name} ({fmtScore(s.score)})
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {activeCategory === 'departemen_terbaik' ? (
          computed.departemenTerbaik.length === 0 ? (
            <div className="p-10 text-center text-[14px] text-[#52637A]">
              Belum ada departemen dengan raport terbit yang memenuhi syarat.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[14px]">
                <thead>
                  <tr className="bg-[#0F2544]/90 text-white text-[13px]">
                    <th className="py-3 px-4 font-semibold w-20">Peringkat</th>
                    <th className="py-3 px-4 font-semibold">Departemen</th>
                    <th className="py-3 px-4 font-semibold text-right">Anggota</th>
                    <th className="py-3 px-4 font-semibold text-right">Rerata Staf / Dirman</th>
                    <th className="py-3 px-4 font-semibold text-right">Nilai Departemen</th>
                    <th className="py-3 px-4 font-semibold text-right w-28">Urutan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0F2544]/10">
                  {computed.departemenTerbaik.map((d, idx) => (
                    <tr key={d.department} className="hover:bg-white/45">
                      <td className="py-3 px-4 font-bold text-[#0F2544] whitespace-nowrap">
                        {d.isTie ? `= #${d.rank}` : `#${d.rank}`}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#0F2544]">
                        {d.department}
                        {d.isManual && (
                          <span className="ml-2 text-xs font-bold text-[#92400E] bg-[#FEF3C7] px-2 py-0.5 rounded-full">
                            Diubah manual
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right text-[#334E68] tabular-nums">
                        {d.memberCount} ({d.staffCount}S / {d.dirmanCount}DM)
                      </td>
                      <td className="py-3 px-4 text-right text-[13px] text-[#52637A] tabular-nums">
                        {fmtScore(d.staffAvg)} / {fmtScore(d.dirmanAvg)}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-[#0B6B63] tabular-nums">
                        {fmtScore(d.score)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => handleMoveItem('departemen_terbaik', idx, -1)}
                          disabled={idx === 0}
                          className="p-1.5 rounded-lg border border-[#CBD5E1] disabled:opacity-30 cursor-pointer"
                          aria-label="Naikkan urutan"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveItem('departemen_terbaik', idx, 1)}
                          disabled={idx === computed.departemenTerbaik.length - 1}
                          className="p-1.5 rounded-lg border border-[#CBD5E1] disabled:opacity-30 cursor-pointer"
                          aria-label="Turunkan urutan"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : activeList.length === 0 ? (
          <div className="p-10 text-center text-[14px] text-[#52637A]">
            Belum ada anggota pada kategori ini dengan raport terbit yang lengkap.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[14px]">
              <thead>
                <tr className="bg-[#0F2544]/90 text-white text-[13px]">
                  <th className="py-3 px-4 font-semibold w-20">Peringkat</th>
                  <th className="py-3 px-4 font-semibold">Nama &amp; Departemen</th>
                  <th className="py-3 px-4 font-semibold">Level</th>
                  <th className="py-3 px-4 font-semibold text-right">Rincian (KPI / Hadir / Peer)</th>
                  <th className="py-3 px-4 font-semibold text-right">Nilai Akhir</th>
                  <th className="py-3 px-4 font-semibold text-right w-28">Urutan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0F2544]/10">
                {activeList.map((item, idx) => (
                  <tr key={`${item.memberId}_${idx}`} className="hover:bg-white/45">
                    <td className="py-3 px-4 font-bold text-[#0F2544] whitespace-nowrap">
                      {item.isTie ? `= #${item.rank}` : `#${item.rank}`}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#0F2544]">
                        {item.name}
                        {item.isManual && (
                          <span className="ml-2 text-xs font-bold text-[#92400E] bg-[#FEF3C7] px-2 py-0.5 rounded-full">
                            Diubah manual
                          </span>
                        )}
                        {item.incompleteData && (
                          <span className="ml-2 text-xs font-bold text-[#B45309] bg-[#FEF3C7] px-2 py-0.5 rounded-full">
                            Belum lengkap
                          </span>
                        )}
                      </p>
                      <p className="text-[12px] text-[#52637A]">
                        {item.role || '—'} · {item.level === 'Executive Director' ? 'Non-departemen' : item.department || '—'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-[13px] text-[#334E68]">{formatMemberLevelId(item.level) || 'Belum dikenali'}</td>
                    <td className="py-3 px-4 text-right text-[12px] text-[#52637A] tabular-nums whitespace-nowrap">
                      {fmtScore(item.sourceBreakdown.kpiScore)} /{' '}
                      {fmtScore(item.sourceBreakdown.attendanceComponent)} /{' '}
                      {fmtScore(item.sourceBreakdown.peerScore)}{' '}
                      <span className="text-[#94A3B8]">(v{item.sourceBreakdown.version})</span>
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-[#0B6B63] tabular-nums">
                      {fmtScore(item.score)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => handleMoveItem(activeCategory, idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded-lg border border-[#CBD5E1] disabled:opacity-30 cursor-pointer"
                        aria-label="Naikkan urutan"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveItem(activeCategory, idx, 1)}
                        disabled={idx === activeList.length - 1}
                        className="p-1.5 rounded-lg border border-[#CBD5E1] disabled:opacity-30 cursor-pointer"
                        aria-label="Turunkan urutan"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Incomplete Data Section */}
      {computed.incompleteMembers.length > 0 && (
        <section className="ios-card p-5 space-y-3 border border-[#FDE68A] bg-[#FFFBEB]/80">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[16px] font-bold text-[#92400E]">
                Nilai belum lengkap ({computed.incompleteMembers.length} anggota)
              </h3>
              <p className="text-[13px] text-[#92400E]">
                Secara bawaan tidak diikutkan dalam peringkat. Admin bisa memilih untuk mengikutkan secara manual.
              </p>
            </div>
          </div>
          <div className="divide-y divide-[#FDE68A]/70 rounded-xl bg-white/85 border border-[#FDE68A] overflow-hidden">
            {computed.incompleteMembers.map((m) => (
              <div key={m.memberId} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <div>
                  <span className="font-semibold text-[#0F2544]">{m.name}</span>
                  <span className="text-[#52637A]"> · {m.department || '—'} · Kurang: {m.missingComponents.join(', ') || 'nilai akhir'}</span>
                </div>
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#0F2544]">
                  <input
                    type="checkbox"
                    checked={Boolean(config.memberOverrides[m.memberId]?.includeIncomplete)}
                    disabled={m.finalScore === null}
                    onChange={(e) => handleToggleIncludeIncomplete(m.memberId, e.target.checked)}
                    className="accent-[#0B6B63]"
                  />
                  <span>Ikutkan ({fmtScore(m.finalScore)})</span>
                </label>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Manual Exclude / Include Section */}
      <section className="ios-card p-5 space-y-3">
        <h3 className="text-[16px] font-bold text-[#0F2544]">Kecualikan Anggota (Manual)</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <select
            value={excludeTargetId}
            onChange={(e) => setExcludeTargetId(e.target.value)}
            className="ios-input min-h-[40px] text-[13px]"
          >
            <option value="">Pilih anggota...</option>
            {members
              .filter(
                (m) =>
                  m.kategori !== 'tidak_dinilai' && !config.memberOverrides[m.id]?.excluded
              )
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.department || '—'})
                </option>
              ))}
          </select>
          <input
            type="text"
            value={excludeNote}
            onChange={(e) => setExcludeNote(e.target.value)}
            placeholder="Alasan (opsional)"
            className="ios-input min-h-[40px] text-[13px] md:col-span-2"
          />
          <button
            type="button"
            onClick={handleExcludeMember}
            disabled={!excludeTargetId}
            className="ios-btn ios-btn-secondary min-h-[40px] text-[13px]"
          >
            <UserMinus className="w-4 h-4" />
            <span>Kecualikan</span>
          </button>
        </div>
        {computed.excludedByAdminIds.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {computed.excludedByAdminIds.map((id) => {
              const m = memberById.get(id);
              const note = config.memberOverrides[id]?.note;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleIncludeMemberBack(id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-[12px] font-semibold cursor-pointer"
                  title={note ? `Alasan: ${note} (klik untuk ikutkan kembali)` : 'Klik untuk ikutkan kembali'}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{m?.name ?? id}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Preview Modal */}
      {previewOpen && previewSnapshot && (
        <Modal
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          title="Pratinjau Tampilan Anggota"
        >
          <div className="space-y-4 text-[14px]">
            <p className="text-[#334E68]">
              Mode: <strong>{config.displayMode === 'top3' ? 'Top 3 saja' : 'Urutan lengkap'}</strong> · Angka nilai:{' '}
              <strong>{config.showScores ? 'Ditampilkan' : 'Disembunyikan (tidak dikirim ke perangkat anggota)'}</strong>.
            </p>
            {CATEGORY_ORDER.map((cat) => {
              if (cat === 'departemen_terbaik') {
                return (
                  <div key={cat} className="border border-[#DCE3EC] rounded-xl p-3 space-y-1.5">
                    <p className="font-bold text-[#0F2544]">{RANKING_CATEGORY_LABELS[cat]}</p>
                    {previewSnapshot.categories.departemen_terbaik.length === 0 ? (
                      <p className="text-[12px] text-[#52637A]">Kosong.</p>
                    ) : (
                      previewSnapshot.categories.departemen_terbaik.map((d) => (
                        <div key={d.department} className="flex justify-between text-[13px]">
                          <span>
                            {d.isTie ? `= #${d.rank}` : `#${d.rank}`} {d.department}
                          </span>
                          {previewSnapshot.showScores && (
                            <span className="font-bold text-[#0B6B63] tabular-nums">
                              {fmtScore(d.score)}
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                );
              }
              const list = previewSnapshot.categories[cat];
              return (
                <div key={cat} className="border border-[#DCE3EC] rounded-xl p-3 space-y-1.5">
                  <p className="font-bold text-[#0F2544]">{RANKING_CATEGORY_LABELS[cat]}</p>
                  {list.length === 0 ? (
                    <p className="text-[12px] text-[#52637A]">Kosong.</p>
                  ) : (
                    list.map((m, i) => (
                      <div key={`${m.name}_${i}`} className="flex justify-between text-[13px]">
                        <span>
                          {m.isTie ? `= #${m.rank}` : `#${m.rank}`} {m.name} ({m.department || 'Non-dept'})
                        </span>
                        {previewSnapshot.showScores && (
                          <span className="font-bold text-[#0B6B63] tabular-nums">
                            {fmtScore(m.score)}
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              );
            })}
          </div>
        </Modal>
      )}

      {/* Confirm Publish */}
      <ConfirmModal
        open={confirmPublish}
        onCancel={() => setConfirmPublish(false)}
        onConfirm={() => void handlePublish()}
        title="Terbitkan Peringkat Periode?"
        description={`Peringkat akan diterbitkan ke ${members.length} anggota dengan mode "${
          config.displayMode === 'top3' ? 'Top 3 saja' : 'Urutan lengkap'
        }" dan angka nilai ${
          config.showScores ? 'ditampilkan' : 'disembunyikan (tidak dikirim)'
        }.`}
        confirmLabel={publishing ? 'Menerbitkan...' : 'Ya, Terbitkan'}
        loading={publishing}
      />

      {/* Confirm Unpublish */}
      <ConfirmModal
        open={confirmUnpublish}
        onCancel={() => setConfirmUnpublish(false)}
        onConfirm={() => void handleUnpublish()}
        title="Tarik Peringkat?"
        description="Menu Peringkat akan tetap tampil pada portal anggota dengan status Peringkat belum terbit (tanpa nama atau nilai)."
        confirmLabel={publishing ? 'Menarik...' : 'Ya, Tarik'}
        danger
        loading={publishing}
      />

      {/* Confirm Include All */}
      {confirmIncludeAll && (
        <Modal
          open={confirmIncludeAll}
          onClose={() => setConfirmIncludeAll(false)}
          title={`Ikutkan Semua (${includeAllCandidates.length} anggota)?`}
          size="lg"
          footer={
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmIncludeAll(false)}
                className="ios-btn ios-btn-secondary w-full sm:w-auto"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmIncludeAll}
                className="ios-btn ios-btn-primary w-full sm:w-auto"
              >
                Ya, Ikutkan {includeAllCandidates.length} Anggota
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-[14px] text-[#334E68]">
            <p>
              Sebanyak <strong className="text-[#0F2544]">{includeAllCandidates.length} anggota</strong> yang sebelumnya dikecualikan atau nilainya belum lengkap (tetapi sudah memiliki nilai akhir di raport terbit) akan diikutkan ke perhitungan peringkat.
            </p>
            <p className="text-[13px] text-[#52637A]">
              Anggota berkategori <strong>&ldquo;tidak dinilai&rdquo;</strong> ({computed.excludedTidakDinilaiCount} orang) tetap tidak diikutkan. Direktur Eksekutif tetap hanya masuk kategori <strong>Anggota Terbaik</strong>.
            </p>
            <div className="max-h-60 overflow-y-auto rounded-xl border border-[#DCE3EC] divide-y divide-[#EDF2F7] bg-[#F8FAFC]">
              {includeAllCandidates.map((c) => (
                <div
                  key={c.memberId}
                  className="px-3.5 py-2 flex items-center justify-between gap-2 text-[13px]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[#0F2544]">{c.name}</span>
                    <span className="text-[#52637A]"> · {c.department || 'Non-departemen'}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[12px] text-[#92400E] font-medium">
                      {c.reason === 'both'
                        ? 'Dikecualikan & belum lengkap'
                        : c.reason === 'excluded'
                          ? 'Dikecualikan'
                          : 'Belum lengkap'}
                    </span>
                    <span className="font-bold text-[#0B6B63] tabular-nums">
                      {fmtScore(c.score)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
