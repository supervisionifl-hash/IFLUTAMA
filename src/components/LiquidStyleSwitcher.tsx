import { Check, Layers, Monitor, RotateCcw, Sparkles, Type, Zap } from 'lucide-react';
import {
  DEFAULT_LIQUID_PREFS,
  LIQUID_FONT_ORDER,
  LIQUID_FONTS,
  LIQUID_THEME_ORDER,
  LIQUID_THEMES,
  type LiquidThemePrefs,
} from '../lib/liquidTheme';
import { useLiquidTheme } from '../lib/LiquidThemeContext';

interface LiquidStyleSwitcherProps {
  /** Controlled draft value (used inside AdminAppearanceTab so changes persist only when admin clicks Simpan). */
  value?: LiquidThemePrefs;
  onChange?: (patch: Partial<LiquidThemePrefs>) => void;
  onReset?: () => void;
  /** Optional hint explaining global save behavior in Admin panel. */
  isAdminDraft?: boolean;
}

/**
 * Kontrol untuk berpindah antara tampilan "Klasik" dan tampilan baru "Liquid Glass"
 * (tema, font woff2 Latin, kekuatan kaca, serta mode hemat tanpa blur).
 * Di Pengaturan Admin, perubahan masuk ke draf dan tersimpan ke Firestore (appearance/config)
 * saat admin menekan tombol "Simpan".
 */
export function LiquidStyleSwitcher({
  value,
  onChange,
  onReset,
  isAdminDraft = false,
}: LiquidStyleSwitcherProps) {
  const ctx = useLiquidTheme();
  const prefs = value ?? ctx.prefs;
  const isLiquid = prefs.uiStyle === 'liquid';
  const handlePatch = onChange ?? ctx.updatePrefs;
  const handleReset =
    onReset ??
    (() => {
      handlePatch({ ...DEFAULT_LIQUID_PREFS, uiStyle: 'liquid' });
    });

  const blurPx = prefs.ecoMode ? 0 : Math.round((prefs.glassStrength / 100) * 24);
  const satPct = prefs.ecoMode ? 100 : Math.round(100 + (prefs.glassStrength / 100) * 80);

  return (
    <section className="ios-card p-5 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 lq-accent-text text-[#0B6B63]">
            <Sparkles className="w-4 h-4" />
            <span className="text-[13px] font-semibold">Mode Tampilan Antarmuka</span>
          </div>
          <h3 className="text-[20px] sm:text-[22px] font-bold text-[#0F2544] tracking-tight">
            Klasik vs Liquid Glass (Baru)
          </h3>
          <p className="text-[14px] text-[#334E68] leading-relaxed max-w-2xl">
            {isAdminDraft
              ? 'Pilih gaya tampilan untuk seluruh anggota. Perubahan langsung terlihat sebagai pratinjau, dan baru berlaku global setelah kamu klik "Simpan". Font PDF raport dan perhitungan nilai tidak berubah.'
              : 'Berpindah langsung tanpa mengubah data Firestore, perhitungan nilai, login kode akses, maupun font PDF raport.'}
          </p>
        </div>

        {/* Direct 1-click switcher */}
        <div
          className="inline-grid grid-cols-2 p-1 rounded-full lq-control-track border border-[#0F2544]/15 bg-white/75 shrink-0 self-start"
          role="tablist"
          aria-label="Pilih gaya tampilan"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isLiquid}
            onClick={() => handlePatch({ uiStyle: 'classic' })}
            className={`min-h-[42px] px-4 rounded-full text-[14px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer press-scale transition-all ${
              !isLiquid
                ? 'bg-[#0F2544] text-white shadow-sm lq-option-active'
                : 'text-[#334E68] hover:text-[#0F2544] lq-option-idle'
            }`}
          >
            <Monitor className="w-4 h-4" />
            <span>Klasik</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isLiquid}
            onClick={() => handlePatch({ uiStyle: 'liquid' })}
            className={`min-h-[42px] px-4 rounded-full text-[14px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer press-scale transition-all ${
              isLiquid
                ? 'bg-[#0F2544] text-white shadow-sm lq-option-active'
                : 'text-[#334E68] hover:text-[#0F2544] lq-option-idle'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Liquid Glass</span>
          </button>
        </div>
      </div>

      {/* Detailed Liquid Glass controls */}
      {isLiquid && (
        <div className="pt-5 border-t border-[#0F2544]/12 space-y-6">
          {/* 4 Theme presets */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[14px] font-semibold text-[#0F2544] flex items-center gap-2">
                <Layers className="w-4 h-4" />
                <span>Tema Cahaya</span>
              </p>
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[34px] px-3 rounded-full text-[13px] font-semibold text-[#334E68] hover:text-[#0F2544] lq-option-idle inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Bawaan</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {LIQUID_THEME_ORDER.map((key) => {
                const meta = LIQUID_THEMES[key];
                const selected = prefs.theme === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handlePatch({ theme: key })}
                    className={`p-3 rounded-[20px] border text-left transition-all cursor-pointer press-scale flex flex-col gap-2.5 ${
                      selected
                        ? 'border-[#38BDF8] bg-white/90 lq-choice-active'
                        : 'border-[#0F2544]/12 bg-white/65 hover:bg-white/85 lq-choice-idle'
                    }`}
                  >
                    <div
                      className="w-full h-14 rounded-[14px] border border-white/25 relative overflow-hidden"
                      style={{ background: meta.swatch }}
                    >
                      {selected && (
                        <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white text-[#050914] flex items-center justify-center shadow">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-[#0F2544]">{meta.label}</p>
                      <p className="text-[12px] text-[#334E68] leading-snug mt-0.5">
                        {meta.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 Font options (loads ONLY the selected woff2 Latin font) */}
          <div className="space-y-2.5">
            <p className="text-[14px] font-semibold text-[#0F2544] flex items-center gap-2">
              <Type className="w-4 h-4" />
              <span>Pilihan Font (hanya memuat font terpilih · format woff2 Latin)</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {LIQUID_FONT_ORDER.map((fontKey) => {
                const meta = LIQUID_FONTS[fontKey];
                const selected = prefs.font === fontKey;
                return (
                  <button
                    key={fontKey}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handlePatch({ font: fontKey })}
                    className={`p-3.5 rounded-[18px] border text-left cursor-pointer press-scale transition-all ${
                      selected
                        ? 'border-[#38BDF8] bg-white/90 lq-choice-active'
                        : 'border-[#0F2544]/12 bg-white/65 hover:bg-white/85 lq-choice-idle'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[17px] font-medium text-[#0F2544] tracking-tight"
                        style={{ fontFamily: meta.cssFamily }}
                      >
                        {meta.label}
                      </span>
                      {selected && <Check className="w-4 h-4 lq-accent-text text-[#0B6B63] shrink-0" />}
                    </div>
                    <p className="text-[12px] text-[#334E68] mt-1">{meta.sampleNote}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Glass Strength + Eco Mode */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="p-4 rounded-[20px] border border-[#0F2544]/12 bg-white/65 lq-choice-idle space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[14px]">
                <label htmlFor="lq-glass-strength" className="font-semibold text-[#0F2544]">
                  Kekuatan Kaca
                </label>
                <span className="font-mono text-[13px] font-semibold lq-accent-text text-[#0B6B63] tabular-nums">
                  {prefs.ecoMode ? 'Nonaktif (Mode Hemat)' : `${prefs.glassStrength}% · blur ${blurPx}px · sat ${satPct}%`}
                </span>
              </div>
              <input
                id="lq-glass-strength"
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={prefs.ecoMode}
                value={prefs.glassStrength}
                onChange={(e) => handlePatch({ glassStrength: Number(e.target.value) })}
                className="w-full accent-[#0284C7] cursor-pointer disabled:opacity-45"
              />
              <p className="text-[12px] text-[#334E68]">
                Bawaan 100% menerapkan blur 24px dan saturasi 180% hanya pada panel utama, dengan kepekatan minimal 80% di tema gelap agar teks tetap jelas.
              </p>
            </div>

            <div className="p-4 rounded-[20px] border border-[#0F2544]/12 bg-white/65 lq-choice-idle flex items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[14px] font-semibold text-[#0F2544] flex items-center gap-1.5">
                  <Zap className="w-4 h-4" />
                  <span>Mode Hemat (Tanpa Blur)</span>
                </p>
                <p className="text-[12px] text-[#334E68] leading-snug">
                  Mematikan seluruh efek blur dan animasi cahaya latar agar lebih ringan di perangkat lama.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.ecoMode}
                aria-label="Aktifkan mode hemat tanpa blur"
                data-checked={prefs.ecoMode ? 'true' : 'false'}
                onClick={() => handlePatch({ ecoMode: !prefs.ecoMode })}
                className="ios-switch"
              >
                <span className="ios-switch-thumb" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
