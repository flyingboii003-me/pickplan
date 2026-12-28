import assert from "node:assert/strict";
import test from "node:test";
import {
  SAVED_REVIEW_STORAGE_KEY,
  SAVED_REVIEWS_STORAGE_KEY,
  clearPersistedReviewState,
  getNextReviewRowCounter,
  getSavedReviewShipmentCount,
  getSavedReviewTotalQty,
  readPersistedReviewState,
  readPersistedReviews,
  writePersistedReviewState,
  writePersistedReviews,
  type SavedReviewRecord,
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

function makeSnapshot(key = "SO-1::run-1"): SavedReviewSnapshot {
  const location = parseLocationNo("NK-01-01");
  assert.ok(location);

  return {
    key,
    savedAt: "2026-12-27T12:00:00.000Z",
    customerNo: "CUST-01",
    customerName: "PT Contoh",
    selectedOrderNos: ["SO-1", "SO-2"],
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

test("persists and restores multiple saved review records and computes totals", () => {
  const storage = createMemoryStorage();
  const snap1 = makeSnapshot("SO-1::run-1");
  const snap2 = makeSnapshot("SO-2::run-2");
  snap2.customerNo = "CUST-02";
  snap2.customerName = "PT Kedua";
  snap2.selectedOrderNos = ["SO-3"];

  const records: SavedReviewRecord[] = [
    {
      id: "rev-1",
      snapshot: snap1,
      draftRows: [
        {
          ...snap1.recommendation.recommendation.allocations[0],
          qty: 8,
          rowId: "review-row-custom-7",
        },
      ],
      updatedAt: snap1.savedAt,
    },
    {
      id: "rev-2",
      snapshot: snap2,
      draftRows: [
        {
          ...snap2.recommendation.recommendation.allocations[0],
          qty: 15,
          rowId: "review-row-1",
        },
      ],
      updatedAt: snap2.savedAt,
    },
  ];

  assert.equal(writePersistedReviews(records, storage), true);
  const restored = readPersistedReviews(storage);
  assert.equal(restored.length, 2);
  assert.equal(restored[0].id, "rev-1");
  assert.equal(getSavedReviewTotalQty(restored[0]), 8);
  assert.equal(getSavedReviewShipmentCount(restored[0]), 2);
  assert.equal(getSavedReviewTotalQty(restored[1]), 15);
  assert.equal(getSavedReviewShipmentCount(restored[1]), 1);
  assert.equal(getNextReviewRowCounter(restored[0].draftRows), 7);

  clearPersistedReviewState(storage);
  assert.deepEqual(readPersistedReviews(storage), []);
});

test("migrates legacy v1 single snapshot into v2 review records list", () => {
  const storage = createMemoryStorage();
  const snapshot = makeSnapshot();
  writePersistedReviewState(
    {
      version: 1,
      savedReviewSnapshot: snapshot,
      reviewDraftRows: [
        {
          ...snapshot.recommendation.recommendation.allocations[0],
          qty: 9,
          rowId: "review-row-1",
        },
      ],
    },
    storage,
  );

  const migrated = readPersistedReviews(storage);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].draftRows[0].qty, 9);
  assert.equal(migrated[0].snapshot.customerNo, "CUST-01");
});

test("safely ignores corrupted or incompatible persisted payloads", () => {
  const storage = createMemoryStorage();
  storage.setItem(SAVED_REVIEW_STORAGE_KEY, "{not-valid-json");
  assert.equal(readPersistedReviewState(storage), null);

  storage.setItem(SAVED_REVIEWS_STORAGE_KEY, "{broken");
  assert.deepEqual(readPersistedReviews(storage), []);

  storage.setItem(
    SAVED_REVIEWS_STORAGE_KEY,
    JSON.stringify({ version: 99, records: [] }),
  );
  assert.deepEqual(readPersistedReviews(storage), []);
});
