import {
  FileText,
  Image as ImageIcon,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { useBranding } from '../../lib/BrandingContext';
import { useCopy } from '../../lib/CopyContext';
import {
  COPY_FIELDS,
  COPY_GROUPS,
  DEFAULT_COPY_MAP,
  type CopyGroupId,
} from '../../lib/copyDefaults';
import { resetSiteCopy, saveSiteCopy } from '../../lib/copyService';
import { formatReadableError } from '../../lib/firebase';
import { saveAppBranding } from '../../lib/raportService';
import {
  compressLogoFileToDataUrl,
  DEFAULT_BRANDING,
  DEFAULT_LOGO_CONFIG,
  resolveLogoDisplayConfig,
} from '../../lib/raportUtils';
import type { LogoBg, LogoFit, LogoShape } from '../../lib/types';
import { BrandLogo } from '../BrandLogo';
import { ConfirmModal } from '../ConfirmModal';

interface AdminCopyTabProps {
  periodName: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function AdminCopyTab({ periodName, onNotify }: AdminCopyTabProps) {
  const { branding, setBrandingLocal } = useBranding();
  const { copy, setCopyLocal } = useCopy();

  // Branding state (logo + org name)
  const [orgName, setOrgName] = useState(branding.organizationName || DEFAULT_BRANDING.organizationName);
  const [logoDataUrl, setLogoDataUrl] = useState(branding.logoDataUrl || '');
  const [logoShape, setLogoShape] = useState<LogoShape>(DEFAULT_LOGO_CONFIG.shape);
  const [logoFit, setLogoFit] = useState<LogoFit>(DEFAULT_LOGO_CONFIG.fit);
  const [logoBg, setLogoBg] = useState<LogoBg>(DEFAULT_LOGO_CONFIG.bg);
  const [savingBrand, setSavingBrand] = useState(false);

  // Copy texts state
  const [draft, setDraft] = useState<Record<string, string>>(copy);
  const [activeGroup, setActiveGroup] = useState<CopyGroupId>('identitas');
  const [query, setQuery] = useState('');
  const [savingCopy, setSavingCopy] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [resettingAll, setResettingAll] = useState(false);

  useEffect(() => {
    const cfg = resolveLogoDisplayConfig(branding);
    setOrgName(branding.organizationName || DEFAULT_BRANDING.organizationName);
    setLogoDataUrl(branding.logoDataUrl || '');
    setLogoShape(cfg.shape);
    setLogoFit(cfg.fit);
    setLogoBg(cfg.bg);
  }, [branding]);

  useEffect(() => {
    setDraft(copy);
  }, [copy]);

  const modifiedCount = useMemo(
    () =>
      COPY_FIELDS.filter(
        (f) => (draft[f.key] ?? f.defaultValue).trim() !== f.defaultValue
      ).length,
    [draft]
  );

  const visibleFields = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return COPY_FIELDS.filter(
        (f) =>
          f.label.toLowerCase().includes(q) ||
          f.key.toLowerCase().includes(q) ||
          (draft[f.key] ?? f.defaultValue).toLowerCase().includes(q) ||
          (f.hint ?? '').toLowerCase().includes(q)
      );
    }
    return COPY_FIELDS.filter((f) => f.group === activeGroup);
  }, [query, activeGroup, draft]);

  const currentGroupDef = COPY_GROUPS.find((g) => g.id === activeGroup) ?? COPY_GROUPS[0];

  const handleUploadLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressLogoFileToDataUrl(file);
      setLogoDataUrl(compressed);
      onNotify('success', 'Logo dimuat. Tekan "Simpan Identitas" agar berlaku ke seluruh portal.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const handleSaveIdentity = async () => {
    const cleanOrg = orgName.trim() || DEFAULT_BRANDING.organizationName;
    setSavingBrand(true);
    try {
      const existingCfg = resolveLogoDisplayConfig(branding);
      const next = {
        logoDataUrl,
        organizationName: cleanOrg,
        logoShape,
        logoFit,
        logoPadding: existingCfg.padding,
        logoBg,
        logoPdfSize: existingCfg.pdfSize,
        logoPdfAlign: existingCfg.pdfAlign,
        logoShowInPdfHeader: existingCfg.showInPdfHeader,
      };
      await saveAppBranding(next);
      setBrandingLocal(next);
      onNotify('success', 'Nama organisasi dan logo berhasil disimpan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingBrand(false);
    }
  };

  const handleSaveCopy = async () => {
    setSavingCopy(true);
    try {
      const saved = await saveSiteCopy(draft);
      setCopyLocal(saved);
      setDraft(saved);
      onNotify('success', 'Seluruh teks & judul berhasil disimpan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingCopy(false);
    }
  };

  const handleResetGroup = () => {
    setDraft((prev) => {
      const next = { ...prev };
      for (const f of COPY_FIELDS) {
        if (f.group === activeGroup) {
          next[f.key] = f.defaultValue;
        }
      }
      return next;
    });
    onNotify('success', `Teks pada kelompok "${currentGroupDef.label}" dikembalikan ke awal. Tekan "Simpan Semua Teks" untuk menerapkan.`);
  };

  const handleResetAllConfirmed = async () => {
    setResettingAll(true);
    try {
      const reset = await resetSiteCopy();
      setCopyLocal(reset);
      setDraft(reset);
      setConfirmResetAll(false);
      onNotify('success', 'Seluruh tulisan berhasil dikembalikan ke teks bawaan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setResettingAll(false);
    }
  };

  const previewBranding = {
    logoDataUrl,
    organizationName: orgName,
    logoShape,
    logoFit,
    logoBg,
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="ios-card-navy text-white p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-[14px] font-semibold text-[#5EEAD4]">Teks &amp; Identitas</p>
          <h2 className="mt-1 text-[26px] sm:text-[28px] font-bold tracking-tight leading-tight">
            Ubah nama organisasi, logo, dan semua tulisan
          </h2>
          <p className="mt-2 text-[16px] text-white/85 leading-relaxed">
            Perubahan tersimpan aman dan langsung tampil di portal anggota, halaman masuk, menu, WhatsApp, serta PDF raport.
          </p>
        </div>
        <button
          type="button"
          disabled={savingCopy}
          onClick={handleSaveCopy}
          className="ios-btn ios-btn-primary shrink-0"
        >
          <Save className="w-5 h-5" />
          <span>{savingCopy ? 'Menyimpan...' : 'Simpan Semua Teks'}</span>
        </button>
      </section>

      {/* Identitas Organisasi & Logo */}
      <section className="ios-card-form p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-[14px] bg-[#ECFDF9] text-[#0B6B63] flex items-center justify-center shrink-0">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[18px] font-bold text-[#0F2544]">Nama Organisasi &amp; Logo</h3>
              <p className="text-[14px] text-[#334E68]">Muncul di header, halaman masuk, favicon, dan sampul PDF raport.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={savingBrand}
            onClick={handleSaveIdentity}
            className="ios-btn ios-btn-navy shrink-0"
          >
            <Save className="w-4 h-4" />
            <span>{savingBrand ? 'Menyimpan...' : 'Simpan Identitas'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div>
              <label htmlFor="copy-org-name" className="block text-[14px] font-semibold text-[#0F2544] mb-1.5">
                Nama Organisasi
              </label>
              <input
                id="copy-org-name"
                value={orgName}
                maxLength={160}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="Indonesian Future Leaders"
                className="ios-input"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="ios-btn ios-btn-secondary cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{logoDataUrl ? 'Ganti Logo' : 'Unggah Logo'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadLogo}
                  className="hidden"
                />
              </label>
              {logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setLogoDataUrl('')}
                  className="ios-btn ios-btn-secondary text-[#991B1B]"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Hapus Logo</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[13px] font-semibold text-[#334E68] mb-1">Bentuk</label>
                <select
                  value={logoShape}
                  onChange={(e) => setLogoShape(e.target.value as LogoShape)}
                  className="ios-input min-h-[44px]"
                >
                  <option value="rounded">Membulat</option>
                  <option value="circle">Lingkaran</option>
                  <option value="square">Kotak</option>
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-semibold text-[#334E68] mb-1">Isian Gambar</label>
                <select
                  value={logoFit}
                  onChange={(e) => setLogoFit(e.target.value as LogoFit)}
                  className="ios-input min-h-[44px]"
                >
                  <option value="contain">Utuh (Contain)</option>
                  <option value="cover">Penuh (Cover)</option>
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-semibold text-[#334E68] mb-1">Latar Logo</label>
                <select
                  value={logoBg}
                  onChange={(e) => setLogoBg(e.target.value as LogoBg)}
                  className="ios-input min-h-[44px]"
                >
                  <option value="white">Putih</option>
                  <option value="transparent">Transparan</option>
                </select>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-[20px] bg-[#0C1F3A] text-white p-5 space-y-3">
            <p className="text-[13px] font-semibold text-[#5EEAD4]">Pratinjau Identitas</p>
            <div className="flex items-center gap-3.5">
              <BrandLogo size="lg" inverted brandingOverride={previewBranding} />
              <div className="min-w-0">
                <p className="text-[14px] text-[#99F6E4] font-semibold truncate">
                  {orgName.trim() || DEFAULT_BRANDING.organizationName}
                </p>
                <p className="text-[18px] font-bold truncate">
                  {draft.app_title || DEFAULT_COPY_MAP.app_title}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Search & Group Selector */}
      <section className="ios-card-form p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-[18px] font-bold text-[#0F2544]">
              Edit Tulisan per Halaman
            </h3>
            <p className="text-[14px] text-[#334E68]">
              {modifiedCount > 0
                ? `${modifiedCount} tulisan telah diubah dari teks bawaan.`
                : 'Semua tulisan saat ini menggunakan teks bawaan.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-none">
              <Search className="w-4 h-4 text-[#334E68] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari tulisan..."
                className="ios-input min-h-[44px] sm:w-60 pl-10"
              />
            </div>
            <button
              type="button"
              onClick={() => setConfirmResetAll(true)}
              className="ios-btn ios-btn-secondary min-h-[44px] text-[14px] text-[#991B1B]"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Kembalikan ke awal</span>
            </button>
          </div>
        </div>

        {/* Group Tabs */}
        {!query.trim() && (
          <div className="flex flex-wrap gap-2">
            {COPY_GROUPS.map((g) => {
              const active = activeGroup === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveGroup(g.id)}
                  className={`min-h-[40px] px-4 rounded-full text-[14px] font-semibold cursor-pointer press-scale border transition-colors ${
                    active
                      ? 'bg-[#0F2544] border-[#0F2544] text-white'
                      : 'bg-white border-[#0F2544]/15 text-[#0F2544] hover:border-[#0B6B63]'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Fields List */}
          <div className="xl:col-span-7 space-y-4">
            {!query.trim() && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#0F2544]/10">
                <div>
                  <h4 className="text-[16px] font-bold text-[#0F2544]">{currentGroupDef.label}</h4>
                  <p className="text-[14px] text-[#334E68]">{currentGroupDef.description}</p>
                </div>
                <button
                  type="button"
                  onClick={handleResetGroup}
                  className="text-[14px] font-semibold text-[#0B6B63] hover:text-[#0F2544] underline underline-offset-4 cursor-pointer"
                >
                  Reset kelompok ini
                </button>
              </div>
            )}

            {visibleFields.length === 0 ? (
              <p className="text-[16px] text-[#334E68] py-8 text-center">
                Tidak ada tulisan yang cocok dengan pencarian &ldquo;{query}&rdquo;.
              </p>
            ) : (
              visibleFields.map((field) => {
                const value = draft[field.key] ?? field.defaultValue;
                const changed = value.trim() !== field.defaultValue;
                return (
                  <div
                    key={field.key}
                    className={`p-4 rounded-[18px] border space-y-2 ${
                      changed ? 'bg-[#ECFDF9] border-[#0D9488]/50' : 'bg-white/80 border-[#0F2544]/12'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor={`copy-field-${field.key}`}
                        className="text-[15px] font-bold text-[#0F2544]"
                      >
                        {field.label}
                      </label>
                      {changed && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, [field.key]: field.defaultValue }))
                          }
                          className="text-[13px] font-semibold text-[#0B6B63] hover:text-[#0F2544] cursor-pointer"
                        >
                          Batal ubah
                        </button>
                      )}
                    </div>
                    {field.multiline ? (
                      <textarea
                        id={`copy-field-${field.key}`}
                        rows={3}
                        maxLength={field.maxLength ?? 500}
                        value={value}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="ios-input py-2.5 min-h-[84px] leading-relaxed"
                      />
                    ) : (
                      <input
                        id={`copy-field-${field.key}`}
                        type="text"
                        maxLength={field.maxLength ?? 200}
                        value={value}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="ios-input"
                      />
                    )}
                    {field.hint && (
                      <p className="text-[13px] text-[#334E68]">{field.hint}</p>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Live Preview Panel */}
          <aside className="xl:col-span-5 space-y-4 xl:sticky xl:top-24">
            <div className="rounded-[22px] bg-[#0C1F3A] text-white p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#5EEAD4]">
                <Sparkles className="w-4 h-4" />
                <p className="text-[14px] font-semibold">Pratinjau Langsung (Web)</p>
              </div>
              <div className="rounded-[16px] bg-white text-[#0F2544] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#0F2544]/10">
                  <div className="flex items-center gap-2 min-w-0">
                    <BrandLogo size="xs" brandingOverride={previewBranding} />
                    <span className="text-[14px] font-bold truncate">
                      {draft.app_title || DEFAULT_COPY_MAP.app_title}
                    </span>
                  </div>
                  <span className="text-[12px] font-semibold text-[#334E68] shrink-0">
                    {draft.nav_logout || DEFAULT_COPY_MAP.nav_logout}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 text-center text-[12px] font-semibold text-[#0F2544]">
                  <span className="py-1 rounded-full bg-[#ECFDF9] text-[#0B6B63] truncate px-1">
                    {draft.nav_home || 'Beranda'}
                  </span>
                  <span className="py-1 truncate px-1">{draft.nav_peer || 'Nilai Teman'}</span>
                  <span className="py-1 truncate px-1">{draft.nav_raters || 'Penilaiku'}</span>
                  <span className="py-1 truncate px-1">{draft.nav_profile || 'Profil Saya'}</span>
                </div>
                <div className="pt-1 space-y-1">
                  <p className="text-[15px] font-bold">
                    {draft.home_greeting || 'Halo, Leaders'}, Nadia
                  </p>
                  <p className="text-[13px] text-[#334E68]">
                    {(draft.home_raters_pending_tpl || '{count} orang belum menilaimu').replace(
                      /\{count\}/gi,
                      '2'
                    )}
                  </p>
                </div>
                <p className="text-[12px] text-[#334E68] pt-2 border-t border-[#0F2544]/10">
                  {draft.member_closing_text || DEFAULT_COPY_MAP.member_closing_text}
                </p>
              </div>
            </div>

            <div className="rounded-[22px] bg-white border border-[#0F2544]/15 p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#0B6B63]">
                <FileText className="w-4 h-4" />
                <p className="text-[14px] font-bold">Pratinjau Langsung (Sampul PDF)</p>
              </div>
              <div className="rounded-[16px] bg-[#F2F2F7] p-4 space-y-2 border border-[#0F2544]/10">
                <p className="text-[12px] font-bold text-[#0B6B63]">
                  {orgName.trim() || DEFAULT_BRANDING.organizationName}
                </p>
                <p className="text-[14px] font-bold text-[#2D435E]">
                  {draft.pdf_doc_title || DEFAULT_COPY_MAP.pdf_doc_title}
                </p>
                <p className="text-[18px] font-bold text-[#0F2544]">Nadia Putri</p>
                <p className="text-[12px] font-semibold text-[#0F2544]">{periodName}</p>
                <div className="pt-2 border-t border-[#0F2544]/12 space-y-1 text-[12px] text-[#2D435E]">
                  <p><strong>{draft.pdf_label_role || 'Jabatan'}:</strong> Staff S&amp;R</p>
                  <p><strong>{draft.pdf_label_department || 'Departemen'}:</strong> Human Resources</p>
                </div>
                <p className="text-[11px] text-[#2D435E] pt-2 border-t border-[#0F2544]/12">
                  {draft.pdf_footer_left || DEFAULT_COPY_MAP.pdf_footer_left}
                </p>
              </div>
            </div>
          </aside>
        </div>

        <div className="pt-4 border-t border-[#0F2544]/10 flex justify-end">
          <button
            type="button"
            disabled={savingCopy}
            onClick={handleSaveCopy}
            className="ios-btn ios-btn-primary"
          >
            <Save className="w-5 h-5" />
            <span>{savingCopy ? 'Menyimpan...' : 'Simpan Semua Teks'}</span>
          </button>
        </div>
      </section>

      <ConfirmModal
        open={confirmResetAll}
        title="Kembalikan semua tulisan ke awal?"
        description="Seluruh teks kustom di portal anggota, halaman masuk, WhatsApp, dan PDF raport akan kembali ke tulisan bawaan."
        confirmLabel="Ya, Kembalikan"
        danger
        loading={resettingAll}
        onCancel={() => setConfirmResetAll(false)}
        onConfirm={handleResetAllConfirmed}
      />
    </div>
  );
}
