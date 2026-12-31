import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  chunkArray,
  formatDateKeyDDMMYY,
  formatReviewReferenceCode,
  formatSequenceNumber,
  sanitizeForFirestore,
  toSafeFirestoreId,
} from "../src/modules/picking/review-reference";

describe("review-reference helpers", () => {
  it("formats date key strictly as DDMMYY", () => {
    const sample = new Date(2026, 11, 5); // 5 Dec 2026
    assert.equal(formatDateKeyDDMMYY(sample), "051226");
  });

  it("pads sequence numbers to at least 3 digits and guards values below 1", () => {
    assert.equal(formatSequenceNumber(1), "001");
    assert.equal(formatSequenceNumber(42), "042");
    assert.equal(formatSequenceNumber(1005), "1005");
    assert.equal(formatSequenceNumber(0), "001");
    assert.equal(formatSequenceNumber(-5), "001");
  });

  it("formats saved recommendation code as DDMMYY / Kode Customer / Nama Customer / Urut", () => {
    assert.equal(
      formatReviewReferenceCode({
        dateKey: "281226",
        customerNo: "C00123",
        customerName: "PT Maju Jaya",
        sequenceNo: 1,
      }),
      "281226 / C00123 / PT Maju Jaya / 001",
    );
  });

  it("strips slashes inside customer fields and applies fallbacks when empty", () => {
    assert.equal(
      formatReviewReferenceCode({
        dateKey: "281226",
        customerNo: "  ",
        customerName: "PT Sumber / Makmur  Abadi",
        sequenceNo: 7,
      }),
      "281226 / NOCUST / PT Sumber Makmur Abadi / 007",
    );
  });

  it("generates deterministic, safe Firestore IDs within 128 characters", () => {
    const idA = toSafeFirestoreId("ORD/2026/001 #A");
    const idB = toSafeFirestoreId("ORD/2026/001 #A");
    const idLong = toSafeFirestoreId("A".repeat(200), "shipment");

    assert.equal(idA, idB);
    assert.match(idA, /^[a-zA-Z0-9_-]+$/);
    assert.ok(idA.length <= 128);
    assert.ok(idLong.length <= 128);
    assert.match(idLong, /^[a-zA-Z0-9_-]+$/);
    assert.notEqual(
      toSafeFirestoreId("ORD/001"),
      toSafeFirestoreId("ORD_001"),
    );
  });

  it("chunks arrays cleanly and handles non-positive chunk size", () => {
    assert.deepEqual(chunkArray([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    assert.deepEqual(chunkArray([], 3), []);
    assert.deepEqual(chunkArray([1, 2], 0), [[1, 2]]);
  });

  it("recursively removes undefined properties while preserving Date and array values", () => {
    const now = new Date("2026-12-28T00:00:00.000Z");
    const input = {
      name: "Item A",
      note: undefined,
      nested: {
        qty: 10,
        extra: undefined,
        createdAt: now,
      },
      list: [{ id: 1, opt: undefined }, "ok"],
    };

    const output = sanitizeForFirestore(input);
    assert.deepEqual(Object.keys(output), ["name", "nested", "list"]);
    assert.deepEqual(Object.keys(output.nested), ["qty", "createdAt"]);
    assert.equal(output.nested.createdAt, now);
    assert.deepEqual(output.list, [{ id: 1 }, "ok"]);
  });
});
