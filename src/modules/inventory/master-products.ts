import type { WmsInventoryRow } from "@/types";

export interface MasterProductSummary {
  productNo: string;
  productName: string;
  skuUnitQty?: number;
  totalAvailableQty: number;
  totalRemainQty: number;
  locationCount: number;
  lotCount: number;
  grades: string[];
  states: string[];
  zones: string[];
  rowCount: number;
}

function normalizePositiveUpp(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  const rounded = Math.round(value);
  if (Math.abs(value - rounded) < 1e-9 && rounded > 0) {
    return rounded;
  }
  return value;
}

/**
 * Aggregates unique SKUs/Products registered in active Stock WMS rows.
 * Keys are normalized uppercase so inconsistent casing maps to one product row.
 */
export function buildMasterProducts(
  wmsRows: readonly { data: WmsInventoryRow }[],
  wmsUppMap?: ReadonlyMap<string, number>,
): MasterProductSummary[] {
  interface MutableProduct {
    productNo: string;
    productName: string;
    skuUnitQty?: number;
    totalAvailableQty: number;
    totalRemainQty: number;
    locations: Set<string>;
    lots: Set<string>;
    grades: Set<string>;
    states: Set<string>;
    zones: Set<string>;
    rowCount: number;
  }

  const bySku = new Map<string, MutableProduct>();

  for (const entry of wmsRows) {
    const row = entry.data;
    const rawProductNo = row.productNo.trim();
    if (!rawProductNo) continue;

    const skuKey = rawProductNo.toUpperCase();
    let agg = bySku.get(skuKey);
    if (!agg) {
      const fromMap = wmsUppMap?.get(skuKey) ?? wmsUppMap?.get(rawProductNo);
      agg = {
        productNo: rawProductNo,
        productName: row.productName.trim(),
        skuUnitQty: normalizePositiveUpp(fromMap ?? row.skuUnitQty),
        totalAvailableQty: 0,
        totalRemainQty: 0,
        locations: new Set<string>(),
        lots: new Set<string>(),
        grades: new Set<string>(),
        states: new Set<string>(),
        zones: new Set<string>(),
        rowCount: 0,
      };
      bySku.set(skuKey, agg);
    }

    if (!agg.productName && row.productName.trim()) {
      agg.productName = row.productName.trim();
    }
    if (agg.skuUnitQty === undefined) {
      const rowUpp = normalizePositiveUpp(row.skuUnitQty);
      if (rowUpp !== undefined) {
        agg.skuUnitQty = rowUpp;
      }
    }

    const availableQty = Number.isFinite(row.availableQty) ? row.availableQty : 0;
    const remainQty =
      typeof row.remainQty === "number" && Number.isFinite(row.remainQty)
        ? row.remainQty
        : availableQty;

    agg.totalAvailableQty += availableQty;
    agg.totalRemainQty += remainQty;
    agg.rowCount += 1;

    const locationNo = row.locationNo.trim().toUpperCase();
    if (locationNo) agg.locations.add(locationNo);

    const lotNo = row.lotNo?.trim().toUpperCase();
    if (lotNo) agg.lots.add(lotNo);

    const grade = row.productGrade.trim();
    if (grade) agg.grades.add(grade);

    const state = row.productState.trim();
    if (state) agg.states.add(state);

    const zone = row.zoneNo?.trim().toUpperCase();
    if (zone) agg.zones.add(zone);
  }

  return Array.from(bySku.values())
    .map<MasterProductSummary>((agg) => ({
      productNo: agg.productNo,
      productName: agg.productName,
      skuUnitQty: agg.skuUnitQty,
      totalAvailableQty: agg.totalAvailableQty,
      totalRemainQty: agg.totalRemainQty,
      locationCount: agg.locations.size,
      lotCount: agg.lots.size,
      grades: [...agg.grades].sort((a, b) => a.localeCompare(b)),
      states: [...agg.states].sort((a, b) => a.localeCompare(b)),
      zones: [...agg.zones].sort((a, b) => a.localeCompare(b)),
      rowCount: agg.rowCount,
    }))
    .sort((a, b) =>
      a.productNo.localeCompare(b.productNo, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    );
}
