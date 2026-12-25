/**
 * Kerangka email bergaya Liquid Glass (iOS 27) yang selaras dengan tampilan web Portal Anggota IFL:
 * latar mesh teal-biru lembut, bilah atas kaca mengambang, hero navy kaca berlapis,
 * kartu formulir kaca buram, kotak kode bergaya ios-input, dan tombol kapsul dengan kilau tepi.
 * Progressive enhancement: backdrop-filter & radial-gradient tampil penuh di Apple Mail / iOS Mail /
 * modern webmail & preview iframe; warna solid menjadi fallback bersih di Gmail / Outlook.
 * Semua argumen HTML harus sudah di-escape oleh pemanggil.
 */
const FONT = "-apple-system,'SF Pro Display','SF Pro Text','Plus Jakarta Sans',system-ui,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";
const MONO = "'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace";

/** Link ke halaman "Salin kode" di web (email tidak bisa menjalankan JavaScript). */
export function buildCopyUrl(appUrl: string, code: string): string {
  return `${appUrl.split('#')[0]}#salin=${encodeURIComponent(code)}`;
}

export function renderEmail(p: {
  kickerHtml: string;
  titleHtml: string;
  leadHtml: string;
  greetingHtml: string;
  bodyHtml: string;
  codeLabel: string;
  codeHtml: string;
  copyUrlHtml: string;
  codeNote: string;
  ctaLabel: string;
  ctaUrlHtml: string;
}): string {
  const table = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';

  const outerBg = [
    'background-color:#DFF3F4',
    'background-image:radial-gradient(circle at 12% 8%, rgba(13,148,136,0.34) 0%, rgba(13,148,136,0) 44%),radial-gradient(circle at 90% 10%, rgba(56,189,248,0.38) 0%, rgba(56,189,248,0) 46%),radial-gradient(circle at 16% 92%, rgba(94,234,212,0.36) 0%, rgba(94,234,212,0) 48%),radial-gradient(circle at 88% 88%, rgba(15,37,68,0.20) 0%, rgba(15,37,68,0) 46%),radial-gradient(circle at 50% 0%, rgba(255,255,255,0.58) 0%, rgba(255,255,255,0) 52%)',
    `font-family:${FONT}`,
    'color:#0F2544',
  ].join('; ');

  const glassHeader = [
    'background-color:#FFFFFF',
    'background:linear-gradient(180deg, rgba(255,255,255,0.82) 0%, rgba(255,255,255,0.68) 100%)',
    '-webkit-backdrop-filter:blur(22px) saturate(185%)',
    'backdrop-filter:blur(22px) saturate(185%)',
    'border:1px solid rgba(255,255,255,0.82)',
    'border-radius:999px',
    'box-shadow:inset 1px 1px 0 rgba(255,255,255,0.95), inset 0 -1px 0 rgba(255,255,255,0.35), 0 12px 28px -14px rgba(9,24,46,0.22), 0 2px 8px rgba(9,24,46,0.05)',
    'padding:10px 18px 10px 12px',
  ].join('; ');

  const brandMark = [
    'display:inline-block',
    'width:30px',
    'height:30px',
    'line-height:30px',
    'text-align:center',
    'border-radius:10px',
    'background-color:#0F2544',
    'background:linear-gradient(145deg, #17345D 0%, #0F2544 62%, #0B6B63 100%)',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,0.28), 0 4px 10px -4px rgba(9,24,46,0.45)',
    'color:#FFFFFF',
    'font-size:11px',
    'font-weight:700',
    'letter-spacing:0.04em',
    'vertical-align:middle',
  ].join('; ');

  const heroGlass = [
    'background-color:#0C1F3A',
    'background-image:radial-gradient(circle at 92% 10%, rgba(94,234,212,0.26) 0%, rgba(13,148,136,0.12) 38%, rgba(12,31,58,0) 68%),linear-gradient(152deg, rgba(12,31,58,0.94) 0%, rgba(15,37,68,0.90) 60%, rgba(11,107,99,0.78) 100%)',
    '-webkit-backdrop-filter:blur(24px) saturate(190%)',
    'backdrop-filter:blur(24px) saturate(190%)',
    'border:1px solid rgba(255,255,255,0.28)',
    'border-radius:28px',
    'box-shadow:inset 1px 1px 0 rgba(255,255,255,0.36), inset -1px -1px 0 rgba(94,234,212,0.18), 0 24px 52px -20px rgba(9,24,46,0.48)',
    'padding:30px 28px 24px',
  ].join('; ');

  const bodyGlass = [
    'background-color:#FFFFFF',
    'background:linear-gradient(180deg, rgba(255,255,255,0.90) 0%, rgba(255,255,255,0.78) 100%)',
    '-webkit-backdrop-filter:blur(24px) saturate(185%)',
    'backdrop-filter:blur(24px) saturate(185%)',
    'border:1px solid rgba(255,255,255,0.82)',
    'border-radius:26px',
    'box-shadow:inset 1px 1px 0 rgba(255,255,255,0.96), inset -1px -1px 0 rgba(255,255,255,0.40), 0 22px 48px -20px rgba(9,24,46,0.26), 0 4px 14px -4px rgba(9,24,46,0.08)',
    'padding:30px 28px 28px',
  ].join('; ');

  const codeWell = [
    'background-color:#F4F7FA',
    'background:linear-gradient(180deg, rgba(244,247,250,0.92) 0%, rgba(255,255,255,0.82) 100%)',
    'border:1px solid rgba(15,37,68,0.16)',
    'border-radius:18px',
    'box-shadow:inset 0 2px 6px rgba(9,24,46,0.06), 0 1px 0 rgba(255,255,255,0.95)',
    'padding:18px 12px',
  ].join('; ');

  const secondaryBtn = [
    'display:inline-block',
    'background-color:#FFFFFF',
    'background:linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(248,250,252,0.86) 100%)',
    'border:1px solid rgba(15,37,68,0.16)',
    'border-radius:999px',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,0.98), 0 6px 16px -8px rgba(15,37,68,0.20)',
    'padding:11px 26px',
    'font-size:14px',
    'font-weight:600',
    'color:#0F2544',
    'text-decoration:none',
    'letter-spacing:-0.01em',
  ].join('; ');

  const primaryBtn = [
    'display:block',
    'background-color:#0B6B63',
    'background:linear-gradient(180deg, #0E857B 0%, #0B6B63 100%)',
    'border:1px solid rgba(255,255,255,0.22)',
    'border-radius:999px',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,0.36), 0 12px 26px -10px rgba(11,107,99,0.58)',
    'padding:15px 22px',
    'font-size:16px',
    'font-weight:600',
    'color:#FFFFFF',
    'text-decoration:none',
    'text-align:center',
    'letter-spacing:-0.01em',
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="id" style="color-scheme:light only;">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light only">
  <title>Portal Anggota IFL</title>
  <style>
    :root { color-scheme: light only; supported-color-schemes: light only; }
    body, table, td, p, h1, a, span, div { color-scheme: light only; }
    @media (prefers-color-scheme: dark) {
      body, .email-bg { background-color: #DFF3F4 !important; color: #0F2544 !important; }
      .email-header { background-color: #FFFFFF !important; color: #0F2544 !important; }
      .email-header-text { color: #0F2544 !important; }
      .email-header-sub { color: #334E68 !important; }
      .email-hero { background-color: #0C1F3A !important; color: #FFFFFF !important; }
      .email-hero-kicker { color: #5EEAD4 !important; }
      .email-hero-title { color: #FFFFFF !important; }
      .email-hero-text { color: #E2E8F0 !important; }
      .email-card { background-color: #FFFFFF !important; color: #0F2544 !important; }
      .email-greeting { color: #0F2544 !important; }
      .email-body-text { color: #334E68 !important; }
      .email-code-label { color: #0F2544 !important; }
      .email-code-well { background-color: #F4F7FA !important; color: #0F2544 !important; }
      .email-code-text { color: #0F2544 !important; }
      .email-btn-secondary { background-color: #FFFFFF !important; color: #0F2544 !important; }
      .email-btn-primary { background-color: #0B6B63 !important; color: #FFFFFF !important; }
      .email-link { color: #0B6B63 !important; }
      .email-footer { color: #1E3454 !important; }
      .email-footer-sub { color: #334E68 !important; }
    }
    [data-ogsb] .email-bg { background-color: #DFF3F4 !important; }
    [data-ogsb] .email-header { background-color: #FFFFFF !important; }
    [data-ogsc] .email-header-text, [data-ogsc] .email-greeting, [data-ogsc] .email-code-label, [data-ogsc] .email-code-text { color: #0F2544 !important; }
    [data-ogsc] .email-header-sub, [data-ogsc] .email-body-text, [data-ogsc] .email-footer-sub { color: #334E68 !important; }
    [data-ogsb] .email-hero { background-color: #0C1F3A !important; }
    [data-ogsc] .email-hero-kicker { color: #5EEAD4 !important; }
    [data-ogsc] .email-hero-title { color: #FFFFFF !important; }
    [data-ogsc] .email-hero-text { color: #E2E8F0 !important; }
    [data-ogsb] .email-card { background-color: #FFFFFF !important; }
    [data-ogsb] .email-code-well { background-color: #F4F7FA !important; }
    [data-ogsb] .email-btn-secondary { background-color: #FFFFFF !important; }
    [data-ogsc] .email-btn-secondary { color: #0F2544 !important; }
    [data-ogsb] .email-btn-primary { background-color: #0B6B63 !important; }
    [data-ogsc] .email-btn-primary { color: #FFFFFF !important; }
    [data-ogsc] .email-link { color: #0B6B63 !important; }
    [data-ogsc] .email-footer { color: #1E3454 !important; }
  </style>
</head>
<body class="email-bg" bgcolor="#DFF3F4" style="margin:0; padding:0; background-color:#DFF3F4; color:#0F2544; color-scheme:light only; -webkit-font-smoothing:antialiased;">
<table class="email-bg" ${table} bgcolor="#DFF3F4" style="${outerBg}">
  <tr>
    <td align="center" style="padding:26px 14px 32px;">
      <table ${table} style="max-width:560px; width:100%;">
        <!-- Floating Liquid Glass Header -->
        <tr>
          <td style="padding:0 0 16px;">
            <table class="email-header" ${table} bgcolor="#FFFFFF" style="${glassHeader}">
              <tr>
                <td align="left" style="vertical-align:middle;">
                  <span style="${brandMark}">IFL</span>
                  <span class="email-header-text" style="display:inline-block; margin-left:10px; font-size:15px; font-weight:700; color:#0F2544; letter-spacing:-0.02em; vertical-align:middle;">Portal Anggota IFL</span>
                </td>
                <td class="email-header-sub" align="right" style="vertical-align:middle; font-size:12px; font-weight:600; color:#334E68; white-space:nowrap;">
                  Evaluasi Internal
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Navy Liquid Glass Hero -->
        <tr>
          <td class="email-hero" bgcolor="#0C1F3A" style="${heroGlass}">
            <p class="email-hero-kicker" style="margin:0 0 12px; font-size:13px; font-weight:600; letter-spacing:0.01em; color:#5EEAD4;">${p.kickerHtml}</p>
            <h1 class="email-hero-title" style="margin:0; font-size:28px; line-height:1.18; font-weight:700; letter-spacing:-0.025em; color:#FFFFFF;">${p.titleHtml}</h1>
            <p class="email-hero-text" style="margin:12px 0 0; font-size:15px; line-height:1.58; color:#E2E8F0;">${p.leadHtml}</p>
            <table ${table} style="margin-top:20px;">
              <tr>
                <td class="email-hero-text" style="border-top:1px solid rgba(255,255,255,0.20); padding-top:14px; font-size:12px; font-weight:500; color:#DCE7F3; letter-spacing:0.005em;">
                  Akses pribadi &amp; terlindungi &middot; Indonesian Future Leaders Malang
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <tr><td style="height:14px; font-size:0; line-height:0;">&nbsp;</td></tr>

        <!-- Frosted White Liquid Glass Card -->
        <tr>
          <td class="email-card" bgcolor="#FFFFFF" style="${bodyGlass}">
            <p class="email-greeting" style="margin:0 0 10px; font-size:17px; line-height:1.45; color:#0F2544; letter-spacing:-0.01em;">${p.greetingHtml}</p>
            <div class="email-body-text" style="font-size:15px; line-height:1.68; color:#334E68;">
              ${p.bodyHtml}
            </div>

            <p class="email-code-label" style="margin:24px 0 10px; font-size:14px; font-weight:600; color:#0F2544;">${p.codeLabel}</p>
            <table ${table}>
              <tr>
                <td class="email-code-well" align="center" bgcolor="#F4F7FA" style="${codeWell}">
                  <span class="email-code-text" style="font-family:${MONO}; font-size:32px; line-height:1.1; font-weight:700; letter-spacing:10px; padding-left:10px; color:#0F2544; font-variant-numeric:tabular-nums; -webkit-user-select:all; user-select:all;">${p.codeHtml}</span>
                </td>
              </tr>
            </table>

            <p style="margin:14px 0 0; text-align:center;">
              <a class="email-btn-secondary" href="${p.copyUrlHtml}" target="_blank" style="${secondaryBtn}">Salin kode</a>
            </p>
            <p class="email-body-text" style="margin:10px 0 24px; font-size:13px; line-height:1.55; color:#334E68; text-align:center;">${p.codeNote}</p>

            <a class="email-btn-primary" href="${p.ctaUrlHtml}" target="_blank" style="${primaryBtn}">${p.ctaLabel}</a>

            <table ${table} style="margin-top:22px;">
              <tr>
                <td class="email-body-text" style="border-top:1px solid rgba(15,37,68,0.10); padding-top:16px; font-size:12px; line-height:1.6; color:#334E68; text-align:center;">
                  Tombol tidak bisa dibuka? Salin tautan ini ke browser:<br>
                  <a class="email-link" href="${p.ctaUrlHtml}" style="color:#0B6B63; font-weight:600; text-decoration:none; word-break:break-all;">${p.ctaUrlHtml}</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Quiet Footer -->
        <tr>
          <td class="email-footer" style="padding:20px 10px 0; font-size:13px; line-height:1.6; color:#1E3454; text-align:center;">
            <strong>Salam, Supervision &amp; Recruitment (HRD)</strong><br>
            <span class="email-footer-sub" style="font-size:12px; color:#334E68;">Bantuan: Manajer Supervision &amp; Recruitment, Andika Dwi (supervisioniflmalang@gmail.com).<br>Email otomatis. Jaga kerahasiaan kodemu dan jangan membalas pesan ini.</span>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}
