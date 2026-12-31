export function formatDateKeyDDMMYY(date: Date = new Date()): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear()).slice(-2);
  return `${day}${month}${year}`;
}

export function formatSequenceNumber(sequenceNo: number): string {
  const safe = Math.max(1, Math.floor(sequenceNo));
  return String(safe).padStart(3, "0");
}

function cleanSegment(value: string, fallback: string, maxLength: number): string {
  const cleaned = value.replace(/\s*\/\s*/g, " ").replace(/\s+/g, " ").trim();
  return (cleaned || fallback).slice(0, maxLength);
}

/**
 * Formats saved picking recommendation identifier strictly as:
 * `DDMMYY / Kode Customer / Nama Customer / Urut`
 */
export function formatReviewReferenceCode(params: {
  dateKey: string;
  customerNo: string;
  customerName: string;
  sequenceNo: number;
}): string {
  const datePart = params.dateKey.trim().slice(0, 6);
  const codePart = cleanSegment(params.customerNo, "NOCUST", 64);
  const namePart = cleanSegment(params.customerName, "Customer", 120);
  const seqPart = formatSequenceNumber(params.sequenceNo);
  return `${datePart} / ${codePart} / ${namePart} / ${seqPart}`;
}

/**
 * Converts an arbitrary identifier (e.g. Contact Order No) into a safe,
 * deterministic Firestore document ID matching `^[a-zA-Z0-9_-]+$` (<= 128 chars).
 */
export function toSafeFirestoreId(raw: string, prefix = "doc"): string {
  const trimmed = raw.trim();
  const base = trimmed
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  let hash = 2166136261;
  for (let i = 0; i < trimmed.length; i += 1) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(36);
  const core = (base || prefix).slice(0, 110);
  return `${core}-${suffix}`.slice(0, 128);
}

export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) return [Array.from(items)];
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }
  return chunks;
}

/**
 * Recursively removes `undefined` object properties so payloads are accepted
 * by Firestore without throwing invalid-argument errors.
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    if (value instanceof Date) return value;
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry !== undefined) {
        output[key] = sanitizeForFirestore(entry);
      }
    }
    return output as T;
  }
  return value;
}
