import type { PlanInboundRow } from "@/types";
import type { TabularImportResult } from "@/modules/import";
import type { DatasetValidationResult, ValidationIssue } from "./validation-types";

export function validateInboundImport(
  importResult: TabularImportResult<PlanInboundRow>,
): DatasetValidationResult {
  const issues: ValidationIssue[] = [];

  if (importResult.headers.length === 0) {
    issues.push({
      severity: "error",
      code: "EMPTY_DATA",
      message: "Data Plan Inbound kosong atau tidak dapat dibaca.",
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
      message: `Kolom wajib Plan Inbound tidak ditemukan: ${importResult.missingColumns.join(", ")}.`,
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
      message: "Data Plan Inbound tidak memiliki baris isi.",
    });

    return {
      isValidStructure: true,
      hasErrors: true,
      totalRows: 0,
      missingColumns: [],
      issues,
    };
  }

  const roProductRows = new Map<string, number[]>();

  for (const { rowNumber, data } of importResult.rows) {
    if (!data.roNo) {
      issues.push({
        severity: "error",
        code: "EMPTY_RO_NO",
        field: "RO No",
        rowNumber,
        message: `Baris ${rowNumber}: RO No kosong.`,
      });
    }

    if (!data.customerName) {
      issues.push({
        severity: "error",
        code: "EMPTY_CUSTOMER_NAME",
        field: "Customer Name",
        rowNumber,
        message: `Baris ${rowNumber}: Customer Name kosong.`,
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

    if (!Number.isFinite(data.qty) || data.qty <= 0) {
      issues.push({
        severity: "error",
        code: "INVALID_QTY",
        field: "Qty",
        rowNumber,
        message: `Baris ${rowNumber}: Qty kosong, tidak valid, atau kurang dari/sama dengan nol.`,
      });
    }

    if (
      data.skuUnitQty !== undefined &&
      (!Number.isInteger(data.skuUnitQty) || data.skuUnitQty <= 0)
    ) {
      issues.push({
        severity: "error",
        code: "INVALID_SKU_UNIT_QTY",
        field: "SKU Unit Qty",
        rowNumber,
        message: `Baris ${rowNumber}: SKU Unit Qty (UPP) harus berupa bilangan bulat lebih dari 0.`,
      });
    }

    if (data.roNo && data.productNo) {
      const key = `${data.roNo}::${data.productNo}`;
      const existing = roProductRows.get(key) ?? [];
      existing.push(rowNumber);
      roProductRows.set(key, existing);
    }
  }

  for (const [key, rowNumbers] of roProductRows.entries()) {
    if (rowNumbers.length > 1) {
      const [roNo, productNo] = key.split("::");
      issues.push({
        severity: "warning",
        code: "DUPLICATE_INBOUND_PRODUCT",
        message: `Product No "${productNo}" pada RO "${roNo}" muncul lebih dari satu kali (baris ${rowNumbers.join(", ")}). Qty akan digabungkan.`,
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
