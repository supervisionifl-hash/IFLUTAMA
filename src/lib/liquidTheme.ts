export type UiStyle = 'classic' | 'liquid';
export type LiquidThemeKey = 'midnight_blue' | 'aurora' | 'crystal_black' | 'light';
export type LiquidFontKey = 'inter_tight' | 'outfit' | 'manrope';

export interface LiquidThemePrefs {
  uiStyle: UiStyle;
  theme: LiquidThemeKey;
  font: LiquidFontKey;
  glassStrength: number; // 0 - 100
  ecoMode: boolean;
}

export const LIQUID_THEME_STORAGE_KEY = 'ifl_visual_style_v1';

export const DEFAULT_LIQUID_PREFS: LiquidThemePrefs = {
  uiStyle: 'classic',
  theme: 'midnight_blue',
  font: 'inter_tight',
  glassStrength: 100,
  ecoMode: false,
};

export interface LiquidThemeMeta {
  key: LiquidThemeKey;
  label: string;
  description: string;
  isDark: boolean;
  swatch: string;
}

export const LIQUID_THEMES: Record<LiquidThemeKey, LiquidThemeMeta> = {
  midnight_blue: {
    key: 'midnight_blue',
    label: 'Malam Biru',
    description: 'Hitam kebiruan dengan pendaran biru elektrik & cyan.',
    isDark: true,
    swatch: 'linear-gradient(135deg, #04070F 0%, #0E2B6B 48%, #0284C7 80%, #06B6D4 100%)',
  },
  aurora: {
    key: 'aurora',
    label: 'Aurora',
    description: 'Pita cahaya aurora biru dan cyan yang lembut.',
    isDark: true,
    swatch: 'linear-gradient(135deg, #030914 0%, #0369A1 36%, #06B6D4 72%, #22D3EE 100%)',
  },
  crystal_black: {
    key: 'crystal_black',
    label: 'Hitam Kristal',
    description: 'Obsidian pekat dengan kilau perak dan aksen biru es.',
    isDark: true,
    swatch: 'linear-gradient(135deg, #020306 0%, #111827 52%, #334155 82%, #38BDF8 100%)',
  },
  light: {
    key: 'light',
    label: 'Terang',
    description: 'Kaca buram putih es dengan pita cahaya biru dan cyan pastel.',
    isDark: false,
    swatch: 'linear-gradient(135deg, #F8FAFC 0%, #DBEAFE 44%, #CFFAFE 78%, #BAE6FD 100%)',
  },
};

export const LIQUID_THEME_ORDER: LiquidThemeKey[] = [
  'midnight_blue',
  'aurora',
  'crystal_black',
  'light',
];

export interface LiquidFontMeta {
  key: LiquidFontKey;
  label: string;
  cssFamily: string;
  googleQuery: string;
  sampleNote: string;
}

export const LIQUID_FONTS: Record<LiquidFontKey, LiquidFontMeta> = {
  inter_tight: {
    key: 'inter_tight',
    label: 'Inter Tight',
    cssFamily: '"Inter Tight", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    googleQuery: 'Inter+Tight:wght@300;400;500;600;700',
    sampleNote: 'Rapi, modern & presisi (bawaan)',
  },
  outfit: {
    key: 'outfit',
    label: 'Outfit',
    cssFamily: '"Outfit", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    googleQuery: 'Outfit:wght@300;400;500;600;700',
    sampleNote: 'Geometris & sinematik',
  },
  manrope: {
    key: 'manrope',
    label: 'Manrope',
    cssFamily: '"Manrope", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    googleQuery: 'Manrope:wght@300;400;500;600;700',
    sampleNote: 'Halus, seimbang & mudah dibaca',
  },
};

export const LIQUID_FONT_ORDER: LiquidFontKey[] = ['inter_tight', 'outfit', 'manrope'];

const LIQUID_FONT_LINK_ID = 'ifl-liquid-font-link';

export interface LocalLiquidOverride {
  baseVersion: string;
  prefs: LiquidThemePrefs;
}

export function sanitizeLiquidPrefs(raw?: Partial<LiquidThemePrefs> | null): LiquidThemePrefs {
  if (!raw) return { ...DEFAULT_LIQUID_PREFS };
  const uiStyle: UiStyle = raw.uiStyle === 'liquid' ? 'liquid' : 'classic';
  const theme: LiquidThemeKey =
    raw.theme && raw.theme in LIQUID_THEMES ? raw.theme : 'midnight_blue';
  const font: LiquidFontKey =
    raw.font && raw.font in LIQUID_FONTS ? raw.font : 'inter_tight';
  const glassStrength =
    typeof raw.glassStrength === 'number' && Number.isFinite(raw.glassStrength)
      ? Math.max(0, Math.min(100, Math.round(raw.glassStrength)))
      : 100;
  const ecoMode = Boolean(raw.ecoMode);
  return { uiStyle, theme, font, glassStrength, ecoMode };
}

export function readLocalLiquidOverride(globalVersion: string): LiquidThemePrefs | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LIQUID_THEME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalLiquidOverride>;
    // Ignore legacy unversioned entries or entries created before latest admin save
    if (
      !parsed ||
      typeof parsed.baseVersion !== 'string' ||
      !parsed.prefs ||
      typeof parsed.prefs !== 'object'
    ) {
      window.localStorage.removeItem(LIQUID_THEME_STORAGE_KEY);
      return null;
    }
    if (globalVersion && parsed.baseVersion !== globalVersion) {
      window.localStorage.removeItem(LIQUID_THEME_STORAGE_KEY);
      return null;
    }
    return sanitizeLiquidPrefs(parsed.prefs);
  } catch {
    return null;
  }
}

export function saveLocalLiquidOverride(baseVersion: string, prefs: LiquidThemePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    const entry: LocalLiquidOverride = {
      baseVersion,
      prefs: sanitizeLiquidPrefs(prefs),
    };
    window.localStorage.setItem(LIQUID_THEME_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearLocalLiquidOverride(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LIQUID_THEME_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Muat HANYA satu font yang sedang dipilih dalam format woff2 subset Latin
 * (Google Fonts CSS2 mengirim woff2 berdasarkan unicode-range sehingga browser
 * hanya mengunduh subset Latin). Font PDF di /public/fonts tidak tersentuh.
 */
export function syncLiquidFontLink(uiStyle: UiStyle, font: LiquidFontKey): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(LIQUID_FONT_LINK_ID) as HTMLLinkElement | null;
  if (uiStyle !== 'liquid') {
    if (existing) existing.remove();
    return;
  }
  const meta = LIQUID_FONTS[font] ?? LIQUID_FONTS.inter_tight;
  const href = `https://fonts.googleapis.com/css2?family=${meta.googleQuery}&subset=latin&display=swap`;
  if (existing && existing.getAttribute('href') === href) return;
  if (existing) {
    existing.href = href;
    return;
  }
  const link = document.createElement('link');
  link.id = LIQUID_FONT_LINK_ID;
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('crossorigin', 'anonymous');
  document.head.appendChild(link);
}

/**
 * Terapkan token CSS & atribut data pada <html> untuk mode Klasik vs Liquid Glass Baru.
 * Tema gelap menggunakan minimal 80% kepekatan (0.84 - 0.96) agar teks selalu tajam >= 4.5:1.
 */
export function applyLiquidThemeToDocument(prefs: LiquidThemePrefs): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const meta = LIQUID_THEMES[prefs.theme] ?? LIQUID_THEMES.midnight_blue;
  const fontMeta = LIQUID_FONTS[prefs.font] ?? LIQUID_FONTS.inter_tight;
  const isLiquid = prefs.uiStyle === 'liquid';

  root.dataset.uiStyle = prefs.uiStyle;
  root.dataset.liquidTheme = prefs.theme;
  root.dataset.liquidDark = isLiquid && meta.isDark ? 'true' : 'false';
  root.dataset.liquidEco = isLiquid && prefs.ecoMode ? 'true' : 'false';

  const ratio = Math.max(0, Math.min(1, prefs.glassStrength / 100));
  const blurPx = prefs.ecoMode ? 0 : Math.round(ratio * 24);
  const satPct = prefs.ecoMode ? 100 : Math.round(100 + ratio * 80); // 100% -> 180%

  // Floor ketat >= 0.80 pada seluruh permukaan gelap agar kontras >= 4.5:1
  const panelAlpha = meta.isDark
    ? (0.96 - ratio * 0.08).toFixed(2) // 0.96 (padat) -> 0.88 (kaca pekat)
    : (0.96 - ratio * 0.08).toFixed(2); // 0.96 -> 0.88
  const cardAlpha = meta.isDark
    ? (0.94 - ratio * 0.10).toFixed(2) // 0.94 -> 0.84 (selalu >= 0.80)
    : (0.95 - ratio * 0.09).toFixed(2); // 0.95 -> 0.86
  const modalAlpha = meta.isDark
    ? (0.97 - ratio * 0.05).toFixed(2) // 0.97 -> 0.92
    : (0.98 - ratio * 0.04).toFixed(2); // 0.98 -> 0.94

  root.style.setProperty('--lq-blur', `${blurPx}px`);
  root.style.setProperty('--lq-sat', `${satPct}%`);
  root.style.setProperty('--lq-strength', ratio.toFixed(2));
  root.style.setProperty('--lq-panel-alpha', prefs.ecoMode ? '0.97' : panelAlpha);
  root.style.setProperty('--lq-card-alpha', prefs.ecoMode ? '0.96' : cardAlpha);
  root.style.setProperty('--lq-modal-alpha', prefs.ecoMode ? '0.98' : modalAlpha);
  root.style.setProperty('--lq-font', fontMeta.cssFamily);

  // Sinkronkan color-scheme agar scrollbar/input native selaras
  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  const supportedMeta = document.querySelector('meta[name="supported-color-schemes"]');
  if (isLiquid && meta.isDark) {
    root.style.colorScheme = 'dark';
    colorSchemeMeta?.setAttribute('content', 'dark');
    supportedMeta?.setAttribute('content', 'dark');
  } else {
    root.style.colorScheme = 'light only';
    colorSchemeMeta?.setAttribute('content', 'light only');
    supportedMeta?.setAttribute('content', 'light only');
  }

  syncLiquidFontLink(prefs.uiStyle, prefs.font);
}
