import type {
  ClusterScore,
  EligibleStockGroup,
  PickingAllocation,
  SkuDemandGap,
} from "@/types";
import type { AggregatedSkuDemand } from "@/modules/shipment/shipment-planner";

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

export interface LocationCandidate {
  locationNo: string;
  rackKey: string;
  tier: number;
  level: number;
  rackingPosition: number;
  isDeep: boolean;
  looseAllowedProducts: Set<string>;
  stocks: Map<string, number>;
  groups: EligibleStockGroup[];
}

export interface DemandItem {
  productNo: string;
  totalQty: number;
  byShipment: AggregatedSkuDemand["byShipment"];
}

export interface CandidateEvaluation {
  locations: LocationCandidate[];
  allocatedByProduct: Map<string, number>;
  allocatedQty: number;
  locationCount: number;
  distinctRackCount: number;
  lowestLevel: number;
  lowestRackingPosition: number;
}

export interface ExactPickingSearchProgress {
  visitedNodes: number;
  candidateLocations: number;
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

export interface GlobalExactPickingProgress {
  mainPairIndex: number;
  completedMainPairs: number;
  totalMainPairs: number;
  phase: "starting" | "searching" | "completed";
  visitedNodes: number;
  candidateLocations: number;
}
