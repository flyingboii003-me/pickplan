import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildMasterProducts } from "../src/modules/inventory/master-products";

describe("buildMasterProducts", () => {
  it("aggregates duplicate SKU rows case-insensitively with distinct counts", () => {
    const result = buildMasterProducts(
      [
        {
          data: {
            locationNo: "NK-01-01",
            productNo: "SKU-10",
            productName: "Produk Sepuluh",
            availableQty: 24,
            remainQty: 30,
            productGrade: "A",
            productState: "Good",
            zoneNo: "NK",
            lotNo: "L-1",
            skuUnitQty: 24,
          },
        },
        {
          data: {
            locationNo: "NL-02-01",
            productNo: "sku-10",
            productName: "",
            availableQty: 12,
            remainQty: 12,
            productGrade: "B",
            productState: "Good",
            zoneNo: "NL",
            lotNo: "L-2",
            skuUnitQty: 24,
          },
        },
        {
          data: {
            locationNo: "NK-01-02",
            productNo: "SKU-2",
            productName: "Produk Dua",
            availableQty: 16,
            productGrade: "A",
            productState: "Good",
            zoneNo: "NK",
            lotNo: "L-9",
            skuUnitQty: 16.0,
          },
        },
      ],
      new Map([["SKU-10", 24]]),
    );

    assert.equal(result.length, 2);
    assert.deepEqual(
      result.map((item) => item.productNo),
      ["SKU-2", "SKU-10"],
    );

    const sku10 = result[1];
    assert.equal(sku10.productName, "Produk Sepuluh");
    assert.equal(sku10.skuUnitQty, 24);
    assert.equal(sku10.totalAvailableQty, 36);
    assert.equal(sku10.totalRemainQty, 42);
    assert.equal(sku10.locationCount, 2);
    assert.equal(sku10.lotCount, 2);
    assert.deepEqual(sku10.grades, ["A", "B"]);
    assert.deepEqual(sku10.states, ["Good"]);
    assert.deepEqual(sku10.zones, ["NK", "NL"]);
    assert.equal(sku10.rowCount, 2);

    const sku2 = result[0];
    assert.equal(sku2.skuUnitQty, 16);
    assert.equal(sku2.totalRemainQty, 16);
  });
});
