import {
  Eye,
  Image as ImageIcon,
  Monitor,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  FileText,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { useAppearance } from '../../lib/AppearanceContext';
import {
  buildAppearancePdfOptions,
  compressBackgroundFile,
  normalizeAppearanceConfig,
  saveAppearanceConfig,
  saveBackgroundPhotoDoc,
} from '../../lib/appearanceService';
import {
  ACCENT_PALETTES,
  ALL_BG_SLOTS,
  BG_SLOT_META,
  DEFAULT_APPEARANCE_CONFIG,
  DEFAULT_PHOTO_TRANSFORM,
  MESH_PRESETS,
  type AccentKey,
  type AppearanceConfig,
  type BackgroundPhotoDoc,
  type BackgroundSlot,
  type PresetKey,
  type PreviewFrame,
} from '../../lib/appearanceTypes';
import { useBranding } from '../../lib/BrandingContext';
import { formatReadableError } from '../../lib/firebase';
import { DEFAULT_LIQUID_PREFS } from '../../lib/liquidTheme';
import { useLiquidTheme } from '../../lib/LiquidThemeContext';
import { resolveLogoDisplayConfig } from '../../lib/raportUtils';
import type { PublishedRaport } from '../../lib/types';
import { BrandLogo } from '../BrandLogo';
import { LiquidStyleSwitcher } from '../LiquidStyleSwitcher';
import { Modal } from '../Modal';

interface AdminAppearanceTabProps {
  periodName: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function cloneConfig(cfg: AppearanceConfig): AppearanceConfig {
  return {
    ...cfg,
    transforms: {
      login: { ...cfg.transforms.login },
      member: { ...cfg.transforms.member },
      admin: { ...cfg.transforms.admin },
      pdf_cover: { ...cfg.transforms.pdf_cover },
      pdf_page: { ...cfg.transforms.pdf_page },
    },
  };
}

function clonePhotos(
  photos: Partial<Record<BackgroundSlot, BackgroundPhotoDoc>>
): Partial<Record<BackgroundSlot, BackgroundPhotoDoc>> {
  const out: Partial<Record<BackgroundSlot, BackgroundPhotoDoc>> = {};
  for (const slot of ALL_BG_SLOTS) {
    const doc = photos[slot];
    if (doc) {
      out[slot] = { ...doc, transform: { ...doc.transform } };
    }
  }
  return out;
}

export function AdminAppearanceTab({ periodName, onNotify }: AdminAppearanceTabProps) {
  const { branding } = useBranding();
  const { clearLocalOverride } = useLiquidTheme();
  const {
    config: liveConfig,
    photos: livePhotos,
    setPreviewDraft,
    setSavedAppearance,
    ensureSlotsLoaded,
  } = useAppearance();

  // Lazily load all 5 photo slots only when the admin opens Tampilan
  useEffect(() => {
    void ensureSlotsLoaded(ALL_BG_SLOTS);
  }, [ensureSlotsLoaded]);

  const [savedSnapshotConfig, setSavedSnapshotConfig] = useState<AppearanceConfig>(() =>
    cloneConfig(liveConfig)
  );
  const [savedSnapshotPhotos, setSavedSnapshotPhotos] = useState<
    Partial<Record<BackgroundSlot, BackgroundPhotoDoc>>
  >(() => clonePhotos(livePhotos));

  const [draftConfig, setDraftConfig] = useState<AppearanceConfig>(() => cloneConfig(liveConfig));
  const [draftPhotos, setDraftPhotos] = useState<
    Partial<Record<BackgroundSlot, BackgroundPhotoDoc>>
  >(() => clonePhotos(livePhotos));
  const [dirtySlots, setDirtySlots] = useState<Set<BackgroundSlot>>(new Set());

  const [activeSlot, setActiveSlot] = useState<BackgroundSlot>('member');
  const [previewFrame, setPreviewFrame] = useState<PreviewFrame>('mobile');
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<BackgroundSlot | null>(null);
  const [buildingPdf, setBuildingPdf] = useState(false);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);

  const isDirty = useMemo(() => {
    if (dirtySlots.size > 0) return true;
    return JSON.stringify(draftConfig) !== JSON.stringify(savedSnapshotConfig);
  }, [dirtySlots, draftConfig, savedSnapshotConfig]);

  // Keep baseline synchronized when saved data initially finishes loading and admin hasn't edited yet
  useEffect(() => {
    if (isDirty) return;
    setSavedSnapshotConfig(cloneConfig(liveConfig));
    setSavedSnapshotPhotos(clonePhotos(livePhotos));
    setDraftConfig(cloneConfig(liveConfig));
    setDraftPhotos(clonePhotos(livePhotos));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveConfig, livePhotos]);

  // Push live draft preview onto root app so admin sees glass immediately
  useEffect(() => {
    setPreviewDraft({ config: draftConfig, photos: draftPhotos });
  }, [draftConfig, draftPhotos, setPreviewDraft]);

  // Clear preview draft when leaving this tab
  useEffect(() => {
    return () => {
      setPreviewDraft(null);
    };
  }, [setPreviewDraft]);

  // Revoke PDF preview object URL on cleanup
  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    };
  }, [pdfPreviewUrl]);

  // Drag-to-pan editor state
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const activePhoto = draftPhotos[activeSlot] ?? null;
  const activeTransform = draftConfig.transforms[activeSlot] ?? DEFAULT_PHOTO_TRANSFORM;
  const activePreset = MESH_PRESETS[draftConfig.preset] ?? MESH_PRESETS.teal;
  const activeAccent = ACCENT_PALETTES[draftConfig.accent] ?? ACCENT_PALETTES.teal;

  const updateTransform = (
    slot: BackgroundSlot,
    patch: Partial<{ x: number; y: number; zoom: number; rotate: number }>
  ) => {
    setDraftConfig((prev) => ({
      ...prev,
      transforms: {
        ...prev.transforms,
        [slot]: {
          ...prev.transforms[slot],
          ...patch,
        },
      },
    }));
    if (draftPhotos[slot]) {
      setDirtySlots((prev) => {
        const next = new Set(prev);
        next.add(slot);
        return next;
      });
    }
  };

  const handleSelectSlot = (slot: BackgroundSlot) => {
    setActiveSlot(slot);
    setPreviewFrame(BG_SLOT_META[slot].frame);
  };

  const handleUploadPhoto = async (slot: BackgroundSlot, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingSlot(slot);
    try {
      const { dataUrl, luminance } = await compressBackgroundFile(file);
      const nextPhoto: BackgroundPhotoDoc = {
        slot,
        dataUrl,
        luminance,
        transform: { ...DEFAULT_PHOTO_TRANSFORM },
      };
      setDraftPhotos((prev) => ({ ...prev, [slot]: nextPhoto }));
      setDraftConfig((prev) => ({
        ...prev,
        transforms: {
          ...prev.transforms,
          [slot]: { ...DEFAULT_PHOTO_TRANSFORM },
        },
      }));
      setDirtySlots((prev) => {
        const next = new Set(prev);
        next.add(slot);
        return next;
      });
      setActiveSlot(slot);
      setPreviewFrame(BG_SLOT_META[slot].frame);
      onNotify('success', `Foto "${BG_SLOT_META[slot].label}" siap. Klik "Simpan" untuk menerapkan ke semua anggota.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleRemovePhoto = (slot: BackgroundSlot) => {
    setDraftPhotos((prev) => {
      const next = { ...prev };
      delete next[slot];
      return next;
    });
    setDirtySlots((prev) => {
      const next = new Set(prev);
      next.add(slot);
      return next;
    });
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!activePhoto) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: activeTransform.x,
      originY: activeTransform.y,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || !activePhoto) return;
    const dx = ((e.clientX - dragRef.current.startX) / 140) * 100;
    const dy = ((e.clientY - dragRef.current.startY) / 140) * 100;
    updateTransform(activeSlot, {
      x: Math.max(-100, Math.min(100, Math.round(dragRef.current.originX + dx))),
      y: Math.max(-100, Math.min(100, Math.round(dragRef.current.originY + dy))),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const nextCfg = normalizeAppearanceConfig(draftConfig);
      const saved = await saveAppearanceConfig(nextCfg);

      const slotsToPersist = Array.from(dirtySlots);
      for (const slot of slotsToPersist) {
        const doc = draftPhotos[slot];
        if (doc) {
          await saveBackgroundPhotoDoc(slot, {
            ...doc,
            transform: saved.config.transforms[slot],
          });
        } else {
          await saveBackgroundPhotoDoc(slot, null);
        }
      }

      const persistedPhotos = clonePhotos(draftPhotos);
      for (const slot of ALL_BG_SLOTS) {
        if (persistedPhotos[slot]) {
          persistedPhotos[slot] = {
            ...persistedPhotos[slot]!,
            transform: saved.config.transforms[slot],
          };
        }
      }

      clearLocalOverride();
      setSavedSnapshotConfig(cloneConfig(saved.config));
      setSavedSnapshotPhotos(clonePhotos(persistedPhotos));
      setDraftConfig(cloneConfig(saved.config));
      setSavedAppearance(saved.config, persistedPhotos, saved.version);
      setDirtySlots(new Set());
      onNotify('success', 'Tampilan & foto latar berhasil disimpan ke Firestore untuk seluruh anggota.');
    } catch (err) {
      onNotify('error', `Gagal menyimpan tampilan ke Firestore: ${formatReadableError(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setDraftConfig(cloneConfig(savedSnapshotConfig));
    setDraftPhotos(clonePhotos(savedSnapshotPhotos));
    setDirtySlots(new Set());
    onNotify('success', 'Perubahan yang belum disimpan telah dibatalkan.');
  };

  const handleResetDefaults = () => {
    setDraftConfig(cloneConfig(DEFAULT_APPEARANCE_CONFIG));
    setDraftPhotos({});
    setDirtySlots(new Set(ALL_BG_SLOTS));
    onNotify('success', 'Draf dikembalikan ke tampilan awal. Klik "Simpan" untuk menerapkan.');
  };

  const handleOpenSamplePdf = async () => {
    setBuildingPdf(true);
    try {
      const appearancePdf = await buildAppearancePdfOptions(draftConfig, draftPhotos, {
        skipFetch: true,
      });
      const sampleSnapshot: PublishedRaport = {
        memberId: 'sample',
        codeHash: '0'.repeat(64),
        periodId: 'sample',
        periodName: periodName || 'Periode Contoh',
        name: 'Alya Rahmadhani',
        role: 'Manager S&R',
        department: 'Human Resources',
        division: 'Supervision & Recruitment',
        hasEmail: true,
        status: 'published',
        version: 1,
        kpiScore: 91.5,
        attendanceRaw: 94.0,
        activenessRaw: 89.0,
        attendanceComponent: 91.5,
        peerRawMean: 4.55,
        peerScore: 91.0,
        peerRaterCount: 5,
        peerExpectedCount: 5,
        peerItemAverages: [
          { id: 'q1', label: 'Berkontribusi aktif menyelesaikan tugas tim tepat waktu.', average: 4.6, count: 5 },
          { id: 'q2', label: 'Menjaga komunikasi positif dan saling mendukung rekan.', average: 4.5, count: 5 },
          { id: 'q3', label: 'Peduli terhadap kondisi dan beban kerja anggota lain.', average: 4.55, count: 5 },
        ],
        configuredWeights: { kpi: 40, attendance: 30, peer: 30 },
        normalizedWeights: { kpi: 40, attendance: 30, peer: 30 },
        useEqualWeights: false,
        incompleteData: false,
        missingComponents: [],
        formulaText: '(91,50 × 40%) + (91,50 × 30%) + (91,00 × 30%) = 91,35',
        finalScore: 91.35,
        grade: 'Sangat Baik',
        gradeThresholds: [
          { label: 'Sangat Baik', min: 85 },
          { label: 'Baik', min: 75 },
          { label: 'Cukup', min: 65 },
        ],
        belowThresholdLabel: 'Perlu Pembinaan',
        superiorNote:
          'Konsisten menjaga ritme evaluasi tim dan terbuka terhadap masukan. Pertahankan kolaborasi lintas divisi pada periode berikutnya.',
        peerMessages: [
          'Selalu sigap membantu saat tenggat rapat dan sangat tenang menghadapi perubahan rencana.',
          'Komunikasi jelas dan mudah diajak berdiskusi tanpa membuat suasana terasa kaku.',
        ],
        driveLinks: { kpiUrl: '', attendanceUrl: '' },
        attachments: [
          {
            id: 'sample-att',
            title: 'Rekap Kehadiran & Kegiatan',
            url: 'https://drive.google.com',
            description: 'Contoh tautan lampiran pendukung untuk halaman akhir PDF.',
            scope: 'general',
          },
        ],
        logoDataUrl: branding.logoDataUrl || '',
        logoConfig: resolveLogoDisplayConfig(branding),
        organizationName: branding.organizationName || 'Indonesian Future Leaders',
        publishedBy: 'Admin',
      };

      const { generateRaportPdfBlob } = await import('../../lib/raportPdf');
      const blob = await generateRaportPdfBlob(sampleSnapshot, appearancePdf);
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(URL.createObjectURL(blob));
    } catch (err) {
      onNotify('error', `Gagal membuat contoh PDF: ${formatReadableError(err)}`);
    } finally {
      setBuildingPdf(false);
    }
  };

  const frameClass =
    previewFrame === 'mobile'
      ? 'w-[180px] aspect-[9/16]'
      : previewFrame === 'a4'
        ? 'w-[210px] aspect-[210/297]'
        : 'w-full max-w-[340px] aspect-[16/10]';

  const photoPreviewStyle = activePhoto
    ? {
        transform: `translate3d(${activeTransform.x * 0.4}%, ${activeTransform.y * 0.4}%, 0) scale(${activeTransform.zoom}) rotate(${activeTransform.rotate}deg)`,
        filter: `blur(${Math.min(18, draftConfig.photoBlur)}px) brightness(${draftConfig.brightness}%) saturate(${draftConfig.saturation}%)`,
      }
    : undefined;

  const meshBgStyle = {
    backgroundColor: activePreset.base,
    backgroundImage: `radial-gradient(circle at 18% 18%, ${activePreset.blobs[0]}AA 0%, transparent 55%), radial-gradient(circle at 86% 24%, ${activePreset.blobs[1]}AA 0%, transparent 52%), radial-gradient(circle at 22% 84%, ${activePreset.blobs[2]}99 0%, transparent 55%), radial-gradient(circle at 82% 82%, ${activePreset.blobs[3]}99 0%, transparent 50%)`,
  };

  return (
    <div className="space-y-5">
      {/* Header & Global Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-[28px] font-bold text-[#0F2544] tracking-tight">Tampilan</h2>
          <p className="mt-1 text-[16px] text-[#4A5D75]">
            Atur efek kaca, warna aksen, foto latar aplikasi, dan nuansa PDF raport.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={buildingPdf}
            onClick={handleOpenSamplePdf}
            className="ios-btn ios-btn-secondary text-[14px] px-4"
          >
            <Eye className="w-4 h-4" />
            <span>{buildingPdf ? 'Menyiapkan...' : 'Lihat contoh PDF'}</span>
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="ios-btn ios-btn-secondary text-[14px] px-4"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Kembalikan ke awal</span>
          </button>
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={handleCancel}
            className="ios-btn ios-btn-secondary text-[14px] px-4 disabled:opacity-45"
          >
            <Undo2 className="w-4 h-4" />
            <span>Batalkan</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="ios-btn ios-btn-primary text-[14px] px-5"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan'}</span>
          </button>
        </div>
      </div>

      {isDirty && (
        <div className="p-3.5 rounded-[18px] bg-[#FFFBEB]/85 border border-[#FDE68A] text-[14px] font-medium text-[#92400E]">
          Perubahan sedang ditampilkan langsung sebagai pratinjau di layarmu. Klik{' '}
          <strong>Simpan</strong> agar berlaku untuk semua anggota.
        </div>
      )}

      {/* Mode Tampilan Antarmuka: Klasik vs Liquid Glass (Baru) */}
      <LiquidStyleSwitcher
        isAdminDraft
        value={{
          uiStyle: draftConfig.uiStyle,
          theme: draftConfig.liquidTheme,
          font: draftConfig.liquidFont,
          glassStrength: draftConfig.liquidGlassStrength,
          ecoMode: draftConfig.liquidEcoMode,
        }}
        onChange={(patch) =>
          setDraftConfig((prev) => ({
            ...prev,
            ...(patch.uiStyle !== undefined ? { uiStyle: patch.uiStyle } : {}),
            ...(patch.theme !== undefined ? { liquidTheme: patch.theme } : {}),
            ...(patch.font !== undefined ? { liquidFont: patch.font } : {}),
            ...(patch.glassStrength !== undefined
              ? { liquidGlassStrength: patch.glassStrength }
              : {}),
            ...(patch.ecoMode !== undefined ? { liquidEcoMode: patch.ecoMode } : {}),
          }))
        }
        onReset={() =>
          setDraftConfig((prev) => ({
            ...prev,
            uiStyle: 'liquid',
            liquidTheme: DEFAULT_LIQUID_PREFS.theme,
            liquidFont: DEFAULT_LIQUID_PREFS.font,
            liquidGlassStrength: DEFAULT_LIQUID_PREFS.glassStrength,
            liquidEcoMode: DEFAULT_LIQUID_PREFS.ecoMode,
          }))
        }
      />

      {/* Main Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Controls */}
        <div className="xl:col-span-7 space-y-5">
          {/* 1. Latar Bawaan & Warna Aksen */}
          <section className="ios-card-form p-5 sm:p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-[#0D9488]" />
              <h3 className="text-[18px] font-bold text-[#0F2544]">Tema Latar &amp; Warna Aksen</h3>
            </div>

            <div className="space-y-2.5">
              <p className="text-[14px] font-semibold text-[#334E68]">6 Latar Gradasi Bawaan</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {(Object.keys(MESH_PRESETS) as PresetKey[]).map((key) => {
                  const preset = MESH_PRESETS[key];
                  const selected = draftConfig.preset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDraftConfig((prev) => ({ ...prev, preset: key }))}
                      className={`p-2 rounded-[16px] border text-left transition-all cursor-pointer press-scale ${
                        selected
                          ? 'border-[#0D9488] bg-white/80 ring-2 ring-[#0D9488]/25'
                          : 'border-white/60 bg-white/40 hover:bg-white/65'
                      }`}
                    >
                      <div
                        className="h-12 w-full rounded-[12px] mb-2"
                        style={{ background: preset.swatch }}
                      />
                      <span className="block text-[14px] font-semibold text-[#0F2544]">
                        {preset.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#0F2544]/10">
              <p className="text-[14px] font-semibold text-[#334E68]">Warna Aksen Utama</p>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {(Object.keys(ACCENT_PALETTES) as AccentKey[]).map((key) => {
                  const accent = ACCENT_PALETTES[key];
                  const selected = draftConfig.accent === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDraftConfig((prev) => ({ ...prev, accent: key }))}
                      className={`p-2 rounded-[14px] border flex flex-col items-center gap-1.5 cursor-pointer press-scale ${
                        selected
                          ? 'border-[#0F2544] bg-white/80 shadow-sm'
                          : 'border-white/60 bg-white/38 hover:bg-white/65'
                      }`}
                    >
                      <span
                        className="w-7 h-7 rounded-full border border-white shadow-sm"
                        style={{ backgroundColor: accent.main }}
                      />
                      <span className="text-[13px] font-semibold text-[#0F2544]">
                        {accent.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="pt-3 border-t border-[#0F2544]/10 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-[15px] font-semibold text-[#0F2544]">Aktifkan Animasi Halus</p>
                <p className="text-[13px] text-[#52637A]">
                  Gerak latar perlahan, transisi tab kapsul, dan efek tekan tombol.
                </p>
              </div>
              <input
                type="checkbox"
                checked={draftConfig.animationsEnabled}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, animationsEnabled: e.target.checked }))
                }
                className="ios-switch"
              />
            </label>
          </section>

          {/* 2. Unggah & Editor Foto per Bagian */}
          <section className="ios-card-form p-5 sm:p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <ImageIcon className="w-5 h-5 text-[#0D9488]" />
              <div>
                <h3 className="text-[18px] font-bold text-[#0F2544]">Foto Latar per Halaman</h3>
                <p className="text-[13px] text-[#52637A]">
                  Otomatis dikompres di browser (maks. 1280 px, 250 KB) agar cepat dibuka di HP.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ALL_BG_SLOTS.map((slot) => {
                const meta = BG_SLOT_META[slot];
                const hasPhoto = Boolean(draftPhotos[slot]?.dataUrl);
                const selected = activeSlot === slot;
                return (
                  <div
                    key={slot}
                    onClick={() => handleSelectSlot(slot)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleSelectSlot(slot);
                    }}
                    className={`p-3.5 rounded-[18px] border transition-colors cursor-pointer space-y-2.5 ${
                      selected
                        ? 'border-[#0D9488] bg-white/80 ring-2 ring-[#0D9488]/20'
                        : 'border-white/60 bg-white/42 hover:bg-white/65'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[15px] font-bold text-[#0F2544]">{meta.label}</p>
                        <p className="text-[13px] text-[#52637A] leading-snug">{meta.description}</p>
                      </div>
                      {hasPhoto && (
                        <img
                          src={draftPhotos[slot]!.dataUrl}
                          alt={meta.label}
                          className="w-11 h-11 rounded-[10px] object-cover border border-white shrink-0"
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <label className="min-h-[38px] px-3 rounded-full bg-[#0F2544] hover:bg-[#17345D] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer press-scale">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingSlot === slot
                            ? 'Mengompres...'
                            : hasPhoto
                              ? 'Ganti'
                              : 'Unggah'}
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => handleUploadPhoto(slot, e)}
                        />
                      </label>
                      {hasPhoto && (
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(slot)}
                          className="min-h-[38px] px-3 rounded-full bg-[#FEF2F2]/90 border border-[#FECACA] text-[#B91C1C] text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer press-scale"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pan, Zoom, Rotate Editor for selected slot */}
            <div className="p-4 rounded-[20px] bg-white/45 border border-white/60 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[15px] font-bold text-[#0F2544]">
                  Atur Posisi: {BG_SLOT_META[activeSlot].label}
                </p>
                <div className="flex items-center gap-1 p-1 rounded-full bg-[#0F2544]/[0.07]">
                  {(
                    [
                      { key: 'mobile', label: 'HP', icon: Smartphone },
                      { key: 'desktop', label: 'Laptop', icon: Monitor },
                      { key: 'a4', label: 'A4', icon: FileText },
                    ] as const
                  ).map((f) => {
                    const Icon = f.icon;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setPreviewFrame(f.key)}
                        className={`min-h-[34px] px-3 rounded-full text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                          previewFrame === f.key
                            ? 'bg-white text-[#0F2544] shadow-sm'
                            : 'text-[#4A5D75]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{f.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {!activePhoto ? (
                <p className="text-[14px] text-[#52637A] leading-relaxed">
                  Belum ada foto khusus untuk <strong>{BG_SLOT_META[activeSlot].label}</strong>.
                  Saat ini memakai latar gradasi bawaan <strong>{activePreset.label}</strong>.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="flex justify-center">
                    <div
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      className={`relative overflow-hidden rounded-[18px] border-2 border-white shadow-md cursor-grab active:cursor-grabbing select-none touch-none ${frameClass}`}
                      style={meshBgStyle}
                    >
                      <img
                        src={activePhoto.dataUrl}
                        alt="Editor posisi foto"
                        draggable={false}
                        className="w-full h-full object-cover pointer-events-none"
                        style={photoPreviewStyle}
                      />
                      <span className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-[#09182E]/55 text-white text-[13px] whitespace-nowrap">
                        Geser foto
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <SliderRow
                      label="Geser Kiri–Kanan"
                      value={activeTransform.x}
                      min={-100}
                      max={100}
                      unit="%"
                      onChange={(v) => updateTransform(activeSlot, { x: v })}
                    />
                    <SliderRow
                      label="Geser Atas–Bawah"
                      value={activeTransform.y}
                      min={-100}
                      max={100}
                      unit="%"
                      onChange={(v) => updateTransform(activeSlot, { y: v })}
                    />
                    <SliderRow
                      label="Perbesar (Zoom)"
                      value={activeTransform.zoom}
                      min={1}
                      max={2.5}
                      step={0.05}
                      unit="×"
                      onChange={(v) => updateTransform(activeSlot, { zoom: v })}
                    />
                    <SliderRow
                      label="Putar Foto"
                      value={activeTransform.rotate}
                      min={-180}
                      max={180}
                      step={1}
                      unit="°"
                      onChange={(v) => updateTransform(activeSlot, { rotate: v })}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => updateTransform(activeSlot, { ...DEFAULT_PHOTO_TRANSFORM })}
                    className="min-h-[38px] px-3.5 rounded-full bg-white/75 border border-white text-[13px] font-semibold text-[#0F2544] cursor-pointer"
                  >
                    Pusatkan ulang foto
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* 3. Pengaturan Efek Kaca & Foto */}
          <section className="ios-card-form p-5 sm:p-6 space-y-4">
            <h3 className="text-[18px] font-bold text-[#0F2544]">Efek Kaca &amp; Penyesuaian Warna</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SliderRow
                label="Blur Foto Latar"
                value={draftConfig.photoBlur}
                min={0}
                max={30}
                unit=" px"
                onChange={(v) => setDraftConfig((prev) => ({ ...prev, photoBlur: v }))}
              />
              <SliderRow
                label="Kecerahan Foto"
                value={draftConfig.brightness}
                min={50}
                max={150}
                unit="%"
                onChange={(v) => setDraftConfig((prev) => ({ ...prev, brightness: v }))}
              />
              <SliderRow
                label="Saturasi Warna"
                value={draftConfig.saturation}
                min={40}
                max={180}
                unit="%"
                onChange={(v) => setDraftConfig((prev) => ({ ...prev, saturation: v }))}
              />
              <SliderRow
                label="Lapisan Gelap Kontras"
                value={draftConfig.overlayDarkness}
                min={0}
                max={70}
                unit="%"
                onChange={(v) => setDraftConfig((prev) => ({ ...prev, overlayDarkness: v }))}
              />
              <SliderRow
                label="Blur Kaca Kartu"
                value={draftConfig.glassBlur}
                min={4}
                max={40}
                unit=" px"
                onChange={(v) => setDraftConfig((prev) => ({ ...prev, glassBlur: v }))}
              />
              <SliderRow
                label="Opasitas Kaca Kartu"
                value={draftConfig.glassOpacity}
                min={20}
                max={85}
                unit="%"
                onChange={(v) => setDraftConfig((prev) => ({ ...prev, glassOpacity: v }))}
              />
              <SliderRow
                label="Kebulatan Sudut Kartu"
                value={draftConfig.cardRadius}
                min={14}
                max={36}
                unit=" px"
                onChange={(v) => setDraftConfig((prev) => ({ ...prev, cardRadius: v }))}
              />
              <SliderRow
                label="Opasitas Kartu PDF"
                value={draftConfig.pdfCardOpacity}
                min={45}
                max={96}
                unit="%"
                onChange={(v) => setDraftConfig((prev) => ({ ...prev, pdfCardOpacity: v }))}
              />
            </div>
          </section>
        </div>

        {/* Right: Sticky Side-by-Side Preview (HP & A4) */}
        <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-24">
          <section className="ios-card p-5 space-y-4">
            <h3 className="text-[17px] font-bold text-[#0F2544]">Pratinjau HP &amp; A4</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              {/* Mobile Portal Preview */}
              <div className="space-y-2">
                <p className="text-[13px] font-semibold text-[#52637A] text-center">Layar HP Anggota</p>
                <div
                  className="mx-auto w-[178px] aspect-[9/17] rounded-[26px] border-2 border-white/80 overflow-hidden shadow-xl relative flex flex-col p-3 gap-2.5"
                  style={meshBgStyle}
                >
                  {draftPhotos.member?.dataUrl && (
                    <img
                      src={draftPhotos.member.dataUrl}
                      alt="Pratinjau HP"
                      className="absolute inset-0 w-full h-full object-cover"
                      style={{
                        filter: `blur(${Math.min(18, draftConfig.photoBlur)}px) brightness(${draftConfig.brightness}%) saturate(${draftConfig.saturation}%)`,
                      }}
                    />
                  )}
                  <div
                    className="absolute inset-0"
                    style={{ backgroundColor: `rgba(9, 24, 46, ${draftConfig.overlayDarkness / 140})` }}
                  />
                  <div className="relative z-10 flex items-center gap-2">
                    <BrandLogo size="sm" />
                    <span className="text-[13px] font-bold text-[#0F2544] bg-white/65 px-2 py-0.5 rounded-full truncate">
                      Portal IFL
                    </span>
                  </div>
                  <div
                    className="relative z-10 p-3 text-white border border-white/25"
                    style={{
                      backgroundColor: 'rgba(15, 37, 68, 0.62)',
                      borderRadius: `${Math.max(12, Math.min(24, draftConfig.cardRadius * 0.72))}px`,
                    }}
                  >
                    <p className="text-[13px] text-[#5EEAD4] font-semibold">Beranda</p>
                    <p className="text-[15px] font-bold leading-tight mt-0.5">Alya R.</p>
                    <p className="text-[13px] text-white/80 mt-0.5">85 / 100</p>
                  </div>
                  <div
                    className="relative z-10 p-3 border border-white/65 flex-1"
                    style={{
                      backgroundColor: `rgba(255, 255, 255, ${draftConfig.glassOpacity / 100})`,
                      borderRadius: `${Math.max(12, Math.min(24, draftConfig.cardRadius * 0.72))}px`,
                    }}
                  >
                    <p className="text-[13px] font-bold text-[#0F2544]">Nilai Teman</p>
                    <div className="mt-2 h-2 w-full rounded-full bg-[#0F2544]/10 overflow-hidden">
                      <div
                        className="h-full w-3/4 rounded-full"
                        style={{ backgroundColor: activeAccent.main }}
                      />
                    </div>
                    <div
                      className="mt-3 py-1.5 rounded-full text-center text-[13px] font-semibold text-white"
                      style={{ backgroundColor: activeAccent.main }}
                    >
                      Buka
                    </div>
                  </div>
                </div>
              </div>

              {/* A4 PDF Preview */}
              <div className="space-y-2">
                <p className="text-[13px] font-semibold text-[#52637A] text-center">Halaman A4 PDF</p>
                <div
                  className="mx-auto w-[178px] aspect-[210/297] rounded-[14px] border-2 border-white/80 overflow-hidden shadow-xl relative flex flex-col justify-between p-3"
                  style={meshBgStyle}
                >
                  {(draftPhotos.pdf_cover?.dataUrl || draftPhotos.pdf_page?.dataUrl) && (
                    <img
                      src={draftPhotos.pdf_cover?.dataUrl || draftPhotos.pdf_page?.dataUrl}
                      alt="Pratinjau A4"
                      className="absolute inset-0 w-full h-full object-cover"
                      style={{
                        filter: `brightness(${draftConfig.brightness}%) saturate(${draftConfig.saturation}%)`,
                      }}
                    />
                  )}
                  <div className="absolute inset-0 bg-white/30" />
                  <div className="relative z-10 space-y-1.5">
                    <BrandLogo size="sm" />
                    <p className="text-[13px] font-bold text-[#0F2544] leading-tight">
                      Raport Anggota
                    </p>
                    <div
                      className="h-1 w-9 rounded-full"
                      style={{ backgroundColor: activeAccent.main }}
                    />
                  </div>
                  <div
                    className="relative z-10 p-2.5 border border-white/80 space-y-1.5 shadow-sm"
                    style={{
                      backgroundColor: `rgba(255, 255, 255, ${draftConfig.pdfCardOpacity / 100})`,
                      borderRadius: `${Math.max(10, Math.min(20, draftConfig.cardRadius * 0.6))}px`,
                    }}
                  >
                    <div className="h-2 w-2/3 rounded-full bg-[#0F2544]/20" />
                    <div className="h-2 w-full rounded-full bg-[#0F2544]/12" />
                    <div className="h-2 w-4/5 rounded-full bg-[#0F2544]/12" />
                    <div
                      className="h-5 w-full rounded-[8px] mt-1"
                      style={{ backgroundColor: 'rgba(15, 37, 68, 0.84)' }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* PDF Sample Preview Modal */}
      <Modal
        open={Boolean(pdfPreviewUrl)}
        onClose={() => {
          if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
          setPdfPreviewUrl(null);
        }}
        title="Contoh PDF Raport (Draf Tampilan)"
        size="4xl"
        fullHeight
        noBodyPadding
      >
        {pdfPreviewUrl && (
          <iframe
            title="Contoh PDF Tampilan"
            src={pdfPreviewUrl}
            className="w-full h-full min-h-[60dvh] bg-[#E2E8F0] block"
          />
        )}
      </Modal>
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (next: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[14px]">
        <span className="font-semibold text-[#334E68]">{label}</span>
        <span className="font-mono font-bold text-[#0B6B63] tabular-nums">
          {Number.isInteger(step) ? value : value.toFixed(2)}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#0D9488] cursor-pointer"
      />
    </div>
  );
}
