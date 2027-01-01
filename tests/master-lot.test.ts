import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMasterLotMap,
  mergeMasterLots,
  normalizeLotKey,
  sortMasterLots,
} from "../src/modules/persistence/master-lot-repository";

describe("Master Lot helpers", () => {
  it("normalizes lot keys with trim and uppercase", () => {
    assert.equal(normalizeLotKey("  lot-01a  "), "LOT-01A");
    assert.equal(normalizeLotKey(""), "");
  });

  it("sorts lots numerically and case-insensitively", () => {
    const sorted = sortMasterLots([
      { lotNo: "L10", productionDate: "2026-01-01", expiryDate: "2027-01-01" },
      { lotNo: "L2", productionDate: "2026-01-02", expiryDate: "2027-01-02" },
      { lotNo: "L1", productionDate: "2026-01-03", expiryDate: "2027-01-03" },
    ]);
    assert.deepEqual(
      sorted.map((item) => item.lotNo),
      ["L1", "L2", "L10"],
    );
  });

  it("builds a case-insensitive lookup map by lotNo", () => {
    const map = buildMasterLotMap([
      { lotNo: "AB-100", productionDate: "2026-05-01", expiryDate: "2028-05-01" },
    ]);
    const found = map.get(normalizeLotKey(" ab-100 "));
    assert.equal(found?.productionDate, "2026-05-01");
    assert.equal(found?.expiryDate, "2028-05-01");
  });

  it("merges incoming lots with accurate added/updated summary counts", () => {
    const { merged, summary } = mergeMasterLots(
      [
        { lotNo: "LOT-01", productionDate: "2026-01-01", expiryDate: "2027-01-01" },
      ],
      [
        { lotNo: "lot-01", productionDate: "2026-02-01", expiryDate: "2027-02-01" },
        { lotNo: "LOT-02", productionDate: "2026-03-01", expiryDate: "2027-03-01" },
      ],
    );

    assert.equal(summary.addedCount, 1);
    assert.equal(summary.updatedCount, 1);
    assert.equal(summary.totalCount, 2);
    assert.equal(merged[0].lotNo, "LOT-01");
    assert.equal(merged[0].productionDate, "2026-02-01");
    assert.equal(merged[1].lotNo, "LOT-02");
  });
});
