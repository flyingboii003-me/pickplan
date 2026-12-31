import assert from "node:assert/strict";
import test from "node:test";
import {
  applyPiPlanToWmsRows,
  buildEligibleStockGroups,
  calculateReservedPiPlanBySkuLocation,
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
