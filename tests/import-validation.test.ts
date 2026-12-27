import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import {
  importOutboundFromBuffer,
  importOutboundFromText,
  importWmsFromBuffer,
  importWmsFromText,
} from "../src/modules/import/index";
import {
  parseLocationNo,
  validateOutboundAgainstWms,
  validateOutboundImport,
  validateWmsImport,
} from "../src/modules/validation/index";

test("parseLocationNo memvalidasi format [Zone]-[Posisi Racking]-[Level]", () => {
  assert.deepEqual(parseLocationNo("dn-01-2"), {
    raw: "dn-01-2",
    locationType: "rack",
    zone: "DN",
    rackingPosition: 1,
    level: 2,
    stagingPosition: null,
    isDoubleDeep: false,
    isDeep: false,
  });

  assert.equal(parseLocationNo("INVALID"), null);
  assert.equal(parseLocationNo("NK-01"), null);
  assert.equal(parseLocationNo("NK-AA-1"), null);
});

test("impor WMS Inventory via copy-paste TSV menjaga leading zero Product No dan detail ketertelusuran", () => {
  const tsv = [
    "Location No\tProduct No\tProduct Name\tAvailable Qty\tProduct Grade\tProduct State\tInven No\tLot No\tPallet No\tSKU Unit Qty",
    "NK-01-1\t00123\tProduk A\t15\t(200) Finished Goods\tNormal\tINV-1\tLOT-1\tPAL-1\t32",
    "NK-01-1\t00123\tProduk A\t10\t(200) Finished Goods\tNormal\tINV-2\tLOT-2\tPAL-2\t32",
  ].join("\n");

  const imported = importWmsFromText(tsv);
  assert.equal(imported.missingColumns.length, 0);
  assert.equal(imported.rows.length, 2);
  assert.equal(imported.rows[0].data.productNo, "00123");
  assert.equal(imported.rows[0].data.availableQty, 15);
  assert.equal(imported.rows[0].data.palletNo, "PAL-1");
  assert.equal(imported.rows[0].data.skuUnitQty, 32);

  const validation = validateWmsImport(imported);
  assert.equal(validation.isValidStructure, true);
  assert.equal(validation.hasErrors, false);
  assert.equal(
    validation.issues.some((issue) => issue.code === "DUPLICATE_PRODUCT_LOCATION"),
    true,
  );
});

test("impor WMS Inventory via file Excel (.xlsx) membaca kolom wajib dengan benar", () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    [
      "Location No",
      "Product No",
      "Product Name",
      "Available Qty",
      "Product Grade",
      "Product State",
    ],
    ["NL-02-1", "SKU-001", "Produk B", 25, "(200) Finished Goods", "Normal"],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "WMS");
  const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

  const imported = importWmsFromBuffer(buffer);
  assert.equal(imported.missingColumns.length, 0);
  assert.equal(imported.rows.length, 1);
  assert.equal(imported.rows[0].data.locationNo, "NL-02-1");
  assert.equal(imported.rows[0].data.availableQty, 25);

  const validation = validateWmsImport(imported);
  assert.equal(validation.hasErrors, false);
});

test("impor copy-paste CSV/semicolon dan sel bertanda kutip diparse dengan benar", () => {
  const csv = [
    'Contact Order No;Customer No;Customer Name;Product No;Qty',
    'CO-01;C-01;"PT Maju; Jaya";SKU-10;"1,200"',
  ].join("\n");

  const imported = importOutboundFromText(csv);
  assert.equal(imported.missingColumns.length, 0);
  assert.equal(imported.rows.length, 1);
  assert.equal(imported.rows[0].data.customerName, "PT Maju; Jaya");
  assert.equal(imported.rows[0].data.qty, 1200);
});

test("validasi mendeteksi data kosong, kolom hilang, Qty tidak valid, dan SKU tidak ditemukan", () => {
  const emptyWms = validateWmsImport(importWmsFromText("   "));
  assert.equal(emptyWms.isValidStructure, false);
  assert.equal(emptyWms.hasErrors, true);
  assert.equal(emptyWms.issues[0]?.code, "EMPTY_DATA");

  const incompleteWms = importWmsFromText("Location No\tProduct No\nNK-01-1\tSKU-001");
  const incompleteValidation = validateWmsImport(incompleteWms);
  assert.equal(incompleteValidation.isValidStructure, false);
  assert.equal(incompleteValidation.hasErrors, true);
  assert.ok(incompleteValidation.missingColumns.includes("Available Qty"));

  const wmsInvalid = importWmsFromText(
    [
      "Location No\tProduct No\tProduct Name\tAvailable Qty\tProduct Grade\tProduct State",
      "SALAHFORMAT\tSKU-001\tProduk A\t-5\t(200) Finished Goods\tNormal",
    ].join("\n"),
  );
  const wmsCheck = validateWmsImport(wmsInvalid);
  assert.equal(wmsCheck.hasErrors, true);
  assert.equal(
    wmsCheck.issues.some((issue) => issue.code === "INVALID_LOCATION_FORMAT"),
    true,
  );
  assert.equal(
    wmsCheck.issues.some((issue) => issue.code === "INVALID_AVAILABLE_QTY"),
    true,
  );

  const outbound = importOutboundFromText(
    [
      "Contact Order No\tCustomer No\tCustomer Name\tProduct No\tQty",
      "CO-001\tCUST-1\tToko Maju\tSKU-001\t10",
      "CO-001\tCUST-1\tToko Maju\tSKU-001\t5",
      "CO-001\tCUST-1\tToko Maju\tSKU-999\t0",
    ].join("\n"),
  );
  const outboundCheck = validateOutboundImport(outbound);
  assert.equal(outboundCheck.hasErrors, true);
  assert.equal(
    outboundCheck.issues.some((issue) => issue.code === "INVALID_QTY"),
    true,
  );
  assert.equal(
    outboundCheck.issues.some((issue) => issue.code === "DUPLICATE_SHIPMENT_PRODUCT"),
    true,
  );

  const crossCheck = validateOutboundAgainstWms(wmsInvalid.rows, outbound.rows);
  assert.deepEqual(crossCheck.distinctMissingProductNos, ["SKU-999"]);
});

test("impor Plan Outbound via file Excel (.xlsx) mendukung header huruf besar/kecil", () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["contact order no", "customer no", "customer name", "product no", "qty"],
    ["CO-100", "C-01", "PT Sinar", "SKU-001", 12],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Plan");
  const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

  const imported = importOutboundFromBuffer(buffer);
  assert.equal(imported.missingColumns.length, 0);
  assert.equal(imported.rows[0].data.contactOrderNo, "CO-100");
  assert.equal(imported.rows[0].data.qty, 12);
});

test("validasi memblokir UPP kosong, tidak valid, atau konflik pada baris eligible Staging dan Double-Deep", () => {
  const wms = importWmsFromText(
    [
      "Location No\tProduct No\tProduct Name\tAvailable Qty\tProduct Grade\tProduct State\tSKU Unit Qty",
      "STG-A-001\tSKU-1\tProduk A\t16\t(200) Finished Goods\tNormal\t",
      "NP-01-1D\tSKU-2\tProduk B\t20\t(200) Finished Goods\tNormal\t0",
      "NL-02-2D\tSKU-3\tProduk C\t20\t(200) Finished Goods\tNormal\t12.5",
      "STG-B-001\tSKU-4\tProduk D\t16\t(200) Finished Goods\tNormal\t16",
      "STG-B-001\tSKU-4\tProduk D\t20\t(200) Finished Goods\tNormal\t20",
      "STG-C-001\tSKU-5\tProduk E\t10\t(200) Finished Goods\tHold\t",
      "NP-02-1D\tSKU-6\tProduk F\t0\t(200) Finished Goods\tNormal\t",
      "NQ-03-1D\tSKU-7\tProduk G\t10\t(300) Reject\tNormal\t",
      "NK-01-1\tSKU-8\tProduk H\t10\t(200) Finished Goods\tNormal\t",
    ].join("\n"),
  );

  const result = validateWmsImport(wms);
  assert.equal(result.hasErrors, true);

  const invalidUppIssues = result.issues.filter((issue) => issue.code === "INVALID_SKU_UNIT_QTY");
  assert.equal(invalidUppIssues.length, 3);
  assert.deepEqual(
    invalidUppIssues.map((issue) => issue.rowNumber),
    [2, 3, 4],
  );

  const conflictIssues = result.issues.filter((issue) => issue.code === "CONFLICTING_SKU_UNIT_QTY");
  assert.equal(conflictIssues.length, 1);
  assert.match(conflictIssues[0].message, /STG-B-001/);
  assert.match(conflictIssues[0].message, /16, 20/);

  const ineligibleOnly = importWmsFromText(
    [
      "Location No\tProduct No\tProduct Name\tAvailable Qty\tProduct Grade\tProduct State\tSKU Unit Qty",
      "STG-C-001\tSKU-5\tProduk E\t10\t(200) Finished Goods\tHold\t",
      "NP-02-1D\tSKU-6\tProduk F\t0\t(200) Finished Goods\tNormal\t",
      "NQ-03-1D\tSKU-7\tProduk G\t10\t(300) Reject\tNormal\t",
      "NK-01-1\tSKU-8\tProduk H\t10\t(200) Finished Goods\tNormal\t",
    ].join("\n"),
  );
  assert.equal(validateWmsImport(ineligibleOnly).hasErrors, false);
});
