export type ValidationSeverity = "error" | "warning" | "info";

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  message: string;
  rowNumber?: number;
  field?: string;
}

export interface DatasetValidationResult {
  isValidStructure: boolean;
  hasErrors: boolean;
  totalRows: number;
  missingColumns: string[];
  issues: ValidationIssue[];
}

export interface MissingProductIssue {
  rowNumber: number;
  contactOrderNo: string;
  productNo: string;
}

export interface CrossValidationResult {
  missingProductsInWms: MissingProductIssue[];
  distinctMissingProductNos: string[];
}
