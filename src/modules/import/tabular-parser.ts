import * as XLSX from "xlsx";

export type TabularCell = string | number | boolean | null | undefined;
export type RawTabularRow = Record<string, string>;

export interface ParsedTabularData {
  headers: string[];
  rows: RawTabularRow[];
}

function normalizeHeader(value: unknown): string {
  return String(value ?? "")
    .replace(/\uFEFF/g, "")
    .trim();
}

function normalizeCell(value: TabularCell): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).trim();
}

function matrixToTabularData(matrix: TabularCell[][]): ParsedTabularData {
  const nonEmptyRows = matrix.filter((row) =>
    row.some((cell) => normalizeCell(cell) !== ""),
  );

  if (nonEmptyRows.length === 0) {
    return { headers: [], rows: [] };
  }

  const rawHeaders = nonEmptyRows[0];
  const headers = rawHeaders.map((header) => normalizeHeader(header));
  const validHeaderIndices = headers
    .map((header, index) => ({ header, index }))
    .filter((entry) => entry.header !== "");

  const rows: RawTabularRow[] = [];

  for (let rowIndex = 1; rowIndex < nonEmptyRows.length; rowIndex += 1) {
    const sourceRow = nonEmptyRows[rowIndex];
    const record: RawTabularRow = {};
    let hasValue = false;

    for (const { header, index } of validHeaderIndices) {
      const value = normalizeCell(sourceRow[index]);
      if (value !== "") {
        hasValue = true;
      }
      record[header] = value;
    }

    if (hasValue) {
      rows.push(record);
    }
  }

  return {
    headers: validHeaderIndices.map((entry) => entry.header),
    rows,
  };
}

function detectDelimiter(text: string): string {
  const firstLine =
    text
      .split(/\r?\n/)
      .find((line) => line.trim() !== "") ?? "";

  if (firstLine.includes("\t")) {
    return "\t";
  }

  const semicolonCount = (firstLine.match(/;/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;

  return semicolonCount > commaCount ? ";" : ",";
}

function splitDelimitedText(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (!inQuotes && char === delimiter) {
      currentRow.push(currentCell);
      currentCell = "";
      continue;
    }

    if (!inQuotes && (char === "\n" || char === "\r")) {
      if (char === "\r" && nextChar === "\n") {
        i += 1;
      }
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = "";
      continue;
    }

    currentCell += char;
  }

  if (currentCell !== "" || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

export function parseTabularBuffer(buffer: ArrayBuffer): ParsedTabularData {
  const workbook = XLSX.read(buffer, { type: "array" });
  const firstSheetName = workbook.SheetNames[0];

  if (!firstSheetName) {
    return { headers: [], rows: [] };
  }

  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<TabularCell[]>(sheet, {
    header: 1,
    raw: true,
    defval: "",
  });

  return matrixToTabularData(matrix);
}

export function parsePastedTabularText(text: string): ParsedTabularData {
  const trimmed = text.trim();
  if (!trimmed) {
    return { headers: [], rows: [] };
  }

  const delimiter = detectDelimiter(trimmed);
  const matrix = splitDelimitedText(trimmed, delimiter);
  return matrixToTabularData(matrix);
}

export function downloadTemplateWorkbook(
  columns: readonly string[],
  sheetName: string,
  fileName: string,
): void {
  const worksheet = XLSX.utils.aoa_to_sheet([[...columns]]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  XLSX.writeFile(workbook, fileName);
}
