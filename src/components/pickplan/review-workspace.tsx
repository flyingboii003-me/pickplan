"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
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
  getEligibleLocationOptions,
  groupReviewRowsByShipment,
  removeReviewRow,
  summarizeReviewDraft,
  updateReviewRowQty,
} from "@/modules/picking";
import { usePickplan } from "./pickplan-provider";
import { PickingListPrint } from "./picking-list-print";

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

export function ReviewWorkspace() {
  const {
    wmsRows,
    savedReviewSnapshot,
    reviewDraftRows,
    isReviewDirty,
    setReviewDraftRows,
    resetReviewDraft,
    nextReviewRowId,
  } = usePickplan();

  const [newOrderNo, setNewOrderNo] = useState("");
  const [newProductNo, setNewProductNo] = useState("");
  const [newLocationNo, setNewLocationNo] = useState("");
  const [newQty, setNewQty] = useState("1");
  const [addError, setAddError] = useState<string | null>(null);
  const [printedAt, setPrintedAt] = useState(() =>
    new Date().toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
  );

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

  const summary = useMemo(() => {
    if (!savedReviewSnapshot) return null;
    return summarizeReviewDraft(
      reviewDraftRows,
      savedReviewSnapshot.demandSnapshot,
      stockPool,
      productNameByNo,
    );
  }, [savedReviewSnapshot, reviewDraftRows, stockPool, productNameByNo]);

  const activeOrderNo = useMemo(() => {
    if (!savedReviewSnapshot) return "";
    if (
      newOrderNo &&
      savedReviewSnapshot.selectedOrderNos.includes(newOrderNo)
    ) {
      return newOrderNo;
    }
    return savedReviewSnapshot.selectedOrderNos[0] ?? "";
  }, [savedReviewSnapshot, newOrderNo]);

  const skuOptionsForOrder = useMemo(() => {
    if (!savedReviewSnapshot || !activeOrderNo) return [];
    return savedReviewSnapshot.demandSnapshot
      .filter((item) =>
        item.byShipment.some((part) => part.contactOrderNo === activeOrderNo),
      )
      .map((item) => ({
        productNo: item.productNo,
        productName:
          stockPool.get(item.productNo)?.[0]?.productName ||
          productNameByNo.get(item.productNo) ||
          "Nama barang tidak tersedia",
      }));
  }, [savedReviewSnapshot, activeOrderNo, stockPool, productNameByNo]);

  const activeProductNo = useMemo(() => {
    if (
      newProductNo &&
      skuOptionsForOrder.some((item) => item.productNo === newProductNo)
    ) {
      return newProductNo;
    }
    return skuOptionsForOrder[0]?.productNo ?? "";
  }, [skuOptionsForOrder, newProductNo]);

  const addLocationOptions = useMemo(() => {
    if (!activeProductNo) return [];
    return getEligibleLocationOptions(
      stockPool,
      activeProductNo,
      reviewDraftRows,
    ).filter((option) => option.remainingQty > 0);
  }, [stockPool, activeProductNo, reviewDraftRows]);

  const activeLocationNo = useMemo(() => {
    if (
      newLocationNo &&
      addLocationOptions.some((item) => item.locationNo === newLocationNo)
    ) {
      return newLocationNo;
    }
    return addLocationOptions[0]?.locationNo ?? "";
  }, [addLocationOptions, newLocationNo]);

  const selectedAddLocation = useMemo(
    () =>
      addLocationOptions.find((item) => item.locationNo === activeLocationNo) ??
      null,
    [addLocationOptions, activeLocationNo],
  );

  if (!savedReviewSnapshot || !summary) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Belum Ada Rekomendasi untuk Direview</CardTitle>
          <CardDescription>
            Buat rekomendasi picking pada halaman Pilih Shipment lalu tekan{" "}
            <strong className="font-semibold text-foreground">
              Simpan untuk Review
            </strong>{" "}
            agar hasilnya tampil di sini.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/shipment">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Ke Pilih Shipment
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const canPrint = !summary.hasErrors && reviewDraftRows.length > 0;

  function handleLocationChange(rowId: string, nextLocationNo: string) {
    setAddError(null);
    setReviewDraftRows((prev) =>
      changeReviewRowLocation(prev, rowId, nextLocationNo, stockPool),
    );
  }

  function handleQtyChange(rowId: string, rawValue: string) {
    setAddError(null);
    const parsed = rawValue === "" ? 0 : Number(rawValue);
    setReviewDraftRows((prev) =>
      updateReviewRowQty(prev, rowId, Number.isFinite(parsed) ? parsed : 0),
    );
  }

  function handleRemoveRow(rowId: string) {
    setAddError(null);
    setReviewDraftRows((prev) => removeReviewRow(prev, rowId));
  }

  function handleAddRow(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const qtyNumber = Number(newQty);
    const result = addReviewRow(
      reviewDraftRows,
      {
        rowId: nextReviewRowId(),
        contactOrderNo: activeOrderNo,
        productNo: activeProductNo,
        locationNo: activeLocationNo,
        qty: qtyNumber,
      },
      stockPool,
      productNameByNo,
    );

    if (result.error) {
      setAddError(result.error);
      return;
    }

    setAddError(null);
    setReviewDraftRows(result.rows);
    setNewQty("1");
  }

  function handleReset() {
    setAddError(null);
    resetReviewDraft();
  }

  function handlePrint() {
    if (!canPrint) return;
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
    }, 50);
  }

  return (
    <>
      <div className="space-y-6 print:hidden">
        <div className="grid gap-4 sm:grid-cols-4">
          <Card>
            <CardHeader>
              <CardDescription>Customer</CardDescription>
              <CardTitle className="truncate text-base">
                {savedReviewSnapshot.customerName}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 text-xs text-muted-foreground">
              {savedReviewSnapshot.customerNo} ·{" "}
              {savedReviewSnapshot.selectedOrderNos.length} shipment
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardDescription>Main Cluster</CardDescription>
              <CardTitle className="text-lg">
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
              <CardDescription>Lokasi Picking</CardDescription>
              <CardTitle className="text-lg tabular-nums">
                {summary.locationCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 text-xs text-muted-foreground tabular-nums">
              {summary.rowCount} baris alokasi
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardDescription>Total Karton</CardDescription>
              <CardTitle className="text-lg tabular-nums">
                {summary.totalQty.toLocaleString("id-ID")} karton
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 text-xs text-muted-foreground">
              Disimpan {formatTimestamp(savedReviewSnapshot.savedAt)}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Review Alokasi Picking</CardTitle>
              <CardDescription>
                Ubah lokasi dari stok eligible, sesuaikan qty, hapus item, atau
                tambah baris cadangan sebelum mencetak Picking List PDF.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isReviewDirty && (
                <Badge variant="warning">Telah disesuaikan manual</Badge>
              )}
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
              <Button
                type="button"
                size="sm"
                onClick={handlePrint}
                disabled={!canPrint}
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak / Simpan PDF
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {summary.hasErrors && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                Perbaiki {summary.rowErrors.size} baris alokasi yang melebihi
                sisa stok lokasi atau belum valid sebelum mencetak PDF.
              </div>
            )}

            {reviewDraftRows.length === 0 && (
              <div
                role="alert"
                className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground"
              >
                Seluruh baris alokasi telah dihapus. Tambahkan minimal satu
                baris alokasi atau tekan Reset untuk mengembalikan hasil
                rekomendasi tersimpan.
              </div>
            )}

            {groupedRows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="data-table w-full border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                    <tr>
                      <th className="min-w-44 px-3 py-2">Lokasi Eligible</th>
                      <th className="px-3 py-2">Part Number / Nama Barang</th>
                      <th className="w-32 px-3 py-2 text-right">Qty (Karton)</th>
                      <th className="px-3 py-2">Sumber Stok</th>
                      <th className="w-16 px-3 py-2 text-center">Aksi</th>
                    </tr>
                  </thead>
                  {groupedRows.map((group) => (
                    <tbody
                      key={group.contactOrderNo}
                      className="divide-y divide-border bg-card"
                    >
                      <tr className="border-t border-border bg-muted/40">
                        <td colSpan={5} className="px-3 py-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-foreground">
                              Shipment {group.contactOrderNo}
                            </span>
                            <span className="text-muted-foreground tabular-nums">
                              {group.locationCount} lokasi ·{" "}
                              {group.totalQty.toLocaleString("id-ID")} karton
                            </span>
                          </div>
                        </td>
                      </tr>
                      {group.rows.map((row) => {
                        const locationOptions = getEligibleLocationOptions(
                          stockPool,
                          row.productNo,
                          reviewDraftRows,
                          row.rowId,
                        );
                        const currentOption = locationOptions.find(
                          (item) => item.locationNo === row.locationNo,
                        );
                        const rowError = summary.rowErrors.get(row.rowId);

                        return (
                          <tr
                            key={row.rowId}
                            className={rowError ? "bg-destructive/5" : ""}
                          >
                            <td className="px-3 py-2 align-top">
                              <select
                                aria-label={`Lokasi untuk ${row.productNo} pada shipment ${row.contactOrderNo}`}
                                value={row.locationNo}
                                onChange={(event) =>
                                  handleLocationChange(
                                    row.rowId,
                                    event.target.value,
                                  )
                                }
                                className="h-9 w-full min-w-44 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {!currentOption && (
                                  <option value={row.locationNo}>
                                    {row.locationNo} (tidak eligible)
                                  </option>
                                )}
                                {locationOptions.map((option) => (
                                  <option
                                    key={option.locationNo}
                                    value={option.locationNo}
                                    disabled={
                                      option.remainingQty <= 0 &&
                                      option.locationNo !== row.locationNo
                                    }
                                  >
                                    {option.locationNo} · sisa{" "}
                                    {option.remainingQty} krt
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2 align-top">
                              <div className="whitespace-nowrap font-mono font-medium text-foreground">
                                {row.productNo}
                              </div>
                              <div className="mt-0.5 min-w-40 text-muted-foreground">
                                {row.productName ||
                                  productNameByNo.get(row.productNo) ||
                                  "Nama barang tidak tersedia"}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-right align-top">
                              <input
                                type="number"
                                min={1}
                                max={
                                  currentOption
                                    ? Math.max(1, currentOption.remainingQty)
                                    : undefined
                                }
                                step={1}
                                value={row.qty === 0 ? "" : row.qty}
                                onChange={(event) =>
                                  handleQtyChange(row.rowId, event.target.value)
                                }
                                aria-label={`Qty untuk ${row.productNo} di ${row.locationNo}`}
                                className={`h-9 w-24 rounded-md border bg-background px-2 text-right font-mono text-xs tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                  rowError
                                    ? "border-destructive"
                                    : "border-input"
                                }`}
                              />
                              <p className="mt-1 text-2xs text-muted-foreground tabular-nums">
                                Maks.{" "}
                                {currentOption ? currentOption.remainingQty : 0}{" "}
                                krt
                              </p>
                              {rowError && (
                                <p className="mt-1 text-2xs font-medium text-destructive">
                                  {rowError.message}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2 align-top text-muted-foreground">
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
                                : "-"}
                            </td>
                            <td className="px-3 py-2 text-center align-top">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleRemoveRow(row.rowId)}
                                aria-label={`Hapus ${row.productNo} dari ${row.locationNo}`}
                                className="h-9 w-9 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  ))}
                </table>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Saat menekan <strong>Cetak / Simpan PDF</strong>, seluruh shipment
              digabung dalam satu dokumen A4 dengan kolom <strong>Relokasi</strong>,{" "}
              <strong>Ceklis</strong>, serta area <strong>Nama Picker &amp; Tanda Tangan</strong>{" "}
              kosong untuk diisi manual di lapangan. Pilih tujuan{" "}
              <em>Save as PDF</em> pada dialog cetak browser.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tambah Baris Alokasi</CardTitle>
            <CardDescription>
              Tambahkan lokasi stok eligible lain yang masih memiliki sisa
              kuantitas.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleAddRow}
              className="grid gap-3 md:grid-cols-[1fr_1.4fr_1.3fr_0.7fr_auto] md:items-end"
            >
              <label className="space-y-1 text-xs">
                <span className="font-medium text-foreground">Shipment</span>
                <select
                  value={activeOrderNo}
                  onChange={(event) => {
                    setNewOrderNo(event.target.value);
                    setNewProductNo("");
                    setNewLocationNo("");
                    setAddError(null);
                  }}
                  className="h-9 w-full rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {savedReviewSnapshot.selectedOrderNos.map((orderNo) => (
                    <option key={orderNo} value={orderNo}>
                      {orderNo}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-foreground">
                  Part Number (SKU)
                </span>
                <select
                  value={activeProductNo}
                  onChange={(event) => {
                    setNewProductNo(event.target.value);
                    setNewLocationNo("");
                    setAddError(null);
                  }}
                  className="h-9 w-full rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {skuOptionsForOrder.map((sku) => (
                    <option key={sku.productNo} value={sku.productNo}>
                      {sku.productNo} — {sku.productName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-foreground">
                  Lokasi Eligible
                </span>
                <select
                  value={activeLocationNo}
                  onChange={(event) => {
                    setNewLocationNo(event.target.value);
                    setAddError(null);
                  }}
                  disabled={addLocationOptions.length === 0}
                  className="h-9 w-full rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  {addLocationOptions.length === 0 ? (
                    <option value="">Tidak ada sisa stok eligible</option>
                  ) : (
                    addLocationOptions.map((option) => (
                      <option key={option.locationNo} value={option.locationNo}>
                        {option.locationNo} · sisa {option.remainingQty} krt
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-foreground">Qty</span>
                <input
                  type="number"
                  min={1}
                  max={selectedAddLocation?.remainingQty ?? undefined}
                  step={1}
                  value={newQty}
                  onChange={(event) => {
                    setNewQty(event.target.value);
                    setAddError(null);
                  }}
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-right font-mono text-xs tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>

              <Button
                type="submit"
                size="sm"
                className="h-9 whitespace-nowrap"
                disabled={addLocationOptions.length === 0}
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Alokasi
              </Button>
            </form>
            {addError && (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {addError}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rekonsiliasi Kebutuhan SKU</CardTitle>
            <CardDescription>
              Perbandingan otomatis antara kebutuhan shipment dan total alokasi
              hasil review.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="data-table w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Part Number / Nama Barang</th>
                    <th className="px-3 py-2 text-right">Kebutuhan</th>
                    <th className="px-3 py-2 text-right">Teralokasi</th>
                    <th className="px-3 py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {summary.skuReconciliation.map((item) => (
                    <tr key={item.productNo}>
                      <td className="px-3 py-2">
                        <div className="font-mono font-medium text-foreground">
                          {item.productNo}
                        </div>
                        <div className="mt-0.5 text-muted-foreground">
                          {item.productName}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {item.requiredQty}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {item.allocatedQty}
                      </td>
                      <td className="px-3 py-2 text-right">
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

      <PickingListPrint
        customerNo={savedReviewSnapshot.customerNo}
        customerName={savedReviewSnapshot.customerName}
        selectedOrderNos={savedReviewSnapshot.selectedOrderNos}
        clusterZones={
          savedReviewSnapshot.recommendation.recommendation.clusterZones
        }
        mainPairIndex={
          savedReviewSnapshot.recommendation.recommendation.mainPairIndex
        }
        groups={groupedRows}
        totalQty={summary.totalQty}
        locationCount={summary.locationCount}
        printedAt={printedAt}
      />
    </>
  );
}
