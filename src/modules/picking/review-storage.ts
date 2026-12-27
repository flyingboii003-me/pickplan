import type { ReviewAllocationRow, SavedReviewSnapshot } from "./review-draft";

export const SAVED_REVIEW_STORAGE_KEY = "pickplan:saved-review:v1";

export interface PersistedReviewState {
  version: 1;
  savedReviewSnapshot: SavedReviewSnapshot;
  reviewDraftRows: ReviewAllocationRow[];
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

function isValidPersistedReviewState(
  value: unknown,
): value is PersistedReviewState {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PersistedReviewState>;
  if (candidate.version !== 1) return false;
  if (!Array.isArray(candidate.reviewDraftRows)) return false;

  const snapshot = candidate.savedReviewSnapshot;
  if (!snapshot || typeof snapshot !== "object") return false;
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
  } catch {
    // Ignore storage cleanup failures in restricted browsing contexts.
  }
}
