import type { ClusterScore, EligibleStockGroup, PickingAllocation, SkuDemandGap } from "@/types";
import type { AggregatedSkuDemand } from "@/modules/shipment/shipment-planner";
import {
  calculateClusterScore,
  compareAllocationTieBreak,
  getPairIndex,
  getZoneCluster,
  shouldExpandZoneSearch,
} from "./optimization-rules";

export interface ExactPickingInput {
  mainPairIndex: number;
  stockGroups: EligibleStockGroup[];
  demand: AggregatedSkuDemand[];
}

export interface ExactPickingResult {
  mainPairIndex: number;
  clusterZones: string[];
  allocations: PickingAllocation[];
  demandGaps: SkuDemandGap[];
  selectedLocations: string[];
  locationCount: number;
  totalDemandQty: number;
  allocatedQty: number;
  isComplete: boolean;
}

interface LocationCandidate {
  locationNo: string;
  tier: number;
  level: number;
  rackingPosition: number;
  stocks: Map<string, number>;
  groups: EligibleStockGroup[];
}

interface DemandItem {
  productNo: string;
  totalQty: number;
  byShipment: AggregatedSkuDemand["byShipment"];
}

interface CandidateEvaluation {
  locations: LocationCandidate[];
  allocatedByProduct: Map<string, number>;
  allocatedQty: number;
  locationCount: number;
  lowestLevel: number;
  lowestRackingPosition: number;
}

function getLocationTier(zone: string, mainPairIndex: number): number | null {
  const pairIndex = getPairIndex(zone);
  if (pairIndex === null) return null;
  const firstClusterPair = Math.max(1, mainPairIndex - 1);
  const lastClusterPair = Math.min(9, mainPairIndex + 1);
  if (pairIndex >= firstClusterPair && pairIndex <= lastClusterPair) return 0;
  return pairIndex < firstClusterPair
    ? firstClusterPair - pairIndex
    : pairIndex - lastClusterPair;
}

function buildLocationCandidates(
  stockGroups: EligibleStockGroup[],
  mainPairIndex: number,
): LocationCandidate[] {
  const byLocation = new Map<string, LocationCandidate>();

  for (const group of stockGroups) {
    if (
      group.location.locationType !== "rack" ||
      !Number.isFinite(group.availableQty) ||
      group.availableQty <= 0
    ) continue;

    const tier = getLocationTier(group.location.zone, mainPairIndex);
    if (tier === null) continue;

    let candidate = byLocation.get(group.locationNo);
    if (!candidate) {
      candidate = {
        locationNo: group.locationNo,
        tier,
        level: group.location.level ?? Number.MAX_SAFE_INTEGER,
        rackingPosition: group.location.rackingPosition ?? Number.MAX_SAFE_INTEGER,
        stocks: new Map(),
        groups: [],
      };
      byLocation.set(group.locationNo, candidate);
    }

    candidate.stocks.set(
      group.productNo,
      (candidate.stocks.get(group.productNo) ?? 0) + group.availableQty,
    );
    candidate.groups.push(group);
  }

  return [...byLocation.values()].sort((a, b) =>
    a.tier - b.tier ||
    a.level - b.level ||
    a.rackingPosition - b.rackingPosition ||
    a.locationNo.localeCompare(b.locationNo),
  );
}

function evaluateLocations(
  locations: LocationCandidate[],
  demand: DemandItem[],
): CandidateEvaluation {
  const availableByProduct = new Map<string, number>();
  for (const location of locations) {
    for (const [productNo, qty] of location.stocks) {
      availableByProduct.set(productNo, (availableByProduct.get(productNo) ?? 0) + qty);
    }
  }

  const allocatedByProduct = new Map<string, number>();
  let allocatedQty = 0;
  for (const item of demand) {
    const allocated = Math.min(item.totalQty, availableByProduct.get(item.productNo) ?? 0);
    allocatedByProduct.set(item.productNo, allocated);
    allocatedQty += allocated;
  }

  return {
    locations,
    allocatedByProduct,
    allocatedQty,
    locationCount: locations.length,
    lowestLevel: locations.reduce((min, item) => Math.min(min, item.level), Number.MAX_SAFE_INTEGER),
    lowestRackingPosition: locations.reduce(
      (min, item) => Math.min(min, item.rackingPosition),
      Number.MAX_SAFE_INTEGER,
    ),
  };
}

function compareEvaluations(
  left: CandidateEvaluation,
  right: CandidateEvaluation | null,
  totalDemandQty: number,
): number {
  if (!right) return -1;
  const leftComplete = left.allocatedQty === totalDemandQty;
  const rightComplete = right.allocatedQty === totalDemandQty;
  if (leftComplete !== rightComplete) return leftComplete ? -1 : 1;
  if (left.allocatedQty !== right.allocatedQty) return right.allocatedQty - left.allocatedQty;
  return compareAllocationTieBreak(
    {
      locationCount: left.locationCount,
      lowestLevel: left.lowestLevel,
      lowestRackingPosition: left.lowestRackingPosition,
    },
    {
      locationCount: right.locationCount,
      lowestLevel: right.lowestLevel,
      lowestRackingPosition: right.lowestRackingPosition,
    },
  );
}

function splitSourceAllocation(
  group: EligibleStockGroup,
  qty: number,
  sourceRemaining: number[],
): PickingAllocation["sources"] {
  let remaining = qty;
  const sources: PickingAllocation["sources"] = [];
  for (let index = 0; index < group.sources.length; index += 1) {
    if (remaining <= 0) break;
    const source = group.sources[index];
    const sourceQty = Math.min(remaining, sourceRemaining[index] ?? 0);
    if (sourceQty <= 0) continue;
    sources.push({ ...source, availableQty: sourceQty });
    sourceRemaining[index] -= sourceQty;
    remaining -= sourceQty;
  }
  return sources;
}

function buildResult(
  mainPairIndex: number,
  demand: DemandItem[],
  evaluation: CandidateEvaluation,
): ExactPickingResult {
  const allocations: PickingAllocation[] = [];
  const allocatedByProduct = new Map<string, number>();
  const sourceRemaining = new WeakMap<EligibleStockGroup, number[]>();

  for (const location of evaluation.locations) {
    for (const group of location.groups) {
      const remainingDemand =
        (evaluation.allocatedByProduct.get(group.productNo) ?? 0) -
        (allocatedByProduct.get(group.productNo) ?? 0);
      if (remainingDemand <= 0) continue;

      const qty = Math.min(group.availableQty, remainingDemand);
      if (qty <= 0) continue;
      allocatedByProduct.set(
        group.productNo,
        (allocatedByProduct.get(group.productNo) ?? 0) + qty,
      );

      const remainingSources =
        sourceRemaining.get(group) ?? group.sources.map((source) => source.availableQty);
      sourceRemaining.set(group, remainingSources);

      let shipmentRemaining = qty;
      const itemDemand = demand.find((item) => item.productNo === group.productNo);
      for (const shipment of itemDemand?.byShipment ?? []) {
        if (shipmentRemaining <= 0) break;
        const alreadyAllocated = allocations
          .filter((allocation) =>
            allocation.productNo === group.productNo &&
            allocation.contactOrderNo === shipment.contactOrderNo,
          )
          .reduce((sum, allocation) => sum + allocation.qty, 0);
        const shipmentNeed = Math.max(0, shipment.qty - alreadyAllocated);
        const shipmentQty = Math.min(shipmentNeed, shipmentRemaining);
        if (shipmentQty <= 0) continue;

        allocations.push({
          contactOrderNo: shipment.contactOrderNo,
          productNo: group.productNo,
          productName: group.productName,
          locationNo: group.locationNo,
          location: group.location,
          qty: shipmentQty,
          sources: splitSourceAllocation(group, shipmentQty, remainingSources),
        });
        shipmentRemaining -= shipmentQty;
      }
    }
  }

  const demandGaps = demand.map((item) => {
    const allocated = allocations
      .filter((allocation) => allocation.productNo === item.productNo)
      .reduce((sum, allocation) => sum + allocation.qty, 0);
    return {
      productNo: item.productNo,
      requiredQty: item.totalQty,
      allocatedQty: allocated,
      shortageQty: Math.max(0, item.totalQty - allocated),
    };
  });

  const selectedLocations = [...new Set(allocations.map((item) => item.locationNo))];
  const clusterZones = getZoneCluster(mainPairIndex);
  if (mainPairIndex >= 8) clusterZones.push("DN");

  return {
    mainPairIndex,
    clusterZones,
    allocations,
    demandGaps,
    selectedLocations,
    locationCount: selectedLocations.length,
    totalDemandQty: demand.reduce((sum, item) => sum + item.totalQty, 0),
    allocatedQty: allocations.reduce((sum, item) => sum + item.qty, 0),
    isComplete: demand.length > 0 && demandGaps.every((gap) => gap.shortageQty === 0),
  };
}

/**
 * Exhaustively evaluates location subsets for one main cluster.
 * All locations in an equal-distance tier are eligible together; selected
 * locations are consumed from the main cluster outward.
 */
function findMinimumCoveringLocations(
  locations: LocationCandidate[],
  demand: DemandItem[],
): LocationCandidate[] {
  if (locations.length === 0 || demand.length === 0) return [];

  const totalDemandQty = demand.reduce((sum, item) => sum + item.totalQty, 0);
  const suffixStock: Map<string, number>[] = Array.from(
    { length: locations.length + 1 },
    () => new Map<string, number>(),
  );
  const suffixMaximumStock: Map<string, number>[] = Array.from(
    { length: locations.length + 1 },
    () => new Map<string, number>(),
  );

  for (let index = locations.length - 1; index >= 0; index -= 1) {
    const nextStock = suffixStock[index + 1];
    const nextMaximum = suffixMaximumStock[index + 1];
    const currentStock = new Map(nextStock);
    const currentMaximum = new Map(nextMaximum);

    for (const [productNo, qty] of locations[index].stocks) {
      currentStock.set(productNo, (currentStock.get(productNo) ?? 0) + qty);
      currentMaximum.set(
        productNo,
        Math.max(currentMaximum.get(productNo) ?? 0, qty),
      );
    }

    suffixStock[index] = currentStock;
    suffixMaximumStock[index] = currentMaximum;
  }

  const selected: LocationCandidate[] = [];
  const selectedStock = new Map<string, number>();

  // Seed branch-and-bound with a feasible greedy solution to tighten the limit.
  for (const location of locations) {
    selected.push(location);
    for (const [productNo, qty] of location.stocks) {
      selectedStock.set(productNo, (selectedStock.get(productNo) ?? 0) + qty);
    }

    if (demand.every(
      (item) => (selectedStock.get(item.productNo) ?? 0) >= item.totalQty,
    )) break;
  }

  let bestEvaluation: CandidateEvaluation | null =
    demand.every((item) => (selectedStock.get(item.productNo) ?? 0) >= item.totalQty)
      ? evaluateLocations([...selected], demand)
      : null;

  // Every tier target is capped by the tier's total stock, so all tier locations
  // together always form a feasible upper-bound candidate.
  if (!bestEvaluation) {
    bestEvaluation = evaluateLocations(locations, demand);
  }

  selected.length = 0;
  selectedStock.clear();

  const search = (index: number): void => {
    let currentAllocatedQty = 0;
    for (const item of demand) {
      currentAllocatedQty += Math.min(
        item.totalQty,
        selectedStock.get(item.productNo) ?? 0,
      );
    }

    if (currentAllocatedQty === totalDemandQty) {
      const current = evaluateLocations([...selected], demand);
      if (compareEvaluations(current, bestEvaluation, totalDemandQty) < 0) {
        bestEvaluation = current;
      }
      return;
    }

    if (index >= locations.length) return;
    if (selected.length >= (bestEvaluation?.locationCount ?? Number.MAX_SAFE_INTEGER)) {
      return;
    }

    let maximumPossibleQty = 0;
    let minimumAdditionalLocations = 0;

    for (const item of demand) {
      const selectedQty = selectedStock.get(item.productNo) ?? 0;
      const remainingQty = Math.max(0, item.totalQty - selectedQty);
      const maximumRemainingQty = suffixStock[index].get(item.productNo) ?? 0;
      maximumPossibleQty += Math.min(item.totalQty, selectedQty + maximumRemainingQty);

      if (remainingQty > 0) {
        const maximumFromOneLocation =
          suffixMaximumStock[index].get(item.productNo) ?? 0;
        if (maximumFromOneLocation <= 0) return;
        minimumAdditionalLocations = Math.max(
          minimumAdditionalLocations,
          Math.ceil(remainingQty / maximumFromOneLocation),
        );
      }
    }

    if (maximumPossibleQty < totalDemandQty) return;
    if (
      selected.length + minimumAdditionalLocations >
      (bestEvaluation?.locationCount ?? Number.MAX_SAFE_INTEGER)
    ) return;

    const location = locations[index];
    selected.push(location);
    for (const [productNo, qty] of location.stocks) {
      selectedStock.set(productNo, (selectedStock.get(productNo) ?? 0) + qty);
    }

    search(index + 1);

    selected.pop();
    for (const [productNo, qty] of location.stocks) {
      const nextQty = (selectedStock.get(productNo) ?? 0) - qty;
      if (nextQty > 0) selectedStock.set(productNo, nextQty);
      else selectedStock.delete(productNo);
    }

    search(index + 1);
  };

  search(0);
  return bestEvaluation?.locations ?? [];
}

/**
 * Exact location selection with strict tier priority:
 * a farther tier is considered only when the closer tier's total stock cannot
 * satisfy the remaining demand. Both sides at the same distance share a tier.
 */
export function solveExactPicking(input: ExactPickingInput): ExactPickingResult {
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

  const locations = buildLocationCandidates(input.stockGroups, input.mainPairIndex)
    .filter((location) => shouldExpand || location.tier === 0);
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

    selectedLocations.push(...findMinimumCoveringLocations(tierLocations, tierTargets));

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

/** Evaluates every configured main pair using exact allocation for each alternative. */
export function solveGlobalExactPicking(input: GlobalExactPickingInput): GlobalExactPickingResult {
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

  const plans = Array.from({ length: 9 }, (_, index) =>
    solveExactPicking({ ...input, mainPairIndex: index + 1 }),
  );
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
