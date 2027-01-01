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
import type {
  MasterLocationRecord,
  MasterLocationUpsertSummary,
} from "@/types";
import { TEAM_ID, type PersistenceActor } from "./firestore-repository";

const MASTER_LOCATION_CHUNK_SIZE = 400;
const MAX_MASTER_LOCATION_CHUNKS = 500;
const BATCH_WRITE_LIMIT = 40;

function getChunkDocId(chunkIndex: number): string {
  return `loc-chunk-${String(chunkIndex).padStart(3, "0")}`;
}

function normalizeRecord(raw: MasterLocationRecord): MasterLocationRecord {
  return {
    locationNo: raw.locationNo.trim().toUpperCase().slice(0, 64),
    locationType: raw.locationType.trim().slice(0, 60),
    zoneNo: raw.zoneNo.trim().toUpperCase().slice(0, 40),
  };
}

export function sortMasterLocations(
  locations: readonly MasterLocationRecord[],
): MasterLocationRecord[] {
  return [...locations].sort((a, b) =>
    a.locationNo.localeCompare(b.locationNo, undefined, {
      numeric: true,
      sensitivity: "base",
    }),
  );
}

export function mergeMasterLocations(
  existing: readonly MasterLocationRecord[],
  incoming: readonly MasterLocationRecord[],
): {
  merged: MasterLocationRecord[];
  summary: MasterLocationUpsertSummary;
} {
  const byLocationNo = new Map<string, MasterLocationRecord>();
  for (const item of existing) {
    const clean = normalizeRecord(item);
    if (clean.locationNo) {
      byLocationNo.set(clean.locationNo, clean);
    }
  }

  let addedCount = 0;
  let updatedCount = 0;
  const countedIncoming = new Set<string>();

  for (const item of incoming) {
    const clean = normalizeRecord(item);
    if (!clean.locationNo || !clean.locationType || !clean.zoneNo) continue;

    const alreadyInExisting = byLocationNo.has(clean.locationNo);
    const alreadyCounted = countedIncoming.has(clean.locationNo);
    if (!alreadyCounted) {
      if (alreadyInExisting) updatedCount += 1;
      else addedCount += 1;
      countedIncoming.add(clean.locationNo);
    }
    byLocationNo.set(clean.locationNo, clean);
  }

  const merged = sortMasterLocations(Array.from(byLocationNo.values()));
  return {
    merged,
    summary: {
      addedCount,
      updatedCount,
      totalCount: merged.length,
    },
  };
}

export async function loadMasterLocations(): Promise<MasterLocationRecord[]> {
  try {
    const q = query(
      collection(db, "masterLocations"),
      where("teamId", "==", TEAM_ID),
      limit(MAX_MASTER_LOCATION_CHUNKS),
    );
    const snap = await getDocs(q);
    const sortedDocs = [...snap.docs].sort(
      (a, b) => Number(a.data().chunkIndex ?? 0) - Number(b.data().chunkIndex ?? 0),
    );
    const result: MasterLocationRecord[] = [];
    for (const chunkDoc of sortedDocs) {
      const items = chunkDoc.data().locations;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const record = item as Record<string, unknown>;
        const locationNo = String(record.locationNo ?? "").trim().toUpperCase();
        if (!locationNo) continue;
        result.push({
          locationNo,
          locationType: String(record.locationType ?? "").trim(),
          zoneNo: String(record.zoneNo ?? "").trim().toUpperCase(),
        });
      }
    }
    return sortMasterLocations(result);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "masterLocations");
  }
}

export async function saveMasterLocationsRemote(
  locations: readonly MasterLocationRecord[],
  actor: PersistenceActor,
): Promise<MasterLocationRecord[]> {
  const sorted = sortMasterLocations(
    locations
      .map(normalizeRecord)
      .filter((item) => item.locationNo && item.locationType && item.zoneNo),
  );
  const chunks = chunkArray(sorted, MASTER_LOCATION_CHUNK_SIZE);

  if (chunks.length > MAX_MASTER_LOCATION_CHUNKS) {
    throw new Error(
      `Jumlah lokasi melebihi batas penyimpanan (${MAX_MASTER_LOCATION_CHUNKS * MASTER_LOCATION_CHUNK_SIZE} lokasi).`,
    );
  }

  let existingIds = new Map<string, number>();
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, "masterLocations"),
        where("teamId", "==", TEAM_ID),
        limit(MAX_MASTER_LOCATION_CHUNKS),
      ),
    );
    existingIds = new Map(
      existingSnap.docs.map((d) => [d.id, Number(d.data().chunkIndex ?? 0)]),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "masterLocations");
  }

  const operations: Array<
    | { kind: "set"; id: string; chunkIndex: number; items: MasterLocationRecord[] }
    | { kind: "update"; id: string; items: MasterLocationRecord[] }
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

  for (const existingId of existingIds.keys()) {
    if (!desiredIds.has(existingId)) {
      operations.push({ kind: "delete", id: existingId });
    }
  }

  try {
    for (const opGroup of chunkArray(operations, BATCH_WRITE_LIMIT)) {
      const batch = writeBatch(db);
      for (const op of opGroup) {
        const ref = doc(db, "masterLocations", op.id);
        if (op.kind === "set") {
          batch.set(ref, {
            teamId: TEAM_ID,
            chunkIndex: op.chunkIndex,
            rowCount: op.items.length,
            locations: op.items,
            createdBy: actor.uid,
            updatedBy: actor.uid,
            updatedByUsername: actor.username,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (op.kind === "update") {
          batch.update(ref, {
            rowCount: op.items.length,
            locations: op.items,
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
    handleFirestoreError(error, OperationType.WRITE, "masterLocations");
  }

  return sorted;
}
