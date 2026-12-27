import assert from "node:assert/strict";
import test from "node:test";
import { groupAllocationsByShipment } from "../src/modules/picking/allocation-grouping";
import { parseLocationNo } from "../src/modules/validation/location-parser";
import type { PickingAllocation } from "../src/types";

function makeAllocation(
  contactOrderNo: string,
  productNo: string,
  locationNo: string,
  qty: number,
): PickingAllocation {
  const location = parseLocationNo(locationNo);
  assert.ok(location, `Location fixture should be valid: ${locationNo}`);

  return {
    contactOrderNo,
    productNo,
    productName: `Produk ${productNo}`,
    locationNo,
    location,
    qty,
    sources: [],
  };
}

test("returns empty array when there are no allocations", () => {
  assert.deepEqual(groupAllocationsByShipment([]), []);
});

test("groups allocations by shipment number in natural numeric order", () => {
  const allocations = [
    makeAllocation("SO-10", "SKU-1", "NK-01-01", 5),
    makeAllocation("SO-2", "SKU-1", "LN-01-01", 8),
    makeAllocation("SO-1", "SKU-2", "DN-01-01", 12),
    makeAllocation("SO-2", "SKU-2", "NK-01-01", 4),
  ];

  const groups = groupAllocationsByShipment(allocations);

  assert.deepEqual(
    groups.map((group) => group.contactOrderNo),
    ["SO-1", "SO-2", "SO-10"],
  );
  assert.equal(groups[1].totalQty, 12);
  assert.equal(groups[1].locationCount, 2);
});

test("orders staging locations first and closest rack zones to staging at top of each shipment", () => {
  const allocations = [
    makeAllocation("CO-001", "SKU-A", "DN-01-01", 2),
    makeAllocation("CO-001", "SKU-B", "NK-02-01", 3),
    makeAllocation("CO-001", "SKU-C", "NK-01-03", 4),
    makeAllocation("CO-001", "SKU-D", "NK-01-01", 5),
    makeAllocation("CO-001", "SKU-E", "STG-B-001", 6),
    makeAllocation("CO-001", "SKU-F", "STG-A-010", 7),
    makeAllocation("CO-001", "SKU-G", "STG-A-002", 8),
    makeAllocation("CO-001", "SKU-H", "LN-01-01", 9),
    makeAllocation("CO-002", "SKU-X", "FN-05-02", 10),
    makeAllocation("CO-002", "SKU-Y", "STG-C-001", 11),
    makeAllocation("CO-002", "SKU-Z", "NL-01-01", 12),
  ];

  const groups = groupAllocationsByShipment(allocations);

  assert.deepEqual(
    groups.map((group) => group.contactOrderNo),
    ["CO-001", "CO-002"],
  );

  assert.deepEqual(
    groups[0].allocations.map((item) => item.locationNo),
    [
      "STG-A-002",
      "STG-A-010",
      "STG-B-001",
      "NK-01-01",
      "NK-01-03",
      "NK-02-01",
      "LN-01-01",
      "DN-01-01",
    ],
  );
  assert.equal(groups[0].totalQty, 44);
  assert.equal(groups[0].locationCount, 8);

  assert.deepEqual(
    groups[1].allocations.map((item) => item.locationNo),
    ["STG-C-001", "NL-01-01", "FN-05-02"],
  );
  assert.equal(groups[1].totalQty, 33);
  assert.equal(groups[1].locationCount, 3);
});

test("counts unique locations per shipment and tie-breaks identical location by productNo", () => {
  const allocations = [
    makeAllocation("CO-100", "SKU-B", "NK-01-01", 4),
    makeAllocation("CO-100", "SKU-A", "NK-01-01", 6),
  ];

  const groups = groupAllocationsByShipment(allocations);

  assert.equal(groups.length, 1);
  assert.equal(groups[0].locationCount, 1);
  assert.equal(groups[0].totalQty, 10);
  assert.deepEqual(
    groups[0].allocations.map((item) => item.productNo),
    ["SKU-A", "SKU-B"],
  );
});
