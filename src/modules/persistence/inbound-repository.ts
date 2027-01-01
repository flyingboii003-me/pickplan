"use client";

import {
  collection,
  deleteDoc,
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
  InboundPlanHeaderMeta,
  InboundPlanRecord,
  InboundStatus,
  PlanInboundRow,
} from "@/types";
import { TEAM_ID, type PersistenceActor } from "./firestore-repository";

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
      }))
    : [];

  return {
    id,
    roNo: String(data.roNo ?? id),
    customerNo: String(data.customerNo ?? ""),
    customerName: String(data.customerName ?? ""),
    status: normalizeStatus(data.status),
    planDate: String(data.planDate ?? ""),
    sender: String(data.sender ?? ""),
    ajuRaNo: String(data.ajuRaNo ?? ""),
    containerNo: String(data.containerNo ?? ""),
    sealNo: String(data.sealNo ?? ""),
    policeNo: String(data.policeNo ?? ""),
    entryTime: String(data.entryTime ?? ""),
    unloadStartTime: String(data.unloadStartTime ?? ""),
    unloadEndTime: String(data.unloadEndTime ?? ""),
    grTime: String(data.grTime ?? ""),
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
          customerName: cleanText(first.customerName, 160) || "Customer",
          planDate: cleanText(first.planDate, 40),
          sender: cleanText(first.sender, 120),
          ajuRaNo: cleanText(first.ajuRaNo, 80),
          containerNo: cleanText(first.containerNo, 80),
          sealNo: cleanText(first.sealNo, 80),
          policeNo: cleanText(first.policeNo, 40),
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
            entryTime: "",
            unloadStartTime: "",
            unloadEndTime: "",
            grTime: "",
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
    header: InboundPlanHeaderMeta;
    grLines: readonly InboundGrPalletLine[];
    markCompleted: boolean;
    alreadyCompleted: boolean;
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
  const nextStatus: InboundStatus = payload.markCompleted
    ? "gr_completed"
    : "planned";

  const updateBody: Record<string, unknown> = {
    status: nextStatus,
    grLines: sanitizeForFirestore(sanitizedLines),
    palletCount: sanitizedLines.length,
    putawayPalletCount,
    planDate: cleanText(payload.header.planDate, 40),
    sender: cleanText(payload.header.sender, 120),
    ajuRaNo: cleanText(payload.header.ajuRaNo, 80),
    containerNo: cleanText(payload.header.containerNo, 80),
    sealNo: cleanText(payload.header.sealNo, 80),
    policeNo: cleanText(payload.header.policeNo, 40),
    entryTime: cleanText(payload.header.entryTime, 40),
    unloadStartTime: cleanText(payload.header.unloadStartTime, 40),
    unloadEndTime: cleanText(payload.header.unloadEndTime, 40),
    grTime: cleanText(payload.header.grTime, 40),
    shift: cleanText(payload.header.shift, 40),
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

export async function deleteInboundPlanRemote(inboundId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "inboundPlans", inboundId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `inboundPlans/${inboundId}`);
  }
}
