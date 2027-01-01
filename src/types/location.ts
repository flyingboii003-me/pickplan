export interface MasterLocationRecord {
  locationNo: string;
  locationType: string;
  zoneNo: string;
}

export interface MasterLocationUpsertSummary {
  addedCount: number;
  updatedCount: number;
  totalCount: number;
}
