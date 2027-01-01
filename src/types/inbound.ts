export type InboundStatus = "planned" | "gr_completed" | "putaway_completed";

export interface PlanInboundRow {
  roNo: string;
  customerNo?: string;
  customerName: string;
  productNo: string;
  productName: string;
  qty: number;
  skuUnitQty?: number;
  planDate?: string;
  sender?: string;
  ajuRaNo?: string;
  containerNo?: string;
  sealNo?: string;
  policeNo?: string;
}

export interface InboundGrPalletLine {
  palletId: string;
  productNo: string;
  productName: string;
  qty: number;
  upp?: number;
  lotNo: string;
  productionDate: string;
  expiryDate: string;
  palletNo: string;
  remark: string;
  received: boolean;
  locationNo: string;
}

export interface InboundPlanHeaderMeta {
  planDate: string;
  sender: string;
  ajuRaNo: string;
  containerNo: string;
  sealNo: string;
  policeNo: string;
  entryTime: string;
  unloadStartTime: string;
  unloadEndTime: string;
  grTime: string;
  shift: string;
}

export interface InboundPlanRecord extends InboundPlanHeaderMeta {
  id: string;
  roNo: string;
  customerNo: string;
  customerName: string;
  status: InboundStatus;
  skuCount: number;
  totalQty: number;
  palletCount: number;
  putawayPalletCount: number;
  rowCount: number;
  rows: Array<{ rowNumber: number; data: PlanInboundRow }>;
  grLines: InboundGrPalletLine[];
  grCompletedAt?: string;
  putawayCompletedAt?: string;
  updatedByUsername: string;
  createdAt: string;
  updatedAt: string;
}
