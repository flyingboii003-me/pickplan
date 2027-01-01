"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import { formatFirestoreErrorMessage } from "@/lib/firebase";
import { formatDateTime, formatNumber } from "@/lib/format";
import {
  importInboundFromBuffer,
  importInboundFromText,
  importOutboundFromBuffer,
  importOutboundFromText,
  importWmsFromBuffer,
  importWmsFromText,
  INBOUND_REQUIRED_COLUMNS,
  INBOUND_TEMPLATE_COLUMNS,
  OUTBOUND_REQUIRED_COLUMNS,
  WMS_REQUIRED_COLUMNS,
  type IndexedImportRow,
} from "@/modules/import";
import { resolveInboundUpp, splitQtyByUpp } from "@/modules/inbound";
import {
  validateInboundImport,
  validateOutboundImport,
  validateWmsImport,
  type DatasetValidationResult,
} from "@/modules/validation";
import type { PlanInboundRow, PlanOutboundRow, WmsInventoryRow } from "@/types";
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
    wmsMeta,
    wmsValidation,
    outboundRows,
    outboundValidation,
    inboundPlans,
    inboundRows,
    inboundValidation,
    wmsUppMap,
    crossValidation,
    stockResult,
    shipments,
    activeReservedReviewCount,
    completedReviewCount,
    hasHydratedWorkspace,
    workspaceError,
    commitWmsImport,
    commitOutboundImport,
    commitInboundImport,
  } = usePickplan();

  const inboundPreviewColumns: readonly PreviewColumn<PlanInboundRow>[] = [
    { header: "Contact Order No", render: (row) => row.roNo },
    { header: "Product No", render: (row) => row.productNo },
    { header: "Product Name", render: (row) => row.productName },
    {
      header: "Qty",
      alignRight: true,
      render: (row) => (Number.isFinite(row.qty) ? row.qty : "-"),
    },
    {
      header: "SKU Unit Qty (WMS)",
      alignRight: true,
      render: (row) => {
        const upp = resolveInboundUpp(row.productNo, row.skuUnitQty, wmsUppMap);
        if (!upp) return "Belum ada";
        const pallets = splitQtyByUpp(row.qty, upp).length;
        return `${upp} (${pallets} pl)`;
      },
    },
  ];

  const inboundUppStats = (() => {
    const distinctSkus = new Map<string, number | undefined>();
    for (const entry of inboundRows) {
      const sku = entry.data.productNo.trim();
      if (!sku) continue;
      if (!distinctSkus.has(sku)) {
        distinctSkus.set(sku, resolveInboundUpp(sku, entry.data.skuUnitQty, wmsUppMap));
      }
    }
    const missingSkus: string[] = [];
    for (const [sku, upp] of distinctSkus.entries()) {
      if (!upp) missingSkus.push(sku);
    }
    return {
      totalSkus: distinctSkus.size,
      matchedSkus: distinctSkus.size - missingSkus.length,
      missingSkus,
    };
  })();

  const [wmsSaving, setWmsSaving] = useState(false);
  const [wmsStatus, setWmsStatus] = useState<string | null>(null);
  const [wmsSaveError, setWmsSaveError] = useState<string | null>(null);
  const [releaseOnWmsUpload, setReleaseOnWmsUpload] = useState(true);

  const [outboundSaving, setOutboundSaving] = useState(false);
  const [outboundStatus, setOutboundStatus] = useState<string | null>(null);
  const [outboundSaveError, setOutboundSaveError] = useState<string | null>(null);

  const [inboundSaving, setInboundSaving] = useState(false);
  const [inboundStatus, setInboundStatus] = useState<string | null>(null);
  const [inboundSaveError, setInboundSaveError] = useState<string | null>(null);

  async function handleWmsChange(
    rows: IndexedImportRow<WmsInventoryRow>[],
    validation: DatasetValidationResult | null,
    fileName: string | null,
  ) {
    setWmsSaveError(null);
    if (!validation || rows.length === 0) {
      setWmsStatus(null);
      return;
    }
    if (!validation.isValidStructure || validation.hasErrors) {
      setWmsStatus(
        "Terdapat error validasi. Stok WMS aktif di database tetap dipertahankan.",
      );
      return;
    }

    setWmsSaving(true);
    setWmsStatus("Memulai unggah batch stok WMS baru...");
    try {
      const { meta: nextMeta, releasedReviewCount } = await commitWmsImport(
        rows,
        validation,
        fileName,
        (message) => setWmsStatus(message),
        { releaseActiveReservations: releaseOnWmsUpload },
      );
      const releaseNote =
        releasedReviewCount > 0
          ? ` ${releasedReviewCount} rekomendasi sebelumnya otomatis ditandai Tersinkron WMS.`
          : "";
      setWmsStatus(
        `Stok aktif diperbarui (${formatNumber(nextMeta.rowCount)} baris). Batch lama telah dibersihkan.${releaseNote}`,
      );
    } catch (error) {
      setWmsStatus(null);
      setWmsSaveError(
        formatFirestoreErrorMessage(
          error,
          "Gagal menyimpan batch stok WMS baru. Stok aktif sebelumnya tetap aman.",
        ),
      );
    } finally {
      setWmsSaving(false);
    }
  }

  async function handleOutboundChange(
    rows: IndexedImportRow<PlanOutboundRow>[],
    validation: DatasetValidationResult | null,
  ) {
    setOutboundSaveError(null);
    if (!validation || rows.length === 0) {
      setOutboundStatus(null);
      return;
    }
    if (!validation.isValidStructure || validation.hasErrors) {
      setOutboundStatus(
        "Terdapat error validasi. Plan Outbound di database belum diubah.",
      );
      return;
    }

    setOutboundSaving(true);
    setOutboundStatus("Menyimpan shipment Plan Outbound...");
    try {
      const result = await commitOutboundImport(rows, validation);
      setOutboundStatus(
        `Tersimpan: ${result.addedCount} shipment baru ditambahkan, ${result.updatedCount} diperbarui (total ${result.totalShipments} shipment aktif).`,
      );
    } catch (error) {
      setOutboundStatus(null);
      setOutboundSaveError(
        formatFirestoreErrorMessage(
          error,
          "Gagal menyimpan Plan Outbound ke database.",
        ),
      );
    } finally {
      setOutboundSaving(false);
    }
  }

  async function handleInboundChange(
    rows: IndexedImportRow<PlanInboundRow>[],
    validation: DatasetValidationResult | null,
  ) {
    setInboundSaveError(null);
    if (!validation || rows.length === 0) {
      setInboundStatus(null);
      return;
    }
    if (!validation.isValidStructure || validation.hasErrors) {
      setInboundStatus(
        "Terdapat error validasi. Plan Inbound di database belum diubah.",
      );
      return;
    }

    setInboundSaving(true);
    setInboundStatus("Menyimpan Plan Inbound...");
    try {
      const result = await commitInboundImport(rows, validation);
      setInboundStatus(
        `Tersimpan: ${result.addedCount} order inbound baru ditambahkan, ${result.updatedCount} diperbarui (total ${result.totalPlans} order aktif).`,
      );
    } catch (error) {
      setInboundStatus(null);
      setInboundSaveError(
        formatFirestoreErrorMessage(
          error,
          "Gagal menyimpan Plan Inbound ke database.",
        ),
      );
    } finally {
      setInboundSaving(false);
    }
  }

  const canProceedToShipment =
    Boolean(wmsValidation?.isValidStructure) &&
    Boolean(outboundValidation?.isValidStructure) &&
    shipments.length > 0;

  if (!hasHydratedWorkspace) {
    return (
      <div className="space-y-6" role="status" aria-live="polite" aria-busy="true">
        <Card>
          <CardContent className="space-y-3 py-6">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-medium text-foreground">
                Memuat stok WMS dan Plan Outbound dari Firebase...
              </span>
              <span className="text-muted-foreground">Mohon tunggu</span>
            </div>
            <div
              className="relative h-2 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Memuat data impor dan validasi"
            >
              <div className="h-full w-2/5 rounded-full bg-primary animate-loading-bar" />
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          {[0, 1].map((item) => (
            <Card key={item}>
              <CardHeader className="space-y-2">
                <div className="h-4 w-36 animate-pulse rounded bg-muted" />
                <div className="h-3 w-3/4 animate-pulse rounded bg-muted/70" />
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
                <div className="h-16 w-full animate-pulse rounded-lg border border-dashed border-border bg-muted/40" />
                <div className="h-24 w-full animate-pulse rounded-lg bg-muted/50" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  const wmsMetaNote = wmsMeta
    ? `Batch aktif: ${wmsMeta.fileName} · ${formatNumber(wmsMeta.rowCount)} baris · oleh @${wmsMeta.updatedByUsername} (${formatDateTime(wmsMeta.updatedAtIso)})`
    : null;

  return (
    <div className="space-y-6">
      {workspaceError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs font-medium text-destructive"
        >
          {workspaceError}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <DataImportPanel
          title="WMS Inventory"
          requiredColumns={WMS_REQUIRED_COLUMNS}
          previewColumns={WMS_PREVIEW_COLUMNS}
          pastePlaceholder={"Location No\tProduct No\tProduct Name\tAvailable Qty\tProduct Grade\tProduct State"}
          initialRows={wmsRows}
          initialValidation={wmsValidation}
          statusMessage={wmsStatus ?? wmsMetaNote}
          saveError={wmsSaveError}
          isSaving={wmsSaving}
          controls={
            activeReservedReviewCount + completedReviewCount > 0 ? (
              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={releaseOnWmsUpload}
                  onChange={(event) => setReleaseOnWmsUpload(event.target.checked)}
                  disabled={wmsSaving}
                  className="mt-0.5 h-3.5 w-3.5 accent-primary"
                />
                <span>
                  Otomatis ubah{" "}
                  <strong>{activeReservedReviewCount + completedReviewCount}</strong>{" "}
                  rekomendasi (
                  {[
                    activeReservedReviewCount > 0
                      ? `${activeReservedReviewCount} Aktif`
                      : null,
                    completedReviewCount > 0
                      ? `${completedReviewCount} Selesai`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  ) ke status <strong>Tersinkron WMS</strong> setelah stok baru
                  disimpan agar tidak memotong ulang.
                </span>
              </label>
            ) : null
          }
          importFromBuffer={importWmsFromBuffer}
          importFromText={importWmsFromText}
          validateResult={validateWmsImport}
          onDataChange={(rows, validation, fileName) => {
            void handleWmsChange(rows, validation, fileName);
          }}
        />

        <DataImportPanel
          title="Plan Outbound"
          requiredColumns={OUTBOUND_REQUIRED_COLUMNS}
          previewColumns={OUTBOUND_PREVIEW_COLUMNS}
          pastePlaceholder={"Contact Order No\tCustomer No\tCustomer Name\tProduct No\tQty"}
          downloadTemplateColumns={OUTBOUND_REQUIRED_COLUMNS}
          initialRows={outboundRows}
          initialValidation={outboundValidation}
          statusMessage={
            outboundStatus ??
            (shipments.length > 0
              ? `${shipments.length} shipment aktif tersimpan. Impor baru menambahkan atau memperbarui per Contact Order No.`
              : null)
          }
          saveError={outboundSaveError}
          isSaving={outboundSaving}
          importFromBuffer={importOutboundFromBuffer}
          importFromText={importOutboundFromText}
          validateResult={validateOutboundImport}
          onDataChange={(rows, validation) => {
            void handleOutboundChange(rows, validation);
          }}
        />
      </div>

      <DataImportPanel
        title="Plan Inbound"
        requiredColumns={INBOUND_REQUIRED_COLUMNS}
        previewColumns={inboundPreviewColumns}
        pastePlaceholder={"Contact Order No\tProduct No\tProduct Name\tQty"}
        downloadTemplateColumns={INBOUND_TEMPLATE_COLUMNS}
        initialRows={inboundRows}
        initialValidation={inboundValidation}
        statusMessage={
          inboundStatus ??
          (inboundPlans.length > 0
            ? `${inboundPlans.length} order inbound tersimpan. Pembagian pallet otomatis memakai SKU Unit Qty dari Stock WMS (${inboundUppStats.matchedSkus}/${inboundUppStats.totalSkus} SKU cocok).`
            : "Unduh template Excel dengan kolom Contact Order No, Product No, Product Name, dan Qty. Pembagian pallet otomatis mengikuti SKU Unit Qty di Stock WMS.")
        }
        saveError={inboundSaveError}
        isSaving={inboundSaving}
        controls={
          inboundPlans.length > 0 || inboundUppStats.missingSkus.length > 0 ? (
            <div className="space-y-2.5">
              {inboundUppStats.missingSkus.length > 0 && (
                <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
                  <strong>{inboundUppStats.missingSkus.length} SKU</strong> belum
                  memiliki <strong>SKU Unit Qty</strong> di Stock WMS aktif:{" "}
                  <span className="font-mono">
                    {inboundUppStats.missingSkus.slice(0, 8).join(", ")}
                    {inboundUppStats.missingSkus.length > 8
                      ? ` (+${inboundUppStats.missingSkus.length - 8} lainnya)`
                      : ""}
                  </span>
                </div>
              )}
              {inboundPlans.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Link href="/inbound/gr">
                    <Button type="button" size="sm" variant="outline">
                      Buka GR (Goods Received)
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                  <Link href="/inbound/putaway">
                    <Button type="button" size="sm" variant="outline">
                      Buka Putaway
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </div>
              )}
            </div>
          ) : null
        }
        importFromBuffer={importInboundFromBuffer}
        importFromText={importInboundFromText}
        validateResult={validateInboundImport}
        onDataChange={(rows, validation) => {
          void handleInboundChange(rows, validation);
        }}
      />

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
                    ({formatNumber(stockResult.totalEligibleQty)} karton)
                  </span>
                  <span>
                    Shipment tersedia:{" "}
                    <strong className="text-foreground">{shipments.length}</strong>
                  </span>
                </div>

                {canProceedToShipment && (
                  <Link href="/shipment">
                    <Button size="sm">
                      Picking Plan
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
