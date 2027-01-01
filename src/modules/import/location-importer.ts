import type { MasterLocationRecord } from "@/types";
import {
  mapTabularRows,
  readCell,
  type TabularImportResult,
} from "./column-mapping";
import {
  parsePastedTabularText,
  type ParsedTabularData,
} from "./tabular-parser";

export const MASTER_LOCATION_REQUIRED_COLUMNS = [
  "Location No",
  "Location Type",
  "Zone No",
] as const;

export function mapMasterLocations(
  tabular: ParsedTabularData,
): TabularImportResult<MasterLocationRecord> {
  return mapTabularRows(
    tabular,
    MASTER_LOCATION_REQUIRED_COLUMNS,
    (row, lookup) => ({
      locationNo: readCell(row, lookup, "Location No").toUpperCase(),
      locationType: readCell(row, lookup, "Location Type"),
      zoneNo: readCell(row, lookup, "Zone No").toUpperCase(),
    }),
  );
}

export function importMasterLocationsFromText(
  text: string,
): TabularImportResult<MasterLocationRecord> {
  return mapMasterLocations(parsePastedTabularText(text));
}
