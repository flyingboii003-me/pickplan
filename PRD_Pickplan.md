# Product Requirements Document (PRD)

# Pickplan

**Status:** Draft untuk dasar implementasi\
**Versi:** 1.0\
**Tanggal:** 22 Desember 2026

------------------------------------------------------------------------

## 1. Ringkasan Produk

Pickplan adalah aplikasi web untuk membantu admin outbound gudang
menghasilkan rekomendasi proses picking berdasarkan data WMS Inventory
dan Plan Outbound.

Aplikasi mengolah kebutuhan barang dari shipment, mencocokkannya dengan
stok yang memenuhi syarat, lalu menyusun rekomendasi lokasi picking
dengan tujuan mengurangi jarak perjalanan picker dan meningkatkan
efisiensi proses outbound.

Hasil rekomendasi dapat ditinjau oleh admin, dicetak atau disimpan
sebagai PDF Picking List, kemudian disimpan sebagai riwayat setelah
proses picking dinyatakan selesai.

## 2. Latar Belakang dan Masalah

Proses penentuan lokasi picking secara manual membutuhkan waktu dan
berpotensi menghasilkan perjalanan picker yang kurang efisien. Admin
perlu mencocokkan kebutuhan shipment dengan ketersediaan stok di banyak
lokasi, sekaligus mempertimbangkan urutan area gudang.

Pickplan ditujukan untuk mengurangi pekerjaan pencocokan tersebut
melalui pemrosesan data dan rekomendasi lokasi secara terstruktur.

## 3. Tujuan Produk

1.  Mempercepat proses penyusunan rencana picking.
2.  Memastikan rekomendasi hanya menggunakan stok yang memenuhi aturan kelayakan.
3.  Mengurangi jumlah lokasi yang perlu dikunjungi dan jarak perjalanan    picker.
4.  Mendukung proses single-shipment dan multi-shipment.
5.  Menghasilkan Picking List PDF yang dapat dicetak atau disimpan.
6.  Menyimpan riwayat picking yang telah selesai di database.

## 4. Pengguna dan Ruang Lingkup

### 4.1 Pengguna utama

**Admin outbound** merupakan pengguna utama yang: - Menyiapkan dan
mengimpor data WMS Inventory serta Plan Outbound. - Memvalidasi data. -
Memilih shipment yang akan diproses. - Membuat dan meninjau rekomendasi
picking. - Menghasilkan Picking List PDF. - Menandai proses picking
selesai.

### 4.2 Ruang lingkup versi awal

Termasuk: - Impor data WMS Inventory. - Impor data Plan Outbound. -
Validasi data. - Pemilihan single-shipment atau multi-shipment. -
Pencocokan kebutuhan produk dengan stok yang memenuhi syarat. -
Penggabungan stok berdasarkan Product No dan Location No yang sama. -
Pembagian kebutuhan SKU ke beberapa lokasi bila diperlukan. -
Rekomendasi lokasi berdasarkan prioritas area, level rak, dan efisiensi
jumlah lokasi. - Zone Clustering sesuai aturan yang telah ditentukan. -
Review rekomendasi. - Pembuatan Picking List PDF. - Penyimpanan riwayat
ketika picking ditandai selesai.

Tidak termasuk dalam ruang lingkup versi awal: - Membaca atau mengimpor
file Planner. - Integrasi otomatis dengan data armada atau tujuan dari
Planner. - Deteksi lokasi yang terhalang barang atau tidak dapat
diakses. - FIFO, FEFO, atau prioritas lot/expiry lainnya. - Konversi
satuan picking.

## 5. Sumber Data dan Struktur

Pickplan menggunakan dua sumber data utama.

### 5.1 WMS Inventory

Kolom sumber yang telah diidentifikasi:

`Location No, Product No, Product Name, PW Plan Qty, PI Plan Qty, Available Qty, Remain Qty, Product Grade, Product State, Inven No, Lot No, Remark, Pallet No, Production Date, Expiry Date, Zone No, Center, SKU, SKU Qty, Denominator Qty, SKU Unit Qty, Stock In Date, ETA Date, Product Code, Product Category, Product Group`

Kolom yang menjadi dasar proses rekomendasi: - `Location No` -
`Product No` - `Product Name` - `Available Qty` - `Product Grade` -
`Product State`

Data lain dapat dipertahankan untuk kebutuhan detail dan ketertelusuran
stok.

### 5.2 Plan Outbound

Kolom sumber yang telah diidentifikasi:

`Contact Order No, Contact Order Type, ETD, Due Date, Inven Ownership, Customer No, Customer Name, Product No, Product Grade, Product State, Qty`

Kolom yang menjadi fokus proses: - `Contact Order No` - `Customer No` -
`Customer Name` - `Product No` - `Qty`

`Product Grade` dan `Product State` dari Plan Outbound tidak digunakan
sebagai filter kelayakan stok. Nilai Product State seperti `NM` dapat
diabaikan untuk proses rekomendasi.

### 5.3 Kunci pencocokan

`Product No` pada Plan Outbound dicocokkan dengan `Product No` pada WMS
Inventory.

### 5.4 Satuan

-   `Qty` Plan Outbound menggunakan satuan karton.
-   `Available Qty` WMS Inventory menggunakan satuan karton.
-   Seluruh perhitungan kebutuhan, alokasi, dan output picking
    menggunakan karton.
-   Tidak diperlukan konversi satuan pada proses picking versi awal.

## 6. Aturan Kelayakan Stok

Stok hanya dapat menjadi kandidat picking jika memenuhi seluruh
ketentuan berikut:

1.  WMS `Product State` bernilai `Normal`.
2.  WMS `Product Grade` bernilai `(200) Finished Goods`.
3.  WMS `Available Qty` lebih besar dari nol.

### 6.1 Penggunaan kuantitas

**Available Qty adalah acuan utama ketersediaan stok untuk picking.**

Hubungan kuantitas pada WMS: - `Remain Qty` adalah kuantitas sebelum
pengurangan PI Plan Qty. - `Available Qty = Remain Qty - PI Plan Qty`. -
Pickplan menggunakan `Available Qty` secara langsung dan tidak
mengurangi `PI Plan Qty` sekali lagi. - `PW Plan Qty` tidak digunakan
sebagai stok yang dapat dipicking.

Stok dengan `Available Qty` nol tidak boleh direkomendasikan.

## 7. Aturan Pengelompokan dan Alokasi Stok

### 7.1 Pengelompokan stok

Baris WMS dengan `Product No` dan `Location No` yang sama dapat
digabungkan dengan menjumlahkan `Available Qty`.

Penggabungan hanya berlaku pada kombinasi Product No dan Location No
yang sama. Product No yang sama pada lokasi berbeda harus tetap menjadi
titik picking yang berbeda.

### 7.2 Ketertelusuran

Walaupun kuantitas ditampilkan secara agregat pada tingkat lokasi,
detail baris sumber harus tetap dapat ditelusuri, termasuk: - Inven No -
Lot No - Pallet No - Detail inventori lain yang tersedia dari baris
sumber

### 7.3 Pembagian kebutuhan

Jika satu lokasi tidak memiliki stok yang cukup untuk memenuhi kebutuhan
SKU, Pickplan dapat membagi alokasi ke beberapa lokasi sampai kebutuhan
terpenuhi atau seluruh stok kandidat habis.

Tidak ada prioritas FIFO, FEFO, lot, maupun tanggal kedaluwarsa pada
versi awal. Pemilihan lokasi mengikuti strategi optimasi lokasi.

## 8. Aturan Shipment

### 8.1 Single-shipment

Satu proses picking menggunakan satu `Contact Order No`.

### 8.2 Multi-shipment

Satu proses picking dapat menggabungkan beberapa `Contact Order No`
apabila seluruh shipment: - Memiliki `Customer No` yang sama. - Berasal
dari armada yang sama. - Memiliki tujuan yang sama.

Admin memilih shipment secara manual berdasarkan file Planner yang
dilihat secara terpisah.

Pickplan tidak membaca, mengimpor, atau mengintegrasikan file Planner.
Informasi armada dan tujuan tidak menjadi data input aplikasi versi
awal.

### 8.3 Validasi multi-shipment

Pickplan harus mendukung pemeriksaan kesamaan `Customer No` pada
shipment yang dipilih. Admin bertanggung jawab memastikan shipment yang
digabungkan juga memiliki armada dan tujuan yang sama berdasarkan file
Planner.

Tidak ada skenario shipment dari customer berbeda menggunakan armada
yang sama.

### 8.4 Agregasi dan pemisahan alokasi

Untuk optimasi, kebutuhan SKU dari shipment terpilih dapat dijumlahkan
agar sistem dapat menyusun picking gabungan.

Namun, hasil alokasi tetap harus dapat ditelusuri ke `Contact Order No`
masing-masing. Kuantitas yang dialokasikan untuk setiap shipment tidak
boleh hilang ketika kebutuhan SKU digabungkan.

## 9. Struktur Lokasi Gudang

Format `Location No` yang digunakan:

`[Zone]-[Posisi Racking]-[Level]`

Contoh: `DN-01-1` - `DN` = Zone. - `01` = Posisi racking. - `1` = Level
rak.

Ketentuan area: - `NK` merupakan zone yang paling dekat dengan Staging
Outbound. - `DN` merupakan zone yang paling dekat dengan Staging
Inbound. - Terdapat zone lain di antara NK dan DN. - Picker dapat
bergerak mengikuti urutan nomor posisi racking.

Pickplan harus menggunakan urutan prioritas zone yang bergerak dari area
terdekat Staging Outbound menuju area yang lebih jauh. Urutan lengkap
seluruh zone dan hubungan kedekatan antarzona masih perlu ditetapkan
sebelum algoritma rute final dibuat.

Untuk versi awal, semua lokasi stok diasumsikan dapat diakses. Deteksi
lokasi yang terhalang atau hanya dapat diakses melalui Gang Away tidak
diimplementasikan.

## 10. Strategi Rekomendasi Picking

Tujuan utama algoritma adalah mengurangi perjalanan picker dan membuat
proses picking lebih efisien.

### 10.1 Prioritas dasar

Rekomendasi mempertimbangkan: 1. Hanya stok yang memenuhi aturan
kelayakan. 2. `Available Qty` sebagai kuantitas yang dapat digunakan. 3.
Pengelompokan stok pada Product No dan Location No yang sama. 4.
Kemungkinan membagi kebutuhan SKU ke beberapa lokasi. 5. Prioritas zone
berdasarkan kedekatan dengan Staging Outbound. 6. Urutan posisi racking
secara numerik. 7. Prioritas level rak yang lebih rendah. 8. Pengurangan
jumlah lokasi yang harus dikunjungi.

Strategi ini menggabungkan prioritas level rak rendah dengan upaya
meminimalkan jumlah lokasi. Bobot atau formula penilaian numerik belum
ditentukan.

### 10.2 Outbound First

Strategi default adalah **Outbound First**: - Prioritaskan zone yang
paling dekat dengan Staging Outbound. - `NK` menjadi zone terdekat. -
Lanjutkan ke zone berikutnya berdasarkan urutan area gudang menuju `DN`.

### 10.3 Zone Clustering

Zone Clustering merupakan strategi khusus untuk mengumpulkan sebanyak
mungkin kebutuhan SKU pada area yang terkonsentrasi.

Aturan aktivasi: - Jika terdapat sedikitnya **3 jenis SKU berbeda** yang
stoknya tersedia pada satu zone dan area sekitarnya, Zone Clustering
dapat diaktifkan. - Sistem memprioritaskan zone tersebut beserta area
sekitarnya agar sebanyak mungkin SKU shipment dapat dipicking di area
itu sebelum bergerak ke zone yang lebih jauh.

Ambang aktivasi dihitung berdasarkan jumlah jenis SKU berbeda, bukan
total kuantitas.

Hal yang belum ditentukan: - Definisi pasti area "sekitarnya"
berdasarkan peta dan keterhubungan zone. - Cara memilih cluster jika
lebih dari satu zone memenuhi ambang. - Bobot perhitungan antara Zone
Clustering, level rak rendah, dan minimisasi jumlah lokasi.

Hal-hal tersebut harus disepakati sebelum algoritma final
diimplementasikan.

## 11. Alur Kerja Utama

1.  **Import WMS Inventory** --- admin memasukkan data stok.
2.  **Import Plan Outbound** --- admin memasukkan data kebutuhan shipment.
3.  **Validate Data** --- sistem memeriksa struktur dan kelayakan data untuk diproses.
4.  **Select Shipment Mode** --- admin memilih single-shipment atau multi-shipment.
5.  **Select Shipment** --- admin memilih Contact Order No yang akan diproses.
6.  **Generate Picking Recommendation** --- sistem mencocokkan kebutuhan SKU dengan stok dan menyusun rekomendasi lokasi.
7.  **Review Recommendation** --- admin memeriksa hasil rekomendasi.
8.  **Generate PDF Picking List** --- sistem menghasilkan dokumen picking.
9.  **Complete Picking** --- admin menandai proses picking selesai.
10. **Save History** --- sistem menyimpan riwayat picking ke Supabase.

## 12. Hasil Rekomendasi dan Picking List PDF

Hasil awal proses picking berupa PDF yang dapat disimpan atau dicetak.

### 12.1 Kolom wajib PDF

1.  Nomor
2.  Nomor shipment
3.  Nomor SKU
4.  Nama item
5.  Quantity picking
6.  Ceklis
7.  Relokasi
8.  Area untuk nama picker dan tanda tangan

**Nomor SKU** menggunakan nilai `Product No`, bukan kolom WMS bernama
`SKU`.

### 12.2 Ketentuan isi

-   Quantity picking ditampilkan dalam karton.
-   Nomor shipment harus mempertahankan hubungan dengan Contact Order No.
-   Untuk multi-shipment, hasil picking gabungan tetap harus mempertahankan informasi shipment terkait.
-   Detail alokasi tidak boleh menghilangkan keterlacakan terhadap lokasi dan baris inventori sumber.

Bentuk penyajian multi-shipment dalam PDF---misalnya satu daftar
gabungan atau bagian terpisah per shipment---belum ditentukan.

Arti operasional kolom **Relokasi** juga belum ditentukan dan perlu
diklarifikasi sebelum perilakunya dibuat.

## 13. Review dan Penyelesaian Picking

Admin perlu dapat meninjau rekomendasi sebelum menghasilkan PDF.

Setelah proses picking selesai, admin menandai proses tersebut sebagai
selesai. Pada saat itu, data riwayat disimpan ke database Supabase.

Rincian apakah admin dapat mengubah lokasi atau kuantitas rekomendasi,
mencatat kuantitas aktual, serta mencatat pengecualian atau kekurangan
saat picking belum ditentukan.

## 14. Riwayat dan Penyimpanan Data

Supabase digunakan sebagai database cloud.

Riwayat picking disimpan ketika proses picking ditandai selesai.

Data minimum yang perlu dipertimbangkan untuk menjaga riwayat proses: -
Identitas proses picking. - Shipment atau Contact Order No yang
diproses. - Customer. - Hasil rekomendasi dan alokasi picking. - Status
penyelesaian. - Waktu proses.

Struktur final tabel, snapshot data sumber, identitas admin, waktu
mulai/selesai, serta detail hasil aktual belum ditentukan dan perlu
dirancang sebelum skema database dibuat.

## 15. Teknologi yang Direncanakan

- GitHub: Repository dan version control.
- GitHub Codespaces: Coding dan menjalankan aplikasi.
- Next.js + React + TypeScript: Teknologi aplikasi.
- Tailwind CSS v4: Styling.
- Supabase: Backend dan database.
- Vercel: Deployment.

## 16. Validasi dan Penanganan Kondisi Khusus

Sistem perlu melakukan validasi sebelum rekomendasi dibuat. Setidaknya,
validasi harus memastikan data sumber dapat dibaca dan kolom yang
dibutuhkan tersedia.

Kasus berikut belum memiliki aturan penanganan final: - Product No pada
Plan Outbound tidak ditemukan di WMS Inventory. - Stok eligible tidak
cukup untuk memenuhi kebutuhan. - Data memiliki Product No atau baris
duplikat. - Qty kosong, tidak valid, atau bernilai negatif. - Location
No tidak sesuai format. - Shipment multi-selection memiliki Customer No
berbeda. - Data impor memiliki struktur kolom yang tidak sesuai.

Keputusan apakah kondisi kekurangan stok menghasilkan picking parsial,
menghentikan proses, atau menampilkan daftar shortage terpisah masih
perlu ditentukan.

## 17. Kriteria Penerimaan Awal

Versi awal Pickplan dapat dianggap memenuhi kebutuhan utama apabila:

1.  Admin dapat memasukkan WMS Inventory dan Plan Outbound.
2.  Sistem dapat membaca kolom yang dibutuhkan dan memvalidasi data sebelum proses picking.
3.  Sistem hanya menggunakan stok dengan Product State `Normal`, Product Grade `(200) Finished Goods`, dan Available Qty lebih dari nol.
4.  Sistem menggunakan Available Qty tanpa mengurangi PI Plan Qty kembali.
5.  Sistem mencocokkan data menggunakan Product No.
6.  Sistem menggabungkan stok hanya untuk Product No dan Location No yang sama.
7.  Sistem dapat membagi kebutuhan SKU ke beberapa lokasi bila diperlukan.
8.  Sistem mendukung single-shipment dan multi-shipment dengan pemeriksaan Customer No.
9.  Sistem mempertahankan alokasi untuk setiap Contact Order No pada proses multi-shipment.
10. Sistem menyusun rekomendasi dengan mempertimbangkan prioritas outbound, level rak rendah, dan jumlah lokasi.
11. Sistem menyediakan dasar penerapan Zone Clustering sesuai aturan ambang 3 jenis SKU setelah definisi area sekitar ditetapkan.
12. Sistem dapat menghasilkan PDF dengan seluruh kolom wajib.
13. Admin dapat menandai picking selesai dan sistem menyimpan riwayatnyake Supabase.

## 18. Keputusan yang Sudah Dikonfirmasi

--   Product No adalah kunci pencocokan antara Plan Outbound dan WMS Inventory.
--  Available Qty adalah acuan stok picking.
--  PI Plan Qty tidak boleh dikurangkan lagi dari Available Qty.
--  PW Plan Qty tidak digunakan sebagai stok picking.
--  Stok harus memiliki Product State `Normal` dan Product Grade `(200) Finished Goods`.
--   Qty Plan Outbound dan Available Qty menggunakan satuan karton.
--   Penggabungan stok hanya pada Product No dan Location No yang sama.
--   Kebutuhan SKU boleh dialokasikan dari beberapa lokasi.
--   Tidak ada prioritas FIFO/FEFO.
--   Multi-shipment dipilih manual oleh admin berdasarkan Planner yang dilihat terpisah.
--   Multi-shipment hanya untuk customer, armada, dan tujuan yang sama.
--   Pickplan tidak mengimpor atau membaca Planner.
--   NK paling dekat dengan Staging Outbound dan DN paling dekat dengan Staging Inbound.
--   Format lokasi adalah Zone--Posisi Racking--Level.
--   Strategi dasar adalah Outbound First dengan pertimbangan level rak rendah dan minimisasi jumlah lokasi.
--   Zone Clustering menggunakan ambang sedikitnya 3 jenis SKU berbeda.
--   Deteksi lokasi terhalang ditunda.
--  PDF wajib memuat delapan kolom yang telah ditentukan.
--   Nomor SKU pada PDF berarti Product No.
--   Riwayat disimpan ke Supabase saat picking ditandai selesai.

## 19. Gerbang Sebelum Implementasi

PRD ini cukup untuk menjadi dasar pembagian pekerjaan dan rancangan awal
aplikasi. Namun, sebelum bagian terkait diimplementasikan, keputusan
berikut perlu diselesaikan:

1.  Daftar urutan zone dan hubungan area sekitar.
2.  Formula atau urutan prioritas final algoritma rekomendasi.
3.  Perilaku sistem ketika stok tidak mencukupi.
4.  Makna kolom Relokasi.
5.  Bentuk PDF untuk multi-shipment.
6.  Apakah rekomendasi dapat diedit dan bagaimana hasil aktual dicatat.
7.  Detail data dan struktur penyimpanan riwayat.

Keputusan yang belum tersedia tidak boleh diasumsikan sebagai aturan
bisnis final. Implementasi dapat dimulai dari fondasi impor, validasi,
pencocokan data, dan pengelolaan shipment, sementara bagian optimasi
yang bergantung pada keputusan di atas menunggu spesifikasi final.
