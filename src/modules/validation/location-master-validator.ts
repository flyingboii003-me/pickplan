import type { TabularImportResult } from "@/modules/import";
import type { MasterLocationRecord } from "@/types";
import type { DatasetValidationResult, ValidationIssue } from "./validation-types";

export const MASTER_LOCATION_MAX_LENGTHS = {
  locationNo: 64,
  locationType: 60,
  zoneNo: 40,
} as const;

export function validateMasterLocationImport(
  importResult: TabularImportResult<MasterLocationRecord>,
): DatasetValidationResult {
  const issues: ValidationIssue[] = [];

  if (importResult.headers.length === 0) {
    issues.push({
      severity: "error",
      code: "EMPTY_DATA",
      message: "Data Master Lokasi kosong atau tidak dapat dibaca.",
    });

    return {
      isValidStructure: false,
      hasErrors: true,
      totalRows: 0,
      missingColumns: importResult.missingColumns,
      issues,
    };
  }

  if (importResult.missingColumns.length > 0) {
    issues.push({
      severity: "error",
      code: "MISSING_COLUMNS",
      message: `Header wajib tidak ditemukan: ${importResult.missingColumns.join(", ")}.`,
    });

    return {
      isValidStructure: false,
      hasErrors: true,
      totalRows: 0,
      missingColumns: importResult.missingColumns,
      issues,
    };
  }

  if (importResult.rows.length === 0) {
    issues.push({
      severity: "error",
      code: "NO_DATA_ROWS",
      message: "Tidak ada baris data lokasi di bawah header.",
    });

    return {
      isValidStructure: true,
      hasErrors: true,
      totalRows: 0,
      missingColumns: [],
      issues,
    };
  }

  const seenRows = new Map<string, number[]>();

  for (const { rowNumber, data } of importResult.rows) {
    if (!data.locationNo) {
      issues.push({
        severity: "error",
        code: "EMPTY_LOCATION_NO",
        field: "Location No",
        rowNumber,
        message: `Baris ${rowNumber}: Location No kosong.`,
      });
    } else if (data.locationNo.length > MASTER_LOCATION_MAX_LENGTHS.locationNo) {
      issues.push({
        severity: "error",
        code: "LOCATION_NO_TOO_LONG",
        field: "Location No",
        rowNumber,
        message: `Baris ${rowNumber}: Location No melebihi ${MASTER_LOCATION_MAX_LENGTHS.locationNo} karakter.`,
      });
    }

    if (!data.locationType) {
      issues.push({
        severity: "error",
        code: "EMPTY_LOCATION_TYPE",
        field: "Location Type",
        rowNumber,
        message: `Baris ${rowNumber}: Location Type kosong.`,
      });
    } else if (
      data.locationType.length > MASTER_LOCATION_MAX_LENGTHS.locationType
    ) {
      issues.push({
        severity: "error",
        code: "LOCATION_TYPE_TOO_LONG",
        field: "Location Type",
        rowNumber,
        message: `Baris ${rowNumber}: Location Type melebihi ${MASTER_LOCATION_MAX_LENGTHS.locationType} karakter.`,
      });
    }

    if (!data.zoneNo) {
      issues.push({
        severity: "error",
        code: "EMPTY_ZONE_NO",
        field: "Zone No",
        rowNumber,
        message: `Baris ${rowNumber}: Zone No kosong.`,
      });
    } else if (data.zoneNo.length > MASTER_LOCATION_MAX_LENGTHS.zoneNo) {
      issues.push({
        severity: "error",
        code: "ZONE_NO_TOO_LONG",
        field: "Zone No",
        rowNumber,
        message: `Baris ${rowNumber}: Zone No melebihi ${MASTER_LOCATION_MAX_LENGTHS.zoneNo} karakter.`,
      });
    }

    if (data.locationNo) {
      const existing = seenRows.get(data.locationNo) ?? [];
      existing.push(rowNumber);
      seenRows.set(data.locationNo, existing);
    }
  }

  for (const [locationNo, rowNumbers] of seenRows.entries()) {
    if (rowNumbers.length > 1) {
      issues.push({
        severity: "warning",
        code: "DUPLICATE_LOCATION_NO",
        message: `Location No "${locationNo}" muncul lebih dari sekali (baris ${rowNumbers.join(", ")}). Baris terakhir akan dipakai.`,
      });
    }
  }

  return {
    isValidStructure: true,
    hasErrors: issues.some((issue) => issue.severity === "error"),
    totalRows: importResult.rows.length,
    missingColumns: [],
    issues,
  };
}
