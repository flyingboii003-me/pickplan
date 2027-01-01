import type { EligibleStockGroup, StockSourceDetail, WmsInventoryRow } from "@/types";
import { parseLocationNo } from "@/modules/validation";

export const ELIGIBLE_PRODUCT_STATE = "Normal";
export const ELIGIBLE_PRODUCT_GRADE = "(200) Finished Goods";

export interface StockProcessingResult {
  eligibleGroups: EligibleStockGroup[];
  eligibleRowCount: number;
  ineligibleRowCount: number;
  invalidLocationRowCount: number;
  totalEligibleQty: number;
}

export function isEligibleStockRow(row: WmsInventoryRow): boolean {
  const state = row.productState.trim();
  const grade = row.productGrade.trim();
  return (
    state === ELIGIBLE_PRODUCT_STATE &&
    grade === ELIGIBLE_PRODUCT_GRADE &&
    Number.isFinite(row.availableQty) &&
    row.availableQty > 0
  );
}

export function buildEligibleStockGroups(rows: WmsInventoryRow[]): StockProcessingResult {
  const groupMap = new Map<string, EligibleStockGroup>();
  let eligibleRowCount = 0;
  let ineligibleRowCount = 0;
  let invalidLocationRowCount = 0;
  let totalEligibleQty = 0;

  for (const row of rows) {
    if (!isEligibleStockRow(row)) {
      ineligibleRowCount += 1;
      continue;
    }

    const parsedLocation = parseLocationNo(row.locationNo);
    if (!parsedLocation) {
      invalidLocationRowCount += 1;
      continue;
    }

    eligibleRowCount += 1;
    totalEligibleQty += row.availableQty;

    const productNo = row.productNo.trim();
    const locationKey =
      parsedLocation.locationType === "staging"
        ? `STG-${parsedLocation.stagingArea}-${parsedLocation.stagingPosition}`
        : [
            parsedLocation.zone,
            parsedLocation.rackingPosition,
            parsedLocation.level,
          ].join("-");
    const key = productNo + "::" + locationKey + (parsedLocation.isDeep ? "D" : "");

    const sourceDetail: StockSourceDetail = {
      invenNo: row.invenNo,
      lotNo: row.lotNo,
      palletNo: row.palletNo,
      productionDate: row.productionDate,
      expiryDate: row.expiryDate,
      availableQty: row.availableQty,
      remark: row.remark,
    };

    const validSkuUnitQty =
      Number.isInteger(row.skuUnitQty) && (row.skuUnitQty ?? 0) > 0
        ? row.skuUnitQty
        : undefined;
    const existing = groupMap.get(key);
    if (existing) {
      existing.availableQty += row.availableQty;
      existing.sources.push(sourceDetail);
      if (existing.skuUnitQty !== validSkuUnitQty) existing.skuUnitQty = undefined;
    } else {
      groupMap.set(key, {
        productNo,
        productName: row.productName.trim(),
        locationNo: parsedLocation.raw,
        location: parsedLocation,
        availableQty: row.availableQty,
        skuUnitQty: validSkuUnitQty,
        sources: [sourceDetail],
      });
    }
  }

  return {
    eligibleGroups: Array.from(groupMap.values()),
    eligibleRowCount,
    ineligibleRowCount,
    invalidLocationRowCount,
    totalEligibleQty,
  };
}
