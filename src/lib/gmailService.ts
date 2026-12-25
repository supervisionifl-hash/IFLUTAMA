import { buildCopyUrl, renderEmail } from './emailTemplate';
import type { AdminMember } from './types';
import { buildReminderMessage, formatDeadlineId } from './utils';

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

export function buildInvitationEmail(
  member: AdminMember,
  formUrl: string,
  periodName = ''
): InvitationEmailContent {
  const nama = member.name.trim();
  const jabatan = member.role.trim();
  const departemen = member.department.trim();
  const divisi = member.division.trim();
  const kodeUnik = member.code.trim();
  const safeUrl = sanitizeHeaderValue(formUrl);

  const namaEsc = escapeHtml(nama);
  const urlEsc = escapeHtml(safeUrl);
  const periode = periodName.trim();

  const subject = `Undangan Peer Assessment — Kode Akses Evaluasi Internal | ${nama}`;

  const profile = [
    ['Departemen', departemen],
    ['Divisi', divisi],
    ['Jabatan', jabatan],
  ].filter(([, value]) => value);

  const plainBody =
    `Halo ${nama},\n\n` +
    (periode ? `${periode}\n` : '') +
    profile.map(([label, value]) => `${label}: ${value}\n`).join('') +
    `\nBerikut kode unik Anda untuk mengisi peer assessment: ${kodeUnik}\n` +
    `Silakan isi formulir pada tautan berikut:\n${safeUrl}\n\n` +
    `Salam,\nSupervision & Recruitment (HRD)\nBantuan: Manajer Supervision & Recruitment, Andika Dwi (supervisioniflmalang@gmail.com)`;

  const profileHtml = profile.length
    ? `<p style="margin:14px 0 0; font-size:15px; line-height:1.75; color:#334E68;">${profile
        .map(([label, value]) => `${label}: <strong style="color:#0F2544;">${escapeHtml(value)}</strong>`)
        .join('<br>')}</p>`
    : '';

  const htmlBody = renderEmail({
    kickerHtml: escapeHtml(periode || 'Evaluasi Internal IFL Chapter Malang'),
    titleHtml: 'Saatnya Peer Assessment',
    leadHtml: 'Isi setiap butir dengan jujur, objektif, dan membangun.',
    greetingHtml: `Halo, Leaders <strong>${namaEsc}</strong>`,
    bodyHtml: `<p style="margin:0; font-size:15px; line-height:1.68; color:#334E68;">Ini kode unik pribadimu untuk masuk ke portal dan mengisi penilaian.</p>${profileHtml}`,
    codeLabel: 'Kode unik 5 digit',
    codeHtml: escapeHtml(kodeUnik),
    copyUrlHtml: escapeHtml(buildCopyUrl(safeUrl, kodeUnik)),
    codeNote: 'Jangan bagikan kode ini kepada siapa pun.',
    ctaLabel: 'Buka Portal Anggota',
    ctaUrlHtml: urlEsc,
  });

  return { subject, plainBody, htmlBody };
}

export class GmailAuthExpiredError extends Error {
  constructor() {
    super('Sesi izin Gmail berakhir. Silakan klik Hubungkan Gmail untuk mengirim ulang.');
    this.name = 'GmailAuthExpiredError';
  }
}

export async function sendInvitationViaGmail(params: {
  accessToken: string;
  member: AdminMember;
  formUrl: string;
  periodName?: string;
}): Promise<void> {
  const { accessToken, member, formUrl, periodName } = params;
  const recipient = sanitizeHeaderValue(member.email);
  const { subject, plainBody, htmlBody } = buildInvitationEmail(member, formUrl, periodName);
  const boundary = `ifl_pa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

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

export function buildRaportOtpEmail(params: {
  member: AdminMember;
  periodName: string;
  otp: string;
  appUrl: string;
}): InvitationEmailContent {
  const { member, periodName, otp, appUrl } = params;
  const nama = member.name.trim();
  const safeUrl = sanitizeHeaderValue(appUrl);
  const namaEsc = escapeHtml(nama);
  const periodEsc = escapeHtml(periodName);
  const otpEsc = escapeHtml(otp);
  const urlEsc = escapeHtml(safeUrl);

  const subject = `Kode OTP Raport Anggota IFL — ${periodName} | ${nama}`;
  const plainBody =
    `Halo ${nama},\n\n` +
    `Raport Anggota IFL (${periodName}) Anda sudah diterbitkan.\n` +
    `Gunakan kode OTP berikut untuk membuka raport Anda: ${otp}\n\n` +
    `Buka aplikasi: ${safeUrl}\n` +
    `Kode OTP berlaku selama 24 jam. Jangan bagikan kode ini kepada siapa pun.\n\n` +
    `Salam,\nSupervision & Recruitment (HRD)\nBantuan: Manajer Supervision & Recruitment, Andika Dwi (supervisioniflmalang@gmail.com)`;

  const htmlBody = renderEmail({
    kickerHtml: periodEsc,
    titleHtml: 'Raport kamu sudah terbit',
    leadHtml: 'Lihat capaian kinerja, kehadiran dan keaktifan, serta penilaian sejawatmu.',
    greetingHtml: `Halo, Leaders <strong>${namaEsc}</strong>`,
    bodyHtml: '<p style="margin:0; font-size:15px; line-height:1.68; color:#334E68;">Masuk memakai kode unik 5 digit, lalu masukkan OTP ini untuk membuka <strong>Raport Saya</strong>.</p>',
    codeLabel: 'Kode OTP',
    codeHtml: otpEsc,
    copyUrlHtml: escapeHtml(buildCopyUrl(safeUrl, otp)),
    codeNote: 'Berlaku 24 jam. Jangan bagikan kode ini kepada siapa pun.',
    ctaLabel: 'Buka Raport Saya',
    ctaUrlHtml: urlEsc,
  });

  return { subject, plainBody, htmlBody };
}

export async function sendRaportOtpViaGmail(params: {
  accessToken: string;
  member: AdminMember;
  periodName: string;
  otp: string;
  appUrl: string;
}): Promise<void> {
  const { accessToken, member, periodName, otp, appUrl } = params;
  const recipient = sanitizeHeaderValue(member.email);
  const { subject, plainBody, htmlBody } = buildRaportOtpEmail({
    member,
    periodName,
    otp,
    appUrl,
  });
  const boundary = `ifl_otp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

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

export function buildReminderEmail(params: {
  member: AdminMember;
  periodName: string;
  deadline: string;
  remaining: number;
  total: number;
  appUrl: string;
}): InvitationEmailContent {
  const { member, periodName, deadline, remaining, total, appUrl } = params;
  const nama = member.name.trim();
  const kodeUnik = member.code.trim();
  const safeUrl = sanitizeHeaderValue(appUrl);
  const cleanPeriod = periodName.trim();
  const namaEsc = escapeHtml(nama);
  const periodEsc = escapeHtml(cleanPeriod || 'Evaluasi Internal IFL Chapter Malang');
  const urlEsc = escapeHtml(safeUrl);
  const deadlineLabel = deadline ? formatDeadlineId(deadline) : '';
  const deadlineText = deadlineLabel ? ` sebelum <strong>${escapeHtml(deadlineLabel)}</strong>` : '';

  const subject = `Pengingat Peer Assessment (${remaining}/${total} tersisa) — ${cleanPeriod || 'IFL'} | ${nama}`;
  const plainBody =
    buildReminderMessage(nama, remaining, total, deadline, cleanPeriod) +
    (kodeUnik ? `\n\nKode unik 5 digit: ${kodeUnik}` : '') +
    `\nBuka portal: ${safeUrl}`;

  const htmlBody = renderEmail({
    kickerHtml: periodEsc,
    titleHtml: 'Pengingat Peer Assessment',
    leadHtml: `Masih tersisa ${remaining} dari ${total} rekan yang perlu kamu nilai.`,
    greetingHtml: `Halo, Leaders <strong>${namaEsc}</strong>`,
    bodyHtml: `<p style="margin:0; font-size:15px; line-height:1.68; color:#334E68;">Saat ini masih tersisa <strong>${remaining} dari ${total}</strong> rekan yang perlu kamu nilai${deadlineText}. Mohon isi dengan jujur, objektif, dan membangun.</p>`,
    codeLabel: 'Kode unik 5 digit',
    codeHtml: escapeHtml(kodeUnik),
    copyUrlHtml: escapeHtml(buildCopyUrl(safeUrl, kodeUnik)),
    codeNote: 'Jangan bagikan kode ini kepada siapa pun.',
    ctaLabel: 'Buka Portal Anggota',
    ctaUrlHtml: urlEsc,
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
}): Promise<void> {
  const { accessToken, member, periodName, deadline, remaining, total, appUrl } = params;
  const recipient = sanitizeHeaderValue(member.email);
  const { subject, plainBody, htmlBody } = buildReminderEmail({
    member,
    periodName,
    deadline,
    remaining,
    total,
    appUrl,
  });
  const boundary = `ifl_rem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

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


