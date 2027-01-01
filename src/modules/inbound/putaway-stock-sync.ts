import type { IndexedImportRow } from "@/modules/import";
import { parseLocationNo } from "@/modules/validation";
import type { InboundGrPalletLine, WmsInventoryRow } from "@/types";

export interface PutawayStockSyncSummary {
  hasStockChange: boolean;
  changedPalletCount: number;
  addedQty: number;
  removedQty: number;
  addedRowCount: number;
  updatedRowCount: number;
}

export interface PutawayStockSyncResult extends PutawayStockSyncSummary {
  nextWmsRows: IndexedImportRow<WmsInventoryRow>[];
  updatedLines: InboundGrPalletLine[];
}

function normalizeUpper(value?: string): string {
  return (value ?? "").trim().toUpperCase();
}

function exactKey(row: {
  productNo: string;
  locationNo: string;
  lotNo?: string;
  palletNo?: string;
  productionDate?: string;
  expiryDate?: string;
}): string {
  return [
    normalizeUpper(row.productNo),
    normalizeUpper(row.locationNo),
    normalizeUpper(row.lotNo),
    normalizeUpper(row.palletNo),
    (row.productionDate ?? "").trim(),
    (row.expiryDate ?? "").trim(),
  ].join("|");
}

function skuLocationKey(productNo: string, locationNo: string): string {
  return `${normalizeUpper(productNo)}|${normalizeUpper(locationNo)}`;
}

function normalizePositiveQty(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value);
}

function renumberRows(
  rows: IndexedImportRow<WmsInventoryRow>[],
): IndexedImportRow<WmsInventoryRow>[] {
  return rows.map((entry, idx) => ({
    ...entry,
    rowNumber: idx + 2,
  }));
}

/**
 * Applies Putaway pallet locations to active Stock WMS rows using delta tracking
 * (`wmsSyncedLocationNo`, `wmsSyncedQty`). Re-saving unchanged pallet lines is a
 * strict no-op, while editing a location or qty safely moves/adjusts stock.
 */
export function applyPutawayLinesToWmsRows(
  existingRows: readonly IndexedImportRow<WmsInventoryRow>[],
  grLines: readonly InboundGrPalletLine[],
  options: {
    roNo: string;
    zoneByLocation?: ReadonlyMap<string, string>;
    nowIso?: string;
  },
): PutawayStockSyncResult {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const workingRows: IndexedImportRow<WmsInventoryRow>[] = existingRows.map(
    (entry) => ({
      ...entry,
      data: { ...entry.data },
    }),
  );

  let changedPalletCount = 0;
  let addedQty = 0;
  let removedQty = 0;
  let addedRowCount = 0;
  let updatedRowCount = 0;

  function findRowIndexForSubtract(
    line: InboundGrPalletLine,
    prevLocationNo: string,
  ): number {
    const targetExact = exactKey({
      productNo: line.productNo,
      locationNo: prevLocationNo,
      lotNo: line.lotNo,
      palletNo: line.palletNo,
      productionDate: line.productionDate,
      expiryDate: line.expiryDate,
    });
    const exactIdx = workingRows.findIndex(
      (entry) => exactKey(entry.data) === targetExact,
    );
    if (exactIdx !== -1) return exactIdx;

    const targetFallback = skuLocationKey(line.productNo, prevLocationNo);
    return workingRows.findIndex(
      (entry) =>
        skuLocationKey(entry.data.productNo, entry.data.locationNo) ===
        targetFallback,
    );
  }

  function findRowIndexForAdd(
    line: InboundGrPalletLine,
    nextLocationNo: string,
  ): number {
    const targetExact = exactKey({
      productNo: line.productNo,
      locationNo: nextLocationNo,
      lotNo: line.lotNo,
      palletNo: line.palletNo,
      productionDate: line.productionDate,
      expiryDate: line.expiryDate,
    });
    return workingRows.findIndex((entry) => exactKey(entry.data) === targetExact);
  }

  const updatedLines: InboundGrPalletLine[] = grLines.map((line) => {
    const nextLoc = normalizeUpper(line.locationNo);
    const nextQty = nextLoc ? normalizePositiveQty(line.qty) : 0;
    const prevLoc = normalizeUpper(line.wmsSyncedLocationNo);
    const prevQty = prevLoc ? normalizePositiveQty(line.wmsSyncedQty) : 0;

    if (nextLoc === prevLoc && nextQty === prevQty) {
      return { ...line, locationNo: nextLoc };
    }

    changedPalletCount += 1;

    // 1. Roll back previous synced delta if any
    if (prevLoc && prevQty > 0) {
      let remainingToRemove = prevQty;
      while (remainingToRemove > 0) {
        const idx = findRowIndexForSubtract(line, prevLoc);
        if (idx === -1) break;
        const rowData = workingRows[idx].data;
        const currentAvail = normalizePositiveQty(rowData.availableQty);
        const currentRemain =
          typeof rowData.remainQty === "number" &&
          Number.isFinite(rowData.remainQty)
            ? Math.max(0, Math.round(rowData.remainQty))
            : currentAvail;
        const deductBase = Math.max(currentAvail, currentRemain);
        if (deductBase <= 0) {
          workingRows.splice(idx, 1);
          continue;
        }
        const deduct = Math.min(deductBase, remainingToRemove);
        const nextAvail = Math.max(0, currentAvail - deduct);
        const nextRemain = Math.max(0, currentRemain - deduct);
        remainingToRemove -= deduct;
        removedQty += deduct;

        if (nextAvail === 0 && nextRemain === 0) {
          workingRows.splice(idx, 1);
        } else {
          workingRows[idx] = {
            ...workingRows[idx],
            data: {
              ...rowData,
              availableQty: nextAvail,
              remainQty: nextRemain,
            },
          };
          updatedRowCount += 1;
        }
      }
    }

    // 2. Apply new putaway qty to target location
    if (nextLoc && nextQty > 0) {
      const existingIdx = findRowIndexForAdd(line, nextLoc);
      const inferredZone =
        options.zoneByLocation?.get(nextLoc) ??
        parseLocationNo(nextLoc)?.zone ??
        undefined;

      if (existingIdx !== -1) {
        const current = workingRows[existingIdx].data;
        const currentRemain =
          typeof current.remainQty === "number" &&
          Number.isFinite(current.remainQty)
            ? current.remainQty
            : current.availableQty;
        workingRows[existingIdx] = {
          ...workingRows[existingIdx],
          data: {
            ...current,
            productName: current.productName.trim() || line.productName.trim(),
            availableQty: current.availableQty + nextQty,
            remainQty: currentRemain + nextQty,
            skuUnitQty: current.skuUnitQty ?? line.upp,
            zoneNo: current.zoneNo?.trim() || inferredZone,
          },
        };
        updatedRowCount += 1;
      } else {
        const newRow: WmsInventoryRow = {
          locationNo: nextLoc,
          productNo: line.productNo.trim(),
          productName: line.productName.trim(),
          availableQty: nextQty,
          remainQty: nextQty,
          productGrade: "A",
          productState: "Good",
          ...(line.lotNo.trim() ? { lotNo: line.lotNo.trim() } : {}),
          ...(line.palletNo.trim() ? { palletNo: line.palletNo.trim() } : {}),
          ...(line.productionDate.trim()
            ? { productionDate: line.productionDate.trim() }
            : {}),
          ...(line.expiryDate.trim()
            ? { expiryDate: line.expiryDate.trim() }
            : {}),
          ...(typeof line.upp === "number" && line.upp > 0
            ? { skuUnitQty: line.upp }
            : {}),
          ...(inferredZone ? { zoneNo: inferredZone } : {}),
          remark: line.remark.trim() || `Putaway RO ${options.roNo}`,
        };
        workingRows.push({
          rowNumber: workingRows.length + 2,
          data: newRow,
          raw: {},
        });
        addedRowCount += 1;
      }
      addedQty += nextQty;

      return {
        ...line,
        locationNo: nextLoc,
        wmsSyncedLocationNo: nextLoc,
        wmsSyncedQty: nextQty,
        wmsSyncedAt: nowIso,
      };
    }

    // Location cleared: remove sync tracking
    return {
      ...line,
      locationNo: "",
      wmsSyncedLocationNo: undefined,
      wmsSyncedQty: undefined,
      wmsSyncedAt: undefined,
    };
  });

  const hasStockChange =
    changedPalletCount > 0 && (addedQty > 0 || removedQty > 0);

  return {
    hasStockChange,
    changedPalletCount,
    addedQty,
    removedQty,
    addedRowCount,
    updatedRowCount,
    nextWmsRows: hasStockChange ? renumberRows(workingRows) : [...existingRows],
    updatedLines,
  };
}
