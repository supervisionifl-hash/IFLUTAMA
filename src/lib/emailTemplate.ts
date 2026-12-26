import { ACCENT_PALETTES, MESH_PRESETS } from './appearanceTypes';
import {
  DEFAULT_EMAIL_THEME,
  escapeEmailHtml,
  type EmailThemeConfig,
} from './emailConfig';

/**
 * Renderer HTML email yang mendukung 4 gaya template selaras dengan tema web Portal Anggota IFL
 * (`glass`, `clean`, `navy_header`, `minimal`) serta preset warna & aksen dari Appearance.
 * Progressive enhancement: backdrop-filter & radial-gradient tampil penuh di Apple Mail / iOS Mail /
 * webmail modern & preview iframe; warna solid menjadi fallback bersih di Gmail / Outlook.
 * Semua argumen *Html harus sudah di-escape oleh pemanggil.
 */
const FONT = "-apple-system,'SF Pro Display','SF Pro Text','Plus Jakarta Sans',system-ui,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";
const MONO = "'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace";

/** Link ke halaman "Salin kode" di web (email tidak bisa menjalankan JavaScript). */
export function buildCopyUrl(appUrl: string, code: string): string {
  return `${appUrl.split('#')[0]}#salin=${encodeURIComponent(code)}`;
}

function hexToRgb(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '13,148,136';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r},${g},${b}`;
}

export interface RenderEmailParams {
  kickerHtml: string;
  titleHtml: string;
  leadHtml: string;
  greetingHtml: string;
  bodyHtml: string;
  codeLabel: string;
  codeHtml: string;
  copyUrlHtml: string;
  copyButtonLabel?: string;
  codeNote: string;
  ctaLabel: string;
  ctaUrlHtml: string;
  fallbackLinkNote?: string;
  showCodeBox?: boolean;
  extraBlockHtml?: string;
  theme?: Partial<EmailThemeConfig>;
}

export function renderEmail(p: RenderEmailParams): string {
  const theme: EmailThemeConfig = {
    ...DEFAULT_EMAIL_THEME,
    ...(p.theme ?? {}),
  };

  const preset = MESH_PRESETS[theme.preset] ?? MESH_PRESETS.teal;
  const accent = ACCENT_PALETTES[theme.accent] ?? ACCENT_PALETTES.teal;
  const isDarkBg = preset.isDark;
  const layout = theme.layoutStyle;
  const radius = Math.max(8, Math.min(32, Math.round(theme.borderRadius || 24)));
  const innerRadius = Math.max(8, radius - 8);

  const [b1, b2, b3, b4] = preset.blobs;
  const rgb1 = hexToRgb(b1);
  const rgb2 = hexToRgb(b2);
  const rgb3 = hexToRgb(b3);
  const rgb4 = hexToRgb(b4);
  const accentRgb = hexToRgb(accent.main);
  const accentDarkRgb = hexToRgb(accent.dark);

  const table = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';

  const outerBgColor =
    layout === 'clean'
      ? isDarkBg
        ? preset.base
        : '#F4F7FA'
      : layout === 'minimal'
        ? isDarkBg
          ? preset.base
          : '#FFFFFF'
        : preset.base;

  const outerBgImage =
    layout === 'glass'
      ? `radial-gradient(circle at 12% 8%, rgba(${rgb1},0.34) 0%, rgba(${rgb1},0) 44%),radial-gradient(circle at 90% 10%, rgba(${rgb2},0.38) 0%, rgba(${rgb2},0) 46%),radial-gradient(circle at 16% 92%, rgba(${rgb4},0.34) 0%, rgba(${rgb4},0) 48%),radial-gradient(circle at 88% 88%, rgba(${rgb3},0.20) 0%, rgba(${rgb3},0) 46%),radial-gradient(circle at 50% 0%, rgba(255,255,255,${isDarkBg ? '0.08' : '0.58'}) 0%, rgba(255,255,255,0) 52%)`
      : layout === 'navy_header'
        ? `radial-gradient(circle at 85% 0%, rgba(${rgb2},0.24) 0%, rgba(${rgb2},0) 55%)`
        : 'none';

  const outerBg = [
    `background-color:${outerBgColor}`,
    outerBgImage !== 'none' ? `background-image:${outerBgImage}` : '',
    `font-family:${FONT}`,
    `color:${isDarkBg ? '#E2E8F0' : '#0F2544'}`,
  ]
    .filter(Boolean)
    .join('; ');

  const brandBadgeText = escapeEmailHtml(theme.brandBadgeText || 'IFL');
  const brandTitle = escapeEmailHtml(theme.brandTitle || 'Portal Anggota IFL');
  const headerRightText = escapeEmailHtml(theme.headerRightText || '');
  const heroBadgeText = escapeEmailHtml(theme.heroBadgeText || '');
  const footerGreeting = escapeEmailHtml(theme.footerGreeting || '');
  const footerSubHtml = escapeEmailHtml(theme.footerSub || '').replace(/\r?\n/g, '<br>');

  const footerTextColor = isDarkBg ? '#E2E8F0' : '#1E3454';
  const footerSubColor = isDarkBg ? '#94A3B8' : '#334E68';

  const headerPillBg = isDarkBg
    ? 'background-color:#13233C; background:linear-gradient(180deg, rgba(19,35,60,0.92) 0%, rgba(15,28,48,0.88) 100%); border:1px solid rgba(255,255,255,0.16);'
    : 'background-color:#FFFFFF; background:linear-gradient(180deg, rgba(255,255,255,0.86) 0%, rgba(255,255,255,0.72) 100%); border:1px solid rgba(255,255,255,0.85);';

  const glassHeader = [
    headerPillBg,
    layout === 'glass' ? '-webkit-backdrop-filter:blur(22px) saturate(185%); backdrop-filter:blur(22px) saturate(185%)' : '',
    `border-radius:${layout === 'glass' ? '999px' : `${Math.min(radius, 18)}px`}`,
    layout === 'glass'
      ? 'box-shadow:inset 1px 1px 0 rgba(255,255,255,0.9), 0 12px 28px -14px rgba(9,24,46,0.22)'
      : 'box-shadow:0 2px 10px -4px rgba(9,24,46,0.08)',
    'padding:10px 18px 10px 12px',
  ]
    .filter(Boolean)
    .join('; ');

  const brandMark = [
    'display:inline-block',
    'min-width:30px',
    'height:30px',
    'padding:0 6px',
    'line-height:30px',
    'text-align:center',
    'border-radius:10px',
    `background-color:${accent.dark}`,
    `background:linear-gradient(145deg, #0F2544 0%, ${accent.dark} 100%)`,
    'color:#FFFFFF',
    'font-size:11px',
    'font-weight:700',
    'letter-spacing:0.04em',
    'vertical-align:middle',
  ].join('; ');

  const heroBgColor = layout === 'glass' || layout === 'navy_header' ? '#0C1F3A' : '#FFFFFF';
  const heroTextLight = layout === 'glass' || layout === 'navy_header';
  const heroKickerColor = heroTextLight
    ? isDarkBg
      ? '#5EEAD4'
      : '#A7F3D0'
    : accent.dark;

  const heroGlass = [
    `background-color:${heroBgColor}`,
    heroTextLight
      ? `background-image:radial-gradient(circle at 92% 10%, rgba(${rgb4},0.28) 0%, rgba(${accentRgb},0.16) 40%, rgba(12,31,58,0) 70%),linear-gradient(152deg, #0C1F3A 0%, #0F2544 58%, rgba(${accentDarkRgb},0.90) 100%)`
      : 'background-image:none',
    heroTextLight ? '-webkit-backdrop-filter:blur(24px) saturate(190%); backdrop-filter:blur(24px) saturate(190%)' : '',
    layout === 'navy_header'
      ? `border-radius:${radius}px ${radius}px 0 0; border:1px solid rgba(255,255,255,0.12); border-bottom:none`
      : layout === 'clean'
        ? `border-radius:${radius}px ${radius}px 0 0; border:1px solid #DCE3EC; border-top:4px solid ${accent.main}; border-bottom:none`
        : layout === 'minimal'
          ? `border-radius:${radius}px ${radius}px 0 0; border:1px solid #E2E8F0; border-bottom:1px solid #F1F5F9`
          : `border:1px solid rgba(255,255,255,0.28); border-radius:${radius}px; box-shadow:inset 1px 1px 0 rgba(255,255,255,0.34), 0 24px 52px -20px rgba(9,24,46,0.46)`,
    'padding:28px 26px 22px',
  ]
    .filter(Boolean)
    .join('; ');

  const bodyGlass = [
    'background-color:#FFFFFF',
    layout === 'glass'
      ? 'background:linear-gradient(180deg, rgba(255,255,255,0.94) 0%, rgba(255,255,255,0.84) 100%)'
      : 'background-color:#FFFFFF',
    layout === 'glass'
      ? `-webkit-backdrop-filter:blur(24px) saturate(185%); backdrop-filter:blur(24px) saturate(185%); border:1px solid rgba(255,255,255,0.84); border-radius:${radius}px; box-shadow:inset 1px 1px 0 rgba(255,255,255,0.96), 0 22px 48px -20px rgba(9,24,46,0.24)`
      : layout === 'minimal'
        ? `border:1px solid #E2E8F0; border-top:none; border-radius:0 0 ${radius}px ${radius}px`
        : `border:1px solid #DCE3EC; border-top:none; border-radius:0 0 ${radius}px ${radius}px; box-shadow:0 16px 36px -22px rgba(9,24,46,0.18)`,
    'padding:28px 26px 26px',
  ]
    .filter(Boolean)
    .join('; ');

  const codeWell = [
    'background-color:#F4F7FA',
    layout === 'glass'
      ? 'background:linear-gradient(180deg, rgba(244,247,250,0.94) 0%, rgba(255,255,255,0.86) 100%)'
      : '',
    `border:1px solid rgba(${accentRgb},0.22)`,
    `border-radius:${innerRadius}px`,
    'box-shadow:inset 0 2px 6px rgba(9,24,46,0.05)',
    'padding:18px 12px',
  ]
    .filter(Boolean)
    .join('; ');

  const btnRadius = layout === 'minimal' ? '12px' : '999px';

  const secondaryBtn = [
    'display:inline-block',
    'background-color:#FFFFFF',
    'border:1px solid rgba(15,37,68,0.18)',
    `border-radius:${btnRadius}`,
    'box-shadow:0 4px 12px -6px rgba(15,37,68,0.16)',
    'padding:10px 24px',
    'font-size:13px',
    'font-weight:600',
    'color:#0F2544',
    'text-decoration:none',
    'letter-spacing:-0.01em',
  ].join('; ');

  const primaryBtn = [
    'display:block',
    `background-color:${accent.dark}`,
    `background:linear-gradient(180deg, ${accent.main} 0%, ${accent.dark} 100%)`,
    'border:1px solid rgba(255,255,255,0.20)',
    `border-radius:${btnRadius}`,
    `box-shadow:inset 0 1px 0 rgba(255,255,255,0.32), 0 12px 24px -10px rgba(${accentDarkRgb},0.50)`,
    'padding:14px 22px',
    'font-size:15px',
    'font-weight:600',
    'color:#FFFFFF',
    'text-decoration:none',
    'text-align:center',
    'letter-spacing:-0.01em',
  ].join('; ');

  const showCode = p.showCodeBox !== false && Boolean(p.codeHtml);
  const copyBtnText = escapeEmailHtml(p.copyButtonLabel || 'Salin kode');
  const fallbackNoteText = escapeEmailHtml(
    p.fallbackLinkNote || 'Tombol tidak bisa dibuka? Salin tautan ini ke browser:'
  );
  const codeTextRaw = p.codeHtml.replace(/<[^>]*>/g, '');
  const isLongCode = codeTextRaw.length > 7;
  const codeFontSize = isLongCode ? '22px' : '32px';
  const codeLetterSpacing = isLongCode ? '3px' : '10px';
  const codePadLeft = isLongCode ? '3px' : '10px';

  const headerSection = theme.showHeaderPill
    ? `<tr>
          <td style="padding:0 0 ${layout === 'glass' ? '16px' : '12px'};">
            <table class="email-header" ${table} bgcolor="${isDarkBg ? '#13233C' : '#FFFFFF'}" style="${glassHeader}">
              <tr>
                <td align="left" style="vertical-align:middle;">
                  ${theme.showBrandBadge ? `<span style="${brandMark}">${brandBadgeText}</span>` : ''}
                  <span class="email-header-text" style="display:inline-block; margin-left:${theme.showBrandBadge ? '10px' : '0'}; font-size:15px; font-weight:700; color:${isDarkBg ? '#FFFFFF' : '#0F2544'}; letter-spacing:-0.02em; vertical-align:middle;">${brandTitle}</span>
                </td>
                ${
                  headerRightText
                    ? `<td class="email-header-sub" align="right" style="vertical-align:middle; font-size:12px; font-weight:600; color:${isDarkBg ? '#CBD5E1' : '#334E68'}; white-space:nowrap;">${headerRightText}</td>`
                    : ''
                }
              </tr>
            </table>
          </td>
        </tr>`
    : '';

  const heroSpacer =
    layout === 'glass'
      ? `<tr><td style="height:14px; font-size:0; line-height:0;">&nbsp;</td></tr>`
      : '';

  const heroBadgeRow = heroBadgeText
    ? `<table ${table} style="margin-top:18px;">
              <tr>
                <td class="email-hero-text" style="border-top:1px solid ${heroTextLight ? 'rgba(255,255,255,0.20)' : '#E2E8F0'}; padding-top:12px; font-size:12px; font-weight:500; color:${heroTextLight ? '#DCE7F3' : '#64748B'}; letter-spacing:0.005em;">
                  ${heroBadgeText}
                </td>
              </tr>
            </table>`
    : '';

  const codeBlock = showCode
    ? `<p class="email-code-label" style="margin:22px 0 10px; font-size:14px; font-weight:600; color:#0F2544;">${escapeEmailHtml(p.codeLabel)}</p>
            <table ${table}>
              <tr>
                <td class="email-code-well" align="center" bgcolor="#F4F7FA" style="${codeWell}">
                  <span class="email-code-text" style="font-family:${MONO}; font-size:${codeFontSize}; line-height:1.25; font-weight:700; letter-spacing:${codeLetterSpacing}; padding-left:${codePadLeft}; color:#0F2544; font-variant-numeric:tabular-nums; word-break:break-all; -webkit-user-select:all; user-select:all;">${p.codeHtml}</span>
                </td>
              </tr>
            </table>
            ${
              theme.showCopyButton && p.copyUrlHtml
                ? `<p style="margin:12px 0 0; text-align:center;">
              <a class="email-btn-secondary" href="${p.copyUrlHtml}" target="_blank" style="${secondaryBtn}">${copyBtnText}</a>
            </p>`
                : ''
            }
            ${
              p.codeNote
                ? `<p class="email-body-text" style="margin:10px 0 22px; font-size:13px; line-height:1.55; color:#334E68; text-align:center;">${escapeEmailHtml(p.codeNote)}</p>`
                : `<div style="height:20px; font-size:0; line-height:0;">&nbsp;</div>`
            }`
    : `<div style="height:22px; font-size:0; line-height:0;">&nbsp;</div>`;

  return `<!DOCTYPE html>
<html lang="id" style="color-scheme:light only;">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light only">
  <title>${brandTitle}</title>
  <style>
    :root { color-scheme: light only; supported-color-schemes: light only; }
    body, table, td, p, h1, a, span, div { color-scheme: light only; }
    @media (prefers-color-scheme: dark) {
      body, .email-bg { background-color: ${outerBgColor} !important; color: ${isDarkBg ? '#E2E8F0' : '#0F2544'} !important; }
      .email-header { background-color: ${isDarkBg ? '#13233C' : '#FFFFFF'} !important; color: ${isDarkBg ? '#FFFFFF' : '#0F2544'} !important; }
      .email-header-text { color: ${isDarkBg ? '#FFFFFF' : '#0F2544'} !important; }
      .email-header-sub { color: ${isDarkBg ? '#CBD5E1' : '#334E68'} !important; }
      .email-hero { background-color: ${heroBgColor} !important; color: ${heroTextLight ? '#FFFFFF' : '#0F2544'} !important; }
      .email-hero-kicker { color: ${heroKickerColor} !important; }
      .email-hero-title { color: ${heroTextLight ? '#FFFFFF' : '#0F2544'} !important; }
      .email-hero-text { color: ${heroTextLight ? '#E2E8F0' : '#4A5D75'} !important; }
      .email-card { background-color: #FFFFFF !important; color: #0F2544 !important; }
      .email-greeting { color: #0F2544 !important; }
      .email-body-text { color: #334E68 !important; }
      .email-code-label { color: #0F2544 !important; }
      .email-code-well { background-color: #F4F7FA !important; color: #0F2544 !important; }
      .email-code-text { color: #0F2544 !important; }
      .email-btn-secondary { background-color: #FFFFFF !important; color: #0F2544 !important; }
      .email-btn-primary { background-color: ${accent.dark} !important; color: #FFFFFF !important; }
      .email-link { color: ${accent.dark} !important; }
      .email-footer { color: ${footerTextColor} !important; }
      .email-footer-sub { color: ${footerSubColor} !important; }
    }
    [data-ogsb] .email-bg { background-color: ${outerBgColor} !important; }
    [data-ogsb] .email-header { background-color: ${isDarkBg ? '#13233C' : '#FFFFFF'} !important; }
    [data-ogsb] .email-hero { background-color: ${heroBgColor} !important; }
    [data-ogsb] .email-card { background-color: #FFFFFF !important; }
    [data-ogsb] .email-code-well { background-color: #F4F7FA !important; }
    [data-ogsb] .email-btn-secondary { background-color: #FFFFFF !important; }
    [data-ogsb] .email-btn-primary { background-color: ${accent.dark} !important; }
  </style>
</head>
<body class="email-bg" bgcolor="${outerBgColor}" style="margin:0; padding:0; background-color:${outerBgColor}; color:${isDarkBg ? '#E2E8F0' : '#0F2544'}; color-scheme:light only; -webkit-font-smoothing:antialiased;">
<table class="email-bg" ${table} bgcolor="${outerBgColor}" style="${outerBg}">
  <tr>
    <td align="center" style="padding:24px 14px 30px;">
      <table ${table} style="max-width:560px; width:100%;">
        ${headerSection}

        <!-- Hero -->
        <tr>
          <td class="email-hero" bgcolor="${heroBgColor}" style="${heroGlass}">
            ${p.kickerHtml ? `<p class="email-hero-kicker" style="margin:0 0 10px; font-size:13px; font-weight:600; letter-spacing:0.01em; color:${heroKickerColor};">${p.kickerHtml}</p>` : ''}
            <h1 class="email-hero-title" style="margin:0; font-size:26px; line-height:1.2; font-weight:700; letter-spacing:-0.025em; color:${heroTextLight ? '#FFFFFF' : '#0F2544'};">${p.titleHtml}</h1>
            ${p.leadHtml ? `<p class="email-hero-text" style="margin:10px 0 0; font-size:15px; line-height:1.56; color:${heroTextLight ? '#E2E8F0' : '#4A5D75'};">${p.leadHtml}</p>` : ''}
            ${heroBadgeRow}
          </td>
        </tr>

        ${heroSpacer}

        <!-- Body Card -->
        <tr>
          <td class="email-card" bgcolor="#FFFFFF" style="${bodyGlass}">
            ${p.greetingHtml ? `<p class="email-greeting" style="margin:0 0 10px; font-size:17px; line-height:1.45; color:#0F2544; letter-spacing:-0.01em;">${p.greetingHtml}</p>` : ''}
            <div class="email-body-text" style="font-size:15px; line-height:1.68; color:#334E68;">
              ${p.bodyHtml}
            </div>

            ${p.extraBlockHtml ?? ''}

            ${codeBlock}

            <a class="email-btn-primary" href="${p.ctaUrlHtml}" target="_blank" style="${primaryBtn}">${escapeEmailHtml(p.ctaLabel)}</a>

            <table ${table} style="margin-top:20px;">
              <tr>
                <td class="email-body-text" style="border-top:1px solid rgba(15,37,68,0.10); padding-top:14px; font-size:12px; line-height:1.6; color:#334E68; text-align:center;">
                  ${fallbackNoteText}<br>
                  <a class="email-link" href="${p.ctaUrlHtml}" style="color:${accent.dark}; font-weight:600; text-decoration:none; word-break:break-all;">${p.ctaUrlHtml}</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Footer -->
        ${
          footerGreeting || footerSubHtml
            ? `<tr>
          <td class="email-footer" style="padding:18px 10px 0; font-size:13px; line-height:1.6; color:${footerTextColor}; text-align:center;">
            ${footerGreeting ? `<strong>${footerGreeting}</strong>` : ''}
            ${footerGreeting && footerSubHtml ? '<br>' : ''}
            ${footerSubHtml ? `<span class="email-footer-sub" style="font-size:12px; color:${footerSubColor};">${footerSubHtml}</span>` : ''}
          </td>
        </tr>`
            : ''
        }
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}
