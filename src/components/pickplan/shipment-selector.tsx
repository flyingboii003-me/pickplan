"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BookmarkCheck, ArrowRight, Search } from "lucide-react";
import { InfoTooltip } from "@/components/ui";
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
import {
  groupAllocationsByShipment,
  type GlobalExactPickingProgress,
  type GlobalExactPickingResult,
} from "@/modules/picking";
import { usePickplan } from "./pickplan-provider";

export function ShipmentSelector() {
  const {
    wmsRows,
    wmsValidation,
    shipments,
    stockResult,
    shipmentMode,
    selectedOrderNos,
    selectedShipments,
    selectionValidation,
    aggregatedDemand,
    savedReviews,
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
  const solverWorkerRef = useRef<Worker | null>(null);
  const generationCounterRef = useRef(0);

  useEffect(() => {
    return () => {
      solverWorkerRef.current?.terminate();
    };
  }, []);

  const recommendationKey = [
    [...selectedOrderNos].sort().join(","),
    JSON.stringify(aggregatedDemand),
    stockResult ? JSON.stringify(stockResult.eligibleGroups) : "",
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
      savedReviews.find(
        (record) => record.snapshot.key === generatedRecommendation.token,
      ) ?? null
    );
  }, [generatedRecommendation, recommendationKey, savedReviews]);

  const isCurrentRecommendationSaved = Boolean(savedRecordForCurrent);

  function handleSaveForReview() {
    if (!recommendation || !generatedRecommendation || !stockResult) return;
    saveRecommendationForReview({
      key: generatedRecommendation.token,
      customerNo: selectionValidation.customerNo ?? "",
      customerName: selectionValidation.customerName ?? "",
      selectedOrderNos: [...selectedOrderNos],
      demandSnapshot: aggregatedDemand,
      eligibleGroupsSnapshot: stockResult.eligibleGroups,
      recommendation,
    });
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
                : `Pair ${progress.mainPairIndex}/${progress.totalMainPairs} · ${progress.candidateLocations.toLocaleString("id-ID")} kandidat lokasi · ${progress.visitedNodes.toLocaleString("id-ID")} node pencarian`;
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
          token: `${recommendationKey}::run-${generationCounterRef.current}`,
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

  if (shipments.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Data Plan Outbound Belum Tersedia</CardTitle>
          <CardDescription>
            Impor dan validasi data WMS Inventory serta Plan Outbound terlebih dahulu.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Impor &amp; Validasi
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription className="font-medium">Stok Eligible</CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums">
              {stockResult ? `${stockResult.totalEligibleQty.toLocaleString("id-ID")} karton` : "-"}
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
            <CardTitle className="text-xl font-bold tabular-nums">{shipments.length}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            {selectedShipments.length} shipment dipilih
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="font-medium">Kebutuhan Terpilih</CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums">{aggregatedDemand.length} SKU</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            Total{" "}
            {aggregatedDemand.reduce((sum, item) => sum + item.totalQty, 0).toLocaleString("id-ID")} karton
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
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {filteredShipments.map((shipment) => {
                  const isSelected = selectedOrderNos.includes(shipment.contactOrderNo);
                  return (
                    <tr
                      key={shipment.contactOrderNo}
                      onClick={() => toggleOrderNo(shipment.contactOrderNo)}
                      className={`cursor-pointer hover:bg-muted/30 ${
                        isSelected ? "bg-primary/5" : ""
                      }`}
                    >
                      <td className="px-3 py-2">
                        <input
                          type={shipmentMode === "single" ? "radio" : "checkbox"}
                          name="selected-shipment"
                          checked={isSelected}
                          onChange={() => toggleOrderNo(shipment.contactOrderNo)}
                          onClick={(event) => event.stopPropagation()}
                          aria-label={`Pilih ${shipment.contactOrderNo}`}
                        />
                      </td>
                      <td className="px-3 py-2 font-mono font-medium">
                        {shipment.contactOrderNo}
                      </td>
                      <td className="px-3 py-2 font-mono">{shipment.customerNo}</td>
                      <td className="px-3 py-2">{shipment.customerName}</td>
                      <td className="px-3 py-2 text-right font-mono">{shipment.skuCount}</td>
                      <td className="px-3 py-2 text-right font-mono">{shipment.totalQty}</td>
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
              <Badge variant={hasWmsErrors ? "destructive" : "success"}>
                {hasWmsErrors ? "Data WMS Perlu Diperbaiki" : "Siap untuk Optimasi"}
              </Badge>
              <Button
                type="button"
                size="sm"
                onClick={generateRecommendation}
                disabled={
                  hasWmsErrors ||
                  !stockResult ||
                  stockResult.eligibleGroups.length === 0 ||
                  isGeneratingRecommendation
                }
              >
                {isGeneratingRecommendation
                  ? "Menghitung Rekomendasi..."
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

      {recommendation && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Rekomendasi Picking</CardTitle>
                <CardDescription>
                  <InfoTooltip term="Main Cluster" description="Kelompok zona utama yang dipilih solver. Cluster mencakup Pair utama dan zona di sekitarnya untuk mencari kombinasi lokasi picking." />{" "}
                  {recommendation.recommendation.mainPairIndex} · Zona{" "}
                  {recommendation.recommendation.clusterZones.join(", ")}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={recommendation.recommendation.isComplete ? "success" : "warning"}>
                  {recommendation.recommendation.isComplete ? "Kebutuhan terpenuhi" : "Stok kurang"}
                </Badge>
                {isCurrentRecommendationSaved && savedRecordForCurrent ? (
                  <>
                    <Badge variant="success">Tersimpan untuk review</Badge>
                    <Link href={`/review/${savedRecordForCurrent.id}`}>
                      <Button type="button" size="sm" variant="outline">
                        Buka Review &amp; PDF
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveForReview}
                    disabled={recommendation.recommendation.allocations.length === 0}
                  >
                    <BookmarkCheck className="h-3.5 w-3.5" />
                    Simpan untuk Review
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-border px-3.5 py-2.5">
                  <p className="text-xs font-medium text-muted-foreground"><InfoTooltip term="Final Score" description="Nilai gabungan untuk membandingkan alternatif cluster. Skor mempertimbangkan cakupan kebutuhan, jarak zona, dan efisiensi jumlah lokasi." /></p>
                  <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
                    {(recommendation.score.finalScore * 100).toFixed(2)}%
                  </p>
                </div>
                <div className="rounded-lg border border-border px-3.5 py-2.5">
                  <p className="text-xs font-medium text-muted-foreground"><InfoTooltip term="Coverage" description="Ukuran seberapa banyak SKU dan jumlah karton yang dapat dipenuhi oleh cluster." /></p>
                  <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
                    {(recommendation.score.coverageScore * 100).toFixed(2)}%
                  </p>
                </div>
                <div className="rounded-lg border border-border px-3.5 py-2.5">
                  <p className="text-xs font-medium text-muted-foreground"><InfoTooltip term="Lokasi Picking" description="Jumlah lokasi berbeda yang perlu dikunjungi picker untuk mengambil seluruh alokasi." /></p>
                  <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
                    {recommendation.recommendation.locationCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border px-3.5 py-2.5">
                  <p className="text-xs font-medium text-muted-foreground"><InfoTooltip term="Alokasi" description="Jumlah karton yang berhasil dibagikan ke lokasi stok untuk memenuhi kebutuhan shipment." /></p>
                  <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
                    {recommendation.recommendation.allocatedQty.toLocaleString("id-ID")} /{" "}
                    {recommendation.recommendation.totalDemandQty.toLocaleString("id-ID")} karton
                  </p>
                </div>
              </div>

              {recommendation.recommendation.demandGaps.some((gap) => gap.shortageQty > 0) && (
                <div className="rounded-lg border border-warning/30 bg-warning/10 p-3">
                  <p className="text-sm font-semibold text-foreground">Kekurangan Stok</p>
                  <div className="mt-2 overflow-x-auto">
                    <table className="data-table w-full border-collapse text-left text-xs">
                      <thead className="border-b border-border text-muted-foreground">
                        <tr>
                          <th className="px-2 py-2">Part Number / Nama Barang</th>
                          <th className="px-2 py-2 text-right">Kebutuhan</th>
                          <th className="px-2 py-2 text-right">Teralokasi</th>
                          <th className="px-2 py-2 text-right">Kekurangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {recommendation.recommendation.demandGaps
                          .filter((gap) => gap.shortageQty > 0)
                          .map((gap) => (
                            <tr key={gap.productNo}>
                              <td className="px-2 py-2">
                                <div className="font-mono">{gap.productNo}</div>
                                <div className="mt-0.5 text-muted-foreground">{getProductName(gap.productNo)}</div>
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums">{gap.requiredQty}</td>
                              <td className="px-2 py-2 text-right tabular-nums">{gap.allocatedQty}</td>
                              <td className="px-2 py-2 text-right font-semibold tabular-nums">{gap.shortageQty}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div>
                <h3 className="mb-2 text-sm font-semibold">Rincian Alokasi</h3>
                {allocationGroupsByShipment.length > 0 ? (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="data-table w-full border-collapse text-left text-xs">
                      <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2">Lokasi</th>
                          <th className="px-3 py-2">Part Number / Nama Barang</th>
                          <th className="px-3 py-2 text-right">Qty</th>
                          <th className="px-3 py-2">Sumber Stok</th>
                        </tr>
                      </thead>
                      {allocationGroupsByShipment.map((group) => (
                        <tbody
                          key={group.contactOrderNo}
                          className="divide-y divide-border bg-card"
                        >
                          <tr className="border-t border-border bg-muted/40">
                            <td colSpan={4} className="px-3 py-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono font-semibold text-foreground">
                                  Shipment {group.contactOrderNo}
                                </span>
                                <span className="text-muted-foreground tabular-nums">
                                  {group.locationCount} lokasi · {group.totalQty.toLocaleString("id-ID")} karton
                                </span>
                              </div>
                            </td>
                          </tr>
                          {group.allocations.map((allocation, index) => (
                            <tr key={`${allocation.contactOrderNo}-${allocation.productNo}-${allocation.locationNo}-${index}`}>
                              <td className="whitespace-nowrap px-3 py-2.5 font-mono font-bold text-foreground">{allocation.locationNo}</td>
                              <td className="px-3 py-2.5">
                                <div className="whitespace-nowrap font-mono font-semibold text-foreground">{allocation.productNo}</div>
                                <div className="mt-0.5 min-w-40 text-muted-foreground">{allocation.productName || getProductName(allocation.productNo)}</div>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold text-foreground tabular-nums">{allocation.qty}</td>
                              <td className="px-3 py-2 text-muted-foreground">
                                {allocation.sources.map((source, sourceIndex) => (
                                  <span key={sourceIndex}>
                                    {sourceIndex > 0 ? " · " : ""}
                                    {source.invenNo || source.lotNo || source.palletNo || "Sumber"} ({source.availableQty})
                                  </span>
                                ))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      ))}
                    </table>
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                    Tidak ada stok eligible yang dapat dialokasikan.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Perbandingan Main Cluster</CardTitle>
              <CardDescription>Seluruh sembilan alternatif dievaluasi berdasarkan aturan optimasi.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="data-table w-full border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2"><InfoTooltip term="Pair Index" description="Nomor pasangan dua zona gudang yang berdekatan. Contohnya Pair 1 adalah zona NK–NL. Setiap Pair menjadi titik acuan untuk membentuk cluster pencarian." /></th>
                      <th className="px-3 py-2 text-right">Lokasi</th>
                      <th className="px-3 py-2 text-right">Alokasi</th>
                      <th className="px-3 py-2 text-right"><InfoTooltip term="Final Score" description="Nilai gabungan untuk membandingkan alternatif cluster. Skor lebih tinggi menunjukkan alternatif yang lebih baik menurut bobot optimasi." /></th>
                      <th className="px-3 py-2"><InfoTooltip term="Status" description="Menunjukkan apakah seluruh kebutuhan shipment dapat dipenuhi oleh stok yang dialokasikan." /></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {recommendation.alternatives.map((alternative) => (
                      <tr
                        key={alternative.mainPairIndex}
                        className={alternative.mainPairIndex === recommendation.recommendation.mainPairIndex ? "bg-primary/5" : ""}
                      >
                        <td className="px-3 py-2 font-mono">{alternative.mainPairIndex}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{alternative.locationCount}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {alternative.allocatedQty.toLocaleString("id-ID")} / {alternative.totalDemandQty.toLocaleString("id-ID")}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{(alternative.finalScore * 100).toFixed(2)}%</td>
                        <td className="px-3 py-2">
                          {alternative.isComplete ? "Terpenuhi" : "Stok kurang"}
                          {alternative.mainPairIndex === recommendation.recommendation.mainPairIndex ? " · Direkomendasikan" : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {recommendation && (
        <Card>
          <CardHeader>
            <CardTitle>Profiling Solver</CardTitle>
            <CardDescription>Baseline waktu dan kompleksitas pencarian untuk sembilan Pair.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {recommendation.profiling.pairProfiles.some((pair) =>
              pair.tiers.some((tier) => tier.searchBudgetReached),
            ) && (
              <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-foreground">
                Batas pencarian tercapai pada sebagian alternatif. Rekomendasi menggunakan hasil terbaik yang ditemukan; optimalitas seluruh alternatif belum dapat dipastikan.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border px-3 py-2">
                <p className="text-xs text-muted-foreground">Total Solver</p>
                <p className="text-lg font-semibold tabular-nums">{recommendation.profiling.totalMs.toFixed(1)} ms</p>
              </div>
              <div className="rounded-lg border border-border px-3 py-2">
                <p className="text-xs text-muted-foreground">Scoring</p>
                <p className="text-lg font-semibold tabular-nums">{recommendation.profiling.scoringMs.toFixed(1)} ms</p>
              </div>
              <div className="rounded-lg border border-border px-3 py-2">
                <p className="text-xs text-muted-foreground">Total Node</p>
                <p className="text-lg font-semibold tabular-nums">{recommendation.profiling.pairProfiles.reduce((sum, pair) => sum + pair.tiers.reduce((tierSum, tier) => tierSum + tier.visitedNodes, 0), 0).toLocaleString("id-ID")}</p>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="data-table w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Pair</th>
                    <th className="px-3 py-2 text-right">Total (ms)</th>
                    <th className="px-3 py-2 text-right">Preprocess (ms)</th>
                    <th className="px-3 py-2 text-right"><InfoTooltip term="Kandidat Lokasi" description="Jumlah lokasi yang masuk pertimbangan solver pada Pair dan tier tersebut." /></th>
                    <th className="px-3 py-2 text-right"><InfoTooltip term="Node Pencarian" description="Satu titik atau keadaan yang diperiksa solver saat mencoba kombinasi lokasi." /></th>
                    <th className="px-3 py-2 text-right"><InfoTooltip term="Max Depth" description="Kedalaman maksimum proses pencarian kombinasi lokasi yang dicapai pada Pair tersebut." /></th>
                    <th className="px-3 py-2 text-right"><InfoTooltip term="Feasible Solutions" description="Jumlah solusi yang berhasil memenuhi seluruh kebutuhan SKU pada proses pencarian." /></th>
                    <th className="px-3 py-2 text-right"><InfoTooltip term="Prune Availability" description="Cabang pencarian yang dihentikan karena total stok yang masih mungkin dipakai tidak cukup untuk memenuhi kebutuhan. Ini mengurangi kombinasi yang tidak mungkin berhasil." /></th>
                    <th className="px-3 py-2 text-right"><InfoTooltip term="Prune Lokasi" description="Cabang pencarian yang dihentikan karena jumlah lokasi minimum yang diperlukan sudah tidak dapat mengalahkan solusi terbaik yang ditemukan." /></th>
                    <th className="px-3 py-2 text-right"><InfoTooltip term="Prune Tie-break" description="Cabang pencarian dihentikan karena tidak mungkin mengalahkan solusi terbaik pada aturan pemecah seri, seperti level rak dan posisi rak." /></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {recommendation.profiling.pairProfiles.map((pair) => {
                    const totals = pair.tiers.reduce((acc, tier) => ({
                      candidates: acc.candidates + tier.candidateLocations,
                      nodes: acc.nodes + tier.visitedNodes,
                      depth: Math.max(acc.depth, tier.maxDepth),
                      feasible: acc.feasible + tier.feasibleSolutions,
                      availability: acc.availability + tier.availabilityPruned,
                      location: acc.location + tier.locationBoundPruned,
                      tieBreak: acc.tieBreak + tier.tieBreakPruned,
                    }), { candidates: 0, nodes: 0, depth: 0, feasible: 0, availability: 0, location: 0, tieBreak: 0 });
                    return (
                      <tr key={pair.mainPairIndex}>
                        <td className="px-3 py-2 font-mono">{pair.mainPairIndex}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{pair.totalMs.toFixed(1)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{pair.preprocessingMs.toFixed(1)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{totals.candidates.toLocaleString("id-ID")}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{totals.nodes.toLocaleString("id-ID")}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{totals.depth}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{totals.feasible.toLocaleString("id-ID")}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{totals.availability.toLocaleString("id-ID")}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{totals.location.toLocaleString("id-ID")}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{totals.tieBreak.toLocaleString("id-ID")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">Candidate Locations per SKU dicatat sebagai jumlah agregat per tier; identitas SKU dan lokasi tidak disimpan dalam laporan profiling.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
