"use client";

import { useMemo, useState } from "react";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import {
  importOutboundFromBuffer,
  importOutboundFromText,
  importWmsFromBuffer,
  importWmsFromText,
  OUTBOUND_REQUIRED_COLUMNS,
  WMS_REQUIRED_COLUMNS,
  type IndexedImportRow,
} from "@/modules/import";
import {
  validateOutboundAgainstWms,
  validateOutboundImport,
  validateWmsImport,
  type DatasetValidationResult,
} from "@/modules/validation";
import type { PlanOutboundRow, WmsInventoryRow } from "@/types";
import { DataImportPanel, type PreviewColumn } from "./data-import-panel";

const WMS_PREVIEW_COLUMNS: readonly PreviewColumn<WmsInventoryRow>[] = [
  { header: "Location No", render: (row) => row.locationNo },
  { header: "Product No", render: (row) => row.productNo },
  { header: "Product Name", render: (row) => row.productName },
  {
    header: "Available Qty",
    alignRight: true,
    render: (row) => (Number.isFinite(row.availableQty) ? row.availableQty : "-"),
  },
  { header: "Product State", render: (row) => row.productState },
];

const OUTBOUND_PREVIEW_COLUMNS: readonly PreviewColumn<PlanOutboundRow>[] = [
  { header: "Contact Order No", render: (row) => row.contactOrderNo },
  { header: "Customer No", render: (row) => row.customerNo },
  { header: "Customer Name", render: (row) => row.customerName },
  { header: "Product No", render: (row) => row.productNo },
  {
    header: "Qty",
    alignRight: true,
    render: (row) => (Number.isFinite(row.qty) ? row.qty : "-"),
  },
];

export function PickplanWorkspace() {
  const [wmsRows, setWmsRows] = useState<IndexedImportRow<WmsInventoryRow>[]>([]);
  const [wmsValidation, setWmsValidation] = useState<DatasetValidationResult | null>(null);
  const [outboundRows, setOutboundRows] = useState<IndexedImportRow<PlanOutboundRow>[]>([]);
  const [outboundValidation, setOutboundValidation] =
    useState<DatasetValidationResult | null>(null);

  const crossValidation = useMemo(() => {
    if (
      !wmsValidation?.isValidStructure ||
      !outboundValidation?.isValidStructure ||
      wmsRows.length === 0 ||
      outboundRows.length === 0
    ) {
      return null;
    }

    return validateOutboundAgainstWms(wmsRows, outboundRows);
  }, [wmsRows, wmsValidation, outboundRows, outboundValidation]);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <DataImportPanel
          title="WMS Inventory"
          requiredColumns={WMS_REQUIRED_COLUMNS}
          previewColumns={WMS_PREVIEW_COLUMNS}
          pastePlaceholder={"Location No\tProduct No\tProduct Name\tAvailable Qty\tProduct Grade\tProduct State"}
          importFromBuffer={importWmsFromBuffer}
          importFromText={importWmsFromText}
          validateResult={validateWmsImport}
          onDataChange={(rows, validation) => {
            setWmsRows(rows);
            setWmsValidation(validation);
          }}
        />

        <DataImportPanel
          title="Plan Outbound"
          requiredColumns={OUTBOUND_REQUIRED_COLUMNS}
          previewColumns={OUTBOUND_PREVIEW_COLUMNS}
          pastePlaceholder={"Contact Order No\tCustomer No\tCustomer Name\tProduct No\tQty"}
          importFromBuffer={importOutboundFromBuffer}
          importFromText={importOutboundFromText}
          validateResult={validateOutboundImport}
          onDataChange={(rows, validation) => {
            setOutboundRows(rows);
            setOutboundValidation(validation);
          }}
        />
      </div>

      {crossValidation && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <CardTitle>Pencocokan Data (Product No)</CardTitle>
            <Badge
              variant={
                crossValidation.distinctMissingProductNos.length > 0 ? "warning" : "success"
              }
            >
              {crossValidation.distinctMissingProductNos.length > 0
                ? `${crossValidation.distinctMissingProductNos.length} SKU belum ditemukan`
                : "Semua SKU ditemukan di WMS"}
            </Badge>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {crossValidation.distinctMissingProductNos.length > 0 ? (
              <div className="space-y-1.5 text-foreground">
                <p>
                  Product No berikut ada pada Plan Outbound tetapi tidak ditemukan di WMS
                  Inventory:
                </p>
                <p className="font-mono text-xs">
                  {crossValidation.distinctMissingProductNos.join(", ")}
                </p>
              </div>
            ) : (
              <p>Seluruh Product No pada Plan Outbound cocok dengan data WMS Inventory.</p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
