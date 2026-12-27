import { Monitor, SlidersHorizontal, Sparkles } from 'lucide-react';
import {
  LIQUID_FONTS,
  LIQUID_THEME_ORDER,
  LIQUID_THEMES,
} from '../lib/liquidTheme';
import { useLiquidTheme } from '../lib/LiquidThemeContext';

export interface SummaryStatItem {
  label: string;
  value: string;
  accent?: boolean;
}

interface LiquidSummaryPanelProps {
  kicker: string;
  title: string;
  subtitle?: string;
  stats: SummaryStatItem[];
  actionLabel?: string;
  onAction?: () => void;
}

/**
 * Panel ringkasan sisi kanan khusus tampilan Liquid Glass pada layar laptop/desktop.
 * Memakai satu lapisan blur top-level (.lq-summary-panel) tanpa nested blur, dan
 * menyediakan kontrol cepat berpindah Klasik ↔ Liquid Glass serta 4 tema cahaya.
 */
export function LiquidSummaryPanel({
  kicker,
  title,
  subtitle,
  stats,
  actionLabel,
  onAction,
}: LiquidSummaryPanelProps) {
  const { prefs, updatePrefs, toggleUiStyle } = useLiquidTheme();
  const activeFontLabel = LIQUID_FONTS[prefs.font]?.label ?? 'Inter Tight';
  const activeThemeLabel = LIQUID_THEMES[prefs.theme]?.label ?? 'Malam Biru';

  return (
    <aside
      aria-label="Ringkasan dan tema tampilan"
      className="hidden xl:flex xl:flex-col xl:w-72 xl:shrink-0 h-dvh sticky top-0 p-4 pl-0"
    >
      <div className="lq-summary-panel flex-1 min-h-0 overflow-y-auto p-5 flex flex-col justify-between gap-5">
        <div className="space-y-5">
          {/* Identity / context */}
          <div className="space-y-1">
            <p className="text-[12px] font-medium text-[#0B6B63] tracking-wide uppercase">
              {kicker}
            </p>
            <h2 className="text-[20px] font-medium text-[#0F2544] tracking-tight leading-snug break-words">
              {title}
            </h2>
            {subtitle ? (
              <p className="text-[13px] text-[#334E68] leading-snug break-words">
                {subtitle}
              </p>
            ) : null}
          </div>

          {/* Concise stats (no nested backdrop-filter) */}
          <div className="space-y-2.5">
            {stats.map((item) => (
              <div
                key={item.label}
                className="glass-inner rounded-[18px] px-3.5 py-3 flex items-center justify-between gap-3"
              >
                <span className="text-[13px] text-[#334E68] truncate">{item.label}</span>
                <span
                  className={`text-[15px] font-semibold tabular-nums shrink-0 ${
                    item.accent ? 'text-[#0B6B63]' : 'text-[#0F2544]'
                  }`}
                >
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Quick appearance controls */}
        <div className="pt-4 border-t border-[#0F2544]/10 space-y-3.5">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-[#334E68]">Tema · {activeThemeLabel}</span>
              <span className="text-[#52637A]">{activeFontLabel}</span>
            </div>
            <div className="grid grid-cols-4 gap-2" role="group" aria-label="Pilih tema cepat">
              {LIQUID_THEME_ORDER.map((key) => {
                const meta = LIQUID_THEMES[key];
                const selected = prefs.theme === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => updatePrefs({ theme: key })}
                    aria-label={`Tema ${meta.label}`}
                    title={meta.label}
                    className={`h-8 rounded-full border cursor-pointer press-scale transition-all ${
                      selected
                        ? 'border-[#38BDF8] ring-2 ring-[#38BDF8]/40'
                        : 'border-white/25 opacity-75 hover:opacity-100'
                    }`}
                    style={{ background: meta.swatch }}
                  />
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={toggleUiStyle}
            className="w-full min-h-[42px] px-3.5 rounded-full text-[13px] font-semibold ios-btn-secondary inline-flex items-center justify-center gap-2 cursor-pointer press-scale"
          >
            <Monitor className="w-4 h-4" />
            <span>Kembali ke Klasik</span>
          </button>

          {actionLabel && onAction ? (
            <button
              type="button"
              onClick={onAction}
              className="w-full min-h-[40px] px-3.5 rounded-full text-[13px] font-semibold ios-btn-primary inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{actionLabel}</span>
            </button>
          ) : (
            <p className="text-[11px] text-[#52637A] text-center inline-flex items-center justify-center gap-1 w-full">
              <Sparkles className="w-3 h-3" />
              <span>{prefs.ecoMode ? 'Mode hemat aktif (tanpa blur)' : `Kaca ${prefs.glassStrength}%`}</span>
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
