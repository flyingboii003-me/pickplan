import type {
  ClusterScore,
  EligibleStockGroup,
  ParsedLocation,
  PickingAllocation,
  SkuDemandGap,
} from "@/types";
import type { AggregatedSkuDemand } from "@/modules/shipment/shipment-planner";
import {
  calculateClusterScore,
  compareAllocationTieBreak,
  getLocationPairIndex,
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
  tier: number;
  level: number;
  rackingPosition: number;
  isDeep: boolean;
  looseAllowedProducts: Set<string>;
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

function getLocationLevel(location: ParsedLocation): number {
  if (location.locationType === "staging") return 0;
  return location.level ?? Number.MAX_SAFE_INTEGER;
}

function getLocationPosition(location: ParsedLocation): number {
  if (location.locationType === "staging") {
    const pos = location.stagingPosition ? Number(location.stagingPosition) : NaN;
    return Number.isFinite(pos) ? pos : Number.MAX_SAFE_INTEGER;
  }
  return location.rackingPosition ?? Number.MAX_SAFE_INTEGER;
}

function getLocationTier(location: ParsedLocation, mainPairIndex: number): number | null {
  const pairIndex = getLocationPairIndex(location);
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
  requiredProducts: Set<string>,
): LocationCandidate[] {
  const byLocation = new Map<string, LocationCandidate>();

  for (const group of stockGroups) {
    if (
      !requiredProducts.has(group.productNo) ||
      !Number.isFinite(group.availableQty) ||
      group.availableQty <= 0 ||
      (group.location.isDeep &&
        (!Number.isInteger(group.skuUnitQty) || (group.skuUnitQty ?? 0) <= 0))
    ) continue;

    let candidateGroup = group;
    if (group.location.locationType === "staging") {
      const upp = group.skuUnitQty;
      if (!Number.isInteger(upp) || (upp ?? 0) <= 0) continue;
      const fullPalletQty = Math.floor(group.availableQty / upp!) * upp!;
      if (fullPalletQty <= 0) continue;
      let sourceRemaining = fullPalletQty;
      const sources = group.sources.flatMap((source) => {
        const qty = Math.min(source.availableQty, sourceRemaining);
        sourceRemaining -= qty;
        return qty > 0 ? [{ ...source, availableQty: qty }] : [];
      });
      candidateGroup = { ...group, availableQty: fullPalletQty, sources };
    }

    const tier = getLocationTier(group.location, mainPairIndex);
    if (tier === null) continue;

    let candidate = byLocation.get(group.locationNo);
    if (!candidate) {
      candidate = {
        locationNo: group.locationNo,
        tier,
        level: getLocationLevel(group.location),
        rackingPosition: getLocationPosition(group.location),
        isDeep: group.location.isDeep,
        looseAllowedProducts: new Set(),
        stocks: new Map(),
        groups: [],
      };
      byLocation.set(group.locationNo, candidate);
    }

    candidate.stocks.set(
      group.productNo,
      (candidate.stocks.get(candidateGroup.productNo) ?? 0) + candidateGroup.availableQty,
    );
    candidate.groups.push(candidateGroup);
  }

  return [...byLocation.values()].sort((a, b) =>
    a.tier - b.tier ||
    a.level - b.level ||
    a.rackingPosition - b.rackingPosition ||
    a.locationNo.localeCompare(b.locationNo),
  );
}


function limitDeepGroupQty(
  group: EligibleStockGroup,
  demandQty: number,
  remainingFrontStockByProduct: Map<string, number>,
): { group: EligibleStockGroup; allowLoose: boolean } | null {
  const upp = group.skuUnitQty;
  if (!Number.isInteger(upp) || (upp ?? 0) <= 0) return null;

  const hasUnconsumedFrontStock =
    (remainingFrontStockByProduct.get(group.productNo) ?? 0) > 0;

  const fullPalletQty = Math.min(
    Math.floor(group.availableQty / upp!) * upp!,
    Math.floor(demandQty / upp!) * upp!,
  );
  const looseQty = hasUnconsumedFrontStock
    ? 0
    : Math.min(
        Math.max(0, group.availableQty - fullPalletQty),
        Math.max(0, demandQty - fullPalletQty),
      );
  const allowedQty = fullPalletQty + looseQty;
  if (allowedQty <= 0) return null;

  let sourceRemaining = allowedQty;
  const sources = group.sources.flatMap((source) => {
    const qty = Math.min(source.availableQty, sourceRemaining);
    sourceRemaining -= qty;
    return qty > 0 ? [{ ...source, availableQty: qty }] : [];
  });
  return {
    group: { ...group, availableQty: allowedQty, sources },
    allowLoose: !hasUnconsumedFrontStock,
  };
}

function buildDeepLocationCandidates(
  locations: LocationCandidate[],
  demand: DemandItem[],
  remainingFrontStockByProduct: Map<string, number>,
): LocationCandidate[] {
  const demandByProduct = new Map(demand.map((item) => [item.productNo, item.totalQty]));
  return locations.flatMap((location) => {
    const looseAllowedProducts = new Set<string>();
    const groups = location.groups.flatMap((group) => {
      const limited = limitDeepGroupQty(
        group,
        demandByProduct.get(group.productNo) ?? 0,
        remainingFrontStockByProduct,
      );
      if (!limited) return [];
      if (limited.allowLoose) looseAllowedProducts.add(group.productNo);
      return [limited.group];
    });
    if (groups.length === 0) return [];
    const stocks = new Map<string, number>();
    for (const group of groups) {
      stocks.set(group.productNo, (stocks.get(group.productNo) ?? 0) + group.availableQty);
    }
    return [{ ...location, groups, stocks, looseAllowedProducts }];
  });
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


function splitSourceDetails(
  sources: PickingAllocation["sources"],
  qty: number,
): { kept: PickingAllocation["sources"]; removed: PickingAllocation["sources"] } {
  let remaining = qty;
  const kept: PickingAllocation["sources"] = [];
  const removed: PickingAllocation["sources"] = [];
  for (const source of sources) {
    const keptQty = Math.min(source.availableQty, remaining);
    remaining -= keptQty;
    if (keptQty > 0) kept.push({ ...source, availableQty: keptQty });
    const removedQty = source.availableQty - keptQty;
    if (removedQty > 0) removed.push({ ...source, availableQty: removedQty });
  }
  return { kept, removed };
}

function sourceIdentity(locationNo: string, source: PickingAllocation["sources"][number]): string {
  return [locationNo, source.invenNo ?? "", source.lotNo ?? "", source.palletNo ?? ""].join("|");
}

function prioritizeRackLooseRemainder(
  allocations: PickingAllocation[],
  demand: DemandItem[],
  locations: LocationCandidate[],
): void {
  for (const item of demand) {
    const upp = locations
      .flatMap((location) => location.groups)
      .find((group) => group.productNo === item.productNo && Number.isInteger(group.skuUnitQty) && (group.skuUnitQty ?? 0) > 0)
      ?.skuUnitQty;
    if (!Number.isInteger(upp) || (upp ?? 0) <= 0) continue;

    const looseQty = item.totalQty % upp!;
    if (looseQty <= 0) continue;

    const currentQty = allocations
      .filter((allocation) => allocation.productNo === item.productNo)
      .reduce((sum, allocation) => sum + allocation.qty, 0);
    const fullPalletQty = item.totalQty - looseQty;
    if (currentQty < fullPalletQty) continue;

    const removeQty = Math.min(looseQty, currentQty - fullPalletQty);
    const removed: Array<{
      allocation: PickingAllocation;
      qty: number;
      sources: PickingAllocation["sources"];
    }> = [];

    let remainingToRemove = removeQty;
    for (let index = allocations.length - 1; index >= 0 && remainingToRemove > 0; index -= 1) {
      const allocation = allocations[index];
      if (allocation.productNo !== item.productNo) continue;
      const qty = Math.min(allocation.qty, remainingToRemove);
      const split = splitSourceDetails(allocation.sources, allocation.qty - qty);
      removed.push({ allocation, qty, sources: split.removed });
      allocation.qty -= qty;
      allocation.sources = split.kept;
      remainingToRemove -= qty;
      if (allocation.qty === 0) allocations.splice(index, 1);
    }

    const consumedSources = new Map<string, number>();
    for (const allocation of allocations) {
      if (allocation.productNo !== item.productNo) continue;
      for (const source of allocation.sources) {
        const key = sourceIdentity(allocation.locationNo, source);
        consumedSources.set(key, (consumedSources.get(key) ?? 0) + source.availableQty);
      }
    }

    const candidates = locations
      .filter((location) => !location.isDeep)
      .flatMap((location) => location.groups
        .filter((group) => group.productNo === item.productNo && group.location.locationType === "rack")
        .map((group) => ({ location, group })))
      .sort((left, right) =>
        left.location.tier - right.location.tier ||
        left.location.level - right.location.level ||
        left.location.rackingPosition - right.location.rackingPosition ||
        left.location.locationNo.localeCompare(right.location.locationNo),
      );

    let remainingLoose = Math.min(looseQty, item.totalQty -
      allocations.filter((allocation => allocation.productNo === item.productNo))
        .reduce((sum, allocation) => sum + allocation.qty, 0));
    const appended: PickingAllocation[] = [];
    for (const { group } of candidates) {
      if (remainingLoose <= 0) break;
      const availableSources = group.sources.flatMap((source) => {
        const consumed = consumedSources.get(sourceIdentity(group.locationNo, source)) ?? 0;
        const availableQty = Math.max(0, source.availableQty - consumed);
        return availableQty > 0 ? [{ ...source, availableQty }] : [];
      });
      let candidateQty = Math.min(
        remainingLoose,
        availableSources.reduce((sum, source) => sum + source.availableQty, 0),
      );
      if (candidateQty <= 0) continue;

      const shipmentDemands = item.byShipment;
      for (const shipment of shipmentDemands) {
        if (candidateQty <= 0) break;
        const alreadyAllocated = allocations.concat(appended)
          .filter((allocation) =>
            allocation.productNo === item.productNo &&
            allocation.contactOrderNo === shipment.contactOrderNo,
          )
          .reduce((sum, allocation) => sum + allocation.qty, 0);
        const shipmentQty = Math.min(
          candidateQty,
          Math.max(0, shipment.qty - alreadyAllocated),
        );
        if (shipmentQty <= 0) continue;

        let sourceNeed = shipmentQty;
        const sourceParts: PickingAllocation["sources"] = [];
        for (const source of availableSources) {
          if (sourceNeed <= 0) break;
          const qty = Math.min(source.availableQty, sourceNeed);
          if (qty <= 0) continue;
          sourceParts.push({ ...source, availableQty: qty });
          source.availableQty -= qty;
          sourceNeed -= qty;
          consumedSources.set(
            sourceIdentity(group.locationNo, source),
            (consumedSources.get(sourceIdentity(group.locationNo, source)) ?? 0) + qty,
          );
        }
        const allocatedQty = shipmentQty - sourceNeed;
        if (allocatedQty <= 0) continue;
        appended.push({
          contactOrderNo: shipment.contactOrderNo,
          productNo: group.productNo,
          productName: group.productName,
          locationNo: group.locationNo,
          location: group.location,
          qty: allocatedQty,
          sources: sourceParts,
        });
        candidateQty -= allocatedQty;
        remainingLoose -= allocatedQty;
      }
    }

    allocations.push(...appended);
    if (remainingToRemove > 0) continue;
    let restoreQty = Math.max(0, removeQty - appended.reduce((sum, allocation) => sum + allocation.qty, 0));
    for (const entry of removed) {
      if (restoreQty <= 0) break;
      const qty = Math.min(entry.qty, restoreQty);
      if (qty <= 0) continue;
      allocations.push({
        ...entry.allocation,
        qty,
        sources: splitSourceDetails(entry.sources, qty).kept,
      });
      restoreQty -= qty;
    }
  }
}

function buildResult(
  mainPairIndex: number,
  demand: DemandItem[],
  evaluation: CandidateEvaluation,
  allLocations: LocationCandidate[],
): ExactPickingResult {
  const allocations: PickingAllocation[] = [];
  const allocatedByProduct = new Map<string, number>();
  const sourceRemaining = new WeakMap<EligibleStockGroup, number[]>();

  const orderedGroups = evaluation.locations
    .flatMap((location) => location.groups.map((group) => ({ location, group })))
    .sort((left, right) => {
      const leftLoose = (
        (left.location.isDeep &&
          left.location.looseAllowedProducts.has(left.group.productNo)) ||
        (left.group.location.locationType === "staging" &&
          Number.isInteger(left.group.skuUnitQty) &&
          left.group.availableQty < (left.group.skuUnitQty ?? 0))
      ) ? 1 : 0;
      const rightLoose = (
        (right.location.isDeep &&
          right.location.looseAllowedProducts.has(right.group.productNo)) ||
        (right.group.location.locationType === "staging" &&
          Number.isInteger(right.group.skuUnitQty) &&
          right.group.availableQty < (right.group.skuUnitQty ?? 0))
      ) ? 1 : 0;
      return leftLoose - rightLoose;
    });

  for (const { location, group } of orderedGroups) {
      const remainingDemand =
        (evaluation.allocatedByProduct.get(group.productNo) ?? 0) -
        (allocatedByProduct.get(group.productNo) ?? 0);
      if (remainingDemand <= 0) continue;

      const qty = location.isDeep && !location.looseAllowedProducts.has(group.productNo)
        ? Math.min(
            group.availableQty,
            Math.floor(remainingDemand / (group.skuUnitQty ?? 1)) * (group.skuUnitQty ?? 1),
          )
        : Math.min(group.availableQty, remainingDemand);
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

  prioritizeRackLooseRemainder(allocations, demand, allLocations);
  const mergedAllocations = mergeAllocationsByKey(allocations);

  const demandGaps = demand.map((item) => {
    const allocated = mergedAllocations
      .filter((allocation) => allocation.productNo === item.productNo)
      .reduce((sum, allocation) => sum + allocation.qty, 0);
    return {
      productNo: item.productNo,
      requiredQty: item.totalQty,
      allocatedQty: allocated,
      shortageQty: Math.max(0, item.totalQty - allocated),
    };
  });

  const selectedLocations = [...new Set(mergedAllocations.map((item) => item.locationNo))];
  const clusterZones = getZoneCluster(mainPairIndex);
  if (mainPairIndex >= 8) clusterZones.push("DN");

  return {
    mainPairIndex,
    clusterZones,
    allocations: mergedAllocations,
    demandGaps,
    selectedLocations,
    locationCount: selectedLocations.length,
    totalDemandQty: demand.reduce((sum, item) => sum + item.totalQty, 0),
    allocatedQty: mergedAllocations.reduce((sum, item) => sum + item.qty, 0),
    isComplete: demand.length > 0 && demandGaps.every((gap) => gap.shortageQty === 0),
  };
}

function mergeAllocationsByKey(allocations: PickingAllocation[]): PickingAllocation[] {
  const merged = new Map<string, PickingAllocation>();
  for (const allocation of allocations) {
    if (allocation.qty <= 0) continue;
    const key = `${allocation.contactOrderNo}\0${allocation.productNo}\0${allocation.locationNo}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, {
        ...allocation,
        sources: allocation.sources.map((source) => ({ ...source })),
      });
      continue;
    }

    existing.qty += allocation.qty;
    const sourceMap = new Map(
      existing.sources.map((source) => [sourceIdentity(existing.locationNo, source), source]),
    );
    for (const source of allocation.sources) {
      const sKey = sourceIdentity(existing.locationNo, source);
      const existingSource = sourceMap.get(sKey);
      if (existingSource) {
        existingSource.availableQty += source.availableQty;
      } else {
        const clone = { ...source };
        existing.sources.push(clone);
        sourceMap.set(sKey, clone);
      }
    }
  }
  return [...merged.values()];
}

/**
 * Searches location subsets for one main cluster within a bounded search budget.
 * All locations in an equal-distance tier are eligible together; selected
 * locations are consumed from the main cluster outward.
 */
export interface ExactPickingSearchProgress {
  visitedNodes: number;
  candidateLocations: number;
}

const MAX_EXACT_SEARCH_NODES = 25_000;
const MAX_EXACT_SEARCH_MS = 200;

/**
 * Finds a minimum-location candidate for one SKU, with a feasible fallback
 * when the tie-break search reaches its budget.
 */
function findMinimumCoveringLocationsSingleSku(
  locations: LocationCandidate[],
  demand: DemandItem,
  profile: ExactPickingTierProfile,
): LocationCandidate[] {
  const startedAt = performance.now();
  const targetQty = demand.totalQty;
  const candidates = locations
    .filter((location) => (location.stocks.get(demand.productNo) ?? 0) > 0)
    .sort((left, right) =>
      (right.stocks.get(demand.productNo) ?? 0) -
        (left.stocks.get(demand.productNo) ?? 0) ||
      left.level - right.level ||
      left.rackingPosition - right.rackingPosition ||
      left.locationNo.localeCompare(right.locationNo),
    );

  const initialVisitedNodes = profile.visitedNodes;
  profile.visitedNodes += 1;
  let minimumLocationCount = 0;
  let cumulativeQty = 0;
  const budgetExceeded = () =>
    profile.visitedNodes - initialVisitedNodes >= MAX_EXACT_SEARCH_NODES ||
    performance.now() - startedAt >= MAX_EXACT_SEARCH_MS;
  const returnFeasibleFallback = () => {
    profile.searchBudgetReached = true;
    profile.feasibleSolutions += 1;
    profile.searchMs += performance.now() - startedAt;
    return candidates.slice(0, minimumLocationCount);
  };

  if (candidates.length === 0) {
    profile.searchMs += performance.now() - startedAt;
    return [];
  }

  for (const candidate of candidates) {
    minimumLocationCount += 1;
    cumulativeQty += candidate.stocks.get(demand.productNo) ?? 0;
    if (cumulativeQty >= targetQty) break;
  }

  if (cumulativeQty < targetQty) {
    profile.searchMs += performance.now() - startedAt;
    return candidates;
  }

  // Find the best possible minimum rack level while keeping the minimum
  // location count. At least one selected location must be on that level.
  const levels = [...new Set(candidates.map((item) => item.level))].sort((a, b) => a - b);
  let selectedLevel: number | null = null;
  for (const level of levels) {
    const eligible = candidates.filter((item) => item.level >= level);
    let feasible = false;
    for (const forced of eligible) {
      if (budgetExceeded()) return returnFeasibleFallback();
      const bestOtherQty = eligible
        .filter((item) => item !== forced)
        .slice()
        .sort((a, b) =>
          (b.stocks.get(demand.productNo) ?? 0) -
          (a.stocks.get(demand.productNo) ?? 0),
        )
        .slice(0, minimumLocationCount - 1)
        .reduce((sum, item) => sum + (item.stocks.get(demand.productNo) ?? 0), 0);
      profile.visitedNodes += 1;
      if ((forced.stocks.get(demand.productNo) ?? 0) + bestOtherQty >= targetQty) {
        feasible = true;
        break;
      }
    }
    if (feasible) {
      selectedLevel = level;
      break;
    }
  }

  if (selectedLevel === null) {
    profile.searchMs += performance.now() - startedAt;
    return candidates.slice(0, minimumLocationCount);
  }

  // With the best minimum level fixed, find the smallest possible minimum
  // racking position, again requiring at least one location at the pair.
  const positions = [...new Set(
    candidates
      .filter((item) => item.level >= selectedLevel!)
      .map((item) => item.rackingPosition),
  )].sort((a, b) => a - b);
  let selectedPosition: number | null = null;
  let bestForcedLocations: LocationCandidate[] = [];

  for (const position of positions) {
    if (budgetExceeded()) return returnFeasibleFallback();
    const eligible = candidates.filter(
      (item) => item.level >= selectedLevel! && item.rackingPosition >= position,
    );
    const positionCandidates = eligible.filter(
      (item) => item.rackingPosition === position,
    );
    const levelCandidates = eligible.filter(
      (item) => item.level === selectedLevel,
    );

    let bestPair: LocationCandidate[] | null = null;
    let bestPairQty = -1;
    for (const positionForced of positionCandidates) {
      for (const levelForced of levelCandidates) {
        if (budgetExceeded()) return returnFeasibleFallback();
        const forced = positionForced === levelForced
          ? [positionForced]
          : [positionForced, levelForced];
        if (forced.length > minimumLocationCount) continue;
        const bestOthers = eligible
          .filter((item) => !forced.includes(item))
          .slice()
          .sort((a, b) =>
            (b.stocks.get(demand.productNo) ?? 0) -
              (a.stocks.get(demand.productNo) ?? 0) ||
            a.level - b.level ||
            a.rackingPosition - b.rackingPosition ||
            a.locationNo.localeCompare(b.locationNo),
          )
          .slice(0, minimumLocationCount - forced.length);
        const totalQty = forced.reduce(
          (sum, item) => sum + (item.stocks.get(demand.productNo) ?? 0),
          0,
        ) + bestOthers.reduce(
          (sum, item) => sum + (item.stocks.get(demand.productNo) ?? 0),
          0,
        );
        profile.visitedNodes += 1;
        if (totalQty > bestPairQty) {
          bestPairQty = totalQty;
          bestPair = [...forced, ...bestOthers];
        }
      }
    }

    if (bestPair && bestPairQty >= targetQty) {
      selectedPosition = position;
      bestForcedLocations = bestPair;
      break;
    }
  }

  if (selectedPosition === null || bestForcedLocations.length === 0) {
    profile.searchMs += performance.now() - startedAt;
    return candidates.slice(0, minimumLocationCount);
  }

  const selectedSet = new Set(bestForcedLocations);
  profile.feasibleSolutions += 1;
  profile.searchMs += performance.now() - startedAt;
  return locations.filter((location) => selectedSet.has(location));
}

export function decomposePickingSubproblems<
  TLoc extends { stocks: Map<string, number> },
  TDemand extends { productNo: string; totalQty: number },
>(
  locations: TLoc[],
  demand: TDemand[],
): Array<{ locations: TLoc[]; demand: TDemand[] }> {
  const activeDemand = demand.filter((item) => item.totalQty > 0);
  if (activeDemand.length === 0 || locations.length === 0) return [];

  const skuToLocationIndices = new Map<string, number[]>();
  const locationToSkuIndices = new Map<number, number[]>();

  for (let skuIndex = 0; skuIndex < activeDemand.length; skuIndex += 1) {
    const productNo = activeDemand[skuIndex].productNo;
    const locIndices: number[] = [];
    for (let locIndex = 0; locIndex < locations.length; locIndex += 1) {
      if ((locations[locIndex].stocks.get(productNo) ?? 0) > 0) {
        locIndices.push(locIndex);
        const existing = locationToSkuIndices.get(locIndex);
        if (existing) existing.push(skuIndex);
        else locationToSkuIndices.set(locIndex, [skuIndex]);
      }
    }
    skuToLocationIndices.set(productNo, locIndices);
  }

  const visitedSku = new Uint8Array(activeDemand.length);
  const visitedLoc = new Uint8Array(locations.length);
  const components: Array<{ locations: TLoc[]; demand: TDemand[] }> = [];

  for (let startSku = 0; startSku < activeDemand.length; startSku += 1) {
    if (visitedSku[startSku]) continue;
    visitedSku[startSku] = 1;

    const skuQueue: number[] = [startSku];
    const componentSkuIndices: number[] = [];
    const componentLocIndices: number[] = [];

    while (skuQueue.length > 0) {
      const skuIndex = skuQueue.shift()!;
      componentSkuIndices.push(skuIndex);
      const productNo = activeDemand[skuIndex].productNo;

      for (const locIndex of skuToLocationIndices.get(productNo) ?? []) {
        if (visitedLoc[locIndex]) continue;
        visitedLoc[locIndex] = 1;
        componentLocIndices.push(locIndex);

        for (const nextSkuIndex of locationToSkuIndices.get(locIndex) ?? []) {
          if (!visitedSku[nextSkuIndex]) {
            visitedSku[nextSkuIndex] = 1;
            skuQueue.push(nextSkuIndex);
          }
        }
      }
    }

    if (componentLocIndices.length === 0) continue;
    componentLocIndices.sort((a, b) => a - b);
    componentSkuIndices.sort((a, b) => a - b);
    components.push({
      locations: componentLocIndices.map((index) => locations[index]),
      demand: componentSkuIndices.map((index) => activeDemand[index]),
    });
  }

  return components;
}

function findMinimumCoveringLocationsDecomposed(
  locations: LocationCandidate[],
  demand: DemandItem[],
  profile: ExactPickingTierProfile,
  onProgress?: (progress: ExactPickingSearchProgress) => void,
): LocationCandidate[] {
  const components = decomposePickingSubproblems(locations, demand);
  if (components.length === 0) return [];
  if (components.length === 1) {
    return findMinimumCoveringLocations(
      components[0].locations,
      components[0].demand,
      profile,
      onProgress,
    );
  }

  const combinedByLocation = new Map<string, LocationCandidate>();
  for (const component of components) {
    const baseVisitedNodes = profile.visitedNodes;
    const componentProfile: ExactPickingTierProfile = {
      tier: profile.tier,
      candidateLocations: component.locations.length,
      candidateLocationsPerSku: component.demand.map((item) =>
        component.locations.filter((location) => (location.stocks.get(item.productNo) ?? 0) > 0).length,
      ),
      visitedNodes: 0,
      maxDepth: 0,
      feasibleSolutions: 0,
      availabilityPruned: 0,
      locationBoundPruned: 0,
      tieBreakPruned: 0,
      greedySeedMs: 0,
      searchMs: 0,
      searchBudgetReached: false,
    };

    const selected = findMinimumCoveringLocations(
      component.locations,
      component.demand,
      componentProfile,
      onProgress
        ? (progress) =>
            onProgress({
              visitedNodes: baseVisitedNodes + progress.visitedNodes,
              candidateLocations: locations.length,
            })
        : undefined,
    );

    profile.visitedNodes += componentProfile.visitedNodes;
    profile.maxDepth = Math.max(profile.maxDepth, componentProfile.maxDepth);
    profile.feasibleSolutions += componentProfile.feasibleSolutions;
    profile.availabilityPruned += componentProfile.availabilityPruned;
    profile.locationBoundPruned += componentProfile.locationBoundPruned;
    profile.tieBreakPruned += componentProfile.tieBreakPruned;
    profile.greedySeedMs += componentProfile.greedySeedMs;
    profile.searchMs += componentProfile.searchMs;
    profile.searchBudgetReached =
      profile.searchBudgetReached || componentProfile.searchBudgetReached;

    for (const location of selected) {
      combinedByLocation.set(location.locationNo, location);
    }
  }

  return [...combinedByLocation.values()];
}

function computeActualAllocatedByProduct(
  selectedLocations: LocationCandidate[],
  targets: DemandItem[],
): Map<string, number> {
  const uniqueSelected = [
    ...new Map(selectedLocations.map((location) => [location.locationNo, location])).values(),
  ];
  const availableByProduct = new Map<string, number>();
  for (const location of uniqueSelected) {
    for (const [productNo, qty] of location.stocks) {
      availableByProduct.set(productNo, (availableByProduct.get(productNo) ?? 0) + qty);
    }
  }

  const allocatedByProduct = new Map<string, number>();
  for (const item of targets) {
    const allocated = Math.min(item.totalQty, availableByProduct.get(item.productNo) ?? 0);
    if (allocated > 0) allocatedByProduct.set(item.productNo, allocated);
  }
  return allocatedByProduct;
}

function findMinimumCoveringLocations(
  locations: LocationCandidate[],
  demand: DemandItem[],
  profile: ExactPickingTierProfile,
  onProgress?: (progress: ExactPickingSearchProgress) => void,
): LocationCandidate[] {
  if (locations.length === 0 || demand.length === 0) return [];
  if (demand.length === 1) {
    return findMinimumCoveringLocationsSingleSku(locations, demand[0], profile);
  }

  const totalDemandQty = demand.reduce((sum, item) => sum + item.totalQty, 0);
  const selectedFlags = new Uint8Array(locations.length);
  const excludedFlags = new Uint8Array(locations.length);
  const selected: LocationCandidate[] = [];
  const selectedStock = new Map<string, number>();

  // Build a feasible greedy upper bound before starting exhaustive search.
  const greedyStartedAt = performance.now();
  const greedySelected = new Uint8Array(locations.length);
  const greedyStock = new Map<string, number>();
  const greedyLocations: LocationCandidate[] = [];

  while (true) {
    let complete = true;
    for (const item of demand) {
      if ((greedyStock.get(item.productNo) ?? 0) < item.totalQty) {
        complete = false;
        break;
      }
    }
    if (complete) break;

    let bestIndex = -1;
    let bestGain = 0;
    for (let index = 0; index < locations.length; index += 1) {
      if (greedySelected[index]) continue;
      const location = locations[index];
      let gain = 0;
      for (const item of demand) {
        const remaining = Math.max(
          0,
          item.totalQty - (greedyStock.get(item.productNo) ?? 0),
        );
        gain += Math.min(remaining, location.stocks.get(item.productNo) ?? 0);
      }

      if (
        gain > bestGain ||
        (gain === bestGain && gain > 0 && bestIndex >= 0 && (
          location.level < locations[bestIndex].level ||
          (location.level === locations[bestIndex].level &&
            location.rackingPosition < locations[bestIndex].rackingPosition)
        ))
      ) {
        bestGain = gain;
        bestIndex = index;
      }
    }

    if (bestIndex < 0) break;
    greedySelected[bestIndex] = 1;
    const location = locations[bestIndex];
    greedyLocations.push(location);
    for (const [productNo, qty] of location.stocks) {
      greedyStock.set(productNo, (greedyStock.get(productNo) ?? 0) + qty);
    }
  }

  const greedyComplete = demand.every(
    (item) => (greedyStock.get(item.productNo) ?? 0) >= item.totalQty,
  );
  const improvedGreedyLocations = [...greedyLocations];
  if (greedyComplete) {
    // Local improvement: remove any location that is not required to cover demand.
    const improvedGreedyStock = new Map(greedyStock);
    for (let index = improvedGreedyLocations.length - 1; index >= 0; index -= 1) {
      const location = improvedGreedyLocations[index];
      const canRemove = demand.every((item) =>
        (improvedGreedyStock.get(item.productNo) ?? 0) -
          (location.stocks.get(item.productNo) ?? 0) >= item.totalQty
      );
      if (!canRemove) continue;

      improvedGreedyLocations.splice(index, 1);
      for (const [productNo, qty] of location.stocks) {
        const remainingQty = (improvedGreedyStock.get(productNo) ?? 0) - qty;
        if (remainingQty > 0) improvedGreedyStock.set(productNo, remainingQty);
        else improvedGreedyStock.delete(productNo);
      }
    }
  }

  let bestEvaluation = evaluateLocations(
    greedyComplete ? improvedGreedyLocations : locations,
    demand,
  );

  profile.greedySeedMs += performance.now() - greedyStartedAt;
  if (greedyComplete) profile.feasibleSolutions += 1;
  let visitedNodes = 0;
  let searchBudgetReached = false;
  const searchStartedAt = performance.now();

  const search = (depth: number): void => {
    if (
      visitedNodes >= MAX_EXACT_SEARCH_NODES ||
      performance.now() - searchStartedAt >= MAX_EXACT_SEARCH_MS
    ) {
      searchBudgetReached = true;
      return;
    }
    visitedNodes += 1;
    profile.visitedNodes += 1;
    profile.maxDepth = Math.max(profile.maxDepth, depth);
    if (visitedNodes % 5000 === 0) {
      onProgress?.({
        visitedNodes,
        candidateLocations: locations.length,
      });
    }

    let currentAllocatedQty = 0;
    let maximumPossibleQty = 0;
    let minimumAdditionalLocations = 0;
    let pivotCandidates: number[] | null = null;
    let pivotProductNo: string | null = null;
    let minimumAvailableLevel = Number.MAX_SAFE_INTEGER;
    let minimumAvailableRackingPosition = Number.MAX_SAFE_INTEGER;

    for (const item of demand) {
      const selectedQty = selectedStock.get(item.productNo) ?? 0;
      const remainingQty = Math.max(0, item.totalQty - selectedQty);
      currentAllocatedQty += item.totalQty - remainingQty;
      if (remainingQty === 0) {
        maximumPossibleQty += item.totalQty;
        continue;
      }

      let availableQty = 0;
      const candidates: number[] = [];
      const candidateQuantities: number[] = [];

      for (let index = 0; index < locations.length; index += 1) {
        if (selectedFlags[index] || excludedFlags[index]) continue;
        const qty = locations[index].stocks.get(item.productNo) ?? 0;
        if (qty <= 0) continue;
        candidates.push(index);
        candidateQuantities.push(qty);
        availableQty += qty;
        minimumAvailableLevel = Math.min(
          minimumAvailableLevel,
          locations[index].level,
        );
        minimumAvailableRackingPosition = Math.min(
          minimumAvailableRackingPosition,
          locations[index].rackingPosition,
        );
      }

      if (availableQty < remainingQty || candidateQuantities.length === 0) {
        profile.availabilityPruned += 1;
        return;
      }

      maximumPossibleQty += Math.min(
        item.totalQty,
        selectedQty + availableQty,
      );

      // A SKU needs at least as many locations as the shortest prefix of
      // its largest remaining stock quantities that covers its remaining
      // demand. This is a stronger admissible lower bound than using only
      // the largest single location.
      candidateQuantities.sort((left, right) => right - left);
      let coveredQty = 0;
      let skuMinimumLocations = 0;
      for (const qty of candidateQuantities) {
        coveredQty += qty;
        skuMinimumLocations += 1;
        if (coveredQty >= remainingQty) break;
      }
      minimumAdditionalLocations = Math.max(
        minimumAdditionalLocations,
        skuMinimumLocations,
      );

      if (!pivotCandidates || candidates.length < pivotCandidates.length) {
        pivotCandidates = candidates;
        pivotProductNo = item.productNo;
      }
    }

    if (currentAllocatedQty === totalDemandQty) {
      profile.feasibleSolutions += 1;
      const current = evaluateLocations([...selected], demand);
      if (compareEvaluations(current, bestEvaluation, totalDemandQty) < 0) {
        bestEvaluation = current;
      }
      return;
    }

    if (selected.length >= bestEvaluation.locationCount) {
      profile.locationBoundPruned += 1;
      return;
    }
    if (maximumPossibleQty < totalDemandQty) {
      profile.availabilityPruned += 1;
      return;
    }
    if (selected.length + minimumAdditionalLocations > bestEvaluation.locationCount) {
      profile.locationBoundPruned += 1;
      return;
    }

    if (selected.length + minimumAdditionalLocations === bestEvaluation.locationCount) {
      const currentLowestLevel = selected.reduce(
        (minimum, location) => Math.min(minimum, location.level),
        Number.MAX_SAFE_INTEGER,
      );
      const currentLowestRackingPosition = selected.reduce(
        (minimum, location) => Math.min(minimum, location.rackingPosition),
        Number.MAX_SAFE_INTEGER,
      );
      const bestPossibleLowestLevel = Math.min(
        currentLowestLevel,
        minimumAvailableLevel,
      );

      if (bestPossibleLowestLevel > bestEvaluation.lowestLevel) {
        profile.tieBreakPruned += 1;
        return;
      }
      if (bestPossibleLowestLevel === bestEvaluation.lowestLevel) {
        const bestPossibleLowestRackingPosition = Math.min(
          currentLowestRackingPosition,
          minimumAvailableRackingPosition,
        );
        if (
          bestPossibleLowestRackingPosition >=
          bestEvaluation.lowestRackingPosition
        ) {
          profile.tieBreakPruned += 1;
          return;
        }
      }
    }

    if (!pivotCandidates || pivotCandidates.length === 0) return;

    const pivotSku = pivotProductNo;
    pivotCandidates.sort((leftIndex, rightIndex) => {
      const leftQty = locations[leftIndex].stocks.get(pivotSku ?? "") ?? 0;
      const rightQty = locations[rightIndex].stocks.get(pivotSku ?? "") ?? 0;
      return (
        rightQty - leftQty ||
        locations[leftIndex].level - locations[rightIndex].level ||
        locations[leftIndex].rackingPosition - locations[rightIndex].rackingPosition
      );
    });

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

      search(depth + 1);

      selected.pop();
      selectedFlags[index] = 0;
      for (const [productNo, qty] of location.stocks) {
        const nextQty = (selectedStock.get(productNo) ?? 0) - qty;
        if (nextQty > 0) selectedStock.set(productNo, nextQty);
        else selectedStock.delete(productNo);
      }

      excludedFlags[index] = 1;
      excludedInThisLevel.push(index);
      if (searchBudgetReached) break;
    }

    for (const index of excludedInThisLevel) {
      excludedFlags[index] = 0;
    }
  };

  search(0);
  profile.searchBudgetReached ||= searchBudgetReached;
  profile.searchMs += performance.now() - searchStartedAt;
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
  onProfile?: (profile: ExactPickingPairProfile) => void,
): ExactPickingResult {
  const pairStartedAt = performance.now();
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
  const requiredProducts = new Set(demand.map((item) => item.productNo));
  const locations = buildLocationCandidates(
    input.stockGroups,
    input.mainPairIndex,
    requiredProducts,
  );
  const preprocessingMs = performance.now() - pairStartedAt;
  const selectedLocations: LocationCandidate[] = [];
  const rackAllocatedByProduct = new Map<string, number>();
  const tierProfiles: ExactPickingTierProfile[] = [];
  const remainingByProduct = new Map(
    demand.map((item) => [item.productNo, item.totalQty]),
  );

  const tiers = [...new Set(locations.map((location) => location.tier))].sort((a, b) => a - b);

  for (const tier of tiers) {
    const tierLocations = locations.filter((location) => location.tier === tier);
    const tierProfile: ExactPickingTierProfile = {
      tier,
      candidateLocations: 0,
      candidateLocationsPerSku: demand.map(() => 0),
      visitedNodes: 0,
      maxDepth: 0,
      feasibleSolutions: 0,
      availabilityPruned: 0,
      locationBoundPruned: 0,
      tieBreakPruned: 0,
      greedySeedMs: 0,
      searchMs: 0,
      searchBudgetReached: false,
    };

    for (const phase of ["staging", "rack"] as const) {
      const remainingDemand = demand
        .map((item) => ({
          ...item,
          totalQty: remainingByProduct.get(item.productNo) ?? 0,
        }))
        .filter((item) => item.totalQty > 0);
      if (remainingDemand.length === 0) break;

      const phaseLocations = tierLocations.filter((location) =>
        !location.isDeep &&
        location.groups.some((group) =>
          phase === "staging"
            ? group.location.locationType === "staging"
            : group.location.locationType === "rack",
        ),
      );
      const relevantPhaseLocations = phaseLocations.filter((location) =>
        remainingDemand.some((item) => location.stocks.has(item.productNo))
      );
      if (relevantPhaseLocations.length === 0) continue;

      const tierStock = new Map<string, number>();
      for (const location of relevantPhaseLocations) {
        for (const [productNo, qty] of location.stocks) {
          tierStock.set(productNo, (tierStock.get(productNo) ?? 0) + qty);
        }
      }

      const tierTargets = remainingDemand
        .map((item) => {
          const availableQty = tierStock.get(item.productNo) ?? 0;
          const canTakeLoose = relevantPhaseLocations.some((location) =>
            location.looseAllowedProducts.has(item.productNo)
          );
          const upp = relevantPhaseLocations
            .flatMap((location) => location.groups)
            .find((group) => group.productNo === item.productNo)?.skuUnitQty;
          const targetQty = canTakeLoose || availableQty < item.totalQty
            ? Math.min(item.totalQty, availableQty)
            : Number.isInteger(upp) && (upp ?? 0) > 0
              ? Math.min(
                  Math.floor(item.totalQty / upp!) * upp!,
                  availableQty,
                )
              : Math.min(item.totalQty, availableQty);
          return { ...item, totalQty: targetQty };
        })
        .filter((item) => item.totalQty > 0);
      if (tierTargets.length === 0) continue;

      tierProfile.candidateLocations += relevantPhaseLocations.length;
      for (const item of remainingDemand) {
        const profileIndex = demand.findIndex(
          (demandItem) => demandItem.productNo === item.productNo,
        );
        if (profileIndex < 0) continue;
        tierProfile.candidateLocationsPerSku[profileIndex] += relevantPhaseLocations.reduce(
          (count, location) => count + (location.stocks.has(item.productNo) ? 1 : 0),
          0,
        );
      }

      const selectedPhaseLocations = findMinimumCoveringLocationsDecomposed(
        relevantPhaseLocations,
        tierTargets,
        tierProfile,
        onProgress,
      );
      selectedLocations.push(...selectedPhaseLocations);

      const actualAllocated = computeActualAllocatedByProduct(
        selectedPhaseLocations,
        tierTargets,
      );
      for (const item of tierTargets) {
        const allocatedQty = actualAllocated.get(item.productNo) ?? 0;
        if (allocatedQty <= 0) continue;
        remainingByProduct.set(
          item.productNo,
          Math.max(0, (remainingByProduct.get(item.productNo) ?? 0) - allocatedQty),
        );
        if (phase !== "staging") {
          rackAllocatedByProduct.set(
            item.productNo,
            (rackAllocatedByProduct.get(item.productNo) ?? 0) + allocatedQty,
          );
        }
      }
    }

    if (tierProfile.candidateLocations > 0) tierProfiles.push(tierProfile);
    if ([...remainingByProduct.values()].every((qty) => qty === 0)) break;
  }
  // Double Deep is a global last resort: process it only after rack stock
  // from every eligible tier has been considered for the remaining demand.
  const rackAvailableByProductForDeep = new Map<string, number>();
  for (const location of locations) {
    if (location.isDeep) continue;
    for (const group of location.groups) {
      if (group.location.locationType !== "rack") continue;
      rackAvailableByProductForDeep.set(
        group.productNo,
        (rackAvailableByProductForDeep.get(group.productNo) ?? 0) + group.availableQty,
      );
    }
  }
  const selectedRackStockByProduct = new Map<string, number>();
  for (const location of selectedLocations) {
    if (location.isDeep) continue;
    for (const group of location.groups) {
      if (group.location.locationType !== "rack") continue;
      selectedRackStockByProduct.set(
        group.productNo,
        (selectedRackStockByProduct.get(group.productNo) ?? 0) + group.availableQty,
      );
    }
  }
  const remainingFrontStockByProduct = new Map(
    demand.map((item) => [
      item.productNo,
      Math.max(
        0,
        (rackAvailableByProductForDeep.get(item.productNo) ?? 0) -
          (selectedRackStockByProduct.get(item.productNo) ?? 0),
      ),
    ]),
  );

  for (const tier of tiers) {
    const remainingDemand = demand
      .map((item) => ({
        ...item,
        totalQty: remainingByProduct.get(item.productNo) ?? 0,
      }))
      .filter((item) => item.totalQty > 0);
    if (remainingDemand.length === 0) break;

    const tierLocations = locations.filter(
      (location) => location.tier === tier && location.isDeep,
    );
    const deepLocations = buildDeepLocationCandidates(
      tierLocations,
      remainingDemand,
      remainingFrontStockByProduct,
    );
    const relevantDeepLocations = deepLocations.filter((location) =>
      remainingDemand.some((item) => location.stocks.has(item.productNo))
    );
    if (relevantDeepLocations.length === 0) continue;

    const deepProfile: ExactPickingTierProfile = {
      tier,
      candidateLocations: relevantDeepLocations.length,
      candidateLocationsPerSku: demand.map((item) =>
        relevantDeepLocations.filter((location) => location.stocks.has(item.productNo)).length,
      ),
      visitedNodes: 0,
      maxDepth: 0,
      feasibleSolutions: 0,
      availabilityPruned: 0,
      locationBoundPruned: 0,
      tieBreakPruned: 0,
      greedySeedMs: 0,
      searchMs: 0,
      searchBudgetReached: false,
    };

    const deepStock = new Map<string, number>();
    for (const location of relevantDeepLocations) {
      for (const [productNo, qty] of location.stocks) {
        deepStock.set(productNo, (deepStock.get(productNo) ?? 0) + qty);
      }
    }
    const deepTargets = remainingDemand
      .map((item) => ({
        ...item,
        totalQty: Math.min(item.totalQty, deepStock.get(item.productNo) ?? 0),
      }))
      .filter((item) => item.totalQty > 0);
    if (deepTargets.length === 0) continue;

    const selectedDeepLocations = findMinimumCoveringLocationsDecomposed(
      relevantDeepLocations,
      deepTargets,
      deepProfile,
      onProgress,
    );
    selectedLocations.push(...selectedDeepLocations);

    const actualDeepAllocated = computeActualAllocatedByProduct(
      selectedDeepLocations,
      deepTargets,
    );
    for (const item of deepTargets) {
      const allocatedQty = actualDeepAllocated.get(item.productNo) ?? 0;
      if (allocatedQty <= 0) continue;
      remainingByProduct.set(
        item.productNo,
        Math.max(0, (remainingByProduct.get(item.productNo) ?? 0) - allocatedQty),
      );
      rackAllocatedByProduct.set(
        item.productNo,
        (rackAllocatedByProduct.get(item.productNo) ?? 0) + allocatedQty,
      );
    }
    tierProfiles.push(deepProfile);
  }

  // Loose Staging stock is a last resort: every eligible rack location in
  // the solver's relevant search scope must have been consumed for that SKU.
  const rackAvailableByProduct = new Map<string, number>();
  for (const location of locations) {
    if (location.groups.every((group) => group.location.locationType !== "rack")) continue;
    for (const group of location.groups) {
      if (group.location.locationType !== "rack") continue;
      rackAvailableByProduct.set(
        group.productNo,
        (rackAvailableByProduct.get(group.productNo) ?? 0) + group.availableQty,
      );
    }
  }

  const looseStagingByLocation = new Map<string, LocationCandidate>();
  for (const group of input.stockGroups) {
    if (
      group.location.locationType !== "staging" ||
      !requiredProducts.has(group.productNo) ||
      !Number.isFinite(group.availableQty) ||
      group.availableQty <= 0 ||
      !Number.isInteger(group.skuUnitQty) ||
      (group.skuUnitQty ?? 0) <= 0
    ) continue;

    const rackAvailable = rackAvailableByProduct.get(group.productNo) ?? 0;
    const rackAllocated = rackAllocatedByProduct.get(group.productNo) ?? 0;
    if (rackAllocated < rackAvailable) continue;

    const upp = group.skuUnitQty!;
    const looseQty = group.availableQty % upp;
    const remainingDemand = remainingByProduct.get(group.productNo) ?? 0;
    const allowedQty = Math.min(looseQty, remainingDemand);
    if (allowedQty <= 0) continue;

    const fullPalletQty = group.availableQty - looseQty;
    let sourceToSkip = fullPalletQty;
    let sourceRemaining = allowedQty;
    const sources = group.sources.flatMap((source) => {
      const afterFullPallet = Math.max(0, source.availableQty - sourceToSkip);
      sourceToSkip = Math.max(0, sourceToSkip - source.availableQty);
      const qty = Math.min(afterFullPallet, sourceRemaining);
      sourceRemaining -= qty;
      return qty > 0 ? [{ ...source, availableQty: qty }] : [];
    });
    if (sources.length === 0) continue;

    const tier = getLocationTier(group.location, input.mainPairIndex);
    if (tier === null) continue;

    const looseGroup = { ...group, availableQty: allowedQty, sources };
    let candidate = looseStagingByLocation.get(group.locationNo);
    if (!candidate) {
      candidate = {
        locationNo: group.locationNo,
        tier,
        level: getLocationLevel(group.location),
        rackingPosition: getLocationPosition(group.location),
        isDeep: false,
        looseAllowedProducts: new Set([group.productNo]),
        stocks: new Map(),
        groups: [],
      };
      looseStagingByLocation.set(group.locationNo, candidate);
    }
    candidate.stocks.set(
      group.productNo,
      (candidate.stocks.get(group.productNo) ?? 0) + allowedQty,
    );
    candidate.groups.push(looseGroup);
  }

  if (looseStagingByLocation.size > 0) {
    const selectedStagingByLocation = new Map(
      selectedLocations
        .filter((location) => location.groups.some((group) => group.location.locationType === "staging"))
        .map((location) => [location.locationNo, location]),
    );
    const looseCandidates = [...looseStagingByLocation.values()].map((candidate) => {
      const existing = selectedStagingByLocation.get(candidate.locationNo);
      if (!existing) return candidate;
      existing.groups.push(...candidate.groups);
      for (const [productNo, qty] of candidate.stocks) {
        existing.stocks.set(productNo, (existing.stocks.get(productNo) ?? 0) + qty);
        existing.looseAllowedProducts.add(productNo);
      }
      return existing;
    });
    const fallbackDemand = demand
      .map((item) => ({
        ...item,
        totalQty: remainingByProduct.get(item.productNo) ?? 0,
      }))
      .filter((item) => item.totalQty > 0);
    if (fallbackDemand.length > 0) {
      const fallbackProfile: ExactPickingTierProfile = {
        tier: Number.MAX_SAFE_INTEGER,
        candidateLocations: looseCandidates.length,
        candidateLocationsPerSku: demand.map((item) =>
          looseCandidates.filter((location) => location.stocks.has(item.productNo)).length,
        ),
        visitedNodes: 0,
        maxDepth: 0,
        feasibleSolutions: 0,
        availabilityPruned: 0,
        locationBoundPruned: 0,
        tieBreakPruned: 0,
        greedySeedMs: 0,
        searchMs: 0,
        searchBudgetReached: false,
      };
      const selectedLooseLocations = findMinimumCoveringLocationsDecomposed(
        looseCandidates,
        fallbackDemand,
        fallbackProfile,
        onProgress,
      );
      selectedLocations.push(...selectedLooseLocations);
      tierProfiles.push(fallbackProfile);
      const actualLooseAllocated = computeActualAllocatedByProduct(
        selectedLooseLocations,
        fallbackDemand,
      );
      for (const item of fallbackDemand) {
        const allocatedQty = actualLooseAllocated.get(item.productNo) ?? 0;
        remainingByProduct.set(item.productNo, Math.max(0, item.totalQty - allocatedQty));
      }
    }
  }

  const resultBuildStartedAt = performance.now();
  const uniqueSelectedLocations = [
    ...new Map(selectedLocations.map((location) => [location.locationNo, location])).values(),
  ];
  const evaluation = evaluateLocations(uniqueSelectedLocations, demand);
  const result = buildResult(input.mainPairIndex, demand, evaluation, locations);
  const resultBuildMs = performance.now() - resultBuildStartedAt;
  onProfile?.({
    mainPairIndex: input.mainPairIndex,
    preprocessingMs,
    tiers: tierProfiles,
    resultBuildMs,
    totalMs: performance.now() - pairStartedAt,
  });
  return {
    ...result,
    totalDemandQty,
  };
}

export interface GlobalExactPickingInput {
  stockGroups: EligibleStockGroup[];
  demand: AggregatedSkuDemand[];
}

export interface ExactPickingTierProfile {
  tier: number;
  candidateLocations: number;
  candidateLocationsPerSku: number[];
  visitedNodes: number;
  maxDepth: number;
  feasibleSolutions: number;
  availabilityPruned: number;
  locationBoundPruned: number;
  tieBreakPruned: number;
  greedySeedMs: number;
  searchMs: number;
  searchBudgetReached: boolean;
}

export interface ExactPickingPairProfile {
  mainPairIndex: number;
  preprocessingMs: number;
  tiers: ExactPickingTierProfile[];
  resultBuildMs: number;
  totalMs: number;
}

export interface GlobalExactPickingProfile {
  totalMs: number;
  pairProfiles: ExactPickingPairProfile[];
  scoringMs: number;
}

export interface GlobalExactPickingResult {
  profiling: GlobalExactPickingProfile;
  recommendation: ExactPickingResult;
  score: ClusterScore;
  alternatives: Array<{
    mainPairIndex: number;
    locationCount: number;
    finalScore: number;
    isComplete: boolean;
    allocatedQty: number;
    totalDemandQty: number;
  }>;
}

export interface GlobalPickingAlternativeRankInput {
  isComplete: boolean;
  allocatedQty: number;
  finalScore: number;
  locationCount: number;
  lowestLevel: number;
  lowestRackingPosition: number;
}

const SCORE_EPSILON = 1e-12;

export function compareGlobalPickingAlternatives(
  left: GlobalPickingAlternativeRankInput,
  right: GlobalPickingAlternativeRankInput,
): number {
  if (left.isComplete !== right.isComplete) {
    return left.isComplete ? -1 : 1;
  }

  if (!left.isComplete && left.allocatedQty !== right.allocatedQty) {
    return right.allocatedQty - left.allocatedQty;
  }

  const scoreDifference = right.finalScore - left.finalScore;
  if (Math.abs(scoreDifference) > SCORE_EPSILON) return scoreDifference;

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
  const stockByProduct = new Map<string, number>();
  for (const group of stockGroups) {
    if (
      getLocationTier(group.location, mainPairIndex) === 0 &&
      Number.isFinite(group.availableQty) &&
      group.availableQty > 0 &&
      (!group.location.isDeep ||
        (Number.isInteger(group.skuUnitQty) && (group.skuUnitQty ?? 0) > 0))
    ) {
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

  const globalStartedAt = performance.now();
  const plans: ExactPickingResult[] = [];
  const pairProfiles: ExactPickingPairProfile[] = [];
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
      (profile) => pairProfiles.push(profile),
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
  const scoringStartedAt = performance.now();
  const completePlans = plans.filter((plan) => plan.isComplete && plan.locationCount > 0);
  const nonEmptyPlans = plans.filter((plan) => plan.locationCount > 0);
  const baselinePlans = completePlans.length > 0 ? completePlans : nonEmptyPlans;
  const minimumLocations = baselinePlans.length > 0
    ? Math.min(...baselinePlans.map((plan) => plan.locationCount))
    : 0;
  const scored = plans.map((plan) => ({
    plan,
    score: calculateClusterScore({
      pairIndex: plan.mainPairIndex,
      coverage: getClusterCoverage(plan.mainPairIndex, input.stockGroups, demand),
      minimumLocations,
      alternativeLocations: plan.locationCount,
    }),
  }));

  scored.sort((left, right) =>
    compareGlobalPickingAlternatives(
      {
        isComplete: left.plan.isComplete,
        allocatedQty: left.plan.allocatedQty,
        finalScore: left.score.finalScore,
        locationCount: left.plan.locationCount,
        lowestLevel: left.plan.allocations.reduce(
          (min, item) => Math.min(min, getLocationLevel(item.location)),
          Number.MAX_SAFE_INTEGER,
        ),
        lowestRackingPosition: left.plan.allocations.reduce(
          (min, item) => Math.min(min, getLocationPosition(item.location)),
          Number.MAX_SAFE_INTEGER,
        ),
      },
      {
        isComplete: right.plan.isComplete,
        allocatedQty: right.plan.allocatedQty,
        finalScore: right.score.finalScore,
        locationCount: right.plan.locationCount,
        lowestLevel: right.plan.allocations.reduce(
          (min, item) => Math.min(min, getLocationLevel(item.location)),
          Number.MAX_SAFE_INTEGER,
        ),
        lowestRackingPosition: right.plan.allocations.reduce(
          (min, item) => Math.min(min, getLocationPosition(item.location)),
          Number.MAX_SAFE_INTEGER,
        ),
      },
    ),
  );

  const best = scored[0];
  const scoringMs = performance.now() - scoringStartedAt;
  return {
    profiling: {
      totalMs: performance.now() - globalStartedAt,
      pairProfiles,
      scoringMs,
    },
    recommendation: best.plan,
    score: best.score,
    alternatives: scored.map(({ plan, score }) => ({
      mainPairIndex: plan.mainPairIndex,
      locationCount: plan.locationCount,
      finalScore: score.finalScore,
      isComplete: plan.isComplete,
      allocatedQty: plan.allocatedQty,
      totalDemandQty: plan.totalDemandQty,
    })),
  };
}
