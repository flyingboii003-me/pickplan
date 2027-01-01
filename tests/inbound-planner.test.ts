import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importInboundFromText } from "../src/modules/import/inbound-importer";
import {
  buildInboundPalletDraftLines,
  buildPutawayFormGroups,
  buildUnloadingSheetItems,
  buildWmsUppMap,
  resolveInboundUpp,
  splitQtyByUpp,
} from "../src/modules/inbound/inbound-planner";
import { validateInboundImport } from "../src/modules/validation/inbound-validator";

describe("inbound importer & validator", () => {
  it("parses valid Plan Inbound tab-separated rows with optional UPP & header meta", () => {
    const tsv = [
      "RO No\tCustomer No\tCustomer Name\tProduct No\tProduct Name\tQty\tSKU Unit Qty\tTanggal\tNo Container",
      "8691038\tC001\tPT Softex Indonesia\t11BEXL0063800003\tSweety Bronze Pants Dry X-pert XL 6x38s UP3\t224\t16\t18/05/2026\tCONT-01",
      "8691038\tC001\tPT Softex Indonesia\t11BEXL0082400003\tSweety Bronze Pants Dry X-pert XL 8x24s UP3\t256\t32\t18/05/2026\tCONT-01",
    ].join("\n");

    const imported = importInboundFromText(tsv);
    assert.deepEqual(imported.missingColumns, []);
    assert.equal(imported.rows.length, 2);
    assert.equal(imported.rows[0].data.roNo, "8691038");
    assert.equal(imported.rows[0].data.qty, 224);
    assert.equal(imported.rows[0].data.skuUnitQty, 16);
    assert.equal(imported.rows[0].data.containerNo, "CONT-01");

    const validation = validateInboundImport(imported);
    assert.equal(validation.isValidStructure, true);
    assert.equal(validation.hasErrors, false);
    assert.equal(validation.issues.length, 0);
  });

  it("reports missing required columns and invalid qty/UPP", () => {
    const missing = importInboundFromText("RO No\tQty\n8691038\t10");
    const missingValidation = validateInboundImport(missing);
    assert.equal(missingValidation.isValidStructure, false);
    assert.equal(missingValidation.hasErrors, true);

    const invalid = importInboundFromText(
      [
        "RO No\tCustomer Name\tProduct No\tProduct Name\tQty\tSKU Unit Qty",
        "8691038\tCustomer A\tSKU-1\tItem 1\t0\t12.5",
        "8691038\tCustomer A\tSKU-1\tItem 1\t10\t5",
      ].join("\n"),
    );
    const validation = validateInboundImport(invalid);
    assert.equal(validation.isValidStructure, true);
    assert.equal(validation.hasErrors, true);
    assert.ok(validation.issues.some((issue) => issue.code === "INVALID_QTY"));
    assert.ok(validation.issues.some((issue) => issue.code === "INVALID_SKU_UNIT_QTY"));
    assert.ok(
      validation.issues.some((issue) => issue.code === "DUPLICATE_INBOUND_PRODUCT"),
    );
  });
});

describe("inbound UPP planner", () => {
  it("splits SKU qty into full pallets plus remainder when needed", () => {
    assert.deepEqual(splitQtyByUpp(224, 16), Array(14).fill(16));
    assert.deepEqual(splitQtyByUpp(50, 16), [16, 16, 16, 2]);
    assert.deepEqual(splitQtyByUpp(25, undefined), [25]);
    assert.deepEqual(splitQtyByUpp(0, 16), []);
  });

  it("falls back to WMS SKU Unit Qty when inbound row UPP is empty", () => {
    const wmsUppMap = buildWmsUppMap([
      { data: { productNo: "SKU-A", skuUnitQty: 24 } },
      { data: { productNo: "SKU-B", skuUnitQty: undefined } },
    ]);
    assert.equal(resolveInboundUpp("SKU-A", undefined, wmsUppMap), 24);
    assert.equal(resolveInboundUpp("SKU-A", 16, wmsUppMap), 16);
    assert.equal(resolveInboundUpp("SKU-B", undefined, wmsUppMap), undefined);
  });

  it("builds draft lines, unloading items, and putaway groups with per-SKU numbering reset", () => {
    const rows = [
      {
        roNo: "8691038",
        customerName: "PT Softex",
        productNo: "SKU-1",
        productName: "Item Satu",
        qty: 36,
        skuUnitQty: 16,
      },
      {
        roNo: "8691038",
        customerName: "PT Softex",
        productNo: "SKU-2",
        productName: "Item Dua",
        qty: 64,
      },
    ];
    const wmsUppMap = buildWmsUppMap([
      { data: { productNo: "SKU-2", skuUnitQty: 32 } },
    ]);

    const draftLines = buildInboundPalletDraftLines(rows, wmsUppMap);
    assert.equal(draftLines.length, 5); // 16, 16, 4 + 32, 32
    assert.deepEqual(
      draftLines.map((line) => line.qty),
      [16, 16, 4, 32, 32],
    );

    const unloadingItems = buildUnloadingSheetItems(
      {
        rows: rows.map((data, index) => ({ rowNumber: index + 2, data })),
        grLines: draftLines.map((line, index) =>
          index === 0
            ? { ...line, lotNo: "LOT-A", expiryDate: "2028-01-01", locationNo: "NK-01-01" }
            : line,
        ),
      },
      wmsUppMap,
    );
    assert.equal(unloadingItems.length, 2);
    assert.equal(unloadingItems[0].fullPalletCount, 2);
    assert.equal(unloadingItems[0].remainderQty, 4);
    assert.equal(unloadingItems[0].lotSummary, "LOT-A");
    assert.equal(unloadingItems[1].fullPalletCount, 2);
    assert.equal(unloadingItems[1].remainderQty, 0);
    assert.ok(unloadingItems[0].tallyRows >= 6);

    const putawayGroups = buildPutawayFormGroups(
      {
        rows: rows.map((data, index) => ({ rowNumber: index + 2, data })),
        grLines: draftLines.map((line, index) =>
          index === 0 ? { ...line, locationNo: "NK-01-01" } : line,
        ),
      },
      wmsUppMap,
    );
    assert.equal(putawayGroups.length, 2);
    assert.deepEqual(
      putawayGroups[0].rows.map((r) => r.rowNo),
      [1, 2, 3],
    );
    assert.deepEqual(
      putawayGroups[1].rows.map((r) => r.rowNo),
      [1, 2],
    );
    assert.equal(putawayGroups[0].rows[0].toLocation, "NK-01-01");
  });
});
