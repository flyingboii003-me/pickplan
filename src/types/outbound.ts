export interface PlanOutboundRow {
  contactOrderNo: string;
  customerNo: string;
  customerName: string;
  productNo: string;
  qty: number;
  contactOrderType?: string;
  etd?: string;
  dueDate?: string;
  invenOwnership?: string;
  productGrade?: string;
  productState?: string;
}

export type ShipmentMode = "single" | "multi";

export interface ShipmentItemDemand {
  contactOrderNo: string;
  productNo: string;
  qty: number;
}

export interface ShipmentSummary {
  contactOrderNo: string;
  customerNo: string;
  customerName: string;
  skuCount: number;
  totalQty: number;
  items: ShipmentItemDemand[];
}
