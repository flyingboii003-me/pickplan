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
  "RO No",
  "Customer Name",
  "Product No",
  "Product Name",
  "Qty",
] as const;

export const INBOUND_TEMPLATE_COLUMNS = [
  "RO No",
  "Customer No",
  "Customer Name",
  "Product No",
  "Product Name",
  "Qty",
  "SKU Unit Qty",
  "Tanggal",
  "Pengirim",
  "No Aju Ra",
  "No Container",
  "No Seal",
  "No Polisi",
] as const;

export function mapPlanInbound(
  tabular: ParsedTabularData,
): TabularImportResult<PlanInboundRow> {
  return mapTabularRows(tabular, INBOUND_REQUIRED_COLUMNS, (row, lookup) => ({
    roNo: readCell(row, lookup, "RO No"),
    customerNo: readOptionalCell(row, lookup, "Customer No"),
    customerName: readCell(row, lookup, "Customer Name"),
    productNo: readCell(row, lookup, "Product No"),
    productName: readCell(row, lookup, "Product Name"),
    qty: parseNumericValue(readCell(row, lookup, "Qty")),
    skuUnitQty: readOptionalNumber(row, lookup, "SKU Unit Qty"),
    planDate: readOptionalCell(row, lookup, "Tanggal"),
    sender: readOptionalCell(row, lookup, "Pengirim"),
    ajuRaNo: readOptionalCell(row, lookup, "No Aju Ra"),
    containerNo: readOptionalCell(row, lookup, "No Container"),
    sealNo: readOptionalCell(row, lookup, "No Seal"),
    policeNo: readOptionalCell(row, lookup, "No Polisi"),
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
