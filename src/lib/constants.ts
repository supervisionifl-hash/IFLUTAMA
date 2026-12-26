import { currentTermRaport, periodNameFor } from './termRaport';

export const PRIMARY_ADMIN_EMAILS = [
  'supervision.ifl@gmail.com',
  'supervisioniflmalang@gmail.com',
] as const;
export const PRIMARY_ADMIN_EMAIL = PRIMARY_ADMIN_EMAILS[0];

export function isPrimaryAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const lower = email.trim().toLowerCase();
  return PRIMARY_ADMIN_EMAILS.some((admin) => admin.toLowerCase() === lower);
}

export const DEFAULT_PERIOD_ID = 'periode-1';
const { startYear, no } = currentTermRaport();
export const DEFAULT_PERIOD_NAME = periodNameFor(startYear, no);

export const APP_TITLE = 'Portal Anggota IFL';
export const DEFAULT_PORTAL_URL = 'https://supervifl.vercel.app';
export const DEFAULT_SUBTITLE = DEFAULT_PERIOD_NAME;

export const MEMBER_GREETING_TITLE = 'Halo, Leaders';
export const MEMBER_INTRO_TEXT =
  'Mengingat beberapa program dan proyek telah berjalan, saatnya kita saling melakukan evaluasi. Mohon isi setiap butir dengan jujur, objektif, dan membangun.';
export const MEMBER_CLOSING_TEXT =
  'Salam, Supervision & Recruitment (HRD).';

export const DEFAULT_QUESTIONS: string[] = [
  'Apakah Dia menyelesaikan tugasnya dengan baik dan tepat waktu?',
  'Apakah Dia membantu anggota tim yang mengalami kesulitan dalam menyelesaikan pekerjaannya?',
  'Apakah Dia mendengarkan atau menghargai pendapat serta kontribusi anggota tim lainnya?',
  'Apakah Dia berkomunikasi dengan baik tanpa menyakiti perasaan anggota tim lainnya?',
  'Apakah Dia memperhatikan perkembangan pekerjaan tim dan mengetahui tugas yang perlu dilakukan setiap anggota?',
  'Apakah Dia menyampaikan masalah yang dapat menghambat pekerjaan tim serta memberikan saran untuk mengatasinya?',
  'Apakah Dia mendorong tim untuk menghasilkan pekerjaan yang baik dan sesuai dengan standar?',
  'Apakah Dia mengutamakan hasil kerja yang terbaik meskipun tidak ada imbalan?',
  'Apakah Dia memiliki pengetahuan dan keterampilan yang cukup untuk menjalankan tugasnya?',
  'Apakah Dia berusaha mempelajari hal baru untuk meningkatkan kemampuan dalam bekerja?',
  'Apakah Dia menunjukkan kepedulian ketika anggota tim sedang sakit, tidak ada kabar, atau membutuhkan bantuan?',
  'Apakah Dia mudah dihubungi ketika diperlukan untuk koordinasi atau pekerjaan?',
];

export const DEFAULT_OPEN_QUESTION =
  'Tuliskan kritik, saran, apresiasi, serta pengalaman suka maupun duka selama bekerja bersama dia!';

export const SCALE_LABELS: Record<number, { short: string; full: string }> = {
  1: { short: 'Sangat Tidak Baik', full: '1 · Sangat Tidak Baik' },
  2: { short: 'Kurang Baik', full: '2 · Kurang Baik' },
  3: { short: 'Cukup Baik', full: '3 · Cukup Baik' },
  4: { short: 'Baik', full: '4 · Baik' },
  5: { short: 'Sangat Baik', full: '5 · Sangat Baik' },
};

export const CATME_TABLE_ROWS = [
  { number: '1–2', source: 'Contributing to the Team’s Work' },
  { number: '3–4', source: 'Interacting with Teammates' },
  { number: '5–6', source: 'Keeping the Team on Track' },
  { number: '7–8', source: 'Expecting Quality' },
  { number: '9–10', source: 'Having Relevant Knowledge, Skills, and Abilities (KSAs)' },
  { number: '11', source: 'Indikator tambahan: Empathy and Care' },
  { number: '12', source: 'Indikator tambahan: Availability' },
] as const;

export const CATME_INTRO =
  'Instrumen ini disusun dengan mengadaptasi lima dimensi CATME-B (Ohland et al., 2012) dan menambahkan aspek penilaian sesuai kebutuhan organisasi.';

export const CATME_NOTES = [
  'Pertanyaan nomor 1–10 diadaptasi dari deskripsi perilaku (behavioral anchors) dalam CATME-B.',
  'Pertanyaan nomor 11–12 merupakan indikator tambahan yang disusun berdasarkan kebutuhan penilaian dalam organisasi.',
  'Seluruh pertanyaan ditujukan untuk menilai perilaku rekan kerja berdasarkan pengalaman dan pengamatan selama periode kepengurusan.',
] as const;

export const CATME_REFERENCE =
  'Ohland, M. W., Loughry, M. L., Woehr, D. J., Bullard, L. G., Felder, R. M., Finelli, C. J., Layton, R. A., Pomeranz, H. R., & Schmucker, D. G. (2012). The comprehensive assessment of team member effectiveness: Development of a behaviorally anchored rating scale for self- and peer evaluation. Academy of Management Learning & Education, 11(4), 609–630.';
export const CATME_REFERENCE_DOI = 'https://doi.org/10.5465/amle.2010.0177';

export const DEFAULT_QUESTION_ITEMS = [
  ...DEFAULT_QUESTIONS.map((text, idx) => ({
    id: `q${idx + 1}`,
    text,
    type: 'scale' as const,
    required: true,
  })),
  {
    id: 'open_comment',
    text: DEFAULT_OPEN_QUESTION,
    type: 'text' as const,
    required: true,
  },
];

export const RELATIONSHIP_OPTIONS = ['Atasan', 'Teman Sebaya', 'Bawahan'] as const;

// Security constraints synchronized with firebase-blueprint.json & firestore.rules
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 12;
export const CODE_REGEX =
  /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/;
export const CODE_NORMALIZED_REGEX = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{12}$/;
export const HASH_REGEX = /^[a-f0-9]{64}$/;
export const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 10 * 60 * 1000; // 10 minutes
export const MEMBER_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

export const LOGIN_ATTEMPT_KEY = 'ifl_pa_login_attempts_v1';
export const MEMBER_SESSION_KEY = 'ifl_pa_member_session_v1';
export const DRAFT_STORAGE_PREFIX = 'ifl_pa_draft_v1_';
