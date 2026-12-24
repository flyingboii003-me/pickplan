import type { ParsedLocation, StockSourceDetail } from "./wms";

export interface ZonePair {
  pairIndex: number;
  zones: readonly [string, string];
}

export interface CoverageInput {
  requiredSkuCount: number;
  skuWithEligibleStockInCluster: number;
  totalDemandQty: number;
  demandCoveredByClusterQty: number;
}

export interface ClusterScoreInput {
  pairIndex: number;
  coverage: CoverageInput;
  minimumLocations: number;
  alternativeLocations: number;
}

export interface ClusterScore {
  skuCoverage: number;
  quantityCoverage: number;
  coverageScore: number;
  zoneDistanceScore: number;
  locationEfficiencyScore: number;
  finalScore: number;
}

export interface PickingAllocation {
  contactOrderNo: string;
  productNo: string;
  productName: string;
  locationNo: string;
  location: ParsedLocation;
  qty: number;
  sources: StockSourceDetail[];
}

export interface SkuDemandGap {
  productNo: string;
  requiredQty: number;
  allocatedQty: number;
  shortageQty: number;
}
