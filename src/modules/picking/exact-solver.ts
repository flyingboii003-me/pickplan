import type { EligibleStockGroup, PickingAllocation } from "@/types";
import {
  calculateClusterScore,
  compareAllocationTieBreak,
  getZoneCluster,
} from "./optimization-rules";
import {
  buildDeepLocationCandidates,
  buildLocationCandidates,
  buildRemainingLocationCandidates,
  consumeSelectedSubpassLocations,
  evaluateLocations,
  getLocationLevel,
  getLocationPosition,
  getLocationTier,
  getRackKey,
  getSkuUpp,
  isValidUpp,
  locationProductKey,
  recordTierCandidateStats,
  sliceGroupSources,
} from "./solver-candidates";
import { findMinimumCoveringLocationsDecomposed } from "./solver-search";
import type {
  CandidateEvaluation,
  DemandItem,
  ExactPickingInput,
  ExactPickingPairProfile,
  ExactPickingResult,
  ExactPickingSearchProgress,
  ExactPickingTierProfile,
  GlobalExactPickingInput,
  GlobalExactPickingProgress,
  GlobalExactPickingResult,
  GlobalPickingAlternativeRankInput,
  LocationCandidate,
} from "./solver-types";

export type {
  ExactPickingInput,
  ExactPickingPairProfile,
  ExactPickingResult,
  ExactPickingSearchProgress,
  ExactPickingTierProfile,
  GlobalExactPickingInput,
  GlobalExactPickingProfile,
  GlobalExactPickingProgress,
  GlobalExactPickingResult,
  GlobalPickingAlternativeRankInput,
} from "./solver-types";
export { decomposePickingSubproblems } from "./solver-search";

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

function getDoubleDeepSlotKey(location: LocationCandidate): string | null {
  const sampleLocation = location.groups[0]?.location;
  if (
    !sampleLocation ||
    sampleLocation.locationType !== "rack" ||
    sampleLocation.level === null ||
    sampleLocation.rackingPosition === null
  ) {
    return null;
  }
  return `${sampleLocation.zone}|${sampleLocation.rackingPosition}|${sampleLocation.level}`;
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
          left.location.looseAllowedProducts.has(left.group.productNo))
      ) ? 1 : 0;
      const rightLoose = (
        (right.location.isDeep &&
          right.location.looseAllowedProducts.has(right.group.productNo)) ||
        (right.group.location.locationType === "staging" &&
          right.location.looseAllowedProducts.has(right.group.productNo))
      ) ? 1 : 0;
      return leftLoose - rightLoose;
    });

  for (const { location, group } of orderedGroups) {
      const remainingDemand =
        (evaluation.allocatedByProduct.get(group.productNo) ?? 0) -
        (allocatedByProduct.get(group.productNo) ?? 0);
      if (remainingDemand <= 0) continue;

      const isRestrictedFullPallet =
        !location.looseAllowedProducts.has(group.productNo) &&
        (location.isDeep || group.location.locationType === "staging") &&
        isValidUpp(group.skuUnitQty);
      const qty = isRestrictedFullPallet
        ? Math.min(
            group.availableQty,
            Math.floor(remainingDemand / group.skuUnitQty!) * group.skuUnitQty!,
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
  const selectedLocationMap = new Map<string, LocationCandidate>();
  const consumedByLocationProduct = new Map<string, number>();
  const stagingConsumedByLocationProduct = new Map<string, number>();
  const frontRackAllocatedByProduct = new Map<string, number>();
  const rackAllocatedByProduct = new Map<string, number>();
  const tierProfiles: ExactPickingTierProfile[] = [];
  const remainingByProduct = new Map(
    demand.map((item) => [item.productNo, item.totalQty]),
  );

  const tiers = [...new Set(locations.map((location) => location.tier))].sort((a, b) => a - b);
  const pairedDeepBySlot = new Map<string, LocationCandidate>();
  for (const location of locations) {
    if (!location.isDeep) continue;
    if (location.groups.every((group) => group.location.locationType !== "rack")) continue;
    const slotKey = getDoubleDeepSlotKey(location);
    if (slotKey && !pairedDeepBySlot.has(slotKey)) {
      pairedDeepBySlot.set(slotKey, location);
    }
  }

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

    // Phase 1: Staging (strictly complete pallets only before racks).
    {
      const remainingDemand = demand
        .map((item) => ({
          ...item,
          totalQty: remainingByProduct.get(item.productNo) ?? 0,
        }))
        .filter((item) => item.totalQty > 0);

      if (remainingDemand.length > 0) {
        const stagingLocations = tierLocations.filter((location) =>
          !location.isDeep &&
          location.groups.some((group) => group.location.locationType === "staging") &&
          remainingDemand.some((item) => location.stocks.has(item.productNo)),
        );

        if (stagingLocations.length > 0) {
          const tierStock = new Map<string, number>();
          for (const location of stagingLocations) {
            for (const [productNo, qty] of location.stocks) {
              tierStock.set(productNo, (tierStock.get(productNo) ?? 0) + qty);
            }
          }

          const stagingTargets = remainingDemand
            .map((item) => {
              const availableQty = tierStock.get(item.productNo) ?? 0;
              const upp = getSkuUpp(stagingLocations, item.productNo);
              const targetQty = availableQty < item.totalQty
                ? Math.min(item.totalQty, availableQty)
                : isValidUpp(upp)
                  ? Math.min(Math.floor(item.totalQty / upp) * upp, availableQty)
                  : Math.min(item.totalQty, availableQty);
              return { ...item, totalQty: targetQty };
            })
            .filter((item) => item.totalQty > 0);

          if (stagingTargets.length > 0) {
            recordTierCandidateStats(tierProfile, stagingLocations, remainingDemand, demand);
            const selectedStagingLocations = findMinimumCoveringLocationsDecomposed(
              stagingLocations,
              stagingTargets,
              tierProfile,
              onProgress,
            );
            const actualAllocated = consumeSelectedSubpassLocations(
              selectedStagingLocations,
              stagingTargets,
              stagingConsumedByLocationProduct,
              selectedLocationMap,
            );
            for (const item of stagingTargets) {
              const allocatedQty = actualAllocated.get(item.productNo) ?? 0;
              if (allocatedQty <= 0) continue;
              remainingByProduct.set(
                item.productNo,
                Math.max(0, (remainingByProduct.get(item.productNo) ?? 0) - allocatedQty),
              );
            }
          }
        }
      }
    }

    // Phase 2: Rack selection in 3 strict sub-passes per tier:
    // (a) Full pallets across rack levels 1-5 (consolidate same rack column when tied).
    // (b) Loose/remainder qty strictly from Level 1 racks in this tier.
    // (c) Loose/remainder fallback from Level 2+ racks only after Level 1 in this tier is exhausted.
    const tierFrontRackLocations = tierLocations.filter((location) =>
      !location.isDeep &&
      location.groups.some((group) => group.location.locationType === "rack"),
    );

    const consumePairedDeepFullPallets = (): void => {
      const selectedFrontLocations = [...selectedLocationMap.values()].filter(
        (location) =>
          !location.isDeep &&
          location.groups.some((group) => group.location.locationType === "rack"),
      );
      if (selectedFrontLocations.length === 0 || pairedDeepBySlot.size === 0) return;

      for (const frontLoc of selectedFrontLocations) {
        const slotKey = getDoubleDeepSlotKey(frontLoc);
        if (!slotKey) continue;
        const deepSource = pairedDeepBySlot.get(slotKey);
        if (!deepSource) continue;

        const [deepRemaining] = buildRemainingLocationCandidates(
          [deepSource],
          consumedByLocationProduct,
        );
        if (!deepRemaining) continue;

        for (const productNo of frontLoc.stocks.keys()) {
          const remainingDemand = remainingByProduct.get(productNo) ?? 0;
          if (remainingDemand <= 0) continue;
          const deepAvail = deepRemaining.stocks.get(productNo) ?? 0;
          if (deepAvail <= 0) continue;
          const upp = deepRemaining.groups.find(
            (group) => group.productNo === productNo && isValidUpp(group.skuUnitQty),
          )?.skuUnitQty;
          if (!isValidUpp(upp)) continue;

          const deepFullQty = Math.min(
            Math.floor(deepAvail / upp) * upp,
            Math.floor(remainingDemand / upp) * upp,
          );
          if (deepFullQty <= 0) continue;

          const deepAllocated = consumeSelectedSubpassLocations(
            [deepRemaining],
            [{ productNo, totalQty: deepFullQty, byShipment: [] }],
            consumedByLocationProduct,
            selectedLocationMap,
          );
          const takenQty = deepAllocated.get(productNo) ?? 0;
          if (takenQty <= 0) continue;
          remainingByProduct.set(
            productNo,
            Math.max(0, (remainingByProduct.get(productNo) ?? 0) - takenQty),
          );
          rackAllocatedByProduct.set(
            productNo,
            (rackAllocatedByProduct.get(productNo) ?? 0) + takenQty,
          );
        }
      }
    };

    const runRackSubpass = (
      levelFilter: ((level: number) => boolean) | undefined,
      mode: "full" | "loose",
    ): void => {
      const remainingDemand = demand
        .map((item) => ({
          ...item,
          totalQty: remainingByProduct.get(item.productNo) ?? 0,
        }))
        .filter((item) => item.totalQty > 0);
      if (remainingDemand.length === 0 || tierFrontRackLocations.length === 0) return;

      const availableCandidates = buildRemainingLocationCandidates(
        tierFrontRackLocations,
        consumedByLocationProduct,
        levelFilter,
      );
      const relevantCandidates = availableCandidates.filter((location) =>
        remainingDemand.some((item) => location.stocks.has(item.productNo)),
      );
      if (relevantCandidates.length === 0) return;

      // For full-pallet selection, combine each front Double-Deep bay with the
      // full-pallet stock of its exact paired deep slot (same zone/pos/level)
      // so the solver empties front + deep together before opening another rack.
      const realFrontByLocationNo = new Map(
        relevantCandidates.map((location) => [location.locationNo, location]),
      );
      const searchCandidates =
        mode === "full" && pairedDeepBySlot.size > 0
          ? relevantCandidates.map((frontLoc) => {
              const slotKey = getDoubleDeepSlotKey(frontLoc);
              const deepSource = slotKey ? pairedDeepBySlot.get(slotKey) : undefined;
              if (!deepSource) return frontLoc;
              const [deepRemaining] = buildRemainingLocationCandidates(
                [deepSource],
                consumedByLocationProduct,
              );
              if (!deepRemaining) return frontLoc;

              const combinedStocks = new Map(frontLoc.stocks);
              let hasPairedDeepBonus = false;
              for (const item of remainingDemand) {
                const frontQty = frontLoc.stocks.get(item.productNo) ?? 0;
                if (frontQty <= 0) continue;
                const deepAvail = deepRemaining.stocks.get(item.productNo) ?? 0;
                if (deepAvail <= 0) continue;
                const upp = deepRemaining.groups.find(
                  (group) => group.productNo === item.productNo && isValidUpp(group.skuUnitQty),
                )?.skuUnitQty;
                if (!isValidUpp(upp)) continue;
                const frontFullQty = Math.floor(frontQty / upp) * upp;
                if (frontFullQty <= 0) continue;
                const deepFullQty = Math.floor(deepAvail / upp) * upp;
                if (deepFullQty <= 0) continue;
                combinedStocks.set(item.productNo, frontQty + deepFullQty);
                hasPairedDeepBonus = true;
              }
              return hasPairedDeepBonus ? { ...frontLoc, stocks: combinedStocks } : frontLoc;
            })
          : relevantCandidates;

      const tierStock = new Map<string, number>();
      for (const location of searchCandidates) {
        for (const [productNo, qty] of location.stocks) {
          tierStock.set(productNo, (tierStock.get(productNo) ?? 0) + qty);
        }
      }

      const subpassTargets = remainingDemand
        .map((item) => {
          const availableQty = tierStock.get(item.productNo) ?? 0;
          if (availableQty <= 0) return { ...item, totalQty: 0 };
          const maxAssignable = Math.min(item.totalQty, availableQty);
          if (mode === "full") {
            const upp = getSkuUpp(tierFrontRackLocations, item.productNo);
            const targetQty = isValidUpp(upp)
              ? Math.floor(maxAssignable / upp) * upp
              : maxAssignable;
            return { ...item, totalQty: targetQty };
          }
          return { ...item, totalQty: maxAssignable };
        })
        .filter((item) => item.totalQty > 0);
      if (subpassTargets.length === 0) return;

      recordTierCandidateStats(tierProfile, searchCandidates, remainingDemand, demand);
      const selectedSearchLocations = findMinimumCoveringLocationsDecomposed(
        searchCandidates,
        subpassTargets,
        tierProfile,
        onProgress,
        mode === "full",
      );
      const selectedRackLocations = selectedSearchLocations.map(
        (location) => realFrontByLocationNo.get(location.locationNo) ?? location,
      );
      const actualAllocated = consumeSelectedSubpassLocations(
        selectedRackLocations,
        subpassTargets,
        consumedByLocationProduct,
        selectedLocationMap,
      );
      for (const item of subpassTargets) {
        const allocatedQty = actualAllocated.get(item.productNo) ?? 0;
        if (allocatedQty <= 0) continue;
        remainingByProduct.set(
          item.productNo,
          Math.max(0, (remainingByProduct.get(item.productNo) ?? 0) - allocatedQty),
        );
        frontRackAllocatedByProduct.set(
          item.productNo,
          (frontRackAllocatedByProduct.get(item.productNo) ?? 0) + allocatedQty,
        );
        rackAllocatedByProduct.set(
          item.productNo,
          (rackAllocatedByProduct.get(item.productNo) ?? 0) + allocatedQty,
        );
      }

      // Immediately pull full pallets from paired deep slots behind newly opened front bays.
      consumePairedDeepFullPallets();
    };

    runRackSubpass(undefined, "full");
    runRackSubpass((level) => level === 1, "loose");
    runRackSubpass((level) => level >= 2, "loose");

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
  const remainingFrontStockByProduct = new Map(
    demand.map((item) => [
      item.productNo,
      Math.max(
        0,
        (rackAvailableByProductForDeep.get(item.productNo) ?? 0) -
          (frontRackAllocatedByProduct.get(item.productNo) ?? 0),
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
      remainingDemand.some((item) => location.stocks.has(item.productNo)),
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
      true,
    );
    const actualDeepAllocated = consumeSelectedSubpassLocations(
      selectedDeepLocations,
      deepTargets,
      consumedByLocationProduct,
      selectedLocationMap,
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

  // Rule 4: Staging loose stock (or remaining unallocated staging stock when
  // demand < UPP and zero rack stock exists) is a strict last resort: every
  // eligible rack location (front + deep) must have been consumed for that SKU.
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

  const stagingSkipRemaining = new Map(stagingConsumedByLocationProduct);
  const looseStagingByLocation = new Map<string, LocationCandidate>();
  for (const group of input.stockGroups) {
    if (
      group.location.locationType !== "staging" ||
      !requiredProducts.has(group.productNo) ||
      !Number.isFinite(group.availableQty) ||
      group.availableQty <= 0 ||
      !isValidUpp(group.skuUnitQty)
    ) continue;

    const rackAvailable = rackAvailableByProduct.get(group.productNo) ?? 0;
    const rackAllocated = rackAllocatedByProduct.get(group.productNo) ?? 0;
    if (rackAllocated < rackAvailable) continue;

    const key = locationProductKey(group.locationNo, group.productNo);
    const skipQty = stagingSkipRemaining.get(key) ?? 0;
    const skippedFromGroup = Math.min(group.availableQty, skipQty);
    stagingSkipRemaining.set(key, Math.max(0, skipQty - skippedFromGroup));

    const unallocatedQty = group.availableQty - skippedFromGroup;
    const remainingDemand = remainingByProduct.get(group.productNo) ?? 0;
    const allowedQty = Math.min(unallocatedQty, remainingDemand);
    if (allowedQty <= 0) continue;

    const sources = sliceGroupSources(group.sources, skippedFromGroup, allowedQty);
    if (sources.length === 0) continue;

    const tier = getLocationTier(group.location, input.mainPairIndex);
    if (tier === null) continue;

    const looseGroup = { ...group, availableQty: allowedQty, sources };
    let candidate = looseStagingByLocation.get(group.locationNo);
    if (!candidate) {
      candidate = {
        locationNo: group.locationNo,
        rackKey: getRackKey(group.location),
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
    const looseCandidates = [...looseStagingByLocation.values()];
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
      const actualLooseAllocated = consumeSelectedSubpassLocations(
        selectedLooseLocations,
        fallbackDemand,
        stagingConsumedByLocationProduct,
        selectedLocationMap,
      );
      tierProfiles.push(fallbackProfile);
      for (const item of fallbackDemand) {
        const allocatedQty = actualLooseAllocated.get(item.productNo) ?? 0;
        remainingByProduct.set(item.productNo, Math.max(0, item.totalQty - allocatedQty));
      }
    }
  }

  const resultBuildStartedAt = performance.now();
  const uniqueSelectedLocations = [...selectedLocationMap.values()];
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
