# Spesifikasi Keamanan — Peer Assessment IFL

## 1. Invarian Data
1. Data PII anggota (`admin_members`: email, kode akses 5 digit asli) hanya dapat dibaca, di-list, dan ditulis oleh admin yang sudah terverifikasi (`email_verified == true` dan email ada di daftar admin).
2. Daftar penugasan penuh (`assignments`) hanya dapat dibaca dan ditulis oleh admin.
3. Hasil penilaian (`responses`: skor Q1–Q12 dan komentar) tidak pernah dapat dibaca atau diubah oleh anggota; hanya admin yang dapat membaca atau menghapus (reset).
4. Satu pasangan penilai-dinilai (`assignmentId`) hanya dapat dikirim **sekali** (`allow create` saja; `docId == assignmentId`).
5. Pengiriman jawaban wajib melewati validasi relasional di Firestore Rules:
   - Periode harus dalam keadaan `isOpen == true`.
   - `codeHash` harus cocok dengan dokumen `member_portals/{codeHash}` yang `active == true`.
   - `evaluatorId` harus sama dengan `portal.evaluatorId`.
   - `assignmentId` harus ada di dalam `portal.allowedAssignmentIds`.
   - Penilai tidak boleh menilai diri sendiri (`evaluatorId != evaluateeId`).
   - Seluruh 12 skor (`q1`..`q12`) wajib berupa integer antara `1` sampai `5`.
   - Komentar minimal 3 karakter, tidak boleh kosong, `"-"`, `"tidak ada"`, atau variasi sejenisnya.
   - `submittedAt` wajib sama dengan `request.time`.
6. Koleksi `member_portals` dan `portal_progress` menolak `list` dari non-admin sehingga anggota tidak dapat mengenumerasi data orang lain.

## 2. Daftar Pengujian Payloads ("Dirty Dozen")
1. Membaca `admin_members` tanpa login admin -> `PERMISSION_DENIED`.
2. Meng-list `member_portals` tanpa login admin -> `PERMISSION_DENIED`.
3. Membaca atau meng-list `responses` tanpa login admin -> `PERMISSION_DENIED`.
4. Mengirim jawaban dengan `codeHash` palsu atau tidak terdaftar -> `PERMISSION_DENIED`.
5. Mengirim jawaban untuk `assignmentId` yang tidak ada di `allowedAssignmentIds` penilai -> `PERMISSION_DENIED`.
6. Mengirim jawaban kedua kali pada `assignmentId` yang sudah ada -> `PERMISSION_DENIED` (dokumen sudah ada).
7. Mengubah (`update`) dokumen `responses` yang sudah dikirim -> `PERMISSION_DENIED`.
8. Mengirim jawaban dengan skor `q1: 6` atau `q5: "5"` (bukan integer 1–5) -> `PERMISSION_DENIED`.
9. Mengirim jawaban dengan komentar `"-"` atau `"tidak ada"` -> `PERMISSION_DENIED`.
10. Mengirim jawaban dengan field tambahan (`isVerified: true` / shadow field) -> `PERMISSION_DENIED`.
11. Mengirim jawaban saat `period.isOpen == false` -> `PERMISSION_DENIED`.
12. Mengakses rute admin menggunakan akun Google yang `email_verified == false` atau bukan email admin -> `PERMISSION_DENIED`.
