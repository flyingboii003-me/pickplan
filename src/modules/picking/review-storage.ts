import type { ReviewAllocationRow, SavedReviewSnapshot } from "./review-draft";

export const SAVED_REVIEW_STORAGE_KEY = "pickplan:saved-review:v1";
export const SAVED_REVIEWS_STORAGE_KEY = "pickplan:saved-reviews:v2";

export type ReviewReservationStatus = "active" | "completed" | "released";

export interface SavedReviewRecord {
  id: string;
  referenceCode?: string;
  dateKey?: string;
  sequenceNo?: number;
  createdByUsername?: string;
  reservationStatus?: ReviewReservationStatus;
  snapshot: SavedReviewSnapshot;
  draftRows: ReviewAllocationRow[];
  updatedAt: string;
}

export interface PersistedReviewState {
  version: 1;
  savedReviewSnapshot: SavedReviewSnapshot;
  reviewDraftRows: ReviewAllocationRow[];
}

export interface PersistedReviewsState {
  version: 2;
  records: SavedReviewRecord[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isValidSnapshot(value: unknown): value is SavedReviewSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<SavedReviewSnapshot>;
  if (typeof snapshot.key !== "string" || typeof snapshot.savedAt !== "string") {
    return false;
  }
  if (
    !Array.isArray(snapshot.selectedOrderNos) ||
    !Array.isArray(snapshot.demandSnapshot) ||
    !Array.isArray(snapshot.eligibleGroupsSnapshot)
  ) {
    return false;
  }
  if (
    !snapshot.recommendation ||
    typeof snapshot.recommendation !== "object" ||
    !snapshot.recommendation.recommendation ||
    !Array.isArray(snapshot.recommendation.recommendation.allocations)
  ) {
    return false;
  }
  return true;
}

function isValidReviewRecord(value: unknown): value is SavedReviewRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<SavedReviewRecord>;
  return (
    typeof record.id === "string" &&
    record.id.trim().length > 0 &&
    typeof record.updatedAt === "string" &&
    Array.isArray(record.draftRows) &&
    isValidSnapshot(record.snapshot)
  );
}

function isValidPersistedReviewState(
  value: unknown,
): value is PersistedReviewState {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PersistedReviewState>;
  return (
    candidate.version === 1 &&
    Array.isArray(candidate.reviewDraftRows) &&
    isValidSnapshot(candidate.savedReviewSnapshot)
  );
}

export function getNextReviewRowCounter(
  rows: readonly ReviewAllocationRow[],
): number {
  let maxIndex = rows.length;
  for (const row of rows) {
    const match = /(\d+)$/.exec(row.rowId);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isInteger(parsed) && parsed > maxIndex) {
        maxIndex = parsed;
      }
    }
  }
  return maxIndex;
}

export function getSavedReviewTotalQty(record: SavedReviewRecord): number {
  return record.draftRows.reduce(
    (sum, row) => sum + (Number.isFinite(row.qty) && row.qty > 0 ? row.qty : 0),
    0,
  );
}

export function getSavedReviewShipmentCount(record: SavedReviewRecord): number {
  return record.snapshot.selectedOrderNos.length;
}

export function readPersistedReviews(
  storage?: StorageLike | null,
): SavedReviewRecord[] {
  const target = resolveStorage(storage);
  if (!target) return [];

  try {
    const rawV2 = target.getItem(SAVED_REVIEWS_STORAGE_KEY);
    if (rawV2) {
      const parsed: unknown = JSON.parse(rawV2);
      if (
        parsed &&
        typeof parsed === "object" &&
        (parsed as Partial<PersistedReviewsState>).version === 2 &&
        Array.isArray((parsed as Partial<PersistedReviewsState>).records)
      ) {
        return (parsed as PersistedReviewsState).records.filter(isValidReviewRecord);
      }
    }

    const rawV1 = target.getItem(SAVED_REVIEW_STORAGE_KEY);
    if (rawV1) {
      const parsed: unknown = JSON.parse(rawV1);
      if (isValidPersistedReviewState(parsed)) {
        return [
          {
            id: "rev-migrated-1",
            snapshot: parsed.savedReviewSnapshot,
            draftRows: parsed.reviewDraftRows,
            updatedAt: parsed.savedReviewSnapshot.savedAt,
          },
        ];
      }
    }
  } catch {
    return [];
  }

  return [];
}

export function writePersistedReviews(
  records: readonly SavedReviewRecord[],
  storage?: StorageLike | null,
): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;

  try {
    const payload: PersistedReviewsState = {
      version: 2,
      records: [...records],
    };
    target.setItem(SAVED_REVIEWS_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function readPersistedReviewState(
  storage?: StorageLike | null,
): PersistedReviewState | null {
  const target = resolveStorage(storage);
  if (!target) return null;

  try {
    const raw = target.getItem(SAVED_REVIEW_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidPersistedReviewState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writePersistedReviewState(
  payload: PersistedReviewState,
  storage?: StorageLike | null,
): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;

  try {
    target.setItem(SAVED_REVIEW_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearPersistedReviewState(
  storage?: StorageLike | null,
): void {
  const target = resolveStorage(storage);
  if (!target) return;

  try {
    target.removeItem(SAVED_REVIEW_STORAGE_KEY);
    target.removeItem(SAVED_REVIEWS_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup failures in restricted browsing contexts.
  }
}
