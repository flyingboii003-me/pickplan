import type {
  EligibleStockGroup,
  PickingAllocation,
  SkuDemandGap,
} from "@/types";
import type { AggregatedSkuDemand } from "@/modules/shipment/shipment-planner";
import {
  compareAllocationTieBreak,
  getPairIndex,
  getZoneCluster,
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
  zone: string;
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
  if (pairIndex === 9 && mainPairIndex === 9) return 0;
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
        zone: group.location.zone,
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
      availableByProduct.set(
        productNo,
        (availableByProduct.get(productNo) ?? 0) + qty,
      );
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
): PickingAllocation["sources"] {
  let remaining = qty;
  const sources: PickingAllocation["sources"] = [];
  for (const source of group.sources) {
    if (remaining <= 0) break;
    const sourceQty = Math.min(remaining, source.availableQty);
    if (sourceQty <= 0) continue;
    sources.push({ ...source, availableQty: sourceQty });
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

      let shipmentRemaining = qty;
      const remainingSources = sourceRemaining.get(group) ?? group.sources.map((source) => source.availableQty);
      sourceRemaining.set(group, remainingSources);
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
  if (mainPairIndex === 9) clusterZones.push("DN");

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
 * Exact subset search for one candidate main pair.
 * Location tiers are ordered from the main cluster outward. Equal-distance
 * tiers include both sides, so their stock can be combined in one plan.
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
  const locations = buildLocationCandidates(input.stockGroups, input.mainPairIndex);

  if (demand.length === 0 || locations.length === 0) {
    return buildResult(input.mainPairIndex, demand, {
      locations: [],
      allocatedByProduct: new Map(),
      allocatedQty: 0,
      locationCount: 0,
      lowestLevel: Number.MAX_SAFE_INTEGER,
      lowestRackingPosition: Number.MAX_SAFE_INTEGER,
    });
  }

  const suffixStock: Map<string, number>[] = Array.from(
    { length: locations.length + 1 },
    () => new Map<string, number>(),
  );
  for (let index = locations.length - 1; index >= 0; index -= 1) {
    const next = new Map(suffixStock[index + 1]);
    for (const [productNo, qty] of locations[index].stocks) {
      next.set(productNo, (next.get(productNo) ?? 0) + qty);
    }
    suffixStock[index] = next;
  }

  let best: CandidateEvaluation | null = null;
  const selected: LocationCandidate[] = [];
  const selectedStock = new Map<string, number>();

  const search = (index: number): void => {
    const current = evaluateLocations(selected, demand);
    if (current.allocatedQty === totalDemandQty) {
      if (compareEvaluations(current, best, totalDemandQty) < 0) best = current;
      return;
    }

    if (index >= locations.length) {
      if (compareEvaluations(current, best, totalDemandQty) < 0) best = current;
      return;
    }
    if (best && selected.length >= best.locationCount) return;

    for (const item of demand) {
      const possible =
        (selectedStock.get(item.productNo) ?? 0) +
        (suffixStock[index].get(item.productNo) ?? 0);
      if (possible < item.totalQty) {
        // Partial plans are still evaluated at leaves; do not prune shortage cases.
        break;
      }
    }

    const location = locations[index];
    selected.push(location);
    for (const [productNo, qty] of location.stocks) {
      selectedStock.set(productNo, (selectedStock.get(productNo) ?? 0) + qty);
    }
    search(index + 1);
    selected.pop();
    for (const [productNo, qty] of location.stocks) {
      const next = (selectedStock.get(productNo) ?? 0) - qty;
      if (next > 0) selectedStock.set(productNo, next);
      else selectedStock.delete(productNo);
    }
    search(index + 1);
  };

  search(0);

  const evaluation = best ?? evaluateLocations([], demand);
  return buildResult(input.mainPairIndex, demand, evaluation);
}
