import type {
  InboundGrPalletLine,
  InboundPlanRecord,
  PlanInboundRow,
  WmsInventoryRow,
} from "@/types";

export interface InboundSkuAggregate {
  productNo: string;
  productName: string;
  totalQty: number;
  upp?: number;
}

export interface UnloadingSheetItem {
  no: number;
  productNo: string;
  productName: string;
  totalQty: number;
  upp?: number;
  fullPalletCount: number;
  remainderQty: number;
  palletCount: number;
  lotSummary: string;
  expirySummary: string;
  tallyColumns: number;
  tallyRows: number;
}

export interface PutawayFormPalletRow {
  rowNo: number;
  productNo: string;
  productName: string;
  qty: number;
  lotNo: string;
  productionDate: string;
  expiryDate: string;
  palletNo: string;
  toLocation: string;
}

export interface PutawayFormSkuGroup {
  productNo: string;
  productName: string;
  upp?: number;
  totalQty: number;
  rows: PutawayFormPalletRow[];
}

function normalizeSkuKey(productNo: string): string {
  return productNo.trim().toUpperCase();
}

function normalizePositiveUpp(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  const rounded = Math.round(value);
  if (Math.abs(value - rounded) < 1e-9 && rounded > 0) {
    return rounded;
  }
  return undefined;
}

/**
 * Builds a SKU -> UPP (SKU Unit Qty) lookup map from active WMS Inventory rows.
 * Keys are normalized uppercase. When a SKU appears on multiple rack locations,
 * the most frequent valid positive integer SKU Unit Qty is chosen.
 */
export function buildWmsUppMap(
  wmsRows: readonly { data: Pick<WmsInventoryRow, "productNo" | "skuUnitQty"> }[],
): Map<string, number> {
  const countsBySku = new Map<string, Map<number, number>>();

  for (const entry of wmsRows) {
    const skuKey = normalizeSkuKey(entry.data.productNo);
    const upp = normalizePositiveUpp(entry.data.skuUnitQty);
    if (!skuKey || upp === undefined) continue;

    let freq = countsBySku.get(skuKey);
    if (!freq) {
      freq = new Map<number, number>();
      countsBySku.set(skuKey, freq);
    }
    freq.set(upp, (freq.get(upp) ?? 0) + 1);
  }

  const map = new Map<string, number>();
  for (const [skuKey, freq] of countsBySku.entries()) {
    let bestUpp: number | undefined;
    let bestCount = -1;
    for (const [upp, count] of freq.entries()) {
      if (count > bestCount || (count === bestCount && (bestUpp === undefined || upp > bestUpp))) {
        bestUpp = upp;
        bestCount = count;
      }
    }
    if (bestUpp !== undefined) {
      map.set(skuKey, bestUpp);
    }
  }
  return map;
}

export function resolveInboundUpp(
  productNo: string,
  rowUpp: number | undefined,
  wmsUppMap?: ReadonlyMap<string, number>,
): number | undefined {
  const normalizedRowUpp = normalizePositiveUpp(rowUpp);
  if (normalizedRowUpp !== undefined) {
    return normalizedRowUpp;
  }
  const trimmed = productNo.trim();
  const fromWms = wmsUppMap?.get(trimmed.toUpperCase()) ?? wmsUppMap?.get(trimmed);
  return normalizePositiveUpp(fromWms);
}

/**
 * Splits a SKU total carton quantity into full-pallet rows using UPP
 * plus one trailing remainder row when qty is not evenly divisible.
 */
export function splitQtyByUpp(totalQty: number, upp?: number): number[] {
  if (!Number.isFinite(totalQty) || totalQty <= 0) return [];
  if (typeof upp !== "number" || !Number.isInteger(upp) || upp <= 0) {
    return [totalQty];
  }

  const fullPallets = Math.floor(totalQty / upp);
  const remainder = totalQty - fullPallets * upp;
  const result: number[] = [];

  for (let i = 0; i < fullPallets; i += 1) {
    result.push(upp);
  }
  if (remainder > 0) {
    result.push(remainder);
  }
  return result.length > 0 ? result : [totalQty];
}

export function aggregateInboundPlanSkus(
  rows: readonly PlanInboundRow[],
  wmsUppMap?: ReadonlyMap<string, number>,
): InboundSkuAggregate[] {
  const bySku = new Map<string, InboundSkuAggregate>();

  for (const row of rows) {
    const productNo = row.productNo.trim();
    if (!productNo || !Number.isFinite(row.qty) || row.qty <= 0) continue;
    const resolvedUpp = resolveInboundUpp(productNo, row.skuUnitQty, wmsUppMap);
    const existing = bySku.get(productNo);
    if (existing) {
      existing.totalQty += row.qty;
      if (!existing.productName && row.productName.trim()) {
        existing.productName = row.productName.trim();
      }
      if (existing.upp === undefined && resolvedUpp !== undefined) {
        existing.upp = resolvedUpp;
      }
    } else {
      bySku.set(productNo, {
        productNo,
        productName: row.productName.trim() || productNo,
        totalQty: row.qty,
        upp: resolvedUpp,
      });
    }
  }

  return Array.from(bySku.values());
}

export function buildInboundPalletDraftLines(
  rows: readonly PlanInboundRow[],
  wmsUppMap?: ReadonlyMap<string, number>,
): InboundGrPalletLine[] {
  const skus = aggregateInboundPlanSkus(rows, wmsUppMap);
  const lines: InboundGrPalletLine[] = [];
  let seq = 1;

  for (const sku of skus) {
    const palletQtys = splitQtyByUpp(sku.totalQty, sku.upp);
    for (const qty of palletQtys) {
      lines.push({
        palletId: `pal-${seq}`,
        productNo: sku.productNo,
        productName: sku.productName,
        qty,
        upp: sku.upp,
        lotNo: "",
        productionDate: "",
        expiryDate: "",
        palletNo: "",
        remark: "",
        received: false,
        locationNo: "",
      });
      seq += 1;
    }
  }

  return lines;
}

export function buildUnloadingSheetItems(
  plan: Pick<InboundPlanRecord, "rows" | "grLines">,
  wmsUppMap?: ReadonlyMap<string, number>,
): UnloadingSheetItem[] {
  const skus = aggregateInboundPlanSkus(
    plan.rows.map((entry) => entry.data),
    wmsUppMap,
  );
  const grBySku = new Map<string, InboundGrPalletLine[]>();
  for (const line of plan.grLines) {
    const list = grBySku.get(line.productNo);
    if (list) list.push(line);
    else grBySku.set(line.productNo, [line]);
  }

  const TALLY_COLUMNS = 6;
  const MIN_TALLY_ROWS = 6;

  return skus.map((sku, index) => {
    const grLines = grBySku.get(sku.productNo) ?? [];
    const effectiveUpp =
      sku.upp ?? grLines.find((line) => typeof line.upp === "number" && line.upp > 0)?.upp;
    const palletQtys = splitQtyByUpp(sku.totalQty, effectiveUpp);
    const fullPalletCount =
      typeof effectiveUpp === "number" && effectiveUpp > 0
        ? Math.floor(sku.totalQty / effectiveUpp)
        : 0;
    const remainderQty =
      typeof effectiveUpp === "number" && effectiveUpp > 0
        ? sku.totalQty - fullPalletCount * effectiveUpp
        : sku.totalQty;
    const lots = [
      ...new Set(grLines.map((line) => line.lotNo.trim()).filter(Boolean)),
    ];
    const expiries = [
      ...new Set(grLines.map((line) => line.expiryDate.trim()).filter(Boolean)),
    ];
    const tallyRows = Math.max(
      MIN_TALLY_ROWS,
      Math.ceil(Math.max(palletQtys.length, 1) / TALLY_COLUMNS),
    );

    return {
      no: index + 1,
      productNo: sku.productNo,
      productName: sku.productName,
      totalQty: sku.totalQty,
      upp: effectiveUpp,
      fullPalletCount,
      remainderQty,
      palletCount: palletQtys.length,
      lotSummary: lots.join(", "),
      expirySummary: expiries.join(", "),
      tallyColumns: TALLY_COLUMNS,
      tallyRows,
    };
  });
}

/**
 * Builds grouped pallet rows for the Putaway Form PDF.
 * Prefers saved GR lines when present so entered lots, edited quantities,
 * and assigned putaway locations are reflected directly on the printed form.
 */
export function buildPutawayFormGroups(
  plan: Pick<InboundPlanRecord, "rows" | "grLines">,
  wmsUppMap?: ReadonlyMap<string, number>,
): PutawayFormSkuGroup[] {
  const sourceLines: InboundGrPalletLine[] =
    plan.grLines.length > 0
      ? plan.grLines
      : buildInboundPalletDraftLines(
          plan.rows.map((entry) => entry.data),
          wmsUppMap,
        );

  const grouped = new Map<string, PutawayFormSkuGroup>();

  for (const line of sourceLines) {
    const productNo = line.productNo.trim();
    if (!productNo) continue;

    let group = grouped.get(productNo);
    if (!group) {
      group = {
        productNo,
        productName: line.productName.trim() || productNo,
        upp: resolveInboundUpp(productNo, line.upp, wmsUppMap),
        totalQty: 0,
        rows: [],
      };
      grouped.set(productNo, group);
    }

    const rowNo = group.rows.length + 1;
    group.totalQty += Number.isFinite(line.qty) ? line.qty : 0;
    group.rows.push({
      rowNo,
      productNo,
      productName: line.productName.trim() || group.productName,
      qty: line.qty,
      lotNo: line.lotNo.trim(),
      productionDate: line.productionDate.trim(),
      expiryDate: line.expiryDate.trim(),
      palletNo: line.palletNo.trim(),
      toLocation: line.locationNo.trim(),
    });
  }

  return Array.from(grouped.values());
}

export function getInboundStatusLabel(status: InboundPlanRecord["status"]): string {
  if (status === "putaway_completed") return "Putaway Selesai";
  if (status === "gr_completed") return "GR Selesai";
  return "Plan Inbound";
}
