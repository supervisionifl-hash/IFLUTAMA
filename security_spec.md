# Spesifikasi Keamanan — Portal Anggota IFL

## 1. Invarian Data & Akses
1. **Admin Utama Ganda (A6)**: Hanya akun Google terverifikasi (`email_verified == true`) dengan email `supervision.ifl@gmail.com` atau `supervisioniflmalang@gmail.com` yang berhak mengelola daftar admin (`admins/{emailLower}`). Email yang terdaftar di `admins/` dengan `email_verified == true` memiliki akses admin operasional.
2. **Format Kode Akses (A1)**:
   - Kode baru berupa 12 karakter acak berformat `XXXX-XXXX-XXXX` dari abjad `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31 karakter tanpa `0, 1, I, L, O`), dibuat menggunakan `crypto.getRandomValues` dengan *rejection sampling* bebas bias modulo.
   - Login dan pencocokan CSV mengabaikan huruf besar/kecil, spasi, dan tanda hubung; hash SHA-256 (`IFL_PA_V1:<periodId>:<kodeNorm>`) dihitung dari bentuk yang sudah dinormalkan.
   - Kode lama 5 digit tetap diterima sementara agar anggota yang belum dimigrasi tetap bisa masuk, dan migrasi dilakukan dari Panel Admin dengan pratinjau + unduhan cadangan JSON wajib.
   - Dokumen `admin_members` (email dan kode asli) hanya dapat dibaca dan ditulis oleh admin.
3. **Tanpa OTP Raport (A2)**: Fitur OTP raport telah dihapus seluruhnya (UI, email, field baru, dan teks). Anggota membuka raport terbit langsung memakai sesi login kode aksesnya melalui pembacaan satu dokumen `published_raports/{codeHash}` (`allow list` tetap khusus admin).
4. **Kesesuaian Penugasan (`assignments`) di Rules (A3)**:
   - Saat dokumen `responses/{assignmentId}` dibuat, Firestore Rules memanggil `get()` pada `assignments/{assignmentId}` dan memastikan `evaluatorId`, `evaluateeId`, serta `relationship` persis cocok dengan dokumen penugasan resmi.
   - `assignments` tetap khusus admin (tidak dapat dibaca atau diubah anggota).
5. **Skor di Map `scores` & Validasi Komentar (A4)**:
   - Dokumen `responses/{assignmentId}` baru hanya boleh memuat field: `assignmentId`, `evaluatorId`, `evaluateeId`, `relationship`, `codeHash`, `scores`, `comment`, `submittedAt`.
   - `scores` wajib berupa `map` dengan jumlah kunci sama persis dengan jumlah pertanyaan skala periode (`period.scaleQuestionIds`, atau fallback `q1..qN` dari `period.questions`), setiap pertanyaan skala terjawab, tanpa kunci tambahan, dan setiap nilai berupa **integer `1` sampai `5`**.
   - `comment` wajib berupa string setelah `trim()` sepanjang **3–3000 karakter**, bukan `"-"`, `"tidak ada"`, atau variasi kosong/tanda baca sejenisnya.
   - Data lama (`answers` atau field datar `q1..q12`) tetap dapat dibaca admin di aplikasi karena validasi skema hanya berlaku pada operasi `create`.
6. **Sinkronisasi Atomik `portal_progress` (A5)**:
   - Pembaruan `portal_progress/{codeHash}` oleh anggota hanya diizinkan bila:
     - Periode terbuka (`isOpen == true`) dan portal `active == true`.
     - Hanya mengubah `submittedIds` dan `updatedAt`.
     - Menambahkan tepat **1** `assignmentId` baru di posisi terakhir, belum pernah ada di `submittedIds`, dan terdaftar di `portal.allowedAssignmentIds`.
     - Dokumen `responses/{newId}` belum ada sebelumnya (`!exists(...)`), ada setelah commit batch (`existsAfter(...)`), serta memiliki `codeHash` dan `evaluatorId` yang cocok (`getAfter(...)`).
   - Satu `assignmentId` hanya dapat dikirim sekali (`allow create` saja; `allow update: if false`).
7. **Pencegahan Enumerasi**: Koleksi `member_portals`, `portal_progress`, `published_raports`, dan `rater_lists` menolak `list` dari non-admin.

## 2. Daftar Skenario Uji ("Dirty Dozen" & A3–A6)
1. Membaca `admin_members` atau `assignments` tanpa login admin -> `PERMISSION_DENIED`.
2. Meng-list `member_portals`, `portal_progress`, `published_raports`, atau `responses` tanpa login admin -> `PERMISSION_DENIED`.
3. **(A3)** Mengirim `responses/{assignmentId}` dengan `evaluateeId` yang tidak cocok dengan `assignments/{assignmentId}` -> `PERMISSION_DENIED`.
4. **(A3)** Mengirim `responses/{assignmentId}` dengan `relationship` berbeda dari `assignments/{assignmentId}` (mis. `Atasan` diubah jadi `Bawahan`) -> `PERMISSION_DENIED`.
5. **(A4)** Mengirim `scores` dengan satu pertanyaan skala hilang -> `PERMISSION_DENIED`.
6. **(A4)** Mengirim `scores` dengan kunci ekstra yang tidak ada di periode (mis. `q99: 5`) -> `PERMISSION_DENIED`.
7. **(A4)** Mengirim `scores` dengan nilai `6`, `0`, `3.5`, atau `"5"` -> `PERMISSION_DENIED`.
8. **(A4)** Mengirim `comment` `"-"` atau `"tidak ada"` atau `< 3` karakter atau `> 3000` karakter -> `PERMISSION_DENIED`.
9. **(A4)** Mengirim field tambahan (`answers`, `q1`, `isVerified`) pada `responses` -> `PERMISSION_DENIED`.
10. **(A5)** Meng-update `portal_progress/{codeHash}` tanpa membuat `responses/{newId}` dalam batch yang sama -> `PERMISSION_DENIED`.
11. **(A5)** Meng-update `portal_progress/{codeHash}` dengan `assignmentId` milik penilai lain -> `PERMISSION_DENIED`.
12. **(A6)** `supervision.ifl@gmail.com` dan `supervisioniflmalang@gmail.com` dengan `email_verified: true` diizinkan mengelola `admins/`, sedangkan email sama dengan `email_verified: false` atau email acak ditolak (`PERMISSION_DENIED`).
13. Mengirim jawaban kedua kali atau mengubah (`update`) `responses/{assignmentId}` -> `PERMISSION_DENIED`.
14. Mengirim jawaban saat `period.isOpen == false` atau `portal.active == false` -> `PERMISSION_DENIED`.
