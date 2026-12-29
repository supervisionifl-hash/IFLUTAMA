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
  | 'peringkat'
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
    description: 'Judul, petunjuk kode akses, dan tombol di layar masuk anggota.',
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
    description: 'Judul halaman Penilaiku, pesan kosong, tombol pengingat WA, dan templat pesan default.',
  },
  {
    id: 'peringkat',
    label: 'Peringkat',
    description: 'Judul halaman, nama kategori, label badge, dan pesan saat peringkat belum terbit atau kosong.',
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
  { key: 'nav_rankings', label: 'Menu Peringkat', group: 'identitas', defaultValue: 'Peringkat', maxLength: 30 },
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
    defaultValue: 'Nilai teman dan cek raportmu di sini.',
    multiline: true,
    maxLength: 160,
  },
  {
    key: 'login_hero_desc',
    label: 'Penjelasan Kiri',
    group: 'login',
    defaultValue: 'Namamu tidak ditampilkan kepada teman yang kamu nilai. Admin HRD tetap bisa melihatnya.',
    multiline: true,
    maxLength: 280,
  },
  { key: 'login_hero_badge', label: 'Catatan Aman Bawah', group: 'login', defaultValue: 'Masuk cukup pakai kode akses', maxLength: 80 },
  { key: 'login_form_kicker', label: 'Label Kecil Form', group: 'login', defaultValue: 'Masuk Anggota', maxLength: 40 },
  { key: 'login_form_title', label: 'Judul Form Login', group: 'login', defaultValue: 'Masukkan kode akses', maxLength: 80 },
  {
    key: 'login_form_desc',
    label: 'Petunjuk Kode',
    group: 'login',
    defaultValue: 'Format: XXXX-XXXX-XXXX. Huruf besar/kecil, spasi, dan strip diabaikan.',
    multiline: true,
    maxLength: 200,
  },
  { key: 'login_code_label', label: 'Label Kolom Kode', group: 'login', defaultValue: 'Kode akses', maxLength: 40 },
  { key: 'login_submit_btn', label: 'Tombol Masuk', group: 'login', defaultValue: 'Masuk', maxLength: 32 },
  {
    key: 'login_forgot_help',
    label: 'Teks Bantuan Lupa Kode',
    group: 'login',
    defaultValue: 'Lupa kode? Hubungi Andika Dwi Wicaksono, Manajer Supervision & Recruitment (supervision.ifl@gmail.com).',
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
  { key: 'home_status_period_label', label: 'Label Status Periode', group: 'beranda', defaultValue: 'Status Periode', maxLength: 50 },
  { key: 'home_period_open_text', label: 'Status Periode Dibuka', group: 'beranda', defaultValue: 'Penilaian sedang dibuka.', maxLength: 80 },
  { key: 'home_period_closed_text', label: 'Status Periode Ditutup', group: 'beranda', defaultValue: 'Sudah ditutup.', maxLength: 80 },
  { key: 'home_raport_ready_status', label: 'Status Raport Terbit (Beranda)', group: 'beranda', defaultValue: 'Raport sudah terbit dan siap diunduh di Profil Saya.', maxLength: 140 },
  { key: 'home_raport_wait_status', label: 'Status Raport Belum Terbit (Beranda)', group: 'beranda', defaultValue: 'Raport belum terbit — menunggu Supervision & Recruitment (HRD).', maxLength: 140 },

  // Nilai Teman & Formulir
  {
    key: 'peer_intro',
    label: 'Pengantar Daftar Teman',
    group: 'nilai_teman',
    defaultValue: 'Beri penilaian jujur dan membangun untuk rekan satu timmu.',
    multiline: true,
    maxLength: 360,
  },
  { key: 'peer_list_title', label: 'Judul Daftar Teman', group: 'nilai_teman', defaultValue: 'Daftar Teman', maxLength: 60 },
  { key: 'form_submit_next_btn', label: 'Tombol Kirim & Lanjut', group: 'nilai_teman', defaultValue: 'Kirim & Lanjut', maxLength: 60 },
  { key: 'form_submit_last_btn', label: 'Tombol Kirim Terakhir', group: 'nilai_teman', defaultValue: 'Kirim Penilaian', maxLength: 60 },
  { key: 'form_secret_hint', label: 'Catatan Kerahasiaan Komentar', group: 'nilai_teman', defaultValue: 'Namamu tidak ditampilkan kepada teman yang kamu nilai. Admin HRD tetap bisa melihatnya.', maxLength: 160 },
  { key: 'complete_title', label: 'Judul Halaman Selesai', group: 'nilai_teman', defaultValue: 'Terima kasih', maxLength: 60 },
  { key: 'complete_btn_list', label: 'Tombol Lihat Daftar Teman (Selesai)', group: 'nilai_teman', defaultValue: 'Lihat Daftar Teman', maxLength: 40 },
  { key: 'complete_btn_profile', label: 'Tombol Buka Profil (Selesai)', group: 'nilai_teman', defaultValue: 'Buka Profil Saya', maxLength: 40 },
  { key: 'peer_closed_title', label: 'Judul Banner Ditutup', group: 'nilai_teman', defaultValue: 'Sudah ditutup.', maxLength: 60 },
  { key: 'peer_instrument_title', label: 'Judul Tentang Instrumen', group: 'nilai_teman', defaultValue: 'Tentang Instrumen Penilaian', maxLength: 80 },
  { key: 'peer_table_col_num', label: 'Header Tabel: Nomor Pertanyaan', group: 'nilai_teman', defaultValue: 'Nomor Pertanyaan', maxLength: 50 },
  { key: 'peer_table_col_source', label: 'Header Tabel: Sumber Indikator', group: 'nilai_teman', defaultValue: 'Sumber Indikator', maxLength: 50 },
  { key: 'peer_notes_heading', label: 'Label Catatan Penyusunan', group: 'nilai_teman', defaultValue: 'Catatan Penyusunan:', maxLength: 50 },
  { key: 'peer_ref_heading', label: 'Label Referensi', group: 'nilai_teman', defaultValue: 'Referensi:', maxLength: 40 },
  { key: 'peer_search_placeholder', label: 'Placeholder Cari Teman', group: 'nilai_teman', defaultValue: 'Cari nama teman...', maxLength: 60 },
  { key: 'peer_empty_title', label: 'Pesan Kosong: Judul Daftar Teman', group: 'nilai_teman', defaultValue: 'Belum ada teman yang perlu dinilai.', maxLength: 120 },
  { key: 'peer_empty_desc', label: 'Pesan Kosong: Deskripsi Daftar Teman', group: 'nilai_teman', defaultValue: 'Kalau ini tidak sesuai, hubungi tim Supervision & Recruitment (HRD) ya.', multiline: true, maxLength: 200 },
  { key: 'peer_search_empty', label: 'Pesan Kosong: Pencarian Teman', group: 'nilai_teman', defaultValue: 'Nama tidak ditemukan.', maxLength: 80 },

  // Penilaiku & WhatsApp
  { key: 'raters_title', label: 'Judul Halaman Penilaiku', group: 'penilaiku', defaultValue: 'Penilaiku', maxLength: 60 },
  {
    key: 'raters_desc',
    label: 'Penjelasan Halaman Penilaiku',
    group: 'penilaiku',
    defaultValue: 'Daftar rekan yang sudah atau belum menilaimu. Nilai dan komentar tidak ditampilkan di sini.',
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
  { key: 'raters_disabled_title', label: 'Judul Saat Fitur Penilaiku Dimatikan', group: 'penilaiku', defaultValue: 'Fitur Penilaiku sedang dinonaktifkan Supervision & Recruitment (HRD)', maxLength: 140 },
  { key: 'raters_empty_all', label: 'Pesan Kosong Daftar Penilai', group: 'penilaiku', defaultValue: 'Belum ada daftar penilai yang ditugaskan untukmu.', maxLength: 140 },
  { key: 'raters_all_done', label: 'Pesan Semua Sudah Menilai', group: 'penilaiku', defaultValue: 'Semua rekan yang ditugaskan sudah mengisi penilaian untukmu. Terima kasih!', maxLength: 160 },

  // Peringkat
  { key: 'rankings_title', label: 'Judul Halaman Peringkat', group: 'peringkat', defaultValue: 'Peringkat', maxLength: 60 },
  { key: 'rankings_subtitle', label: 'Subjudul Peringkat Belum Terbit', group: 'peringkat', defaultValue: 'Status peringkat anggota periode ini.', maxLength: 120 },
  { key: 'rankings_unpublished_title', label: 'Judul Status Belum Terbit', group: 'peringkat', defaultValue: 'Peringkat belum terbit', maxLength: 80 },
  { key: 'rankings_unpublished_desc', label: 'Pesan Status Belum Terbit', group: 'peringkat', defaultValue: 'Peringkat periode ini masih disiapkan Supervision & Recruitment (HRD). Cek lagi setelah ada pemberitahuan terbit.', multiline: true, maxLength: 260 },
  { key: 'rankings_top3_badge', label: 'Label Badge Top 3', group: 'peringkat', defaultValue: 'Top 3 saja', maxLength: 40 },
  { key: 'rankings_top3_desc', label: 'Keterangan Mode Top 3', group: 'peringkat', defaultValue: 'Menampilkan 3 peringkat teratas di setiap kategori.', maxLength: 120 },
  { key: 'rankings_full_desc', label: 'Keterangan Mode Lengkap', group: 'peringkat', defaultValue: 'Menampilkan urutan lengkap di setiap kategori.', maxLength: 120 },
  { key: 'rankings_cat_anggota', label: 'Kategori Anggota Terbaik', group: 'peringkat', defaultValue: 'Anggota Terbaik', maxLength: 50 },
  { key: 'rankings_cat_staff', label: 'Kategori Staf Terbaik', group: 'peringkat', defaultValue: 'Staf Terbaik', maxLength: 50 },
  { key: 'rankings_cat_manajer', label: 'Kategori Manajer Terbaik', group: 'peringkat', defaultValue: 'Manajer Terbaik', maxLength: 50 },
  { key: 'rankings_cat_direktur', label: 'Kategori Direktur Terbaik', group: 'peringkat', defaultValue: 'Direktur Terbaik', maxLength: 50 },
  { key: 'rankings_cat_departemen', label: 'Kategori Departemen Terbaik', group: 'peringkat', defaultValue: 'Departemen Terbaik', maxLength: 50 },
  { key: 'rankings_empty_cat', label: 'Pesan Kosong Kategori Peringkat', group: 'peringkat', defaultValue: 'Belum ada data peringkat untuk kategori ini.', maxLength: 140 },

  // Profil Saya & Raport Web
  { key: 'profile_title', label: 'Judul Halaman Profil Saya', group: 'profil_raport', defaultValue: 'Profil Saya', maxLength: 60 },
  { key: 'profile_subtitle', label: 'Subjudul Profil Saya', group: 'profil_raport', defaultValue: 'Identitas anggota, riwayat periode, raport, dan kenyamanan layar.', maxLength: 160 },
  { key: 'profile_raport_section', label: 'Judul Bagian Raport', group: 'profil_raport', defaultValue: 'Raport Periode Ini', maxLength: 60 },
  { key: 'profile_raport_note', label: 'Catatan Ringkas Raport Web', group: 'profil_raport', defaultValue: 'Rincian lengkap, rumus, pesan rekan, dan lampiran ada di PDF raport.', multiline: true, maxLength: 240 },
  { key: 'raport_unpublished_title', label: 'Judul Status Raport Belum Terbit', group: 'profil_raport', defaultValue: 'Raport belum terbit', maxLength: 80 },
  { key: 'raport_unpublished_desc', label: 'Pesan Status Raport Belum Terbit', group: 'profil_raport', defaultValue: 'Raport periode ini masih disiapkan Supervision & Recruitment (HRD). Cek lagi setelah ada pemberitahuan terbit.', multiline: true, maxLength: 260 },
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
  { key: 'admin_nav_overview', label: 'Menu Admin: Beranda', group: 'admin', defaultValue: 'Beranda', maxLength: 40 },
  { key: 'admin_nav_members', label: 'Menu Admin: Anggota', group: 'admin', defaultValue: 'Anggota', maxLength: 40 },
  { key: 'admin_nav_attendance', label: 'Menu Admin: Kehadiran & Keaktifan', group: 'admin', defaultValue: 'Kehadiran & Keaktifan', maxLength: 50 },
  { key: 'admin_nav_kpi', label: 'Menu Admin: KPI', group: 'admin', defaultValue: 'KPI', maxLength: 30 },
  { key: 'admin_nav_peer', label: 'Menu Admin: Peer Assessment', group: 'admin', defaultValue: 'Peer Assessment', maxLength: 40 },
  { key: 'admin_nav_raport', label: 'Menu Admin: Raport', group: 'admin', defaultValue: 'Raport', maxLength: 40 },
  { key: 'admin_nav_settings', label: 'Menu Admin: Pengaturan', group: 'admin', defaultValue: 'Pengaturan', maxLength: 40 },
  { key: 'admin_empty_title', label: 'Judul Saat Belum Ada Periode', group: 'admin', defaultValue: 'Mulai dari awal', maxLength: 80 },
  { key: 'admin_empty_desc', label: 'Pesan Saat Belum Ada Periode', group: 'admin', defaultValue: 'Belum ada data tersimpan. Buat periode pertama untuk mulai menambahkan anggota dan mengatur penilaian.', multiline: true, maxLength: 220 },
  { key: 'admin_create_period_btn', label: 'Tombol Buat Periode Baru', group: 'admin', defaultValue: 'Buat Periode Baru', maxLength: 48 },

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
    defaultValue: 'Ringkasan capaian kinerja, kehadiran, dan penilaian rekan periode ini.',
    multiline: true,
    maxLength: 240,
  },
  {
    key: 'pdf_confidential_title',
    label: 'Judul Kotak Kerahasiaan (Daftar Isi)',
    group: 'pdf',
    defaultValue: 'Kerahasiaan',
    maxLength: 60,
  },
  {
    key: 'pdf_confidential_note',
    label: 'Catatan Kerahasiaan Daftar Isi',
    group: 'pdf',
    defaultValue: 'Namamu tidak ditampilkan kepada teman yang kamu nilai. Admin HRD tetap bisa melihatnya. Pesan di dokumen ini diurutkan acak.',
    multiline: true,
    maxLength: 400,
  },
  { key: 'pdf_sec1_kicker', label: 'Kicker Bagian 01', group: 'pdf', defaultValue: 'Bagian 01', maxLength: 40 },
  { key: 'pdf_sec1_title', label: 'Judul Bagian 01 (Nilai)', group: 'pdf', defaultValue: 'Ringkasan & Rincian Nilai', maxLength: 80 },
  {
    key: 'pdf_sec1_desc',
    label: 'Deskripsi Bagian 01',
    group: 'pdf',
    defaultValue: 'Skala 0–100 dengan dua angka desimal tanpa pembulatan ke atas.',
    multiline: true,
    maxLength: 240,
  },
  { key: 'pdf_score_final_label', label: 'Label Nilai Akhir', group: 'pdf', defaultValue: 'Nilai Akhir', maxLength: 40 },
  { key: 'pdf_score_grade_label', label: 'Label Predikat', group: 'pdf', defaultValue: 'Predikat', maxLength: 40 },
  { key: 'pdf_comp_kpi_title', label: 'Judul Komponen KPI', group: 'pdf', defaultValue: 'Indikator Kinerja Utama (KPI)', maxLength: 80 },
  { key: 'pdf_comp_att_title', label: 'Judul Komponen Kehadiran', group: 'pdf', defaultValue: 'Kehadiran & Keaktifan', maxLength: 50 },
  { key: 'pdf_comp_peer_title', label: 'Judul Komponen Penilaian Sejawat', group: 'pdf', defaultValue: 'Nilai Penilaian Sejawat', maxLength: 50 },
  { key: 'pdf_formula_title', label: 'Judul Kotak Rumus', group: 'pdf', defaultValue: 'Rumus Perhitungan Nilai Akhir', maxLength: 80 },
  { key: 'pdf_threshold_title', label: 'Judul Tabel Batas Predikat', group: 'pdf', defaultValue: 'Batas Predikat', maxLength: 60 },
  { key: 'pdf_sec2_kicker', label: 'Kicker Bagian 02', group: 'pdf', defaultValue: 'Bagian 02', maxLength: 40 },
  { key: 'pdf_sec2_title', label: 'Judul Bagian 02 (Pesan)', group: 'pdf', defaultValue: 'Pesan untuk Anda', maxLength: 80 },
  {
    key: 'pdf_sec2_desc',
    label: 'Deskripsi Bagian 02',
    group: 'pdf',
    defaultValue: 'Seluruh pesan ditampilkan apa adanya dalam urutan acak.',
    multiline: true,
    maxLength: 260,
  },
  { key: 'pdf_superior_note_title', label: 'Judul Catatan Atasan', group: 'pdf', defaultValue: 'Pesan untuk Anda', maxLength: 80 },
  { key: 'pdf_peer_msg_title', label: 'Judul Daftar Pesan', group: 'pdf', defaultValue: 'Pesan untuk Anda', maxLength: 80 },
  { key: 'pdf_sec3_kicker', label: 'Kicker Bagian 03', group: 'pdf', defaultValue: 'Bagian 03', maxLength: 40 },
  { key: 'pdf_sec3_title', label: 'Judul Bagian 03 (Lampiran)', group: 'pdf', defaultValue: 'Lampiran', maxLength: 80 },
  {
    key: 'pdf_sec3_desc',
    label: 'Deskripsi Bagian 03',
    group: 'pdf',
    defaultValue: 'Rata-rata per pertanyaan dan tautan berkas pendukung.',
    multiline: true,
    maxLength: 260,
  },
  { key: 'pdf_attach_item_title', label: 'Judul Lampiran A', group: 'pdf', defaultValue: 'Lampiran A · Rata-rata per Pertanyaan', maxLength: 90 },
  { key: 'pdf_attach_link_title', label: 'Judul Lampiran B / Dokumen', group: 'pdf', defaultValue: 'Tautan Dokumen Pendukung', maxLength: 90 },
  {
    key: 'pdf_attach_note',
    label: 'Catatan Penutup Lampiran',
    group: 'pdf',
    defaultValue: 'Tautan berkas dikelola oleh Supervision & Recruitment (HRD).',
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
    defaultValue: 'Terima kasih atas kontribusimu sepanjang periode ini.',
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
    defaultValue: 'Terus bertumbuh dan memberi dampak bersama IFL.',
    multiline: true,
    maxLength: 240,
  },
  {
    key: 'pdf_closing_contact',
    label: 'Kontak Organisasi (Penutup)',
    group: 'pdf',
    defaultValue: 'Bantuan: Andika Dwi Wicaksono, Manajer Supervision & Recruitment (supervision.ifl@gmail.com)',
    multiline: true,
    maxLength: 240,
  },
  { key: 'pdf_closing_contact_heading', label: 'Judul Bagian Kontak (Penutup)', group: 'pdf', defaultValue: 'Kontak Organisasi', maxLength: 60 },
  { key: 'pdf_closing_help_label', label: 'Label Informasi & Bantuan (Penutup)', group: 'pdf', defaultValue: 'Informasi & Bantuan', maxLength: 60 },
  { key: 'pdf_att_label_category', label: 'Label Kategori (Kehadiran)', group: 'pdf', defaultValue: 'Kategori', maxLength: 40 },
  { key: 'pdf_att_label_events', label: 'Label Acara yang Diikuti (Kehadiran)', group: 'pdf', defaultValue: 'Acara yang Diikuti', maxLength: 50 },
  { key: 'pdf_att_no_events', label: 'Teks Kosong Acara (Kehadiran)', group: 'pdf', defaultValue: 'Tidak mengikuti acara', maxLength: 80 },
  { key: 'pdf_att_empty', label: 'Pesan Kosong Pertemuan (Kehadiran)', group: 'pdf', defaultValue: 'Tidak ada pertemuan selesai yang diikuti pada periode ini.', multiline: true, maxLength: 180 },
  { key: 'pdf_att_th_meeting', label: 'Header Tabel Kehadiran: Pertemuan', group: 'pdf', defaultValue: 'Pertemuan', maxLength: 40 },
  { key: 'pdf_att_th_date', label: 'Header Tabel Kehadiran: Tanggal', group: 'pdf', defaultValue: 'Tanggal', maxLength: 40 },
  { key: 'pdf_att_th_type', label: 'Header Tabel Kehadiran: Sifat', group: 'pdf', defaultValue: 'Sifat', maxLength: 40 },
  { key: 'pdf_att_th_attendance', label: 'Header Tabel Kehadiran: Kehadiran', group: 'pdf', defaultValue: 'Kehadiran', maxLength: 40 },
  { key: 'pdf_att_th_activeness', label: 'Header Tabel Kehadiran: Keaktifan', group: 'pdf', defaultValue: 'Keaktifan', maxLength: 40 },
  { key: 'pdf_att_type_mandatory', label: 'Label Pertemuan Wajib', group: 'pdf', defaultValue: 'Wajib', maxLength: 30 },
  { key: 'pdf_att_type_optional', label: 'Label Pertemuan Tidak Wajib', group: 'pdf', defaultValue: 'Tidak Wajib', maxLength: 30 },
  { key: 'pdf_att_summary_title', label: 'Judul Ringkasan Perhitungan Akhir', group: 'pdf', defaultValue: 'Ringkasan Perhitungan Akhir', maxLength: 80 },
  { key: 'pdf_att_legend', label: 'Keterangan Simbol Tabel Kehadiran', group: 'pdf', defaultValue: 'Keterangan simbol: "0*" = pertemuan wajib tanpa data (dihitung 0); "-" = tidak dihitung (tidak hadir pada pertemuan tidak wajib atau bukan peserta). Subtotal kelompok bersifat informasi.', multiline: true, maxLength: 340 },
  { key: 'pdf_peer_empty_msg', label: 'Pesan Kosong Penilaian Sejawat', group: 'pdf', defaultValue: 'Belum ada penilaian sejawat yang masuk pada periode ini.', multiline: true, maxLength: 180 },
  { key: 'pdf_aspects_empty', label: 'Pesan Kosong Rata-rata Aspek', group: 'pdf', defaultValue: 'Belum ada rincian rata-rata per aspek penilaian sejawat pada periode ini.', multiline: true, maxLength: 180 },
  { key: 'pdf_aspects_improve_empty', label: 'Pesan Kosong Perlu Ditingkatkan', group: 'pdf', defaultValue: 'Semua aspek telah tercantum di poin terkuat.', multiline: true, maxLength: 160 },
  { key: 'pdf_peer_msg_empty', label: 'Pesan Kosong Pesan untuk Anda', group: 'pdf', defaultValue: 'Belum ada pesan untuk Anda pada periode ini.', multiline: true, maxLength: 160 },
  { key: 'pdf_attach_scope_personal', label: 'Label Lampiran: Pribadi', group: 'pdf', defaultValue: 'Pribadi', maxLength: 30 },
  { key: 'pdf_attach_scope_dept', label: 'Label Lampiran: Departemen', group: 'pdf', defaultValue: 'Departemen', maxLength: 30 },
  { key: 'pdf_attach_scope_general', label: 'Label Lampiran: Umum', group: 'pdf', defaultValue: 'Umum', maxLength: 30 },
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
