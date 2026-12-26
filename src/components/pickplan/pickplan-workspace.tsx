"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import {
  importOutboundFromBuffer,
  importOutboundFromText,
  importWmsFromBuffer,
  importWmsFromText,
  OUTBOUND_REQUIRED_COLUMNS,
  WMS_REQUIRED_COLUMNS,
} from "@/modules/import";
import { validateOutboundImport, validateWmsImport } from "@/modules/validation";
import type { PlanOutboundRow, WmsInventoryRow } from "@/types";
import { DataImportPanel, type PreviewColumn } from "./data-import-panel";
import { usePickplan } from "./pickplan-provider";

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
  const {
    wmsRows,
    wmsValidation,
    outboundRows,
    outboundValidation,
    crossValidation,
    stockResult,
    shipments,
    setWmsData,
    setOutboundData,
  } = usePickplan();

  const canProceedToShipment =
    Boolean(wmsValidation?.isValidStructure) &&
    Boolean(outboundValidation?.isValidStructure) &&
    shipments.length > 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <DataImportPanel
          title="WMS Inventory"
          requiredColumns={WMS_REQUIRED_COLUMNS}
          previewColumns={WMS_PREVIEW_COLUMNS}
          pastePlaceholder={"Location No\tProduct No\tProduct Name\tAvailable Qty\tProduct Grade\tProduct State"}
          initialRows={wmsRows}
          initialValidation={wmsValidation}
          importFromBuffer={importWmsFromBuffer}
          importFromText={importWmsFromText}
          validateResult={validateWmsImport}
          onDataChange={setWmsData}
        />

        <DataImportPanel
          title="Plan Outbound"
          requiredColumns={OUTBOUND_REQUIRED_COLUMNS}
          previewColumns={OUTBOUND_PREVIEW_COLUMNS}
          pastePlaceholder={"Contact Order No\tCustomer No\tCustomer Name\tProduct No\tQty"}
          downloadTemplateColumns={OUTBOUND_REQUIRED_COLUMNS}
          initialRows={outboundRows}
          initialValidation={outboundValidation}
          importFromBuffer={importOutboundFromBuffer}
          importFromText={importOutboundFromText}
          validateResult={validateOutboundImport}
          onDataChange={setOutboundData}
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
          <CardContent className="space-y-4 text-xs text-muted-foreground">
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

            {stockResult && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span>
                    Stok eligible:{" "}
                    <strong className="text-foreground">
                      {stockResult.eligibleGroups.length} grup lokasi
                    </strong>{" "}
                    ({stockResult.totalEligibleQty} karton)
                  </span>
                  <span>
                    Shipment tersedia:{" "}
                    <strong className="text-foreground">{shipments.length}</strong>
                  </span>
                </div>

                {canProceedToShipment && (
                  <Link href="/shipment">
                    <Button size="sm">
                      Pilih Shipment
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
