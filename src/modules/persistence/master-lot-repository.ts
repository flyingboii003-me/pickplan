"use client";

import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";
import { chunkArray } from "@/modules/picking";
import type { MasterLotRecord, MasterLotUpsertSummary } from "@/types";
import { TEAM_ID, type PersistenceActor } from "./firestore-repository";

const MASTER_LOT_CHUNK_SIZE = 400;
const MAX_MASTER_LOT_CHUNKS = 500;
const BATCH_WRITE_LIMIT = 40;

function getChunkDocId(chunkIndex: number): string {
  return `lot-chunk-${String(chunkIndex).padStart(3, "0")}`;
}

export function normalizeLotKey(lotNo: string): string {
  return lotNo.trim().toUpperCase();
}

function normalizeRecord(raw: MasterLotRecord): MasterLotRecord {
  return {
    lotNo: raw.lotNo.trim().toUpperCase().slice(0, 80),
    productionDate: raw.productionDate.trim().slice(0, 40),
    expiryDate: raw.expiryDate.trim().slice(0, 40),
  };
}

export function sortMasterLots(lots: readonly MasterLotRecord[]): MasterLotRecord[] {
  return [...lots].sort((a, b) =>
    a.lotNo.localeCompare(b.lotNo, undefined, {
      numeric: true,
      sensitivity: "base",
    }),
  );
}

export function buildMasterLotMap(
  lots: readonly MasterLotRecord[],
): Map<string, MasterLotRecord> {
  const map = new Map<string, MasterLotRecord>();
  for (const item of lots) {
    const key = normalizeLotKey(item.lotNo);
    if (key) map.set(key, item);
  }
  return map;
}

export function mergeMasterLots(
  existing: readonly MasterLotRecord[],
  incoming: readonly MasterLotRecord[],
): {
  merged: MasterLotRecord[];
  summary: MasterLotUpsertSummary;
} {
  const byLotNo = new Map<string, MasterLotRecord>();
  for (const item of existing) {
    const clean = normalizeRecord(item);
    if (clean.lotNo) byLotNo.set(clean.lotNo, clean);
  }

  let addedCount = 0;
  let updatedCount = 0;
  const counted = new Set<string>();

  for (const item of incoming) {
    const clean = normalizeRecord(item);
    if (!clean.lotNo) continue;
    const exists = byLotNo.has(clean.lotNo);
    if (!counted.has(clean.lotNo)) {
      if (exists) updatedCount += 1;
      else addedCount += 1;
      counted.add(clean.lotNo);
    }
    byLotNo.set(clean.lotNo, clean);
  }

  const merged = sortMasterLots(Array.from(byLotNo.values()));
  return {
    merged,
    summary: {
      addedCount,
      updatedCount,
      totalCount: merged.length,
    },
  };
}

export async function loadMasterLots(): Promise<MasterLotRecord[]> {
  try {
    const q = query(
      collection(db, "masterLots"),
      where("teamId", "==", TEAM_ID),
      limit(MAX_MASTER_LOT_CHUNKS),
    );
    const snap = await getDocs(q);
    const sortedDocs = [...snap.docs].sort(
      (a, b) => Number(a.data().chunkIndex ?? 0) - Number(b.data().chunkIndex ?? 0),
    );
    const result: MasterLotRecord[] = [];
    for (const chunkDoc of sortedDocs) {
      const items = chunkDoc.data().lots;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const record = item as Record<string, unknown>;
        const lotNo = String(record.lotNo ?? "").trim().toUpperCase();
        if (!lotNo) continue;
        result.push({
          lotNo,
          productionDate: String(record.productionDate ?? "").trim(),
          expiryDate: String(record.expiryDate ?? "").trim(),
        });
      }
    }
    return sortMasterLots(result);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "masterLots");
  }
}

export async function saveMasterLotsRemote(
  lots: readonly MasterLotRecord[],
  actor: PersistenceActor,
): Promise<MasterLotRecord[]> {
  const sorted = sortMasterLots(
    lots.map(normalizeRecord).filter((item) => item.lotNo.length > 0),
  );
  const chunks = chunkArray(sorted, MASTER_LOT_CHUNK_SIZE);

  if (chunks.length > MAX_MASTER_LOT_CHUNKS) {
    throw new Error(
      `Jumlah lot melebihi batas penyimpanan (${MAX_MASTER_LOT_CHUNKS * MASTER_LOT_CHUNK_SIZE} lot).`,
    );
  }

  let existingIds = new Set<string>();
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, "masterLots"),
        where("teamId", "==", TEAM_ID),
        limit(MAX_MASTER_LOT_CHUNKS),
      ),
    );
    existingIds = new Set(existingSnap.docs.map((d) => d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "masterLots");
  }

  const operations: Array<
    | { kind: "set"; id: string; chunkIndex: number; items: MasterLotRecord[] }
    | { kind: "update"; id: string; items: MasterLotRecord[] }
    | { kind: "delete"; id: string }
  > = [];

  const desiredIds = new Set<string>();
  chunks.forEach((items, chunkIndex) => {
    const id = getChunkDocId(chunkIndex);
    desiredIds.add(id);
    if (existingIds.has(id)) {
      operations.push({ kind: "update", id, items });
    } else {
      operations.push({ kind: "set", id, chunkIndex, items });
    }
  });

  for (const existingId of existingIds) {
    if (!desiredIds.has(existingId)) {
      operations.push({ kind: "delete", id: existingId });
    }
  }

  try {
    for (const opGroup of chunkArray(operations, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const op of opGroup) {
        const ref = doc(db, "masterLots", op.id);
        if (op.kind === "set") {
          batch.set(ref, {
            teamId: TEAM_ID,
            chunkIndex: op.chunkIndex,
            rowCount: op.items.length,
            lots: op.items,
            createdBy: actor.uid,
            updatedBy: actor.uid,
            updatedByUsername: actor.username,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (op.kind === "update") {
          batch.update(ref, {
            rowCount: op.items.length,
            lots: op.items,
            updatedBy: actor.uid,
            updatedByUsername: actor.username,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.delete(ref);
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "masterLots");
  }

  return sorted;
}
