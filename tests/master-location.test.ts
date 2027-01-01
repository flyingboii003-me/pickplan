import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importMasterLocationsFromText } from "../src/modules/import/location-importer";
import { mergeMasterLocations } from "../src/modules/persistence/master-location-repository";
import { validateMasterLocationImport } from "../src/modules/validation/location-master-validator";

describe("master location copy-paste importer & validator", () => {
  it("parses valid Excel TSV rows with Location No, Location Type, Zone No headers", () => {
    const tsv = [
      "Location No\tLocation Type\tZone No",
      "nk-01-01\tRack\tnk",
      "nl-02-03d\tDouble-Deep\tnl",
      "stg-a-001\tStaging\tstg",
    ].join("\n");

    const imported = importMasterLocationsFromText(tsv);
    assert.deepEqual(imported.missingColumns, []);
    assert.equal(imported.rows.length, 3);
    assert.deepEqual(imported.rows[0].data, {
      locationNo: "NK-01-01",
      locationType: "Rack",
      zoneNo: "NK",
    });

    const validation = validateMasterLocationImport(imported);
    assert.equal(validation.isValidStructure, true);
    assert.equal(validation.hasErrors, false);
    assert.equal(validation.issues.length, 0);
  });

  it("rejects missing required headers and flags empty fields + duplicates", () => {
    const missing = importMasterLocationsFromText("Location No\tZone No\nNK-01-01\tNK");
    const missingVal = validateMasterLocationImport(missing);
    assert.equal(missingVal.isValidStructure, false);
    assert.equal(missingVal.hasErrors, true);

    const invalid = importMasterLocationsFromText(
      [
        "Location No\tLocation Type\tZone No",
        "NK-01-01\t\tNK",
        "NK-01-01\tRack\tNK",
        "NK-01-02\tRack\t",
      ].join("\n"),
    );
    const validation = validateMasterLocationImport(invalid);
    assert.equal(validation.hasErrors, true);
    assert.ok(validation.issues.some((i) => i.code === "EMPTY_LOCATION_TYPE"));
    assert.ok(validation.issues.some((i) => i.code === "EMPTY_ZONE_NO"));
    assert.ok(validation.issues.some((i) => i.code === "DUPLICATE_LOCATION_NO"));
  });

  it("merges and sorts locations while counting new vs updated items accurately", () => {
    const existing = [
      { locationNo: "NK-01-02", locationType: "Rack", zoneNo: "NK" },
      { locationNo: "NK-01-01", locationType: "Rack", zoneNo: "NK" },
    ];
    const incoming = [
      { locationNo: "nk-01-01", locationType: "Double-Deep", zoneNo: "NK" },
      { locationNo: "STG-A-001", locationType: "Staging", zoneNo: "STG" },
      { locationNo: "STG-A-001", locationType: "Staging Area", zoneNo: "STG" },
    ];

    const { merged, summary } = mergeMasterLocations(existing, incoming);
    assert.deepEqual(summary, { addedCount: 1, updatedCount: 1, totalCount: 3 });
    assert.deepEqual(
      merged.map((m) => m.locationNo),
      ["NK-01-01", "NK-01-02", "STG-A-001"],
    );
    assert.equal(merged[0].locationType, "Double-Deep");
    assert.equal(merged[2].locationType, "Staging Area");
  });
});
