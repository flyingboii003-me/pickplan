export interface MasterLotRecord {
  lotNo: string;
  productionDate: string;
  expiryDate: string;
}

export interface MasterLotUpsertSummary {
  addedCount: number;
  updatedCount: number;
  totalCount: number;
}
