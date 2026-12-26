import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ACCENT_PALETTES,
  MESH_PRESETS,
  type AccentKey,
  type PresetKey,
} from './appearanceTypes';
import { db, handleFirestoreError, OperationType } from './firebase';

export type EmailLayoutStyle = 'glass' | 'clean' | 'navy_header' | 'minimal';
export type EmailTemplateKind = 'invitation' | 'raport' | 'reminder';

export interface EmailThemeConfig {
  layoutStyle: EmailLayoutStyle;
  preset: PresetKey;
  accent: AccentKey;
  borderRadius: number;
  showHeaderPill: boolean;
  showBrandBadge: boolean;
  showProfileInfo: boolean;
  showCopyButton: boolean;
  showScoreSummary: boolean;
  brandBadgeText: string;
  brandTitle: string;
  headerRightText: string;
  heroBadgeText: string;
  footerGreeting: string;
  footerSub: string;
}

export interface EmailTemplateCopy {
  subject: string;
  kicker: string;
  title: string;
  lead: string;
  greeting: string;
  body: string;
  codeLabel: string;
  copyButtonLabel: string;
  codeNote: string;
  ctaLabel: string;
  fallbackLinkNote: string;
  showCodeBox: boolean;
}

export interface EmailSettingsDoc {
  theme: EmailThemeConfig;
  invitation: EmailTemplateCopy;
  raport: EmailTemplateCopy;
  reminder: EmailTemplateCopy;
  updatedAt?: unknown;
}

export const EMAIL_LAYOUT_OPTIONS: Array<{
  key: EmailLayoutStyle;
  label: string;
  description: string;
}> = [
  {
    key: 'glass',
    label: 'Liquid Glass',
    description: 'Header mengambang, hero gradien kaca, kartu buram seperti web.',
  },
  {
    key: 'clean',
    label: 'Putih Bersih',
    description: 'Kartu putih tegas dengan garis aksen atas yang rapi & ringan.',
  },
  {
    key: 'navy_header',
    label: 'Header Tegas',
    description: 'Blok judul gelap menyatu dengan isi putih ala surat resmi.',
  },
  {
    key: 'minimal',
    label: 'Minimalis',
    description: 'Desain sederhana, bersih, cepat dibaca di semua aplikasi email.',
  },
];

export const EMAIL_PLACEHOLDERS: Record<
  EmailTemplateKind,
  Array<{ token: string; label: string }>
> = {
  invitation: [
    { token: '{nama}', label: 'Nama anggota' },
    { token: '{periode}', label: 'Nama periode' },
    { token: '{kode}', label: 'Kode akses' },
    { token: '{departemen}', label: 'Departemen' },
    { token: '{divisi}', label: 'Divisi' },
    { token: '{jabatan}', label: 'Jabatan' },
    { token: '{tenggat}', label: 'Tenggat' },
    { token: '{tautan}', label: 'Tautan portal' },
  ],
  raport: [
    { token: '{nama}', label: 'Nama anggota' },
    { token: '{periode}', label: 'Nama periode' },
    { token: '{kode}', label: 'Kode akses' },
    { token: '{versi}', label: 'Versi raport' },
    { token: '{nilai_akhir}', label: 'Nilai akhir' },
    { token: '{predikat}', label: 'Predikat/Grade' },
    { token: '{departemen}', label: 'Departemen' },
    { token: '{divisi}', label: 'Divisi' },
    { token: '{jabatan}', label: 'Jabatan' },
    { token: '{tautan}', label: 'Tautan portal' },
  ],
  reminder: [
    { token: '{nama}', label: 'Nama anggota' },
    { token: '{periode}', label: 'Nama periode' },
    { token: '{kode}', label: 'Kode akses' },
    { token: '{sisa}', label: 'Sisa penilai' },
    { token: '{total}', label: 'Total penilai' },
    { token: '{tenggat}', label: 'Tenggat' },
    { token: '{tautan}', label: 'Tautan portal' },
  ],
};

export const DEFAULT_EMAIL_THEME: EmailThemeConfig = {
  layoutStyle: 'glass',
  preset: 'teal',
  accent: 'teal',
  borderRadius: 24,
  showHeaderPill: true,
  showBrandBadge: true,
  showProfileInfo: true,
  showCopyButton: true,
  showScoreSummary: false,
  brandBadgeText: 'IFL',
  brandTitle: 'Portal Anggota IFL',
  headerRightText: 'Evaluasi Internal',
  heroBadgeText: 'Akses pribadi & terlindungi · Indonesian Future Leaders Malang',
  footerGreeting: 'Salam, Supervision & Recruitment (HRD)',
  footerSub:
    'Bantuan: Andika Dwi Wicaksono, Manajer Supervision & Recruitment (supervision.ifl@gmail.com).\nEmail otomatis. Simpan kodemu baik-baik.',
};

export const DEFAULT_EMAIL_INVITATION_COPY: EmailTemplateCopy = {
  subject: 'Undangan Peer Assessment — Kode Akses Evaluasi Internal | {nama}',
  kicker: '{periode}',
  title: 'Saatnya Peer Assessment',
  lead: 'Isi setiap butir dengan jujur, objektif, dan membangun.',
  greeting: 'Halo, Leaders **{nama}**',
  body: 'Ini kode akses pribadimu untuk masuk ke portal dan mengisi penilaian.',
  codeLabel: 'Kode akses',
  copyButtonLabel: 'Salin kode',
  codeNote: 'Jangan bagikan kode ini kepada siapa pun.',
  ctaLabel: 'Buka Portal Anggota',
  fallbackLinkNote: 'Tombol tidak bisa dibuka? Salin tautan ini ke browser:',
  showCodeBox: true,
};

export const DEFAULT_EMAIL_RAPORT_COPY: EmailTemplateCopy = {
  subject: 'Raport Evaluasi Sudah Terbit — {periode} | {nama}',
  kicker: '{periode}',
  title: 'Raport Evaluasimu Sudah Terbit',
  lead: 'Hasil evaluasi periode ini sudah dapat kamu lihat dan unduh di portal.',
  greeting: 'Halo, Leaders **{nama}**',
  body: 'Raport penilaianmu (**v{versi}**) untuk periode **{periode}** sudah diterbitkan oleh Supervision & Recruitment (HRD). Silakan masuk ke Portal Anggota memakai kode aksesmu untuk membaca rincian nilai, pesan rekan, dan mengunduh PDF.',
  codeLabel: 'Kode akses untuk membuka raport',
  copyButtonLabel: 'Salin kode',
  codeNote: 'Gunakan kode ini saat login. Jangan bagikan kepada siapa pun.',
  ctaLabel: 'Lihat Raport Sekarang',
  fallbackLinkNote: 'Tombol tidak bisa dibuka? Salin tautan ini ke browser:',
  showCodeBox: true,
};

export const DEFAULT_EMAIL_REMINDER_COPY: EmailTemplateCopy = {
  subject: 'Pengingat Peer Assessment ({sisa}/{total} tersisa) — {periode} | {nama}',
  kicker: '{periode}',
  title: 'Pengingat Peer Assessment',
  lead: 'Masih tersisa {sisa} dari {total} rekan yang perlu kamu nilai.',
  greeting: 'Halo, Leaders **{nama}**',
  body: 'Saat ini masih tersisa **{sisa} dari {total}** rekan yang perlu kamu nilai sebelum **{tenggat}**. Mohon isi dengan jujur, objektif, dan membangun.',
  codeLabel: 'Kode akses',
  copyButtonLabel: 'Salin kode',
  codeNote: 'Jangan bagikan kode ini kepada siapa pun.',
  ctaLabel: 'Buka Portal Anggota',
  fallbackLinkNote: 'Tombol tidak bisa dibuka? Salin tautan ini ke browser:',
  showCodeBox: true,
};

export function cloneDefaultEmailSettings(): EmailSettingsDoc {
  return {
    theme: { ...DEFAULT_EMAIL_THEME },
    invitation: { ...DEFAULT_EMAIL_INVITATION_COPY },
    raport: { ...DEFAULT_EMAIL_RAPORT_COPY },
    reminder: { ...DEFAULT_EMAIL_REMINDER_COPY },
  };
}

const VALID_LAYOUTS: EmailLayoutStyle[] = ['glass', 'clean', 'navy_header', 'minimal'];
const VALID_PRESETS = Object.keys(MESH_PRESETS) as PresetKey[];
const VALID_ACCENTS = Object.keys(ACCENT_PALETTES) as AccentKey[];

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanStr(val: unknown, maxLen: number, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  return val.slice(0, maxLen);
}

function cleanBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

export function sanitizeEmailTheme(raw: unknown): EmailThemeConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const layoutStyle = VALID_LAYOUTS.includes(obj.layoutStyle as EmailLayoutStyle)
    ? (obj.layoutStyle as EmailLayoutStyle)
    : DEFAULT_EMAIL_THEME.layoutStyle;
  const preset = VALID_PRESETS.includes(obj.preset as PresetKey)
    ? (obj.preset as PresetKey)
    : DEFAULT_EMAIL_THEME.preset;
  const accent = VALID_ACCENTS.includes(obj.accent as AccentKey)
    ? (obj.accent as AccentKey)
    : DEFAULT_EMAIL_THEME.accent;

  return {
    layoutStyle,
    preset,
    accent,
    borderRadius: clampNum(obj.borderRadius, 8, 32, DEFAULT_EMAIL_THEME.borderRadius),
    showHeaderPill: cleanBool(obj.showHeaderPill, DEFAULT_EMAIL_THEME.showHeaderPill),
    showBrandBadge: cleanBool(obj.showBrandBadge, DEFAULT_EMAIL_THEME.showBrandBadge),
    showProfileInfo: cleanBool(obj.showProfileInfo, DEFAULT_EMAIL_THEME.showProfileInfo),
    showCopyButton: cleanBool(obj.showCopyButton, DEFAULT_EMAIL_THEME.showCopyButton),
    showScoreSummary: cleanBool(obj.showScoreSummary, DEFAULT_EMAIL_THEME.showScoreSummary),
    brandBadgeText: cleanStr(obj.brandBadgeText, 6, DEFAULT_EMAIL_THEME.brandBadgeText).trim() || 'IFL',
    brandTitle: cleanStr(obj.brandTitle, 60, DEFAULT_EMAIL_THEME.brandTitle),
    headerRightText: cleanStr(obj.headerRightText, 40, DEFAULT_EMAIL_THEME.headerRightText),
    heroBadgeText: cleanStr(obj.heroBadgeText, 120, DEFAULT_EMAIL_THEME.heroBadgeText),
    footerGreeting: cleanStr(obj.footerGreeting, 120, DEFAULT_EMAIL_THEME.footerGreeting),
    footerSub: cleanStr(obj.footerSub, 400, DEFAULT_EMAIL_THEME.footerSub),
  };
}

export function sanitizeEmailCopy(raw: unknown, defaults: EmailTemplateCopy): EmailTemplateCopy {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    subject: cleanStr(obj.subject, 180, defaults.subject),
    kicker: cleanStr(obj.kicker, 100, defaults.kicker),
    title: cleanStr(obj.title, 120, defaults.title),
    lead: cleanStr(obj.lead, 240, defaults.lead),
    greeting: cleanStr(obj.greeting, 140, defaults.greeting),
    body: cleanStr(obj.body, 1500, defaults.body),
    codeLabel: cleanStr(obj.codeLabel, 100, defaults.codeLabel),
    copyButtonLabel: cleanStr(obj.copyButtonLabel, 40, defaults.copyButtonLabel),
    codeNote: cleanStr(obj.codeNote, 240, defaults.codeNote),
    ctaLabel: cleanStr(obj.ctaLabel, 60, defaults.ctaLabel),
    fallbackLinkNote: cleanStr(obj.fallbackLinkNote, 160, defaults.fallbackLinkNote),
    showCodeBox: cleanBool(obj.showCodeBox, defaults.showCodeBox),
  };
}

export function sanitizeEmailSettings(raw: unknown): EmailSettingsDoc {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    theme: sanitizeEmailTheme(obj.theme),
    invitation: sanitizeEmailCopy(obj.invitation, DEFAULT_EMAIL_INVITATION_COPY),
    raport: sanitizeEmailCopy(obj.raport, DEFAULT_EMAIL_RAPORT_COPY),
    reminder: sanitizeEmailCopy(obj.reminder, DEFAULT_EMAIL_REMINDER_COPY),
  };
}

export function escapeEmailHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Mengganti placeholder {kunci} dengan nilainya tanpa risiko injeksi HTML.
 */
export function interpolateEmailVars(
  template: string,
  vars: Record<string, string | number | undefined | null>
): string {
  return String(template ?? '').replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    if (!(key in vars)) return match;
    const v = vars[key];
    return v === undefined || v === null ? '' : String(v);
  });
}

/**
 * Render teks aman ke HTML: escape semua karakter HTML dulu, lalu ubah **teks**
 * menjadi <strong>teks</strong> dan baris baru menjadi <br>.
 */
export function renderSafeEmailTextHtml(
  text: string,
  strongColor = '#0F2544'
): string {
  const escaped = escapeEmailHtml(text);
  const withBold = escaped.replace(
    /\*\*([^*\n]+)\*\*/g,
    `<strong style="color:${strongColor};">$1</strong>`
  );
  return withBold.replace(/\r?\n/g, '<br>');
}

/**
 * Render teks aman untuk versi plain text email (hapus penanda **teks**).
 */
export function stripEmailMarkdown(text: string): string {
  return String(text ?? '').replace(/\*\*([^*\n]+)\*\*/g, '$1');
}

let cachedEmailSettings: EmailSettingsDoc | null = null;

export function getCachedEmailSettings(): EmailSettingsDoc | null {
  return cachedEmailSettings;
}

export function setCachedEmailSettings(next: EmailSettingsDoc | null): void {
  cachedEmailSettings = next;
}

export async function fetchEmailSettings(forceRefresh = false): Promise<EmailSettingsDoc> {
  if (cachedEmailSettings && !forceRefresh) {
    return cachedEmailSettings;
  }
  try {
    const snap = await getDoc(doc(db, 'email_settings', 'main'));
    if (!snap.exists()) {
      const defaults = cloneDefaultEmailSettings();
      cachedEmailSettings = defaults;
      return defaults;
    }
    const clean = sanitizeEmailSettings(snap.data());
    cachedEmailSettings = clean;
    return clean;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'email_settings/main');
  }
}

export async function saveEmailSettings(settings: EmailSettingsDoc): Promise<EmailSettingsDoc> {
  const clean = sanitizeEmailSettings(settings);
  try {
    await setDoc(doc(db, 'email_settings', 'main'), {
      theme: clean.theme,
      invitation: clean.invitation,
      raport: clean.raport,
      reminder: clean.reminder,
      updatedAt: serverTimestamp(),
    });
    cachedEmailSettings = clean;
    return clean;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'email_settings/main');
  }
}

export async function resetEmailSettings(): Promise<EmailSettingsDoc> {
  try {
    await deleteDoc(doc(db, 'email_settings', 'main'));
    const defaults = cloneDefaultEmailSettings();
    cachedEmailSettings = defaults;
    return defaults;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'email_settings/main');
  }
}
