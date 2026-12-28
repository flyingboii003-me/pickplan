import type { EligibleStockGroup, ParsedLocation } from "@/types";
import {
  compareAllocationTieBreak,
  getLocationPairIndex,
} from "./optimization-rules";
import type {
  CandidateEvaluation,
  DemandItem,
  ExactPickingTierProfile,
  LocationCandidate,
} from "./solver-types";

export function getLocationLevel(location: ParsedLocation): number {
  if (location.locationType === "staging") return 0;
  return location.level ?? Number.MAX_SAFE_INTEGER;
}

export function getLocationPosition(location: ParsedLocation): number {
  if (location.locationType === "staging") {
    const pos = location.stagingPosition ? Number(location.stagingPosition) : NaN;
    return Number.isFinite(pos) ? pos : Number.MAX_SAFE_INTEGER;
  }
  return location.rackingPosition ?? Number.MAX_SAFE_INTEGER;
}

export function getLocationTier(
  location: ParsedLocation,
  mainPairIndex: number,
): number | null {
  const pairIndex = getLocationPairIndex(location);
  if (pairIndex === null) return null;
  const firstClusterPair = Math.max(1, mainPairIndex - 1);
  const lastClusterPair = Math.min(9, mainPairIndex + 1);
  if (pairIndex >= firstClusterPair && pairIndex <= lastClusterPair) return 0;
  return pairIndex < firstClusterPair
    ? firstClusterPair - pairIndex
    : pairIndex - lastClusterPair;
}

export function getRackKey(location: ParsedLocation): string {
  if (location.locationType === "staging") {
    return `STG-${location.stagingArea ?? ""}|${location.stagingPosition ?? ""}`;
  }
  if (
    location.locationType === "rack" &&
    location.level !== null &&
    location.level >= 1 &&
    location.level <= 5 &&
    location.rackingPosition !== null
  ) {
    return `${location.zone}|${location.rackingPosition}`;
  }
  return `LOC|${location.raw}`;
}

export function isValidUpp(upp: number | null | undefined): upp is number {
  return Number.isInteger(upp) && (upp ?? 0) > 0;
}

export function getSkuUpp(
  locations: LocationCandidate[],
  productNo: string,
): number | undefined {
  for (const location of locations) {
    for (const group of location.groups) {
      if (group.productNo === productNo && isValidUpp(group.skuUnitQty)) {
        return group.skuUnitQty;
      }
    }
  }
  return undefined;
}

export function sliceGroupSources(
  sources: EligibleStockGroup["sources"],
  skipQty: number,
  takeQty: number,
): EligibleStockGroup["sources"] {
  let toSkip = skipQty;
  let remaining = takeQty;
  return sources.flatMap((source) => {
    const afterSkip = Math.max(0, source.availableQty - toSkip);
    toSkip = Math.max(0, toSkip - source.availableQty);
    const qty = Math.min(afterSkip, remaining);
    remaining -= qty;
    return qty > 0 ? [{ ...source, availableQty: qty }] : [];
  });
}

export function buildLocationCandidates(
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
      (group.location.isDeep && !isValidUpp(group.skuUnitQty))
    ) continue;

    let candidateGroup = group;
    if (group.location.locationType === "staging") {
      const upp = group.skuUnitQty;
      if (!isValidUpp(upp)) continue;
      const fullPalletQty = Math.floor(group.availableQty / upp) * upp;
      if (fullPalletQty <= 0) continue;
      const sources = sliceGroupSources(group.sources, 0, fullPalletQty);
      candidateGroup = { ...group, availableQty: fullPalletQty, sources };
    }

    const tier = getLocationTier(group.location, mainPairIndex);
    if (tier === null) continue;

    let candidate = byLocation.get(group.locationNo);
    if (!candidate) {
      candidate = {
        locationNo: group.locationNo,
        rackKey: getRackKey(group.location),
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

export function buildDeepLocationCandidates(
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

export function evaluateLocations(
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
    distinctRackCount: new Set(locations.map((item) => item.rackKey)).size,
    lowestLevel: locations.reduce((min, item) => Math.min(min, item.level), Number.MAX_SAFE_INTEGER),
    lowestRackingPosition: locations.reduce(
      (min, item) => Math.min(min, item.rackingPosition),
      Number.MAX_SAFE_INTEGER,
    ),
  };
}

export function compareEvaluations(
  left: CandidateEvaluation,
  right: CandidateEvaluation | null,
  totalDemandQty: number,
  preferSameRack = false,
): number {
  if (!right) return -1;
  const leftComplete = left.allocatedQty === totalDemandQty;
  const rightComplete = right.allocatedQty === totalDemandQty;
  if (leftComplete !== rightComplete) return leftComplete ? -1 : 1;
  if (left.allocatedQty !== right.allocatedQty) return right.allocatedQty - left.allocatedQty;
  if (left.locationCount !== right.locationCount) return left.locationCount - right.locationCount;
  if (preferSameRack && left.distinctRackCount !== right.distinctRackCount) {
    return left.distinctRackCount - right.distinctRackCount;
  }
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

export function locationProductKey(locationNo: string, productNo: string): string {
  return `${locationNo}\0${productNo}`;
}

export function buildRemainingLocationCandidates(
  sourceLocations: LocationCandidate[],
  consumedByLocationProduct: Map<string, number>,
  levelFilter?: (level: number) => boolean,
): LocationCandidate[] {
  const result: LocationCandidate[] = [];
  for (const location of sourceLocations) {
    if (levelFilter && !levelFilter(location.level)) continue;
    const stocks = new Map<string, number>();
    const groups: EligibleStockGroup[] = [];
    const remainingToSkip = new Map<string, number>();
    for (const group of location.groups) {
      if (group.location.locationType !== "rack") continue;
      const key = locationProductKey(location.locationNo, group.productNo);
      const skip = remainingToSkip.has(key)
        ? remainingToSkip.get(key)!
        : (consumedByLocationProduct.get(key) ?? 0);
      const consumedFromGroup = Math.min(group.availableQty, skip);
      remainingToSkip.set(key, Math.max(0, skip - consumedFromGroup));
      const availableQty = group.availableQty - consumedFromGroup;
      if (availableQty <= 0) continue;
      const sources = sliceGroupSources(group.sources, consumedFromGroup, availableQty);
      groups.push({ ...group, availableQty, sources });
      stocks.set(group.productNo, (stocks.get(group.productNo) ?? 0) + availableQty);
    }
    if (groups.length === 0) continue;
    result.push({
      ...location,
      stocks,
      groups,
      looseAllowedProducts: new Set(location.looseAllowedProducts),
    });
  }
  return result;
}

export function consumeSelectedSubpassLocations(
  selectedSubpassLocations: LocationCandidate[],
  subpassTargets: DemandItem[],
  consumedByLocationProduct: Map<string, number>,
  selectedLocationMap: Map<string, LocationCandidate>,
): Map<string, number> {
  const ordered = [
    ...new Map(selectedSubpassLocations.map((location) => [location.locationNo, location])).values(),
  ].sort(
    (a, b) =>
      a.tier - b.tier ||
      a.level - b.level ||
      a.rackingPosition - b.rackingPosition ||
      a.locationNo.localeCompare(b.locationNo),
  );
  const allocatedByProduct = new Map<string, number>();

  for (const item of subpassTargets) {
    let remaining = item.totalQty;
    for (const location of ordered) {
      if (remaining <= 0) break;
      const avail = location.stocks.get(item.productNo) ?? 0;
      if (avail <= 0) continue;
      const take = Math.min(remaining, avail);
      if (take <= 0) continue;
      const key = locationProductKey(location.locationNo, item.productNo);
      consumedByLocationProduct.set(key, (consumedByLocationProduct.get(key) ?? 0) + take);
      allocatedByProduct.set(item.productNo, (allocatedByProduct.get(item.productNo) ?? 0) + take);
      remaining -= take;

      const sliceGroups: EligibleStockGroup[] = [];
      let groupTakeRemaining = take;
      for (const group of location.groups) {
        if (group.productNo !== item.productNo || groupTakeRemaining <= 0) continue;
        const gQty = Math.min(group.availableQty, groupTakeRemaining);
        if (gQty <= 0) continue;
        sliceGroups.push({
          ...group,
          availableQty: gQty,
          sources: sliceGroupSources(group.sources, 0, gQty),
        });
        groupTakeRemaining -= gQty;
      }
      if (sliceGroups.length === 0) continue;

      const existing = selectedLocationMap.get(location.locationNo);
      if (!existing) {
        selectedLocationMap.set(location.locationNo, {
          ...location,
          looseAllowedProducts: new Set(location.looseAllowedProducts),
          stocks: new Map([[item.productNo, take]]),
          groups: sliceGroups,
        });
      } else {
        existing.stocks.set(item.productNo, (existing.stocks.get(item.productNo) ?? 0) + take);
        existing.groups.push(...sliceGroups);
        for (const looseSku of location.looseAllowedProducts) {
          existing.looseAllowedProducts.add(looseSku);
        }
      }
    }
  }

  return allocatedByProduct;
}

export function recordTierCandidateStats(
  tierProfile: ExactPickingTierProfile,
  candidateLocations: LocationCandidate[],
  activeDemand: DemandItem[],
  allDemand: DemandItem[],
): void {
  tierProfile.candidateLocations += candidateLocations.length;
  for (const item of activeDemand) {
    const profileIndex = allDemand.findIndex(
      (demandItem) => demandItem.productNo === item.productNo,
    );
    if (profileIndex < 0) continue;
    tierProfile.candidateLocationsPerSku[profileIndex] += candidateLocations.reduce(
      (count, location) => count + (location.stocks.has(item.productNo) ? 1 : 0),
      0,
    );
  }
}
