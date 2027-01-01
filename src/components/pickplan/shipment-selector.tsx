"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, RefreshCw, Search } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui";
import { formatFirestoreErrorMessage } from "@/lib/firebase";
import { buildProductNameMap, formatNumber } from "@/lib/format";
import {
  groupAllocationsByShipment,
  type GlobalExactPickingProgress,
  type GlobalExactPickingResult,
} from "@/modules/picking";
import { formatShipmentRetentionCountdown } from "@/modules/shipment";
import { usePickplan } from "./pickplan-provider";
import { RecommendationPanel } from "./recommendation-panel";

export function ShipmentSelector() {
  const {
    wmsRows,
    wmsValidation,
    shipments,
    completedShipmentsByOrderNo,
    stockResult,
    shipmentMode,
    selectedOrderNos,
    selectedShipments,
    selectionValidation,
    aggregatedDemand,
    savedReviewSummaries,
    hasHydratedWorkspace,
    workspaceError,
    refreshWorkspace,
    setShipmentMode,
    toggleOrderNo,
    clearSelectedShipments,
    saveRecommendationForReview,
  } = usePickplan();

  const hasWmsErrors = Boolean(wmsValidation?.hasErrors);
  const wmsErrorCount = useMemo(
    () => wmsValidation?.issues.filter((issue) => issue.severity === "error").length ?? 0,
    [wmsValidation],
  );

  const productNameByNo = useMemo(() => buildProductNameMap(wmsRows), [wmsRows]);

  function getProductName(productNo: string): string {
    return productNameByNo.get(productNo) ?? "Nama barang tidak tersedia";
  }

  const [query, setQuery] = useState("");
  const [generatedRecommendation, setGeneratedRecommendation] = useState<{
    key: string;
    token: string;
    result: GlobalExactPickingResult;
  } | null>(null);
  const [isGeneratingRecommendation, setIsGeneratingRecommendation] = useState(false);
  const [recommendationProgress, setRecommendationProgress] = useState<string | null>(null);
  const [recommendationError, setRecommendationError] = useState<string | null>(null);
  const [isSavingRecommendation, setIsSavingRecommendation] = useState(false);
  const [saveRecommendationError, setSaveRecommendationError] = useState<string | null>(null);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState<{
    id: string;
    referenceCode: string;
  } | null>(null);
  const solverWorkerRef = useRef<Worker | null>(null);
  const generationCounterRef = useRef(0);

  useEffect(() => {
    return () => {
      solverWorkerRef.current?.terminate();
    };
  }, []);

  // Key follows the selected shipments and demand only so saving the current
  // recommendation (which immediately updates effectiveWmsRows / PI Plan Qty)
  // does not unmount RecommendationPanel before the user sees confirmation.
  const recommendationKey = [
    [...selectedOrderNos].sort().join(","),
    JSON.stringify(aggregatedDemand),
  ].join("|");

  const recommendation =
    generatedRecommendation?.key === recommendationKey
      ? generatedRecommendation.result
      : null;

  const savedRecordForCurrent = useMemo(() => {
    if (!generatedRecommendation || generatedRecommendation.key !== recommendationKey) {
      return null;
    }
    return (
      savedReviewSummaries.find(
        (summary) => summary.snapshotKey === generatedRecommendation.token,
      ) ?? null
    );
  }, [generatedRecommendation, recommendationKey, savedReviewSummaries]);

  const isCurrentRecommendationSaved = Boolean(savedRecordForCurrent);

  async function handleSaveForReview() {
    if (
      !recommendation ||
      !generatedRecommendation ||
      !stockResult ||
      isSavingRecommendation
    ) {
      return;
    }
    setSaveRecommendationError(null);
    setSaveSuccessNotice(null);
    setIsSavingRecommendation(true);
    try {
      const savedSummary = await saveRecommendationForReview({
        key: generatedRecommendation.token,
        customerNo: selectionValidation.customerNo ?? "",
        customerName: selectionValidation.customerName ?? "",
        selectedOrderNos: [...selectedOrderNos],
        demandSnapshot: aggregatedDemand,
        eligibleGroupsSnapshot: stockResult.eligibleGroups,
        recommendation,
      });
      setSaveSuccessNotice({
        id: savedSummary.id,
        referenceCode: savedSummary.referenceCode,
      });
    } catch (error) {
      setSaveRecommendationError(
        formatFirestoreErrorMessage(
          error,
          "Gagal menyimpan rekomendasi picking ke Firebase.",
        ),
      );
    } finally {
      setIsSavingRecommendation(false);
    }
  }

  const allocationGroupsByShipment = useMemo(() => {
    if (!recommendation) return [];
    return groupAllocationsByShipment(recommendation.recommendation.allocations);
  }, [recommendation]);

  function generateRecommendation() {
    if (
      hasWmsErrors ||
      !stockResult ||
      !selectionValidation.isValid ||
      aggregatedDemand.length === 0 ||
      isGeneratingRecommendation
    ) return;

    solverWorkerRef.current?.terminate();
    setIsGeneratingRecommendation(true);
    setRecommendationProgress("Menyiapkan optimasi...");
    setRecommendationError(null);
    setSaveRecommendationError(null);
    setSaveSuccessNotice(null);
    setGeneratedRecommendation(null);

    try {
      const worker = new Worker(
        new URL("../../workers/picking-solver.worker.ts", import.meta.url),
        { type: "module" },
      );
      solverWorkerRef.current = worker;

      worker.onmessage = (event: MessageEvent<
        | { progress: GlobalExactPickingProgress }
        | { result: GlobalExactPickingResult }
        | { error: string }
      >) => {
        if ("progress" in event.data) {
          const progress = event.data.progress;
          const stageLabel =
            progress.phase === "starting"
              ? `Menyiapkan Pair ${progress.mainPairIndex}/${progress.totalMainPairs}...`
              : progress.phase === "completed"
                ? `Pair ${progress.mainPairIndex}/${progress.totalMainPairs} selesai.`
                : `Pair ${progress.mainPairIndex}/${progress.totalMainPairs} · ${formatNumber(progress.candidateLocations)} kandidat lokasi · ${formatNumber(progress.visitedNodes)} node pencarian`;
          setRecommendationProgress(stageLabel);
          return;
        }

        worker.terminate();
        if (solverWorkerRef.current === worker) {
          solverWorkerRef.current = null;
        }
        setIsGeneratingRecommendation(false);
        setRecommendationProgress(null);

        if ("error" in event.data) {
          setRecommendationError(event.data.error);
          return;
        }

        generationCounterRef.current += 1;
        setGeneratedRecommendation({
          key: recommendationKey,
          token: `${recommendationKey}::run-${Date.now().toString(36)}-${generationCounterRef.current}`,
          result: event.data.result,
        });
      };

      worker.onerror = () => {
        worker.terminate();
        if (solverWorkerRef.current === worker) {
          solverWorkerRef.current = null;
        }
        setIsGeneratingRecommendation(false);
        setRecommendationProgress(null);
        setRecommendationError(
          "Proses optimasi gagal dijalankan. Silakan coba kembali.",
        );
      };

      worker.postMessage({
        stockGroups: stockResult.eligibleGroups,
        demand: aggregatedDemand,
      });
    } catch {
      solverWorkerRef.current = null;
      setIsGeneratingRecommendation(false);
      setRecommendationProgress(null);
      setRecommendationError(
        "Web Worker tidak dapat dijalankan pada browser ini.",
      );
    }
  }

  const completedShipmentCount = useMemo(
    () =>
      shipments.filter((shipment) =>
        Boolean(completedShipmentsByOrderNo[shipment.contactOrderNo]),
      ).length,
    [shipments, completedShipmentsByOrderNo],
  );

  const pendingShipmentCount = Math.max(0, shipments.length - completedShipmentCount);

  const hasCompletedSelectedShipment = useMemo(
    () =>
      selectedShipments.some((shipment) =>
        Boolean(completedShipmentsByOrderNo[shipment.contactOrderNo]),
      ),
    [selectedShipments, completedShipmentsByOrderNo],
  );

  const filteredShipments = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return shipments;
    return shipments.filter(
      (shipment) =>
        shipment.contactOrderNo.toLowerCase().includes(q) ||
        shipment.customerNo.toLowerCase().includes(q) ||
        shipment.customerName.toLowerCase().includes(q),
    );
  }, [shipments, query]);

  if (!hasHydratedWorkspace) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuat data stok WMS dan Plan Outbound dari Firebase...
        </CardContent>
      </Card>
    );
  }

  if (shipments.length === 0) {
    return (
      <div className="space-y-4">
        {workspaceError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs font-medium text-destructive"
          >
            <span>{workspaceError}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refreshWorkspace()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Muat Ulang
            </Button>
          </div>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Data Plan Outbound Belum Tersedia</CardTitle>
            <CardDescription>
              Impor dan validasi data WMS Inventory serta Plan Outbound terlebih dahulu.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Link href="/">
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-3.5 w-3.5" />
                Kembali ke Impor &amp; Validasi
              </Button>
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void refreshWorkspace()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Segarkan dari Firebase
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {workspaceError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs font-medium text-destructive"
        >
          <span>{workspaceError}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refreshWorkspace()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Muat Ulang
          </Button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription className="font-medium">Stok Eligible</CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums">
              {stockResult ? `${formatNumber(stockResult.totalEligibleQty)} karton` : "-"}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            {stockResult
              ? `${stockResult.eligibleGroups.length} grup lokasi (Normal, Finished Goods)`
              : "Data WMS belum divalidasi"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="font-medium">Shipment Tersedia</CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums">
              {pendingShipmentCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            {completedShipmentCount > 0
              ? `${selectedShipments.length} dipilih · ${completedShipmentCount} selesai`
              : `${selectedShipments.length} shipment dipilih`}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="font-medium">Kebutuhan Terpilih</CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums">{aggregatedDemand.length} SKU</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            Total{" "}
            {formatNumber(aggregatedDemand.reduce((sum, item) => sum + item.totalQty, 0))} karton
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Daftar Shipment</CardTitle>
            <CardDescription>
              Multi-shipment hanya untuk Customer No, armada, dan tujuan yang sama.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-border bg-muted p-0.5">
              <button
                type="button"
                onClick={() => setShipmentMode("single")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  shipmentMode === "single"
                    ? "bg-card text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Single-shipment
              </button>
              <button
                type="button"
                onClick={() => setShipmentMode("multi")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  shipmentMode === "multi"
                    ? "bg-card text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Multi-shipment
              </button>
            </div>

            {selectedOrderNos.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearSelectedShipments}
              >
                Reset Pilihan
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <Input
            placeholder="Cari Contact Order No, Customer No, atau Customer Name..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            icon={<Search className="h-4 w-4" />}
          />

          {selectedOrderNos.length > 0 && !selectionValidation.isValid && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {selectionValidation.errorMessage}
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="data-table w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-2">Pilih</th>
                  <th className="px-3 py-2">Contact Order No</th>
                  <th className="px-3 py-2">Customer No</th>
                  <th className="px-3 py-2">Customer Name</th>
                  <th className="px-3 py-2 text-right">SKU</th>
                  <th className="px-3 py-2 text-right">Total Karton</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {filteredShipments.map((shipment) => {
                  const completedInfo = completedShipmentsByOrderNo[shipment.contactOrderNo];
                  const isCompleted = Boolean(completedInfo);
                  const isSelected =
                    !isCompleted && selectedOrderNos.includes(shipment.contactOrderNo);
                  return (
                    <tr
                      key={shipment.contactOrderNo}
                      aria-disabled={isCompleted || undefined}
                      onClick={
                        isCompleted ? undefined : () => toggleOrderNo(shipment.contactOrderNo)
                      }
                      className={
                        isCompleted
                          ? "cursor-not-allowed bg-muted/40 opacity-65"
                          : `cursor-pointer hover:bg-muted/30 ${
                              isSelected ? "bg-primary/5" : ""
                            }`
                      }
                    >
                      <td className="px-3 py-2">
                        <input
                          type={shipmentMode === "single" ? "radio" : "checkbox"}
                          name="selected-shipment"
                          checked={isSelected}
                          disabled={isCompleted}
                          onChange={() => {
                            if (!isCompleted) toggleOrderNo(shipment.contactOrderNo);
                          }}
                          onClick={(event) => event.stopPropagation()}
                          aria-label={
                            isCompleted
                              ? `${shipment.contactOrderNo} sudah selesai`
                              : `Pilih ${shipment.contactOrderNo}`
                          }
                        />
                      </td>
                      <td className="px-3 py-2 font-mono font-medium">
                        {shipment.contactOrderNo}
                      </td>
                      <td className="px-3 py-2 font-mono">{shipment.customerNo}</td>
                      <td className="px-3 py-2">{shipment.customerName}</td>
                      <td className="px-3 py-2 text-right font-mono">{shipment.skuCount}</td>
                      <td className="px-3 py-2 text-right font-mono">{shipment.totalQty}</td>
                      <td className="whitespace-nowrap px-3 py-2">
                        {completedInfo ? (
                          <div className="flex flex-col items-start gap-0.5">
                            <Badge variant="success">Selesai</Badge>
                            <span className="text-2xs text-muted-foreground tabular-nums">
                              {formatShipmentRetentionCountdown(completedInfo.deleteAfter)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-2xs text-muted-foreground">Belum Dipick</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {selectionValidation.isValid && aggregatedDemand.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Kebutuhan SKU Terpilih</CardTitle>
              <CardDescription>
                Customer: {selectionValidation.customerName} ({selectionValidation.customerNo})
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={
                  hasCompletedSelectedShipment
                    ? "success"
                    : hasWmsErrors
                      ? "destructive"
                      : "success"
                }
              >
                {hasCompletedSelectedShipment
                  ? "Sudah Disimpan ke Review"
                  : hasWmsErrors
                    ? "Data WMS Perlu Diperbaiki"
                    : "Siap untuk Optimasi"}
              </Badge>
              <Button
                type="button"
                size="sm"
                onClick={generateRecommendation}
                disabled={
                  hasCompletedSelectedShipment ||
                  hasWmsErrors ||
                  !stockResult ||
                  stockResult.eligibleGroups.length === 0 ||
                  isGeneratingRecommendation
                }
              >
                {isGeneratingRecommendation
                  ? "Menghitung Rekomendasi..."
                  : hasCompletedSelectedShipment
                    ? "Sudah Selesai"
                    : "Buat Rekomendasi Picking"}
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {hasWmsErrors && (
              <div
                role="alert"
                className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <span>
                  Proses picking diblokir karena terdapat {wmsErrorCount} error validasi pada data WMS Inventory (termasuk UPP Staging/Double-Deep yang kosong, tidak valid, atau konflik).
                </span>
                <Link href="/" className="font-medium underline underline-offset-2">
                  Perbaiki di Impor &amp; Validasi
                </Link>
              </div>
            )}
            {isGeneratingRecommendation && recommendationProgress && (
              <p role="status" className="mb-3 text-xs text-muted-foreground">
                {recommendationProgress}
              </p>
            )}
            {recommendationError && (
              <div
                role="alert"
                className="mb-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {recommendationError}
              </div>
            )}
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="data-table w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Part Number / Nama Barang</th>
                    <th className="px-3 py-2 text-right">Total Karton</th>
                    <th className="px-3 py-2">Rincian Contact Order No</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {aggregatedDemand.map((item) => (
                    <tr key={item.productNo} className="hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <div className="font-mono font-medium text-foreground">{item.productNo}</div>
                        <div className="mt-0.5 text-muted-foreground">{getProductName(item.productNo)}</div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{item.totalQty}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {item.byShipment
                          .map((part) => `${part.contactOrderNo}: ${part.qty}`)
                          .join(" | ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {saveSuccessNotice && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-xs text-foreground"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <div>
              <p className="font-semibold">
                Rekomendasi picking berhasil disimpan untuk Review
              </p>
              <p className="mt-0.5 text-muted-foreground">
                Kode:{" "}
                <span className="font-mono font-semibold text-foreground">
                  {saveSuccessNotice.referenceCode}
                </span>{" "}
                · Stok efektif (PI Plan Qty) telah diperbarui.
              </p>
            </div>
          </div>
          <Link href={`/review/${saveSuccessNotice.id}`}>
            <Button type="button" size="sm" variant="outline">
              Buka Review Picking
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>
      )}

      {isSavingRecommendation && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/5 px-4 py-2.5 text-xs font-medium text-foreground"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
          Menyimpan rekomendasi picking ke Firebase untuk Review...
        </div>
      )}

      {recommendation && (
        <RecommendationPanel
          recommendation={recommendation}
          allocationGroupsByShipment={allocationGroupsByShipment}
          isSaved={isCurrentRecommendationSaved}
          isSaving={isSavingRecommendation}
          saveError={saveRecommendationError}
          savedRecord={savedRecordForCurrent}
          getProductName={getProductName}
          onSaveForReview={() => {
            void handleSaveForReview();
          }}
        />
      )}
    </div>
  );
}
