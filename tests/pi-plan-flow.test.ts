import assert from "node:assert/strict";
import test from "node:test";
import {
  applyPiPlanToWmsRows,
  applyReviewReservationsToWmsRows,
  buildEligibleStockGroups,
  calculateReservedPiPlanBySkuLocation,
  resolveReviewEligibleGroups,
} from "../src/modules/inventory/index";
import type { WmsInventoryRow } from "../src/types";

test("calculateReservedPiPlanBySkuLocation menjumlahkan reservasi dari seluruh draft rekomendasi tersimpan", () => {
  const reserved = calculateReservedPiPlanBySkuLocation([
    {
      draftRows: [
        { productNo: "SKU-001", locationNo: "nk-01-1", qty: 10 },
        { productNo: "SKU-002", locationNo: "NL-02-1", qty: 5 },
      ],
    },
    {
      draftRows: [
        { productNo: "SKU-001", locationNo: "NK-01-1", qty: 7 },
        { productNo: "SKU-001", locationNo: "NK-01-1", qty: 0 },
      ],
    },
  ]);

  assert.equal(reserved.get("SKU-001::NK-01-1"), 17);
  assert.equal(reserved.get("SKU-002::NL-02-1"), 5);
});

test("applyPiPlanToWmsRows menghitung PI Plan Qty efektif dan Available Qty = Remain Qty - PI Plan Qty", () => {
  const wmsRows: WmsInventoryRow[] = [
    {
      locationNo: "NK-01-1",
      productNo: "SKU-001",
      productName: "Produk A",
      remainQty: 30,
      piPlanQty: 5,
      availableQty: 25,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
    {
      locationNo: "NL-02-1",
      productNo: "SKU-002",
      productName: "Produk B",
      availableQty: 12,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ];

  const reserved = calculateReservedPiPlanBySkuLocation([
    {
      draftRows: [
        { productNo: "SKU-001", locationNo: "NK-01-1", qty: 10 },
        { productNo: "SKU-002", locationNo: "NL-02-1", qty: 12 },
      ],
    },
  ]);

  const effective = applyPiPlanToWmsRows(wmsRows, reserved);

  // SKU-001: remain 30, base PI 5 + reservasi 10 = 15, available = 30 - 15 = 15
  assert.equal(effective[0].piPlanQty, 15);
  assert.equal(effective[0].remainQty, 30);
  assert.equal(effective[0].availableQty, 15);

  // SKU-002: tidak ada remain/PI awal -> remain dihitung 12, PI 12, available 0 (habis)
  assert.equal(effective[1].piPlanQty, 12);
  assert.equal(effective[1].remainQty, 12);
  assert.equal(effective[1].availableQty, 0);

  // Data asli tidak ikut berubah (immutability)
  assert.equal(wmsRows[0].piPlanQty, 5);
  assert.equal(wmsRows[0].availableQty, 25);

  // Lokasi yang Available Qty-nya menjadi 0 otomatis tidak lagi eligible
  const eligibleAfter = buildEligibleStockGroups(effective);
  assert.equal(eligibleAfter.eligibleGroups.length, 1);
  assert.equal(eligibleAfter.eligibleGroups[0].productNo, "SKU-001");
  assert.equal(eligibleAfter.eligibleGroups[0].availableQty, 15);
});

test("applyPiPlanToWmsRows menjaga konsistensi baris tanpa reservasi dan tidak menaikkan Available Qty saat ada hold lain", () => {
  const wmsRows: WmsInventoryRow[] = [
    {
      locationNo: "NK-01-1",
      productNo: "SKU-HOLD",
      productName: "Produk Hold",
      remainQty: 50,
      piPlanQty: 5,
      pwPlanQty: 10,
      availableQty: 35,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
    {
      locationNo: "NL-02-1",
      productNo: "SKU-OTHER",
      productName: "Produk Lain",
      remainQty: 20,
      piPlanQty: 0,
      availableQty: 20,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ];

  // Saat tidak ada reservasi sama sekali
  const withoutReservations = applyPiPlanToWmsRows(wmsRows, new Map());
  assert.equal(withoutReservations[0].availableQty, 35);
  assert.equal(withoutReservations[0].piPlanQty, 5);

  // Saat ada reservasi pada SKU-OTHER, SKU-HOLD tidak boleh ikut melonjak ke 45
  const withOtherReservation = applyPiPlanToWmsRows(
    wmsRows,
    calculateReservedPiPlanBySkuLocation([
      { draftRows: [{ productNo: "SKU-OTHER", locationNo: "NL-02-1", qty: 4 }] },
    ]),
  );
  assert.equal(withOtherReservation[0].availableQty, 35);
  assert.equal(withOtherReservation[0].piPlanQty, 5);
  assert.equal(withOtherReservation[1].availableQty, 16);
  assert.equal(withOtherReservation[1].piPlanQty, 4);

  // Saat SKU-HOLD sendiri direservasi 10, sisa tersedia menjadi 25 (bukan 35)
  const withHoldReservation = applyPiPlanToWmsRows(
    wmsRows,
    calculateReservedPiPlanBySkuLocation([
      { draftRows: [{ productNo: "SKU-HOLD", locationNo: "NK-01-1", qty: 10 }] },
    ]),
  );
  assert.equal(withHoldReservation[0].piPlanQty, 15);
  assert.equal(withHoldReservation[0].availableQty, 25);
});

test("applyReviewReservationsToWmsRows memprioritaskan potongan pada Inven No / Lot No yang cocok lalu fallback", () => {
  const wmsRows: WmsInventoryRow[] = [
    {
      locationNo: "NK-01-1",
      productNo: "SKU-LOT",
      productName: "Produk Multi Lot",
      invenNo: "INV-A",
      lotNo: "LOT-001",
      remainQty: 20,
      piPlanQty: 0,
      availableQty: 20,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
    {
      locationNo: "NK-01-1",
      productNo: "SKU-LOT",
      productName: "Produk Multi Lot",
      invenNo: "INV-B",
      lotNo: "LOT-002",
      remainQty: 15,
      piPlanQty: 0,
      availableQty: 15,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ];

  const effective = applyReviewReservationsToWmsRows(wmsRows, [
    {
      draftRows: [
        {
          productNo: "SKU-LOT",
          locationNo: "NK-01-1",
          qty: 8,
          sources: [{ invenNo: "INV-B", lotNo: "LOT-002", availableQty: 15 }],
        },
      ],
    },
  ]);

  // INV-A tidak tersentuh; INV-B terpotong tepat 8
  assert.equal(effective[0].availableQty, 20);
  assert.equal(effective[0].piPlanQty, 0);
  assert.equal(effective[1].availableQty, 7);
  assert.equal(effective[1].piPlanQty, 8);
});

test("resolveReviewEligibleGroups mencegah double-booking antar review tanpa memotong review sendiri", () => {
  const liveWmsRows: WmsInventoryRow[] = [
    {
      locationNo: "NK-01-1",
      productNo: "SKU-001",
      productName: "Produk A",
      remainQty: 20,
      piPlanQty: 0,
      availableQty: 20,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
    {
      locationNo: "NL-02-1",
      productNo: "SKU-002",
      productName: "Produk B",
      remainQty: 10,
      piPlanQty: 0,
      availableQty: 10,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ];

  const snapshotGroups = buildEligibleStockGroups([
    ...liveWmsRows,
    {
      locationNo: "NM-03-1",
      productNo: "SKU-OLD",
      productName: "Produk Lama",
      remainQty: 5,
      piPlanQty: 0,
      availableQty: 5,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ]).eligibleGroups;

  // Review lain memesan 10 SKU-001 dan menghabiskan seluruh 10 SKU-002
  const resolved = resolveReviewEligibleGroups({
    liveWmsRows,
    otherReviews: [
      {
        draftRows: [
          { productNo: "SKU-001", locationNo: "NK-01-1", qty: 10 },
          { productNo: "SKU-002", locationNo: "NL-02-1", qty: 10 },
        ],
      },
    ],
    snapshotGroups,
  });

  const bySku = new Map(resolved.map((g) => [g.productNo, g.availableQty]));
  // SKU-001 tersisa 10 (tidak bisa double-book 10 milik review lain)
  assert.equal(bySku.get("SKU-001"), 10);
  // SKU-002 habis -> TIDAK dipulihkan dari snapshot lama
  assert.equal(bySku.has("SKU-002"), false);
  // SKU-OLD tidak ada di WMS baru -> tetap dipertahankan dari snapshot lama sebagai fallback
  assert.equal(bySku.get("SKU-OLD"), 5);
});

test("review berstatus released tidak ikut mereservasi PI Plan Qty atau memotong Available Qty", () => {
  const wmsRows: WmsInventoryRow[] = [
    {
      locationNo: "NK-01-1",
      productNo: "SKU-001",
      productName: "Produk A",
      remainQty: 20,
      piPlanQty: 0,
      availableQty: 20,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ];

  const reviews = [
    {
      reservationStatus: "released" as const,
      draftRows: [{ productNo: "SKU-001", locationNo: "NK-01-1", qty: 12 }],
    },
    {
      reservationStatus: "active" as const,
      draftRows: [{ productNo: "SKU-001", locationNo: "NK-01-1", qty: 5 }],
    },
    {
      // Tanpa field status (dokumen lama) tetap dianggap aktif demi kompatibilitas
      draftRows: [{ productNo: "SKU-001", locationNo: "NK-01-1", qty: 3 }],
    },
  ];

  const reserved = calculateReservedPiPlanBySkuLocation(reviews);
  assert.equal(reserved.get("SKU-001::NK-01-1"), 8);

  const effective = applyReviewReservationsToWmsRows(wmsRows, reviews);
  assert.equal(effective[0].piPlanQty, 8);
  assert.equal(effective[0].availableQty, 12);

  const resolved = resolveReviewEligibleGroups({
    liveWmsRows: wmsRows,
    otherReviews: reviews,
    snapshotGroups: [],
  });
  assert.equal(resolved[0].availableQty, 12);
});

test("status completed (Selesai) memotong Remain Qty dan Available Qty tanpa menambah PI Plan Qty", () => {
  const wmsRows: WmsInventoryRow[] = [
    {
      locationNo: "NK-01-1",
      productNo: "SKU-001",
      productName: "Produk A",
      remainQty: 20,
      piPlanQty: 0,
      availableQty: 20,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
    {
      locationNo: "NL-02-1",
      productNo: "SKU-HOLD",
      productName: "Produk Dengan Hold",
      remainQty: 50,
      piPlanQty: 5,
      pwPlanQty: 10,
      availableQty: 35,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ];

  // SKU-001: Selesai 8, Aktif 5, Tersinkron WMS 4 -> Remain 12, PI Plan 5, Available 7
  // SKU-HOLD: Selesai 10 -> Remain 40, PI Plan tetap 5, Available 25
  const reviews = [
    {
      reservationStatus: "completed" as const,
      draftRows: [
        { productNo: "SKU-001", locationNo: "NK-01-1", qty: 8 },
        { productNo: "SKU-HOLD", locationNo: "NL-02-1", qty: 10 },
      ],
    },
    {
      reservationStatus: "active" as const,
      draftRows: [{ productNo: "SKU-001", locationNo: "NK-01-1", qty: 5 }],
    },
    {
      reservationStatus: "released" as const,
      draftRows: [{ productNo: "SKU-001", locationNo: "NK-01-1", qty: 4 }],
    },
  ];

  // calculateReservedPiPlanBySkuLocation hanya menghitung status "active"
  const reservedPi = calculateReservedPiPlanBySkuLocation(reviews);
  assert.equal(reservedPi.get("SKU-001::NK-01-1"), 5);
  assert.equal(reservedPi.has("SKU-HOLD::NL-02-1"), false);

  const effective = applyReviewReservationsToWmsRows(wmsRows, reviews);
  assert.equal(effective[0].remainQty, 12);
  assert.equal(effective[0].piPlanQty, 5);
  assert.equal(effective[0].availableQty, 7);

  assert.equal(effective[1].remainQty, 40);
  assert.equal(effective[1].piPlanQty, 5);
  assert.equal(effective[1].availableQty, 25);

  // Pool eligible untuk edit review lain mencerminkan sisa 7 dan 25
  const resolved = resolveReviewEligibleGroups({
    liveWmsRows: wmsRows,
    otherReviews: reviews,
    snapshotGroups: [],
  });
  const bySku = new Map(resolved.map((g) => [g.productNo, g.availableQty]));
  assert.equal(bySku.get("SKU-001"), 7);
  assert.equal(bySku.get("SKU-HOLD"), 25);
});


