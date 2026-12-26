import type { WmsInventoryRow } from "@/types";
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

export const WMS_REQUIRED_COLUMNS = [
  "Location No",
  "Product No",
  "Product Name",
  "Available Qty",
  "Product Grade",
  "Product State",
] as const;

export function mapWmsInventory(
  tabular: ParsedTabularData,
): TabularImportResult<WmsInventoryRow> {
  return mapTabularRows(tabular, WMS_REQUIRED_COLUMNS, (row, lookup) => ({
    locationNo: readCell(row, lookup, "Location No"),
    productNo: readCell(row, lookup, "Product No"),
    productName: readCell(row, lookup, "Product Name"),
    availableQty: parseNumericValue(readCell(row, lookup, "Available Qty")),
    productGrade: readCell(row, lookup, "Product Grade"),
    productState: readCell(row, lookup, "Product State"),
    remainQty: readOptionalNumber(row, lookup, "Remain Qty"),
    piPlanQty: readOptionalNumber(row, lookup, "PI Plan Qty"),
    pwPlanQty: readOptionalNumber(row, lookup, "PW Plan Qty"),
    invenNo: readOptionalCell(row, lookup, "Inven No"),
    lotNo: readOptionalCell(row, lookup, "Lot No"),
    palletNo: readOptionalCell(row, lookup, "Pallet No"),
    remark: readOptionalCell(row, lookup, "Remark"),
    zoneNo: readOptionalCell(row, lookup, "Zone No"),
    productionDate: readOptionalCell(row, lookup, "Production Date"),
    expiryDate: readOptionalCell(row, lookup, "Expiry Date"),
    skuUnitQty: readOptionalNumber(row, lookup, "SKU Unit Qty"),
  }));
}

export function importWmsFromBuffer(
  buffer: ArrayBuffer,
): TabularImportResult<WmsInventoryRow> {
  return mapWmsInventory(parseTabularBuffer(buffer));
}

export function importWmsFromText(
  text: string,
): TabularImportResult<WmsInventoryRow> {
  return mapWmsInventory(parsePastedTabularText(text));
}
