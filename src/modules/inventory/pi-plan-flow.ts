import type { IndexedImportRow } from "@/modules/import";
import type { WmsInventoryRow } from "@/types";

export interface AllocationLike {
  productNo: string;
  locationNo: string;
  qty: number;
}

export interface ReviewWithDraftRows {
  draftRows: readonly AllocationLike[];
}

export function makeSkuLocationKey(productNo: string, locationNo: string): string {
  return `${productNo.trim()}::${locationNo.trim().toUpperCase()}`;
}

/**
 * Menghitung total PI Plan Qty hasil reservasi dari seluruh draft rekomendasi
 * picking yang disimpan (termasuk hasil ubah manual admin).
 */
export function calculateReservedPiPlanBySkuLocation(
  reviews: readonly ReviewWithDraftRows[],
): Map<string, number> {
  const reserved = new Map<string, number>();

  for (const review of reviews) {
    for (const row of review.draftRows) {
      const qty = Number.isFinite(row.qty) && row.qty > 0 ? row.qty : 0;
      if (qty <= 0) continue;
      const key = makeSkuLocationKey(row.productNo, row.locationNo);
      reserved.set(key, (reserved.get(key) ?? 0) + qty);
    }
  }

  return reserved;
}

/**
 * Menerapkan reservasi PI Plan Qty ke baris WMS secara real-time:
 * - PI Plan Qty efektif = PI Plan Qty WMS + reservasi dari rekomendasi tersimpan.
 * - Available Qty efektif = Remain Qty - PI Plan Qty efektif (minimal 0).
 *
 * Baris asli tidak dimutasi.
 */
export function applyPiPlanToWmsRows(
  rows: readonly WmsInventoryRow[],
  reservedBySkuLocation: Map<string, number>,
): WmsInventoryRow[] {
  if (reservedBySkuLocation.size === 0) {
    return rows.map((row) => ({ ...row }));
  }

  const remainingToDeduct = new Map(reservedBySkuLocation);

  return rows.map((row) => {
    const key = makeSkuLocationKey(row.productNo, row.locationNo);
    const pendingReservation = remainingToDeduct.get(key) ?? 0;

    const basePiPlanQty =
      typeof row.piPlanQty === "number" && Number.isFinite(row.piPlanQty)
        ? Math.max(0, row.piPlanQty)
        : 0;
    const baseAvailableQty =
      typeof row.availableQty === "number" && Number.isFinite(row.availableQty)
        ? Math.max(0, row.availableQty)
        : 0;
    const baseRemainQty =
      typeof row.remainQty === "number" && Number.isFinite(row.remainQty)
        ? row.remainQty
        : baseAvailableQty + basePiPlanQty;

    if (pendingReservation <= 0 || baseAvailableQty <= 0) {
      return {
        ...row,
        piPlanQty: basePiPlanQty,
        remainQty: baseRemainQty,
        availableQty: Math.max(0, baseRemainQty - basePiPlanQty),
      };
    }

    const deducted = Math.min(pendingReservation, baseAvailableQty);
    remainingToDeduct.set(key, pendingReservation - deducted);

    const effectivePiPlanQty = basePiPlanQty + deducted;
    const effectiveAvailableQty = Math.max(0, baseRemainQty - effectivePiPlanQty);

    return {
      ...row,
      piPlanQty: effectivePiPlanQty,
      remainQty: baseRemainQty,
      availableQty: effectiveAvailableQty,
    };
  });
}

export function applyPiPlanToWmsEntries(
  entries: readonly IndexedImportRow<WmsInventoryRow>[],
  reservedBySkuLocation: Map<string, number>,
): IndexedImportRow<WmsInventoryRow>[] {
  const effectiveRows = applyPiPlanToWmsRows(
    entries.map((entry) => entry.data),
    reservedBySkuLocation,
  );
  return entries.map((entry, index) => ({
    ...entry,
    data: effectiveRows[index],
  }));
}
