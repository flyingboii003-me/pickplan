# Spesifikasi Final Fase 3.1 — Aturan Optimasi Picking

Status: Disepakati untuk menjadi dasar implementasi Fase 3.

## 1. Kelayakan stok
Stok dapat dialokasikan hanya jika Product State = `Normal`, Product Grade = `(200) Finished Goods`, dan Available Qty > 0. Available Qty digunakan langsung dalam karton; PI Plan Qty tidak dikurangkan lagi dan PW Plan Qty diabaikan. Baris WMS digabung berdasarkan Product No + Location No, dengan rincian sumber Inven No, Lot No, dan Pallet No tetap dipertahankan.

## 2. Peta zona dan indeks jarak
| Pair Index | Pasangan zona |
|---:|---|
| 1 | NK–NL |
| 2 | NM–NN |
| 3 | NO–NP |
| 4 | NQ–NR |
| 5 | NS–NT |
| 6 | LN–KN |
| 7 | JN–IN |
| 8 | HN–GN |
| 9 | FN–EN |

DN adalah rak tunggal. DN ikut dalam evaluasi jarak dengan Pair Index 9 dan Zone Distance Score 0,20, setara FN–EN. DN tidak membentuk pasangan atau cluster baru.

## 3. Cluster pencarian
Untuk pasangan utama, cluster berisi pasangan utama ditambah satu pasangan sebelum dan sesudahnya jika tersedia. Contoh pasangan utama NM–NN menghasilkan cluster NM, NN, NO, NP, NQ, NR. Di ujung urutan, gunakan pasangan yang tersedia. DN tidak membentuk pasangan atau cluster tersendiri; DN ikut berada pada cluster yang mencakup Pair Index 9.

Cluster adalah prioritas pencarian, bukan batas keras alokasi. Jika kebutuhan belum terpenuhi, stok eligible di luar cluster tetap dapat dipakai.

## 4. Ambang perluasan pencarian
Evaluasi alternatif main cluster NK–NL terlebih dahulu. Untuk setiap alternatif main cluster yang dinilai oleh Global Optimization, hitung jumlah Product No berbeda yang dibutuhkan shipment dan memiliki stok eligible > 0 di dalam cluster utama tersebut. Jika jumlahnya minimal 3 SKU, pencarian stok untuk alternatif itu tidak diperluas ke luar cluster utama. Jika kurang dari 3 SKU, pencarian boleh diperluas ke tier luar berdasarkan jarak. SKU tetap dihitung jika stok tersedia tetapi tidak cukup untuk memenuhi seluruh kebutuhan SKU tersebut. Ambang ini hanya mengatur perluasan pencarian stok; ambang ini tidak menghentikan evaluasi sembilan alternatif main cluster.

## 5. Skor
Semua komponen berada pada rentang 0–1.

- SKU Coverage = SKU wajib dengan stok eligible di cluster / seluruh SKU wajib.
- Quantity Coverage = jumlah min(demand SKU, stok eligible SKU di cluster) / total demand.
- Coverage Score = 0,5 × SKU Coverage + 0,5 × Quantity Coverage.
- Zone Distance Score = 1 − ((Pair Index − 1) / 10).
- Location Efficiency Score = MinimumLocations / AlternativeLocations.
- Final Score = 0,50 × Coverage Score + 0,25 × Zone Distance Score + 0,25 × Location Efficiency Score.

Konstanta 10 adalah normalisasi skor, bukan jumlah pasangan zona yang dikonfirmasi. MinimumLocations dan AlternativeLocations harus dihitung dengan cakupan alokasi yang sama, termasuk lokasi di luar cluster.

## 6. Optimasi alokasi global
Strategi yang dipilih adalah global optimization: evaluasi rencana alokasi secara menyeluruh terhadap seluruh SKU dan shipment terpilih, bukan keputusan lokal SKU demi SKU yang dapat mengunci pilihan buruk untuk SKU lain. Demand boleh diagregasi per Product No untuk optimasi, tetapi hasil wajib mempertahankan Contact Order No pada setiap alokasi.

Urutan tujuan:
1. Maksimalkan Final Score.
2. Jika skor sama, minimalkan jumlah lokasi unik dalam keseluruhan rencana.
3. Jika masih sama, pilih level rak terendah (angka level terkecil).
4. Jika masih sama, pilih posisi racking terkecil.

Stok yang sama tidak boleh dialokasikan melebihi Available Qty. Alokasi harus dapat ditelusuri ke sumber WMS.

## 7. Kekurangan stok
Jika total stok eligible tidak mencukupi, tetap tampilkan rekomendasi parsial dan badge kekurangan stok yang terlihat oleh user. Informasi minimum: Product No, kebutuhan, jumlah teralokasi, dan jumlah kekurangan. Stok tidak eligible tidak boleh digunakan untuk menutup kekurangan. Kondisi normal yang diharapkan adalah seluruh kebutuhan terpenuhi oleh stok yang tersedia.

## 8. Unit test acuan
Skenario S1–S6 pada dokumen optimasi menjadi acuan pengujian regresi. Implementasi harus mempertahankan kasus cakupan penuh, prioritas zona, efisiensi lokasi, stok parsial, dan penolakan stok tidak eligible.


## 9. Implementasi Exact Solver — Fase 3.2

Solver exact mengevaluasi kombinasi lokasi untuk setiap main cluster, lalu membandingkan sembilan alternatif cluster menggunakan Final Score.

- Lokasi di dalam cluster utama berada pada tier prioritas pertama.
- Pada setiap alternatif main cluster, solver menghitung jumlah SKU wajib berbeda yang memiliki stok eligible di cluster utama. Jika jumlahnya minimal 3 SKU, kandidat lokasi dibatasi pada cluster utama. Jika kurang dari 3 SKU, solver boleh memperluas pilihan ke tier cluster luar berdasarkan jarak dari rentang cluster utama.
- Ambang tiga SKU hanya membatasi perluasan stok pada masing-masing alternatif; Global Optimization tetap mengevaluasi seluruh sembilan main cluster.
- Kedua sisi dengan jarak sama berada pada tier yang sama dan dapat digunakan bersamaan.
- Alokasi dikonsumsi dari tier terdekat terlebih dahulu. Jika stok tier cluster utama secara agregat cukup, lokasi luar cluster tidak digunakan.
- Untuk setiap tier, solver mengevaluasi subset lokasi secara exhaustive dan memilih jumlah lokasi minimum yang dapat mengambil seluruh stok tier yang masih dibutuhkan (dibatasi oleh sisa demand). Tier berikutnya hanya diperiksa jika sisa demand belum terpenuhi. Jika stok seluruh tier tidak cukup, hasil berupa alokasi parsial.
- Pencarian menggunakan pendekatan Hybrid Optimization. Greedy Construction membentuk solusi awal, lalu Local Improvement menghapus lokasi yang tidak diperlukan tanpa mengurangi cakupan demand. Branch and Bound melanjutkan pencarian exact untuk memperbaiki solusi awal.
- Setiap pencarian lokasi dibatasi maksimal 25.000 node atau 200 ms, mana yang tercapai lebih dahulu, termasuk pencarian tie-break untuk satu SKU dan Branch and Bound untuk banyak SKU. Jika batas tercapai, solver mengembalikan solusi feasible terbaik yang telah ditemukan dan menandai `searchBudgetReached` pada profiling. Hasil tetap dapat digunakan sebagai rekomendasi, tetapi optimalitas pencarian tersebut tidak dijamin.
- Zone Distance Score tetap menggunakan Pair Index main cluster, bukan zona lokasi yang akhirnya terpakai.
- Alokasi tetap dipecah kembali berdasarkan Contact Order No dan menyertakan rincian sumber stok.

Catatan implementasi: pencarian exhaustive bersifat eksponensial terhadap jumlah lokasi kandidat. Pengujian performa pada volume data WMS aktual masih diperlukan sebelum solver dipakai pada dataset produksi.

## 10. Aturan lokasi Staging
- Format lokasi staging adalah `STG-A-xxx`, `STG-B-xxx`, dan `STG-C-xxx` (tepat 3 digit angka; contoh valid `STG-A-001`, contoh tidak valid `STG-A-01` atau `STG-A-0001`).
- Satu lokasi staging merepresentasikan satu pallet full UPP (`skuUnitQty`).
- Picking dari staging wajib memprioritaskan pengambilan **full pallet** (kelipatan penuh UPP) sebelum stok rak.
- Pengambilan tidak full pallet / item receh dari staging hanya diizinkan sebagai opsi terakhir apabila **seluruh stok yang relevan di semua rak** (termasuk rak front dan double-deep) sudah habis terpakai.

## 11. Batasan tahap
Dokumen ini memuat keputusan bisnis Fase 3.1 dan catatan implementasi Fase 3.2. Solver exact dan ambang perluasan tiga SKU tersedia pada modul picking serta telah dihubungkan ke halaman Pilih Shipment melalui aksi Buat Rekomendasi Picking. Hasil yang ditampilkan mencakup main cluster terpilih, skor, rincian alokasi per Contact Order No, sumber stok, kekurangan stok, dan perbandingan sembilan alternatif. Ekspor PDF, penyimpanan riwayat, dan integrasi database masih merupakan pekerjaan lanjutan.
