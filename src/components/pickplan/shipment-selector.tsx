"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";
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
import type {
  GlobalExactPickingProgress,
  GlobalExactPickingResult,
} from "@/modules/picking";
import { usePickplan } from "./pickplan-provider";

export function ShipmentSelector() {
  const {
    shipments,
    stockResult,
    shipmentMode,
    selectedOrderNos,
    selectedShipments,
    selectionValidation,
    aggregatedDemand,
    setShipmentMode,
    toggleOrderNo,
    clearSelectedShipments,
  } = usePickplan();

  const [query, setQuery] = useState("");
  const [generatedRecommendation, setGeneratedRecommendation] = useState<{
    key: string;
    result: GlobalExactPickingResult;
  } | null>(null);
  const [isGeneratingRecommendation, setIsGeneratingRecommendation] = useState(false);
  const [recommendationProgress, setRecommendationProgress] = useState<string | null>(null);
  const [recommendationError, setRecommendationError] = useState<string | null>(null);
  const solverWorkerRef = useRef<Worker | null>(null);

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

  function generateRecommendation() {
    if (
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

        setGeneratedRecommendation({
          key: recommendationKey,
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
            <CardDescription>Stok Eligible</CardDescription>
            <CardTitle className="text-lg">
              {stockResult ? `${stockResult.totalEligibleQty} karton` : "-"}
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
            <CardDescription>Shipment Tersedia</CardDescription>
            <CardTitle className="text-lg">{shipments.length}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            {selectedShipments.length} shipment dipilih
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Kebutuhan Terpilih</CardDescription>
            <CardTitle className="text-lg">{aggregatedDemand.length} SKU</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            Total{" "}
            {aggregatedDemand.reduce((sum, item) => sum + item.totalQty, 0)} karton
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
              <Badge variant="success">Siap untuk Optimasi</Badge>
              <Button
                type="button"
                size="sm"
                onClick={generateRecommendation}
                disabled={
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
                    <th className="px-3 py-2">Product No</th>
                    <th className="px-3 py-2 text-right">Total Karton</th>
                    <th className="px-3 py-2">Rincian Contact Order No</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {aggregatedDemand.map((item) => (
                    <tr key={item.productNo} className="hover:bg-muted/30">
                      <td className="px-3 py-2 font-mono font-medium">{item.productNo}</td>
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
                  Main cluster {recommendation.recommendation.mainPairIndex} · Zona{" "}
                  {recommendation.recommendation.clusterZones.join(", ")}
                </CardDescription>
              </div>
              <Badge variant={recommendation.recommendation.isComplete ? "success" : "warning"}>
                {recommendation.recommendation.isComplete ? "Kebutuhan terpenuhi" : "Stok kurang"}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-border px-3 py-2">
                  <p className="text-xs text-muted-foreground">Final Score</p>
                  <p className="text-lg font-semibold tabular-nums">
                    {(recommendation.score.finalScore * 100).toFixed(2)}%
                  </p>
                </div>
                <div className="rounded-lg border border-border px-3 py-2">
                  <p className="text-xs text-muted-foreground">Coverage</p>
                  <p className="text-lg font-semibold tabular-nums">
                    {(recommendation.score.coverageScore * 100).toFixed(2)}%
                  </p>
                </div>
                <div className="rounded-lg border border-border px-3 py-2">
                  <p className="text-xs text-muted-foreground">Lokasi Picking</p>
                  <p className="text-lg font-semibold tabular-nums">
                    {recommendation.recommendation.locationCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border px-3 py-2">
                  <p className="text-xs text-muted-foreground">Alokasi</p>
                  <p className="text-lg font-semibold tabular-nums">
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
                          <th className="px-2 py-2">Product No</th>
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
                              <td className="px-2 py-2 font-mono">{gap.productNo}</td>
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
                {recommendation.recommendation.allocations.length > 0 ? (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="data-table w-full border-collapse text-left text-xs">
                      <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2">Contact Order No</th>
                          <th className="px-3 py-2">Product No</th>
                          <th className="px-3 py-2">Lokasi</th>
                          <th className="px-3 py-2 text-right">Qty</th>
                          <th className="px-3 py-2">Sumber Stok</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-card">
                        {recommendation.recommendation.allocations.map((allocation, index) => (
                          <tr key={`${allocation.contactOrderNo}-${allocation.productNo}-${allocation.locationNo}-${index}`}>
                            <td className="whitespace-nowrap px-3 py-2 font-mono">{allocation.contactOrderNo}</td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono">{allocation.productNo}</td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono">{allocation.locationNo}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{allocation.qty}</td>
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
                      <th className="px-3 py-2">Pair Index</th>
                      <th className="px-3 py-2 text-right">Lokasi</th>
                      <th className="px-3 py-2 text-right">Final Score</th>
                      <th className="px-3 py-2">Status</th>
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
                    <th className="px-3 py-2 text-right">Kandidat</th>
                    <th className="px-3 py-2 text-right">Node</th>
                    <th className="px-3 py-2 text-right">Max Depth</th>
                    <th className="px-3 py-2 text-right">Feasible</th>
                    <th className="px-3 py-2 text-right">Prune Availability</th>
                    <th className="px-3 py-2 text-right">Prune Lokasi</th>
                    <th className="px-3 py-2 text-right">Prune Tie-break</th>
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
