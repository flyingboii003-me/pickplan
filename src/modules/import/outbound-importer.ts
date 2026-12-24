import type { PlanOutboundRow } from "@/types";
import {
  mapTabularRows,
  parseNumericValue,
  readCell,
  readOptionalCell,
  type TabularImportResult,
} from "./column-mapping";
import {
  parsePastedTabularText,
  parseTabularBuffer,
  type ParsedTabularData,
} from "./tabular-parser";

export const OUTBOUND_REQUIRED_COLUMNS = [
  "Contact Order No",
  "Customer No",
  "Customer Name",
  "Product No",
  "Qty",
] as const;

export function mapPlanOutbound(
  tabular: ParsedTabularData,
): TabularImportResult<PlanOutboundRow> {
  return mapTabularRows(tabular, OUTBOUND_REQUIRED_COLUMNS, (row, lookup) => ({
    contactOrderNo: readCell(row, lookup, "Contact Order No"),
    customerNo: readCell(row, lookup, "Customer No"),
    customerName: readCell(row, lookup, "Customer Name"),
    productNo: readCell(row, lookup, "Product No"),
    qty: parseNumericValue(readCell(row, lookup, "Qty")),
    contactOrderType: readOptionalCell(row, lookup, "Contact Order Type"),
    etd: readOptionalCell(row, lookup, "ETD"),
    dueDate: readOptionalCell(row, lookup, "Due Date"),
    invenOwnership: readOptionalCell(row, lookup, "Inven Ownership"),
    productGrade: readOptionalCell(row, lookup, "Product Grade"),
    productState: readOptionalCell(row, lookup, "Product State"),
  }));
}

export function importOutboundFromBuffer(
  buffer: ArrayBuffer,
): TabularImportResult<PlanOutboundRow> {
  return mapPlanOutbound(parseTabularBuffer(buffer));
}

export function importOutboundFromText(
  text: string,
): TabularImportResult<PlanOutboundRow> {
  return mapPlanOutbound(parsePastedTabularText(text));
}
