import type { PlanOutboundRow } from "@/types";
import type { TabularImportResult } from "@/modules/import";
import type { DatasetValidationResult, ValidationIssue } from "./validation-types";

export function validateOutboundImport(
  importResult: TabularImportResult<PlanOutboundRow>,
): DatasetValidationResult {
  const issues: ValidationIssue[] = [];

  if (importResult.headers.length === 0) {
    issues.push({
      severity: "error",
      code: "EMPTY_DATA",
      message: "Data Plan Outbound kosong atau tidak dapat dibaca.",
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
      message: `Kolom wajib Plan Outbound tidak ditemukan: ${importResult.missingColumns.join(", ")}.`,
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
      message: "Data Plan Outbound tidak memiliki baris isi.",
    });

    return {
      isValidStructure: true,
      hasErrors: true,
      totalRows: 0,
      missingColumns: [],
      issues,
    };
  }

  const shipmentProductRows = new Map<string, number[]>();

  for (const { rowNumber, data } of importResult.rows) {
    if (!data.contactOrderNo) {
      issues.push({
        severity: "error",
        code: "EMPTY_CONTACT_ORDER_NO",
        field: "Contact Order No",
        rowNumber,
        message: `Baris ${rowNumber}: Contact Order No kosong.`,
      });
    }

    if (!data.customerNo) {
      issues.push({
        severity: "error",
        code: "EMPTY_CUSTOMER_NO",
        field: "Customer No",
        rowNumber,
        message: `Baris ${rowNumber}: Customer No kosong.`,
      });
    }

    if (!data.customerName) {
      issues.push({
        severity: "warning",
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

    if (!Number.isFinite(data.qty) || data.qty <= 0) {
      issues.push({
        severity: "error",
        code: "INVALID_QTY",
        field: "Qty",
        rowNumber,
        message: `Baris ${rowNumber}: Qty kosong, tidak valid, atau bernilai kurang dari/sama dengan nol.`,
      });
    }

    if (data.contactOrderNo && data.productNo) {
      const key = `${data.contactOrderNo}::${data.productNo}`;
      const existing = shipmentProductRows.get(key) ?? [];
      existing.push(rowNumber);
      shipmentProductRows.set(key, existing);
    }
  }

  for (const [key, rowNumbers] of shipmentProductRows.entries()) {
    if (rowNumbers.length > 1) {
      const [contactOrderNo, productNo] = key.split("::");
      issues.push({
        severity: "warning",
        code: "DUPLICATE_SHIPMENT_PRODUCT",
        message: `Product No "${productNo}" pada shipment "${contactOrderNo}" muncul lebih dari satu kali (baris ${rowNumbers.join(", ")}).`,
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
