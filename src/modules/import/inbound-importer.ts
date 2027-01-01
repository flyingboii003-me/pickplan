import type { PlanInboundRow } from "@/types";
import {
  mapTabularRows,
  parseNumericValue,
  readCell,
  readOptionalCell,
  readOptionalNumber,
  type TabularImportResult,
} from "./column-mapping";
import {
  parsePastedTabularText,
  parseTabularBuffer,
  type ParsedTabularData,
} from "./tabular-parser";

export const INBOUND_REQUIRED_COLUMNS = [
  "Contact Order No",
  "Product No",
  "Product Name",
  "Qty",
] as const;

export const INBOUND_TEMPLATE_COLUMNS = [
  "Contact Order No",
  "Product No",
  "Product Name",
  "Qty",
] as const;

export function mapPlanInbound(
  tabular: ParsedTabularData,
): TabularImportResult<PlanInboundRow> {
  return mapTabularRows(tabular, INBOUND_REQUIRED_COLUMNS, (row, lookup) => ({
    roNo: readCell(row, lookup, "Contact Order No"),
    customerNo: readOptionalCell(row, lookup, "Customer No"),
    customerName: readCell(row, lookup, "Customer Name"),
    productNo: readCell(row, lookup, "Product No"),
    productName: readCell(row, lookup, "Product Name"),
    qty: parseNumericValue(readCell(row, lookup, "Qty")),
    skuUnitQty: readOptionalNumber(row, lookup, "SKU Unit Qty"),
  }));
}

export function importInboundFromBuffer(
  buffer: ArrayBuffer,
): TabularImportResult<PlanInboundRow> {
  return mapPlanInbound(parseTabularBuffer(buffer));
}

export function importInboundFromText(
  text: string,
): TabularImportResult<PlanInboundRow> {
  return mapPlanInbound(parsePastedTabularText(text));
}
