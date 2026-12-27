import assert from "node:assert/strict";
import test from "node:test";
import {
  SAVED_REVIEW_STORAGE_KEY,
  clearPersistedReviewState,
  getNextReviewRowCounter,
  readPersistedReviewState,
  writePersistedReviewState,
  type StorageLike,
} from "../src/modules/picking/review-storage";
import { parseLocationNo } from "../src/modules/validation/location-parser";
import type { SavedReviewSnapshot } from "../src/modules/picking/review-draft";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function makeSnapshot(): SavedReviewSnapshot {
  const location = parseLocationNo("NK-01-01");
  assert.ok(location);

  return {
    key: "SO-1::run-1",
    savedAt: "2026-12-27T12:00:00.000Z",
    customerNo: "CUST-01",
    customerName: "PT Contoh",
    selectedOrderNos: ["SO-1"],
    demandSnapshot: [
      {
        productNo: "SKU-1",
        totalQty: 10,
        byShipment: [{ contactOrderNo: "SO-1", productNo: "SKU-1", qty: 10 }],
      },
    ],
    eligibleGroupsSnapshot: [
      {
        productNo: "SKU-1",
        productName: "Barang 1",
        locationNo: "NK-01-01",
        location,
        availableQty: 12,
        skuUnitQty: 6,
        sources: [{ invenNo: "INV-1", availableQty: 12 }],
      },
    ],
    recommendation: {
      recommendation: {
        mainPairIndex: 1,
        clusterZones: ["NK", "NL", "NM", "NN"],
        allocations: [
          {
            contactOrderNo: "SO-1",
            productNo: "SKU-1",
            productName: "Barang 1",
            locationNo: "NK-01-01",
            location,
            qty: 10,
            sources: [{ invenNo: "INV-1", availableQty: 12 }],
          },
        ],
        demandGaps: [],
        selectedLocations: ["NK-01-01"],
        locationCount: 1,
        totalDemandQty: 10,
        allocatedQty: 10,
        isComplete: true,
      },
      score: {
        skuCoverage: 1,
        quantityCoverage: 1,
        coverageScore: 1,
        zoneDistanceScore: 1,
        locationEfficiencyScore: 1,
        finalScore: 1,
      },
      alternatives: [],
      profiling: {
        totalMs: 1,
        scoringMs: 0.1,
        pairProfiles: [],
      },
    },
  };
}

test("persists and restores saved review snapshot and draft rows", () => {
  const storage = createMemoryStorage();
  const snapshot = makeSnapshot();
  const draftRows = [
    {
      ...snapshot.recommendation.recommendation.allocations[0],
      qty: 8,
      rowId: "review-row-custom-7",
    },
  ];

  const saved = writePersistedReviewState(
    {
      version: 1,
      savedReviewSnapshot: snapshot,
      reviewDraftRows: draftRows,
    },
    storage,
  );
  assert.equal(saved, true);

  const restored = readPersistedReviewState(storage);
  assert.ok(restored);
  assert.equal(restored.savedReviewSnapshot.key, "SO-1::run-1");
  assert.equal(restored.reviewDraftRows[0].qty, 8);
  assert.equal(getNextReviewRowCounter(restored.reviewDraftRows), 7);

  clearPersistedReviewState(storage);
  assert.equal(readPersistedReviewState(storage), null);
});

test("safely ignores corrupted or incompatible persisted payloads", () => {
  const storage = createMemoryStorage();
  storage.setItem(SAVED_REVIEW_STORAGE_KEY, "{not-valid-json");
  assert.equal(readPersistedReviewState(storage), null);

  storage.setItem(
    SAVED_REVIEW_STORAGE_KEY,
    JSON.stringify({ version: 99, savedReviewSnapshot: null, reviewDraftRows: [] }),
  );
  assert.equal(readPersistedReviewState(storage), null);
});
