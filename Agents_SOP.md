# SOP Agents

Diperbarui: 22 Desember 2026

Pedoman ini berlaku setiap kali menulis kode dan fitur untuk aplikasi pada projek.

## 1. Utamakan YAGNI (You Aren't Gonna Need It)

- Tulis hanya yang dibutuhkan sekarang, sesuai fitur MVP di PRD.
- Jangan menambah fitur, kolom database, opsi, atau pengaturan "untuk jaga-jaga".
- Fitur di bagian "Usulan" pada PRD tidak dibangun sebelum dikonfirmasi.
- Bila kebutuhan baru benar-benar muncul, baru ditambahkan.

## 2. Fokus pada solusi paling sederhana

- Pilih cara paling sederhana yang sudah memenuhi kebutuhan.
- Pakai fitur bawaan Supabase, Vercel, dan framework yang dipakai sebelum menambah pustaka baru.
- Tulis kode yang mudah dibaca dan hindari abstraksi yang rumit.
- Bila ada dua cara, pilih yang lebih singkat dan lebih mudah dipahami.

## 3. Gunakan DRY (Don't Repeat Yourself)

- Jangan menulis kode yang sama dua kali.
- Utamakan refactoring kode yang sudah ada menjadi komponen atau fungsi yang dapat dipakai ulang (reusable), lalu pakai di semua tempat yang membutuhkannya, bukan menyalin kode.
- Refactor dilakukan di tempat kode yang sudah ada, bukan dengan membuat versi kedua.

## 4. Gunakan Referensi UI sebagai acuan UI

- Semua kode yang berhubungan dengan UI mengikuti link template DropX pada github *https://github.com/flyingboii003-me/pickplan/tree/main/template/dropx-reference*.
- Jangan membuat gaya baru di luar referensi. Bila referensi belum mencukupi, perbarui referensinya terlebih dahulu.

## 5. Gunakan bahasa Indonesia
- Setiap kata menggunakan bahasa Indonesia yang jelas
- Tetap gunakan kata atau istilah bahasa Inggris yang memiliki keterkaitan dengan operasional gudang
- Jangan memberi asumsi istilah jika mengetahui nya, pastikan user menjawab lalu baru pakai apa yang diberikan user.

## 6. Gunakan prinsip SOLID
- **S - Single Responsibility :** Setiap kelas/fungsi hanya boleh memiliki satu alasan untuk diubah.
- **O - Open/Closed :** Rancang kode agar fitur baru dapat ditambahkan tanpa mengubah kode yang sudah ada.
- **L - Liskov Substitution :** Kelas turunan (child) harus bisa menggantikan kelas induk (parent) dengan mulus tanpa memicu error atau merusak perilaku program.
- **I - Interface Segregation :** Buat antarmuka (interface/abstraction) tetap ringkas; jangan pernah memaksa kode bergantung pada metode yang tidak digunakannya.
- **D - Dependency Inversion :** Bergantunglah pada abstraksi (interface/protocol), jangan pernah pada implementasi konkret.

## 7. Jangan overused teks bantuan
- **1.** Label menjelaskan apa yang diisi. Jangan mengulangnya melalui helper text.
- **2.** Tombol menjelaskan aksi. Tidak perlu menambahkan kalimat yang menjelaskan ulang fungsi tombol.
**3.** Helper text hanya menjelaskan sesuatu yang tidak terlihat dari UI, seperti batasan data, ketergantungan pilihan, format khusus, atau konsekuensi tindakan.
Untuk mode mobile, gunakan teks bantuan yang memang diperlukan tetap berada dekat dengan field terkait, bukan dikumpulkan dalam paragraf panjang di awal atau akhir form. Informasi aturan yang lebih kompleks, seperti algoritma pengelompokan Plan, lebih cocok ditempatkan dalam informasi tambahan yang bisa dibuka.