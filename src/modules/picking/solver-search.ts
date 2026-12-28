import { compareEvaluations, evaluateLocations } from "./solver-candidates";
import type {
  DemandItem,
  ExactPickingSearchProgress,
  ExactPickingTierProfile,
  LocationCandidate,
} from "./solver-types";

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
  preferSameRack = false,
  preferredRackKeys?: ReadonlySet<string>,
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

  // Rule 1: For full-pallet selection, prefer reusing rack columns already chosen
  // by earlier components/SKUs in this tier when achieving the minimum location count.
  if (preferSameRack && preferredRackKeys && preferredRackKeys.size > 0) {
    const preferredCandidates = candidates.filter((candidate) =>
      preferredRackKeys.has(candidate.rackKey),
    );
    if (preferredCandidates.length > 0) {
      const otherCandidates = candidates.filter(
        (candidate) => !preferredRackKeys.has(candidate.rackKey),
      );
      const preferredQty = preferredCandidates
        .slice(0, minimumLocationCount)
        .reduce((sum, item) => sum + (item.stocks.get(demand.productNo) ?? 0), 0);
      if (preferredCandidates.length >= minimumLocationCount && preferredQty >= targetQty) {
        const chosen = preferredCandidates
          .slice(0, minimumLocationCount);
        const selectedSet = new Set(chosen);
        profile.feasibleSolutions += 1;
        profile.searchMs += performance.now() - startedAt;
        return locations.filter((location) => selectedSet.has(location));
      }
      if (preferredCandidates.length < minimumLocationCount) {
        const maxPreferredTake = Math.min(preferredCandidates.length, minimumLocationCount);
        const neededOthers = minimumLocationCount - maxPreferredTake;
        const bestCombined = [
          ...preferredCandidates.slice(0, maxPreferredTake),
          ...otherCandidates.slice(0, neededOthers),
        ];
        const combinedQty = bestCombined.reduce(
          (sum, item) => sum + (item.stocks.get(demand.productNo) ?? 0),
          0,
        );
        if (combinedQty >= targetQty) {
          const selectedSet = new Set(bestCombined);
          profile.feasibleSolutions += 1;
          profile.searchMs += performance.now() - startedAt;
          return locations.filter((location) => selectedSet.has(location));
        }
      }
    }
  }

  // Rule 1: For full-pallet selection, prefer consolidating multiple levels (1-5)
  // within the same rack column when it achieves the minimum location count.
  if (preferSameRack && minimumLocationCount >= 2) {
    const byRack = new Map<string, LocationCandidate[]>();
    for (const candidate of candidates) {
      const group = byRack.get(candidate.rackKey);
      if (group) group.push(candidate);
      else byRack.set(candidate.rackKey, [candidate]);
    }
    let bestSameRack: LocationCandidate[] | null = null;
    let bestSameRackLevel = Number.MAX_SAFE_INTEGER;
    let bestSameRackPos = Number.MAX_SAFE_INTEGER;
    for (const rackLocations of byRack.values()) {
      if (rackLocations.length < minimumLocationCount) continue;
      const top = rackLocations.slice(0, minimumLocationCount);
      const topQty = top.reduce(
        (sum, item) => sum + (item.stocks.get(demand.productNo) ?? 0),
        0,
      );
      if (topQty < targetQty) continue;
      // Pick lowest-level combination inside this rack that still covers targetQty.
      const sortedByLevel = [...rackLocations].sort(
        (a, b) =>
          a.level - b.level ||
          (b.stocks.get(demand.productNo) ?? 0) - (a.stocks.get(demand.productNo) ?? 0),
      );
      let chosen = top;
      for (const forced of sortedByLevel) {
        const others = rackLocations
          .filter((item) => item !== forced)
          .slice(0, minimumLocationCount - 1);
        const qty =
          (forced.stocks.get(demand.productNo) ?? 0) +
          others.reduce((sum, item) => sum + (item.stocks.get(demand.productNo) ?? 0), 0);
        if (qty >= targetQty) {
          chosen = [forced, ...others];
          break;
        }
      }
      const lowestLevel = chosen.reduce((min, item) => Math.min(min, item.level), Number.MAX_SAFE_INTEGER);
      const lowestPos = chosen.reduce((min, item) => Math.min(min, item.rackingPosition), Number.MAX_SAFE_INTEGER);
      if (
        !bestSameRack ||
        lowestLevel < bestSameRackLevel ||
        (lowestLevel === bestSameRackLevel && lowestPos < bestSameRackPos)
      ) {
        bestSameRack = chosen;
        bestSameRackLevel = lowestLevel;
        bestSameRackPos = lowestPos;
      }
    }
    if (bestSameRack) {
      const selectedSet = new Set(bestSameRack);
      profile.feasibleSolutions += 1;
      profile.searchMs += performance.now() - startedAt;
      return locations.filter((location) => selectedSet.has(location));
    }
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

export function findMinimumCoveringLocationsDecomposed(
  locations: LocationCandidate[],
  demand: DemandItem[],
  profile: ExactPickingTierProfile,
  onProgress?: (progress: ExactPickingSearchProgress) => void,
  preferSameRack = false,
): LocationCandidate[] {
  const components = decomposePickingSubproblems(locations, demand);
  if (components.length === 0) return [];
  if (components.length === 1) {
    return findMinimumCoveringLocations(
      components[0].locations,
      components[0].demand,
      profile,
      onProgress,
      preferSameRack,
    );
  }

  const orderedComponents = preferSameRack
    ? [...components].sort(
        (left, right) =>
          left.locations.length - right.locations.length ||
          left.demand.length - right.demand.length,
      )
    : components;
  const selectedRackKeys = new Set<string>();
  const combinedByLocation = new Map<string, LocationCandidate>();
  for (const component of orderedComponents) {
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
      preferSameRack,
      preferSameRack ? selectedRackKeys : undefined,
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
      selectedRackKeys.add(location.rackKey);
    }
  }

  return [...combinedByLocation.values()];
}

function findMinimumCoveringLocations(
  locations: LocationCandidate[],
  demand: DemandItem[],
  profile: ExactPickingTierProfile,
  onProgress?: (progress: ExactPickingSearchProgress) => void,
  preferSameRack = false,
  preferredRackKeys?: ReadonlySet<string>,
): LocationCandidate[] {
  if (locations.length === 0 || demand.length === 0) return [];
  if (demand.length === 1) {
    return findMinimumCoveringLocationsSingleSku(
      locations,
      demand[0],
      profile,
      preferSameRack,
      preferredRackKeys,
    );
  }

  const hasSharedRackKeys =
    preferSameRack &&
    (new Set(locations.map((location) => location.rackKey)).size < locations.length ||
      Boolean(preferredRackKeys && locations.some((location) => preferredRackKeys.has(location.rackKey))));
  const effectivePreferSameRack = preferSameRack && hasSharedRackKeys;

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

    const greedyRackKeys = new Set(greedyLocations.map((item) => item.rackKey));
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

      const bestLoc = bestIndex >= 0 ? locations[bestIndex] : null;
      const locationSameRack =
        effectivePreferSameRack &&
        (greedyRackKeys.has(location.rackKey) || Boolean(preferredRackKeys?.has(location.rackKey)));
      const bestSameRack =
        effectivePreferSameRack &&
        bestLoc !== null &&
        (greedyRackKeys.has(bestLoc.rackKey) || Boolean(preferredRackKeys?.has(bestLoc.rackKey)));
      if (
        gain > bestGain ||
        (gain === bestGain && gain > 0 && bestLoc !== null && (
          (locationSameRack !== bestSameRack && locationSameRack) ||
          (locationSameRack === bestSameRack && (
            location.level < bestLoc.level ||
            (location.level === bestLoc.level &&
              location.rackingPosition < bestLoc.rackingPosition)
          ))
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
      if (compareEvaluations(current, bestEvaluation, totalDemandQty, effectivePreferSameRack) < 0) {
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
      const currentRackKeys = new Set(selected.map((location) => location.rackKey));
      const currentDistinctRackCount = currentRackKeys.size;
      if (effectivePreferSameRack && currentDistinctRackCount > bestEvaluation.distinctRackCount) {
        profile.tieBreakPruned += 1;
        return;
      }

      const canBeatOnRackCount =
        effectivePreferSameRack && currentDistinctRackCount < bestEvaluation.distinctRackCount;
      if (!canBeatOnRackCount) {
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
    }

    if (!pivotCandidates || pivotCandidates.length === 0) return;

    const pivotSku = pivotProductNo;
    const selectedRackKeys = effectivePreferSameRack
      ? new Set(selected.map((location) => location.rackKey))
      : null;
    pivotCandidates.sort((leftIndex, rightIndex) => {
      const leftQty = locations[leftIndex].stocks.get(pivotSku ?? "") ?? 0;
      const rightQty = locations[rightIndex].stocks.get(pivotSku ?? "") ?? 0;
      const leftSame =
        selectedRackKeys?.has(locations[leftIndex].rackKey) ||
        preferredRackKeys?.has(locations[leftIndex].rackKey)
          ? 1
          : 0;
      const rightSame =
        selectedRackKeys?.has(locations[rightIndex].rackKey) ||
        preferredRackKeys?.has(locations[rightIndex].rackKey)
          ? 1
          : 0;
      return (
        rightQty - leftQty ||
        rightSame - leftSame ||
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
