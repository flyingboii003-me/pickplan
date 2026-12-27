# Pickplan --- Rangkuman Rancangan Optimasi Picking

**Status:** Rancangan yang disepakati sebagai dasar implementasi\
**Tanggal rangkuman:** 24 Desember 2026

## 1. Tujuan

Rancangan optimasi Pickplan bertujuan menghasilkan alokasi picking yang
menyeimbangkan tiga hal:

1.  Cakupan SKU dan kuantitas yang tersedia di area kandidat.
2.  Jarak area dari Staging Outbound.
3.  Jumlah lokasi yang perlu dikunjungi picker.

Zone Clustering digunakan sebagai strategi prioritas pencarian area,
bukan batas mutlak alokasi. Jika kebutuhan tidak dapat dipenuhi
sepenuhnya dari cluster terpilih, alokasi boleh mengambil stok dari
lokasi di luar cluster.

## 2. Dasar Data dan Kelayakan Stok

### Plan Outbound

Kolom yang digunakan dalam proses: - `Contact Order No` -
`Customer No` - `Customer Name` - `Product No` - `Qty`

### WMS Inventory

Kolom utama: - `Location No` - `Product No` - `Product Name` -
`Available Qty` - `Product Grade` - `Product State`

`Product No` adalah kunci pencocokan antara Plan Outbound dan WMS
Inventory. `Qty` dan `Available Qty` sama-sama menggunakan satuan
karton.

Stok hanya eligible jika memenuhi seluruh kondisi berikut:

1.  `Product State = Normal`
2.  `Product Grade = (200) Finished Goods`
3.  `Available Qty > 0`

Gunakan `Available Qty` secara langsung. Jangan mengurangi `PI Plan Qty`
sekali lagi karena pengurangan tersebut sudah tercermin pada
`Available Qty`. `PW Plan Qty` tidak digunakan sebagai stok picking.

Baris WMS dengan kombinasi `Product No` dan `Location No` yang sama
boleh diagregasi dengan menjumlahkan `Available Qty`. Namun, detail
baris sumber tetap harus dapat ditelusuri, termasuk `Inven No`,
`Lot No`, dan `Pallet No`.

Kebutuhan SKU boleh dibagi ke beberapa lokasi. Untuk multi-shipment,
kebutuhan SKU dapat dijumlahkan untuk optimasi, tetapi alokasi tetap
harus dapat ditelusuri ke masing-masing `Contact Order No`.

## 3. Urutan Zone dan Definisi Cluster

Urutan pasangan zone yang telah dikonfirmasi, dari area outbound menuju
inbound:

    Pair Index Pasangan Zone
  ------------ ---------------
             1 NK -- NL
             2 NM -- NN
             3 NO -- NP
             4 NQ -- NR
             5 NS -- NT
             6 LN -- KN
             7 JN -- IN
             8 HN -- GN
             9 FN -- EN

`DN` diketahui sebagai zone yang paling dekat dengan Staging Inbound,
tetapi pasangan zone-nya belum dikonfirmasi. Karena itu, DN tidak boleh
dianggap sebagai pasangan terkonfirmasi.

**Definisi cluster:** pasangan zone utama ditambah pasangan sebelum dan
sesudahnya. Contohnya, jika pasangan utama adalah NM--NN, cluster
mencakup NM, NN, NO, NP, NQ, dan NR. Di batas awal atau akhir urutan,
gunakan pasangan yang tersedia saja.

### Aturan aktivasi pencarian cluster

1.  Evaluasi area terdekat Staging Outbound, yaitu NK--NL, terlebih
    dahulu.
2.  Hitung jumlah `Product No` berbeda dari shipment terpilih yang
    memiliki stok eligible lebih dari nol di area tersebut.
3.  Jika jumlahnya minimal **3 SKU**, pencarian tidak diperluas ke
    cluster yang lebih jauh.
4.  Jika jumlahnya kurang dari **3 SKU**, pencarian diperluas ke cluster
    berikutnya.

Ambang 3 SKU hanya menjadi pemicu untuk memperluas pencarian. Ambang ini
bukan batas jumlah SKU yang boleh dialokasikan dan bukan jaminan bahwa
cluster tersebut akan menjadi pilihan akhir.

SKU dihitung jika memiliki stok eligible lebih dari nol di cluster. Stok
tidak harus cukup untuk memenuhi seluruh demand SKU tersebut. SKU yang
tidak dibutuhkan oleh shipment terpilih tidak dihitung.

## 4. Formula Scoring

Semua komponen skor berada pada rentang 0 sampai 1. Nilai yang lebih
tinggi berarti hasil yang lebih baik.

### 4.1 SKU Coverage

Mengukur proporsi SKU yang dibutuhkan dan memiliki stok eligible di
dalam cluster.

``` text
SKU Coverage =
  jumlah SKU kebutuhan yang memiliki stok eligible di cluster
  / jumlah seluruh SKU kebutuhan
```

### 4.2 Quantity Coverage

Mengukur proporsi kuantitas demand yang dapat ditutup oleh stok eligible
di dalam cluster. Kontribusi stok setiap SKU dibatasi maksimal sebesar
demand SKU tersebut.

``` text
Quantity Coverage =
  jumlah min(demand SKU, stok eligible SKU di cluster)
  / total seluruh demand
```

### 4.3 Coverage Score

SKU Coverage dan Quantity Coverage memiliki bobot yang sama.

``` text
Coverage Score =
  (0.5 × SKU Coverage) +
  (0.5 × Quantity Coverage)
```

### 4.4 Zone Distance Score

Pasangan zone yang lebih dekat ke Staging Outbound mendapat skor lebih
tinggi.

``` text
Zone Distance Score =
  1 - ((PairIndex - 1) / 10)
```

Pembagi `10` adalah konstanta normalisasi yang telah disepakati untuk
rancangan ini. Angka tersebut tidak berarti terdapat sepuluh pasangan
zone yang sudah dikonfirmasi.

### 4.5 Location Efficiency Score

Mengukur efisiensi jumlah lokasi dalam rencana alokasi keseluruhan.

``` text
Location Efficiency Score =
  MinimumLocations / AlternativeLocations
```

-   `MinimumLocations`: jumlah lokasi paling sedikit di antara
    alternatif yang dibandingkan.
-   `AlternativeLocations`: jumlah lokasi pada rencana alokasi
    alternatif yang sedang dinilai.

Ruang lingkup alternatif yang dibandingkan harus konsisten. Perhitungan
jumlah lokasi menggunakan rencana alokasi keseluruhan, termasuk lokasi
di luar cluster jika diperlukan untuk memenuhi demand.

### 4.6 Final Score

Bobot akhir yang telah disepakati:

  Komponen                      Bobot
  --------------------------- -------
  Coverage Score                  50%
  Zone Distance Score             25%
  Location Efficiency Score       25%

``` text
Final Score =
  (0.50 × Coverage Score) +
  (0.25 × Zone Distance Score) +
  (0.25 × Location Efficiency Score)
```

Jika coverage sama, jarak terhadap Staging Outbound dan efisiensi jumlah
lokasi tetap menjadi pembeda melalui bobot masing-masing.

## 5. Contoh Kode TypeScript

Kode berikut merupakan contoh fungsi perhitungan skor berdasarkan nilai
yang telah disiapkan oleh proses evaluasi. Kode ini **belum dimasukkan
ke repository dan belum diuji**.

``` ts
type CoverageInput = {
  requiredSkuCount: number;
  skuWithEligibleStockInCluster: number;
  totalDemandQty: number;
  demandCoveredByClusterQty: number;
};

type ClusterScoreInput = {
  pairIndex: number;
  coverage: CoverageInput;
  minimumLocations: number;
  alternativeLocations: number;
};

type ClusterScore = {
  skuCoverage: number;
  quantityCoverage: number;
  coverageScore: number;
  zoneDistanceScore: number;
  locationEfficiencyScore: number;
  finalScore: number;
};

function assertValidCount(value: number, fieldName: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${fieldName} harus berupa angka non-negatif.`);
  }
}

function calculateClusterScore(input: ClusterScoreInput): ClusterScore {
  const {
    requiredSkuCount,
    skuWithEligibleStockInCluster,
    totalDemandQty,
    demandCoveredByClusterQty,
  } = input.coverage;

  assertValidCount(requiredSkuCount, "requiredSkuCount");
  assertValidCount(
    skuWithEligibleStockInCluster,
    "skuWithEligibleStockInCluster",
  );
  assertValidCount(totalDemandQty, "totalDemandQty");
  assertValidCount(
    demandCoveredByClusterQty,
    "demandCoveredByClusterQty",
  );
  assertValidCount(input.minimumLocations, "minimumLocations");
  assertValidCount(input.alternativeLocations, "alternativeLocations");

  if (requiredSkuCount === 0) {
    throw new Error("Jumlah SKU kebutuhan tidak boleh nol.");
  }

  if (skuWithEligibleStockInCluster > requiredSkuCount) {
    throw new Error("Jumlah SKU tersedia tidak boleh melebihi SKU kebutuhan.");
  }

  if (totalDemandQty === 0) {
    throw new Error("Total demand tidak boleh nol.");
  }

  if (demandCoveredByClusterQty > totalDemandQty) {
    throw new Error("Kuantitas tercakup tidak boleh melebihi total demand.");
  }

  if (!Number.isInteger(input.pairIndex) || input.pairIndex < 1 || input.pairIndex > 11) {
    throw new Error("pairIndex berada di luar rentang normalisasi.");
  }

  if (input.minimumLocations < 1 || input.alternativeLocations < 1) {
    throw new Error("Jumlah lokasi harus minimal satu.");
  }

  if (input.minimumLocations > input.alternativeLocations) {
    throw new Error(
      "minimumLocations tidak boleh melebihi alternativeLocations.",
    );
  }

  const skuCoverage =
    skuWithEligibleStockInCluster / requiredSkuCount;

  const quantityCoverage =
    demandCoveredByClusterQty / totalDemandQty;

  const coverageScore =
    0.5 * skuCoverage + 0.5 * quantityCoverage;

  const zoneDistanceScore =
    1 - (input.pairIndex - 1) / 10;

  const locationEfficiencyScore =
    input.minimumLocations / input.alternativeLocations;

  const finalScore =
    0.5 * coverageScore +
    0.25 * zoneDistanceScore +
    0.25 * locationEfficiencyScore;

  return {
    skuCoverage,
    quantityCoverage,
    coverageScore,
    zoneDistanceScore,
    locationEfficiencyScore,
    finalScore,
  };
}

function shouldExpandClusterSearch(
  distinctRequiredSkusWithEligibleStock: number,
): boolean {
  assertValidCount(
    distinctRequiredSkusWithEligibleStock,
    "distinctRequiredSkusWithEligibleStock",
  );

  return distinctRequiredSkusWithEligibleStock < 3;
}
```

**Batas contoh kode:** - Fungsi scoring mengasumsikan nilai coverage dan
jumlah lokasi telah dihitung oleh proses alokasi. - Fungsi ini belum
menentukan cara menghasilkan alternatif alokasi. - Pemilihan strategi
alokasi final, misalnya greedy atau optimasi global, belum disepakati. -
Batas `pairIndex` pada contoh merupakan validasi teknis rentang
normalisasi, bukan pengganti konfigurasi urutan zone yang terkonfirmasi.

## 6. Contoh Perhitungan Skenario S5

Dua alternatif sama-sama memiliki coverage 100%, tetapi jumlah lokasi
yang diperlukan berbeda.

  Komponen                         NK--NL      NS--NT
  --------------------------- ----------- -----------
  Coverage Score                     1.00        1.00
  Pair Index                            1           5
  Zone Distance Score                1.00        0.60
  Jumlah lokasi alternatif              4           2
  Minimum lokasi                        2           2
  Location Efficiency Score          0.50        1.00
  **Final Score**               **0.875**   **0.900**

Perhitungan:

``` text
NK–NL = (0.50 × 1.00) + (0.25 × 1.00) + (0.25 × 0.50)
      = 0.875

NS–NT = (0.50 × 1.00) + (0.25 × 0.60) + (0.25 × 1.00)
      = 0.900
```

**Hasil yang diharapkan:** NS--NT dipilih karena final score lebih
tinggi. Walaupun lebih jauh dari Staging Outbound, alternatif ini
membutuhkan lebih sedikit lokasi dan menghasilkan nilai akhir yang lebih
baik berdasarkan bobot yang disepakati.

## 7. Referensi Enam Skenario Uji

Enam skenario berikut menjadi referensi perilaku untuk unit test.
Ringkasan ini bukan hasil eksekusi algoritma.

  -----------------------------------------------------------------------
  Skenario                Kondisi                 Perilaku yang
                                                  diharapkan
  ----------------------- ----------------------- -----------------------
  S1                      3 SKU, total 40 karton. Kebutuhan dapat
                          Stok eligible tersedia  dialokasikan dengan
                          di sekitar NK/NL/NM.    total 4 lokasi.
                          SKU-001 terbagi di 2    
                          lokasi; SKU-002 dan     
                          SKU-003 masing-masing   
                          di 1 lokasi.            

  S2                      3 SKU, total 37 karton. Cluster sekitar NM--NN
                          SKU-004 tersedia di     dapat mencakup lebih
                          NK/NM, SKU-005 di       banyak SKU dan perlu
                          NL/NN, dan SKU-006 di   dievaluasi.
                          NO.                     

  S3                      2 SKU, total 30 karton. Sistem tetap dapat
                          SKU-007 dan SKU-008     mengambil stok dari
                          hanya memiliki stok     area yang lebih jauh.
                          eligible di FN/EN.      

  S4                      3 SKU, total 36 karton. Skor akhir
                          Alternatif NM--NN--NO   membandingkan
                          dan NS--NT--LN          alternatif; kedekatan
                          sama-sama dapat         outbound dan jumlah
                          memenuhi kebutuhan.     lokasi tetap
                                                  diperhitungkan.

  S5                      2 SKU, total 32 karton. NS--NT menang dengan
                          NK--NL membutuhkan 4    skor 0.900 dibanding
                          lokasi, sedangkan       0.875.
                          NS--NT membutuhkan 2    
                          lokasi.                 

  S6                      SKU-014 memiliki demand Shortage SKU-014 adalah
                          25 dan stok eligible    10 karton. Stok yang
                          15; SKU-015 memiliki    tidak eligible tidak
                          demand 10 dan stok      boleh digunakan.
                          eligible 10. Stok Hold, 
                          Raw Material, dan       
                          Available Qty 0 tidak   
                          eligible.               
  -----------------------------------------------------------------------

Enam skenario tersebut akan dipakai sebagai acuan unit test ketika
algoritma diimplementasikan. Pengulangan simulasi manual tidak
diperlukan berdasarkan keputusan diskusi sebelumnya.

## 8. Keputusan yang Sudah Disepakati

1.  Strategi optimasi menggunakan pendekatan seimbang.
2.  Coverage menggabungkan SKU Coverage dan Quantity Coverage dengan
    bobot 50:50.
3.  Bobot final adalah Coverage 50%, Zone Distance 25%, dan Location
    Efficiency 25%.
4.  NK--NL menjadi area pertama yang dievaluasi.
5.  Ambang 3 SKU menentukan apakah pencarian cluster diperluas.
6.  Cluster terdiri dari pasangan utama serta pasangan sebelum dan
    sesudahnya.
7.  SKU dihitung jika memiliki stok eligible lebih dari nol di cluster,
    walaupun stoknya tidak cukup untuk memenuhi demand penuh.
8.  Evaluasi alokasi memperhitungkan kebutuhan di dalam dan di luar
    cluster.
9.  Cluster bukan batas mutlak lokasi picking.
10. Jika coverage sama, jarak dan efisiensi lokasi menjadi komponen
    pembeda.
11. Enam skenario S1--S6 menjadi referensi unit test; simulasi manual
    tidak perlu diulang.

## 9. Hal yang Belum Difinalisasi

-   Strategi pencarian alokasi final, misalnya greedy atau optimasi
    global.
-   Ruang lingkup alternatif yang digunakan untuk menentukan
    `MinimumLocations` secara konsisten.
-   Pasangan zone untuk DN.
-   Penanganan shortage dalam alur aplikasi secara keseluruhan.
-   Makna operasional kolom `Relokasi`.
-   Bentuk PDF untuk multi-shipment.
-   Apakah rekomendasi dapat diedit dan bagaimana hasil aktual dicatat.
-   Struktur final penyimpanan riwayat picking.

## 10. Status Implementasi

  Item                                   Status
  -------------------------------------- ----------------------------------------
  Formula scoring dan bobot              **DISEPAKATI** sebagai dasar rancangan
  Aturan aktivasi Zone Clustering        **DISEPAKATI**
  Skenario S1--S6                        **REFERENSI** untuk pengujian
  Contoh TypeScript dalam dokumen        **BELUM DIUJI**
  Implementasi algoritma di repository   **BELUM DILAKUKAN**
  Build, typecheck, dan unit test        **BELUM DIJALANKAN**

Dokumen ini merangkum hasil diskusi dan contoh perhitungan. Dokumen ini
tidak menyatakan bahwa algoritma telah diimplementasikan atau seluruh
skenario telah diverifikasi melalui pengujian otomatis.
