# Portal Anggota IFL

Aplikasi penilaian sejawat (*peer assessment*), kehadiran & keaktifan, serta penerbitan raport PDF untuk Indonesian Future Leaders (Chapter Malang). Dibangun dengan React, Vite, TypeScript, Tailwind CSS, dan Firebase Firestore.

## Fitur Utama

- **Login Anggota Tanpa Email**: Masuk memakai kode akses 12 karakter berformat `XXXX-XXXX-XXXX` (huruf besar/kecil, spasi, dan strip diabaikan).
- **Peer Assessment**: Daftar teman yang harus dinilai, simpan draf otomatis di perangkat, dan pengingat rekan yang belum menilai (*Penilaiku*).
- **Kehadiran & Keaktifan Fleksibel**: Struktur `Program / Projek -> Event -> Pertemuan`, dukungan pertemuan **Wajib** dan **Tidak Wajib**, **tanggal bergabung** (`joinDate`), serta status **Dikecualikan** per anggota per pertemuan.
- **Raport & PDF**: Perhitungan nilai akhir dengan pilihan aturan komponen kosong per periode (**Dibagi sesuai yang terisi** atau **Tetap dibagi 3**), pratinjau pertemuan wajib yang belum diisi sebelum terbit, ekspor PDF satuan maupun ZIP massal.
- **Panel Admin (HRD)**: Kelola periode, anggota, event, pertemuan, impor CSV dengan pratinjau & pemulihan bertahap (*resume*), kirim email kode lewat Gmail, pengaturan teks (`site_copy`), dan tampilan PDF.

## Akun Admin Utama

- `supervision.ifl@gmail.com`
- `supervisioniflmalang@gmail.com`

## Menjalankan Secara Lokal

```bash
npm install
npm run dev
```

## Perintah Penting

- `npm run dev` — Jalankan server pengembangan (port `3000`).
- `npm run lint` — Periksa tipe TypeScript (`tsc --noEmit`).
- `npm run build` — Bangun bundel produksi ke folder `dist/`.
- `npm run test:calc` — Jalankan tes unit perhitungan kehadiran, `joinDate`, pengecualian, dan mode komponen kosong.

## Keamanan & Aturan Firestore

- Aturan akses berada di `firestore.rules` dan ringkasan keamanannya ada di `security_spec.md`.
- Tes rules emulator tersedia di `firestore.rules.test.ts` (memerlukan Java & Firebase CLI untuk dijalankan secara lokal).

## Kontak Bantuan

Andika Dwi Wicaksono, Manajer Supervision & Recruitment (`supervision.ifl@gmail.com`).
