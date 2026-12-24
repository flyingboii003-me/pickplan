import t
    // Each branch selects the next candidate for the pivot SKU and excludes
    // earlier candidates, so every feasible location set is considered once.
    const excludedInThisLevel: number[] = [];
    for (const index of pivotCandidates) {
      if (excludedFlags[index]) continue;

      const location = locations[index];
      selectedFlags[index] = 1;
      selected.push(location);
      for (const [productNo, qty] of location.stocks) {
        selectedStock.set(productNo, (selectedStock.get(productNo) ?? 0) + qty);
      }

      search();

      selected.pop();
      selectedFlags[index] = 0;
      for (const [productNo, qty] of location.stocks) {
        const nextQty = (selectedStock.get(productNo) ?? 0) - qty;
        if (nextQty > 0) selectedStock.set(productNo, nextQty);
        else selectedStock.delete(productNo);
      }

      excludedFlags[index] = 1;
      excludedInThisLevel.push(index);
    }

    for (const index of excludedInThisLevel) {
      excludedFlags[index] = 0;
    }
  };

  search();
  onProgress?.({
    visitedNodes,
    candidateLocations: locations.length,
  });
  return bestEvaluation.locations;
}

/**
 * Exact location selection with strict tier priority:
 * a farther tier is considered only when the closer tier's total stock cannot
 * satisfy the remaining demand. Both sides at the same distance share a tier.
 */
export function solveExactPicking(
  input: ExactPickingInput,
  onProgress?: (progress: ExactPickingSearchProgress) => void,
): ExactPickingResult {
  const demand: DemandItem[] = input.demand
    .map((item) => ({
      productNo: item.productNo.trim(),
      totalQty: item.totalQty,
      byShipment: item.byShipment,
    }))
    .filter((item) =>
      item.productNo.length > 0 &&
      Number.isFinite(item.totalQty) &&
      item.totalQty > 0,
    );

  const totalDemandQty = demand.reduce((sum, item) => sum + item.totalQty, 0);
  const clusterZones = new Set(getZoneCluster(input.mainPairIndex));
  if (input.mainPairIndex >= 8) clusterZones.add("DN");

  const requiredProducts = new Set(demand.map((item) => item.productNo));
  const distinctRequiredSkusWithStock = new Set(
    input.stockGroups
      .filter((group) =>
        group.location.locationType === "rack" &&
        clusterZones.has(group.location.zone) &&
        requiredProducts.has(group.productNo) &&
        Number.isFinite(group.availableQty) &&
        group.availableQty > 0
      )
      .map((group) => group.productNo),
  ).size;
  const shouldExpand = shouldExpandZoneSearch(distinctRequiredSkusWithStock);

  const locations = buildLocationCandidates(
    input.stockGroups,
    input.mainPairIndex,
    requiredProducts,
  ).filter((location) => shouldExpand || location.tier === 0);
  const selectedLocations: LocationCandidate[] = [];
  const remainingByProduct = new Map(
    demand.map((item) => [item.productNo, item.totalQty]),
  );

  const tiers = [...new Set(locations.map((location) => location.tier))].sort((a, b) => a - b);

  for (const tier of tiers) {
    const tierLocations = locations.filter((location) => location.tier === tier);
    const remainingDemand = demand
      .map((item) => ({
        ...item,
        totalQty: remainingByProduct.get(item.productNo) ?? 0,
      }))
      .filter((item) => item.totalQty > 0);
    if (remainingDemand.length === 0) break;

    const tierStock = new Map<string, number>();
    for (const location of tierLocations) {
      for (const [productNo, qty] of location.stocks) {
        tierStock.set(productNo, (tierStock.get(productNo) ?? 0) + qty);
      }
    }

    const tierTargets = remainingDemand
      .map((item) => ({
        ...item,
        totalQty: Math.min(item.totalQty, tierStock.get(item.productNo) ?? 0),
      }))
      .filter((item) => item.totalQty > 0);

    if (tierTargets.length === 0) continue;

    selectedLocations.push(
      ...findMinimumCoveringLocations(tierLocations, tierTargets, onProgress),
    );

    for (const item of tierTargets) {
      remainingByProduct.set(
        item.productNo,
        Math.max(0, (remainingByProduct.get(item.productNo) ?? 0) - item.totalQty),
      );
    }

    if ([...remainingByProduct.values()].every((qty) => qty === 0)) break;
  }

  const evaluation = evaluateLocations(selectedLocations, demand);
  const result = buildResult(input.mainPairIndex, demand, evaluation);
  return {
    ...result,
    totalDemandQty,
  };
}

export interface GlobalExactPickingInput {
  stockGroups: EligibleStockGroup[];
  demand: AggregatedSkuDemand[];
}

export interface GlobalExactPickingResult {
  recommendation: ExactPickingResult;
  score: ClusterScore;
  alternatives: Array<{
    mainPairIndex: number;
    locationCount: number;
    finalScore: number;
    isComplete: boolean;
  }>;
}

function getClusterCoverage(
  mainPairIndex: number,
  stockGroups: EligibleStockGroup[],
  demand: DemandItem[],
): {
  requiredSkuCount: number;
  skuWithEligibleStockInCluster: number;
  totalDemandQty: number;
  demandCoveredByClusterQty: number;
} {
  const clusterZones = new Set(getZoneCluster(mainPairIndex));
  if (mainPairIndex >= 8) clusterZones.add("DN");

  const stockByProduct = new Map<string, number>();
  for (const group of stockGroups) {
    if (clusterZones.has(group.location.zone)) {
      stockByProduct.set(
        group.productNo,
        (stockByProduct.get(group.productNo) ?? 0) + group.availableQty,
      );
    }
  }

  let skuWithEligibleStockInCluster = 0;
  let demandCoveredByClusterQty = 0;
  let totalDemandQty = 0;
  for (const item of demand) {
    const available = stockByProduct.get(item.productNo) ?? 0;
    if (available > 0) skuWithEligibleStockInCluster += 1;
    demandCoveredByClusterQty += Math.min(item.totalQty, available);
    totalDemandQty += item.totalQty;
  }

  return {
    requiredSkuCount: demand.length,
    skuWithEligibleStockInCluster,
    totalDemandQty,
    demandCoveredByClusterQty,
  };
}

export interface GlobalExactPickingProgress {
  mainPairIndex: number;
  completedMainPairs: number;
  totalMainPairs: number;
  phase: "starting" | "searching" | "completed";
  visitedNodes: number;
  candidateLocations: number;
}

/** Evaluates every configured main pair using exact allocation for each alternative. */
export function solveGlobalExactPicking(
  input: GlobalExactPickingInput,
  onProgress?: (progress: GlobalExactPickingProgress) => void,
): GlobalExactPickingResult {
  const demand: DemandItem[] = input.demand
    .map((item) => ({
      productNo: item.productNo.trim(),
      totalQty: item.totalQty,
      byShipment: item.byShipment,
    }))
    .filter((item) =>
      item.productNo.length > 0 &&
      Number.isFinite(item.totalQty) &&
      item.totalQty > 0,
    );

  const plans: ExactPickingResult[] = [];
  for (let index = 0; index < 9; index += 1) {
    const mainPairIndex = index + 1;
    onProgress?.({
      mainPairIndex,
      completedMainPairs: index,
      totalMainPairs: 9,
      phase: "starting",
      visitedNodes: 0,
      candidateLocations: 0,
    });

    const plan = solveExactPicking(
      { ...input, mainPairIndex },
      (progress) => onProgress?.({
        mainPairIndex,
        completedMainPairs: index,
        totalMainPairs: 9,
        phase: "searching",
        visitedNodes: progress.visitedNodes,
        candidateLocations: progress.candidateLocations,
      }),
    );
    plans.push(plan);

    onProgress?.({
      mainPairIndex,
      completedMainPairs: index + 1,
      totalMainPairs: 9,
      phase: "completed",
      visitedNodes: 0,
      candidateLocations: 0,
    });
  }
  const minimumLocations = Math.min(...plans.map((plan) => plan.locationCount));
  const scored = plans.map((plan) => ({
    plan,
    score: calculateClusterScore({
      pairIndex: plan.mainPairIndex,
      coverage: getClusterCoverage(plan.mainPairIndex, input.stockGroups, demand),
      minimumLocations,
      alternativeLocations: plan.locationCount,
    }),
  }));

  scored.sort((left, right) => {
    const scoreDifference = right.score.finalScore - left.score.finalScore;
    if (Math.abs(scoreDifference) > Number.EPSILON) return scoreDifference;

    const leftTieBreak = {
      locationCount: left.plan.locationCount,
      lowestLevel: left.plan.allocations.reduce(
        (min, item) => Math.min(min, item.location.level ?? Number.MAX_SAFE_INTEGER),
        Number.MAX_SAFE_INTEGER,
      ),
      lowestRackingPosition: left.plan.allocations.reduce(
        (min, item) => Math.min(min, item.location.rackingPosition ?? Number.MAX_SAFE_INTEGER),
        Number.MAX_SAFE_INTEGER,
      ),
    };
    const rightTieBreak = {
      locationCount: right.plan.locationCount,
      lowestLevel: right.plan.allocations.reduce(
        (min, item) => Math.min(min, item.location.level ?? Number.MAX_SAFE_INTEGER),
        Number.MAX_SAFE_INTEGER,
      ),
      lowestRackingPosition: right.plan.allocations.reduce(
        (min, item) => Math.min(min, item.location.rackingPosition ?? Number.MAX_SAFE_INTEGER),
        Number.MAX_SAFE_INTEGER,
      ),
    };
    return compareAllocationTieBreak(leftTieBreak, rightTieBreak);
  });

  const best = scored[0];
  return {
    recommendation: best.plan,
    score: best.score,
    alternatives: scored.map(({ plan, score }) => ({
      mainPairIndex: plan.mainPairIndex,
      locationCount: plan.locationCount,
      finalScore: score.finalScore,
      isComplete: plan.isComplete,
    })),
  };
}
