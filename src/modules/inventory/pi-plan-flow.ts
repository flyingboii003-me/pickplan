import type { IndexedImportRow } from "@/modules/import";
import type { EligibleStockGroup, StockSourceDetail, WmsInventoryRow } from "@/types";
import { buildEligibleStockGroups } from "./stock-eligibility";

export interface AllocationLike {
  productNo: string;
  locationNo: string;
  qty: number;
  sources?: readonly StockSourceDetail[];
}

export type ReservationStatusFilter = "active" | "completed" | "released";

export interface ReviewWithDraftRows {
  draftRows: readonly AllocationLike[];
  reservationStatus?: ReservationStatusFilter;
}

export function normalizeReviewReservationStatus(
  status?: ReservationStatusFilter,
): ReservationStatusFilter {
  if (status === "completed") return "completed";
  if (status === "released") return "released";
  return "active";
}

export function isReviewReservationActive(
  review: Pick<ReviewWithDraftRows, "reservationStatus">,
): boolean {
  return normalizeReviewReservationStatus(review.reservationStatus) === "active";
}

export function isReviewStockImpactActive(
  review: Pick<ReviewWithDraftRows, "reservationStatus">,
): boolean {
  return normalizeReviewReservationStatus(review.reservationStatus) !== "released";
}

export function makeSkuLocationKey(productNo: string, locationNo: string): string {
  return `${productNo.trim()}::${locationNo.trim().toUpperCase()}`;
}

function getSourceIdentity(
  source: Pick<StockSourceDetail, "invenNo" | "lotNo" | "palletNo">,
): string | null {
  const invenNo = source.invenNo?.trim().toUpperCase();
  if (invenNo) return `INVEN:${invenNo}`;
  const lotNo = source.lotNo?.trim().toUpperCase();
  if (lotNo) return `LOT:${lotNo}`;
  const palletNo = source.palletNo?.trim().toUpperCase();
  if (palletNo) return `PALLET:${palletNo}`;
  return null;
}

function matchesSourceIdentity(row: WmsInventoryRow, identity: string): boolean {
  if (identity.startsWith("INVEN:")) {
    return (row.invenNo?.trim().toUpperCase() ?? "") === identity.slice(6);
  }
  if (identity.startsWith("LOT:")) {
    return (row.lotNo?.trim().toUpperCase() ?? "") === identity.slice(4);
  }
  if (identity.startsWith("PALLET:")) {
    return (row.palletNo?.trim().toUpperCase() ?? "") === identity.slice(7);
  }
  return false;
}

function normalizeBaseQuantities(row: WmsInventoryRow): {
  basePiPlanQty: number;
  baseAvailableQty: number;
  baseRemainQty: number;
} {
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
  return { basePiPlanQty, baseAvailableQty, baseRemainQty };
}

function applyDeductionToRow(
  row: WmsInventoryRow,
  activeDeducted: number,
  completedDeducted = 0,
): WmsInventoryRow {
  const { basePiPlanQty, baseAvailableQty, baseRemainQty } = normalizeBaseQuantities(row);
  if ((activeDeducted <= 0 && completedDeducted <= 0) || baseAvailableQty <= 0) {
    return {
      ...row,
      piPlanQty: basePiPlanQty,
      remainQty: baseRemainQty,
      availableQty: baseAvailableQty,
    };
  }

  // 1) Status "completed" (Selesai): barang sudah diambil fisik sebelum WMS baru diunggah,
  //    sehingga memotong Remain Qty & Available Qty tanpa menambah PI Plan Qty.
  const actualCompleted = Math.min(Math.max(0, completedDeducted), baseAvailableQty);
  const remainAfterCompleted = Math.max(0, baseRemainQty - actualCompleted);
  const availableAfterCompleted = Math.max(0, baseAvailableQty - actualCompleted);

  // 2) Status "active" (Aktif): masih rencana picking,
  //    sehingga menambah PI Plan Qty & memotong Available Qty tanpa memotong Remain Qty.
  const actualActive = Math.min(Math.max(0, activeDeducted), availableAfterCompleted);
  const effectivePiPlanQty = basePiPlanQty + actualActive;
  const effectiveAvailableQty = Math.min(
    Math.max(0, availableAfterCompleted - actualActive),
    Math.max(0, remainAfterCompleted - effectivePiPlanQty),
  );

  return {
    ...row,
    piPlanQty: effectivePiPlanQty,
    remainQty: remainAfterCompleted,
    availableQty: effectiveAvailableQty,
  };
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
    if (!isReviewReservationActive(review)) continue;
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
 * - Available Qty efektif dibatasi agar tidak melebihi Remain Qty - PI Plan Qty
 *   maupun Available Qty asli (saat ada hold lain seperti PW Plan Qty).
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
    const { baseAvailableQty } = normalizeBaseQuantities(row);

    if (pendingReservation <= 0 || baseAvailableQty <= 0) {
      return applyDeductionToRow(row, 0);
    }

    const deducted = Math.min(pendingReservation, baseAvailableQty);
    remainingToDeduct.set(key, pendingReservation - deducted);
    return applyDeductionToRow(row, deducted);
  });
}

/**
 * Menerapkan dampak stok dari review tersimpan berdasarkan status:
 * - "completed" (Selesai): memotong Remain Qty & Available Qty tanpa menambah PI Plan Qty.
 * - "active" (Aktif): menambah PI Plan Qty & memotong Available Qty tanpa memotong Remain Qty.
 * - "released" (Tersinkron WMS): diabaikan sepenuhnya.
 *
 * Prioritas pencocokan identitas sumber (Inven No → Lot No → Pallet No) dipakai untuk
 * alokasi yang menunjuk satu lot spesifik, lalu fallback ke sisa baris lain di
 * SKU + Location No yang sama. Baris "completed" diproses terlebih dahulu.
 */
export function applyReviewReservationsToWmsRows(
  rows: readonly WmsInventoryRow[],
  reviews: readonly ReviewWithDraftRows[],
): WmsInventoryRow[] {
  const rowCompletedDeductions = rows.map(() => 0);
  const rowActiveDeductions = rows.map(() => 0);
  const rowRemainingAvailable = rows.map(
    (row) => normalizeBaseQuantities(row).baseAvailableQty,
  );
  const rowIndicesByKey = new Map<string, number[]>();

  rows.forEach((row, index) => {
    const key = makeSkuLocationKey(row.productNo, row.locationNo);
    const list = rowIndicesByKey.get(key);
    if (list) list.push(index);
    else rowIndicesByKey.set(key, [index]);
  });

  const applyPhase = (
    targetReviews: readonly ReviewWithDraftRows[],
    deductions: number[],
  ) => {
    const genericPendingByKey = new Map<string, number>();

    for (const review of targetReviews) {
      for (const alloc of review.draftRows) {
        const qty = Number.isFinite(alloc.qty) && alloc.qty > 0 ? alloc.qty : 0;
        if (qty <= 0) continue;

        const key = makeSkuLocationKey(alloc.productNo, alloc.locationNo);
        const candidateIndices = rowIndicesByKey.get(key);
        if (!candidateIndices || candidateIndices.length === 0) continue;

        let remaining = qty;
        const singleIdentity =
          alloc.sources && alloc.sources.length === 1
            ? getSourceIdentity(alloc.sources[0])
            : null;

        if (singleIdentity) {
          for (const rowIndex of candidateIndices) {
            if (remaining <= 0) break;
            if (!matchesSourceIdentity(rows[rowIndex], singleIdentity)) continue;
            const take = Math.min(remaining, rowRemainingAvailable[rowIndex]);
            if (take > 0) {
              deductions[rowIndex] += take;
              rowRemainingAvailable[rowIndex] -= take;
              remaining -= take;
            }
          }
        }

        if (remaining > 0) {
          genericPendingByKey.set(key, (genericPendingByKey.get(key) ?? 0) + remaining);
        }
      }
    }

    for (const [key, pendingQty] of genericPendingByKey.entries()) {
      const candidateIndices = rowIndicesByKey.get(key) ?? [];
      let remaining = pendingQty;
      for (const rowIndex of candidateIndices) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, rowRemainingAvailable[rowIndex]);
        if (take > 0) {
          deductions[rowIndex] += take;
          rowRemainingAvailable[rowIndex] -= take;
          remaining -= take;
        }
      }
    }
  };

  const completedReviews = reviews.filter(
    (review) => normalizeReviewReservationStatus(review.reservationStatus) === "completed",
  );
  const activeReviews = reviews.filter(
    (review) => normalizeReviewReservationStatus(review.reservationStatus) === "active",
  );

  applyPhase(completedReviews, rowCompletedDeductions);
  applyPhase(activeReviews, rowActiveDeductions);

  return rows.map((row, index) =>
    applyDeductionToRow(row, rowActiveDeductions[index], rowCompletedDeductions[index]),
  );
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

export function applyReviewReservationsToWmsEntries(
  entries: readonly IndexedImportRow<WmsInventoryRow>[],
  reviews: readonly ReviewWithDraftRows[],
): IndexedImportRow<WmsInventoryRow>[] {
  const effectiveRows = applyReviewReservationsToWmsRows(
    entries.map((entry) => entry.data),
    reviews,
  );
  return entries.map((entry, index) => ({
    ...entry,
    data: effectiveRows[index],
  }));
}

/**
 * Menghitung pool stok eligible saat mengedit sebuah review:
 * memakai stok WMS aktif dikurangi reservasi seluruh review LAIN (agar tidak
 * terjadi double-booking antar review maupun double-deduction review sendiri).
 * Snapshot lama hanya dipakai sebagai fallback bila WMS kosong atau suatu
 * kombinasi SKU + Lokasi sudah tidak ada sama sekali di batch WMS terbaru.
 */
export function resolveReviewEligibleGroups(params: {
  liveWmsRows: readonly WmsInventoryRow[];
  otherReviews: readonly ReviewWithDraftRows[];
  snapshotGroups: readonly EligibleStockGroup[];
}): EligibleStockGroup[] {
  const { liveWmsRows, otherReviews, snapshotGroups } = params;
  if (liveWmsRows.length === 0) {
    return [...snapshotGroups];
  }

  const liveKeys = new Set(
    liveWmsRows.map((row) => makeSkuLocationKey(row.productNo, row.locationNo)),
  );
  const liveEffectiveRows = applyReviewReservationsToWmsRows(liveWmsRows, otherReviews);
  const liveEligibleGroups = buildEligibleStockGroups(liveEffectiveRows).eligibleGroups;

  const fallbackGroups = snapshotGroups.filter(
    (group) => !liveKeys.has(makeSkuLocationKey(group.productNo, group.locationNo)),
  );

  return [...liveEligibleGroups, ...fallbackGroups];
}
