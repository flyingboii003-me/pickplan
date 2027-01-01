import assert from "node:assert/strict";
import test from "node:test";
import { buildEligibleStockGroups } from "../src/modules/inventory/index";
import { parseLocationNo } from "../src/modules/validation/index";
import {
  aggregateShipmentDemand,
  COMPLETED_SHIPMENT_RETENTION_MS,
  formatShipmentRetentionCountdown,
  getShipmentDeleteAfterIso,
  groupOutboundShipments,
  isCompletedShipmentExpired,
  validateShipmentSelection,
} from "../src/modules/shipment/index";
import type { PlanOutboundRow, WmsInventoryRow } from "../src/types";

test("filter kelayakan hanya menerima Product State Normal, Grade (200) Finished Goods, dan Available Qty > 0", () => {
  const rows: WmsInventoryRow[] = [
    {
      locationNo: "NK-01-1",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 12,
      remainQty: 15,
      piPlanQty: 3,
      pwPlanQty: 2,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
      invenNo: "INV-1",
      lotNo: "LOT-1",
      palletNo: "PAL-1",
    },
    {
      locationNo: "NK-01-2",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 10,
      productGrade: "(200) Finished Goods",
      productState: "Hold",
    },
    {
      locationNo: "NK-01-3",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 10,
      productGrade: "Raw Material",
      productState: "Normal",
    },
    {
      locationNo: "NK-01-4",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 0,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ];

  const result = buildEligibleStockGroups(rows);
  assert.equal(result.eligibleRowCount, 1);
  assert.equal(result.ineligibleRowCount, 3);
  assert.equal(result.totalEligibleQty, 12);
  // Available Qty digunakan langsung tanpa mengurangi PI Plan Qty lagi
  assert.equal(result.eligibleGroups[0].availableQty, 12);
});

test("parser mengenali front dan deep hanya pada zona double-deep yang ditentukan", () => {
  const front = parseLocationNo("IN-05-4");
  const deep = parseLocationNo("IN-05-4D");
  const standard = parseLocationNo("NK-05-4");

  assert.equal(front?.isDoubleDeep, true);
  assert.equal(front?.isDeep, false);
  assert.equal(deep?.isDoubleDeep, true);
  assert.equal(deep?.isDeep, true);
  assert.equal(standard?.isDoubleDeep, false);
  assert.equal(standard?.isDeep, false);

  for (const zone of ["NL", "NM", "NP", "NQ", "NT", "IN", "JN"]) {
    assert.equal(parseLocationNo(`${zone}-01-1D`)?.isDeep, true);
  }

  assert.equal(parseLocationNo("KN-01-5D")?.isDeep, true);
  assert.equal(parseLocationNo("KN-01-4D"), null);
  assert.equal(parseLocationNo("NK-01-1D"), null);
});

test("stok front dan deep pada posisi double-deep yang sama tetap menjadi grup lokasi terpisah", () => {
  const rows: WmsInventoryRow[] = [
    {
      locationNo: "IN-05-4",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 20,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
    {
      locationNo: "IN-05-4D",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 8,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ];

  const result = buildEligibleStockGroups(rows);
  assert.equal(result.eligibleGroups.length, 2);
  assert.equal(result.eligibleGroups[0].location.isDeep, false);
  assert.equal(result.eligibleGroups[0].availableQty, 20);
  assert.equal(result.eligibleGroups[1].location.isDeep, true);
  assert.equal(result.eligibleGroups[1].availableQty, 8);
});

test("agregasi stok menggabungkan Product No dan Location No yang sama serta menjaga ketertelusuran sumber", () => {
  const rows: WmsInventoryRow[] = [
    {
      locationNo: "NK-01-1",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 8,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
      invenNo: "INV-1",
      lotNo: "LOT-A",
      palletNo: "PAL-1",
    },
    {
      locationNo: "NK-01-1",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 7,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
      invenNo: "INV-2",
      lotNo: "LOT-B",
      palletNo: "PAL-2",
    },
    {
      locationNo: "NL-02-1",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 5,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
      invenNo: "INV-3",
      lotNo: "LOT-C",
      palletNo: "PAL-3",
    },
  ];

  const result = buildEligibleStockGroups(rows);
  assert.equal(result.eligibleGroups.length, 2);
  assert.equal(result.eligibleGroups[0].availableQty, 15);
  assert.equal(result.eligibleGroups[0].sources.length, 2);
  assert.equal(result.eligibleGroups[0].sources[1].palletNo, "PAL-2");
  assert.equal(result.eligibleGroups[1].locationNo, "NL-02-1");
});

test("pengelompokan shipment, validasi multi-shipment Customer No, dan agregasi demand menjaga Contact Order No", () => {
  const outbound: PlanOutboundRow[] = [
    {
      contactOrderNo: "CO-001",
      customerNo: "CUST-A",
      customerName: "PT Alpha",
      productNo: "SKU-001",
      qty: 10,
    },
    {
      contactOrderNo: "CO-001",
      customerNo: "CUST-A",
      customerName: "PT Alpha",
      productNo: "SKU-002",
      qty: 5,
    },
    {
      contactOrderNo: "CO-002",
      customerNo: "CUST-A",
      customerName: "PT Alpha",
      productNo: "SKU-001",
      qty: 12,
    },
    {
      contactOrderNo: "CO-003",
      customerNo: "CUST-B",
      customerName: "PT Beta",
      productNo: "SKU-001",
      qty: 8,
    },
  ];

  const shipments = groupOutboundShipments(outbound);
  assert.equal(shipments.length, 3);

  const singleValid = validateShipmentSelection([shipments[0]], "single");
  assert.equal(singleValid.isValid, true);

  const multiValid = validateShipmentSelection([shipments[0], shipments[1]], "multi");
  assert.equal(multiValid.isValid, true);
  assert.equal(multiValid.customerNo, "CUST-A");

  const multiDifferentCustomer = validateShipmentSelection(
    [shipments[0], shipments[2]],
    "multi",
  );
  assert.equal(multiDifferentCustomer.isValid, false);

  const aggregated = aggregateShipmentDemand([shipments[0], shipments[1]]);
  const sku1 = aggregated.find((item) => item.productNo === "SKU-001");
  assert.equal(sku1?.totalQty, 22);
  assert.deepEqual(sku1?.byShipment, [
    { contactOrderNo: "CO-001", productNo: "SKU-001", qty: 10 },
    { contactOrderNo: "CO-002", productNo: "SKU-001", qty: 12 },
  ]);
});


test("parser mengenali lokasi staging berdasarkan area dan nomor urut", () => {
  const stagingA = parseLocationNo("STG-A-001");
  const stagingB = parseLocationNo("STG-B-001");
  const stagingC = parseLocationNo("STG-C-001");

  assert.equal(stagingA?.locationType, "staging");
  assert.equal(stagingA?.stagingArea, "A");
  assert.equal(stagingA?.stagingPosition, "001");
  assert.equal(stagingB?.stagingArea, "B");
  assert.equal(stagingB?.stagingPosition, "001");
  assert.equal(stagingC?.stagingArea, "C");
  assert.equal(stagingC?.stagingPosition, "001");
  assert.equal(stagingA?.rackingPosition, null);
  assert.equal(stagingA?.level, null);
  assert.equal(parseLocationNo("STG-D-001"), null);
  assert.equal(parseLocationNo("STG-A-01"), null);
  assert.equal(parseLocationNo("STG-A-1"), null);
  assert.equal(parseLocationNo("STG-A-0001"), null);
  assert.equal(parseLocationNo("STG-A"), null);
  assert.equal(parseLocationNo("STG-A-"), null);
  assert.equal(parseLocationNo("STG A"), null);
  assert.equal(parseLocationNo("NK-01-1")?.locationType, "rack");
});

test("stok pada setiap nomor lokasi staging dikelompokkan terpisah", () => {
  const rows: WmsInventoryRow[] = [
    {
      locationNo: "STG-A-001",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 5,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
    {
      locationNo: "STG-A-002",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 7,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
    {
      locationNo: "STG-B-001",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 9,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
    {
      locationNo: "stg-a-001",
      productNo: "SKU-001",
      productName: "Produk A",
      availableQty: 3,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
    },
  ];

  const result = buildEligibleStockGroups(rows);
  assert.equal(result.eligibleGroups.length, 3);
  assert.deepEqual(
    result.eligibleGroups.map((group) => [group.locationNo.toUpperCase(), group.availableQty]),
    [
      ["STG-A-001", 8],
      ["STG-A-002", 7],
      ["STG-B-001", 9],
    ],
  );
  assert.equal(result.invalidLocationRowCount, 0);
});

test("buildEligibleStockGroups mempertahankan productionDate dan expiryDate pada source detail", () => {
  const rows: WmsInventoryRow[] = [
    {
      locationNo: "NK-01-1",
      productNo: "SKU-DATE-1",
      productName: "Produk Tanggal",
      availableQty: 10,
      productGrade: "(200) Finished Goods",
      productState: "Normal",
      invenNo: "INV-10",
      lotNo: "LOT-10",
      palletNo: "PLT-10",
      productionDate: "2026-10-01",
      expiryDate: "2027-10-01",
    },
  ];

  const result = buildEligibleStockGroups(rows);
  assert.equal(result.eligibleGroups.length, 1);
  assert.equal(result.eligibleGroups[0].sources[0].productionDate, "2026-10-01");
  assert.equal(result.eligibleGroups[0].sources[0].expiryDate, "2027-10-01");
});

test("helper retensi shipment selesai menghitung batas 3 hari dan format hitung mundur", () => {
  const pickedAtIso = "2027-01-01T00:00:00.000Z";
  const pickedMs = Date.parse(pickedAtIso);
  const deleteAfterIso = getShipmentDeleteAfterIso(pickedAtIso);

  assert.equal(Date.parse(deleteAfterIso), pickedMs + COMPLETED_SHIPMENT_RETENTION_MS);
  assert.equal(isCompletedShipmentExpired(pickedAtIso, pickedMs + 2 * 24 * 60 * 60 * 1000), false);
  assert.equal(isCompletedShipmentExpired(pickedAtIso, pickedMs + 3 * 24 * 60 * 60 * 1000), true);
  assert.equal(
    formatShipmentRetentionCountdown(deleteAfterIso, pickedMs + 1 * 24 * 60 * 60 * 1000),
    "Hapus dlm 2 hari",
  );
  assert.equal(
    formatShipmentRetentionCountdown(deleteAfterIso, pickedMs + 2 * 24 * 60 * 60 * 1000 + 30 * 60_000),
    "Hapus dlm 23 jam",
  );
  assert.equal(
    formatShipmentRetentionCountdown(deleteAfterIso, pickedMs + 3 * 24 * 60 * 60 * 1000),
    "Segera dihapus",
  );
});
