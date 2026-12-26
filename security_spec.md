# Spesifikasi Keamanan — Portal Anggota IFL

## 1. Invarian Data & Akses
1. **Admin Utama Ganda (A6)**: Hanya akun Google terverifikasi (`email_verified == true`) dengan email `supervision.ifl@gmail.com` atau `supervisioniflmalang@gmail.com` yang berhak mengelola daftar admin (`admins/{emailLower}`). Email yang terdaftar di `admins/` dengan `email_verified == true` memiliki akses admin operasional.
2. **Format Kode Akses (A1)**:
   - Satu-satunya format kode akses yang diizinkan adalah 12 karakter acak `XXXX-XXXX-XXXX` dari abjad `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31 karakter tanpa `0, 1, I, L, O`), dibuat menggunakan `crypto.getRandomValues` dengan *rejection sampling* bebas bias modulo.
   - Login, impor CSV, dan `firestore.rules` **menolak** kode lama 5 digit.
   - Login dan pencocokan CSV mengabaikan huruf besar/kecil, spasi, dan tanda hubung; hash SHA-256 (`IFL_PA_V1:<periodId>:<kodeNorm>`) dihitung dari bentuk yang sudah dinormalkan.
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
6. **Sinkronisasi Atomik `portal_progress` & Kunci Otomatis Tenggat WIB (A5)**:
   - Pembuatan `responses/{assignmentId}`, pembaruan `portal_progress/{codeHash}`, dan pembuatan `rating_status/{assignmentId}` oleh anggota hanya diizinkan bila periode memenuhi `isPeriodOpenNow(period)`: `isOpen == true` dan (`deadlineAt` tidak ada / `null` / `request.time <= deadlineAt`).
   - `deadlineAt` disimpan sebagai Firestore `Timestamp` akhir hari WIB (`23:59:59+07:00`). Tenggat kosong berarti tidak dikunci otomatis.
   - Pembaruan `portal_progress/{codeHash}` oleh anggota hanya mengubah `submittedIds` dan `updatedAt`, menambahkan tepat **1** `assignmentId` baru di posisi terakhir yang terdaftar di `portal.allowedAssignmentIds`, disertai pembuatan `responses/{newId}` dalam batch yang sama.
   - Satu `assignmentId` hanya dapat dikirim sekali (`allow create` saja; `allow update: if false`).
7. **Riwayat Login Anggota (`login_logs` & `login_stats`)**:
   - Setiap login berhasil memakai kode menulis 1 dokumen baru `periods/{periodId}/login_logs/{idAcak}` (`codeHash`, `loggedInAt == request.time`) **dan** memperbarui `periods/{periodId}/login_stats/{codeHash}` (`totalCount` naik tepat `+1`, `lastLoginAt == request.time`, `lastLogId == idAcak`) dalam **satu `writeBatch`**. Refresh atau pindah menu saat sesi aktif tidak dicatat.
   - Rules memverifikasi `exists(member_portals/{codeHash})`, serta `!exists(login_logs/{lastLogId}) && existsAfter(login_logs/{lastLogId})` dengan `codeHash` dan `loggedInAt` yang cocok agar total tidak dapat dinaikkan tanpa log baru yang sah.
   - `login_logs` bersifat *create-only* untuk anggota; `get`, `list`, dan `delete` pada `login_logs` serta `login_stats` hanya untuk admin. Data lama berformat `{codeHash}_{YYYY-MM-DD}` tidak dihapus dan dapat disinkronkan ke `login_stats`.
8. **Peringkat Periode (`ranking_config` & `member_rankings`)**:
   - `periods/{periodId}/ranking_config/{configId}` (rumus departemen, override manual, catatan, status terbit) hanya dapat dibaca dan ditulis oleh admin.
   - Hasil terbit disimpan sebagai snapshot per anggota di `periods/{periodId}/member_rankings/{codeHash}` dengan data tersembunyi (peringkat di luar Top 3 saat `top3`, atau field `score` saat `showScores: false`) **sudah dipotong saat diterbitkan**. Anggota hanya diizinkan `get` dengan `codeHash` 64-hex yang valid; `list` dan seluruh penulisan khusus admin.
9. **Pencegahan Enumerasi**: Koleksi `member_portals`, `portal_progress`, `published_raports`, `rater_lists`, `login_logs`, `login_stats`, `ranking_config`, dan `member_rankings` menolak `list` dari non-admin.

## 2. Daftar Skenario Uji ("Dirty Dozen", A3–A6, Tenggat WIB & Riwayat Login)
1. Membaca `admin_members` atau `assignments` tanpa login admin -> `PERMISSION_DENIED`.
2. Meng-list `member_portals`, `portal_progress`, `published_raports`, `login_logs`, atau `responses` tanpa login admin -> `PERMISSION_DENIED`.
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
13. Admin membuat `admin_members` dengan kode lama 5 digit (`00101`) -> `PERMISSION_DENIED`.
14. Mengirim jawaban atau update `portal_progress` setelah `deadlineAt` lewat (walaupun `isOpen == true`) -> `PERMISSION_DENIED`.
15. Membuat `login_logs` dengan `codeHash` tidak terdaftar atau field tambahan, atau menaikkan `login_stats.totalCount` lebih dari `+1` / tanpa membuat `login_logs/{lastLogId}` di batch yang sama -> `PERMISSION_DENIED`.
16. Non-admin membaca (`get`/`list`) atau menghapus `login_logs` maupun `login_stats` -> `PERMISSION_DENIED`.
17. Meng-list `member_rankings` atau membaca/menulis `ranking_config` tanpa login admin -> `PERMISSION_DENIED`.
18. Mengirim jawaban kedua kali atau mengubah (`update`) `responses/{assignmentId}` -> `PERMISSION_DENIED`.
19. Mengirim jawaban saat `period.isOpen == false` atau `portal.active == false` -> `PERMISSION_DENIED`.
