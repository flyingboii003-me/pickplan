import assert from "node:assert/strict";
import test from "node:test";
import {
  addReviewRow,
  buildEligibleStockPool,
  changeReviewRowLocation,
  createReviewDraftRows,
  filterAndSortRowsForPrint,
  getEligibleLocationOptions,
  groupReviewRowsByShipment,
  isReviewDraftModified,
  removeReviewRow,
  summarizeReviewDraft,
  updateReviewRowQty,
} from "../src/modules/picking/review-draft";
import { parseLocationNo } from "../src/modules/validation/location-parser";
import type { EligibleStockGroup, PickingAllocation } from "../src/types";
import type { AggregatedSkuDemand } from "../src/modules/shipment/shipment-planner";

function makeStockGroup(
  productNo: string,
  locationNo: string,
  availableQty: number,
  productName = `Produk ${productNo}`,
): EligibleStockGroup {
  const location = parseLocationNo(locationNo);
  assert.ok(location, `Invalid test location: ${locationNo}`);

  return {
    productNo,
    productName,
    locationNo,
    location,
    availableQty,
    skuUnitQty: 10,
    sources: [
      {
        invenNo: `INV-${locationNo}`,
        lotNo: "LOT-1",
        palletNo: "PLT-1",
        availableQty,
      },
    ],
  };
}

function makeAllocation(
  contactOrderNo: string,
  productNo: string,
  locationNo: string,
  qty: number,
  availableQty = 20,
): PickingAllocation {
  const group = makeStockGroup(productNo, locationNo, availableQty);
  return {
    contactOrderNo,
    productNo,
    productName: group.productName,
    locationNo,
    location: group.location,
    qty,
    sources: group.sources,
  };
}

test("eligible location options are sorted closest to staging and subtract other rows' usage", () => {
  const pool = buildEligibleStockPool([
    makeStockGroup("SKU-1", "DN-01-01", 10),
    makeStockGroup("SKU-1", "STG-A-001", 12),
    makeStockGroup("SKU-1", "NK-01-02", 8),
  ]);

  const rows = createReviewDraftRows([
    makeAllocation("SO-1", "SKU-1", "STG-A-001", 5, 12),
    makeAllocation("SO-2", "SKU-1", "STG-A-001", 4, 12),
  ]);

  const options = getEligibleLocationOptions(pool, "SKU-1", rows, rows[0].rowId);
  assert.deepEqual(
    options.map((opt) => opt.locationNo),
    ["STG-A-001", "NK-01-02", "DN-01-01"],
  );
  // SO-2 already uses 4 out of 12 at STG-A-001
  assert.equal(options[0].remainingQty, 8);
  assert.equal(options[1].remainingQty, 8);
});

test("changing row location updates source metadata and clamps qty to remaining stock", () => {
  const pool = buildEligibleStockPool([
    makeStockGroup("SKU-1", "NK-01-01", 20),
    makeStockGroup("SKU-1", "NL-01-01", 6),
  ]);

  const rows = createReviewDraftRows([
    makeAllocation("SO-1", "SKU-1", "NK-01-01", 15, 20),
  ]);

  const updated = changeReviewRowLocation(rows, rows[0].rowId, "NL-01-01", pool);
  assert.equal(updated[0].locationNo, "NL-01-01");
  assert.equal(updated[0].qty, 6);
  assert.equal(updated[0].sources[0].invenNo, "INV-NL-01-01");
  assert.equal(isReviewDraftModified(updated, rows), true);
});

test("add, update, remove rows validate stock across shipments and reconcile SKU demand", () => {
  const pool = buildEligibleStockPool([
    makeStockGroup("SKU-1", "NK-01-01", 10),
    makeStockGroup("SKU-1", "STG-A-001", 5),
  ]);
  const demand: AggregatedSkuDemand[] = [
    {
      productNo: "SKU-1",
      totalQty: 12,
      byShipment: [
        { contactOrderNo: "SO-1", productNo: "SKU-1", qty: 7 },
        { contactOrderNo: "SO-2", productNo: "SKU-1", qty: 5 },
      ],
    },
  ];

  let rows = createReviewDraftRows([
    makeAllocation("SO-1", "SKU-1", "NK-01-01", 7, 10),
  ]);

  // Adding more than remaining 3 at NK-01-01 must fail
  const failedAdd = addReviewRow(
    rows,
    {
      rowId: "review-row-custom-1",
      contactOrderNo: "SO-2",
      productNo: "SKU-1",
      locationNo: "NK-01-01",
      qty: 5,
    },
    pool,
  );
  assert.ok(failedAdd.error);
  assert.equal(failedAdd.rows.length, 1);

  // Adding from STG-A-001 succeeds
  const okAdd = addReviewRow(
    rows,
    {
      rowId: "review-row-custom-2",
      contactOrderNo: "SO-2",
      productNo: "SKU-1",
      locationNo: "STG-A-001",
      qty: 5,
    },
    pool,
  );
  assert.equal(okAdd.error, null);
  rows = okAdd.rows;

  const fulfilled = summarizeReviewDraft(rows, demand, pool);
  assert.equal(fulfilled.hasErrors, false);
  assert.equal(fulfilled.totalQty, 12);
  assert.equal(fulfilled.skuReconciliation[0].shortageQty, 0);
  assert.equal(fulfilled.skuReconciliation[0].overageQty, 0);

  // Over-editing qty flags an inline row error
  const overRows = updateReviewRowQty(rows, rows[1].rowId, 9);
  const overSummary = summarizeReviewDraft(overRows, demand, pool);
  assert.equal(overSummary.hasErrors, true);
  assert.equal(overSummary.rowErrors.get(rows[1].rowId)?.maxAllowedQty, 5);

  // Removing row updates shortage reconciliation
  const afterRemove = removeReviewRow(rows, rows[1].rowId);
  const shortageSummary = summarizeReviewDraft(afterRemove, demand, pool);
  assert.equal(shortageSummary.hasErrors, false);
  assert.equal(shortageSummary.totalQty, 7);
  assert.equal(shortageSummary.skuReconciliation[0].shortageQty, 5);
});

test("groupReviewRowsByShipment groups by shipment number and keeps staging closest first", () => {
  const rows = createReviewDraftRows([
    makeAllocation("SO-10", "SKU-1", "DN-01-01", 3),
    makeAllocation("SO-2", "SKU-1", "LN-01-01", 4),
    makeAllocation("SO-2", "SKU-2", "STG-A-001", 5),
    makeAllocation("SO-10", "SKU-2", "NK-01-01", 2),
  ]);

  const groups = groupReviewRowsByShipment(rows);
  assert.deepEqual(
    groups.map((group) => group.contactOrderNo),
    ["SO-2", "SO-10"],
  );
  assert.deepEqual(
    groups[0].rows.map((row) => row.locationNo),
    ["STG-A-001", "LN-01-01"],
  );
  assert.deepEqual(
    groups[1].rows.map((row) => row.locationNo),
    ["NK-01-01", "DN-01-01"],
  );
});

test("filterAndSortRowsForPrint includes Staging in both Level 1 and Level 2+ when present and sorts flat by staging proximity", () => {
  const rows = createReviewDraftRows([
    makeAllocation("SO-2", "SKU-A", "NK-01-03", 4),
    makeAllocation("SO-1", "SKU-B", "DN-01-01", 2),
    makeAllocation("SO-2", "SKU-C", "LN-02-02", 5),
    makeAllocation("SO-1", "SKU-D", "NK-02-01", 3),
    makeAllocation("SO-3", "SKU-E", "STG-A-001", 6),
    makeAllocation("SO-1", "SKU-F", "NK-01-01", 1),
  ]);

  const levelOne = filterAndSortRowsForPrint(rows, "level-1");
  assert.deepEqual(
    levelOne.map((row) => `${row.locationNo}:${row.contactOrderNo}`),
    [
      "STG-A-001:SO-3",
      "NK-01-01:SO-1",
      "NK-02-01:SO-1",
      "DN-01-01:SO-1",
    ],
  );

  const levelTwoPlus = filterAndSortRowsForPrint(rows, "level-2-plus");
  assert.deepEqual(
    levelTwoPlus.map((row) => `${row.locationNo}:${row.contactOrderNo}`),
    ["STG-A-001:SO-3", "NK-01-03:SO-2", "LN-02-02:SO-2"],
  );

  const levelTwoPlusWithoutStaging = filterAndSortRowsForPrint(
    rows.filter((row) => row.location.locationType !== "staging"),
    "level-2-plus",
  );
  assert.deepEqual(
    levelTwoPlusWithoutStaging.map(
      (row) => `${row.locationNo}:${row.contactOrderNo}`,
    ),
    ["NK-01-03:SO-2", "LN-02-02:SO-2"],
  );

  const combined = filterAndSortRowsForPrint(rows, "combined");
  assert.deepEqual(
    combined.map((row) => row.locationNo),
    [
      "STG-A-001",
      "NK-01-01",
      "NK-01-03",
      "NK-02-01",
      "LN-02-02",
      "DN-01-01",
    ],
  );
});
