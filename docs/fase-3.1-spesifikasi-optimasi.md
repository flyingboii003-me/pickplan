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
Untuk pasangan utama, cluster berisi pasangan utama ditambah satu pasangan sebelum dan sesudahnya jika tersedia. Contoh pasangan utama NM–NN menghasilkan cluster NM, NN, NO, NP, NQ, NR. Di ujung urutan, gunakan pasangan yang tersedia. DN tidak menambah cluster.

Cluster adalah prioritas pencarian, bukan batas keras alokasi. Jika kebutuhan belum terpenuhi, stok eligible di luar cluster tetap dapat dipakai.

## 4. Ambang perluasan pencarian
Evaluasi area outbound NK–NL terlebih dahulu. Hitung jumlah Product No berbeda yang dibutuhkan shipment dan memiliki stok eligible > 0 di area/cluster. Jika jumlahnya minimal 3 SKU, pencarian tidak diperluas lebih jauh. Jika kurang dari 3 SKU, perluas pencarian. SKU tetap dihitung jika stok tersedia tetapi tidak cukup untuk memenuhi seluruh kebutuhan SKU tersebut.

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

## 9. Batasan tahap
Dokumen ini memfinalisasi keputusan bisnis Fase 3.1. Implementasi solver global lengkap, antarmuka rekomendasi, PDF, penyimpanan riwayat, dan integrasi database merupakan pekerjaan lanjutan dan tidak boleh dianggap selesai hanya karena aturan ini telah dikodekan.
