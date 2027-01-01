import test from "node:test";
import assert from "node:assert/strict";
import type { EligibleStockGroup } from "../src/types";
import {
  compareGlobalPickingAlternatives,
  decomposePickingSubproblems,
  solveExactPicking,
  solveGlobalExactPicking,
  type ExactPickingPairProfile,
} from "../src/modules/picking/exact-solver";
import type { AggregatedSkuDemand } from "../src/modules/shipment/shipment-planner";

function stock(
  productNo: string,
  locationNo: string,
  zone: string,
  qty: number,
  level = 1,
  rackingPosition = 1,
): EligibleStockGroup {
  return {
    productNo,
    productName: productNo,
    locationNo,
    location: {
      raw: locationNo,
      locationType: "rack",
      zone,
      rackingPosition,
      level,
      stagingPosition: null,
      isDoubleDeep: false,
      isDeep: false,
    },
    availableQty: qty,
    sources: [{ invenNo: "INV-1", availableQty: qty }],
  };
}

function demand(productNo: string, qty: number): AggregatedSkuDemand {
  return {
    productNo,
    totalQty: qty,
    byShipment: [{ contactOrderNo: "CO-1", productNo, qty }],
  };
}

test("exact solver chooses the minimum locations for full demand", () => {
  const result = solveExactPicking({
    mainPairIndex: 2,
    stockGroups: [
      stock("SKU-A", "NM-01-01", "NM", 4),
      stock("SKU-A", "NO-02-01", "NO", 6),
      stock("SKU-B", "NN-03-01", "NN", 5),
      stock("SKU-B", "NQ-04-01", "NQ", 5),
    ],
    demand: [demand("SKU-A", 10), demand("SKU-B", 5)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.locationCount, 3);
  assert.equal(result.allocatedQty, 15);
  assert.equal(result.demandGaps.every((gap) => gap.shortageQty === 0), true);
});

test("main cluster stock is used before both equally-near outside clusters", () => {
  const result = solveExactPicking({
    mainPairIndex: 5,
    stockGroups: [
      stock("SKU-A", "NS-01-01", "NS", 4),
      stock("SKU-A", "NO-02-01", "NO", 3, 1, 2),
      stock("SKU-A", "JN-03-01", "JN", 3, 1, 3),
    ],
    demand: [demand("SKU-A", 10)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.locationCount, 3);
  assert.deepEqual(
    result.allocations.map((item) => item.location.zone),
    ["NS", "NO", "JN"],
  );
});

test("partial plan reports shortage and keeps shipment traceability", () => {
  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [stock("SKU-A", "NK-01-01", "NK", 6)],
    demand: [demand("SKU-A", 10)],
  });

  assert.equal(result.isComplete, false);
  assert.equal(result.allocatedQty, 6);
  assert.deepEqual(result.demandGaps, [{
    productNo: "SKU-A",
    requiredQty: 10,
    allocatedQty: 6,
    shortageQty: 4,
  }]);
  assert.equal(result.allocations[0].contactOrderNo, "CO-1");
  assert.equal(result.allocations[0].sources[0].availableQty, 6);
});

test("Deep stock is ignored when SKU Unit Qty is missing or invalid", () => {
  const deep = stock("SKU-A", "NL-01-01D", "NL", 32);
  deep.location.isDeep = true;

  const missingUpp = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [deep],
    demand: [demand("SKU-A", 16)],
  });
  assert.equal(missingUpp.allocatedQty, 0);

  const invalidUpp = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [{ ...deep, skuUnitQty: 0 }],
    demand: [demand("SKU-A", 16)],
  });
  assert.equal(invalidUpp.allocatedQty, 0);
});

test("front locations are consumed before Deep locations", () => {
  const front = stock("SKU-A", "NL-01-01", "NL", 8);
  const deep = stock("SKU-A", "NL-01-01D", "NL", 32);
  deep.location.isDeep = true;
  deep.skuUnitQty = 32;

  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [deep, front],
    demand: [demand("SKU-A", 8)],
  });
  assert.deepEqual(result.selectedLocations, ["NL-01-01"]);
});

test("Deep loose remainder is allowed after nearby front stock is exhausted", () => {
  const front = stock("SKU-A", "NL-02-01", "NL", 4);
  const deep = stock("SKU-A", "NL-01-01D", "NL", 64);
  deep.location.isDeep = true;
  deep.skuUnitQty = 32;

  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [front, deep],
    demand: [demand("SKU-A", 40)],
  });
  assert.equal(result.allocatedQty, 40);
  assert.equal(result.allocations.find((item) => item.locationNo.endsWith("D"))?.qty, 36);
});

test("Double Deep can supply below-UPP loose quantity when it is the only stock location", () => {
  const deep = stock("SKU-A", "NP-28-1D", "NP", 10);
  deep.location.isDeep = true;
  deep.location.isDoubleDeep = true;
  deep.skuUnitQty = 65;

  const result = solveExactPicking({
    mainPairIndex: 3,
    stockGroups: [deep],
    demand: [demand("SKU-A", 3)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 3);
  assert.deepEqual(
    result.allocations.map((allocation) => [allocation.locationNo, allocation.qty]),
    [["NP-28-1D", 3]],
  );
});

test("Double Deep supplies only the remaining loose quantity after all rack stock is used", () => {
  const deep = stock("SKU-A", "NP-28-1D", "NP", 10);
  deep.location.isDeep = true;
  deep.location.isDoubleDeep = true;
  deep.skuUnitQty = 65;
  const front = stock("SKU-A", "NO-01-01", "NO", 70);
  front.skuUnitQty = 65;

  const result = solveExactPicking({
    mainPairIndex: 3,
    stockGroups: [deep, front],
    demand: [demand("SKU-A", 75)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 75);
  assert.equal(result.allocations.find((allocation) => allocation.locationNo === "NO-01-01")?.qty, 70);
  assert.equal(result.allocations.find((allocation) => allocation.locationNo === "NP-28-1D")?.qty, 5);
});

test("Double Deep is not used while unselected rack stock remains", () => {
  const deep = stock("SKU-A", "NP-28-1D", "NP", 10);
  deep.location.isDeep = true;
  deep.location.isDoubleDeep = true;
  deep.skuUnitQty = 65;
  const front = stock("SKU-A", "NO-01-01", "NO", 70);
  front.skuUnitQty = 65;
  const otherFront = stock("SKU-A", "NQ-01-01", "NQ", 5);
  otherFront.skuUnitQty = 65;

  const result = solveExactPicking({
    mainPairIndex: 3,
    stockGroups: [deep, front, otherFront],
    demand: [demand("SKU-A", 75)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 75);
  assert.equal(result.allocations.some((allocation) => allocation.locationNo === "NP-28-1D"), false);
});

test("Double Deep loose picking waits until rack stock in farther tiers is consumed", () => {
  const deep = stock("SKU-A", "NP-28-1D", "NP", 10);
  deep.location.isDeep = true;
  deep.location.isDoubleDeep = true;
  deep.skuUnitQty = 65;
  const fartherFront = stock("SKU-A", "NS-01-01", "NS", 2);

  const result = solveExactPicking({
    mainPairIndex: 3,
    stockGroups: [deep, fartherFront],
    demand: [demand("SKU-A", 3)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 3);
  assert.deepEqual(
    result.allocations.map((allocation) => [allocation.locationNo, allocation.qty]),
    [["NS-01-01", 2], ["NP-28-1D", 1]],
  );
});

test("Deep loose remainder is allowed when no front stock exists in nearby zone pairs", () => {
  const deep = stock("SKU-A", "NL-01-01D", "NL", 64);
  deep.location.isDeep = true;
  deep.skuUnitQty = 32;

  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [deep],
    demand: [demand("SKU-A", 40)],
  });
  assert.equal(result.allocatedQty, 40);
  assert.equal(result.allocations[0].qty, 40);
});

test("Double Deep empties paired front and deep slots together before picking another front rack", () => {
  const front = stock("SKU-A", "NP-05-1", "NP", 32);
  front.location.isDoubleDeep = true;
  front.skuUnitQty = 32;

  const deep = stock("SKU-A", "NP-05-1D", "NP", 32);
  deep.location.isDoubleDeep = true;
  deep.location.isDeep = true;
  deep.skuUnitQty = 32;

  const otherFront = stock("SKU-A", "NO-01-1", "NO", 32);
  otherFront.skuUnitQty = 32;

  const result = solveExactPicking({
    mainPairIndex: 3,
    stockGroups: [otherFront, front, deep],
    demand: [demand("SKU-A", 64)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 64);
  assert.deepEqual(
    result.selectedLocations.sort(),
    ["NP-05-1", "NP-05-1D"],
  );
  assert.equal(
    result.allocations.some((allocation) => allocation.locationNo === "NO-01-1"),
    false,
  );
});

test("Double Deep paired full pallet is taken right after its loose front slot is opened", () => {
  const front = stock("SKU-A", "NP-05-1", "NP", 10);
  front.location.isDoubleDeep = true;
  front.skuUnitQty = 32;

  const deep = stock("SKU-A", "NP-05-1D", "NP", 32);
  deep.location.isDoubleDeep = true;
  deep.location.isDeep = true;
  deep.skuUnitQty = 32;

  const result = solveExactPicking({
    mainPairIndex: 3,
    stockGroups: [front, deep],
    demand: [demand("SKU-A", 42)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 42);
  assert.equal(result.allocations.find((a) => a.locationNo === "NP-05-1")?.qty, 10);
  assert.equal(result.allocations.find((a) => a.locationNo === "NP-05-1D")?.qty, 32);
});

test("Double Deep paired deep slot only takes full pallets while other front loose stock remains", () => {
  const front = stock("SKU-A", "NP-05-1", "NP", 32);
  front.location.isDoubleDeep = true;
  front.skuUnitQty = 32;

  const deep = stock("SKU-A", "NP-05-1D", "NP", 40);
  deep.location.isDoubleDeep = true;
  deep.location.isDeep = true;
  deep.skuUnitQty = 32;

  const nearbyLooseFront = stock("SKU-A", "NO-01-1", "NO", 8);
  nearbyLooseFront.skuUnitQty = 32;

  const result = solveExactPicking({
    mainPairIndex: 3,
    stockGroups: [front, deep, nearbyLooseFront],
    demand: [demand("SKU-A", 72)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 72);
  assert.equal(result.allocations.find((a) => a.locationNo === "NP-05-1")?.qty, 32);
  assert.equal(result.allocations.find((a) => a.locationNo === "NP-05-1D")?.qty, 32);
  assert.equal(result.allocations.find((a) => a.locationNo === "NO-01-1")?.qty, 8);
});

test("DN is included in the ninth main cluster", () => {
  const result = solveExactPicking({
    mainPairIndex: 9,
    stockGroups: [stock("SKU-A", "DN-01-01", "DN", 5)],
    demand: [demand("SKU-A", 5)],
  });

  assert.equal(result.isComplete, true);
  assert.ok(result.clusterZones.includes("DN"));
});

test("a SKU with insufficient main-cluster stock expands independently of other SKUs", () => {
  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [
      stock("SKU-A", "NK-01-01", "NK", 5),
      stock("SKU-B", "NL-01-01", "NL", 5),
      stock("SKU-C", "NM-01-01", "NM", 5),
      stock("SKU-D", "NO-01-01", "NO", 5),
    ],
    demand: [
      demand("SKU-A", 5),
      demand("SKU-B", 5),
      demand("SKU-C", 5),
      demand("SKU-D", 5),
    ],
  });

  assert.equal(result.allocatedQty, 20);
  assert.equal(result.isComplete, true);
  assert.equal(result.demandGaps.find((gap) => gap.productNo === "SKU-D")?.shortageQty, 0);
  assert.equal(result.selectedLocations.includes("NO-01-01"), true);
});

test("main cluster stock prevents unnecessary use of farther locations", () => {
  const result = solveExactPicking({
    mainPairIndex: 5,
    stockGroups: [
      stock("SKU-A", "NS-01-01", "NS", 10),
      stock("SKU-A", "NO-02-01", "NO", 10),
    ],
    demand: [demand("SKU-A", 10)],
  });

  assert.deepEqual(result.selectedLocations, ["NS-01-01"]);
});

test("source quantities are not duplicated across multiple shipments", () => {
  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [{
      ...stock("SKU-A", "NK-01-01", "NK", 10),
      sources: [
        { invenNo: "INV-1", availableQty: 6 },
        { invenNo: "INV-2", availableQty: 4 },
      ],
    }],
    demand: [{
      productNo: "SKU-A",
      totalQty: 10,
      byShipment: [
        { contactOrderNo: "CO-1", productNo: "SKU-A", qty: 4 },
        { contactOrderNo: "CO-2", productNo: "SKU-A", qty: 6 },
      ],
    }],
  });

  assert.equal(result.allocatedQty, 10);
  assert.equal(
    result.allocations.reduce(
      (sum, allocation) => sum + allocation.sources.reduce((sourceSum, source) => sourceSum + source.availableQty, 0),
      0,
    ),
    10,
  );
});

test("exact solver excludes locations that only contain unrequested SKUs", () => {
  const stockGroups: EligibleStockGroup[] = [];

  for (let index = 1; index <= 3000; index += 1) {
    stockGroups.push(
      stock(
        "SKU-OTHER",
        `NK-OTHER-${String(index).padStart(4, "0")}`,
        "NK",
        1,
        1,
        index,
      ),
    );
  }

  const requiredDemand = Array.from({ length: 8 }, (_, index) => {
    const productNo = `SKU-REQ-${index + 1}`;
    stockGroups.push(
      stock(productNo, `NK-REQ-${index + 1}`, "NK", 5, 1, index + 1),
    );
    return demand(productNo, 5);
  });

  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups,
    demand: requiredDemand,
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.locationCount, 8);
  assert.equal(result.selectedLocations.some((location) => location.includes("OTHER")), false);
});

test("single-SKU solver finds the minimum location count without combinatorial branching", () => {
  const stockGroups: EligibleStockGroup[] = Array.from({ length: 50 }, (_, index) =>
    stock(
      "SKU-A",
      `NM-${String(index + 1).padStart(2, "0")}-01`,
      "NM",
      index < 30 ? 30 : 10,
      1,
      index + 1,
    ),
  );

  const result = solveExactPicking({
    mainPairIndex: 2,
    stockGroups,
    demand: [demand("SKU-A", 724)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 724);
  assert.equal(result.locationCount, 25);
  const tierProfile = result && solveGlobalExactPicking({
    stockGroups,
    demand: [demand("SKU-A", 724)],
  }).profiling.pairProfiles.find((pair) => pair.mainPairIndex === 2)?.tiers[0];
  assert.ok(tierProfile);
  assert.ok(tierProfile.visitedNodes < 2000);
});

test("single-SKU optimization preserves minimum-level and minimum-position tie-breaks", () => {
  const result = solveExactPicking({
    mainPairIndex: 2,
    stockGroups: [
      stock("SKU-A", "NM-01-01", "NM", 6, 2, 1),
      stock("SKU-A", "NM-02-01", "NM", 4, 1, 5),
      stock("SKU-A", "NM-03-01", "NM", 6, 1, 10),
    ],
    demand: [demand("SKU-A", 10)],
  });

  assert.equal(result.locationCount, 2);
  assert.deepEqual(result.selectedLocations, ["NM-03-01", "NM-01-01"]);
});

test("multi-SKU lower bound uses cumulative best stock quantities", () => {
  const stockGroups = [
    stock("SKU-A", "NK-01-01", "NK", 10, 1, 1),
    stock("SKU-B", "NK-01-01", "NK", 1, 1, 1),
    stock("SKU-A", "NK-02-01", "NK", 1, 1, 2),
    stock("SKU-A", "NK-03-01", "NK", 1, 1, 3),
  ];

  const result = solveGlobalExactPicking({
    stockGroups,
    demand: [demand("SKU-A", 12), demand("SKU-B", 1)],
  });

  assert.equal(result.recommendation.isComplete, true);
  assert.equal(result.recommendation.locationCount, 3);
  assert.deepEqual(
    result.recommendation.selectedLocations,
    ["NK-01-01", "NK-02-01", "NK-03-01"],
  );

  const pairOneTier = result.profiling.pairProfiles
    .find((pair) => pair.mainPairIndex === 1)
    ?.tiers.find((tier) => tier.tier === 0);
  assert.ok(pairOneTier);
  assert.equal(pairOneTier.visitedNodes, 1);
  assert.ok(pairOneTier.tieBreakPruned > 0);
});

test("global solver evaluates all nine main clusters", () => {
  const result = solveGlobalExactPicking({
    stockGroups: [stock("SKU-A", "NK-01-01", "NK", 5)],
    demand: [demand("SKU-A", 5)],
  });

  assert.equal(result.alternatives.length, 9);
  assert.equal(result.recommendation.mainPairIndex, 1);
  assert.equal(result.recommendation.isComplete, true);
  assert.equal(result.profiling.pairProfiles.length, 9);
  assert.ok(result.profiling.totalMs >= 0);
  assert.ok(result.profiling.pairProfiles.every((pair) =>
    pair.tiers.every((tier) =>
      tier.visitedNodes >= 0 &&
      tier.maxDepth >= 0 &&
      tier.feasibleSolutions >= 0 &&
      tier.candidateLocationsPerSku.every((count) => count >= 0),
    ),
  ));
});

test("DN is available in the cluster centered at pair eight", () => {
  const result = solveExactPicking({
    mainPairIndex: 8,
    stockGroups: [stock("SKU-A", "DN-01-01", "DN", 5)],
    demand: [demand("SKU-A", 5)],
  });

  assert.ok(result.clusterZones.includes("DN"));
  assert.equal(result.isComplete, true);
});


test("branch-and-bound keeps the exact minimum with many candidate locations", () => {
  const stockGroups: EligibleStockGroup[] = [
    stock("SKU-A", "NK-01-01", "NK", 10, 1, 1),
    stock("SKU-B", "NK-02-01", "NK", 10, 1, 2),
  ];

  for (let index = 3; index <= 52; index += 1) {
    stockGroups.push(
      stock(
        index % 2 === 0 ? "SKU-A" : "SKU-B",
        `NK-${String(index).padStart(2, "0")}-01`,
        "NK",
        1,
        1,
        index,
      ),
    );
  }

  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups,
    demand: [demand("SKU-A", 10), demand("SKU-B", 10)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.locationCount, 2);
  assert.deepEqual(result.selectedLocations, ["NK-01-01", "NK-02-01"]);
});

function stagingStock(
  productNo: string,
  area: "A" | "B" | "C",
  position: string,
  qty: number,
  skuUnitQty = 10,
): EligibleStockGroup {
  const locationNo = `STG-${area}-${position}`;
  return {
    productNo,
    productName: productNo,
    locationNo,
    location: {
      raw: locationNo,
      locationType: "staging",
      zone: "STG",
      rackingPosition: null,
      level: null,
      stagingArea: area,
      stagingPosition: position,
      isDoubleDeep: false,
      isDeep: false,
    },
    availableQty: qty,
    skuUnitQty,
    sources: [{ invenNo: `INV-${locationNo}`, availableQty: qty }],
  };
}

test("global solver prioritizes Staging A as closest to Staging Outbound", () => {
  const result = solveGlobalExactPicking({
    stockGroups: [
      stagingStock("SKU-A", "A", "001", 10),
      stock("SKU-A", "NK-01-01", "NK", 10, 1, 1),
      stock("SKU-A", "NS-01-01", "NS", 10, 1, 1),
    ],
    demand: [demand("SKU-A", 10)],
  });

  assert.equal(result.recommendation.mainPairIndex, 1);
  assert.equal(result.recommendation.isComplete, true);
  assert.deepEqual(result.recommendation.selectedLocations, ["STG-A-001"]);
});

test("Staging B aligns with NQ-NR (pair 4) and Staging C aligns with LN-KN (pair 6)", () => {
  const resultB = solveGlobalExactPicking({
    stockGroups: [
      stagingStock("SKU-A", "B", "001", 10),
      stagingStock("SKU-A", "C", "001", 10),
    ],
    demand: [demand("SKU-A", 10)],
  });

  assert.equal(resultB.recommendation.isComplete, true);
  assert.deepEqual(resultB.recommendation.selectedLocations, ["STG-B-001"]);
  // Staging B berada di cluster pair 3, 4, 5; jarak terdekat ke outbound ada di pair 3.
  assert.equal(resultB.recommendation.mainPairIndex, 3);

  const resultC = solveGlobalExactPicking({
    stockGroups: [stagingStock("SKU-A", "C", "002", 10)],
    demand: [demand("SKU-A", 10)],
  });

  assert.equal(resultC.recommendation.isComplete, true);
  assert.deepEqual(resultC.recommendation.selectedLocations, ["STG-C-002"]);
  // Staging C (pair 6) tercakup di cluster pair 5, 6, 7; pair 5 terdekat ke outbound.
  assert.equal(resultC.recommendation.mainPairIndex, 5);
});




test("Staging only contributes complete pallets before rack stock", () => {
  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [
      stagingStock("SKU-A", "A", "001", 30, 16),
      stock("SKU-A", "NK-01-01", "NK", 4),
    ],
    demand: [demand("SKU-A", 20)],
  });

  assert.equal(result.allocatedQty, 20);
  assert.equal(result.allocations.find((item) => item.locationNo === "STG-A-001")?.qty, 16);
  assert.equal(result.allocations.find((item) => item.locationNo === "NK-01-01")?.qty, 4);
});

test("loose Staging remainder is allowed only after all relevant rack stock is consumed", () => {
  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [
      stagingStock("SKU-A", "A", "001", 30, 16),
      stock("SKU-A", "LN-01-01", "LN", 4),
    ],
    demand: [demand("SKU-A", 35)],
  });

  assert.equal(result.allocatedQty, 34);
  assert.equal(result.allocations.filter((item) => item.locationNo === "STG-A-001").length, 1);
  assert.equal(result.allocations.find((item) => item.locationNo === "STG-A-001")?.qty, 30);
  assert.equal(result.allocations.find((item) => item.locationNo === "LN-01-01")?.qty, 4);
  assert.equal(result.demandGaps[0].shortageQty, 1);
});

test("loose Staging remainder is blocked while any relevant rack stock remains", () => {
  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [
      stagingStock("SKU-A", "A", "001", 30, 16),
      stock("SKU-A", "LN-01-01", "LN", 20),
    ],
    demand: [demand("SKU-A", 20)],
  });

  assert.equal(result.allocatedQty, 20);
  assert.equal(result.allocations.find((item) => item.locationNo === "STG-A-001")?.qty, 16);
  assert.equal(result.allocations.find((item) => item.locationNo === "LN-01-01")?.qty, 4);
});

test("single-SKU tie-break search respects its budget and keeps a complete result", () => {
  const stockGroups: EligibleStockGroup[] = Array.from({ length: 3000 }, (_, index) =>
    stock(
      "SKU-A",
      `NK-${String(index + 1).padStart(4, "0")}-01`,
      "NK",
      1,
      1,
      index + 1,
    ),
  );

  const profiles: ExactPickingPairProfile[] = [];
  const result = solveExactPicking(
    {
      mainPairIndex: 1,
      stockGroups,
      demand: [demand("SKU-A", 1500)],
    },
    undefined,
    (nextProfile) => {
      profiles.push(nextProfile);
    },
  );

  const profile = profiles[0];
  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 1500);
  assert.equal(result.locationCount, 1500);
  assert.ok(profile);
  assert.equal(profile.tiers[0].searchBudgetReached, true);
  assert.ok(profile.tiers[0].visitedNodes <= 25_000);
});

test("UPP loose remainder is reassigned to the lowest available rack level", () => {
  const levelFour = { ...stock("SKU-A", "NO-29-4", "NO", 30, 4, 29), skuUnitQty: 30 };
  const levelTwo = { ...stock("SKU-A", "NO-30-2", "NO", 30, 2, 30), skuUnitQty: 30 };
  const levelOne = { ...stock("SKU-A", "NO-31-1", "NO", 4, 1, 31), skuUnitQty: 30 };

  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [levelFour, levelTwo, levelOne],
    demand: [demand("SKU-A", 64)],
  });

  assert.equal(result.allocatedQty, 64);
  assert.equal(result.isComplete, true);
  assert.deepEqual(
    result.allocations.map((allocation) => [allocation.locationNo, allocation.qty]),
    [["NO-30-2", 30], ["NO-29-4", 30], ["NO-31-1", 4]],
  );
  assert.equal(
    result.allocations.reduce(
      (sum, allocation) => sum + allocation.sources.reduce((sourceSum, source) => sourceSum + source.availableQty, 0),
      0,
    ),
    64,
  );
});

test("global ranking prioritizes full shipment fulfillment over Final Score (349-carton regression)", () => {
  const candidates = [
    { mainPairIndex: 2, isComplete: false, allocatedQty: 341, finalScore: 0.9021, locationCount: 62, lowestLevel: 1, lowestRackingPosition: 1 },
    { mainPairIndex: 5, isComplete: true, allocatedQty: 349, finalScore: 0.7839, locationCount: 56, lowestLevel: 1, lowestRackingPosition: 1 },
    { mainPairIndex: 4, isComplete: true, allocatedQty: 349, finalScore: 0.7790, locationCount: 62, lowestLevel: 1, lowestRackingPosition: 1 },
    { mainPairIndex: 6, isComplete: true, allocatedQty: 349, finalScore: 0.7530, locationCount: 56, lowestLevel: 1, lowestRackingPosition: 1 },
    { mainPairIndex: 7, isComplete: true, allocatedQty: 349, finalScore: 0.7509, locationCount: 54, lowestLevel: 1, lowestRackingPosition: 1 },
  ];

  const sorted = [...candidates].sort(compareGlobalPickingAlternatives);
  assert.deepEqual(
    sorted.map((item) => item.mainPairIndex),
    [5, 4, 6, 7, 2],
  );
});

test("global ranking prioritizes higher allocatedQty when all alternatives are incomplete and keeps tie-breakers", () => {
  const incomplete = [
    { mainPairIndex: 1, isComplete: false, allocatedQty: 340, finalScore: 0.95, locationCount: 10, lowestLevel: 1, lowestRackingPosition: 1 },
    { mainPairIndex: 3, isComplete: false, allocatedQty: 345, finalScore: 0.70, locationCount: 15, lowestLevel: 2, lowestRackingPosition: 3 },
  ];
  assert.equal([...incomplete].sort(compareGlobalPickingAlternatives)[0].mainPairIndex, 3);

  const tied = [
    { mainPairIndex: 1, isComplete: true, allocatedQty: 100, finalScore: 0.80, locationCount: 5, lowestLevel: 2, lowestRackingPosition: 1 },
    { mainPairIndex: 2, isComplete: true, allocatedQty: 100, finalScore: 0.80, locationCount: 5, lowestLevel: 1, lowestRackingPosition: 9 },
    { mainPairIndex: 3, isComplete: true, allocatedQty: 100, finalScore: 0.80, locationCount: 4, lowestLevel: 3, lowestRackingPosition: 9 },
  ];
  assert.deepEqual(
    [...tied].sort(compareGlobalPickingAlternatives).map((item) => item.mainPairIndex),
    [3, 2, 1],
  );
});

test("global solver exposes allocatedQty and totalDemandQty on alternatives", () => {
  const result = solveGlobalExactPicking({
    stockGroups: [stock("SKU-A", "NK-01-01", "NK", 10, 1, 1)],
    demand: [
      {
        productNo: "SKU-A",
        totalQty: 10,
        byShipment: [
          { contactOrderNo: "CO-1", productNo: "SKU-A", qty: 4 },
          { contactOrderNo: "CO-2", productNo: "SKU-A", qty: 6 },
        ],
      },
    ],
  });

  assert.equal(result.alternatives.length, 9);
  for (const alternative of result.alternatives) {
    assert.equal(alternative.allocatedQty, 10);
    assert.equal(alternative.totalDemandQty, 10);
    assert.equal(alternative.isComplete, true);
  }
  assert.deepEqual(
    result.recommendation.allocations.map((allocation) => [allocation.contactOrderNo, allocation.qty]),
    [["CO-1", 4], ["CO-2", 6]],
  );
});

test("decomposePickingSubproblems splits disjoint SKUs and keeps shared-location SKUs coupled", () => {
  const locations = [
    { id: "L1", stocks: new Map([["SKU-A", 10]]) },
    { id: "L2", stocks: new Map([["SKU-A", 5]]) },
    { id: "L3", stocks: new Map([["SKU-B", 8], ["SKU-C", 6]]) },
    { id: "L4", stocks: new Map([["SKU-C", 4]]) },
    { id: "L5", stocks: new Map([["SKU-UNUSED", 10]]) },
  ];
  const demandItems = [
    { productNo: "SKU-A", totalQty: 12 },
    { productNo: "SKU-B", totalQty: 5 },
    { productNo: "SKU-C", totalQty: 8 },
  ];

  const components = decomposePickingSubproblems(locations, demandItems);
  assert.equal(components.length, 2);
  assert.deepEqual(
    components.map((component) => component.demand.map((item) => item.productNo)),
    [["SKU-A"], ["SKU-B", "SKU-C"]],
  );
  assert.deepEqual(
    components.map((component) => component.locations.map((location) => location.id)),
    [["L1", "L2"], ["L3", "L4"]],
  );
});

test("exact solver decomposes independent components with separate search budgets and preserves optimality", () => {
  const stockGroups: EligibleStockGroup[] = [
    stock("SKU-A", "NK-01-01", "NK", 10, 1, 1),
    stock("SKU-A", "NK-02-01", "NK", 6, 1, 2),
    stock("SKU-A", "NK-03-01", "NK", 6, 2, 3),
    stock("SKU-B", "NL-01-01", "NL", 12, 1, 1),
    stock("SKU-B", "NL-02-01", "NL", 5, 2, 2),
    stock("SKU-C", "NM-01-01", "NM", 15, 1, 1),
    stock("SKU-D", "NK-04-01", "NK", 4, 1, 4),
  ];

  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups,
    demand: [
      demand("SKU-A", 10),
      demand("SKU-B", 12),
      demand("SKU-C", 15),
      demand("SKU-D", 4),
    ],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 41);
  assert.equal(result.locationCount, 4);
  assert.deepEqual(
    [...result.selectedLocations].sort(),
    ["NK-01-01", "NK-04-01", "NL-01-01", "NM-01-01"],
  );
});

test("independent components each receive their own search budget and aggregate profiling", () => {
  const heavyA: EligibleStockGroup[] = Array.from({ length: 3000 }, (_, index) =>
    stock("SKU-A", `NK-${String(index + 1).padStart(4, "0")}-01`, "NK", 1, 1, index + 1),
  );
  const heavyB: EligibleStockGroup[] = Array.from({ length: 3000 }, (_, index) =>
    stock("SKU-B", `NL-${String(index + 1).padStart(4, "0")}-01`, "NL", 1, 1, index + 1),
  );

  const profiles: ExactPickingPairProfile[] = [];
  const result = solveExactPicking(
    {
      mainPairIndex: 1,
      stockGroups: [...heavyA, ...heavyB],
      demand: [demand("SKU-A", 1500), demand("SKU-B", 1500)],
    },
    undefined,
    (nextProfile) => profiles.push(nextProfile),
  );

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 3000);
  assert.equal(result.locationCount, 3000);
  assert.ok(profiles[0]);
  assert.equal(profiles[0].tiers[0].searchBudgetReached, true);
  assert.ok(profiles[0].tiers[0].visitedNodes > 0);
  assert.ok(profiles[0].tiers[0].visitedNodes <= 50_000);
});

test("rule 2 & 3: pure loose demand below UPP is fulfilled from Level 1 rack without false shortage", () => {
  const rackLevelOne = { ...stock("SKU-A", "NK-01-1", "NK", 10, 1, 1), skuUnitQty: 10 };

  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [rackLevelOne],
    demand: [demand("SKU-A", 5)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 5);
  assert.equal(result.demandGaps[0].shortageQty, 0);
  assert.deepEqual(
    result.allocations.map((item) => [item.locationNo, item.qty]),
    [["NK-01-1", 5]],
  );
});

test("rule 2, 3 & 4: STG full pallet plus loose remainder < UPP on rack with UPP stays complete and blocks loose STG", () => {
  const stg = stagingStock("SKU-A", "A", "001", 30, 16);
  const rackLevelOne = { ...stock("SKU-A", "NK-01-1", "NK", 20, 1, 1), skuUnitQty: 16 };

  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [stg, rackLevelOne],
    demand: [demand("SKU-A", 20)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 20);
  assert.equal(result.allocations.find((item) => item.locationNo === "STG-A-001")?.qty, 16);
  assert.equal(result.allocations.find((item) => item.locationNo === "NK-01-1")?.qty, 4);
});

test("rule 2: loose picking prefers Level 1 over Level 2 in nearby cluster and falls back to Level 2+ when Level 1 is absent", () => {
  const levelOne = { ...stock("SKU-A", "NK-05-1", "NK", 6, 1, 5), skuUnitQty: 10 };
  const levelTwoLarger = { ...stock("SKU-A", "NK-01-2", "NK", 10, 2, 1), skuUnitQty: 10 };

  const prefersLevelOne = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [levelTwoLarger, levelOne],
    demand: [demand("SKU-A", 5)],
  });

  assert.equal(prefersLevelOne.isComplete, true);
  assert.deepEqual(
    prefersLevelOne.allocations.map((item) => [item.locationNo, item.qty]),
    [["NK-05-1", 5]],
  );

  const levelTwoOnly = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [
      { ...stock("SKU-A", "NK-01-2", "NK", 10, 2, 1), skuUnitQty: 10 },
      { ...stock("SKU-A", "NO-01-1", "NO", 10, 1, 1), skuUnitQty: 10 },
    ],
    demand: [demand("SKU-A", 5)],
  });

  assert.equal(levelTwoOnly.isComplete, true);
  assert.deepEqual(
    levelTwoOnly.allocations.map((item) => [item.locationNo, item.qty]),
    [["NK-01-2", 5]],
  );
});

test("rule 1: full-pallet picks consolidate across levels 1-5 within the same rack column", () => {
  const sameRackResult = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [
      { ...stock("SKU-A", "NK-05-1", "NK", 10, 1, 5), skuUnitQty: 10 },
      { ...stock("SKU-B", "NK-05-3", "NK", 10, 3, 5), skuUnitQty: 10 },
      { ...stock("SKU-B", "NL-02-1", "NL", 10, 1, 2), skuUnitQty: 10 },
    ],
    demand: [demand("SKU-A", 10), demand("SKU-B", 10)],
  });

  assert.equal(sameRackResult.isComplete, true);
  assert.equal(sameRackResult.locationCount, 2);
  assert.deepEqual(
    [...sameRackResult.selectedLocations].sort(),
    ["NK-05-1", "NK-05-3"],
  );

  const singleSkuSameRack = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [
      { ...stock("SKU-A", "NK-05-1", "NK", 10, 1, 5), skuUnitQty: 10 },
      { ...stock("SKU-A", "NK-05-5", "NK", 10, 5, 5), skuUnitQty: 10 },
      { ...stock("SKU-A", "NL-02-1", "NL", 10, 1, 2), skuUnitQty: 10 },
      { ...stock("SKU-A", "NL-03-1", "NL", 10, 1, 3), skuUnitQty: 10 },
    ],
    demand: [demand("SKU-A", 20)],
  });

  assert.equal(singleSkuSameRack.isComplete, true);
  assert.equal(singleSkuSameRack.locationCount, 2);
  assert.deepEqual(
    [...singleSkuSameRack.selectedLocations].sort(),
    ["NK-05-1", "NK-05-5"],
  );
});

test("rule 4: staging loose picking is allowed when no rack stock exists even for full-pallet staging qty, and reports shortage when exhausted", () => {
  const stgFullOnly = stagingStock("SKU-A", "A", "001", 10, 10);

  const fulfilled = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [stgFullOnly],
    demand: [demand("SKU-A", 5)],
  });

  assert.equal(fulfilled.isComplete, true);
  assert.equal(fulfilled.allocatedQty, 5);
  assert.deepEqual(
    fulfilled.allocations.map((item) => [item.locationNo, item.qty]),
    [["STG-A-001", 5]],
  );

  const shortage = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [stgFullOnly],
    demand: [demand("SKU-A", 14)],
  });

  assert.equal(shortage.isComplete, false);
  assert.equal(shortage.allocatedQty, 10);
  assert.deepEqual(shortage.demandGaps, [{
    productNo: "SKU-A",
    requiredQty: 14,
    allocatedQty: 10,
    shortageQty: 4,
  }]);
});

test("rule 3 & 4: multi-pass rack full+loose does not double-count stock or prematurely unlock staging loose", () => {
  const stg = stagingStock("SKU-A", "A", "001", 25, 10);
  const rackPrimary = { ...stock("SKU-A", "NK-01-1", "NK", 16, 1, 1), skuUnitQty: 10 };
  const rackFar = { ...stock("SKU-A", "NO-01-1", "NO", 10, 1, 1), skuUnitQty: 10 };

  // Total rack stock = 26, staging full = 20, remaining demand = 9 -> satisfied by NK-01-1 (9),
  // leaving rack stock unconsumed -> staging loose (5) MUST remain blocked.
  const result = solveExactPicking({
    mainPairIndex: 1,
    stockGroups: [stg, rackPrimary, rackFar],
    demand: [demand("SKU-A", 29)],
  });

  assert.equal(result.isComplete, true);
  assert.equal(result.allocatedQty, 29);
  assert.equal(result.allocations.find((item) => item.locationNo === "STG-A-001")?.qty, 20);
  assert.equal(result.allocations.find((item) => item.locationNo === "NK-01-1")?.qty, 9);
  assert.equal(result.demandGaps[0].shortageQty, 0);
});

test("rule 3 & 4: global solver searches across all racks and staging before reporting shortage", () => {
  const result = solveGlobalExactPicking({
    stockGroups: [
      stagingStock("SKU-A", "A", "001", 10, 10),
      { ...stock("SKU-A", "NK-01-2", "NK", 10, 2, 1), skuUnitQty: 10 },
      { ...stock("SKU-A", "DN-05-1", "DN", 4, 1, 5), skuUnitQty: 10 },
    ],
    demand: [demand("SKU-A", 24)],
  });

  assert.equal(result.recommendation.isComplete, true);
  assert.equal(result.recommendation.allocatedQty, 24);
  assert.equal(result.recommendation.demandGaps[0].shortageQty, 0);
});
