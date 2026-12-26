import type { CoverageInput, ClusterScore, ParsedLocation, ZonePair } from "@/types";

export const ZONE_PAIRS: readonly ZonePair[] = [
  { pairIndex: 1, zones: ["NK", "NL"] },
  { pairIndex: 2, zones: ["NM", "NN"] },
  { pairIndex: 3, zones: ["NO", "NP"] },
  { pairIndex: 4, zones: ["NQ", "NR"] },
  { pairIndex: 5, zones: ["NS", "NT"] },
  { pairIndex: 6, zones: ["LN", "KN"] },
  { pairIndex: 7, zones: ["JN", "IN"] },
  { pairIndex: 8, zones: ["HN", "GN"] },
  { pairIndex: 9, zones: ["FN", "EN"] },
] as const;

export const DN_ZONE = "DN";
export const DN_PAIR_INDEX = 9;
export const MIN_SKU_BEFORE_EXPANSION = 3;

export const STAGING_AREA_PAIR_INDEX: Record<"A" | "B" | "C", number> = {
  A: 1, // Terdekat dengan Staging Outbound (setara NK-NL)
  B: 4, // Membentang NQ-KN, terdekat dengan NQ-NR
  C: 6, // Terdekat dengan Staging Inbound, berhadapan LN-GN (setara LN-KN)
};

export function getPairIndex(zone: string): number | null {
  const normalized = zone.trim().toUpperCase();
  if (normalized === DN_ZONE) return DN_PAIR_INDEX;
  return ZONE_PAIRS.find(({ zones }) => zones.includes(normalized))?.pairIndex ?? null;
}

export function getLocationPairIndex(location: ParsedLocation): number | null {
  if (location.locationType === "staging") {
    const area =
      location.stagingArea ??
      (/^STG-([ABC])-/i.exec(location.raw)?.[1]?.toUpperCase() as
        | "A"
        | "B"
        | "C"
        | undefined);
    return area ? STAGING_AREA_PAIR_INDEX[area] : null;
  }

  return getPairIndex(location.zone);
}

export function getZoneCluster(pairIndex: number): string[] {
  const center = ZONE_PAIRS.findIndex((pair) => pair.pairIndex === pairIndex);
  if (center < 0) return [];
  return ZONE_PAIRS
    .slice(Math.max(0, center - 1), Math.min(ZONE_PAIRS.length, center + 2))
    .flatMap(({ zones }) => [...zones]);
}

export function shouldExpandZoneSearch(distinctRequiredSkusWithStock: number): boolean {
  return distinctRequiredSkusWithStock < MIN_SKU_BEFORE_EXPANSION;
}

export function calculateClusterScore(input: {
  pairIndex: number;
  coverage: CoverageInput;
  minimumLocations: number;
  alternativeLocations: number;
}): ClusterScore {
  const { coverage, pairIndex, minimumLocations, alternativeLocations } = input;
  const safeRatio = (numerator: number, denominator: number) =>
    denominator > 0 ? Math.min(1, Math.max(0, numerator / denominator)) : 0;
  const skuCoverage = safeRatio(
    coverage.skuWithEligibleStockInCluster,
    coverage.requiredSkuCount,
  );
  const quantityCoverage = safeRatio(
    coverage.demandCoveredByClusterQty,
    coverage.totalDemandQty,
  );
  const coverageScore = 0.5 * skuCoverage + 0.5 * quantityCoverage;
  const zoneDistanceScore = Math.max(0, Math.min(1, (10 - (pairIndex - 1)) / 10));
  const locationEfficiencyScore = safeRatio(minimumLocations, alternativeLocations);
  return {
    skuCoverage,
    quantityCoverage,
    coverageScore,
    zoneDistanceScore,
    locationEfficiencyScore,
    finalScore:
      0.5 * coverageScore +
      0.25 * zoneDistanceScore +
      0.25 * locationEfficiencyScore,
  };
}

export interface AllocationTieBreak {
  locationCount: number;
  lowestLevel: number;
  lowestRackingPosition: number;
}

export function compareAllocationTieBreak(
  left: AllocationTieBreak,
  right: AllocationTieBreak,
): number {
  return (
    left.locationCount - right.locationCount ||
    left.lowestLevel - right.lowestLevel ||
    left.lowestRackingPosition - right.lowestRackingPosition
  );
}
