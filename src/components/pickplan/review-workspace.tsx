"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import {
  addReviewRow,
  buildEligibleStockPool,
  changeReviewRowLocation,
  filterAndSortRowsForPrint,
  groupReviewRowsByShipment,
  isReviewDraftModified,
  removeReviewRow,
  summarizeReviewDraft,
  updateReviewRowQty,
  type PrintLevelScope,
  type ReviewAllocationRow,
} from "@/modules/picking";
import { usePickplan } from "./pickplan-provider";
import { PickingListPrint } from "./picking-list-print";
import {
  AllocationEditorModal,
  type AllocationModalSkuOption,
} from "./allocation-editor-modal";

interface ReviewWorkspaceProps {
  reviewId: string;
}

type EditorState =
  | {
      mode: "edit";
      contactOrderNo: string;
      row: ReviewAllocationRow;
    }
  | {
      mode: "add";
      contactOrderNo: string;
    }
  | null;

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getLocationTypeNote(locationType: "rack" | "staging", isDeep: boolean): string | null {
  if (locationType === "staging") return "Staging";
  if (isDeep) return "Double-Deep";
  return null;
}

export function ReviewWorkspace({ reviewId }: ReviewWorkspaceProps) {
  const {
    wmsRows,
    savedReviews,
    hasHydratedReviews,
    updateReviewDraftRows,
    resetReviewDraft,
    nextReviewRowId,
  } = usePickplan();

  const [editor, setEditor] = useState<EditorState>(null);
  const [combinePdfLevels, setCombinePdfLevels] = useState(false);
  const [activePrintScope, setActivePrintScope] =
    useState<PrintLevelScope>("level-1");
  const [printedAt, setPrintedAt] = useState(() =>
    new Date().toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
  );

  const record = useMemo(
    () => savedReviews.find((item) => item.id === reviewId) ?? null,
    [savedReviews, reviewId],
  );

  const savedReviewSnapshot = record?.snapshot ?? null;
  const reviewDraftRows = useMemo(() => record?.draftRows ?? [], [record]);

  const productNameByNo = useMemo(() => {
    const names = new Map<string, string>();
    for (const row of wmsRows) {
      const productNo = row.data.productNo.trim();
      const productName = row.data.productName.trim();
      if (productNo && productName && !names.has(productNo)) {
        names.set(productNo, productName);
      }
    }
    return names;
  }, [wmsRows]);

  const stockPool = useMemo(() => {
    if (!savedReviewSnapshot) return new Map();
    return buildEligibleStockPool(savedReviewSnapshot.eligibleGroupsSnapshot);
  }, [savedReviewSnapshot]);

  const groupedRows = useMemo(
    () => groupReviewRowsByShipment(reviewDraftRows),
    [reviewDraftRows],
  );

  const levelOnePrintRows = useMemo(
    () => filterAndSortRowsForPrint(reviewDraftRows, "level-1"),
    [reviewDraftRows],
  );

  const levelTwoPlusPrintRows = useMemo(
    () => filterAndSortRowsForPrint(reviewDraftRows, "level-2-plus"),
    [reviewDraftRows],
  );

  const combinedPrintRows = useMemo(
    () => filterAndSortRowsForPrint(reviewDraftRows, "combined"),
    [reviewDraftRows],
  );

  const activePrintRows = useMemo(() => {
    if (combinePdfLevels || activePrintScope === "combined") {
      return combinedPrintRows;
    }
    if (activePrintScope === "level-2-plus") return levelTwoPlusPrintRows;
    return levelOnePrintRows;
  }, [
    combinePdfLevels,
    activePrintScope,
    combinedPrintRows,
    levelOnePrintRows,
    levelTwoPlusPrintRows,
  ]);

  const summary = useMemo(() => {
    if (!savedReviewSnapshot) return null;
    return summarizeReviewDraft(
      reviewDraftRows,
      savedReviewSnapshot.demandSnapshot,
      stockPool,
      productNameByNo,
    );
  }, [savedReviewSnapshot, reviewDraftRows, stockPool, productNameByNo]);

  const isReviewDirty = useMemo(() => {
    if (!savedReviewSnapshot) return false;
    return isReviewDraftModified(
      reviewDraftRows,
      savedReviewSnapshot.recommendation.recommendation.allocations,
    );
  }, [savedReviewSnapshot, reviewDraftRows]);

  const shipmentOrderList = useMemo(() => {
    if (!savedReviewSnapshot) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const orderNo of savedReviewSnapshot.selectedOrderNos) {
      if (!seen.has(orderNo)) {
        seen.add(orderNo);
        list.push(orderNo);
      }
    }
    for (const group of groupedRows) {
      if (!seen.has(group.contactOrderNo)) {
        seen.add(group.contactOrderNo);
        list.push(group.contactOrderNo);
      }
    }
    return list;
  }, [savedReviewSnapshot, groupedRows]);

  function getSkuOptionsForOrder(orderNo: string): AllocationModalSkuOption[] {
    if (!savedReviewSnapshot || !summary) return [];
    const reconciliationBySku = new Map(
      summary.skuReconciliation.map((item) => [item.productNo, item]),
    );
    return savedReviewSnapshot.demandSnapshot
      .filter((item) =>
        item.byShipment.some((part) => part.contactOrderNo === orderNo),
      )
      .map((item) => ({
        productNo: item.productNo,
        productName:
          stockPool.get(item.productNo)?.[0]?.productName ||
          productNameByNo.get(item.productNo) ||
          "Nama barang tidak tersedia",
        shortageQty: reconciliationBySku.get(item.productNo)?.shortageQty ?? 0,
      }));
  }

  if (!hasHydratedReviews) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Memuat data review picking...
        </CardContent>
      </Card>
    );
  }

  if (!savedReviewSnapshot || !summary) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Data Review Tidak Ditemukan</CardTitle>
          <CardDescription>
            Rekomendasi picking yang dipilih sudah dihapus atau belum tersedia di
            browser ini.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/review">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Daftar Review
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const canPrint = !summary.hasErrors && reviewDraftRows.length > 0;

  function handleConfirmEdit(payload: {
    contactOrderNo: string;
    productNo: string;
    locationNo: string;
    qty: number;
  }): string | null {
    if (!editor) return null;

    if (editor.mode === "edit") {
      updateReviewDraftRows(reviewId, (prev) => {
        const moved =
          editor.row.locationNo !== payload.locationNo
            ? changeReviewRowLocation(
                prev,
                editor.row.rowId,
                payload.locationNo,
                stockPool,
              )
            : prev;
        return updateReviewRowQty(moved, editor.row.rowId, payload.qty);
      });
      return null;
    }

    const result = addReviewRow(
      reviewDraftRows,
      {
        rowId: nextReviewRowId(reviewId),
        contactOrderNo: payload.contactOrderNo,
        productNo: payload.productNo,
        locationNo: payload.locationNo,
        qty: payload.qty,
      },
      stockPool,
      productNameByNo,
    );

    if (result.error) return result.error;
    updateReviewDraftRows(reviewId, result.rows);
    return null;
  }

  function handleRemoveRow(rowId: string) {
    updateReviewDraftRows(reviewId, (prev) => removeReviewRow(prev, rowId));
  }

  function handleReset() {
    resetReviewDraft(reviewId);
  }

  function handlePrint(scope: PrintLevelScope) {
    if (!canPrint) return;
    const rowsForScope =
      scope === "combined"
        ? combinedPrintRows
        : scope === "level-2-plus"
          ? levelTwoPlusPrintRows
          : levelOnePrintRows;
    if (rowsForScope.length === 0) return;

    setActivePrintScope(scope);
    setPrintedAt(
      new Date().toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    );
    window.setTimeout(() => {
      window.print();
    }, 60);
  }

  return (
    <>
      <div className="space-y-6 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/review">
            <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Daftar Review
            </Button>
          </Link>
          <span className="text-xs text-muted-foreground">
            Disimpan {formatTimestamp(savedReviewSnapshot.savedAt)}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <Card>
            <CardHeader>
              <CardDescription className="font-medium">Customer</CardDescription>
              <CardTitle className="truncate text-base font-bold">
                {savedReviewSnapshot.customerName || "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 text-xs text-muted-foreground">
              <span className="font-mono font-medium text-foreground/80">
                {savedReviewSnapshot.customerNo || "—"}
              </span>{" "}
              · {savedReviewSnapshot.selectedOrderNos.length} shipment
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardDescription className="font-medium">Main Cluster</CardDescription>
              <CardTitle className="text-xl font-bold">
                Pair {savedReviewSnapshot.recommendation.recommendation.mainPairIndex}
              </CardTitle>
            </CardHeader>
            <CardContent className="truncate pt-0 text-xs text-muted-foreground">
              Zona{" "}
              {savedReviewSnapshot.recommendation.recommendation.clusterZones.join(", ")}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardDescription className="font-medium">Lokasi Picking</CardDescription>
              <CardTitle className="text-xl font-bold tabular-nums">
                {summary.locationCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 text-xs text-muted-foreground tabular-nums">
              {summary.rowCount} baris alokasi
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardDescription className="font-medium">Total Karton</CardDescription>
              <CardTitle className="text-xl font-bold tabular-nums">
                {summary.totalQty.toLocaleString("id-ID")} karton
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 text-xs text-muted-foreground">
              {isReviewDirty ? "Telah disesuaikan manual" : "Sesuai rekomendasi awal"}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <CardTitle>Rincian Alokasi Picking</CardTitle>
              <CardDescription>
                Tampilan layar tetap dikelompokkan per shipment. Tekan <strong>Ubah</strong> untuk memilih lokasi eligible dan qty baru.
              </CardDescription>
            </div>
            <div className="flex flex-col gap-2 sm:items-end">
              <div className="inline-flex rounded-lg border border-border bg-muted p-0.5">
                <button
                  type="button"
                  onClick={() => setCombinePdfLevels(false)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    !combinePdfLevels
                      ? "bg-card text-foreground shadow-card"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Pisah Level 1 &amp; 2+
                </button>
                <button
                  type="button"
                  onClick={() => setCombinePdfLevels(true)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    combinePdfLevels
                      ? "bg-card text-foreground shadow-card"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Gabungkan Semua
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleReset}
                  disabled={!isReviewDirty}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </Button>
                {combinePdfLevels ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handlePrint("combined")}
                    disabled={!canPrint}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Cetak PDF Gabungan ({combinedPrintRows.length})
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handlePrint("level-1")}
                      disabled={!canPrint || levelOnePrintRows.length === 0}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      PDF Level 1 ({levelOnePrintRows.length})
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handlePrint("level-2-plus")}
                      disabled={!canPrint || levelTwoPlusPrintRows.length === 0}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      PDF Level 2+ ({levelTwoPlusPrintRows.length})
                    </Button>
                  </>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {summary.hasErrors && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
              >
                Terdapat {summary.rowErrors.size} baris alokasi yang belum valid atau melebihi sisa stok lokasi. Perbaiki sebelum mencetak PDF.
              </div>
            )}

            {reviewDraftRows.length === 0 && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-3 text-xs text-foreground"
              >
                <span>
                  Seluruh baris alokasi telah dihapus. Tambahkan item baru atau tekan Reset.
                </span>
                {shipmentOrderList[0] && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setEditor({
                        mode: "add",
                        contactOrderNo: shipmentOrderList[0],
                      })
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Item
                  </Button>
                )}
              </div>
            )}

            {shipmentOrderList.length > 0 && reviewDraftRows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="data-table w-full border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                    <tr>
                      <th className="px-3.5 py-2.5">Lokasi</th>
                      <th className="px-3.5 py-2.5">Part Number / Nama Barang</th>
                      <th className="w-28 px-3.5 py-2.5 text-right">Qty</th>
                      <th className="px-3.5 py-2.5">Sumber Stok</th>
                      <th className="w-32 px-3.5 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  {shipmentOrderList.map((orderNo) => {
                    const group = groupedRows.find(
                      (item) => item.contactOrderNo === orderNo,
                    );
                    const rows = group?.rows ?? [];

                    return (
                      <tbody
                        key={orderNo}
                        className="divide-y divide-border bg-card"
                      >
                        <tr className="border-t border-border bg-muted/40">
                          <td colSpan={5} className="px-3.5 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-bold text-foreground">
                                  Shipment {orderNo}
                                </span>
                                <span className="text-muted-foreground tabular-nums">
                                  · {group?.locationCount ?? 0} lokasi ·{" "}
                                  {(group?.totalQty ?? 0).toLocaleString("id-ID")} karton
                                </span>
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setEditor({
                                    mode: "add",
                                    contactOrderNo: orderNo,
                                  })
                                }
                                className="h-7 px-2 text-xs font-semibold text-primary hover:bg-primary/10 hover:text-primary"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Tambah Item
                              </Button>
                            </div>
                          </td>
                        </tr>
                        {rows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
                              className="px-3.5 py-4 text-center text-xs text-muted-foreground"
                            >
                              Tidak ada item alokasi untuk shipment ini.
                            </td>
                          </tr>
                        ) : (
                          rows.map((row) => {
                            const rowError = summary.rowErrors.get(row.rowId);
                            const typeNote = getLocationTypeNote(
                              row.location.locationType,
                              row.location.isDeep,
                            );

                            return (
                              <tr
                                key={row.rowId}
                                className={
                                  rowError
                                    ? "bg-destructive/5"
                                    : "hover:bg-muted/25"
                                }
                              >
                                <td className="whitespace-nowrap px-3.5 py-3 align-top">
                                  <div className="font-mono font-bold text-foreground">
                                    {row.locationNo}
                                  </div>
                                  {typeNote && (
                                    <div className="mt-0.5 text-2xs text-muted-foreground">
                                      {typeNote}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3.5 py-3 align-top">
                                  <div className="whitespace-nowrap font-mono font-semibold text-foreground">
                                    {row.productNo}
                                  </div>
                                  <div className="mt-0.5 min-w-40 text-muted-foreground">
                                    {row.productName ||
                                      productNameByNo.get(row.productNo) ||
                                      "Nama barang tidak tersedia"}
                                  </div>
                                  {rowError && (
                                    <p className="mt-1 text-2xs font-medium text-destructive">
                                      {rowError.message}
                                    </p>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-3 text-right align-top font-mono font-bold text-foreground tabular-nums">
                                  {row.qty.toLocaleString("id-ID")} krt
                                </td>
                                <td className="px-3.5 py-3 align-top text-muted-foreground">
                                  {row.sources.length > 0
                                    ? row.sources.map((source, sourceIndex) => (
                                        <span key={sourceIndex}>
                                          {sourceIndex > 0 ? " · " : ""}
                                          {source.invenNo ||
                                            source.lotNo ||
                                            source.palletNo ||
                                            "Sumber"}{" "}
                                          ({source.availableQty})
                                        </span>
                                      ))
                                    : "—"}
                                </td>
                                <td className="px-3.5 py-2.5 align-top">
                                  <div className="flex items-center justify-end gap-1">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() =>
                                        setEditor({
                                          mode: "edit",
                                          contactOrderNo: row.contactOrderNo,
                                          row,
                                        })
                                      }
                                      className="h-8 px-2.5 text-xs"
                                    >
                                      <Pencil className="h-3 w-3" />
                                      Ubah
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleRemoveRow(row.rowId)}
                                      aria-label={`Hapus ${row.productNo} dari ${row.locationNo}`}
                                      className="h-8 w-8 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    );
                  })}
                </table>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Ekspor PDF menggunakan format daftar lurus tanpa pengelompokan shipment (diurutkan dari lokasi terdekat staging) dengan kolom <strong>Nomor Shipment</strong>, <strong>Ceklis</strong>, <strong>Relokasi</strong>, serta area <strong>Nama Picker &amp; Tanda Tangan</strong> kosong. Lokasi staging digabung pada PDF <strong>Level 1</strong>.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rekonsiliasi Kebutuhan SKU</CardTitle>
            <CardDescription>
              Perbandingan otomatis kebutuhan shipment terhadap total alokasi
              hasil review.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="data-table w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                  <tr>
                    <th className="px-3.5 py-2.5">Part Number / Nama Barang</th>
                    <th className="px-3.5 py-2.5 text-right">Kebutuhan</th>
                    <th className="px-3.5 py-2.5 text-right">Teralokasi</th>
                    <th className="px-3.5 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {summary.skuReconciliation.map((item) => (
                    <tr key={item.productNo} className="hover:bg-muted/25">
                      <td className="px-3.5 py-3">
                        <div className="font-mono font-semibold text-foreground">
                          {item.productNo}
                        </div>
                        <div className="mt-0.5 text-muted-foreground">
                          {item.productName}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-right font-mono font-medium text-muted-foreground tabular-nums">
                        {item.requiredQty}
                      </td>
                      <td className="px-3.5 py-3 text-right font-mono font-bold text-foreground tabular-nums">
                        {item.allocatedQty}
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        {item.shortageQty > 0 ? (
                          <Badge variant="warning">
                            Kurang {item.shortageQty} krt
                          </Badge>
                        ) : item.overageQty > 0 ? (
                          <Badge variant="destructive">
                            Lebih {item.overageQty} krt
                          </Badge>
                        ) : (
                          <Badge variant="success">Terpenuhi</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {editor && (
        <AllocationEditorModal
          mode={editor.mode}
          contactOrderNo={editor.contactOrderNo}
          initialRow={editor.mode === "edit" ? editor.row : undefined}
          skuOptions={getSkuOptionsForOrder(editor.contactOrderNo)}
          allRows={reviewDraftRows}
          stockPool={stockPool}
          onClose={() => setEditor(null)}
          onConfirm={handleConfirmEdit}
        />
      )}

      <PickingListPrint
        scope={combinePdfLevels ? "combined" : activePrintScope}
        customerNo={savedReviewSnapshot.customerNo}
        customerName={savedReviewSnapshot.customerName}
        selectedOrderNos={savedReviewSnapshot.selectedOrderNos}
        clusterZones={
          savedReviewSnapshot.recommendation.recommendation.clusterZones
        }
        mainPairIndex={
          savedReviewSnapshot.recommendation.recommendation.mainPairIndex
        }
        rows={activePrintRows}
        printedAt={printedAt}
      />
    </>
  );
}
