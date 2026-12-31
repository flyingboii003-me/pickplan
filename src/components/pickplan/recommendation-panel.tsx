"use client";

import Link from "next/link";
import { ArrowRight, BookmarkCheck, CheckCircle2, Loader2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  InfoTooltip,
} from "@/components/ui";
import { formatNumber } from "@/lib/format";
import type { SavedReviewSummary } from "@/modules/persistence";
import type {
  GlobalExactPickingResult,
  ShipmentAllocationGroup,
} from "@/modules/picking";

interface RecommendationPanelProps {
  recommendation: GlobalExactPickingResult;
  allocationGroupsByShipment: readonly ShipmentAllocationGroup[];
  isSaved: boolean;
  isSaving?: boolean;
  saveError?: string | null;
  savedRecord: SavedReviewSummary | null;
  getProductName: (productNo: string) => string;
  onSaveForReview: () => void;
}

export function RecommendationPanel({
  recommendation,
  allocationGroupsByShipment,
  isSaved,
  isSaving = false,
  saveError = null,
  savedRecord,
  getProductName,
  onSaveForReview,
}: RecommendationPanelProps) {
  const plan = recommendation.recommendation;
  const hasShortage = plan.demandGaps.some((gap) => gap.shortageQty > 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Rekomendasi Picking</CardTitle>
            <CardDescription>
              <InfoTooltip
                term="Main Cluster"
                description="Kelompok zona utama yang dipilih (Pair utama beserta zona sekitarnya)."
              />{" "}
              {plan.mainPairIndex} · Zona {plan.clusterZones.join(", ")}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={plan.isComplete ? "success" : "warning"}>
              {plan.isComplete ? "Kebutuhan terpenuhi" : "Stok kurang"}
            </Badge>
            {isSaved && savedRecord ? (
              <>
                <Badge variant="success">Tersimpan</Badge>
                <Link href={`/review/${savedRecord.id}`}>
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
                onClick={onSaveForReview}
                disabled={isSaving || plan.allocations.length === 0}
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BookmarkCheck className="h-3.5 w-3.5" />
                )}
                {isSaving ? "Menyimpan..." : "Simpan untuk Review"}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {isSaved && savedRecord?.referenceCode && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3.5 py-2.5 text-xs text-foreground"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
              <span>
                Berhasil disimpan untuk Review · Kode:{" "}
                <span className="font-mono font-semibold">{savedRecord.referenceCode}</span>
              </span>
            </div>
          )}
          {saveError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2 text-xs font-medium text-destructive"
            >
              {saveError}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-border px-3.5 py-2.5">
              <p className="text-xs font-medium text-muted-foreground">
                <InfoTooltip
                  term="Final Score"
                  description="Nilai gabungan cakupan kebutuhan, jarak zona, dan efisiensi lokasi."
                />
              </p>
              <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
                {(recommendation.score.finalScore * 100).toFixed(2)}%
              </p>
            </div>
            <div className="rounded-lg border border-border px-3.5 py-2.5">
              <p className="text-xs font-medium text-muted-foreground">
                <InfoTooltip
                  term="Coverage"
                  description="Persentase SKU dan kuantitas yang tercakup dalam cluster."
                />
              </p>
              <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
                {(recommendation.score.coverageScore * 100).toFixed(2)}%
              </p>
            </div>
            <div className="rounded-lg border border-border px-3.5 py-2.5">
              <p className="text-xs font-medium text-muted-foreground">Lokasi Picking</p>
              <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
                {plan.locationCount}
              </p>
            </div>
            <div className="rounded-lg border border-border px-3.5 py-2.5">
              <p className="text-xs font-medium text-muted-foreground">Alokasi</p>
              <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
                {formatNumber(plan.allocatedQty)} / {formatNumber(plan.totalDemandQty)} karton
              </p>
            </div>
          </div>

          {hasShortage && (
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
                    {plan.demandGaps
                      .filter((gap) => gap.shortageQty > 0)
                      .map((gap) => (
                        <tr key={gap.productNo}>
                          <td className="px-2 py-2">
                            <div className="font-mono">{gap.productNo}</div>
                            <div className="mt-0.5 text-muted-foreground">
                              {getProductName(gap.productNo)}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">{gap.requiredQty}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{gap.allocatedQty}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums">
                            {gap.shortageQty}
                          </td>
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
                              {group.locationCount} lokasi · {formatNumber(group.totalQty)} karton
                            </span>
                          </div>
                        </td>
                      </tr>
                      {group.allocations.map((allocation, index) => (
                        <tr
                          key={`${allocation.contactOrderNo}-${allocation.productNo}-${allocation.locationNo}-${index}`}
                        >
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono font-bold text-foreground">
                            {allocation.locationNo}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="whitespace-nowrap font-mono font-semibold text-foreground">
                              {allocation.productNo}
                            </div>
                            <div className="mt-0.5 min-w-40 text-muted-foreground">
                              {allocation.productName || getProductName(allocation.productNo)}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-foreground tabular-nums">
                            {allocation.qty}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {allocation.sources.map((source, sourceIndex) => (
                              <span key={sourceIndex}>
                                {sourceIndex > 0 ? " · " : ""}
                                {source.invenNo || source.lotNo || source.palletNo || "Sumber"} (
                                {source.availableQty})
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
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="data-table w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">
                    <InfoTooltip
                      term="Pair Index"
                      description="Pasangan dua zona berdekatan sebagai titik acuan cluster (contoh: Pair 1 = NK–NL)."
                    />
                  </th>
                  <th className="px-3 py-2 text-right">Lokasi</th>
                  <th className="px-3 py-2 text-right">Alokasi</th>
                  <th className="px-3 py-2 text-right">
                    <InfoTooltip
                      term="Final Score"
                      description="Skor lebih tinggi menunjukkan alternatif lebih optimal."
                    />
                  </th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {recommendation.alternatives.map((alternative) => (
                  <tr
                    key={alternative.mainPairIndex}
                    className={
                      alternative.mainPairIndex === plan.mainPairIndex ? "bg-primary/5" : ""
                    }
                  >
                    <td className="px-3 py-2 font-mono">{alternative.mainPairIndex}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {alternative.locationCount}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatNumber(alternative.allocatedQty)} /{" "}
                      {formatNumber(alternative.totalDemandQty)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {(alternative.finalScore * 100).toFixed(2)}%
                    </td>
                    <td className="px-3 py-2">
                      {alternative.isComplete ? "Terpenuhi" : "Stok kurang"}
                      {alternative.mainPairIndex === plan.mainPairIndex
                        ? " · Direkomendasikan"
                        : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
