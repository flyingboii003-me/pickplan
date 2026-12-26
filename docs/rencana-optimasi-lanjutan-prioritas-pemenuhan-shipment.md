# Rencana Optimasi Lanjutan — Prioritas Pemenuhan Shipment

**Status:** Disepakati sebagai rencana implementasi berikutnya  
**Tanggal:** 27 Desember 2026  
**Ruang lingkup:** Pemilihan pemenang Main Cluster pada Global Exact Solver  
**Status implementasi:** Belum diimplementasikan

## 1. Latar Belakang

Pada pengujian multi-shipment dengan kebutuhan total 349 karton, rekomendasi memilih Pair Index 2 dengan Final Score 90,21%, tetapi hanya mengalokasikan 341 karton sehingga masih terdapat kekurangan 8 karton.

Perbandingan alternatif menunjukkan beberapa Main Cluster lain dapat memenuhi seluruh kebutuhan, antara lain Pair Index 5 dengan 349/349 karton dan Final Score 78,39%. Artinya, pemeringkatan berdasarkan Final Score terlebih dahulu dapat memilih alternatif yang skornya tinggi tetapi tidak memenuhi seluruh kebutuhan shipment.

Tujuan perubahan ini adalah memastikan pemenuhan kuantitas kebutuhan SKU menjadi prioritas utama. Efisiensi operasional digunakan untuk memilih di antara alternatif yang setara dalam pemenuhan.

## 2. Keputusan Aturan yang Disepakati

Urutan prioritas pemilihan Main Cluster:

1. **Pemenuhan kuantitas seluruh SKU pada shipment** menjadi prioritas mutlak.
   - Evaluasi dilakukan terhadap kebutuhan kuantitas setiap SKU, bukan hanya keberadaan stok atau SKU Coverage di dalam cluster.
   - Alternatif yang memenuhi seluruh kebutuhan shipment harus mengungguli alternatif yang masih memiliki kekurangan, terlepas dari perbedaan Final Score.
2. **Final Score** menjadi penentu efisiensi di antara alternatif dengan tingkat pemenuhan yang setara.
   - Final Score tetap menggunakan komponen scoring yang berlaku selama belum ada keputusan perubahan formula.
   - Jumlah lokasi, Zone Distance, dan faktor scoring lain tetap berkontribusi melalui Final Score.
3. **Tie-breaker yang sudah berlaku** tetap digunakan jika Final Score sama:
   - Jumlah lokasi unik paling sedikit.
   - Level rak terendah (angka level terkecil).
   - Posisi racking terkecil.

Dengan demikian, jumlah lokasi tidak menjadi pemutus otomatis sebelum Final Score. Jumlah lokasi tetap menjadi bagian dari Location Efficiency Score.

## 3. Contoh Kasus Acuan

Kebutuhan shipment: 349 karton.

| Main Cluster | Final Score | Lokasi | Alokasi | Status |
|---|---:|---:|---:|---|
| Pair Index 2 | 90,21% | 62 | 341/349 | Kurang 8 karton |
| Pair Index 5 | 78,39% | 56 | 349/349 | Terpenuhi |
| Pair Index 4 | 77,90% | 62 | 349/349 | Terpenuhi |
| Pair Index 6 | 75,30% | 56 | 349/349 | Terpenuhi |
| Pair Index 7 | 75,09% | 54 | 349/349 | Terpenuhi |

**Hasil yang diharapkan: Pair Index 5 menang.** Pair Index 2 gugur dari prioritas pemenang karena masih kekurangan 8 karton. Di antara alternatif yang memenuhi seluruh kebutuhan, Pair Index 5 memiliki Final Score tertinggi.

Pair Index 7 tidak otomatis menang hanya karena menggunakan 54 lokasi; jumlah lokasi merupakan bagian dari scoring efisiensi, sehingga Pair Index 5 tetap menang berdasarkan Final Score.

## 4. Cakupan Perhitungan Pemenuhan

- Pemenuhan harus didasarkan pada kuantitas demand setiap SKU untuk seluruh shipment terpilih.
- Untuk multi-shipment, hasil optimasi tetap harus mempertahankan keterlacakan alokasi terhadap masing-masing Contact Order No.
- Stok eligible tetap mengikuti aturan yang berlaku pada spesifikasi optimasi.
- Stok di luar Main Cluster tetap dapat digunakan sesuai aturan ekspansi pencarian yang berlaku. Main Cluster adalah area prioritas, bukan batas mutlak alokasi.
- Kuantitas yang dialokasikan tidak boleh melebihi Available Qty dari stok eligible.

## 5. Perilaku Jika Tidak Ada Alternatif yang Lengkap

Jika tidak ada satu pun alternatif Main Cluster yang mampu memenuhi seluruh demand, solver tetap perlu menghasilkan rekomendasi parsial sebagaimana perilaku kekurangan stok yang sudah ada.

Dalam kondisi tersebut, pemeringkatan harus tetap mengutamakan tingkat pemenuhan kuantitas SKU sebelum Final Score. Detail metrik pembanding untuk mengurutkan beberapa alternatif yang sama-sama tidak lengkap perlu ditinjau saat implementasi agar konsisten dengan struktur data hasil alokasi dan tidak menghitung pemenuhan secara keliru.

## 6. Hal yang Tidak Berubah

Perubahan ini hanya mengubah prioritas pemilihan pemenang Main Cluster. Hal-hal berikut tetap dipertahankan kecuali ada keputusan terpisah:

- Aturan kelayakan stok WMS.
- Peta Pair Index dan definisi cluster.
- Ambang perluasan pencarian cluster.
- Mekanisme Global Exact Solver dan alokasi stok per tier.
- Formula dan bobot Final Score yang sudah berlaku.
- Pembagian hasil alokasi per shipment dan keterlacakan sumber stok.
- Tampilan perbandingan alternatif, profiling solver, dan informasi shortage.

Final Score tetap dapat ditampilkan untuk seluruh alternatif sebagai informasi evaluasi, tetapi tidak boleh mengalahkan prioritas pemenuhan kuantitas.

## 7. Rencana Implementasi dan Pengujian

Saat implementasi nanti:

1. Tinjau ulang Agents_SOP.md dan spesifikasi optimasi terbaru.
2. Periksa alur pembentukan hasil alokasi dan pemeringkatan alternatif pada exact solver.
3. Terapkan prioritas pemenuhan kuantitas sebelum Final Score tanpa mengubah aturan alokasi lain yang tidak terkait.
4. Tambahkan atau sesuaikan unit test untuk memastikan:
   - Alternatif lengkap mengungguli alternatif tidak lengkap walaupun Final Score alternatif tidak lengkap lebih tinggi.
   - Di antara alternatif lengkap, Final Score tertinggi menang.
   - Jika Final Score sama, tie-breaker yang berlaku tetap berjalan.
   - Jika semua alternatif tidak lengkap, rekomendasi parsial tetap tersedia dan diurutkan berdasarkan pemenuhan kuantitas sebelum Final Score.
   - Multi-shipment tetap mempertahankan alokasi per Contact Order No.
5. Jalankan unit test, typecheck, dan build yang relevan; catat hasil aktualnya.

### Kasus regresi wajib

Gunakan kasus 349 karton dengan Pair Index 2 yang hanya mengalokasikan 341 karton dan Pair Index 5 yang mengalokasikan 349 karton. Hasil yang diharapkan adalah Pair Index 5 terpilih walaupun Final Score Pair Index 2 lebih tinggi.

## 8. Status

| Item | Status |
|---|---|
| Prioritas pemenuhan kuantitas sebelum Final Score | **DISEPAKATI** |
| Final Score sebagai pembanding alternatif dengan pemenuhan setara | **DISEPAKATI** |
| Tie-breaker setelah Final Score | **TETAP BERLAKU** |
| Penanganan urutan alternatif jika semuanya tidak lengkap | **PERLU DITINJAU SAAT IMPLEMENTASI** |
| Perubahan kode | **BELUM DILAKUKAN** |
| Unit test, typecheck, dan build | **BELUM DIJALANKAN** |

Dokumen ini adalah catatan keputusan dan rencana kerja untuk implementasi berikutnya, bukan klaim bahwa perubahan algoritma sudah diterapkan.
