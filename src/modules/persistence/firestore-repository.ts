"use client";

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type DocumentReference,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";
import type { IndexedImportRow } from "@/modules/import";
import {
  chunkArray,
  createReviewDraftRows,
  formatDateKeyDDMMYY,
  formatReviewReferenceCode,
  isReviewDraftModified,
  sanitizeForFirestore,
  toSafeFirestoreId,
  type ReviewAllocationRow,
  type ReviewReservationStatus,
  type SavedReviewRecord,
  type SavedReviewSnapshot,
} from "@/modules/picking";
import {
  getShipmentDeleteAfterIso,
  groupOutboundShipments,
  isCompletedShipmentExpired,
} from "@/modules/shipment";
import type {
  CompletedShipmentInfo,
  EligibleStockGroup,
  PickingAllocation,
  PlanOutboundRow,
  WmsInventoryRow,
} from "@/types";

export const TEAM_ID = "pickplan-main";
const WMS_CHUNK_SIZE = 150;
const ELIGIBLE_CHUNK_SIZE = 100;
const ALLOCATION_CHUNK_SIZE = 150;
const BATCH_WRITE_LIMIT = 40;
const MAX_REVIEWS_LIST = 100;
const MAX_OUTBOUND_ROWS_PER_SHIPMENT = 500;

export interface PersistenceActor {
  uid: string;
  username: string;
}

export interface WmsWorkspaceMeta {
  activeWmsBatchId: string;
  rowCount: number;
  fileName: string;
  updatedByUsername: string;
  updatedAtIso: string;
}

export interface SavedReviewSummary {
  id: string;
  referenceCode: string;
  dateKey: string;
  sequenceNo: number;
  snapshotKey: string;
  customerNo: string;
  customerName: string;
  selectedOrderNos: string[];
  shipmentCount: number;
  totalQty: number;
  locationCount: number;
  mainPairIndex: number;
  clusterZones: string[];
  isModified: boolean;
  reservationStatus: ReviewReservationStatus;
  createdByUsername: string;
  savedAt: string;
  updatedAt: string;
}

function normalizeReservationStatus(value: unknown): ReviewReservationStatus {
  if (value === "completed") return "completed";
  if (value === "released") return "released";
  return "active";
}

export interface OutboundUpsertSummary {
  addedCount: number;
  updatedCount: number;
  totalShipments: number;
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value) {
    return value;
  }
  return new Date().toISOString();
}

function makeBatchId(): string {
  const randomPart = Math.random().toString(36).slice(2, 8);
  return `wms-${Date.now().toString(36)}-${randomPart}`;
}

function makeReviewId(): string {
  const randomPart = Math.random().toString(36).slice(2, 8);
  return `rev-${Date.now().toString(36)}-${randomPart}`;
}

function safeFileName(raw: string | null | undefined, fallback: string): string {
  const trimmed = (raw ?? "").trim();
  return (trimmed || fallback).slice(0, 200);
}

function cleanLimitedText(raw: string | null | undefined, fallback: string, maxLen: number): string {
  const trimmed = (raw ?? "").trim();
  return (trimmed || fallback).slice(0, maxLen);
}

function stripRawRow<T>(entry: IndexedImportRow<T>): { rowNumber: number; data: T } {
  return {
    rowNumber: entry.rowNumber,
    data: sanitizeForFirestore(entry.data),
  };
}

export async function loadActiveWmsDataset(): Promise<{
  rows: IndexedImportRow<WmsInventoryRow>[];
  meta: WmsWorkspaceMeta | null;
}> {
  let stateSnap;
  try {
    stateSnap = await getDoc(doc(db, "workspaceState", "active"));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, "workspaceState/active");
  }

  if (!stateSnap.exists()) {
    return { rows: [], meta: null };
  }

  const stateData = stateSnap.data();
  const activeBatchId = String(stateData.activeWmsBatchId ?? "");
  if (!activeBatchId) {
    return { rows: [], meta: null };
  }

  const chunksPath = `wmsBatches/${activeBatchId}/chunks`;
  let chunksSnap;
  try {
    const q = query(
      collection(db, "wmsBatches", activeBatchId, "chunks"),
      where("teamId", "==", TEAM_ID),
      limit(500),
    );
    chunksSnap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chunksPath);
  }

  const orderedChunkDocs = [...chunksSnap.docs].sort(
    (a, b) => Number(a.data().chunkIndex ?? 0) - Number(b.data().chunkIndex ?? 0),
  );
  const rows: IndexedImportRow<WmsInventoryRow>[] = [];
  for (const chunkDoc of orderedChunkDocs) {
    const chunkRows = chunkDoc.data().rows;
    if (Array.isArray(chunkRows)) {
      for (const entry of chunkRows) {
        const typed = entry as Partial<IndexedImportRow<WmsInventoryRow>> & {
          data: WmsInventoryRow;
        };
        rows.push({
          rowNumber: Number(typed.rowNumber ?? rows.length + 2),
          data: typed.data,
          raw: typed.raw ?? {},
        });
      }
    }
  }

  rows.sort((a, b) => a.rowNumber - b.rowNumber);

  return {
    rows,
    meta: {
      activeWmsBatchId: activeBatchId,
      rowCount: Number(stateData.wmsRowCount ?? rows.length),
      fileName: String(stateData.wmsFileName ?? "WMS Inventory"),
      updatedByUsername: String(stateData.wmsUpdatedByUsername ?? "-"),
      updatedAtIso: timestampToIso(stateData.updatedAt),
    },
  };
}

async function deleteBatchAndChunks(batchId: string): Promise<void> {
  const chunksPath = `wmsBatches/${batchId}/chunks`;
  try {
    const chunksSnap = await getDocs(
      query(
        collection(db, "wmsBatches", batchId, "chunks"),
        where("teamId", "==", TEAM_ID),
        limit(500),
      ),
    );

    const docsToDelete = chunksSnap.docs;
    for (const group of chunkArray(docsToDelete, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const chunkDoc of group) {
        batch.delete(chunkDoc.ref);
      }
      await batch.commit();
    }

    await deleteDoc(doc(db, "wmsBatches", batchId));
  } catch (error) {
    console.warn(`Gagal membersihkan batch WMS lama (${chunksPath}):`, error);
  }
}

/**
 * Atomic WMS stock replacement:
 * 1. Upload new batch chunks under status = "uploading".
 * 2. In one atomic writeBatch, activate the new batch, move workspaceState/active,
 *    and mark the previous batch as "deleting".
 * 3. Delete previous batch chunks & metadata doc in the background.
 */
export async function replaceWmsDatasetAtomically(
  rows: readonly IndexedImportRow<WmsInventoryRow>[],
  fileName: string | null | undefined,
  actor: PersistenceActor,
  onProgress?: (message: string) => void,
): Promise<WmsWorkspaceMeta> {
  if (rows.length > 50_000) {
    throw new Error("Jumlah baris WMS melebihi batas maksimal 50.000 baris.");
  }

  let previousBatchId: string | null = null;
  let stateExists = false;
  try {
    const stateSnap = await getDoc(doc(db, "workspaceState", "active"));
    stateExists = stateSnap.exists();
    if (stateSnap.exists()) {
      const candidatePrevId = String(stateSnap.data().activeWmsBatchId ?? "") || null;
      if (candidatePrevId) {
        const prevSnap = await getDoc(doc(db, "wmsBatches", candidatePrevId));
        if (prevSnap.exists()) {
          previousBatchId = candidatePrevId;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, "workspaceState/active");
  }

  const newBatchId = makeBatchId();
  const normalizedFileName = safeFileName(fileName, "Impor WMS Inventory");
  const rowChunks = chunkArray(rows, WMS_CHUNK_SIZE);
  const batchRef = doc(db, "wmsBatches", newBatchId);

  onProgress?.("Menyimpan batch stok WMS baru...");

  try {
    const initBatch = writeBatch(db);
    initBatch.set(batchRef, {
      teamId: TEAM_ID,
      status: "uploading",
      rowCount: rows.length,
      chunkCount: rowChunks.length,
      fileName: normalizedFileName,
      createdBy: actor.uid,
      createdByUsername: actor.username,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await initBatch.commit();

    for (const [groupIndex, group] of chunkArray(
      rowChunks.map((chunkRows, index) => ({ chunkRows, index })),
      BATCH_WRITE_LIMIT,
    ).entries()) {
      const write = writeBatch(db);
      for (const { chunkRows, index } of group) {
        const chunkRef = doc(db, "wmsBatches", newBatchId, "chunks", `chunk-${index}`);
        write.set(chunkRef, {
          teamId: TEAM_ID,
          chunkIndex: index,
          rowCount: chunkRows.length,
          rows: chunkRows.map((entry) => stripRawRow(entry)),
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }
      await write.commit();
      if (rowChunks.length > 1) {
        onProgress?.(
          `Mengunggah stok WMS... (${Math.min(
            (groupIndex + 1) * BATCH_WRITE_LIMIT,
            rowChunks.length,
          )}/${rowChunks.length} bagian)`,
        );
      }
    }

    onProgress?.("Mengaktifkan batch stok baru...");
    const swapBatch = writeBatch(db);
    swapBatch.update(batchRef, {
      status: "active",
      updatedAt: serverTimestamp(),
    });

    const stateRef = doc(db, "workspaceState", "active");
    if (stateExists) {
      swapBatch.update(stateRef, {
        activeWmsBatchId: newBatchId,
        wmsRowCount: rows.length,
        wmsFileName: normalizedFileName,
        wmsUpdatedBy: actor.uid,
        wmsUpdatedByUsername: actor.username,
        updatedAt: serverTimestamp(),
      });
    } else {
      swapBatch.set(stateRef, {
        teamId: TEAM_ID,
        activeWmsBatchId: newBatchId,
        wmsRowCount: rows.length,
        wmsFileName: normalizedFileName,
        wmsUpdatedBy: actor.uid,
        wmsUpdatedByUsername: actor.username,
        updatedAt: serverTimestamp(),
      });
    }

    if (previousBatchId && previousBatchId !== newBatchId) {
      swapBatch.update(doc(db, "wmsBatches", previousBatchId), {
        status: "deleting",
        updatedAt: serverTimestamp(),
      });
    }

    await swapBatch.commit();
  } catch (error) {
    // Best-effort cleanup of incomplete uploading batch so active stock remains intact.
    await deleteBatchAndChunks(newBatchId);
    handleFirestoreError(error, OperationType.WRITE, `wmsBatches/${newBatchId}`);
  }

  if (previousBatchId && previousBatchId !== newBatchId) {
    onProgress?.("Membersihkan stok WMS lama...");
    await deleteBatchAndChunks(previousBatchId);
  }

  return {
    activeWmsBatchId: newBatchId,
    rowCount: rows.length,
    fileName: normalizedFileName,
    updatedByUsername: actor.username,
    updatedAtIso: new Date().toISOString(),
  };
}

export interface LoadedOutboundDataset {
  rows: IndexedImportRow<PlanOutboundRow>[];
  completedByOrderNo: Record<string, CompletedShipmentInfo>;
  purgedOrderNos: string[];
}

function optionalTimestampToIso(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

export async function loadOutboundDataset(): Promise<LoadedOutboundDataset> {
  try {
    const q = query(
      collection(db, "outboundShipments"),
      where("teamId", "==", TEAM_ID),
      limit(500),
    );
    const snap = await getDocs(q);
    const rows: IndexedImportRow<PlanOutboundRow>[] = [];
    const completedByOrderNo: Record<string, CompletedShipmentInfo> = {};
    const expiredRefs: DocumentReference[] = [];
    const purgedOrderNos: string[] = [];
    const nowMs = Date.now();

    for (const shipmentDoc of snap.docs) {
      const data = shipmentDoc.data();
      const contactOrderNo = String(data.contactOrderNo ?? "").trim();
      const pickedAtIso =
        data.pickingStatus === "completed"
          ? optionalTimestampToIso(data.pickedAt)
          : null;

      if (pickedAtIso && isCompletedShipmentExpired(pickedAtIso, nowMs)) {
        expiredRefs.push(shipmentDoc.ref);
        if (contactOrderNo) purgedOrderNos.push(contactOrderNo);
        continue;
      }

      if (contactOrderNo && pickedAtIso) {
        completedByOrderNo[contactOrderNo] = {
          contactOrderNo,
          pickedAt: pickedAtIso,
          deleteAfter: getShipmentDeleteAfterIso(pickedAtIso),
          reviewId:
            typeof data.pickedReviewId === "string" && data.pickedReviewId
              ? data.pickedReviewId
              : undefined,
          referenceCode:
            typeof data.pickedReviewCode === "string" && data.pickedReviewCode
              ? data.pickedReviewCode
              : undefined,
        };
      }

      const shipmentRows = data.rows;
      if (Array.isArray(shipmentRows)) {
        for (const entry of shipmentRows) {
          rows.push(entry as IndexedImportRow<PlanOutboundRow>);
        }
      }
    }

    if (expiredRefs.length > 0) {
      for (const group of chunkArray(expiredRefs, BATCH_WRITE_LIMIT)) {
        try {
          const deleteBatch = writeBatch(db);
          for (const ref of group) {
            deleteBatch.delete(ref);
          }
          await deleteBatch.commit();
        } catch (cleanupError) {
          console.warn(
            "Gagal menghapus otomatis shipment selesai (>3 hari):",
            cleanupError,
          );
        }
      }
    }

    return {
      rows: rows.map((entry, idx) => ({
        rowNumber: idx + 2,
        data: entry.data,
        raw: entry.raw ?? {},
      })),
      completedByOrderNo,
      purgedOrderNos,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "outboundShipments");
  }
}

/**
 * Upserts Plan Outbound rows grouped by Contact Order No.
 * Existing shipments with different Contact Order No values are preserved.
 */
export async function upsertOutboundShipments(
  rows: readonly IndexedImportRow<PlanOutboundRow>[],
  actor: PersistenceActor,
): Promise<OutboundUpsertSummary> {
  const rowsByOrder = new Map<string, IndexedImportRow<PlanOutboundRow>[]>();
  for (const entry of rows) {
    const orderNo = entry.data.contactOrderNo.trim();
    if (!orderNo) continue;
    const list = rowsByOrder.get(orderNo);
    if (list) list.push(entry);
    else rowsByOrder.set(orderNo, [entry]);
  }

  const orderEntries = [...rowsByOrder.entries()];
  for (const [orderNo, orderRows] of orderEntries) {
    if (orderRows.length > MAX_OUTBOUND_ROWS_PER_SHIPMENT) {
      throw new Error(
        `Shipment ${orderNo} memiliki lebih dari ${MAX_OUTBOUND_ROWS_PER_SHIPMENT} baris.`,
      );
    }
  }

  const existingIds = new Set<string>();
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, "outboundShipments"),
        where("teamId", "==", TEAM_ID),
        limit(500),
      ),
    );
    for (const existingDoc of existingSnap.docs) {
      existingIds.add(existingDoc.id);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "outboundShipments");
  }

  let addedCount = 0;
  let updatedCount = 0;
  const nowSummaryIds = new Set(existingIds);

  try {
    for (const group of chunkArray(orderEntries, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const [contactOrderNo, orderRows] of group) {
        const docId = toSafeFirestoreId(contactOrderNo, "shipment");
        const shipmentSummary = groupOutboundShipments(orderRows.map((item) => item.data))[0];
        const firstRow = orderRows[0].data;
        const customerNo = cleanLimitedText(
          shipmentSummary?.customerNo || firstRow.customerNo,
          "NOCUST",
          64,
        );
        const customerName = cleanLimitedText(
          shipmentSummary?.customerName || firstRow.customerName,
          "Customer",
          160,
        );
        const skuCount = shipmentSummary?.skuCount ?? 0;
        const totalQty =
          shipmentSummary?.totalQty ??
          orderRows.reduce(
            (sum, item) => sum + (Number.isFinite(item.data.qty) ? item.data.qty : 0),
            0,
          );

        const cleanRows = orderRows.map((entry) => stripRawRow(entry));
        const ref = doc(db, "outboundShipments", docId);
        if (existingIds.has(docId)) {
          updatedCount += 1;
          batch.update(ref, {
            customerNo,
            customerName,
            skuCount,
            totalQty,
            rowCount: orderRows.length,
            rows: cleanRows,
            updatedBy: actor.uid,
            updatedByUsername: actor.username,
            updatedAt: serverTimestamp(),
          });
        } else {
          addedCount += 1;
          nowSummaryIds.add(docId);
          batch.set(ref, {
            teamId: TEAM_ID,
            contactOrderNo: contactOrderNo.slice(0, 80),
            customerNo,
            customerName,
            skuCount,
            totalQty,
            rowCount: orderRows.length,
            rows: cleanRows,
            createdBy: actor.uid,
            updatedBy: actor.uid,
            updatedByUsername: actor.username,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "outboundShipments");
  }

  return {
    addedCount,
    updatedCount,
    totalShipments: nowSummaryIds.size,
  };
}

export async function deleteOutboundShipment(contactOrderNo: string): Promise<void> {
  const docId = toSafeFirestoreId(contactOrderNo, "shipment");
  try {
    await deleteDoc(doc(db, "outboundShipments", docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `outboundShipments/${docId}`);
  }
}

export async function markOutboundShipmentsCompleted(
  orderNos: readonly string[],
  reviewInfo: { reviewId: string; referenceCode: string },
  actor: PersistenceActor,
): Promise<Record<string, CompletedShipmentInfo>> {
  const uniqueOrders = [...new Set(orderNos.map((item) => item.trim()).filter(Boolean))];
  if (uniqueOrders.length === 0) return {};

  const nowIso = new Date().toISOString();
  const deleteAfterIso = getShipmentDeleteAfterIso(nowIso);
  const referenceCode = cleanLimitedText(reviewInfo.referenceCode, reviewInfo.reviewId, 260);
  const updated: Record<string, CompletedShipmentInfo> = {};

  try {
    const existingEntries: Array<{ contactOrderNo: string; docId: string }> = [];
    for (const contactOrderNo of uniqueOrders) {
      const docId = toSafeFirestoreId(contactOrderNo, "shipment");
      const snap = await getDoc(doc(db, "outboundShipments", docId));
      if (snap.exists()) {
        existingEntries.push({ contactOrderNo, docId });
      }
    }

    for (const group of chunkArray(existingEntries, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const entry of group) {
        batch.update(doc(db, "outboundShipments", entry.docId), {
          pickingStatus: "completed",
          pickedAt: serverTimestamp(),
          pickedReviewId: reviewInfo.reviewId,
          pickedReviewCode: referenceCode,
          updatedBy: actor.uid,
          updatedByUsername: actor.username,
          updatedAt: serverTimestamp(),
        });
        updated[entry.contactOrderNo] = {
          contactOrderNo: entry.contactOrderNo,
          pickedAt: nowIso,
          deleteAfter: deleteAfterIso,
          reviewId: reviewInfo.reviewId,
          referenceCode,
        };
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, "outboundShipments");
  }

  return updated;
}

export async function reopenOutboundShipments(
  orderNos: readonly string[],
  actor: PersistenceActor,
): Promise<string[]> {
  const uniqueOrders = [...new Set(orderNos.map((item) => item.trim()).filter(Boolean))];
  if (uniqueOrders.length === 0) return [];

  const reopened: string[] = [];
  try {
    const completedEntries: Array<{ contactOrderNo: string; docId: string }> = [];
    for (const contactOrderNo of uniqueOrders) {
      const docId = toSafeFirestoreId(contactOrderNo, "shipment");
      const snap = await getDoc(doc(db, "outboundShipments", docId));
      if (snap.exists() && snap.data().pickingStatus === "completed") {
        completedEntries.push({ contactOrderNo, docId });
      }
    }

    for (const group of chunkArray(completedEntries, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const entry of group) {
        batch.update(doc(db, "outboundShipments", entry.docId), {
          pickingStatus: "pending",
          pickedAt: deleteField(),
          pickedReviewId: deleteField(),
          pickedReviewCode: deleteField(),
          updatedBy: actor.uid,
          updatedByUsername: actor.username,
          updatedAt: serverTimestamp(),
        });
        reopened.push(entry.contactOrderNo);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, "outboundShipments");
  }

  return reopened;
}

export async function loadSavedReviewSummaries(): Promise<SavedReviewSummary[]> {
  try {
    const q = query(
      collection(db, "pickingReviews"),
      where("teamId", "==", TEAM_ID),
      limit(MAX_REVIEWS_LIST),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((reviewDoc) => {
        const data = reviewDoc.data();
        return {
          id: reviewDoc.id,
          referenceCode: String(data.referenceCode ?? reviewDoc.id),
          dateKey: String(data.dateKey ?? ""),
          sequenceNo: Number(data.sequenceNo ?? 1),
          snapshotKey: String(data.snapshotKey ?? ""),
          customerNo: String(data.customerNo ?? ""),
          customerName: String(data.customerName ?? ""),
          selectedOrderNos: Array.isArray(data.selectedOrderNos)
            ? data.selectedOrderNos.map(String)
            : [],
          shipmentCount: Number(data.shipmentCount ?? 0),
          totalQty: Number(data.totalQty ?? 0),
          locationCount: Number(data.locationCount ?? 0),
          mainPairIndex: Number(data.mainPairIndex ?? 1),
          clusterZones: Array.isArray(data.clusterZones)
            ? data.clusterZones.map(String)
            : [],
          isModified: Boolean(data.isModified),
          reservationStatus: normalizeReservationStatus(data.reservationStatus),
          createdByUsername: String(data.createdByUsername ?? "-"),
          savedAt: timestampToIso(data.savedAt),
          updatedAt: timestampToIso(data.updatedAt),
        };
      })
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "pickingReviews");
  }
}

export async function loadSavedReviewDetail(
  reviewId: string,
): Promise<SavedReviewRecord | null> {
  let summarySnap;
  try {
    summarySnap = await getDoc(doc(db, "pickingReviews", reviewId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `pickingReviews/${reviewId}`);
  }
  if (!summarySnap.exists()) return null;

  let payloadSnap;
  try {
    payloadSnap = await getDocs(
      query(
        collection(db, "pickingReviews", reviewId, "payload"),
        where("teamId", "==", TEAM_ID),
        limit(500),
      ),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `pickingReviews/${reviewId}/payload`);
  }

  let metaData: Record<string, unknown> | null = null;
  const origParts: Array<{ index: number; allocations: PickingAllocation[] }> = [];
  const eligibleParts: Array<{ index: number; groups: EligibleStockGroup[] }> = [];
  const draftParts: Array<{ index: number; rows: ReviewAllocationRow[] }> = [];

  for (const partDoc of payloadSnap.docs) {
    const part = partDoc.data();
    const kind = String(part.kind ?? "");
    const partIndex = Number(part.partIndex ?? 0);
    const data = (part.data ?? {}) as Record<string, unknown>;

    if (kind === "meta" && partIndex === 0) {
      metaData = data;
    } else if (kind === "meta" && partIndex >= 1) {
      origParts.push({
        index: partIndex,
        allocations: Array.isArray(data.allocations)
          ? (data.allocations as PickingAllocation[])
          : [],
      });
    } else if (kind === "eligible") {
      eligibleParts.push({
        index: partIndex,
        groups: Array.isArray(data.groups) ? (data.groups as EligibleStockGroup[]) : [],
      });
    } else if (kind === "draft") {
      draftParts.push({
        index: partIndex,
        rows: Array.isArray(data.rows) ? (data.rows as ReviewAllocationRow[]) : [],
      });
    }
  }

  if (!metaData) return null;

  origParts.sort((a, b) => a.index - b.index);
  eligibleParts.sort((a, b) => a.index - b.index);
  draftParts.sort((a, b) => a.index - b.index);

  const summary = summarySnap.data();
  const header = (metaData.recommendationHeader ?? {}) as Record<string, unknown>;
  const allocations = origParts.flatMap((part) => part.allocations);
  const eligibleGroupsSnapshot = eligibleParts.flatMap((part) => part.groups);
  const draftRows = draftParts.flatMap((part) => part.rows);

  const snapshot: SavedReviewSnapshot = {
    key: String(summary.snapshotKey ?? ""),
    savedAt: timestampToIso(summary.savedAt),
    customerNo: String(summary.customerNo ?? ""),
    customerName: String(summary.customerName ?? ""),
    selectedOrderNos: Array.isArray(summary.selectedOrderNos)
      ? summary.selectedOrderNos.map(String)
      : [],
    demandSnapshot: Array.isArray(metaData.demandSnapshot)
      ? (metaData.demandSnapshot as SavedReviewSnapshot["demandSnapshot"])
      : [],
    eligibleGroupsSnapshot,
    recommendation: {
      profiling: {
        totalMs: 0,
        scoringMs: 0,
        pairProfiles: [],
      },
      recommendation: {
        mainPairIndex: Number(header.mainPairIndex ?? summary.mainPairIndex ?? 1),
        clusterZones: Array.isArray(header.clusterZones)
          ? header.clusterZones.map(String)
          : [],
        allocations,
        demandGaps: Array.isArray(header.demandGaps)
          ? (header.demandGaps as SavedReviewSnapshot["recommendation"]["recommendation"]["demandGaps"])
          : [],
        selectedLocations: Array.isArray(header.selectedLocations)
          ? header.selectedLocations.map(String)
          : [],
        locationCount: Number(header.locationCount ?? summary.locationCount ?? 0),
        totalDemandQty: Number(header.totalDemandQty ?? 0),
        allocatedQty: Number(header.allocatedQty ?? 0),
        isComplete: Boolean(header.isComplete),
      },
      score: metaData.score as SavedReviewSnapshot["recommendation"]["score"],
      alternatives: Array.isArray(metaData.alternatives)
        ? (metaData.alternatives as SavedReviewSnapshot["recommendation"]["alternatives"])
        : [],
    },
  };

  return {
    id: reviewId,
    referenceCode: String(summary.referenceCode ?? reviewId),
    dateKey: String(summary.dateKey ?? ""),
    sequenceNo: Number(summary.sequenceNo ?? 1),
    createdByUsername: String(summary.createdByUsername ?? "-"),
    reservationStatus: normalizeReservationStatus(summary.reservationStatus),
    snapshot,
    draftRows,
    updatedAt: timestampToIso(summary.updatedAt),
  };
}

async function allocateDailySequence(dateKey: string): Promise<number> {
  const counterRef = doc(db, "counters", dateKey);
  try {
    return await runTransaction(db, async (transaction) => {
      const counterSnap = await transaction.get(counterRef);
      if (!counterSnap.exists()) {
        transaction.set(counterRef, {
          teamId: TEAM_ID,
          dateKey,
          lastSequence: 1,
          updatedAt: serverTimestamp(),
        });
        return 1;
      }
      const nextSeq = Number(counterSnap.data().lastSequence ?? 0) + 1;
      transaction.update(counterRef, {
        lastSequence: nextSeq,
        updatedAt: serverTimestamp(),
      });
      return nextSeq;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `counters/${dateKey}`);
  }
}

export async function createSavedReview(
  snapshotInput: Omit<SavedReviewSnapshot, "savedAt">,
  actor: PersistenceActor,
  initialDraftRows?: readonly ReviewAllocationRow[],
  dateForKey?: Date,
): Promise<{ summary: SavedReviewSummary; record: SavedReviewRecord }> {
  const parsedDate = dateForKey ?? new Date();
  const dateKey = formatDateKeyDDMMYY(parsedDate);
  const sequenceNo = await allocateDailySequence(dateKey);

  const customerNo = cleanLimitedText(snapshotInput.customerNo, "NOCUST", 64);
  const customerName = cleanLimitedText(snapshotInput.customerName, "Customer", 160);
  const referenceCode = formatReviewReferenceCode({
    dateKey,
    customerNo,
    customerName,
    sequenceNo,
  });

  const reviewId = makeReviewId();
  const plan = snapshotInput.recommendation.recommendation;
  const draftRows = initialDraftRows
    ? initialDraftRows.map((row) => ({
        ...row,
        sources: row.sources.map((source) => ({ ...source })),
      }))
    : createReviewDraftRows(plan.allocations);

  const totalQty = draftRows.reduce(
    (sum, row) => sum + (Number.isFinite(row.qty) && row.qty > 0 ? row.qty : 0),
    0,
  );
  const locationCount = new Set(draftRows.map((row) => row.locationNo)).size;
  const isModified = isReviewDraftModified(draftRows, plan.allocations);
  const selectedOrderNos = [...new Set(snapshotInput.selectedOrderNos)].slice(0, 200);
  const clusterZones = [...plan.clusterZones].slice(0, 20);
  const mainPairIndex = Math.min(9, Math.max(1, Math.floor(plan.mainPairIndex || 1)));
  const snapshotKey = cleanLimitedText(snapshotInput.key, reviewId, 500);

  const origChunks = chunkArray(plan.allocations, ALLOCATION_CHUNK_SIZE);
  const eligibleChunks = chunkArray(snapshotInput.eligibleGroupsSnapshot, ELIGIBLE_CHUNK_SIZE);
  const draftChunks = chunkArray(draftRows, ALLOCATION_CHUNK_SIZE);

  try {
    const initBatch = writeBatch(db);
    initBatch.set(doc(db, "pickingReviews", reviewId), {
      teamId: TEAM_ID,
      referenceCode,
      dateKey,
      sequenceNo,
      snapshotKey,
      customerNo,
      customerName,
      selectedOrderNos,
      shipmentCount: selectedOrderNos.length,
      totalQty,
      locationCount,
      mainPairIndex,
      clusterZones,
      isModified,
      reservationStatus: "active" as ReviewReservationStatus,
      createdBy: actor.uid,
      createdByUsername: actor.username,
      savedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    initBatch.set(doc(db, "pickingReviews", reviewId, "payload", "meta-0"), {
      teamId: TEAM_ID,
      kind: "meta",
      partIndex: 0,
      itemCount: Math.min(500, snapshotInput.demandSnapshot.length),
      data: sanitizeForFirestore({
        demandSnapshot: snapshotInput.demandSnapshot,
        score: snapshotInput.recommendation.score,
        alternatives: snapshotInput.recommendation.alternatives,
        recommendationHeader: {
          mainPairIndex,
          clusterZones,
          demandGaps: plan.demandGaps,
          selectedLocations: plan.selectedLocations,
          locationCount: plan.locationCount,
          totalDemandQty: plan.totalDemandQty,
          allocatedQty: plan.allocatedQty,
          isComplete: plan.isComplete,
        },
      }),
      createdBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    await initBatch.commit();

    const payloadWrites: Array<{ id: string; body: Record<string, unknown> }> = [];
    origChunks.forEach((allocations, idx) => {
      payloadWrites.push({
        id: `orig-${idx}`,
        body: {
          teamId: TEAM_ID,
          kind: "meta",
          partIndex: idx + 1,
          itemCount: allocations.length,
          data: sanitizeForFirestore({ allocations }),
          createdBy: actor.uid,
          updatedAt: serverTimestamp(),
        },
      });
    });
    eligibleChunks.forEach((groups, idx) => {
      payloadWrites.push({
        id: `elig-${idx}`,
        body: {
          teamId: TEAM_ID,
          kind: "eligible",
          partIndex: idx,
          itemCount: groups.length,
          data: sanitizeForFirestore({ groups }),
          createdBy: actor.uid,
          updatedAt: serverTimestamp(),
        },
      });
    });
    draftChunks.forEach((rows, idx) => {
      payloadWrites.push({
        id: `draft-${idx}`,
        body: {
          teamId: TEAM_ID,
          kind: "draft",
          partIndex: idx,
          itemCount: rows.length,
          data: sanitizeForFirestore({ rows }),
          createdBy: actor.uid,
          updatedAt: serverTimestamp(),
        },
      });
    });

    for (const group of chunkArray(payloadWrites, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const item of group) {
        batch.set(doc(db, "pickingReviews", reviewId, "payload", item.id), item.body);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `pickingReviews/${reviewId}`);
  }

  const nowIso = new Date().toISOString();
  const summary: SavedReviewSummary = {
    id: reviewId,
    referenceCode,
    dateKey,
    sequenceNo,
    snapshotKey,
    customerNo,
    customerName,
    selectedOrderNos,
    shipmentCount: selectedOrderNos.length,
    totalQty,
    locationCount,
    mainPairIndex,
    clusterZones,
    isModified,
    reservationStatus: "active",
    createdByUsername: actor.username,
    savedAt: nowIso,
    updatedAt: nowIso,
  };

  const record: SavedReviewRecord = {
    id: reviewId,
    referenceCode,
    dateKey,
    sequenceNo,
    createdByUsername: actor.username,
    reservationStatus: "active",
    snapshot: {
      ...snapshotInput,
      customerNo,
      customerName,
      selectedOrderNos,
      savedAt: nowIso,
    },
    draftRows,
    updatedAt: nowIso,
  };

  return { summary, record };
}

export async function saveReviewDraftRows(
  reviewId: string,
  nextRows: readonly ReviewAllocationRow[],
  isModified: boolean,
  actor: PersistenceActor,
): Promise<{ totalQty: number; locationCount: number; updatedAt: string }> {
  const totalQty = nextRows.reduce(
    (sum, row) => sum + (Number.isFinite(row.qty) && row.qty > 0 ? row.qty : 0),
    0,
  );
  const locationCount = new Set(nextRows.map((row) => row.locationNo)).size;

  try {
    const existingPayloadSnap = await getDocs(
      query(
        collection(db, "pickingReviews", reviewId, "payload"),
        where("teamId", "==", TEAM_ID),
        limit(500),
      ),
    );
    const existingDraftById = new Map(
      existingPayloadSnap.docs
        .filter((partDoc) => String(partDoc.data().kind ?? "") === "draft")
        .map((partDoc) => [partDoc.id, partDoc]),
    );

    const draftChunks = chunkArray(nextRows, ALLOCATION_CHUNK_SIZE);
    const activeDraftIds = new Set<string>();

    for (const group of chunkArray(
      draftChunks.map((rows, index) => ({ rows, index })),
      BATCH_WRITE_LIMIT,
    )) {
      const write = writeBatch(db);
      for (const { rows, index } of group) {
        const docId = `draft-${index}`;
        activeDraftIds.add(docId);
        const partRef = doc(db, "pickingReviews", reviewId, "payload", docId);
        if (existingDraftById.has(docId)) {
          write.update(partRef, {
            partIndex: index,
            itemCount: rows.length,
            data: sanitizeForFirestore({ rows }),
            updatedAt: serverTimestamp(),
          });
        } else {
          write.set(partRef, {
            teamId: TEAM_ID,
            kind: "draft",
            partIndex: index,
            itemCount: rows.length,
            data: sanitizeForFirestore({ rows }),
            createdBy: actor.uid,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await write.commit();
    }

    const surplusOldDrafts = [...existingDraftById.entries()]
      .filter(([docId]) => !activeDraftIds.has(docId))
      .map(([, docSnap]) => docSnap);
    for (const group of chunkArray(surplusOldDrafts, BATCH_WRITE_LIMIT)) {
      const deleteBatch = writeBatch(db);
      for (const oldDoc of group) {
        deleteBatch.delete(oldDoc.ref);
      }
      await deleteBatch.commit();
    }

    const summaryBatch = writeBatch(db);
    summaryBatch.update(doc(db, "pickingReviews", reviewId), {
      totalQty,
      locationCount,
      isModified,
      updatedAt: serverTimestamp(),
    });
    await summaryBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pickingReviews/${reviewId}`);
  }

  return {
    totalQty,
    locationCount,
    updatedAt: new Date().toISOString(),
  };
}

export async function deleteSavedReviewRemote(reviewId: string): Promise<void> {
  try {
    const payloadSnap = await getDocs(
      query(
        collection(db, "pickingReviews", reviewId, "payload"),
        where("teamId", "==", TEAM_ID),
        limit(500),
      ),
    );

    for (const group of chunkArray(payloadSnap.docs, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const partDoc of group) {
        batch.delete(partDoc.ref);
      }
      await batch.commit();
    }

    await deleteDoc(doc(db, "pickingReviews", reviewId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pickingReviews/${reviewId}`);
  }
}

export async function updateReviewReservationStatusRemote(
  reviewId: string,
  reservationStatus: ReviewReservationStatus,
): Promise<{ reservationStatus: ReviewReservationStatus; updatedAt: string }> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "pickingReviews", reviewId), {
      reservationStatus,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pickingReviews/${reviewId}`);
  }

  return {
    reservationStatus,
    updatedAt: new Date().toISOString(),
  };
}

export async function releaseReviewReservationsRemote(
  reviewIds: readonly string[],
): Promise<{ releasedCount: number; updatedAt: string }> {
  const uniqueIds = [...new Set(reviewIds.filter(Boolean))];
  if (uniqueIds.length === 0) {
    return { releasedCount: 0, updatedAt: new Date().toISOString() };
  }

  try {
    for (const group of chunkArray(uniqueIds, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const reviewId of group) {
        batch.update(doc(db, "pickingReviews", reviewId), {
          reservationStatus: "released",
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, "pickingReviews");
  }

  return {
    releasedCount: uniqueIds.length,
    updatedAt: new Date().toISOString(),
  };
}
