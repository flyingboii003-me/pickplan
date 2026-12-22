# Pickplan

Aplikasi web untuk membantu admin outbound gudang menghasilkan rekomendasi picking berdasarkan data WMS Inventory dan Plan Outbound.

## Tech stack

- Next.js (App Router), React, TypeScript
- Tailwind CSS v4
- Supabase
- SheetJS untuk membaca file Excel

## Persyaratan

- Node.js 20.9 atau lebih baru
- npm

## Menjalankan proyek

1. Jalankan `npm install`.
2. Salin `.env.example` menjadi `.env.local`; isi konfigurasi Supabase saat integrasi mulai digunakan.
3. Jalankan `npm run dev`.
4. Buka http://localhost:3000.

## Perintah

- `npm run dev`: development server
- `npm run build`: production build
- `npm run start`: production server
- `npm run lint`: ESLint
- `npm run typecheck`: pemeriksaan TypeScript

## Struktur proyek

```text
pickplan/
├── public/assets/              # Aset statis dan template UI
├── docs/                       # Dokumentasi dan keputusan produk
├── src/
│   ├── app/                    # Next.js App Router
│   ├── components/
│   │   ├── layout/             # Kerangka aplikasi
│   │   ├── ui/                 # Komponen UI reusable
│   │   └── pickplan/           # Komponen khusus Pickplan
│   ├── lib/
│   │   ├── supabase/           # Client dan helper Supabase
│   │   └── utils/              # Utility bersama
│   ├── modules/
│   │   ├── import/             # Pembacaan file sumber
│   │   ├── validation/         # Validasi data impor
│   │   ├── inventory/          # Pengolahan inventory
│   │   └── shipment/           # Single/multi-shipment
│   └── types/                  # Tipe TypeScript bersama
├── supabase/migrations/        # Migrasi setelah skema disepakati
└── tests/                      # Pengujian modul dan alur aplikasi
```

## Batas implementasi awal

Fondasi ini menyiapkan aplikasi dan pemisahan area kerja. Aturan bisnis picking tetap mengikuti PRD. Algoritma optimasi lokasi, skema database riwayat, perilaku shortage, dan format PDF belum diimplementasikan karena masih memerlukan keputusan produk. Integrasi Supabase dan pemrosesan Excel juga belum aktif.

## Template DropX

Tambahkan template DropX setelah fondasi ini. Gunakan komponen dan aset yang relevan secara selektif; jangan mengganti modul bisnis Pickplan dengan halaman demo. Pertahankan LICENSE dan atribusi sesuai lisensi template.

## Prinsip pengembangan

- Terapkan YAGNI dan DRY; gunakan SOLID secara proporsional.
- Utamakan implementasi sederhana.
- Gunakan bahasa Indonesia untuk teks aplikasi dan dokumentasi, dengan istilah operasional gudang yang telah ditetapkan.
- Jangan mengubah aturan bisnis dalam PRD tanpa keputusan bersama.
