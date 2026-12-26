import {
  Monitor,
  Palette,
  RotateCcw,
  Save,
  Smartphone,
  Type,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_PORTAL_URL } from '../../lib/constants';
import {
  ACCENT_PALETTES,
  MESH_PRESETS,
  type AccentKey,
  type PresetKey,
} from '../../lib/appearanceTypes';
import {
  DEFAULT_EMAIL_INVITATION_COPY,
  DEFAULT_EMAIL_RAPORT_COPY,
  DEFAULT_EMAIL_REMINDER_COPY,
  EMAIL_LAYOUT_OPTIONS,
  EMAIL_PLACEHOLDERS,
  resetEmailSettings,
  saveEmailSettings,
  type EmailLayoutStyle,
  type EmailSettingsDoc,
  type EmailTemplateCopy,
  type EmailTemplateKind,
  type EmailThemeConfig,
} from '../../lib/emailConfig';
import { formatReadableError } from '../../lib/firebase';
import {
  buildInvitationEmail,
  buildRaportPublishedEmail,
  buildReminderEmail,
} from '../../lib/gmailService';
import type { AdminMember } from '../../lib/types';
import { ConfirmModal } from '../ConfirmModal';

interface AdminEmailTemplateEditorProps {
  settings: EmailSettingsDoc;
  sampleMember: AdminMember;
  periodName: string;
  deadline?: string;
  portalUrl: string;
  initialKind?: EmailTemplateKind;
  onSaved: (next: EmailSettingsDoc) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const KIND_TABS: Array<{ key: EmailTemplateKind; label: string }> = [
  { key: 'invitation', label: 'Email Kode Akses' },
  { key: 'raport', label: 'Email Raport Terbit' },
  { key: 'reminder', label: 'Email Pengingat' },
];

type CopyFieldKey = Exclude<keyof EmailTemplateCopy, 'showCodeBox'>;

function cloneSettings(s: EmailSettingsDoc): EmailSettingsDoc {
  return {
    theme: { ...s.theme },
    invitation: { ...s.invitation },
    raport: { ...s.raport },
    reminder: { ...s.reminder },
  };
}

function LayoutThumbnail({ style }: { style: EmailLayoutStyle }) {
  if (style === 'glass') {
    return (
      <div className="h-12 w-full rounded-lg bg-gradient-to-br from-[#CBEBEC] via-[#E4F2F8] to-[#D9ECFF] p-1.5 flex flex-col gap-1 border border-[#0F2544]/10">
        <div className="h-2 w-12 rounded-full bg-white/85" />
        <div className="h-4 w-full rounded-md bg-gradient-to-r from-[#0C1F3A] to-[#0B6B63]" />
        <div className="flex-1 w-full rounded-md bg-white/90" />
      </div>
    );
  }
  if (style === 'clean') {
    return (
      <div className="h-12 w-full rounded-lg bg-[#F4F7FA] p-1.5 flex flex-col border border-[#CBD5E1]">
        <div className="h-1.5 w-full rounded-t-sm bg-[#0D9488]" />
        <div className="flex-1 w-full rounded-b-sm bg-white border border-t-0 border-[#E2E8F0] p-1 flex flex-col gap-1">
          <div className="h-1.5 w-10 rounded bg-[#0F2544]/75" />
          <div className="h-1.5 w-14 rounded bg-[#CBD5E1]" />
        </div>
      </div>
    );
  }
  if (style === 'navy_header') {
    return (
      <div className="h-12 w-full rounded-lg bg-[#E2E8F0] p-1.5 flex flex-col border border-[#CBD5E1]">
        <div className="h-5 w-full rounded-t-md bg-[#0C1F3A] px-1.5 flex items-center">
          <div className="h-1.5 w-10 rounded bg-white/85" />
        </div>
        <div className="flex-1 w-full rounded-b-md bg-white px-1.5 py-1 flex items-center">
          <div className="h-1.5 w-12 rounded bg-[#CBD5E1]" />
        </div>
      </div>
    );
  }
  return (
    <div className="h-12 w-full rounded-lg bg-white p-1.5 flex flex-col border border-[#E2E8F0]">
      <div className="h-2.5 w-12 rounded bg-[#0F2544]/80 mb-1" />
      <div className="h-px w-full bg-[#E2E8F0] mb-1" />
      <div className="h-1.5 w-full rounded bg-[#CBD5E1] mb-1" />
      <div className="h-1.5 w-2/3 rounded bg-[#E2E8F0]" />
    </div>
  );
}

export function AdminEmailTemplateEditor({
  settings,
  sampleMember,
  periodName,
  deadline = '',
  portalUrl,
  initialKind = 'invitation',
  onSaved,
  onNotify,
}: AdminEmailTemplateEditorProps) {
  const [draft, setDraft] = useState<EmailSettingsDoc>(() => cloneSettings(settings));
  const [baseline, setBaseline] = useState<EmailSettingsDoc>(() => cloneSettings(settings));
  const [activeKind, setActiveKind] = useState<EmailTemplateKind>(initialKind);
  const [editorPane, setEditorPane] = useState<'theme' | 'copy'>('theme');
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [focusedField, setFocusedField] = useState<CopyFieldKey>('body');

  const fieldRefs = useRef<Partial<Record<CopyFieldKey, HTMLInputElement | HTMLTextAreaElement | null>>>({});

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(baseline),
    [draft, baseline]
  );

  useEffect(() => {
    setActiveKind(initialKind);
  }, [initialKind]);

  useEffect(() => {
    if (isDirty) return;
    setDraft(cloneSettings(settings));
    setBaseline(cloneSettings(settings));
  }, [settings, isDirty]);

  const currentCopy = draft[activeKind];

  const updateTheme = <K extends keyof EmailThemeConfig>(
    key: K,
    value: EmailThemeConfig[K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      theme: { ...prev.theme, [key]: value },
    }));
  };

  const updateCopy = <K extends keyof EmailTemplateCopy>(
    key: K,
    value: EmailTemplateCopy[K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      [activeKind]: { ...prev[activeKind], [key]: value },
    }));
  };

  const handleResetActiveCopy = () => {
    const def =
      activeKind === 'invitation'
        ? DEFAULT_EMAIL_INVITATION_COPY
        : activeKind === 'raport'
          ? DEFAULT_EMAIL_RAPORT_COPY
          : DEFAULT_EMAIL_REMINDER_COPY;
    setDraft((prev) => ({ ...prev, [activeKind]: { ...def } }));
    onNotify('success', 'Teks email dikembalikan ke bawaan. Klik Simpan untuk menerapkan.');
  };

  const handleInsertPlaceholder = (token: string) => {
    const key = focusedField;
    const el = fieldRefs.current[key];
    const currentValue = String(currentCopy[key] ?? '');

    if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = currentValue.slice(0, start) + token + currentValue.slice(end);
      updateCopy(key, next);
      requestAnimationFrame(() => {
        el.focus();
        const pos = start + token.length;
        el.setSelectionRange(pos, pos);
      });
      return;
    }

    updateCopy(key, `${currentValue}${token}`);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await saveEmailSettings(draft);
      setDraft(cloneSettings(saved));
      setBaseline(cloneSettings(saved));
      onSaved(saved);
      onNotify('success', 'Template dan tulisan email berhasil disimpan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmResetAll = async () => {
    setResetting(true);
    try {
      const defaults = await resetEmailSettings();
      setDraft(cloneSettings(defaults));
      setBaseline(cloneSettings(defaults));
      onSaved(defaults);
      setConfirmReset(false);
      onNotify('success', 'Semua template dan tulisan email dikembalikan ke bawaan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setResetting(false);
    }
  };

  const preview = useMemo(() => {
    const safeUrl = portalUrl.trim() || DEFAULT_PORTAL_URL;
    if (activeKind === 'raport') {
      return buildRaportPublishedEmail({
        member: sampleMember,
        snapshot: {
          version: 1,
          finalScore: 87.5,
          grade: 'A',
          periodName,
        },
        portalUrl: safeUrl,
        periodName,
        emailSettings: draft,
      });
    }
    if (activeKind === 'reminder') {
      return buildReminderEmail({
        member: sampleMember,
        periodName,
        deadline: deadline || new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
        remaining: 2,
        total: 5,
        appUrl: safeUrl,
        emailSettings: draft,
      });
    }
    return buildInvitationEmail(sampleMember, safeUrl, periodName, draft, deadline);
  }, [activeKind, sampleMember, portalUrl, periodName, deadline, draft]);

  const setRef = (key: CopyFieldKey) => (el: HTMLInputElement | HTMLTextAreaElement | null) => {
    fieldRefs.current[key] = el;
  };

  return (
    <div className="space-y-4">
      {/* Header bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="tablist">
          {KIND_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={activeKind === t.key}
              onClick={() => setActiveKind(t.key)}
              className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeKind === t.key
                  ? 'bg-[#0F2544] text-white shadow-sm'
                  : 'bg-[#F1F5F9] text-[#334E68] hover:bg-[#E2E8F0]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving || resetting}
            onClick={() => setConfirmReset(true)}
            className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#334E68] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Bawaan</span>
          </button>
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={handleSave}
            className="min-h-[38px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : isDirty ? 'Simpan Template' : 'Tersimpan'}</span>
          </button>
        </div>
      </div>

      {/* Main 2-column grid: Controls | Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Controls */}
        <div className="xl:col-span-6 space-y-4">
          <div className="inline-flex rounded-xl bg-[#EEF2F7] p-1 border border-[#DCE3EC]">
            <button
              type="button"
              onClick={() => setEditorPane('theme')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                editorPane === 'theme'
                  ? 'bg-white text-[#0F2544] shadow-sm'
                  : 'text-[#4A607A] hover:text-[#0F2544]'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>Tampilan &amp; Template</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorPane('copy')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                editorPane === 'copy'
                  ? 'bg-white text-[#0F2544] shadow-sm'
                  : 'text-[#4A607A] hover:text-[#0F2544]'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>Tulisan Email</span>
            </button>
          </div>

          {editorPane === 'theme' ? (
            <div className="space-y-5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-4 sm:p-5">
              {/* Layout styles */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#0F2544]">Gaya Template Email</p>
                <div className="grid grid-cols-2 gap-2.5">
                  {EMAIL_LAYOUT_OPTIONS.map((opt) => {
                    const selected = draft.theme.layoutStyle === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => updateTheme('layoutStyle', opt.key)}
                        className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                          selected
                            ? 'bg-white border-[#0D9488] ring-2 ring-[#0D9488]/20 shadow-sm'
                            : 'bg-white border-[#DCE3EC] hover:border-[#94A3B8]'
                        }`}
                      >
                        <LayoutThumbnail style={opt.key} />
                        <p className="mt-2 text-xs font-bold text-[#0F2544]">{opt.label}</p>
                        <p className="text-[11px] text-[#64748B] leading-snug mt-0.5">
                          {opt.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color preset (reused from web appearance) */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#0F2544]">Tema Latar (sama seperti web)</p>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {(Object.keys(MESH_PRESETS) as PresetKey[]).map((key) => {
                    const preset = MESH_PRESETS[key];
                    const active = draft.theme.preset === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => updateTheme('preset', key)}
                        className={`p-1.5 rounded-xl border text-center cursor-pointer transition-all ${
                          active
                            ? 'bg-white border-[#0D9488] ring-2 ring-[#0D9488]/25'
                            : 'bg-white border-[#DCE3EC] hover:border-[#94A3B8]'
                        }`}
                      >
                        <span
                          className="block h-7 w-full rounded-lg"
                          style={{ background: preset.swatch }}
                        />
                        <span className="mt-1 block text-[10px] font-semibold text-[#334E68] truncate">
                          {preset.label.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Accent palette */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#0F2544]">Warna Aksen &amp; Tombol</p>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {(Object.keys(ACCENT_PALETTES) as AccentKey[]).map((key) => {
                    const acc = ACCENT_PALETTES[key];
                    const active = draft.theme.accent === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => updateTheme('accent', key)}
                        className={`p-1.5 rounded-xl border text-center cursor-pointer transition-all ${
                          active
                            ? 'bg-white border-[#0F2544] ring-2 ring-[#0F2544]/20'
                            : 'bg-white border-[#DCE3EC] hover:border-[#94A3B8]'
                        }`}
                      >
                        <span
                          className="block h-6 w-full rounded-lg"
                          style={{ backgroundColor: acc.main }}
                        />
                        <span className="mt-1 block text-[10px] font-semibold text-[#334E68] truncate">
                          {acc.label.replace(' IFL', '')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Border radius slider */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0F2544]">Sudut Kartu</span>
                  <span className="font-mono text-[#4A607A]">{draft.theme.borderRadius}px</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={32}
                  value={draft.theme.borderRadius}
                  onChange={(e) => updateTheme('borderRadius', Number(e.target.value))}
                  className="w-full accent-[#0D9488]"
                />
              </div>

              {/* Visibility toggles */}
              <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
                <p className="text-xs font-bold text-[#0F2544]">Elemen yang Ditampilkan</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#334E68]">
                  <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.theme.showHeaderPill}
                      onChange={(e) => updateTheme('showHeaderPill', e.target.checked)}
                      className="rounded accent-[#0D9488]"
                    />
                    <span>Bilah header atas</span>
                  </label>
                  <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.theme.showBrandBadge}
                      onChange={(e) => updateTheme('showBrandBadge', e.target.checked)}
                      className="rounded accent-[#0D9488]"
                    />
                    <span>Lencana singkat ({draft.theme.brandBadgeText || 'IFL'})</span>
                  </label>
                  <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentCopy.showCodeBox}
                      onChange={(e) => updateCopy('showCodeBox', e.target.checked)}
                      className="rounded accent-[#0D9488]"
                    />
                    <span>Kotak kode akses di email ini</span>
                  </label>
                  <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.theme.showCopyButton}
                      onChange={(e) => updateTheme('showCopyButton', e.target.checked)}
                      className="rounded accent-[#0D9488]"
                    />
                    <span>Tombol salin kode</span>
                  </label>
                  <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.theme.showProfileInfo}
                      onChange={(e) => updateTheme('showProfileInfo', e.target.checked)}
                      className="rounded accent-[#0D9488]"
                    />
                    <span>Dept/Divisi/Jabatan (kode akses)</span>
                  </label>
                  <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.theme.showScoreSummary}
                      onChange={(e) => updateTheme('showScoreSummary', e.target.checked)}
                      className="rounded accent-[#0D9488]"
                    />
                    <span>Ringkasan nilai (email raport)</span>
                  </label>
                </div>
              </div>

              {/* Header & Footer branding text */}
              <div className="space-y-3 pt-2 border-t border-[#E2E8F0]">
                <p className="text-xs font-bold text-[#0F2544]">Header &amp; Footer (berlaku untuk semua email)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#4A607A] mb-1">
                      Lencana
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      value={draft.theme.brandBadgeText}
                      onChange={(e) => updateTheme('brandBadgeText', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[#4A607A] mb-1">
                      Judul Portal
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={draft.theme.brandTitle}
                      onChange={(e) => updateTheme('brandTitle', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#4A607A] mb-1">
                      Label Kanan Header
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={draft.theme.headerRightText}
                      onChange={(e) => updateTheme('headerRightText', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#4A607A] mb-1">
                      Baris Bawah Hero
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={draft.theme.heroBadgeText}
                      onChange={(e) => updateTheme('heroBadgeText', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4A607A] mb-1">
                    Salam Penutup Footer
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={draft.theme.footerGreeting}
                    onChange={(e) => updateTheme('footerGreeting', e.target.value)}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4A607A] mb-1">
                    Catatan Footer (Enter untuk baris baru)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={draft.theme.footerSub}
                    onChange={(e) => updateTheme('footerSub', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-4 sm:p-5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] text-[#4A607A] leading-relaxed">
                  Gunakan <span className="font-mono font-semibold">**tebal**</span> untuk menebalkan kata. Klik variabel di bawah untuk menyisipkan ke kolom yang sedang dipilih.
                </p>
                <button
                  type="button"
                  onClick={handleResetActiveCopy}
                  className="text-[11px] font-semibold text-[#0D9488] hover:underline whitespace-nowrap cursor-pointer shrink-0"
                >
                  Reset teks ini
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {EMAIL_PLACEHOLDERS[activeKind].map((ph) => (
                  <button
                    key={ph.token}
                    type="button"
                    onClick={() => handleInsertPlaceholder(ph.token)}
                    title={`Sisipkan ${ph.label}`}
                    className="px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] hover:border-[#0D9488] hover:text-[#0B6B63] text-[11px] font-mono text-[#0F2544] cursor-pointer transition-colors"
                  >
                    {ph.token}
                  </button>
                ))}
              </div>

              <div className="space-y-2.5 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                    Subjek Email
                  </label>
                  <input
                    ref={setRef('subject')}
                    type="text"
                    maxLength={180}
                    value={currentCopy.subject}
                    onFocus={() => setFocusedField('subject')}
                    onChange={(e) => updateCopy('subject', e.target.value)}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                      Label Atas Hero
                    </label>
                    <input
                      ref={setRef('kicker')}
                      type="text"
                      maxLength={100}
                      value={currentCopy.kicker}
                      onFocus={() => setFocusedField('kicker')}
                      onChange={(e) => updateCopy('kicker', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                      Judul Besar Hero
                    </label>
                    <input
                      ref={setRef('title')}
                      type="text"
                      maxLength={120}
                      value={currentCopy.title}
                      onFocus={() => setFocusedField('title')}
                      onChange={(e) => updateCopy('title', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                    Subjudul Hero
                  </label>
                  <input
                    ref={setRef('lead')}
                    type="text"
                    maxLength={240}
                    value={currentCopy.lead}
                    onFocus={() => setFocusedField('lead')}
                    onChange={(e) => updateCopy('lead', e.target.value)}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                    Sapaan Pembuka
                  </label>
                  <input
                    ref={setRef('greeting')}
                    type="text"
                    maxLength={140}
                    value={currentCopy.greeting}
                    onFocus={() => setFocusedField('greeting')}
                    onChange={(e) => updateCopy('greeting', e.target.value)}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                    Isi Pesan Utama
                  </label>
                  <textarea
                    ref={setRef('body')}
                    rows={4}
                    maxLength={1500}
                    value={currentCopy.body}
                    onFocus={() => setFocusedField('body')}
                    onChange={(e) => updateCopy('body', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544] leading-relaxed"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                      Label Kotak Kode
                    </label>
                    <input
                      ref={setRef('codeLabel')}
                      type="text"
                      maxLength={100}
                      value={currentCopy.codeLabel}
                      onFocus={() => setFocusedField('codeLabel')}
                      onChange={(e) => updateCopy('codeLabel', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                      Label Tombol Salin
                    </label>
                    <input
                      ref={setRef('copyButtonLabel')}
                      type="text"
                      maxLength={40}
                      value={currentCopy.copyButtonLabel}
                      onFocus={() => setFocusedField('copyButtonLabel')}
                      onChange={(e) => updateCopy('copyButtonLabel', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                    Catatan Di Bawah Kode
                  </label>
                  <input
                    ref={setRef('codeNote')}
                    type="text"
                    maxLength={240}
                    value={currentCopy.codeNote}
                    onFocus={() => setFocusedField('codeNote')}
                    onChange={(e) => updateCopy('codeNote', e.target.value)}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                      Label Tombol Utama (CTA)
                    </label>
                    <input
                      ref={setRef('ctaLabel')}
                      type="text"
                      maxLength={60}
                      value={currentCopy.ctaLabel}
                      onFocus={() => setFocusedField('ctaLabel')}
                      onChange={(e) => updateCopy('ctaLabel', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334E68] mb-1">
                      Teks Tautan Cadangan
                    </label>
                    <input
                      ref={setRef('fallbackLinkNote')}
                      type="text"
                      maxLength={160}
                      value={currentCopy.fallbackLinkNote}
                      onFocus={() => setFocusedField('fallbackLinkNote')}
                      onChange={(e) => updateCopy('fallbackLinkNote', e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F2544]"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Live Preview */}
        <div className="xl:col-span-6 xl:sticky xl:top-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#0F2544]">Pratinjau Langsung</p>
            <div className="inline-flex rounded-lg bg-[#EEF2F7] p-0.5 border border-[#DCE3EC]">
              <button
                type="button"
                onClick={() => setPreviewMode('desktop')}
                className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  previewMode === 'desktop' ? 'bg-white text-[#0F2544] shadow-sm' : 'text-[#64748B]'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('mobile')}
                className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  previewMode === 'mobile' ? 'bg-white text-[#0F2544] shadow-sm' : 'text-[#64748B]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>HP</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[#DCE3EC] bg-[#E8EEF5] p-3 space-y-2">
            <div className="rounded-lg bg-white px-3 py-2 border border-[#DCE3EC] text-[11px] text-[#334E68] truncate">
              <strong className="text-[#0F2544]">Subjek:</strong> {preview.subject}
            </div>
            <div className="flex justify-center">
              <iframe
                title="Pratinjau Template Email"
                sandbox=""
                srcDoc={preview.htmlBody}
                className={`h-[560px] rounded-xl bg-white border border-[#DCE3EC] block transition-all ${
                  previewMode === 'mobile' ? 'w-[360px] max-w-full' : 'w-full'
                }`}
              />
            </div>
          </div>
          {isDirty && (
            <p className="text-[11px] font-medium text-[#B45309]">
              Ada perubahan yang belum disimpan. Klik <strong>Simpan Template</strong> sebelum mengirim email.
            </p>
          )}
        </div>
      </div>

      <ConfirmModal
        open={confirmReset}
        title="Reset Semua Template Email?"
        description="Tampilan dan seluruh tulisan untuk email kode akses, raport terbit, dan pengingat akan dikembalikan ke bawaan aplikasi."
        confirmLabel="Ya, Reset ke Bawaan"
        danger
        loading={resetting}
        onConfirm={handleConfirmResetAll}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}
