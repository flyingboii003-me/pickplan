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
}

export interface ParsedLocation {
  raw: string;
  zone: string;
  rackingPosition: number;
  level: number;
  isDoubleDeep: boolean;
  isDeep: boolean;
}

export interface StockSourceDetail {
  invenNo?: string;
  lotNo?: string;
  palletNo?: string;
  availableQty: number;
  remark?: string;
}

export interface EligibleStockGroup {
  productNo: string;
  productName: string;
  locationNo: string;
  location: ParsedLocation;
  availableQty: number;
  sources: StockSourceDetail[];
}
