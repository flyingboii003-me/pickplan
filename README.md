# Pickplan

Aplikasi web untuk membantu admin outbound menyiapkan rekomendasi picking berdasarkan data WMS Inventory dan Plan Outbound.

## Teknologi yang direncanakan

- HTML dan JavaScript
- Tailwind CSS v4 melalui CDN
- Supabase untuk database
- SheetJS dapat dipertimbangkan untuk membaca file Excel

Belum ada framework, bundler, atau dependency tambahan yang ditetapkan.

## Struktur proyek

```text
pickplan/
├── assets/
├── docs/
├── src/
│   ├── modules/
│   │   ├── import/
│   │   ├── validation/
│   │   ├── inventory/
│   │   └── shipment/
│   └── shared/
├── supabase/
│   └── migrations/
└── tests/
```

### Tanggung jawab folder

- `assets/`: aset statis aplikasi.
- `docs/`: dokumentasi teknis dan keputusan implementasi Pickplan.
- `src/modules/import/`: proses membaca dan memasukkan file sumber.
- `src/modules/validation/`: validasi struktur dan isi data impor.
- `src/modules/inventory/`: pengolahan serta pencocokan data WMS Inventory.
- `src/modules/shipment/`: pemilihan dan pengelolaan single-shipment maupun multi-shipment.
- `src/shared/`: kode bersama yang benar-benar digunakan oleh lebih dari satu modul.
- `supabase/migrations/`: migrasi database setelah struktur penyimpanan disepakati.
- `tests/`: pengujian modul dan alur aplikasi.

## Batas implementasi awal

Struktur ini menyiapkan fondasi untuk impor data, validasi, pencocokan inventory, dan pengelolaan shipment. Algoritma optimasi lokasi, skema database, perilaku shortage, serta format PDF belum dibuat karena masih memerlukan keputusan produk sesuai PRD.

## Prinsip pengembangan

- Terapkan YAGNI dan DRY.
- Gunakan prinsip SOLID secara proporsional.
- Utamakan implementasi sederhana.
- Gunakan bahasa Indonesia untuk teks aplikasi dan dokumentasi, dengan istilah operasional gudang yang sudah ditetapkan.
- Jangan menambahkan fitur atau dependency di luar kebutuhan PRD tanpa konfirmasi.
