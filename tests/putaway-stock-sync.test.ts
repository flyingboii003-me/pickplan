import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyPutawayLinesToWmsRows } from "../src/modules/inbound/putaway-stock-sync";
import type { InboundGrPalletLine } from "../src/types";

function makeLine(
  overrides: Partial<InboundGrPalletLine> = {},
): InboundGrPalletLine {
  return {
    palletId: "pal-1",
    productNo: "SKU-001",
    productName: "Produk Satu",
    qty: 24,
    upp: 24,
    lotNo: "LOT-A",
    productionDate: "2026-01-01",
    expiryDate: "2027-01-01",
    palletNo: "PLT-01",
    remark: "",
    received: true,
    locationNo: "NK-01-01",
    ...overrides,
  };
}

describe("applyPutawayLinesToWmsRows", () => {
  it("adds a new WMS stock row on first putaway and marks sync metadata", () => {
    const res = applyPutawayLinesToWmsRows(
      [],
      [makeLine()],
      {
        roNo: "RO-100",
        zoneByLocation: new Map([["NK-01-01", "NK"]]),
        nowIso: "2026-06-01T00:00:00.000Z",
      },
    );

    assert.equal(res.hasStockChange, true);
    assert.equal(res.addedQty, 24);
    assert.equal(res.removedQty, 0);
    assert.equal(res.addedRowCount, 1);
    assert.equal(res.nextWmsRows.length, 1);
    assert.equal(res.nextWmsRows[0].data.locationNo, "NK-01-01");
    assert.equal(res.nextWmsRows[0].data.zoneNo, "NK");
    assert.equal(res.nextWmsRows[0].data.availableQty, 24);
    assert.equal(res.nextWmsRows[0].data.remainQty, 24);
    assert.equal(res.updatedLines[0].wmsSyncedLocationNo, "NK-01-01");
    assert.equal(res.updatedLines[0].wmsSyncedQty, 24);
  });

  it("is idempotent on repeated saves without double-counting", () => {
    const first = applyPutawayLinesToWmsRows([], [makeLine()], {
      roNo: "RO-100",
    });
    const second = applyPutawayLinesToWmsRows(
      first.nextWmsRows,
      first.updatedLines,
      { roNo: "RO-100" },
    );

    assert.equal(second.hasStockChange, false);
    assert.equal(second.addedQty, 0);
    assert.equal(second.nextWmsRows.length, 1);
    assert.equal(second.nextWmsRows[0].data.availableQty, 24);
  });

  it("merges qty into an existing matching SKU/location/lot row", () => {
    const first = applyPutawayLinesToWmsRows([], [makeLine({ palletId: "p1", qty: 16 })], {
      roNo: "RO-100",
    });
    const second = applyPutawayLinesToWmsRows(
      first.nextWmsRows,
      [
        ...first.updatedLines,
        makeLine({ palletId: "p2", qty: 8 }),
      ],
      { roNo: "RO-100" },
    );

    assert.equal(second.hasStockChange, true);
    assert.equal(second.addedQty, 8);
    assert.equal(second.updatedRowCount, 1);
    assert.equal(second.nextWmsRows.length, 1);
    assert.equal(second.nextWmsRows[0].data.availableQty, 24);
    assert.equal(second.nextWmsRows[0].data.remainQty, 24);
  });

  it("moves stock when putaway location is changed after syncing", () => {
    const first = applyPutawayLinesToWmsRows([], [makeLine({ locationNo: "NK-01-01", qty: 20 })], {
      roNo: "RO-100",
    });
    const moved = applyPutawayLinesToWmsRows(
      first.nextWmsRows,
      [{ ...first.updatedLines[0], locationNo: "NL-02-01" }],
      { roNo: "RO-100" },
    );

    assert.equal(moved.hasStockChange, true);
    assert.equal(moved.removedQty, 20);
    assert.equal(moved.addedQty, 20);
    assert.equal(moved.nextWmsRows.length, 1);
    assert.equal(moved.nextWmsRows[0].data.locationNo, "NL-02-01");
    assert.equal(moved.nextWmsRows[0].data.availableQty, 20);
    assert.equal(moved.updatedLines[0].wmsSyncedLocationNo, "NL-02-01");
  });

  it("rolls back stock when putaway location is cleared", () => {
    const first = applyPutawayLinesToWmsRows([], [makeLine({ locationNo: "NK-01-01", qty: 10 })], {
      roNo: "RO-100",
    });
    const cleared = applyPutawayLinesToWmsRows(
      first.nextWmsRows,
      [{ ...first.updatedLines[0], locationNo: "" }],
      { roNo: "RO-100" },
    );

    assert.equal(cleared.hasStockChange, true);
    assert.equal(cleared.removedQty, 10);
    assert.equal(cleared.addedQty, 0);
    assert.equal(cleared.nextWmsRows.length, 0);
    assert.equal(cleared.updatedLines[0].wmsSyncedLocationNo, undefined);
  });
});
