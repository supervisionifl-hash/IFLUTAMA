import { ACCENT_PALETTES } from './appearanceTypes';
import {
  DEFAULT_EMAIL_INVITATION_COPY,
  DEFAULT_EMAIL_RAPORT_COPY,
  DEFAULT_EMAIL_REMINDER_COPY,
  DEFAULT_EMAIL_THEME,
  interpolateEmailVars,
  renderSafeEmailTextHtml,
  stripEmailMarkdown,
  type EmailSettingsDoc,
} from './emailConfig';
import { buildCopyUrl, renderEmail } from './emailTemplate';
import type { AdminMember, PublishedRaport } from './types';
import { formatDeadlineId } from './utils';

export const MAX_EMAILS_PER_RUN = 50;

export function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHeaderValue(value: string): string {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

function sanitizeHttpUrl(rawUrl: string): string {
  const clean = sanitizeHeaderValue(rawUrl);
  if (/^https?:\/\//i.test(clean)) return clean;
  if (!clean) return 'https://';
  return `https://${clean}`;
}

export function isValidRecipientEmail(email: string): boolean {
  const clean = email.trim();
  const lower = clean.toLowerCase();
  if (!clean || lower === 'belum ada' || clean === '-') return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

export function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function encodeBase64UrlUtf8(str: string): string {
  return encodeBase64Utf8(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeRfc2047Subject(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  return `=?UTF-8?B?${encodeBase64Utf8(clean)}?=`;
}

export interface InvitationEmailContent {
  subject: string;
  plainBody: string;
  htmlBody: string;
}

export class GmailAuthExpiredError extends Error {
  constructor() {
    super('Sesi izin Gmail berakhir. Silakan klik Hubungkan Gmail untuk mengirim ulang.');
    this.name = 'GmailAuthExpiredError';
  }
}

async function sendMimeViaGmail(params: {
  accessToken: string;
  to: string;
  subject: string;
  plainBody: string;
  htmlBody: string;
  boundaryPrefix: string;
}): Promise<void> {
  const { accessToken, to, subject, plainBody, htmlBody, boundaryPrefix } = params;
  const recipient = sanitizeHeaderValue(to);
  const boundary = `${boundaryPrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

  const mimeLines = [
    `To: ${recipient}`,
    `Subject: ${encodeRfc2047Subject(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Utf8(plainBody),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Utf8(htmlBody),
    '',
    `--${boundary}--`,
  ];

  const raw = encodeBase64UrlUtf8(mimeLines.join('\r\n'));

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (res.status === 401) {
    throw new GmailAuthExpiredError();
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let message = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      if (errText) message = errText.slice(0, 180);
    }
    throw new Error(message);
  }
}

export function buildInvitationEmail(
  member: AdminMember,
  formUrl: string,
  periodName = '',
  emailSettings?: EmailSettingsDoc,
  deadline = ''
): InvitationEmailContent {
  const theme = emailSettings?.theme ?? DEFAULT_EMAIL_THEME;
  const tpl = emailSettings?.invitation ?? DEFAULT_EMAIL_INVITATION_COPY;

  const nama = member.name.trim();
  const jabatan = member.role.trim();
  const departemen = member.department.trim();
  const divisi = member.division.trim();
  const kodeUnik = member.code.trim();
  const safeUrl = sanitizeHttpUrl(formUrl);
  const periode = periodName.trim() || 'Evaluasi Internal IFL Chapter Malang';
  const tenggat = deadline ? formatDeadlineId(deadline) : '-';

  const vars = {
    nama,
    periode,
    kode: kodeUnik,
    departemen,
    divisi,
    jabatan,
    tenggat,
    tautan: safeUrl,
  };

  const subject = sanitizeHeaderValue(
    stripEmailMarkdown(interpolateEmailVars(tpl.subject, vars))
  );
  const kickerRaw = stripEmailMarkdown(interpolateEmailVars(tpl.kicker, vars));
  const titleRaw = stripEmailMarkdown(interpolateEmailVars(tpl.title, vars));
  const leadRaw = stripEmailMarkdown(interpolateEmailVars(tpl.lead, vars));
  const greetingRaw = interpolateEmailVars(tpl.greeting, vars);
  const bodyRaw = interpolateEmailVars(tpl.body, vars);
  const codeLabel = stripEmailMarkdown(interpolateEmailVars(tpl.codeLabel, vars));
  const copyButtonLabel = stripEmailMarkdown(interpolateEmailVars(tpl.copyButtonLabel, vars));
  const codeNote = stripEmailMarkdown(interpolateEmailVars(tpl.codeNote, vars));
  const ctaLabel = stripEmailMarkdown(interpolateEmailVars(tpl.ctaLabel, vars)) || 'Buka Portal Anggota';
  const fallbackLinkNote = stripEmailMarkdown(interpolateEmailVars(tpl.fallbackLinkNote, vars));

  const profile = [
    ['Departemen', departemen],
    ['Divisi', divisi],
    ['Jabatan', jabatan],
  ].filter(([, value]) => value);

  const footerPlain = [theme.footerGreeting, theme.footerSub].filter(Boolean).join('\n');

  const plainBody =
    `${stripEmailMarkdown(greetingRaw)}\n\n` +
    `${periode}\n` +
    (theme.showProfileInfo && profile.length
      ? `${profile.map(([label, value]) => `${label}: ${value}`).join('\n')}\n\n`
      : '\n') +
    `${stripEmailMarkdown(bodyRaw)}\n` +
    (tpl.showCodeBox && kodeUnik ? `\n${codeLabel}: ${kodeUnik}\n${codeNote}\n` : '\n') +
    `${ctaLabel}: ${safeUrl}\n\n` +
    footerPlain;

  const profileHtml =
    theme.showProfileInfo && profile.length
      ? `<p style="margin:14px 0 0; font-size:15px; line-height:1.75; color:#334E68;">${profile
          .map(([label, value]) => `${label}: <strong style="color:#0F2544;">${escapeHtml(value)}</strong>`)
          .join('<br>')}</p>`
      : '';

  const htmlBody = renderEmail({
    kickerHtml: escapeHtml(kickerRaw),
    titleHtml: escapeHtml(titleRaw),
    leadHtml: escapeHtml(leadRaw),
    greetingHtml: renderSafeEmailTextHtml(greetingRaw),
    bodyHtml: `<p style="margin:0; font-size:15px; line-height:1.68; color:#334E68;">${renderSafeEmailTextHtml(bodyRaw)}</p>${profileHtml}`,
    codeLabel,
    codeHtml: escapeHtml(kodeUnik),
    copyUrlHtml: escapeHtml(buildCopyUrl(safeUrl, kodeUnik)),
    copyButtonLabel,
    codeNote,
    ctaLabel,
    ctaUrlHtml: escapeHtml(safeUrl),
    fallbackLinkNote,
    showCodeBox: tpl.showCodeBox,
    theme,
  });

  return { subject, plainBody, htmlBody };
}

export async function sendInvitationViaGmail(params: {
  accessToken: string;
  member: AdminMember;
  formUrl: string;
  periodName?: string;
  emailSettings?: EmailSettingsDoc;
  deadline?: string;
}): Promise<void> {
  const { accessToken, member, formUrl, periodName, emailSettings, deadline } = params;
  const { subject, plainBody, htmlBody } = buildInvitationEmail(
    member,
    formUrl,
    periodName,
    emailSettings,
    deadline
  );
  await sendMimeViaGmail({
    accessToken,
    to: member.email,
    subject,
    plainBody,
    htmlBody,
    boundaryPrefix: 'ifl_pa',
  });
}

function formatScoreId(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '-';
  return val.toFixed(2).replace('.', ',');
}

export function buildRaportPublishedEmail(params: {
  member: AdminMember;
  snapshot: Pick<PublishedRaport, 'version' | 'finalScore' | 'grade' | 'periodName'>;
  portalUrl: string;
  periodName?: string;
  emailSettings?: EmailSettingsDoc;
}): InvitationEmailContent {
  const { member, snapshot, portalUrl, periodName, emailSettings } = params;
  const theme = emailSettings?.theme ?? DEFAULT_EMAIL_THEME;
  const tpl = emailSettings?.raport ?? DEFAULT_EMAIL_RAPORT_COPY;
  const accent = ACCENT_PALETTES[theme.accent] ?? ACCENT_PALETTES.teal;

  const nama = member.name.trim();
  const jabatan = member.role.trim();
  const departemen = member.department.trim();
  const divisi = member.division.trim();
  const kodeUnik = member.code.trim();
  const safeUrl = sanitizeHttpUrl(portalUrl);
  const periode = (periodName || snapshot.periodName || '').trim() || 'Evaluasi Internal IFL Chapter Malang';
  const versi = String(snapshot.version || 1);
  const nilaiAkhir = formatScoreId(snapshot.finalScore);
  const predikat = (snapshot.grade || '-').trim() || '-';

  const vars = {
    nama,
    periode,
    kode: kodeUnik,
    versi,
    nilai_akhir: nilaiAkhir,
    predikat,
    departemen,
    divisi,
    jabatan,
    tautan: safeUrl,
  };

  const subject = sanitizeHeaderValue(
    stripEmailMarkdown(interpolateEmailVars(tpl.subject, vars))
  );
  const kickerRaw = stripEmailMarkdown(interpolateEmailVars(tpl.kicker, vars));
  const titleRaw = stripEmailMarkdown(interpolateEmailVars(tpl.title, vars));
  const leadRaw = stripEmailMarkdown(interpolateEmailVars(tpl.lead, vars));
  const greetingRaw = interpolateEmailVars(tpl.greeting, vars);
  const bodyRaw = interpolateEmailVars(tpl.body, vars);
  const codeLabel = stripEmailMarkdown(interpolateEmailVars(tpl.codeLabel, vars));
  const copyButtonLabel = stripEmailMarkdown(interpolateEmailVars(tpl.copyButtonLabel, vars));
  const codeNote = stripEmailMarkdown(interpolateEmailVars(tpl.codeNote, vars));
  const ctaLabel = stripEmailMarkdown(interpolateEmailVars(tpl.ctaLabel, vars)) || 'Lihat Raport Sekarang';
  const fallbackLinkNote = stripEmailMarkdown(interpolateEmailVars(tpl.fallbackLinkNote, vars));

  const footerPlain = [theme.footerGreeting, theme.footerSub].filter(Boolean).join('\n');

  const plainBody =
    `${stripEmailMarkdown(greetingRaw)}\n\n` +
    `${periode} (Raport v${versi})\n` +
    (theme.showScoreSummary && snapshot.finalScore !== null
      ? `Nilai Akhir: ${nilaiAkhir} | Predikat: ${predikat}\n`
      : '') +
    `\n${stripEmailMarkdown(bodyRaw)}\n` +
    (tpl.showCodeBox && kodeUnik ? `\n${codeLabel}: ${kodeUnik}\n${codeNote}\n` : '\n') +
    `${ctaLabel}: ${safeUrl}\n\n` +
    footerPlain;

  const scoreSummaryHtml =
    theme.showScoreSummary && snapshot.finalScore !== null
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 0; background-color:${accent.soft}; border:1px solid ${accent.main}33; border-radius:16px;">
          <tr>
            <td style="padding:14px 18px;">
              <p style="margin:0 0 2px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:${accent.dark};">Ringkasan Hasil</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="font-size:24px; font-weight:700; color:#0F2544; font-variant-numeric:tabular-nums;">${escapeHtml(nilaiAkhir)}</td>
                  <td align="right" style="font-size:14px; font-weight:700; color:${accent.dark};">${escapeHtml(predikat)}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>`
      : '';

  const htmlBody = renderEmail({
    kickerHtml: escapeHtml(kickerRaw),
    titleHtml: escapeHtml(titleRaw),
    leadHtml: escapeHtml(leadRaw),
    greetingHtml: renderSafeEmailTextHtml(greetingRaw),
    bodyHtml: `<p style="margin:0; font-size:15px; line-height:1.68; color:#334E68;">${renderSafeEmailTextHtml(bodyRaw)}</p>`,
    extraBlockHtml: scoreSummaryHtml,
    codeLabel,
    codeHtml: escapeHtml(kodeUnik),
    copyUrlHtml: escapeHtml(buildCopyUrl(safeUrl, kodeUnik)),
    copyButtonLabel,
    codeNote,
    ctaLabel,
    ctaUrlHtml: escapeHtml(safeUrl),
    fallbackLinkNote,
    showCodeBox: tpl.showCodeBox,
    theme,
  });

  return { subject, plainBody, htmlBody };
}

export async function sendRaportEmailViaGmail(params: {
  accessToken: string;
  member: AdminMember;
  snapshot: Pick<PublishedRaport, 'version' | 'finalScore' | 'grade' | 'periodName'>;
  portalUrl: string;
  periodName?: string;
  emailSettings?: EmailSettingsDoc;
}): Promise<void> {
  const { accessToken, member, snapshot, portalUrl, periodName, emailSettings } = params;
  const { subject, plainBody, htmlBody } = buildRaportPublishedEmail({
    member,
    snapshot,
    portalUrl,
    periodName,
    emailSettings,
  });
  await sendMimeViaGmail({
    accessToken,
    to: member.email,
    subject,
    plainBody,
    htmlBody,
    boundaryPrefix: 'ifl_rpt',
  });
}

export function buildReminderEmail(params: {
  member: AdminMember;
  periodName: string;
  deadline: string;
  remaining: number;
  total: number;
  appUrl: string;
  emailSettings?: EmailSettingsDoc;
}): InvitationEmailContent {
  const { member, periodName, deadline, remaining, total, appUrl, emailSettings } = params;
  const theme = emailSettings?.theme ?? DEFAULT_EMAIL_THEME;
  const tpl = emailSettings?.reminder ?? DEFAULT_EMAIL_REMINDER_COPY;

  const nama = member.name.trim();
  const kodeUnik = member.code.trim();
  const safeUrl = sanitizeHttpUrl(appUrl);
  const cleanPeriod = periodName.trim() || 'Evaluasi Internal IFL Chapter Malang';
  const deadlineLabel = deadline ? formatDeadlineId(deadline) : 'batas waktu yang ditentukan';

  const vars = {
    nama,
    periode: cleanPeriod,
    kode: kodeUnik,
    sisa: String(remaining),
    total: String(total),
    tenggat: deadlineLabel,
    tautan: safeUrl,
  };

  const subject = sanitizeHeaderValue(
    stripEmailMarkdown(interpolateEmailVars(tpl.subject, vars))
  );
  const kickerRaw = stripEmailMarkdown(interpolateEmailVars(tpl.kicker, vars));
  const titleRaw = stripEmailMarkdown(interpolateEmailVars(tpl.title, vars));
  const leadRaw = stripEmailMarkdown(interpolateEmailVars(tpl.lead, vars));
  const greetingRaw = interpolateEmailVars(tpl.greeting, vars);
  const bodyRaw = interpolateEmailVars(tpl.body, vars);
  const codeLabel = stripEmailMarkdown(interpolateEmailVars(tpl.codeLabel, vars));
  const copyButtonLabel = stripEmailMarkdown(interpolateEmailVars(tpl.copyButtonLabel, vars));
  const codeNote = stripEmailMarkdown(interpolateEmailVars(tpl.codeNote, vars));
  const ctaLabel = stripEmailMarkdown(interpolateEmailVars(tpl.ctaLabel, vars)) || 'Buka Portal Anggota';
  const fallbackLinkNote = stripEmailMarkdown(interpolateEmailVars(tpl.fallbackLinkNote, vars));

  const footerPlain = [theme.footerGreeting, theme.footerSub].filter(Boolean).join('\n');

  const plainBody =
    `${stripEmailMarkdown(greetingRaw)}\n\n` +
    `${stripEmailMarkdown(bodyRaw)}\n` +
    (tpl.showCodeBox && kodeUnik ? `\n${codeLabel}: ${kodeUnik}\n${codeNote}\n` : '\n') +
    `${ctaLabel}: ${safeUrl}\n\n` +
    footerPlain;

  const htmlBody = renderEmail({
    kickerHtml: escapeHtml(kickerRaw),
    titleHtml: escapeHtml(titleRaw),
    leadHtml: escapeHtml(leadRaw),
    greetingHtml: renderSafeEmailTextHtml(greetingRaw),
    bodyHtml: `<p style="margin:0; font-size:15px; line-height:1.68; color:#334E68;">${renderSafeEmailTextHtml(bodyRaw)}</p>`,
    codeLabel,
    codeHtml: escapeHtml(kodeUnik),
    copyUrlHtml: escapeHtml(buildCopyUrl(safeUrl, kodeUnik)),
    copyButtonLabel,
    codeNote,
    ctaLabel,
    ctaUrlHtml: escapeHtml(safeUrl),
    fallbackLinkNote,
    showCodeBox: tpl.showCodeBox,
    theme,
  });

  return { subject, plainBody, htmlBody };
}

export async function sendReminderViaGmail(params: {
  accessToken: string;
  member: AdminMember;
  periodName: string;
  deadline: string;
  remaining: number;
  total: number;
  appUrl: string;
  emailSettings?: EmailSettingsDoc;
}): Promise<void> {
  const { accessToken, member, periodName, deadline, remaining, total, appUrl, emailSettings } =
    params;
  const { subject, plainBody, htmlBody } = buildReminderEmail({
    member,
    periodName,
    deadline,
    remaining,
    total,
    appUrl,
    emailSettings,
  });
  await sendMimeViaGmail({
    accessToken,
    to: member.email,
    subject,
    plainBody,
    htmlBody,
    boundaryPrefix: 'ifl_rem',
  });
}
