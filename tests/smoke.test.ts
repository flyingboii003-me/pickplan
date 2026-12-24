import assert from "node:assert/strict";
import test from "node:test";
import type { ClusterScoreInput } from "../src/types/picking";

test("konfigurasi unit test runner berjalan dengan TypeScript", () => {
  const sample: ClusterScoreInput = {
    pairIndex: 1,
    coverage: {
      requiredSkuCount: 3,
      skuWithEligibleStockInCluster: 3,
      totalDemandQty: 40,
      demandCoveredByClusterQty: 40,
    },
    minimumLocations: 2,
    alternativeLocations: 2,
  };

  assert.equal(sample.pairIndex, 1);
  assert.equal(sample.coverage.requiredSkuCount, 3);
});
