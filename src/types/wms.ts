export interface WmsInventoryRow {
  locationNo: string;
  productNo: string;
  productName: string;
  availableQty: number;
  productGrade: string;
  productState: string;
  remainQty?: number;
  piPlanQty?: number;
  pwPlanQty?: number;
  invenNo?: string;
  lotNo?: string;
  palletNo?: string;
  remark?: string;
  zoneNo?: string;
  productionDate?: string;
  expiryDate?: string;
  skuUnitQty?: number;
}

export interface ParsedLocation {
  raw: string;
  locationType: "rack" | "staging";
  zone: string;
  rackingPosition: number | null;
  level: number | null;
  stagingArea?: "A" | "B" | "C";
  stagingPosition: string | null;
  isDoubleDeep: boolean;
  isDeep: boolean;
}

export interface StockSourceDetail {
  invenNo?: string;
  lotNo?: string;
  palletNo?: string;
  productionDate?: string;
  expiryDate?: string;
  availableQty: number;
  remark?: string;
}

export interface EligibleStockGroup {
  productNo: string;
  productName: string;
  locationNo: string;
  location: ParsedLocation;
  availableQty: number;
  skuUnitQty?: number;
  sources: StockSourceDetail[];
}
