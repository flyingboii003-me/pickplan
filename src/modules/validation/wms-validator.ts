import type { WmsInventoryRow } from "@/types";
import type { TabularImportResult } from "@/modules/import";
import { parseLocationNo } from "./location-parser";
import type { DatasetValidationResult, ValidationIssue } from "./validation-types";

export function validateWmsImport(
  importResult: TabularImportResult<WmsInventoryRow>,
): DatasetValidationResult {
  const issues: ValidationIssue[] = [];

  if (importResult.headers.length === 0) {
    issues.push({
      severity: "error",
      code: "EMPTY_DATA",
      message: "Data WMS Inventory kosong atau tidak dapat dibaca.",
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
      message: `Kolom wajib WMS Inventory tidak ditemukan: ${importResult.missingColumns.join(", ")}.`,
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
      message: "Data WMS Inventory tidak memiliki baris isi.",
    });

    return {
      isValidStructure: true,
      hasErrors: true,
      totalRows: 0,
      missingColumns: [],
      issues,
    };
  }

  const productLocationCounts = new Map<string, number>();

  for (const { rowNumber, data } of importResult.rows) {
    if (!data.locationNo) {
      issues.push({
        severity: "error",
        code: "EMPTY_LOCATION_NO",
        field: "Location No",
        rowNumber,
        message: `Baris ${rowNumber}: Location No kosong.`,
      });
    } else if (!parseLocationNo(data.locationNo)) {
      issues.push({
        severity: "warning",
        code: "INVALID_LOCATION_FORMAT",
        field: "Location No",
        rowNumber,
        message: `Baris ${rowNumber}: Format Location No "${data.locationNo}" tidak sesuai pola lokasi rak, lokasi staging STG-A/B/C-xxx (tepat 3 digit angka), atau suffix D digunakan di luar rack double-deep yang diizinkan.`,
      });
    }

    if (!data.productNo) {
      issues.push({
        severity: "error",
        code: "EMPTY_PRODUCT_NO",
        field: "Product No",
        rowNumber,
        message: `Baris ${rowNumber}: Product No kosong.`,
      });
    }

    if (!data.productName) {
      issues.push({
        severity: "warning",
        code: "EMPTY_PRODUCT_NAME",
        field: "Product Name",
        rowNumber,
        message: `Baris ${rowNumber}: Product Name kosong.`,
      });
    }

    if (!Number.isFinite(data.availableQty) || data.availableQty < 0) {
      issues.push({
        severity: "error",
        code: "INVALID_AVAILABLE_QTY",
        field: "Available Qty",
        rowNumber,
        message: `Baris ${rowNumber}: Available Qty tidak valid atau bernilai negatif.`,
      });
    }

    if (data.productNo && data.locationNo) {
      const key = `${data.productNo}::${data.locationNo.toUpperCase()}`;
      productLocationCounts.set(key, (productLocationCounts.get(key) ?? 0) + 1);
    }
  }

  let duplicateGroupCount = 0;
  for (const count of productLocationCounts.values()) {
    if (count > 1) {
      duplicateGroupCount += 1;
    }
  }

  if (duplicateGroupCount > 0) {
    issues.push({
      severity: "info",
      code: "DUPLICATE_PRODUCT_LOCATION",
      message: `Terdapat ${duplicateGroupCount} kombinasi Product No dan Location No yang muncul lebih dari satu baris (akan digabungkan saat pengolahan stok).`,
    });
  }

  return {
    isValidStructure: true,
    hasErrors: issues.some((issue) => issue.severity === "error"),
    totalRows: importResult.rows.length,
    missingColumns: [],
    issues,
  };
}
