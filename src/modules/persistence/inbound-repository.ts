"use client";

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";
import type { IndexedImportRow } from "@/modules/import";
import { aggregateInboundPlanSkus } from "@/modules/inbound";
import {
  chunkArray,
  sanitizeForFirestore,
  toSafeFirestoreId,
} from "@/modules/picking";
import type {
  InboundGrPalletLine,
  InboundPlanRecord,
  InboundStatus,
  PlanInboundRow,
} from "@/types";
import { TEAM_ID, type PersistenceActor } from "./firestore-repository";

export const OBSOLETE_INBOUND_HEADER_FIELDS = [
  "planDate",
  "sender",
  "ajuRaNo",
  "containerNo",
  "sealNo",
  "policeNo",
  "entryTime",
  "unloadStartTime",
  "unloadEndTime",
  "grTime",
] as const;

const BATCH_WRITE_LIMIT = 40;
const MAX_INBOUND_PLANS = 200;
const MAX_INBOUND_ROWS_PER_RO = 500;

export interface InboundUpsertSummary {
  addedCount: number;
  updatedCount: number;
  totalPlans: number;
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    return value;
  }
  return new Date().toISOString();
}

function optionalTimestampToIso(value: unknown): string | undefined {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    return value;
  }
  return undefined;
}

function cleanText(raw: string | undefined | null, maxLen: number): string {
  return (raw ?? "").trim().slice(0, maxLen);
}

function normalizeStatus(value: unknown): InboundStatus {
  if (value === "putaway_completed") return "putaway_completed";
  if (value === "gr_completed") return "gr_completed";
  return "planned";
}

function sanitizeGrLines(lines: readonly InboundGrPalletLine[]): InboundGrPalletLine[] {
  return lines.slice(0, MAX_INBOUND_ROWS_PER_RO).map((line, index) => {
    const cleaned: InboundGrPalletLine = {
      palletId: cleanText(line.palletId, 64) || `pal-${index + 1}`,
      productNo: cleanText(line.productNo, 80),
      productName: cleanText(line.productName, 160),
      qty: Number.isFinite(line.qty) && line.qty > 0 ? line.qty : 0,
      lotNo: cleanText(line.lotNo, 80),
      productionDate: cleanText(line.productionDate, 40),
      expiryDate: cleanText(line.expiryDate, 40),
      palletNo: cleanText(line.palletNo, 80),
      remark: cleanText(line.remark, 240),
      received: Boolean(line.received),
      locationNo: cleanText(line.locationNo, 64).toUpperCase(),
    };
    if (typeof line.upp === "number" && Number.isInteger(line.upp) && line.upp > 0) {
      cleaned.upp = line.upp;
    }
    if (
      typeof line.wmsSyncedQty === "number" &&
      Number.isFinite(line.wmsSyncedQty) &&
      line.wmsSyncedQty > 0
    ) {
      cleaned.wmsSyncedQty = Math.round(line.wmsSyncedQty);
    }
    const syncedLoc = cleanText(line.wmsSyncedLocationNo, 64).toUpperCase();
    if (syncedLoc) {
      cleaned.wmsSyncedLocationNo = syncedLoc;
    }
    const syncedAt = cleanText(line.wmsSyncedAt, 40);
    if (syncedAt) {
      cleaned.wmsSyncedAt = syncedAt;
    }
    return cleaned;
  });
}

function docToInboundPlanRecord(
  id: string,
  data: Record<string, unknown>,
): InboundPlanRecord {
  const rows = Array.isArray(data.rows)
    ? (data.rows as Array<{ rowNumber: number; data: PlanInboundRow }>)
    : [];
  const grLines = Array.isArray(data.grLines)
    ? (data.grLines as InboundGrPalletLine[]).map((line, index) => ({
        palletId: String(line.palletId ?? `pal-${index + 1}`),
        productNo: String(line.productNo ?? ""),
        productName: String(line.productName ?? ""),
        qty: Number(line.qty ?? 0),
        upp:
          typeof line.upp === "number" && Number.isInteger(line.upp) && line.upp > 0
            ? line.upp
            : undefined,
        lotNo: String(line.lotNo ?? ""),
        productionDate: String(line.productionDate ?? ""),
        expiryDate: String(line.expiryDate ?? ""),
        palletNo: String(line.palletNo ?? ""),
        remark: String(line.remark ?? ""),
        received: Boolean(line.received),
        locationNo: String(line.locationNo ?? ""),
        wmsSyncedQty:
          typeof line.wmsSyncedQty === "number" && line.wmsSyncedQty > 0
            ? line.wmsSyncedQty
            : undefined,
        wmsSyncedLocationNo:
          typeof line.wmsSyncedLocationNo === "string" &&
          line.wmsSyncedLocationNo.trim()
            ? line.wmsSyncedLocationNo.trim().toUpperCase()
            : undefined,
        wmsSyncedAt:
          typeof line.wmsSyncedAt === "string" && line.wmsSyncedAt.trim()
            ? line.wmsSyncedAt.trim()
            : undefined,
      }))
    : [];

  return {
    id,
    roNo: String(data.roNo ?? id),
    customerNo: String(data.customerNo ?? ""),
    customerName: String(data.customerName ?? ""),
    status: normalizeStatus(data.status),
    shift: String(data.shift ?? ""),
    skuCount: Number(data.skuCount ?? 0),
    totalQty: Number(data.totalQty ?? 0),
    palletCount: Number(data.palletCount ?? grLines.length),
    putawayPalletCount: Number(
      data.putawayPalletCount ??
        grLines.filter((line) => line.locationNo.trim().length > 0).length,
    ),
    rowCount: Number(data.rowCount ?? rows.length),
    rows,
    grLines,
    grCompletedAt: optionalTimestampToIso(data.grCompletedAt),
    putawayCompletedAt: optionalTimestampToIso(data.putawayCompletedAt),
    updatedByUsername: String(data.updatedByUsername ?? "-"),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export async function loadInboundPlans(): Promise<InboundPlanRecord[]> {
  try {
    const q = query(
      collection(db, "inboundPlans"),
      where("teamId", "==", TEAM_ID),
      limit(MAX_INBOUND_PLANS),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((planDoc) =>
        docToInboundPlanRecord(planDoc.id, planDoc.data() as Record<string, unknown>),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "inboundPlans");
  }
}

export async function upsertInboundPlans(
  rows: readonly IndexedImportRow<PlanInboundRow>[],
  actor: PersistenceActor,
): Promise<InboundUpsertSummary> {
  const rowsByRo = new Map<string, IndexedImportRow<PlanInboundRow>[]>();
  for (const entry of rows) {
    const roNo = entry.data.roNo.trim();
    if (!roNo) continue;
    const list = rowsByRo.get(roNo);
    if (list) list.push(entry);
    else rowsByRo.set(roNo, [entry]);
  }

  const roEntries = [...rowsByRo.entries()];
  for (const [roNo, roRows] of roEntries) {
    if (roRows.length > MAX_INBOUND_ROWS_PER_RO) {
      throw new Error(
        `RO ${roNo} memiliki lebih dari ${MAX_INBOUND_ROWS_PER_RO} baris.`,
      );
    }
  }

  const existingIds = new Set<string>();
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, "inboundPlans"),
        where("teamId", "==", TEAM_ID),
        limit(MAX_INBOUND_PLANS),
      ),
    );
    for (const existingDoc of existingSnap.docs) {
      existingIds.add(existingDoc.id);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "inboundPlans");
  }

  let addedCount = 0;
  let updatedCount = 0;
  const totalIds = new Set(existingIds);

  try {
    for (const group of chunkArray(roEntries, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const [roNo, roRows] of group) {
        const docId = toSafeFirestoreId(roNo, "inbound");
        const first = roRows[0].data;
        const skus = aggregateInboundPlanSkus(roRows.map((item) => item.data));
        const totalQty = skus.reduce((sum, sku) => sum + sku.totalQty, 0);
        const cleanRows = roRows.map((entry) => ({
          rowNumber: entry.rowNumber,
          data: sanitizeForFirestore(entry.data),
        }));

        const headerUpdates = {
          customerNo: cleanText(first.customerNo, 64),
          customerName: cleanText(first.customerName, 160) || "—",
          skuCount: skus.length,
          totalQty,
          rowCount: roRows.length,
          rows: cleanRows,
          updatedBy: actor.uid,
          updatedByUsername: actor.username,
          updatedAt: serverTimestamp(),
        };

        const ref = doc(db, "inboundPlans", docId);
        if (existingIds.has(docId)) {
          updatedCount += 1;
          batch.update(ref, headerUpdates);
        } else {
          addedCount += 1;
          totalIds.add(docId);
          batch.set(ref, {
            teamId: TEAM_ID,
            roNo: cleanText(roNo, 80),
            ...headerUpdates,
            shift: "",
            status: "planned" as InboundStatus,
            palletCount: 0,
            putawayPalletCount: 0,
            grLines: [],
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "inboundPlans");
  }

  return {
    addedCount,
    updatedCount,
    totalPlans: totalIds.size,
  };
}

export async function saveInboundGrRemote(
  inboundId: string,
  payload: {
    grLines: readonly InboundGrPalletLine[];
    markCompleted: boolean;
    alreadyCompleted: boolean;
    preservePutawayStatus?: boolean;
  },
  actor: PersistenceActor,
): Promise<{
  status: InboundStatus;
  grLines: InboundGrPalletLine[];
  palletCount: number;
  putawayPalletCount: number;
  updatedAt: string;
  grCompletedAt?: string;
}> {
  const sanitizedLines = sanitizeGrLines(payload.grLines);
  const putawayPalletCount = sanitizedLines.filter(
    (line) => line.locationNo.trim().length > 0,
  ).length;
  const nextStatus: InboundStatus = payload.preservePutawayStatus
    ? "putaway_completed"
    : payload.markCompleted
      ? "gr_completed"
      : "planned";

  const updateBody: Record<string, unknown> = {
    status: nextStatus,
    grLines: sanitizeForFirestore(sanitizedLines),
    palletCount: sanitizedLines.length,
    putawayPalletCount,
    updatedBy: actor.uid,
    updatedByUsername: actor.username,
    updatedAt: serverTimestamp(),
  };

  const shouldSetCompletedAt = payload.markCompleted && !payload.alreadyCompleted;
  if (shouldSetCompletedAt) {
    updateBody.grCompletedAt = serverTimestamp();
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "inboundPlans", inboundId), updateBody);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `inboundPlans/${inboundId}`);
  }

  const nowIso = new Date().toISOString();
  return {
    status: nextStatus,
    grLines: sanitizedLines,
    palletCount: sanitizedLines.length,
    putawayPalletCount,
    updatedAt: nowIso,
    grCompletedAt: shouldSetCompletedAt ? nowIso : undefined,
  };
}

export async function saveInboundPutawayRemote(
  inboundId: string,
  payload: {
    grLines: readonly InboundGrPalletLine[];
    shift: string;
    alreadyPutawayCompleted: boolean;
  },
  actor: PersistenceActor,
): Promise<{
  status: InboundStatus;
  grLines: InboundGrPalletLine[];
  palletCount: number;
  putawayPalletCount: number;
  updatedAt: string;
  putawayCompletedAt?: string;
}> {
  const sanitizedLines = sanitizeGrLines(payload.grLines);
  const putawayPalletCount = sanitizedLines.filter(
    (line) => line.locationNo.trim().length > 0,
  ).length;
  const allAssigned =
    sanitizedLines.length > 0 && putawayPalletCount === sanitizedLines.length;
  const nextStatus: InboundStatus = allAssigned
    ? "putaway_completed"
    : "gr_completed";

  const updateBody: Record<string, unknown> = {
    status: nextStatus,
    grLines: sanitizeForFirestore(sanitizedLines),
    palletCount: sanitizedLines.length,
    putawayPalletCount,
    shift: cleanText(payload.shift, 40),
    updatedBy: actor.uid,
    updatedByUsername: actor.username,
    updatedAt: serverTimestamp(),
  };

  const shouldSetCompletedAt = allAssigned && !payload.alreadyPutawayCompleted;
  if (shouldSetCompletedAt) {
    updateBody.putawayCompletedAt = serverTimestamp();
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "inboundPlans", inboundId), updateBody);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `inboundPlans/${inboundId}`);
  }

  const nowIso = new Date().toISOString();
  return {
    status: nextStatus,
    grLines: sanitizedLines,
    palletCount: sanitizedLines.length,
    putawayPalletCount,
    updatedAt: nowIso,
    putawayCompletedAt: shouldSetCompletedAt ? nowIso : undefined,
  };
}

export async function cleanupObsoleteInboundHeaderFields(
  actor: PersistenceActor,
): Promise<number> {
  try {
    const snap = await getDocs(
      query(
        collection(db, "inboundPlans"),
        where("teamId", "==", TEAM_ID),
        limit(MAX_INBOUND_PLANS),
      ),
    );
    const docsToClean = snap.docs.filter((planDoc) => {
      const data = planDoc.data() as Record<string, unknown>;
      return OBSOLETE_INBOUND_HEADER_FIELDS.some((field) => field in data);
    });
    if (docsToClean.length === 0) return 0;

    for (const group of chunkArray(docsToClean, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const planDoc of group) {
        const updateData: Record<string, unknown> = {
          updatedBy: actor.uid,
          updatedByUsername: actor.username,
          updatedAt: serverTimestamp(),
        };
        for (const field of OBSOLETE_INBOUND_HEADER_FIELDS) {
          updateData[field] = deleteField();
        }
        batch.update(planDoc.ref, updateData);
      }
      await batch.commit();
    }
    return docsToClean.length;
  } catch (error) {
    console.warn("Gagal membersihkan field header lama pada inboundPlans:", error);
    return 0;
  }
}

export async function deleteInboundPlanRemote(inboundId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "inboundPlans", inboundId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `inboundPlans/${inboundId}`);
  }
}
