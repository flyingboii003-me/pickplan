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

export function buildWmsUppMap(
  wmsRows: readonly { data: Pick<WmsInventoryRow, "productNo" | "skuUnitQty"> }[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const entry of wmsRows) {
    const productNo = entry.data.productNo.trim();
    const upp = entry.data.skuUnitQty;
    if (productNo && Number.isInteger(upp) && (upp ?? 0) > 0 && !map.has(productNo)) {
      map.set(productNo, upp as number);
    }
  }
  return map;
}

export function resolveInboundUpp(
  productNo: string,
  rowUpp: number | undefined,
  wmsUppMap?: ReadonlyMap<string, number>,
): number | undefined {
  if (typeof rowUpp === "number" && Number.isInteger(rowUpp) && rowUpp > 0) {
    return rowUpp;
  }
  const fromWms = wmsUppMap?.get(productNo.trim());
  if (typeof fromWms === "number" && Number.isInteger(fromWms) && fromWms > 0) {
    return fromWms;
  }
  return undefined;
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
