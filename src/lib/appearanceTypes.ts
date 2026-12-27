import type { LiquidFontKey, LiquidThemeKey, UiStyle } from './liquidTheme';

export type BackgroundSlot = 'login' | 'member' | 'admin' | 'pdf_cover' | 'pdf_page';

export type PresetKey = 'teal' | 'navy' | 'blue' | 'purple' | 'peach' | 'dark';

export type AccentKey = 'teal' | 'navy' | 'blue' | 'violet' | 'rose' | 'emerald';

export type PreviewFrame = 'mobile' | 'desktop' | 'a4';

export interface PhotoTransform {
  x: number; // -100 to 100 (% offset)
  y: number; // -100 to 100 (% offset)
  zoom: number; // 1 to 2.5
  rotate: number; // -180 to 180 degrees
}

export interface BackgroundPhotoDoc {
  slot: BackgroundSlot;
  dataUrl: string;
  luminance: number; // 0 (dark) to 255 (bright)
  transform: PhotoTransform;
  updatedAt?: unknown;
}

export interface AppearanceConfig {
  preset: PresetKey;
  accent: AccentKey;
  photoBlur: number; // 0 - 30 px
  brightness: number; // 50 - 150 %
  saturation: number; // 40 - 180 %
  overlayDarkness: number; // 0 - 70 %
  glassBlur: number; // 4 - 40 px
  glassOpacity: number; // 20 - 85 %
  cardRadius: number; // 14 - 36 px
  pdfCardOpacity: number; // 45 - 96 %
  animationsEnabled: boolean;
  transforms: Record<BackgroundSlot, PhotoTransform>;
  uiStyle: UiStyle;
  liquidTheme: LiquidThemeKey;
  liquidFont: LiquidFontKey;
  liquidGlassStrength: number; // 0 - 100 %
  liquidEcoMode: boolean;
  updatedAt?: unknown;
}

export interface DeviceAppearancePrefs {
  reduceGlass: boolean;
  disableAnimations: boolean;
}

export const ALL_BG_SLOTS: BackgroundSlot[] = [
  'login',
  'member',
  'admin',
  'pdf_cover',
  'pdf_page',
];

export const BG_SLOT_META: Record<
  BackgroundSlot,
  { label: string; description: string; frame: PreviewFrame; docId: string }
> = {
  login: {
    label: 'Halaman Login',
    description: 'Latar layar masuk anggota & admin.',
    frame: 'desktop',
    docId: 'bg_login',
  },
  member: {
    label: 'Portal Anggota',
    description: 'Latar Beranda, Nilai Teman, Penilaiku & Raport.',
    frame: 'mobile',
    docId: 'bg_member',
  },
  admin: {
    label: 'Portal Admin',
    description: 'Latar panel Supervision & Recruitment (HRD) di HP & desktop.',
    frame: 'desktop',
    docId: 'bg_admin',
  },
  pdf_cover: {
    label: 'Sampul PDF',
    description: 'Foto tajam di halaman sampul raport A4.',
    frame: 'a4',
    docId: 'bg_pdf_cover',
  },
  pdf_page: {
    label: 'Halaman Isi PDF',
    description: 'Versi buram lembut di halaman nilai, pesan & lampiran.',
    frame: 'a4',
    docId: 'bg_pdf_page',
  },
};

export const DEFAULT_PHOTO_TRANSFORM: PhotoTransform = {
  x: 0,
  y: 0,
  zoom: 1,
  rotate: 0,
};

export const DEFAULT_APPEARANCE_CONFIG: AppearanceConfig = {
  preset: 'teal',
  accent: 'teal',
  photoBlur: 4,
  brightness: 100,
  saturation: 112,
  overlayDarkness: 16,
  glassBlur: 22,
  glassOpacity: 48,
  cardRadius: 24,
  pdfCardOpacity: 82,
  animationsEnabled: true,
  uiStyle: 'classic',
  liquidTheme: 'midnight_blue',
  liquidFont: 'inter_tight',
  liquidGlassStrength: 100,
  liquidEcoMode: false,
  transforms: {
    login: { ...DEFAULT_PHOTO_TRANSFORM },
    member: { ...DEFAULT_PHOTO_TRANSFORM },
    admin: { ...DEFAULT_PHOTO_TRANSFORM },
    pdf_cover: { ...DEFAULT_PHOTO_TRANSFORM },
    pdf_page: { ...DEFAULT_PHOTO_TRANSFORM },
  },
};

export const DEFAULT_DEVICE_PREFS: DeviceAppearancePrefs = {
  reduceGlass: false,
  disableAnimations: false,
};

export interface PresetDefinition {
  key: PresetKey;
  label: string;
  isDark: boolean;
  base: string;
  blobs: [string, string, string, string]; // radial colors for web & canvas PDF
  swatch: string;
}

export const MESH_PRESETS: Record<PresetKey, PresetDefinition> = {
  teal: {
    key: 'teal',
    label: 'Teal Segar',
    isDark: false,
    base: '#DFF3F4',
    blobs: ['#0D9488', '#38BDF8', '#0F2544', '#5EEAD4'],
    swatch: 'linear-gradient(135deg, #0D9488 0%, #38BDF8 55%, #0F2544 100%)',
  },
  navy: {
    key: 'navy',
    label: 'Navy Langit',
    isDark: false,
    base: '#DFE7F5',
    blobs: ['#1D4ED8', '#0F2544', '#0D9488', '#60A5FA'],
    swatch: 'linear-gradient(135deg, #0F2544 0%, #2563EB 55%, #5EEAD4 100%)',
  },
  blue: {
    key: 'blue',
    label: 'Biru Cerah',
    isDark: false,
    base: '#E2EEFD',
    blobs: ['#2563EB', '#38BDF8', '#818CF8', '#2DD4BF'],
    swatch: 'linear-gradient(135deg, #2563EB 0%, #38BDF8 55%, #A5B4FC 100%)',
  },
  purple: {
    key: 'purple',
    label: 'Ungu Aurora',
    isDark: false,
    base: '#ECE5FA',
    blobs: ['#7C3AED', '#EC4899', '#3B82F6', '#C084FC'],
    swatch: 'linear-gradient(135deg, #7C3AED 0%, #EC4899 55%, #60A5FA 100%)',
  },
  peach: {
    key: 'peach',
    label: 'Peach Hangat',
    isDark: false,
    base: '#FDECE4',
    blobs: ['#FB7185', '#FDBA74', '#F59E0B', '#A78BFA'],
    swatch: 'linear-gradient(135deg, #FB7185 0%, #FDBA74 52%, #A78BFA 100%)',
  },
  dark: {
    key: 'dark',
    label: 'Gelap Malam',
    isDark: true,
    base: '#0B172A',
    blobs: ['#0D9488', '#1D4ED8', '#7C3AED', '#0F2544'],
    swatch: 'linear-gradient(135deg, #09182E 0%, #0D9488 55%, #7C3AED 100%)',
  },
};

export interface AccentDefinition {
  key: AccentKey;
  label: string;
  main: string;
  dark: string;
  soft: string;
}

export const ACCENT_PALETTES: Record<AccentKey, AccentDefinition> = {
  teal: {
    key: 'teal',
    label: 'Teal IFL',
    main: '#0D9488',
    dark: '#0B6B63',
    soft: '#ECFDF9',
  },
  navy: {
    key: 'navy',
    label: 'Navy IFL',
    main: '#0F2544',
    dark: '#09182E',
    soft: '#E8EEF6',
  },
  blue: {
    key: 'blue',
    label: 'Biru',
    main: '#2563EB',
    dark: '#1D4ED8',
    soft: '#EFF6FF',
  },
  violet: {
    key: 'violet',
    label: 'Ungu',
    main: '#7C3AED',
    dark: '#6D28D9',
    soft: '#F5F3FF',
  },
  rose: {
    key: 'rose',
    label: 'Coral',
    main: '#E11D48',
    dark: '#BE123C',
    soft: '#FFF1F2',
  },
  emerald: {
    key: 'emerald',
    label: 'Zamrud',
    main: '#059669',
    dark: '#047857',
    soft: '#ECFDF5',
  },
};
