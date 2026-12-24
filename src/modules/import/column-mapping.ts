import type { ParsedTabularData, RawTabularRow } from "./tabular-parser";

export interface IndexedImportRow<T> {
  rowNumber: number;
  data: T;
  raw: RawTabularRow;
}

export interface TabularImportResult<T> {
  headers: string[];
  missingColumns: string[];
  rows: IndexedImportRow<T>[];
}

export function normalizeColumnKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function createHeaderLookup(headers: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const header of headers) {
    const normalized = normalizeColumnKey(header);
    if (normalized && !map.has(normalized)) {
      map.set(normalized, header);
    }
  }
  return map;
}

export function findMissingColumns(
  headers: string[],
  requiredColumns: readonly string[],
): string[] {
  const lookup = createHeaderLookup(headers);
  return requiredColumns.filter(
    (column) => !lookup.has(normalizeColumnKey(column)),
  );
}

export function readCell(
  row: RawTabularRow,
  lookup: Map<string, string>,
  columnName: string,
): string {
  const actualHeader = lookup.get(normalizeColumnKey(columnName));
  if (!actualHeader) {
    return "";
  }
  return (row[actualHeader] ?? "").trim();
}

export function readOptionalCell(
  row: RawTabularRow,
  lookup: Map<string, string>,
  columnName: string,
): string | undefined {
  const value = readCell(row, lookup, columnName);
  return value === "" ? undefined : value;
}

export function parseNumericValue(raw: string): number {
  const cleaned = raw.trim();
  if (!cleaned) {
    return Number.NaN;
  }

  const direct = Number(cleaned);
  if (Number.isFinite(direct)) {
    return direct;
  }

  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    const withoutThousands = Number(cleaned.replace(/,/g, ""));
    if (Number.isFinite(withoutThousands)) {
      return withoutThousands;
    }
  }

  return Number.NaN;
}

export function readOptionalNumber(
  row: RawTabularRow,
  lookup: Map<string, string>,
  columnName: string,
): number | undefined {
  const raw = readCell(row, lookup, columnName);
  if (!raw) {
    return undefined;
  }
  const parsed = parseNumericValue(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function mapTabularRows<T>(
  tabular: ParsedTabularData,
  requiredColumns: readonly string[],
  mapper: (row: RawTabularRow, lookup: Map<string, string>) => T,
): TabularImportResult<T> {
  const lookup = createHeaderLookup(tabular.headers);
  const missingColumns = findMissingColumns(tabular.headers, requiredColumns);

  if (missingColumns.length > 0) {
    return {
      headers: tabular.headers,
      missingColumns,
      rows: [],
    };
  }

  const rows: IndexedImportRow<T>[] = tabular.rows.map((raw, index) => ({
    rowNumber: index + 2,
    data: mapper(raw, lookup),
    raw,
  }));

  return {
    headers: tabular.headers,
    missingColumns: [],
    rows,
  };
}
