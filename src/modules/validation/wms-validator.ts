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
  const uppGroups = new Map<
    string,
    {
      locationNo: string;
      productNo: string;
      kind: "Staging" | "Double-Deep";
      values: Set<number>;
    }
  >();

  for (const { rowNumber, data } of importResult.rows) {
    const parsedLocation = data.locationNo ? parseLocationNo(data.locationNo) : null;

    if (!data.locationNo) {
      issues.push({
        severity: "error",
        code: "EMPTY_LOCATION_NO",
        field: "Location No",
        rowNumber,
        message: `Baris ${rowNumber}: Location No kosong.`,
      });
    } else if (!parsedLocation) {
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

    const isEligibleRow =
      data.productState.trim() === "Normal" &&
      data.productGrade.trim() === "(200) Finished Goods" &&
      Number.isFinite(data.availableQty) &&
      data.availableQty > 0;

    if (
      isEligibleRow &&
      parsedLocation &&
      (parsedLocation.locationType === "staging" || parsedLocation.isDeep)
    ) {
      const kind: "Staging" | "Double-Deep" =
        parsedLocation.locationType === "staging" ? "Staging" : "Double-Deep";
      const upp = data.skuUnitQty;
      if (typeof upp !== "number" || !Number.isInteger(upp) || upp <= 0) {
        issues.push({
          severity: "error",
          code: "INVALID_SKU_UNIT_QTY",
          field: "SKU Unit Qty",
          rowNumber,
          message: `Baris ${rowNumber}: SKU Unit Qty (UPP) wajib bilangan bulat positif untuk lokasi ${kind} "${data.locationNo}" (SKU "${data.productNo || "-"}").`,
        });
      } else if (data.productNo) {
        const locationKey =
          parsedLocation.locationType === "staging"
            ? `STG-${parsedLocation.stagingArea}-${parsedLocation.stagingPosition}`
            : `${parsedLocation.zone}-${parsedLocation.rackingPosition}-${parsedLocation.level}${parsedLocation.isDeep ? "D" : ""}`;
        const groupKey = `${data.productNo.trim()}::${locationKey}`;
        const existing = uppGroups.get(groupKey);
        if (existing) {
          existing.values.add(upp);
        } else {
          uppGroups.set(groupKey, {
            locationNo: parsedLocation.raw,
            productNo: data.productNo.trim(),
            kind,
            values: new Set([upp]),
          });
        }
      }
    }

    if (data.productNo && data.locationNo) {
      const key = `${data.productNo}::${data.locationNo.toUpperCase()}`;
      productLocationCounts.set(key, (productLocationCounts.get(key) ?? 0) + 1);
    }
  }

  for (const group of uppGroups.values()) {
    if (group.values.size > 1) {
      const valuesText = [...group.values].sort((a, b) => a - b).join(", ");
      issues.push({
        severity: "error",
        code: "CONFLICTING_SKU_UNIT_QTY",
        field: "SKU Unit Qty",
        message: `Konflik SKU Unit Qty (UPP) antar lot pada lokasi ${group.kind} "${group.locationNo}" untuk SKU "${group.productNo}" (nilai ditemukan: ${valuesText}).`,
      });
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
