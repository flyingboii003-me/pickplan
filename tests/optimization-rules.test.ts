import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateClusterScore,
  compareAllocationTieBreak,
  getLocationPairIndex,
  getPairIndex,
  getZoneCluster,
  shouldExpandZoneSearch,
} from "../src/modules/picking/optimization-rules";
import { parseLocationNo } from "../src/modules/validation/location-parser";

test("zone pair indexes and DN use index 9", () => {
  assert.equal(getPairIndex("NM"), 2);
  assert.equal(getPairIndex("NN"), 2);
  assert.equal(getPairIndex("DN"), 9);
  assert.equal(getPairIndex("UNKNOWN"), null);
});

test("staging A, B, and C map to pair indexes 1, 4 (NQ-NR), and 6 (LN-KN)", () => {
  const stgA = parseLocationNo("STG-A-001");
  const stgB = parseLocationNo("STG-B-002");
  const stgC = parseLocationNo("STG-C-003");
  assert.ok(stgA && stgB && stgC);
  assert.equal(getLocationPairIndex(stgA), 1);
  assert.equal(getLocationPairIndex(stgB), 4);
  assert.equal(getLocationPairIndex(stgC), 6);
});

test("cluster includes center pair and adjacent pairs", () => {
  assert.deepEqual(getZoneCluster(2), ["NK", "NL", "NM", "NN", "NO", "NP"]);
  assert.deepEqual(getZoneCluster(1), ["NK", "NL", "NM", "NN"]);
  assert.deepEqual(getZoneCluster(9), ["HN", "GN", "FN", "EN"]);
  assert.deepEqual(getZoneCluster(0), []);
});

test("expansion threshold is three distinct required SKUs", () => {
  assert.equal(shouldExpandZoneSearch(2), true);
  assert.equal(shouldExpandZoneSearch(3), false);
  assert.equal(shouldExpandZoneSearch(4), false);
});

test("DN distance score is 0.2", () => {
  const score = calculateClusterScore({
    pairIndex: 9,
    coverage: {
      requiredSkuCount: 1,
      skuWithEligibleStockInCluster: 1,
      totalDemandQty: 10,
      demandCoveredByClusterQty: 10,
    },
    minimumLocations: 1,
    alternativeLocations: 1,
  });
  assert.equal(score.zoneDistanceScore, 0.2);
  assert.equal(score.finalScore, 0.8);
});

test("tie-break prioritizes fewer locations, then lower level, then rack position", () => {
  assert.ok(compareAllocationTieBreak(
    { locationCount: 2, lowestLevel: 1, lowestRackingPosition: 1 },
    { locationCount: 3, lowestLevel: 1, lowestRackingPosition: 1 },
  ) < 0);
  assert.ok(compareAllocationTieBreak(
    { locationCount: 2, lowestLevel: 1, lowestRackingPosition: 8 },
    { locationCount: 2, lowestLevel: 2, lowestRackingPosition: 1 },
  ) < 0);
  assert.ok(compareAllocationTieBreak(
    { locationCount: 2, lowestLevel: 2, lowestRackingPosition: 4 },
    { locationCount: 2, lowestLevel: 2, lowestRackingPosition: 5 },
  ) < 0);
});
