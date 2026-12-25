export interface CopyFieldDef {
  key: string;
  label: string;
  group: CopyGroupId;
  defaultValue: string;
  multiline?: boolean;
  maxLength?: number;
  hint?: string;
}

export type CopyGroupId =
  | 'identitas'
  | 'login'
  | 'beranda'
  | 'nilai_teman'
  | 'penilaiku'
  | 'profil_raport'
  | 'admin'
  | 'pdf';

export interface CopyGroupDef {
  id: CopyGroupId;
  label: string;
  description: string;
}

export const COPY_GROUPS: CopyGroupDef[] = [
  {
    id: 'identitas',
    label: 'Identitas & Menu',
    description: 'Judul portal, label menu anggota, dan penutup halaman.',
  },
  {
    id: 'login',
    label: 'Halaman Masuk',
    description: 'Judul, petunjuk kode 5 digit, dan tombol di layar masuk anggota.',
  },
  {
    id: 'beranda',
    label: 'Beranda Anggota',
    description: 'Sapaan, judul kartu utama, dan kartu pengingat Penilaiku di Beranda.',
  },
  {
    id: 'nilai_teman',
    label: 'Nilai Teman & Formulir',
    description: 'Pengantar daftar teman, tombol kirim formulir, dan halaman selesai.',
  },
  {
    id: 'penilaiku',
    label: 'Penilaiku & WhatsApp',
    description: 'Judul halaman Penilaiku, tombol pengingat WA, dan templat pesan default.',
  },
  {
    id: 'profil_raport',
    label: 'Profil Saya & Raport Web',
    description: 'Judul Profil Saya, riwayat periode, pengaturan pribadi, dan ringkasan raport di web.',
  },
  {
    id: 'admin',
    label: 'Panel Admin',
    description: 'Nama sub-panel dan kelompok menu di halaman Supervision & Recruitment (HRD).',
  },
  {
    id: 'pdf',
    label: 'PDF Raport',
    description: 'Semua judul tetap, sampul, daftar isi, header/footer, dan catatan di PDF raport.',
  },
];

export const COPY_FIELDS: CopyFieldDef[] = [
  // Identitas & Menu
  { key: 'app_title', label: 'Judul Portal', group: 'identitas', defaultValue: 'Portal Anggota IFL', maxLength: 80 },
  { key: 'nav_home', label: 'Menu Beranda', group: 'identitas', defaultValue: 'Beranda', maxLength: 30 },
  { key: 'nav_peer', label: 'Menu Nilai Teman', group: 'identitas', defaultValue: 'Nilai Teman', maxLength: 30 },
  { key: 'nav_raters', label: 'Menu Penilaiku', group: 'identitas', defaultValue: 'Penilaiku', maxLength: 30 },
  { key: 'nav_profile', label: 'Menu Profil Saya', group: 'identitas', defaultValue: 'Profil Saya', maxLength: 30 },
  { key: 'nav_logout', label: 'Tombol Keluar', group: 'identitas', defaultValue: 'Keluar', maxLength: 24 },
  {
    key: 'member_closing_text',
    label: 'Teks Penutup Halaman',
    group: 'identitas',
    defaultValue: 'Salam hangat, Supervision & Recruitment (HRD)',
    maxLength: 160,
  },

  // Halaman Masuk
  { key: 'login_admin_btn', label: 'Tombol Masuk Admin (atas)', group: 'login', defaultValue: 'Masuk Admin', maxLength: 32 },
  {
    key: 'login_hero_title',
    label: 'Judul Utama Kiri',
    group: 'login',
    defaultValue: 'Ruang anggota untuk menilai teman dan cek raportmu.',
    multiline: true,
    maxLength: 160,
  },
  {
    key: 'login_hero_desc',
    label: 'Penjelasan Kiri',
    group: 'login',
    defaultValue: 'Cukup masukkan kode 5 digit dari Supervision & Recruitment (HRD). Semua jawaban dan raportmu dijaga kerahasiaannya.',
    multiline: true,
    maxLength: 280,
  },
  { key: 'login_hero_badge', label: 'Catatan Aman Bawah', group: 'login', defaultValue: 'Akses aman · Tanpa perlu login email', maxLength: 80 },
  { key: 'login_form_kicker', label: 'Label Kecil Form', group: 'login', defaultValue: 'Masuk Anggota', maxLength: 40 },
  { key: 'login_form_title', label: 'Judul Form Login', group: 'login', defaultValue: 'Masukkan kode 5 digit kamu', maxLength: 80 },
  {
    key: 'login_form_desc',
    label: 'Petunjuk Kode',
    group: 'login',
    defaultValue: 'Tulis persis 5 angka dari pesan Supervision & Recruitment (HRD), termasuk angka 0 di depan.',
    multiline: true,
    maxLength: 200,
  },
  { key: 'login_code_label', label: 'Label Kolom Kode', group: 'login', defaultValue: 'Kode unik', maxLength: 40 },
  { key: 'login_submit_btn', label: 'Tombol Masuk', group: 'login', defaultValue: 'Masuk', maxLength: 32 },
  {
    key: 'login_forgot_help',
    label: 'Teks Bantuan Lupa Kode',
    group: 'login',
    defaultValue: 'Lupa kode? Hubungi Manajer Supervision & Recruitment (HRD), Andika Dwi, agar kode dikirim ulang.',
    multiline: true,
    maxLength: 240,
  },

  // Beranda Anggota
  { key: 'home_greeting', label: 'Sapaan Anggota', group: 'beranda', defaultValue: 'Halo, Leaders', maxLength: 60 },
  { key: 'home_peer_title', label: 'Judul Kartu Nilai Teman', group: 'beranda', defaultValue: 'Nilai Teman', maxLength: 60 },
  {
    key: 'home_peer_desc',
    label: 'Deskripsi Kartu Nilai Teman',
    group: 'beranda',
    defaultValue: 'Isi penilaian untuk rekan satu timmu. Draf tersimpan otomatis di perangkat ini.',
    multiline: true,
    maxLength: 200,
  },
  { key: 'home_peer_btn_start', label: 'Tombol Mulai Nilai Teman', group: 'beranda', defaultValue: 'Mulai Nilai Teman', maxLength: 40 },
  { key: 'home_peer_btn_done', label: 'Tombol Lihat Daftar Teman', group: 'beranda', defaultValue: 'Lihat Daftar Teman', maxLength: 40 },
  { key: 'home_raters_card_title', label: 'Judul Kartu Pengingat Penilaiku', group: 'beranda', defaultValue: 'Penilaiku', maxLength: 60 },
  {
    key: 'home_raters_pending_tpl',
    label: 'Teks Jumlah Belum Menilai',
    group: 'beranda',
    defaultValue: '{count} orang belum menilaimu',
    maxLength: 100,
    hint: 'Gunakan {count} untuk angka otomatis.',
  },
  { key: 'home_raters_btn', label: 'Tombol Buka Penilaiku', group: 'beranda', defaultValue: 'Buka Penilaiku', maxLength: 40 },
  { key: 'home_profile_title', label: 'Judul Kartu Profil & Raport', group: 'beranda', defaultValue: 'Profil Saya & Raport', maxLength: 60 },
  {
    key: 'home_profile_desc_ready',
    label: 'Deskripsi Kartu Saat Raport Terbit',
    group: 'beranda',
    defaultValue: 'Raportmu sudah terbit. Lihat ringkasan nilai dan unduh PDF di Profil Saya.',
    multiline: true,
    maxLength: 200,
  },
  {
    key: 'home_profile_desc_wait',
    label: 'Deskripsi Kartu Saat Belum Terbit',
    group: 'beranda',
    defaultValue: 'Atur profil, cek riwayat periode, dan pantau status raportmu.',
    multiline: true,
    maxLength: 200,
  },
  { key: 'home_profile_btn', label: 'Tombol Buka Profil Saya', group: 'beranda', defaultValue: 'Buka Profil Saya', maxLength: 40 },

  // Nilai Teman & Formulir
  {
    key: 'peer_intro',
    label: 'Pengantar Daftar Teman',
    group: 'nilai_teman',
    defaultValue: 'Terima kasih telah menjadi bagian dari Indonesian Future Leaders! Yuk isi penilaian ini dengan jujur, objektif, dan membangun agar kita bisa bertumbuh bersama menjadi lebih baik.',
    multiline: true,
    maxLength: 360,
  },
  { key: 'peer_list_title', label: 'Judul Daftar Teman', group: 'nilai_teman', defaultValue: 'Daftar Teman', maxLength: 60 },
  { key: 'form_submit_next_btn', label: 'Tombol Kirim & Lanjut', group: 'nilai_teman', defaultValue: 'Kirim & Lanjut Teman Berikutnya', maxLength: 60 },
  { key: 'form_submit_last_btn', label: 'Tombol Kirim Terakhir', group: 'nilai_teman', defaultValue: 'Kirim Penilaian', maxLength: 60 },
  { key: 'form_secret_hint', label: 'Catatan Kerahasiaan Komentar', group: 'nilai_teman', defaultValue: 'Rahasia — tidak terlihat oleh teman yang kamu nilai.', maxLength: 120 },
  { key: 'complete_title', label: 'Judul Halaman Selesai', group: 'nilai_teman', defaultValue: 'Terima kasih', maxLength: 60 },
  { key: 'complete_btn_list', label: 'Tombol Lihat Daftar Teman (Selesai)', group: 'nilai_teman', defaultValue: 'Lihat Daftar Teman', maxLength: 40 },
  { key: 'complete_btn_profile', label: 'Tombol Buka Profil (Selesai)', group: 'nilai_teman', defaultValue: 'Buka Profil Saya', maxLength: 40 },

  // Penilaiku & WhatsApp
  { key: 'raters_title', label: 'Judul Halaman Penilaiku', group: 'penilaiku', defaultValue: 'Penilaiku', maxLength: 60 },
  {
    key: 'raters_desc',
    label: 'Penjelasan Halaman Penilaiku',
    group: 'penilaiku',
    defaultValue: 'Pantau rekan yang sudah maupun belum mengisi penilaian untukmu. Nilai, komentar, dan peran tetap dirahasiakan.',
    multiline: true,
    maxLength: 260,
  },
  { key: 'raters_pending_heading', label: 'Judul Daftar Belum Menilai', group: 'penilaiku', defaultValue: 'Belum menilai', maxLength: 50 },
  { key: 'raters_done_heading', label: 'Judul Daftar Sudah Menilai', group: 'penilaiku', defaultValue: 'Sudah menilai', maxLength: 50 },
  { key: 'raters_wa_btn', label: 'Tombol Ingatkan WA', group: 'penilaiku', defaultValue: 'Ingatkan via WA', maxLength: 40 },
  { key: 'raters_no_wa_btn', label: 'Tombol Nomor Kosong', group: 'penilaiku', defaultValue: 'Nomor belum ada', maxLength: 40 },
  {
    key: 'raters_wa_default_tpl',
    label: 'Templat Pesan WA Default',
    group: 'penilaiku',
    defaultValue: 'Halo {nama}, kamu belum mengisi penilaian untukku di Portal IFL ({periode}). Tolong diisi sebelum {tenggat} ya. Terima kasih! - {namaku}',
    multiline: true,
    maxLength: 500,
    hint: 'Variabel: {nama}, {namaku}, {periode}, {tenggat}.',
  },

  // Profil Saya & Raport Web
  { key: 'profile_title', label: 'Judul Halaman Profil Saya', group: 'profil_raport', defaultValue: 'Profil Saya', maxLength: 60 },
  { key: 'profile_subtitle', label: 'Subjudul Profil Saya', group: 'profil_raport', defaultValue: 'Identitas anggota, riwayat periode, raport, dan kenyamanan layar.', maxLength: 160 },
  { key: 'profile_raport_section', label: 'Judul Bagian Raport', group: 'profil_raport', defaultValue: 'Raport Periode Ini', maxLength: 60 },
  { key: 'profile_raport_note', label: 'Catatan Ringkas Raport Web', group: 'profil_raport', defaultValue: 'Ringkasan nilai ditampilkan di sini. Rincian lengkap, rumus, pesan anonim rekan, dan lampiran tersedia di file PDF raport.', multiline: true, maxLength: 240 },
  { key: 'profile_download_pdf_btn', label: 'Tombol Unduh PDF', group: 'profil_raport', defaultValue: 'Unduh PDF Raport', maxLength: 48 },
  { key: 'profile_preview_pdf_btn', label: 'Tombol Pratinjau PDF', group: 'profil_raport', defaultValue: 'Pratinjau PDF', maxLength: 48 },
  { key: 'profile_history_section', label: 'Judul Riwayat Periode', group: 'profil_raport', defaultValue: 'Riwayat Periode', maxLength: 60 },
  { key: 'profile_prefs_section', label: 'Judul Pengaturan Pribadi', group: 'profil_raport', defaultValue: 'Pengaturan Pribadi', maxLength: 60 },

  // Panel Admin
  { key: 'admin_subtitle', label: 'Subjudul Sidebar Admin', group: 'admin', defaultValue: 'Supervision & Recruitment (HRD)', maxLength: 50 },
  { key: 'admin_group_main', label: 'Grup Menu Utama', group: 'admin', defaultValue: 'Utama', maxLength: 30 },
  { key: 'admin_group_manage', label: 'Grup Menu Kelola', group: 'admin', defaultValue: 'Kelola', maxLength: 30 },
  { key: 'admin_group_monitor', label: 'Grup Menu Pantau', group: 'admin', defaultValue: 'Pantau', maxLength: 30 },
  { key: 'admin_group_settings', label: 'Grup Menu Pengaturan', group: 'admin', defaultValue: 'Pengaturan', maxLength: 30 },

  // PDF Raport (semua judul & teks tetap)
  { key: 'pdf_doc_title', label: 'Judul Dokumen Sampul PDF', group: 'pdf', defaultValue: 'Raport Kinerja Anggota', maxLength: 80 },
  { key: 'pdf_cover_footer_left', label: 'Footer Sampul Kiri PDF', group: 'pdf', defaultValue: 'Supervision & Recruitment · Human Resources Development', maxLength: 120 },
  { key: 'pdf_label_role', label: 'Label Jabatan (Sampul)', group: 'pdf', defaultValue: 'Jabatan', maxLength: 40 },
  { key: 'pdf_label_department', label: 'Label Departemen (Sampul)', group: 'pdf', defaultValue: 'Departemen', maxLength: 40 },
  { key: 'pdf_label_division', label: 'Label Divisi (Sampul)', group: 'pdf', defaultValue: 'Divisi', maxLength: 40 },
  { key: 'pdf_label_published', label: 'Label Tanggal Terbit (Sampul)', group: 'pdf', defaultValue: 'Tanggal Terbit', maxLength: 40 },
  { key: 'pdf_header_prefix', label: 'Awalan Header Halaman PDF', group: 'pdf', defaultValue: 'Raport Anggota IFL', maxLength: 60 },
  { key: 'pdf_footer_left', label: 'Footer Rahasia Halaman PDF', group: 'pdf', defaultValue: 'Dokumen Rahasia · Supervision & Recruitment (HRD)', maxLength: 120 },
  { key: 'pdf_toc_kicker', label: 'Kicker Daftar Isi', group: 'pdf', defaultValue: 'Navigasi', maxLength: 40 },
  { key: 'pdf_toc_title', label: 'Judul Daftar Isi', group: 'pdf', defaultValue: 'Daftar Isi', maxLength: 60 },
  {
    key: 'pdf_toc_desc',
    label: 'Pengantar Daftar Isi',
    group: 'pdf',
    defaultValue: 'Ringkasan lengkap capaian kinerja, kehadiran dan keaktifan, serta penilaian sejawat untuk periode ini.',
    multiline: true,
    maxLength: 240,
  },
  {
    key: 'pdf_confidential_title',
    label: 'Judul Kotak Kerahasiaan (Daftar Isi)',
    group: 'pdf',
    defaultValue: 'Catatan Kerahasiaan',
    maxLength: 60,
  },
  {
    key: 'pdf_confidential_note',
    label: 'Catatan Kerahasiaan Daftar Isi',
    group: 'pdf',
    defaultValue: 'Catatan Kerahasiaan: Dokumen ini disiapkan khusus untuk anggota yang bersangkutan. Pesan rekan pada bagian Peer Assessment ditampilkan secara anonim tanpa nama, jabatan, atau waktu pengiriman dengan urutan acak untuk menjaga kenyamanan bersama.',
    multiline: true,
    maxLength: 400,
  },
  { key: 'pdf_sec1_kicker', label: 'Kicker Bagian 01', group: 'pdf', defaultValue: 'Bagian 01', maxLength: 40 },
  { key: 'pdf_sec1_title', label: 'Judul Bagian 01 (Nilai)', group: 'pdf', defaultValue: 'Ringkasan & Rincian Nilai', maxLength: 80 },
  {
    key: 'pdf_sec1_desc',
    label: 'Deskripsi Bagian 01',
    group: 'pdf',
    defaultValue: 'Skala nilai 0–100 dengan dua angka desimal tanpa pembulatan ke atas sebelum penentuan predikat.',
    multiline: true,
    maxLength: 240,
  },
  { key: 'pdf_score_final_label', label: 'Label Nilai Akhir', group: 'pdf', defaultValue: 'Nilai Akhir', maxLength: 40 },
  { key: 'pdf_score_grade_label', label: 'Label Predikat', group: 'pdf', defaultValue: 'Predikat', maxLength: 40 },
  { key: 'pdf_comp_kpi_title', label: 'Judul Komponen KPI', group: 'pdf', defaultValue: 'Key Performance Indicator (KPI)', maxLength: 80 },
  { key: 'pdf_comp_att_title', label: 'Judul Komponen Kehadiran', group: 'pdf', defaultValue: 'Kehadiran & Keaktifan', maxLength: 50 },
  { key: 'pdf_comp_peer_title', label: 'Judul Komponen Peer', group: 'pdf', defaultValue: 'Nilai Peer', maxLength: 50 },
  { key: 'pdf_formula_title', label: 'Judul Kotak Rumus', group: 'pdf', defaultValue: 'Rumus Perhitungan Nilai Akhir', maxLength: 80 },
  { key: 'pdf_threshold_title', label: 'Judul Tabel Batas Predikat', group: 'pdf', defaultValue: 'Batas Predikat', maxLength: 60 },
  { key: 'pdf_sec2_kicker', label: 'Kicker Bagian 02', group: 'pdf', defaultValue: 'Bagian 02', maxLength: 40 },
  { key: 'pdf_sec2_title', label: 'Judul Bagian 02 (Pesan)', group: 'pdf', defaultValue: 'Pesan untuk Kamu', maxLength: 80 },
  {
    key: 'pdf_sec2_desc',
    label: 'Deskripsi Bagian 02',
    group: 'pdf',
    defaultValue: 'Catatan dan pesan ditampilkan apa adanya tanpa penyuntingan. Pesan dari rekan bersifat anonim (tanpa nama, jabatan, atau waktu) dengan urutan acak.',
    multiline: true,
    maxLength: 260,
  },
  { key: 'pdf_superior_note_title', label: 'Judul Catatan Atasan', group: 'pdf', defaultValue: 'Catatan dari Atasan — Key Performance Indicator (KPI)', maxLength: 80 },
  { key: 'pdf_peer_msg_title', label: 'Judul Pesan Anonim Rekan', group: 'pdf', defaultValue: 'Pesan Anonim Rekan', maxLength: 80 },
  { key: 'pdf_sec3_kicker', label: 'Kicker Bagian 03', group: 'pdf', defaultValue: 'Bagian 03', maxLength: 40 },
  { key: 'pdf_sec3_title', label: 'Judul Bagian 03 (Lampiran)', group: 'pdf', defaultValue: 'Lampiran', maxLength: 80 },
  {
    key: 'pdf_sec3_desc',
    label: 'Deskripsi Bagian 03',
    group: 'pdf',
    defaultValue: 'Seluruh lampiran ditempatkan di akhir dokumen ini, berisi rincian rata-rata per pertanyaan dan tautan berkas pendukung.',
    multiline: true,
    maxLength: 260,
  },
  { key: 'pdf_attach_item_title', label: 'Judul Lampiran A', group: 'pdf', defaultValue: 'Lampiran A · Rata-rata per Pertanyaan', maxLength: 90 },
  { key: 'pdf_attach_link_title', label: 'Judul Lampiran B / Dokumen', group: 'pdf', defaultValue: 'Tautan Dokumen Pendukung', maxLength: 90 },
  {
    key: 'pdf_attach_note',
    label: 'Catatan Penutup Lampiran',
    group: 'pdf',
    defaultValue: 'Catatan: Tautan berkas dikelola oleh Supervision & Recruitment (HRD). Kalau ada ketidaksesuaian data, silakan hubungi Manajer Supervision & Recruitment, Andika Dwi.',
    multiline: true,
    maxLength: 280,
  },
  {
    key: 'pdf_cover_title_tpl',
    label: 'Judul Besar Sampul PDF',
    group: 'pdf',
    defaultValue: 'Raport Anggota {tahun}.',
    maxLength: 80,
    hint: 'Gunakan {tahun} agar tahun terisi otomatis dari nama periode.',
  },
  { key: 'pdf_profile_kicker', label: 'Kicker Halaman Profil', group: 'pdf', defaultValue: 'Profil & Capaian', maxLength: 40 },
  { key: 'pdf_profile_title', label: 'Judul Halaman Profil', group: 'pdf', defaultValue: 'Profil Anggota', maxLength: 60 },
  {
    key: 'pdf_profile_greeting',
    label: 'Sapaan Singkat Halaman Profil',
    group: 'pdf',
    defaultValue: 'Terima kasih atas kontribusi dan semangatmu sepanjang periode ini. Berikut ringkasan capaian kinerjamu.',
    multiline: true,
    maxLength: 240,
  },
  { key: 'pdf_summary_kicker', label: 'Kicker Ringkasan Kinerja', group: 'pdf', defaultValue: 'Ringkasan Kinerja', maxLength: 40 },
  { key: 'pdf_summary_title', label: 'Judul Ringkasan Kinerja', group: 'pdf', defaultValue: 'Ringkasan Kinerja', maxLength: 60 },
  { key: 'pdf_aspects_kicker', label: 'Kicker Rincian per Aspek', group: 'pdf', defaultValue: 'Evaluasi Sejawat', maxLength: 40 },
  { key: 'pdf_aspects_title', label: 'Judul Rincian per Aspek', group: 'pdf', defaultValue: 'Rincian per Aspek', maxLength: 60 },
  { key: 'pdf_aspects_strength_title', label: 'Judul Poin Terkuat', group: 'pdf', defaultValue: 'Poin Terkuat', maxLength: 60 },
  { key: 'pdf_aspects_improve_title', label: 'Judul Perlu Ditingkatkan', group: 'pdf', defaultValue: 'Perlu Ditingkatkan', maxLength: 60 },
  { key: 'pdf_closing_title', label: 'Judul Halaman Penutup', group: 'pdf', defaultValue: 'Terima Kasih!', maxLength: 60 },
  {
    key: 'pdf_closing_desc',
    label: 'Pesan Halaman Penutup',
    group: 'pdf',
    defaultValue: 'Terus bertumbuh, berkolaborasi, dan memberi dampak positif bersama seluruh anggota.',
    multiline: true,
    maxLength: 240,
  },
  {
    key: 'pdf_closing_contact',
    label: 'Kontak Organisasi (Penutup)',
    group: 'pdf',
    defaultValue: 'Supervision & Recruitment (HRD) · Bantuan & informasi: Manajer Supervision & Recruitment, Andika Dwi (supervisioniflmalang@gmail.com).',
    multiline: true,
    maxLength: 240,
  },
];

export const DEFAULT_COPY_MAP: Record<string, string> = COPY_FIELDS.reduce<Record<string, string>>(
  (acc, field) => {
    acc[field.key] = field.defaultValue;
    return acc;
  },
  {}
);

export function getPdfCopySubset(copyMap: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of COPY_FIELDS) {
    if (f.group === 'pdf') {
      out[f.key] = copyMap[f.key]?.trim() || f.defaultValue;
    }
  }
  return out;
}
